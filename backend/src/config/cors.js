const LOCAL_DEVELOPMENT_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);

function buildAllowedOriginMatchers(originsEnv, fallback) {
  const configured = (originsEnv || fallback)
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return configured.map((origin) => (candidate) => candidate === origin);
}

function createCorsOriginChecker(originsEnv, fallback = 'http://localhost:5173') {
  const matchers = buildAllowedOriginMatchers(originsEnv, fallback);

  if (process.env.NODE_ENV !== 'production') {
    matchers.push((candidate) => LOCAL_DEVELOPMENT_ORIGINS.has(candidate));
  }

  return (requestOrigin, callback) => {
    // No Origin header: same-origin requests, curl, server-to-server, etc.
    if (!requestOrigin) return callback(null, true);
    const allowed = matchers.some((matches) => matches(requestOrigin));
    callback(null, allowed);
  };
}

module.exports = { createCorsOriginChecker };
