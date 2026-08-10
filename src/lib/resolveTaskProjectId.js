const prisma = require('./prisma');
const AppError = require('./AppError');

// Passed as requireProjectRole's getProjectId for /tasks/:taskId routes,
// which have no projectId in the URL at all — only a taskId. Resolves the
// parent project by looking the task up, and stashes it on req.task so the
// controller doesn't need to fetch it again.
async function resolveTaskProjectId(req) {
  const task = await prisma.task.findUnique({ where: { id: req.params.taskId } });
  if (!task) {
    throw new AppError('Task not found', 404);
  }
  req.task = task;
  return task.projectId;
}

module.exports = resolveTaskProjectId;
