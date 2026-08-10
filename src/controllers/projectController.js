const prisma = require('../lib/prisma');

async function createProject(req, res) {
  const { name, description } = req.body;

  const project = await prisma.project.create({
    data: {
      name,
      description,
      ownerId: req.user.id,
      // The creator must also get a ProjectMember row — requireProjectRole
      // only ever checks ProjectMember, never Project.ownerId directly.
      members: { create: [{ userId: req.user.id, role: 'OWNER' }] },
    },
  });

  res.status(201).json(project);
}

async function listProjects(req, res) {
  const { page, limit, filter } = req.validatedQuery;

  // Scoped to projects the caller is actually a member of — there's no
  // single resource here for requireProjectRole to check, so the query
  // itself is the authorization boundary.
  const where = {
    members: { some: { userId: req.user.id } },
    ...(filter === 'owned' ? { ownerId: req.user.id } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.project.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.project.count({ where }),
  ]);

  res.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

function getProject(req, res) {
  // requireProjectRole('VIEWER') already fetched and attached this.
  res.json(req.project);
}

async function updateProject(req, res) {
  const { name, description } = req.body;

  const project = await prisma.project.update({
    where: { id: req.project.id },
    data: { name, description },
  });

  res.json(project);
}

async function deleteProject(req, res) {
  await prisma.project.delete({ where: { id: req.project.id } }); // cascades members + tasks
  res.status(204).send();
}

module.exports = { createProject, listProjects, getProject, updateProject, deleteProject };
