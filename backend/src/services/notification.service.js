const prisma = require('../config/db');

const { toPublicSnapshot } = require('./queue.service');

let io = null;

function attachSocketServer(socketServer) {
  io = socketServer;
}

async function notify(userId, message, type) {
  const notification = await prisma.notification.create({
    data: { userId, message, type },
  });

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', notification);
  }

  return notification;
}

/**
 * Two audiences, two rooms, same event name. Staff/admin sockets sit in
 * `queue-staff:<id>` and get the full snapshot (customer names, entry ids);
 * everyone else sits in `queue:<id>` and gets the sanitized one. A socket is
 * only ever in one of the two, so a client can't receive both payloads.
 */
function emitQueueUpdate(serviceId, queueSnapshot) {
  if (io) {
    io.to(`queue-staff:${serviceId}`).emit('queue:updated', queueSnapshot);
    io.to(`queue:${serviceId}`).emit('queue:updated', toPublicSnapshot(queueSnapshot));
  }
}

function emitToUser(userId, event, payload) {
  if (io) {
    io.to(`user:${userId}`).emit(event, payload);
  }
}

module.exports = { attachSocketServer, notify, emitQueueUpdate, emitToUser };
