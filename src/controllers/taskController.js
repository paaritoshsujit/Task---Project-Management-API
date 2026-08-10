const prisma = require('../lib/prisma');
const AppError = require('../lib/AppError');

async function assertAssigneeIsMember(projectId, userId) {
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  if (!membership) {
    throw new AppError('Assignee must be a member of this project', 400);
  }
}

async function createTask(req, res) {
  const { title, description, status, priority, assigneeId, dueDate } = req.body;

  if (assigneeId) {
    await assertAssigneeIsMember(req.project.id, assigneeId);
  }

  const task = await prisma.task.create({
    data: { projectId: req.project.id, title, description, status, priority, assigneeId, dueDate },
  });

  res.set('ETag', `"${task.version}"`);
  res.status(201).json(task);
}

async function listTasks(req, res) {
  const { page, limit, status, priority, assigneeId, sortBy, sortOrder } = req.validatedQuery;

  const where = {
    projectId: req.project.id,
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(assigneeId ? { assigneeId } : {}),
  };

  // KNOWN LIMITATION: sortBy=priority sorts alphabetically ("HIGH" < "LOW" <
  // "MEDIUM"), not by logical rank (LOW < MEDIUM < HIGH). TaskPriority has
  // no native enum type on SQLite — it's stored as plain TEXT, so Prisma's
  // orderBy does a string sort with no awareness of the schema's declared
  // enum order. See LEARNING_LOG.md step 9 for the fix options considered.
  const [data, total] = await Promise.all([
    prisma.task.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
    }),
    prisma.task.count({ where }),
  ]);

  res.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

function getTask(req, res) {
  // resolveTaskProjectId (run by requireProjectRole) already fetched this.
  res.set('ETag', `"${req.task.version}"`);
  res.json(req.task);
}

async function updateTask(req, res) {
  const ifMatch = req.headers['if-match'];
  if (!ifMatch) {
    // 428, not 400/409 — this is the HTTP status code specifically defined
    // for "you must send a conditional header to do this" (RFC 6585).
    throw new AppError('If-Match header is required to update a task', 428);
  }

  const expectedVersion = Number(ifMatch.replace(/"/g, ''));
  if (!Number.isInteger(expectedVersion)) {
    throw new AppError('If-Match header must be a valid version number', 400);
  }

  const { title, description, status, priority, assigneeId, dueDate } = req.body;

  if (assigneeId) {
    await assertAssigneeIsMember(req.project.id, assigneeId);
  }

  // The WHERE clause checking version alongside id is what makes this
  // atomic: the update only touches a row if nobody else changed it since
  // the client last read it. No separate read-then-write race window.
  const { count } = await prisma.task.updateMany({
    where: { id: req.task.id, version: expectedVersion },
    data: { title, description, status, priority, assigneeId, dueDate, version: { increment: 1 } },
  });

  if (count === 0) {
    // 412, the standard code for "your If-Match precondition failed" —
    // distinct from a generic 409, and tells the client exactly what
    // happened: refetch the current version and retry.
    throw new AppError('Task was modified by someone else — refetch and retry', 412);
  }

  const updated = await prisma.task.findUnique({ where: { id: req.task.id } });
  res.set('ETag', `"${updated.version}"`);
  res.json(updated);
}

async function deleteTask(req, res) {
  await prisma.task.delete({ where: { id: req.task.id } }); // cascades comments
  res.status(204).send();
}

module.exports = { createTask, listTasks, getTask, updateTask, deleteTask };
