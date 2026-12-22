// Values copied from .env.example. Deploying with one of these would let anyone
// forge access tokens, so they're refused in production.
const PLACEHOLDER_SECRETS = new Set(['change_this_access_secret', 'change_this_refresh_secret', 'secret', 'changeme']);
const MIN_SECRET_LENGTH_PROD = 32;
const DURATION = /^\d+[smhd]$/;

/**
 * Checks a process.env-like object. Returns { errors, warnings }: errors mean
 * the server must not start; warnings are logged and the server continues.
 * Pure (no process access, no exit) so it can be unit-tested.
 */
function validateEnv(env) {
  const errors = [];
  const warnings = [];
  const production = env.NODE_ENV === 'production';

  if (!env.DATABASE_URL) {
    errors.push('DATABASE_URL is required (PostgreSQL connection string).');
  } else if (!/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) {
    errors.push('DATABASE_URL must start with postgresql://');
  }

  const secret = env.JWT_ACCESS_SECRET;
  if (!secret) {
    errors.push('JWT_ACCESS_SECRET is required (used to sign access tokens).');
  } else if (production) {
    if (PLACEHOLDER_SECRETS.has(secret)) errors.push('JWT_ACCESS_SECRET is still a placeholder from .env.example; set a long random value.');
    else if (secret.length < MIN_SECRET_LENGTH_PROD) errors.push(`JWT_ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH_PROD} characters in production (got ${secret.length}).`);
  } else if (PLACEHOLDER_SECRETS.has(secret) || secret.length < 16) {
    warnings.push('JWT_ACCESS_SECRET is weak; fine for local development, never for a deployment.');
  }

  for (const key of ['JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN']) {
    if (env[key] && !DURATION.test(env[key])) errors.push(`${key} must look like 15m, 12h or 7d (got "${env[key]}").`);
  }

  if (env.PORT && !(Number.isInteger(Number(env.PORT)) && Number(env.PORT) > 0 && Number(env.PORT) < 65536)) {
    errors.push(`PORT must be a number between 1 and 65535 (got "${env.PORT}").`);
  }

  if (production && !env.CORS_ORIGIN) {
    errors.push('CORS_ORIGIN is required in production (comma-separated list of allowed frontend origins).');
  }

  if (env.CHAT_RATE_LIMIT_MAX && !(Number.isInteger(Number(env.CHAT_RATE_LIMIT_MAX)) && Number(env.CHAT_RATE_LIMIT_MAX) > 0)) {
    errors.push(`CHAT_RATE_LIMIT_MAX must be a positive integer (got "${env.CHAT_RATE_LIMIT_MAX}").`);
  }

  // Optional feature: the app works without the AI assistant.
  if (!env.LLM_API_KEY || !env.LLM_MODEL) {
    warnings.push('LLM_API_KEY / LLM_MODEL not set: the AI assistant will answer "not configured".');
  } else if (env.LLM_API_KEY === 'your-gemini-api-key') {
    warnings.push('LLM_API_KEY is still the placeholder from .env.example: the AI assistant will not work.');
  }

  return { errors, warnings };
}

/** Validates process.env at startup; exits with a readable message on errors. */
function assertEnv(env = process.env, { log = console, exit = process.exit } = {}) {
  const { errors, warnings } = validateEnv(env);
  warnings.forEach((w) => log.warn(`[config] warning: ${w}`));
  if (errors.length) {
    log.error(`\n[config] Cannot start - fix the following environment problems:\n${errors.map((e) => `  - ${e}`).join('\n')}\n`);
    exit(1);
  }
}

module.exports = { validateEnv, assertEnv };
