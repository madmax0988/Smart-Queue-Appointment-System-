const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { attachSocketServer } = require('../services/notification.service');
const { createCorsOriginChecker } = require('../config/cors');
const prisma = require('../config/db');

/**
 * Joins the right queue room for this socket (see emitQueueUpdate). Staff are
 * only allowed into the full-detail room for services they're assigned to;
 * admins for any service. Everyone else gets the sanitized room.
 */
async function handleQueueSubscribe(socket, serviceId) {
  if (typeof serviceId !== 'string') return;
  const { id, role } = socket.user;
  let staffView = role === 'ADMIN';
  if (role === 'STAFF') {
    const assignment = await prisma.staffAssignment.findFirst({ where: { staffId: id, serviceId } });
    staffView = !!assignment;
  }
  // Leave the other room first so a socket can never receive both payloads.
  socket.leave(staffView ? `queue:${serviceId}` : `queue-staff:${serviceId}`);
  socket.join(staffView ? `queue-staff:${serviceId}` : `queue:${serviceId}`);
}

function initSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: createCorsOriginChecker(process.env.CORS_ORIGIN), credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required'));
    try {
      const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
      socket.user = { id: payload.sub, role: payload.role };
      next();
    } catch (err) {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);

    socket.on('queue:subscribe', (serviceId) => {
      handleQueueSubscribe(socket, serviceId).catch((err) => console.error('queue:subscribe failed:', err));
    });

    socket.on('queue:unsubscribe', (serviceId) => {
      if (typeof serviceId !== 'string') return;
      socket.leave(`queue:${serviceId}`);
      socket.leave(`queue-staff:${serviceId}`);
    });
  });

  attachSocketServer(io);
  return io;
}

module.exports = initSockets;
module.exports.handleQueueSubscribe = handleQueueSubscribe;
