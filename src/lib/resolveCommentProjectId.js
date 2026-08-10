const prisma = require('./prisma');
const AppError = require('./AppError');

// Same idea as resolveTaskProjectId, one hop further: /comments/:commentId
// has neither a projectId nor a taskId in its URL, only a commentId. Walk
// comment -> task -> project in a single query via Prisma's include.
async function resolveCommentProjectId(req) {
  const comment = await prisma.comment.findUnique({
    where: { id: req.params.commentId },
    include: { task: true },
  });
  if (!comment) {
    throw new AppError('Comment not found', 404);
  }
  req.comment = comment;
  return comment.task.projectId;
}

module.exports = resolveCommentProjectId;
