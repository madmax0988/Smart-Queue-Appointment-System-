const { createShutdown } = require('../src/shutdown');

function fakes({ closeError, serverListening = true } = {}) {
  const calls = [];
  return {
    calls,
    server: {
      listening: serverListening,
      close: (cb) => { calls.push('server.close'); cb(closeError); },
    },
    io: { close: (cb) => { calls.push('io.close'); cb(); } },
    prisma: { $disconnect: async () => { calls.push('prisma.disconnect'); } },
    exit: jest.fn(),
    log: { log: jest.fn(), error: jest.fn() },
  };
}

describe('createShutdown', () => {
  it('closes sockets, then the HTTP server, then the database, and exits 0', async () => {
    const f = fakes();
    await createShutdown(f)('SIGTERM');
    expect(f.calls).toEqual(['io.close', 'server.close', 'prisma.disconnect']);
    expect(f.exit).toHaveBeenCalledWith(0);
  });

  it('runs only once if signalled twice', async () => {
    const f = fakes();
    const shutdown = createShutdown(f);
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(f.calls.filter((c) => c === 'prisma.disconnect')).toHaveLength(1);
    expect(f.exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 if closing fails', async () => {
    const f = fakes({ closeError: new Error('boom') });
    await createShutdown(f)('SIGTERM');
    expect(f.exit).toHaveBeenCalledWith(1);
    expect(f.log.error).toHaveBeenCalled();
  });

  it('forces exit 1 if connections never drain', async () => {
    jest.useFakeTimers();
    const f = fakes();
    f.server.close = () => { /* never calls back */ };
    createShutdown({ ...f, timeoutMs: 5000 })('SIGTERM');
    await jest.advanceTimersByTimeAsync(5001);
    expect(f.exit).toHaveBeenCalledWith(1);
    jest.useRealTimers();
  });

  it('skips closing a server that is not listening', async () => {
    const f = fakes({ serverListening: false });
    await createShutdown(f)('SIGTERM');
    expect(f.calls).toEqual(['io.close', 'prisma.disconnect']);
  });
});
