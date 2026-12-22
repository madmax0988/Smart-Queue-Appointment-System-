/**
 * Allowed manual status changes for a queue entry (staff action).
 * COMPLETED, CANCELLED and NO_SHOW are terminal: once an entry reaches either, it can
 * never change again. This also prevents a double-cancel from decrementing a
 * slot's bookedCount twice.
 */
const ALLOWED_TRANSITIONS = {
  WAITING: ['SKIPPED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
  CALLED: ['SKIPPED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
  IN_SERVICE: ['SKIPPED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
  SKIPPED: ['WAITING', 'CANCELLED', 'NO_SHOW'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

function canTransition(from, to) {
  return (ALLOWED_TRANSITIONS[from] || []).includes(to);
}

module.exports = { ALLOWED_TRANSITIONS, canTransition };
