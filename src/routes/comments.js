const { Router } = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireProjectRole = require('../middleware/requireProjectRole');
const commentController = require('../controllers/commentController');
const resolveCommentProjectId = require('../lib/resolveCommentProjectId');

// Mounted directly at /comments (not nested under /tasks), so it needs its
// own requireAuth.
const router = Router();

router.use(requireAuth);

// VIEWER here just confirms "you're on this project at all" — the finer
// author-or-owner rule lives in the controller, see commentController.js.
router.delete('/:commentId', requireProjectRole('VIEWER', resolveCommentProjectId), commentController.deleteComment);

module.exports = router;
