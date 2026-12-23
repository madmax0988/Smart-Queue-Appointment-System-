const prisma = require('../config/db');

const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED', 'RESCHEDULED'];

/**
 * Number of customer appointments that are still live (not cancelled, completed
 * or no-show) and whose slot has not finished yet, for the given service filter.
 * Deleting an organization or service cascades to these, so callers refuse first.
 */
function countActiveUpcoming(serviceWhere, now = new Date(), db = prisma) {
  return db.appointment.count({
    where: {
      status: { in: ACTIVE_STATUSES },
      slot: { endTime: { gt: now } },
      service: serviceWhere,
    },
  });
}

module.exports = { countActiveUpcoming, ACTIVE_STATUSES };
