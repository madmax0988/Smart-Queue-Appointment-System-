const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { notFoundHandler, errorHandler } = require('./middleware/error');
const { createCorsOriginChecker } = require('./config/cors');

const authRoutes = require('./routes/auth.routes');
const organizationsRoutes = require('./routes/organizations.routes');
const servicesRoutes = require('./routes/services.routes');
const slotsRoutes = require('./routes/slots.routes');
const appointmentsRoutes = require('./routes/appointments.routes');
const queuesRoutes = require('./routes/queues.routes');
const notificationsRoutes = require('./routes/notifications.routes');
const chatRoutes = require('./routes/chat.routes');
const adminRoutes = require('./routes/admin.routes');

const app = express();

// Behind Render's/Vercel's reverse proxy, req.ip would otherwise be the proxy's
// address, putting every user in the same rate-limit bucket. Trust exactly one
// proxy hop so X-Forwarded-For yields the real client IP.
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: createCorsOriginChecker(process.env.CORS_ORIGIN), credentials: true }));
app.use(express.json({ limit: '1mb' }));

const rateLimitHandler = (req, res) => {
  res.status(429).json({ success: false, message: 'Too many attempts. Please wait a few minutes and try again.' });
};

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});
app.use('/api', apiLimiter);

// Separate limiters so a burst of registration attempts can't lock out
// someone trying to log in from the same IP, and vice versa.
// Only failed logins count (skipSuccessfulRequests), so normal users are never
// blocked, while password guessing from one IP is stopped after 10 misses.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});
const registerLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, handler: rateLimitHandler });
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/register', registerLimiter);

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/organizations', organizationsRoutes);
app.use('/api/services', servicesRoutes);
app.use('/api/slots', slotsRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/queues', queuesRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
