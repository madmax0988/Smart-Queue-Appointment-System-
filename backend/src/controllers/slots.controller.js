const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { startOfZonedDay, startOfNextZonedDay, localDateString } = require('../utils/timezone');
const {
  DEFAULT_START_HOUR,
  DEFAULT_END_HOUR,
  buildDaySlots,
  getOrGenerateDaySlots,
} = require('../services/slots.service');

const list = asyncHandler(async (req, res) => {
  const { serviceId, date } = req.query;
  const service = await prisma.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
  if (!service) throw new AppError('Service not found', 404);

  const now = new Date();
  const { slots, timezone, day } = await getOrGenerateDaySlots(prisma, service, date, now);

  const data = slots.map((slot) => {
    const isPast = slot.endTime <= now;
    return {
      ...slot,
      isPast,
      // A slot that has ended can't be booked, whatever its capacity says.
      availableCapacity: isPast ? 0 : slot.capacity - slot.bookedCount,
    };
  });

  res.json({ success: true, data, meta: { timezone, date: localDateString(day, timezone) } });
});

/**
 * Generates slots for a service on one day using its durationMinutes, within
 * the given operating hours (wall-clock hours in the organization's timezone).
 */
const generate = asyncHandler(async (req, res) => {
  const { serviceId, date, startHour = DEFAULT_START_HOUR, endHour = DEFAULT_END_HOUR, capacity } = req.body;
  const service = await prisma.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
  if (!service) throw new AppError('Service not found', 404);
  if (startHour >= endHour) throw new AppError('startHour must be earlier than endHour', 400);

  const timezone = service.organization.timezone;
  const day = startOfZonedDay(date, timezone);
  const nextDay = startOfNextZonedDay(day, timezone);

  const existing = await prisma.appointmentSlot.findMany({
    where: { serviceId, startTime: { gte: day, lt: nextDay } },
    select: { startTime: true },
  });
  const existingTimes = new Set(existing.map((s) => s.startTime.getTime()));

  const slotsToCreate = buildDaySlots(service, day, timezone, { startHour, endHour, capacity })
    .filter((slot) => !existingTimes.has(slot.startTime.getTime()));

  if (slotsToCreate.length) {
    await prisma.appointmentSlot.createMany({ data: slotsToCreate, skipDuplicates: true });
  }

  res.status(201).json({ success: true, data: slotsToCreate });
});

module.exports = { list, generate, buildDaySlots };
