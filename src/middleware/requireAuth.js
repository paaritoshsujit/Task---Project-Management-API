const AppError = require('../lib/AppError');
const { verifyAccessToken } = require('../lib/tokens');

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new AppError('Missing or malformed Authorization header', 401);
  }

  const token = header.slice('Bearer '.length);

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new AppError('Invalid or expired access token', 401);
  }

  req.user = { id: payload.sub };
  next();
}

module.exports = requireAuth;
