const { Router } = require('express');
const requireProjectRole = require('../middleware/requireProjectRole');
const validate = require('../middleware/validate');
const { addMemberSchema, updateMemberRoleSchema } = require('../validators/projectMemberValidators');
const projectMemberController = require('../controllers/projectMemberController');

// mergeParams: true — this router is mounted at /projects/:projectId/members,
// and without this it wouldn't see :projectId on req.params at all (child
// routers don't inherit the parent's params by default in Express).
const router = Router({ mergeParams: true });

router.post('/', requireProjectRole('OWNER'), validate(addMemberSchema), projectMemberController.addMember);
router.get('/', requireProjectRole('VIEWER'), projectMemberController.listMembers);
router.patch(
  '/:userId',
  requireProjectRole('OWNER'),
  validate(updateMemberRoleSchema),
  projectMemberController.updateMemberRole
);
router.delete('/:userId', requireProjectRole('OWNER'), projectMemberController.removeMember);

module.exports = router;
