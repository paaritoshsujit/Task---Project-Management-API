const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../lib/tokens');

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true, // not readable by client-side JS — the whole point vs. localStorage
  sameSite: 'strict', // never sent on cross-site requests — blunts CSRF
  secure: process.env.NODE_ENV === 'production', // HTTPS-only outside local dev
  path: '/auth', // only sent back to /auth/* routes, not every request in the API
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days — mirrors JWT_REFRESH_EXPIRES_IN
};

function toPublicUser(user) {
  const { passwordHash, ...publicUser } = user;
  return publicUser;
}

function issueTokenPair(res, userId) {
  const accessToken = signAccessToken(userId);
  const refreshToken = signRefreshToken(userId);
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, REFRESH_COOKIE_OPTIONS);
  return accessToken;
}

async function register(req, res) {
  const { name, email, password } = req.body;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError('Email already registered', 409);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({ data: { name, email, passwordHash } });

  const accessToken = issueTokenPair(res, user.id);
  res.status(201).json({ user: toPublicUser(user), accessToken });
}

async function login(req, res) {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  // Same generic error and status for "no such user" and "wrong password" —
  // distinguishing them would let an attacker enumerate registered emails.
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError('Invalid email or password', 401);
  }

  const accessToken = issueTokenPair(res, user.id);
  res.json({ user: toPublicUser(user), accessToken });
}

async function refresh(req, res) {
  const token = req.cookies[REFRESH_COOKIE_NAME];
  if (!token) {
    throw new AppError('Missing refresh token', 401);
  }

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401);
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user) {
    throw new AppError('Invalid or expired refresh token', 401);
  }

  // Stateless by design: we only verify the signature, never check it against
  // a server-side record. That means we also never rotate it here — rotation
  // requires remembering "this exact token was already used", which is state.
  const accessToken = signAccessToken(user.id);
  res.json({ accessToken });
}

function logout(req, res) {
  // Nothing to revoke server-side — there's no record of this token to delete.
  // This only removes the cookie from the browser that asked to log out; the
  // token itself remains cryptographically valid until it naturally expires.
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
  res.status(204).send();
}

module.exports = { register, login, refresh, logout };
