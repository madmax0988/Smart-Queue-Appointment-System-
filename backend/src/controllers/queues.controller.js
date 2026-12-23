const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { buildQueueSnapshot, reindexPositions, toPublicSnapshot, QUEUE_ORDER } = require('../services/queue.service');
const { startOfZonedDay } = require('../utils/timezone');
const { notify, emitQueueUpdate, emitToUser } = require('../services/notification.service');
const { canTransition } = require('../services/queueTransitions');

async function notifyAfterQueueCommit(userId, message, type) {
  try {
    await notify(userId, message, type);
  } catch (err) {
    console.error('Failed to notify customer after queue update:', err);
  }
}

async function ensureStaffCanAccessService(user, serviceId, tx = prisma) {
  if (user.role === 'ADMIN') return;
  if (user.role === 'STAFF') {
    const assignment = await tx.staffAssignment.findFirst({ where: { staffId: user.id, serviceId } });
    if (!assignment) throw new AppError('You are not assigned to this service', 403);
    return;
  }
  throw new AppError('You do not have permission to manage this queue', 403);
}

const getByService = asyncHandler(async (req, res) => {
  const { serviceId } = req.params;
  const { date } = req.query;
  const service = await prisma.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
  if (!service) throw new AppError('Service not found', 404);

  const day = startOfZonedDay(date || new Date(), service.organization.timezone);
  const queue = await prisma.queue.findUnique({ where: { serviceId_queueDate: { serviceId, queueDate: day } } });
  if (!queue) return res.json({ success: true, data: { queueId: null, nowServing: null, waitingCount: 0, entries: [] } });

  const snapshot = await buildQueueSnapshot(prisma, queue.id, service.durationMinutes);
  // Customers must not see other customers' names or internal entry ids.
  let isStaffView = req.user.role === 'ADMIN';
  if (req.user.role === 'STAFF') {
    isStaffView = !!(await prisma.staffAssignment.findFirst({ where: { staffId: req.user.id, serviceId } }));
  }
  res.json({ success: true, data: isStaffView ? snapshot : toPublicSnapshot(snapshot) });
});

const getMyQueueStatus = asyncHandler(async (req, res) => {
  const { appointmentId } = req.params;
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: { queueEntry: true, service: true },
  });
  if (!appointment) throw new AppError('Appointment not found', 404);
  if (appointment.userId !== req.user.id && req.user.role === 'CUSTOMER') {
    throw new AppError('You are not authorized to view this appointment', 403);
  }
  if (!appointment.queueEntry) throw new AppError('No queue entry for this appointment', 404);

  const snapshot = await buildQueueSnapshot(prisma, appointment.queueEntry.queueId, appointment.service.durationMinutes);
  const mine = snapshot.entries.find((e) => e.id === appointment.queueEntry.id);

  res.json({
    success: true,
    data: {
      tokenLabel: appointment.queueEntry.tokenLabel,
      status: appointment.queueEntry.status,
      nowServing: snapshot.nowServing,
      position: mine ? mine.position : null,
      estimatedWaitMinutes: mine ? mine.estimatedWaitMinutes : 0,
    },
  });
});

const callNext = asyncHandler(async (req, res) => {
  const { serviceId } = req.params;
  await ensureStaffCanAccessService(req.user, serviceId);

  const serviceForDay = await prisma.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
  if (!serviceForDay) throw new AppError('Service not found', 404);

  const result = await prisma.$transaction(async (tx) => {
    const day = startOfZonedDay(new Date(), serviceForDay.organization.timezone);
    const queue = await tx.queue.findUnique({ where: { serviceId_queueDate: { serviceId, queueDate: day } } });
    if (!queue) throw new AppError('No active queue for today', 404);

    // Serialize concurrent "call next" requests on this queue. Without the row
    // lock, two simultaneous calls both read "nobody in service", pick the same
    // entry, and one of the clicks is silently lost.
    await tx.$executeRaw`SELECT * FROM "Queue" WHERE id = ${queue.id} FOR UPDATE`;

    const currentlyServing = await tx.queueEntry.findFirst({ where: { queueId: queue.id, status: 'IN_SERVICE' } });
    if (currentlyServing) {
      await tx.queueEntry.update({ where: { id: currentlyServing.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await tx.appointment.update({ where: { id: currentlyServing.appointmentId }, data: { status: 'COMPLETED' } });
    }

    const next = await tx.queueEntry.findFirst({
      where: { queueId: queue.id, status: 'WAITING' },
      orderBy: QUEUE_ORDER,
      include: { appointment: true },
    });
    if (!next) return { queueId: queue.id, called: null, completed: currentlyServing };

    await tx.queueEntry.update({ where: { id: next.id }, data: { status: 'IN_SERVICE', calledAt: new Date() } });
    return { queueId: queue.id, called: next, completed: currentlyServing };
  });

  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  const snapshot = await buildQueueSnapshot(prisma, result.queueId, service.durationMinutes);
  emitQueueUpdate(serviceId, snapshot);

  if (result.called) {
    await notifyAfterQueueCommit(
      result.called.appointment.userId,
      `Your token ${result.called.tokenLabel} has been called. Please proceed.`,
      'TOKEN_CALLED'
    );
    emitToUser(result.called.appointment.userId, 'token:called', { tokenLabel: result.called.tokenLabel });
  }

  const upNext = snapshot.entries.find((e) => e.position === 1);
  if (upNext) {
    const nextEntry = await prisma.queueEntry.findUnique({ where: { id: upNext.id }, include: { appointment: true } });
    await notifyAfterQueueCommit(
      nextEntry.appointment.userId,
      `Your turn is approaching. Token ${upNext.tokenLabel} is next.`,
      'TURN_APPROACHING'
    );
  }

  res.json({ success: true, data: snapshot });
});

const STAFF_ACTION_MESSAGES = {
  COMPLETED: (t) => ({ text: `Your visit (token ${t}) has been completed. Thank you!`, type: 'APPOINTMENT_COMPLETED' }),
  CANCELLED: (t) => ({ text: `Your appointment (token ${t}) was cancelled by staff.`, type: 'APPOINTMENT_CANCELLED' }),
  NO_SHOW: (t) => ({ text: `You were marked as a no-show for token ${t}. Please book again if you still need to be seen.`, type: 'APPOINTMENT_NO_SHOW' }),
  SKIPPED: (t) => ({ text: `Token ${t} was skipped for now. Please check in with the front desk to rejoin the queue.`, type: 'QUEUE_POSITION_CHANGED' }),
  WAITING: (t) => ({ text: `Token ${t} is back in the queue.`, type: 'QUEUE_POSITION_CHANGED' }),
};

const updateEntryStatus = asyncHandler(async (req, res) => {
  const { serviceId, entryId } = req.params;
  const { status } = req.body;
  await ensureStaffCanAccessService(req.user, serviceId);

  const entry = await prisma.$transaction(async (tx) => {
    const existing = await tx.queueEntry.findUnique({
      where: { id: entryId },
      include: { appointment: true, queue: { select: { serviceId: true } } },
    });
    // Same 404 for "missing" and "belongs to another service" so entry ids
    // can't be probed across services.
    if (!existing || existing.queue.serviceId !== serviceId) throw new AppError('Queue entry not found', 404);

    if (!canTransition(existing.status, status)) {
      throw new AppError(`Cannot change a ${existing.status.toLowerCase().replace('_', ' ')} entry to ${status.toLowerCase()}`, 409);
    }

    // Conditional update: if another request changed the entry since we read
    // it, count is 0 and we abort instead of applying side effects twice.
    const { count } = await tx.queueEntry.updateMany({
      where: { id: entryId, status: existing.status },
      data: { status, completedAt: status === 'COMPLETED' ? new Date() : undefined },
    });
    if (count === 0) throw new AppError('This entry was just updated by someone else. Please refresh.', 409);
    const updated = await tx.queueEntry.findUnique({ where: { id: entryId } });

    if (status === 'COMPLETED') {
      await tx.appointment.update({ where: { id: existing.appointmentId }, data: { status: 'COMPLETED' } });
    } else if (status === 'CANCELLED') {
      const appointment = await tx.appointment.update({ where: { id: existing.appointmentId }, data: { status: 'CANCELLED' } });
      // Only release the seat if one is actually held (never below zero).
      await tx.appointmentSlot.updateMany({ where: { id: appointment.slotId, bookedCount: { gt: 0 } }, data: { bookedCount: { decrement: 1 } } });
    } else if (status === 'NO_SHOW') {
      // The customer didn't turn up: the seat stays used (it was theirs), the
      // appointment is recorded as a no-show.
      await tx.appointment.update({ where: { id: existing.appointmentId }, data: { status: 'NO_SHOW' } });
    }
    // Any change can alter who is waiting (skip/cancel/no-show/return).
    await reindexPositions(tx, existing.queueId);

    return { updated, appointment: existing.appointment };
  });

  // Tell the customer what staff just did. Post-commit, so a failed
  // notification must never turn the (already applied) change into an error.
  const message = STAFF_ACTION_MESSAGES[status]?.(entry.updated.tokenLabel);
  if (message) {
    try {
      await notify(entry.appointment.userId, message.text, message.type);
    } catch (err) {
      console.error('Failed to notify customer of staff action:', err);
    }
  }

  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  const snapshot = await buildQueueSnapshot(prisma, entry.updated.queueId, service.durationMinutes);
  emitQueueUpdate(serviceId, snapshot);

  res.json({ success: true, data: snapshot });
});

module.exports = { getByService, getMyQueueStatus, callNext, updateEntryStatus };
