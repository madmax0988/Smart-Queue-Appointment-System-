require('dotenv').config();

// Fail fast, with a readable message, before touching the database or network.
require('./config/env').assertEnv();

const http = require('http');
const app = require('./app');
const prisma = require('./config/db');
const initSockets = require('./sockets');
const { createShutdown } = require('./shutdown');

const PORT = process.env.PORT || 4000;

const server = http.createServer(app);
const io = initSockets(server);

server.listen(PORT, () => {
  console.log(`Smart Queue backend listening on port ${PORT}`);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled promise rejection:', err);
});

const shutdown = createShutdown({ server, io, prisma });
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
