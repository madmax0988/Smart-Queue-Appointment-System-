const { createCorsOriginChecker } = require('../config/cors');

/**
 * The refresh cookie is sent automatically by the browser, so cookie-based
 * endpoints reject requests whose Origin header names a site we don't serve.
 * Requests with no Origin (same-origin, curl, tests) are allowed.
 */
function requireAllowedOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();
  const check = createCorsOriginChecker(process.env.CORS_ORIGIN);
  let allowed = false;
  check(origin, (_err, ok) => { allowed = !!ok; });
  if (!allowed) return res.status(403).json({ success: false, message: 'Origin not allowed' });
  return next();
}

module.exports = requireAllowedOrigin;
