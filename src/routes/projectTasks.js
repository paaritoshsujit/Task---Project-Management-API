const { Router } = require('express');
const requireProjectRole = require('../middleware/requireProjectRole');
const validate = require('../middleware/validate');
const { createTaskSchema, listTasksQuerySchema } = require('../validators/taskValidators');
const taskController = require('../controllers/taskController');

// mergeParams: true — mounted at /projects/:projectId/tasks, needs the
// parent's :projectId for requireProjectRole's default resolver.
const router = Router({ mergeParams: true });

router.post('/', requireProjectRole('EDITOR'), validate(createTaskSchema), taskController.createTask);
router.get(
  '/',
  requireProjectRole('VIEWER'),
  validate(listTasksQuerySchema, 'query'),
  taskController.listTasks
);

module.exports = router;
