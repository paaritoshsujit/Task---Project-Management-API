const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');

const memberUserSelect = { id: true, name: true, email: true };

async function addMember(req, res) {
  const { email, role } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AppError('No user found with that email', 404);
  }

  const existing = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: req.project.id, userId: user.id } },
  });
  if (existing) {
    throw new AppError('User is already a member of this project', 409);
  }

  const member = await prisma.projectMember.create({
    data: { projectId: req.project.id, userId: user.id, role },
    include: { user: { select: memberUserSelect } },
  });

  res.status(201).json(member);
}

async function listMembers(req, res) {
  const members = await prisma.projectMember.findMany({
    where: { projectId: req.project.id },
    include: { user: { select: memberUserSelect } },
  });

  res.json({ data: members });
}

async function updateMemberRole(req, res) {
  const { userId } = req.params;
  const { role } = req.body;

  // The owner's ProjectMember row is permanently tied to Project.ownerId —
  // requireProjectRole checks ProjectMember, not ownerId, so demoting this
  // row would silently strip the owner's access while Project.ownerId still
  // claims they own it. Ownership transfer isn't in the PRD; not supporting
  // it here rather than half-supporting it.
  if (userId === req.project.ownerId) {
    throw new AppError("Cannot change the project owner's role", 400);
  }

  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: req.project.id, userId } },
  });
  if (!membership) {
    throw new AppError('User is not a member of this project', 404);
  }

  const updated = await prisma.projectMember.update({
    where: { projectId_userId: { projectId: req.project.id, userId } },
    data: { role },
    include: { user: { select: memberUserSelect } },
  });

  res.json(updated);
}

async function removeMember(req, res) {
  const { userId } = req.params;

  if (userId === req.project.ownerId) {
    throw new AppError('Cannot remove the project owner', 400);
  }

  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: req.project.id, userId } },
  });
  if (!membership) {
    throw new AppError('User is not a member of this project', 404);
  }

  await prisma.projectMember.delete({
    where: { projectId_userId: { projectId: req.project.id, userId } },
  });

  res.status(204).send();
}

module.exports = { addMember, listMembers, updateMemberRole, removeMember };
