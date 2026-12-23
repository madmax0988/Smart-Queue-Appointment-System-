const { createCorsOriginChecker } = require('../src/config/cors');

function isAllowed(checker, origin) {
  let allowed = false;
  checker(origin, (_error, result) => {
    allowed = result;
  });
  return allowed;
}

describe('createCorsOriginChecker', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('allows localhost and 127.0.0.1 frontend origins outside production', () => {
    process.env.NODE_ENV = 'development';
    const checker = createCorsOriginChecker('https://app.example.com');

    expect(isAllowed(checker, 'http://localhost:5173')).toBe(true);
    expect(isAllowed(checker, 'http://127.0.0.1:5173')).toBe(true);
  });

  it('does not allow loopback frontend origins in production unless configured', () => {
    process.env.NODE_ENV = 'production';
    const checker = createCorsOriginChecker('https://app.example.com');

    expect(isAllowed(checker, 'http://localhost:5173')).toBe(false);
    expect(isAllowed(checker, 'http://127.0.0.1:5173')).toBe(false);
    expect(isAllowed(checker, 'https://app.example.com')).toBe(true);
  });

  it('does not allow unconfigured Vercel origins that share the configured slug prefix', () => {
    process.env.NODE_ENV = 'production';
    const checker = createCorsOriginChecker('https://smart-queue-appointment-system.vercel.app');

    expect(isAllowed(checker, 'https://smart-queue-appointment-system-attacker.vercel.app')).toBe(false);
  });
});
