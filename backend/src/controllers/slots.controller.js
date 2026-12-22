const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { startOfZonedDay, startOfNextZonedDay, zonedTimeToUtc, localDateString } = require('../utils/timezone');

const DEFAULT_START_HOUR = 9;
const DEFAULT_END_HOUR = 17;

/**
 * Builds the slot rows for one service/day using its durationMinutes, shared by
 * the admin-triggered generator and the on-demand auto-generation in `list`.
 * `day` is the UTC instant of local midnight in `timezone`; operating hours are
 * wall-clock hours in that zone (09:00 means 09:00 for the organization, not
 * 09:00 on the server).
 */
function buildDaySlots(service, day, timezone, { startHour = DEFAULT_START_HOUR, endHour = DEFAULT_END_HOUR, capacity } = {}) {
  const [y, m, d] = localDateString(day, timezone).split('-').map(Number);
  const slots = [];
  let cursor = zonedTimeToUtc(y, m, d, startHour, 0, timezone);
  const end = zonedTimeToUtc(y, m, d, endHour, 0, timezone);

  while (cursor < end) {
    const slotEnd = new Date(cursor.getTime() + service.durationMinutes * 60000);
    if (slotEnd > end) break;
    slots.push({
      serviceId: service.id,
      startTime: new Date(cursor),
      endTime: slotEnd,
      capacity: capacity || service.capacityPerSlot,
    });
    cursor = slotEnd;
  }
  return slots;
}

const list = asyncHandler(async (req, res) => {
  const { serviceId, date } = req.query;
  const service = await prisma.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
  if (!service) throw new AppError('Service not found', 404);

  const timezone = service.organization.timezone;
  const now = new Date();
  const day = startOfZonedDay(date || now, timezone);
  const nextDay = startOfNextZonedDay(day, timezone);

  const findDaySlots = () =>
    prisma.appointmentSlot.findMany({
      where: { serviceId, startTime: { gte: day, lt: nextDay } },
      orderBy: { startTime: 'asc' },
    });

  let slots = await findDaySlots();

  // No slots exist yet for this day: auto-generate the default operating
  // window so customers always see availability without depending on an
  // admin remembering to run slot generation for every upcoming date.
  // Never backfills past days - a day that's already gone stays empty.
  if (slots.length === 0 && day >= startOfZonedDay(now, timezone)) {
    const toCreate = buildDaySlots(service, day, timezone);
    if (toCreate.length) {
      await prisma.appointmentSlot.createMany({ data: toCreate, skipDuplicates: true });
      slots = await findDaySlots();
    }
  }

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
