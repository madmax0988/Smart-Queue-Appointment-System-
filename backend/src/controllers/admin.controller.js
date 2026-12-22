const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { computeAverageWaitMinutes } = require('../services/waitTime.service');

const createStaff = asyncHandler(async (req, res) => {
  const { name, email, password, serviceIds = [] } = req.body;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError('An account with this email already exists', 409);

  const passwordHash = await bcrypt.hash(password, 12);
  const staff = await prisma.user.create({ data: { name, email, passwordHash, role: 'STAFF' } });

  if (serviceIds.length) {
    await prisma.staffAssignment.createMany({
      data: serviceIds.map((serviceId) => ({ staffId: staff.id, serviceId })),
      skipDuplicates: true,
    });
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
  if (password !== undefined) await prisma.refreshToken.deleteMany({ where: { userId: staff.id } });

  res.json({ success: true, data: { id: updated.id, name: updated.name, email: updated.email, role: updated.role } });
});

const deleteStaff = asyncHandler(async (req, res) => {
  const staff = await findStaffOr404(req.params.id);
  await prisma.user.delete({ where: { id: staff.id } }); // assignments and tokens cascade
  res.json({ success: true, data: null });
});

const unassignStaff = asyncHandler(async (req, res) => {
  await findStaffOr404(req.params.id);
  const { count } = await prisma.staffAssignment.deleteMany({
    where: { staffId: req.params.id, serviceId: req.params.serviceId },
  });
  if (count === 0) throw new AppError('That service is not assigned to this staff member', 404);
  res.json({ success: true, data: null });
});

const analytics = asyncHandler(async (req, res) => {
  const { organizationId } = req.query;
  const serviceFilter = organizationId ? { organizationId } : {};

  const [totalAppointments, completed, cancelled, waiting, services] = await Promise.all([
    prisma.appointment.count({ where: { service: serviceFilter } }),
    prisma.appointment.count({ where: { service: serviceFilter, status: 'COMPLETED' } }),
    prisma.appointment.count({ where: { service: serviceFilter, status: 'CANCELLED' } }),
    prisma.queueEntry.count({ where: { status: 'WAITING', queue: { service: serviceFilter } } }),
    prisma.service.findMany({ where: serviceFilter, select: { id: true, name: true, durationMinutes: true } }),
  ]);

  const completedEntries = await prisma.queueEntry.findMany({
    where: { status: 'COMPLETED', calledAt: { not: null }, queue: { service: serviceFilter } },
    select: { calledAt: true, appointment: { select: { slot: { select: { startTime: true } } } } },
    take: 500,
    orderBy: { calledAt: 'desc' },
  });

  const avgWaitMinutes = computeAverageWaitMinutes(
    completedEntries.map((e) => ({ calledAt: e.calledAt, slotStart: e.appointment.slot.startTime }))
  );

  res.json({
    success: true,
    data: {
      totalAppointments,
      completed,
      cancelled,
      waiting,
      avgWaitMinutes,
      serviceCount: services.length,
    },
  });
});

module.exports = { createStaff, listStaff, assignStaff, updateStaff, deleteStaff, unassignStaff, analytics };
