/**
 * Graceful shutdown for SIGTERM/SIGINT (Render sends SIGTERM on every deploy):
 * stop accepting connections, let in-flight requests finish, close sockets and
 * the database pool, then exit. A hard timeout guarantees the process still
 * ends if something hangs. Dependencies are injected so it can be unit-tested.
 */
function createShutdown({ server, io, prisma, timeoutMs = 10000, exit = process.exit, log = console }) {
  let shuttingDown = false;
  return async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    log.log(`[shutdown] ${signal} received, closing...`);

    const force = setTimeout(() => {
      log.error('[shutdown] timed out waiting for connections to close; forcing exit');
      exit(1);
    }, timeoutMs);
    force.unref?.();

    try {
      if (io) await new Promise((resolve) => io.close(resolve));
      if (server.listening) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      await prisma.$disconnect();
      clearTimeout(force);
      log.log('[shutdown] clean exit');
      exit(0);
    } catch (err) {
      clearTimeout(force);
      log.error('[shutdown] error while closing:', err);
      exit(1);
    }
  };
}

module.exports = { createShutdown };
