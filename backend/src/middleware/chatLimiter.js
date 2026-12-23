const rateLimit = require('express-rate-limit');

/**
 * Per-USER limit on chat messages (not per IP: users behind one office/NAT
 * shouldn't share a quota, and one user mustn't dodge it by switching network).
 * Must run after `authenticate` so req.user is set. Configurable via
 * CHAT_RATE_LIMIT_MAX (messages) per 15 minutes; defaults to 30.
 */
function createChatLimiter({ max = Number(process.env.CHAT_RATE_LIMIT_MAX) || 30, windowMs = 15 * 60 * 1000 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `chat:${req.user.id}`,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message: 'You\'re sending messages too quickly. Please wait a few minutes before chatting again.',
      });
    },
  });
}

module.exports = { createChatLimiter };
