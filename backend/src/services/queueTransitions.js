/**
 * Allowed manual status changes for a queue entry (staff action).
 * COMPLETED and CANCELLED are terminal: once an entry reaches either, it can
 * never change again. This also prevents a double-cancel from decrementing a
 * slot's bookedCount twice.
 */
const ALLOWED_TRANSITIONS = {
  WAITING: ['SKIPPED', 'CANCELLED', 'COMPLETED'],
  CALLED: ['SKIPPED', 'CANCELLED', 'COMPLETED'],
  IN_SERVICE: ['SKIPPED', 'CANCELLED', 'COMPLETED'],
  SKIPPED: ['WAITING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

function canTransition(from, to) {
  return (ALLOWED_TRANSITIONS[from] || []).includes(to);
}

module.exports = { ALLOWED_TRANSITIONS, canTransition };
