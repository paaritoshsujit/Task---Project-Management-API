const { Router } = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireProjectRole = require('../middleware/requireProjectRole');
const validate = require('../middleware/validate');
const { updateTaskSchema } = require('../validators/taskValidators');
const taskController = require('../controllers/taskController');
const resolveTaskProjectId = require('../lib/resolveTaskProjectId');

// Unlike projectTasks.js, this router is mounted directly at /tasks (not
// nested under /projects), so it needs its own requireAuth.
const router = Router();

router.use(requireAuth);

router.get('/:taskId', requireProjectRole('VIEWER', resolveTaskProjectId), taskController.getTask);
router.patch(
  '/:taskId',
  requireProjectRole('EDITOR', resolveTaskProjectId),
  validate(updateTaskSchema),
  taskController.updateTask
);
router.delete(
  '/:taskId',
  requireProjectRole('EDITOR', resolveTaskProjectId),
  taskController.deleteTask
);

// requireAuth above already covers this nested route too.
router.use('/:taskId/comments', require('./taskComments'));

module.exports = router;
