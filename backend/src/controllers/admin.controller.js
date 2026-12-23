const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { resolveRange, buildAnalytics } = require('../services/analytics.service');
const { DEFAULT_TIMEZONE, startOfZonedDay, startOfNextZonedDay } = require('../utils/timezone');
const { revokeStaffServiceAccess, revokeUserSockets } = require('../sockets');

const createStaff = asyncHandler(async (req, res) => {
  const { name, email, password, serviceIds = [] } = req.body;
  const passwordHash = await bcrypt.hash(password, 12);
  const uniqueServiceIds = [...new Set(serviceIds)];

  let staff;
  try {
    staff = await prisma.$transaction(async (tx) => {
      if (uniqueServiceIds.length) {
        const serviceCount = await tx.service.count({ where: { id: { in: uniqueServiceIds } } });
        if (serviceCount !== uniqueServiceIds.length) {
          throw new AppError('One or more selected services do not exist', 404);
        }
      }

      const created = await tx.user.create({ data: { name, email, passwordHash, role: 'STAFF' } });
      if (uniqueServiceIds.length) {
        await tx.staffAssignment.createMany({
          data: uniqueServiceIds.map((serviceId) => ({ staffId: created.id, serviceId })),
        });
      }
      return created;
    });
  } catch (err) {
    if (err.code === 'P2002') throw new AppError('An account with this email already exists', 409);
    throw err;
  }

  res.status(201).json({ success: true, data: { id: staff.id, name: staff.name, email: staff.email, role: staff.role } });
});

const listStaff = asyncHandler(async (req, res) => {
  const staff = await prisma.user.findMany({
    where: { role: 'STAFF' },
    // Explicit select: never return passwordHash or other internal columns.
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      staffAssignments: { select: { id: true, serviceId: true, service: { select: { id: true, name: true } } } },
    },
  });
  res.json({ success: true, data: staff });
});

const assignStaff = asyncHandler(async (req, res) => {
  const { staffId, serviceId } = req.body;
  const assignment = await prisma.staffAssignment.upsert({
    where: { staffId_serviceId: { staffId, serviceId } },
    create: { staffId, serviceId },
    update: {},
  });
  res.status(201).json({ success: true, data: assignment });
});

const findStaffOr404 = async (id) => {
  const staff = await prisma.user.findUnique({ where: { id } });
  // Admins and customers are never editable through the staff endpoints.
  if (!staff || staff.role !== 'STAFF') throw new AppError('Staff member not found', 404);
  return staff;
};

const updateStaff = asyncHandler(async (req, res) => {
  const staff = await findStaffOr404(req.params.id);
  const { name, email, password } = req.body;
  const data = {};
  if (name !== undefined) data.name = name;
  if (email !== undefined && email !== staff.email) {
    const taken = await prisma.user.findUnique({ where: { email } });
    if (taken) throw new AppError('An account with this email already exists', 409);
    data.email = email;
  }
  if (password !== undefined) data.passwordHash = await bcrypt.hash(password, 12);

  const updated = await prisma.user.update({ where: { id: staff.id }, data });
  // A password reset signs the person out everywhere.
  if (password !== undefined) {
    await prisma.refreshToken.deleteMany({ where: { userId: staff.id } });
    revokeUserSockets(staff.id);
  }

  res.json({ success: true, data: { id: updated.id, name: updated.name, email: updated.email, role: updated.role } });
});

const deleteStaff = asyncHandler(async (req, res) => {
  const staff = await findStaffOr404(req.params.id);
  await prisma.user.delete({ where: { id: staff.id } }); // assignments and tokens cascade
  revokeUserSockets(staff.id);
  res.json({ success: true, data: null });
});

const unassignStaff = asyncHandler(async (req, res) => {
  await findStaffOr404(req.params.id);
  const { count } = await prisma.staffAssignment.deleteMany({
    where: { staffId: req.params.id, serviceId: req.params.serviceId },
  });
  if (count === 0) throw new AppError('That service is not assigned to this staff member', 404);
  revokeStaffServiceAccess(req.params.id, req.params.serviceId);
  res.json({ success: true, data: null });
});

const analytics = asyncHandler(async (req, res) => {
  const { organizationId } = req.query;

  const orgs = await prisma.organization.findMany({
    where: organizationId ? { id: organizationId } : undefined,
    select: { id: true, timezone: true, services: { select: { id: true, name: true } } },
  });
  if (organizationId && orgs.length === 0) throw new AppError('Organization not found', 404);

  // Day boundaries differ per organization, so the range is applied per org in its own timezone.
  const range = resolveRange(req.query, new Date(), orgs[0]?.timezone || DEFAULT_TIMEZONE);
  const services = {};
  const windows = orgs.map((o) => {
    o.services.forEach((s) => { services[s.id] = { name: s.name, timezone: o.timezone }; });
    const start = startOfZonedDay(range.from, o.timezone);
    const end = startOfNextZonedDay(startOfZonedDay(range.to, o.timezone), o.timezone);
    return { service: { organizationId: o.id }, slot: { startTime: { gte: start, lt: end } } };
  });

  const [appointments, waiting] = await Promise.all([
    windows.length
      ? prisma.appointment.findMany({
          where: { OR: windows },
          select: {
            serviceId: true,
            status: true,
            slot: { select: { startTime: true } },
            queueEntry: { select: { status: true, calledAt: true } },
          },
        })
      : [],
    prisma.queueEntry.count({
      where: { status: 'WAITING', queue: { service: organizationId ? { organizationId } : {} } },
    }),
  ]);

  const data = buildAnalytics(
    appointments.map((a) => ({
      serviceId: a.serviceId,
      status: a.status,
      slotStart: a.slot.startTime,
      calledAt: a.queueEntry?.calledAt || null,
      queueStatus: a.queueEntry?.status || null,
    })),
    services,
    range
  );

  res.json({ success: true, data: { ...data, waiting, serviceCount: Object.keys(services).length } });
});

module.exports = { createStaff, listStaff, assignStaff, updateStaff, deleteStaff, unassignStaff, analytics };
