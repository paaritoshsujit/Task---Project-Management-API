const { Router } = require('express');
const requireAuth = require('../middleware/requireAuth');
const requireProjectRole = require('../middleware/requireProjectRole');
const validate = require('../middleware/validate');
const {
  createProjectSchema,
  updateProjectSchema,
  listProjectsQuerySchema,
} = require('../validators/projectValidators');
const projectController = require('../controllers/projectController');

const router = Router();

router.use(requireAuth); // every project route requires being logged in

router.post('/', validate(createProjectSchema), projectController.createProject);
router.get('/', validate(listProjectsQuerySchema, 'query'), projectController.listProjects);
router.get('/:projectId', requireProjectRole('VIEWER'), projectController.getProject);
router.patch(
  '/:projectId',
  requireProjectRole('OWNER'),
  validate(updateProjectSchema),
  projectController.updateProject
);
router.delete('/:projectId', requireProjectRole('OWNER'), projectController.deleteProject);

// requireAuth above already covers everything matched by this router,
// including these nested routes — no need to reapply it here.
router.use('/:projectId/members', require('./projectMembers'));
router.use('/:projectId/tasks', require('./projectTasks'));

module.exports = router;
