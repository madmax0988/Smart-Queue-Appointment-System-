const { parseExpiryToMs } = require('../services/jwt.service');

const COOKIE_NAME = 'sq_refresh';
// Only sent to the auth endpoints, never to the rest of the API.
const COOKIE_PATH = '/api/auth';

function cookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true, // not readable from JavaScript, so XSS cannot steal it
    secure: isProd,
    // The deployed frontend (Vercel) and API (Render) are different sites.
    sameSite: isProd ? 'none' : 'lax',
    path: COOKIE_PATH,
  };
}

function setRefreshCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: parseExpiryToMs(process.env.JWT_REFRESH_EXPIRES_IN),
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

function readRefreshCookie(req) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

module.exports = { COOKIE_NAME, setRefreshCookie, clearRefreshCookie, readRefreshCookie };
