const { Router } = require('express');
const requireProjectRole = require('../middleware/requireProjectRole');
const validate = require('../middleware/validate');
const { createCommentSchema, listCommentsQuerySchema } = require('../validators/commentValidators');
const commentController = require('../controllers/commentController');
const resolveTaskProjectId = require('../lib/resolveTaskProjectId');

// mergeParams: true — mounted at /tasks/:taskId/comments, needs the
// parent's :taskId. Reuses resolveTaskProjectId from step 9 unchanged: it
// only ever reads req.params.taskId, so nesting depth doesn't matter to it.
const router = Router({ mergeParams: true });

// VIEWER, not EDITOR: commenting is discussion, not task editing — anyone
// on the project can participate, unlike creating/editing the task itself.
router.post(
  '/',
  requireProjectRole('VIEWER', resolveTaskProjectId),
  validate(createCommentSchema),
  commentController.createComment
);
router.get(
  '/',
  requireProjectRole('VIEWER', resolveTaskProjectId),
  validate(listCommentsQuerySchema, 'query'),
  commentController.listComments
);

module.exports = router;
