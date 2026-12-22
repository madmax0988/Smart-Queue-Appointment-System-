const { validateEnv, assertEnv } = require('../src/config/env');

const good = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@host:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  CORS_ORIGIN: 'https://app.example.com',
  LLM_API_KEY: 'k',
  LLM_MODEL: 'm',
};

describe('validateEnv', () => {
  it('accepts a complete production config with no warnings', () => {
    expect(validateEnv(good)).toEqual({ errors: [], warnings: [] });
  });

  it('requires DATABASE_URL and JWT_ACCESS_SECRET', () => {
    const { errors } = validateEnv({ NODE_ENV: 'development' });
    expect(errors.join(' ')).toMatch(/DATABASE_URL is required/);
    expect(errors.join(' ')).toMatch(/JWT_ACCESS_SECRET is required/);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(validateEnv({ ...good, DATABASE_URL: 'mysql://x' }).errors[0]).toMatch(/postgresql/);
  });

  it('refuses placeholder and short secrets in production', () => {
    expect(validateEnv({ ...good, JWT_ACCESS_SECRET: 'change_this_access_secret' }).errors[0]).toMatch(/placeholder/);
    expect(validateEnv({ ...good, JWT_ACCESS_SECRET: 'short-but-not-placeholder' }).errors[0]).toMatch(/at least 32/);
  });

  it('only warns about weak secrets outside production', () => {
    const r = validateEnv({ ...good, NODE_ENV: 'development', JWT_ACCESS_SECRET: 'change_this_access_secret' });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(' ')).toMatch(/weak/);
  });

  it('requires CORS_ORIGIN in production only', () => {
    const { CORS_ORIGIN, ...noCors } = good;
    expect(validateEnv(noCors).errors[0]).toMatch(/CORS_ORIGIN/);
    expect(validateEnv({ ...noCors, NODE_ENV: 'development' }).errors).toEqual([]);
  });

  it('validates durations, port and chat limit', () => {
    const { errors } = validateEnv({ ...good, JWT_ACCESS_EXPIRES_IN: '15 minutes', PORT: 'abc', CHAT_RATE_LIMIT_MAX: '-3' });
    expect(errors).toHaveLength(3);
  });

  it('treats the AI assistant as optional (warning, not error)', () => {
    const r = validateEnv({ ...good, LLM_API_KEY: undefined });
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/AI assistant/);
    expect(validateEnv({ ...good, LLM_API_KEY: 'your-gemini-api-key' }).warnings[0]).toMatch(/placeholder/);
  });

  it('does not require the unused JWT_REFRESH_SECRET', () => {
    expect(validateEnv(good).errors).toEqual([]);
  });
});

describe('assertEnv', () => {
  const mkLog = () => ({ warn: jest.fn(), error: jest.fn() });

  it('exits with code 1 and lists every problem', () => {
    const log = mkLog();
    const exit = jest.fn();
    assertEnv({ NODE_ENV: 'production' }, { log, exit });
    expect(exit).toHaveBeenCalledWith(1);
    const msg = log.error.mock.calls[0][0];
    expect(msg).toMatch(/DATABASE_URL/);
    expect(msg).toMatch(/JWT_ACCESS_SECRET/);
    expect(msg).toMatch(/CORS_ORIGIN/);
  });

  it('does not exit when only warnings are present', () => {
    const log = mkLog();
    const exit = jest.fn();
    assertEnv({ ...good, LLM_API_KEY: undefined }, { log, exit });
    expect(exit).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalled();
  });
});
