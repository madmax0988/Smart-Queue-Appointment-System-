const { estimateWaitMinutes, remainingForInService } = require('./waitTime.service');
const { startOfZonedDay, DEFAULT_TIMEZONE } = require('../utils/timezone');

/**
 * The one ordering used everywhere a queue is read or numbered: customers are
 * served by the time of their booked slot first, then by token (booking order)
 * within the same slot. Ordering by token alone would let someone who booked a
 * 4 pm slot first be called ahead of a 9 am customer.
 */
const QUEUE_ORDER = [{ appointment: { slot: { startTime: 'asc' } } }, { tokenNumber: 'asc' }];

const ACTIVE_STATUSES = ['WAITING', 'CALLED', 'IN_SERVICE'];

/**
 * Gets or creates the queue for a service on the (organization-local) day that
 * contains `queueDate`, inside an existing transaction. Uses an atomic upsert
 * on unique(serviceId, queueDate) so two concurrent bookings for the first slot
 * of the day can't both try to insert the same row (P2002).
 */
async function getOrCreateQueue(tx, serviceId, queueDate, timezone = DEFAULT_TIMEZONE) {
  const day = startOfZonedDay(queueDate, timezone);
  return tx.queue.upsert({
    where: { serviceId_queueDate: { serviceId, queueDate: day } },
    create: { serviceId, queueDate: day },
    update: {},
  });
}

/**
 * Concurrency-safe token generation. Must be called within a transaction that
 * has already locked the parent Queue row (`SELECT ... FOR UPDATE`, see
 * appointments.service.js) before calling this.
 */
async function generateNextToken(tx, queueId) {
  const queue = await tx.queue.update({
    where: { id: queueId },
    data: { lastToken: { increment: 1 } },
  });
  const tokenNumber = queue.lastToken;
  const waitingCount = await tx.queueEntry.count({
    where: { queueId, status: { in: ACTIVE_STATUSES } },
  });
  return {
    tokenNumber,
    tokenLabel: `A-${tokenNumber}`,
    // Provisional; the caller runs reindexPositions() after inserting the entry.
    position: waitingCount + 1,
  };
}

async function buildQueueSnapshot(prisma, queueId, averageServiceMinutes) {
  const entries = await prisma.queueEntry.findMany({
    where: { queueId, status: { in: ACTIVE_STATUSES } },
    orderBy: QUEUE_ORDER,
    include: { appointment: { include: { user: true, service: true } } },
  });

  // Skipped customers aren't in the live queue but staff need a way to bring
  // them back (staff-only; stripped from the public snapshot).
  const skipped = await prisma.queueEntry.findMany({
    where: { queueId, status: 'SKIPPED' },
    orderBy: QUEUE_ORDER,
    include: { appointment: { include: { user: true } } },
  });

  const inService = entries.find((e) => e.status === 'IN_SERVICE');
  const waiting = entries.filter((e) => e.status !== 'IN_SERVICE');
  const inServiceRemaining = inService ? remainingForInService(inService.calledAt, averageServiceMinutes) : null;

  return {
    queueId,
    nowServing: inService ? inService.tokenLabel : null,
    // Staff-only detail (stripped by toPublicSnapshot): who is being served and
    // the entry id needed to complete them or mark a no-show.
    nowServingEntry: inService
      ? { id: inService.id, tokenLabel: inService.tokenLabel, customerName: inService.appointment.user.name }
      : null,
    waitingCount: waiting.length,
    skipped: skipped.map((e) => ({ id: e.id, tokenLabel: e.tokenLabel, customerName: e.appointment.user.name })),
    entries: waiting.map((entry, idx) => ({
      id: entry.id,
      tokenLabel: entry.tokenLabel,
      status: entry.status,
      position: idx + 1,
      estimatedWaitMinutes: estimateWaitMinutes({
        peopleAhead: idx,
        averageServiceMinutes,
        inServiceRemainingMinutes: inServiceRemaining,
      }),
      customerName: entry.appointment.user.name,
    })),
  };
}

/**
 * Persists each waiting entry's 1-based position in the shared queue order
 * (same numbering the snapshot reports: the person being served is excluded).
 */
async function reindexPositions(tx, queueId) {
  const entries = await tx.queueEntry.findMany({
    where: { queueId, status: { in: ['WAITING', 'CALLED'] } },
    orderBy: QUEUE_ORDER,
    select: { id: true, position: true },
  });
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i].position !== i + 1) {
      await tx.queueEntry.update({ where: { id: entries[i].id }, data: { position: i + 1 } });
    }
  }
}

/**
 * Customer-safe view of a queue snapshot: no customer names and no internal
 * entry ids. Customers only ever need token labels, positions and waits; the
 * full snapshot (with names) is for staff/admin.
 */
function toPublicSnapshot(snapshot) {
  return {
    queueId: snapshot.queueId,
    nowServing: snapshot.nowServing,
    waitingCount: snapshot.waitingCount,
    entries: snapshot.entries.map(({ tokenLabel, status, position, estimatedWaitMinutes }) => ({
      tokenLabel,
      status,
      position,
      estimatedWaitMinutes,
    })),
  };
}

module.exports = { toPublicSnapshot, QUEUE_ORDER, getOrCreateQueue, generateNextToken, buildQueueSnapshot, reindexPositions };
