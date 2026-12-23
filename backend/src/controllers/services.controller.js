const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { countActiveUpcoming } = require('../services/activeAppointments');

const list = asyncHandler(async (req, res) => {
  const { organizationId } = req.query;
  const services = await prisma.service.findMany({
    where: organizationId ? { organizationId } : undefined,
    include: { organization: true },
    orderBy: { name: 'asc' },
  });
  res.json({ success: true, data: services });
});

// Services the signed-in staff member may run a queue for (admins: all).
const listMine = asyncHandler(async (req, res) => {
  const where = req.user.role === 'ADMIN' ? undefined : { staffAssignments: { some: { staffId: req.user.id } } };
  const services = await prisma.service.findMany({ where, include: { organization: true }, orderBy: { name: 'asc' } });
  res.json({ success: true, data: services });
});

const getOne = asyncHandler(async (req, res) => {
  const service = await prisma.service.findUnique({
    where: { id: req.params.id },
    include: { organization: true },
  });
  if (!service) throw new AppError('Service not found', 404);
  res.json({ success: true, data: service });
});

const create = asyncHandler(async (req, res) => {
  const org = await prisma.organization.findUnique({ where: { id: req.body.organizationId } });
  if (!org) throw new AppError('Organization not found', 404);
  const service = await prisma.service.create({ data: req.body });
  res.status(201).json({ success: true, data: service });
});

const update = asyncHandler(async (req, res) => {
  const existing = await prisma.service.findUnique({ where: { id: req.params.id } });
  if (!existing) throw new AppError('Service not found', 404);
  const service = await prisma.service.update({ where: { id: req.params.id }, data: req.body });
  res.json({ success: true, data: service });
});

const remove = asyncHandler(async (req, res) => {
  await prisma.$transaction(async (tx) => {
    const [service] = await tx.$queryRaw`
      SELECT id FROM "Service" WHERE id = ${req.params.id} FOR UPDATE
    `;
    if (!service) throw new AppError('Service not found', 404);

    // Booking takes a conflicting service lock before creating an appointment.
    const active = await countActiveUpcoming({ id: req.params.id }, new Date(), tx);
    if (active > 0) {
      throw new AppError(
        `Cannot delete: ${active} upcoming appointment(s) are still booked. Cancel or complete them first.`,
        409
      );
    }
    await tx.service.delete({ where: { id: req.params.id } });
  });
  res.json({ success: true, data: null });
});

module.exports = { list, listMine, getOne, create, update, remove };
