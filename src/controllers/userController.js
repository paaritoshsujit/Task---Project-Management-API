const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');

function toPublicUser(user) {
  const { passwordHash, ...publicUser } = user;
  return publicUser;
}

async function getMe(req, res) {
  // req.user only carries the id from the token — always re-fetch the
  // current row rather than trust anything else about a decoded token,
  // since the profile may have changed since the token was issued.
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) {
    throw new AppError('User not found', 404);
  }
  res.json(toPublicUser(user));
}

async function updateMe(req, res) {
  const { name, email } = req.body;

  if (email) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== req.user.id) {
      throw new AppError('Email already in use', 409);
    }
  }

  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { name, email }, // Prisma ignores keys whose value is undefined
  });

  res.json(toPublicUser(user));
}

module.exports = { getMe, updateMe };
