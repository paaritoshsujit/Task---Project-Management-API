const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');
const { hasMinRole } = require('../lib/roles');

// getProjectId defaults to reading `:projectId` from the route — true for
// project-scoped routes like /projects/:projectId and
// /projects/:projectId/tasks. Task- and comment-scoped routes (e.g.
// PATCH /tasks/:taskId) don't have a projectId in the URL at all, so those
// routes pass a custom resolver, e.g. (req) => taskId's project via a lookup.
function requireProjectRole(minRole, getProjectId = (req) => req.params.projectId) {
  return async (req, res, next) => {
    const projectId = await getProjectId(req);

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new AppError('Project not found', 404);
    }

    const membership = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: req.user.id } },
    });

    if (!membership || !hasMinRole(membership.role, minRole)) {
      throw new AppError('You do not have permission to perform this action', 403);
    }

    // Downstream controllers can reuse this instead of re-querying.
    req.project = project;
    req.projectRole = membership.role;
    next();
  };
}

module.exports = requireProjectRole;
