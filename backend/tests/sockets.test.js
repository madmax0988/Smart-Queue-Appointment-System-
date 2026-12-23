const { disconnectAtExpiry } = require('../src/sockets');

describe('socket access-token expiration', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('disconnects a socket as soon as its access token expires', () => {
    jest.useFakeTimers();
    const socket = { disconnect: jest.fn(), once: jest.fn() };
    const expiresAt = Date.now() + 1000;

    disconnectAtExpiry(socket, expiresAt);
    jest.advanceTimersByTime(999);
    expect(socket.disconnect).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnects sockets without a finite expiration immediately', () => {
    const socket = { disconnect: jest.fn(), once: jest.fn() };

    disconnectAtExpiry(socket, Number.NaN);

    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});
