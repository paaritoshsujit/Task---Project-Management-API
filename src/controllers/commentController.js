const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');

const authorSelect = { id: true, name: true, email: true };

async function createComment(req, res) {
  const { body } = req.body;

  const comment = await prisma.comment.create({
    data: { taskId: req.task.id, authorId: req.user.id, body },
    include: { author: { select: authorSelect } },
  });

  res.status(201).json(comment);
}

async function listComments(req, res) {
  const { page, limit } = req.validatedQuery;
  const where = { taskId: req.task.id };

  const [data, total] = await Promise.all([
    prisma.comment.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'asc' }, // oldest first — comments read like a conversation
      include: { author: { select: authorSelect } },
    }),
    prisma.comment.count({ where }),
  ]);

  res.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

async function deleteComment(req, res) {
  // requireProjectRole('VIEWER', ...) only confirmed the caller is *some*
  // project member — that's not fine-grained enough for delete. The actual
  // rule is "your own comment, or you're the project owner moderating it."
  // A rank-based role check can't express that, so it's enforced here.
  const isAuthor = req.comment.authorId === req.user.id;
  const isProjectOwner = req.project.ownerId === req.user.id;

  if (!isAuthor && !isProjectOwner) {
    throw new AppError('Only the comment author or the project owner can delete this comment', 403);
  }

  await prisma.comment.delete({ where: { id: req.comment.id } });
  res.status(204).send();
}

module.exports = { createComment, listComments, deleteComment };
