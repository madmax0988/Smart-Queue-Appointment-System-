const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signAccessToken, issueRefreshToken, rotateRefreshToken, revokeRefreshToken } = require('../services/jwt.service');
const { setRefreshCookie, clearRefreshCookie, readRefreshCookie } = require('../utils/refreshCookie');

const toPublicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role });

const register = asyncHandler(async (req, res) => {
  // Public sign-up always creates a CUSTOMER. Staff accounts are created by an
  // admin via POST /api/admin/staff; any `role` sent here is ignored.
  const { name, email, password } = req.body;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError('An account with this email already exists', 409);

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { name, email, passwordHash, role: 'CUSTOMER' },
  });

  const accessToken = signAccessToken(user);
  setRefreshCookie(res, await issueRefreshToken(user));

  res.status(201).json({ success: true, data: { user: toPublicUser(user), accessToken } });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new AppError('Invalid email or password', 401);

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) throw new AppError('Invalid email or password', 401);

  const accessToken = signAccessToken(user);
  setRefreshCookie(res, await issueRefreshToken(user));

  res.json({ success: true, data: { user: toPublicUser(user), accessToken } });
});

const refresh = asyncHandler(async (req, res) => {
  // The refresh token lives in an HttpOnly cookie and is never exposed to JS.
  const refreshToken = readRefreshCookie(req);
  if (!refreshToken) throw new AppError('Not signed in', 401);

  const result = await rotateRefreshToken(refreshToken);
  if (!result) {
    clearRefreshCookie(res);
    throw new AppError('Invalid or expired refresh token', 401);
  }

  setRefreshCookie(res, result.refreshToken);
  res.json({
    success: true,
    data: { user: toPublicUser(result.user), accessToken: result.accessToken },
  });
});

const logout = asyncHandler(async (req, res) => {
  const refreshToken = readRefreshCookie(req);
  if (refreshToken) await revokeRefreshToken(refreshToken);
  clearRefreshCookie(res);
  res.json({ success: true, data: null });
});

const me = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) throw new AppError('User not found', 404);
  res.json({ success: true, data: toPublicUser(user) });
});

const updateMe = asyncHandler(async (req, res) => {
  let user;
  try {
    user = await prisma.user.update({
      where: { id: req.user.id },
      data: { name: req.body.name },
    });
  } catch (err) {
    if (err.code === 'P2025') throw new AppError('User not found', 404);
    throw err;
  }

  res.json({
    success: true,
    data: {
      user: toPublicUser(user),
      accessToken: signAccessToken(user),
    },
  });
});

module.exports = { register, login, refresh, logout, me, updateMe };
