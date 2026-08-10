const { Router } = require('express');
const requireAuth = require('../middleware/requireAuth');
const validate = require('../middleware/validate');
const { updateMeSchema } = require('../validators/userValidators');
const userController = require('../controllers/userController');

const router = Router();

router.get('/me', requireAuth, userController.getMe);
router.patch('/me', requireAuth, validate(updateMeSchema), userController.updateMe);

module.exports = router;
