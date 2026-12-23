const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const { getOrCreateQueue, generateNextToken, buildQueueSnapshot, reindexPositions } = require('./queue.service');
const { notify, emitQueueUpdate } = require('./notification.service');

async function lockAppointment(tx, appointmentId) {
  const [locked] = await tx.$queryRaw`
    SELECT id FROM "Appointment" WHERE id = ${appointmentId} FOR UPDATE
  `;
  if (!locked) throw new AppError('Appointment not found', 404);
}

async function assertCanManageAppointment(tx, userId, role, appointment) {
  if (role === 'CUSTOMER') {
    if (appointment.userId !== userId) {
      throw new AppError('You are not authorized to change this appointment', 403);
    }
    return;
  }
  if (role === 'STAFF') {
    const assignment = await tx.staffAssignment.findUnique({
      where: { staffId_serviceId: { staffId: userId, serviceId: appointment.serviceId } },
    });
    if (!assignment) throw new AppError('You are not assigned to this service', 403);
    return;
  }
  if (role !== 'ADMIN') throw new AppError('You do not have permission to change this appointment', 403);
}

/**
 * Post-commit side effects (notification row, socket broadcast). The booking /
 * cancellation / reschedule has already been committed at this point, so a
 * failure here must never turn a successful operation into a 500 response.
 */
async function afterCommit(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`Post-commit side effect failed (${label}):`, err);
  }
}

/**
 * Core booking logic shared by the REST controller and the AI chatbot tools,
 * so both paths get identical validation, concurrency safety and side effects.
 */
async function bookAppointment(userId, serviceId, slotId) {
  const result = await prisma.$transaction(async (tx) => {
    const serviceInfo = await tx.service.findUnique({ where: { id: serviceId }, select: { id: true, organizationId: true } });
    if (!serviceInfo) throw new AppError('Service not found', 404);

    const [organizationLock] = await tx.$queryRaw`
      SELECT id FROM "Organization" WHERE id = ${serviceInfo.organizationId} FOR KEY SHARE
    `;
    if (!organizationLock) throw new AppError('Organization not found', 404);

    const [serviceLock] = await tx.$queryRaw`
      SELECT id FROM "Service" WHERE id = ${serviceId} FOR KEY SHARE
    `;
    if (!serviceLock) throw new AppError('Service not found', 404);

    const service = await tx.service.findUnique({ where: { id: serviceId }, include: { organization: true } });
    if (!service) throw new AppError('Service not found', 404);

    const [lockedSlot] = await tx.$queryRaw`
      SELECT * FROM "AppointmentSlot" WHERE id = ${slotId} FOR UPDATE
    `;
    if (!lockedSlot) throw new AppError('Appointment slot not found', 404);
    if (lockedSlot.serviceId !== serviceId) throw new AppError('Slot does not belong to the given service', 400);
    if (new Date(lockedSlot.endTime) <= new Date()) {
      throw new AppError('This time slot has already passed. Please choose a later slot.', 409);
    }
    if (lockedSlot.bookedCount >= lockedSlot.capacity) {
      throw new AppError('This time slot is fully booked. Please choose another slot.', 409);
    }

    const existing = await tx.appointment.findFirst({
      where: { userId, slotId, status: { in: ['CONFIRMED', 'PENDING'] } },
    });
    if (existing) throw new AppError('You already have an appointment for this slot', 409);

    await tx.appointmentSlot.update({ where: { id: slotId }, data: { bookedCount: { increment: 1 } } });
    const appointment = await tx.appointment.create({ data: { userId, serviceId, slotId, status: 'CONFIRMED' } });

    const queue = await getOrCreateQueue(tx, serviceId, lockedSlot.startTime, service.organization.timezone);
    await tx.$executeRaw`SELECT * FROM "Queue" WHERE id = ${queue.id} FOR UPDATE`;
    const { tokenNumber, tokenLabel, position } = await generateNextToken(tx, queue.id);
    let queueEntry = await tx.queueEntry.create({
      data: { queueId: queue.id, appointmentId: appointment.id, tokenNumber, tokenLabel, position },
    });
    // The new entry may belong before existing ones (earlier slot time), so
    // renumber and report the real position.
    await reindexPositions(tx, queue.id);
    queueEntry = await tx.queueEntry.findUnique({ where: { id: queueEntry.id } });

    return { appointment, queueEntry, service };
  });

  await afterCommit('book:notify', () =>
    notify(
      userId,
      `Your appointment for ${result.service.name} is confirmed. Your token is ${result.queueEntry.tokenLabel}.`,
      'APPOINTMENT_CONFIRMED'
    )
  );
  await afterCommit('book:broadcast', async () => {
    const snapshot = await buildQueueSnapshot(prisma, result.queueEntry.queueId, result.service.durationMinutes);
    emitQueueUpdate(serviceId, snapshot);
  });

  return { appointment: result.appointment, token: result.queueEntry.tokenLabel, position: result.queueEntry.position };
}

async function cancelAppointment(userId, role, appointmentId) {
  const result = await prisma.$transaction(async (tx) => {
    await lockAppointment(tx, appointmentId);
    const appointment = await tx.appointment.findUnique({
      where: { id: appointmentId },
      include: { queueEntry: true, slot: true, service: true },
    });
    if (!appointment) throw new AppError('Appointment not found', 404);
    await assertCanManageAppointment(tx, userId, role, appointment);
    if (['CANCELLED', 'COMPLETED'].includes(appointment.status)) {
      throw new AppError('This appointment cannot be cancelled', 400);
    }

    const changed = await tx.appointment.updateMany({
      where: { id: appointmentId, status: appointment.status, slotId: appointment.slotId },
      data: { status: 'CANCELLED' },
    });
    if (changed.count === 0) throw new AppError('This appointment was just updated. Please refresh.', 409);

    const released = await tx.appointmentSlot.updateMany({
      where: { id: appointment.slotId, bookedCount: { gt: 0 } },
      data: { bookedCount: { decrement: 1 } },
    });
    if (released.count === 0) throw new AppError('The appointment slot count is inconsistent. Please contact support.', 409);

    if (appointment.queueEntry) {
      await tx.queueEntry.update({ where: { id: appointment.queueEntry.id }, data: { status: 'CANCELLED' } });
      await reindexPositions(tx, appointment.queueEntry.queueId);
    }

    return appointment;
  });

  await afterCommit('cancel:notify', () =>
    notify(result.userId, `Your appointment for ${result.service.name} has been cancelled.`, 'APPOINTMENT_CANCELLED')
  );

  if (result.queueEntry) {
    await afterCommit('cancel:broadcast', async () => {
      const snapshot = await buildQueueSnapshot(prisma, result.queueEntry.queueId, result.service.durationMinutes);
      emitQueueUpdate(result.serviceId, snapshot);
    });
  }

  return null;
}

async function rescheduleAppointment(userId, role, appointmentId, newSlotId) {
  const result = await prisma.$transaction(async (tx) => {
    await lockAppointment(tx, appointmentId);
    const appointment = await tx.appointment.findUnique({
      where: { id: appointmentId },
      include: { queueEntry: true, service: { include: { organization: true } } },
    });
    if (!appointment) throw new AppError('Appointment not found', 404);
    await assertCanManageAppointment(tx, userId, role, appointment);
    if (['CANCELLED', 'COMPLETED'].includes(appointment.status)) {
      throw new AppError('This appointment cannot be rescheduled', 400);
    }
    if (appointment.queueEntry && ['IN_SERVICE', 'COMPLETED'].includes(appointment.queueEntry.status)) {
      throw new AppError('This appointment is already being served and cannot be rescheduled', 409);
    }
    if (newSlotId === appointment.slotId) {
      throw new AppError('You are already booked in this slot. Choose a different one.', 400);
    }

    const [newSlot] = await tx.$queryRaw`SELECT * FROM "AppointmentSlot" WHERE id = ${newSlotId} FOR UPDATE`;
    if (!newSlot) throw new AppError('New slot not found', 404);
    if (newSlot.serviceId !== appointment.serviceId) throw new AppError('New slot must be for the same service', 400);
    if (new Date(newSlot.endTime) <= new Date()) throw new AppError('That time slot has already passed.', 409);
    if (newSlot.bookedCount >= newSlot.capacity) throw new AppError('New slot is fully booked', 409);

    const changed = await tx.appointment.updateMany({
      where: { id: appointmentId, status: appointment.status, slotId: appointment.slotId },
      data: { slotId: newSlotId, status: 'CONFIRMED' },
    });
    if (changed.count === 0) throw new AppError('This appointment was just updated. Please refresh.', 409);

    await tx.appointmentSlot.update({ where: { id: newSlotId }, data: { bookedCount: { increment: 1 } } });
    const released = await tx.appointmentSlot.updateMany({
      where: { id: appointment.slotId, bookedCount: { gt: 0 } },
      data: { bookedCount: { decrement: 1 } },
    });
    if (released.count === 0) throw new AppError('The appointment slot count is inconsistent. Please contact support.', 409);

    const updated = await tx.appointment.findUnique({ where: { id: appointmentId } });

    const oldQueueId = appointment.queueEntry?.queueId;
    const queue = await getOrCreateQueue(tx, appointment.serviceId, newSlot.startTime, appointment.service.organization.timezone);
    await tx.$executeRaw`SELECT * FROM "Queue" WHERE id = ${queue.id} FOR UPDATE`;
    const { tokenNumber, tokenLabel, position } = await generateNextToken(tx, queue.id);

    // QueueEntry.appointmentId is unique (one queue entry per appointment), so a
    // reschedule must move the existing entry to the new queue/token rather than
    // cancelling it and inserting a second row for the same appointment — that
    // second insert would collide with the still-present cancelled row.
    let queueEntry;
    if (appointment.queueEntry) {
      queueEntry = await tx.queueEntry.update({
        where: { id: appointment.queueEntry.id },
        data: { queueId: queue.id, tokenNumber, tokenLabel, position, status: 'WAITING', calledAt: null, completedAt: null },
      });
    } else {
      queueEntry = await tx.queueEntry.create({
        data: { queueId: queue.id, appointmentId: updated.id, tokenNumber, tokenLabel, position },
      });
    }

    if (oldQueueId && oldQueueId !== queue.id) {
      await reindexPositions(tx, oldQueueId);
    }
    await reindexPositions(tx, queue.id);
    queueEntry = await tx.queueEntry.findUnique({ where: { id: queueEntry.id } });

    return { appointment: updated, queueEntry, service: appointment.service, oldQueueId };
  });

  await afterCommit('reschedule:notify', () =>
    notify(
      result.appointment.userId,
      `Your appointment for ${result.service.name} was rescheduled. Your new token is ${result.queueEntry.tokenLabel}.`,
      'APPOINTMENT_RESCHEDULED'
    )
  );
  await afterCommit('reschedule:broadcast', async () => {
    const newSnapshot = await buildQueueSnapshot(prisma, result.queueEntry.queueId, result.service.durationMinutes);
    emitQueueUpdate(result.appointment.serviceId, newSnapshot);
    if (result.oldQueueId && result.oldQueueId !== result.queueEntry.queueId) {
      const oldSnapshot = await buildQueueSnapshot(prisma, result.oldQueueId, result.service.durationMinutes);
      emitQueueUpdate(result.appointment.serviceId, oldSnapshot);
    }
  });

  return { appointment: result.appointment, token: result.queueEntry.tokenLabel, position: result.queueEntry.position };
}

module.exports = { bookAppointment, cancelAppointment, rescheduleAppointment };
