const { Router } = require('express');
const validate = require('../middleware/validate');
const authRateLimiter = require('../middleware/authRateLimiter');
const { registerSchema, loginSchema } = require('../validators/authValidators');
const authController = require('../controllers/authController');

const router = Router();

router.use(authRateLimiter);

router.post('/register', validate(registerSchema), authController.register);
router.post('/login', validate(loginSchema), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

module.exports = router;
