const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');
const rateLimit = require('express-rate-limit');

const isProd = process.env.NODE_ENV === 'production';

// Brute-force protection is per account (IP + identifier), so a whole office signing in from one
// Wi-Fi network at 9:30 is not locked out. The per-IP cap only stops floods.
const accountKey = (req) => {
  const id = String(req.body?.identifier || req.body?.email || req.body?.employee_id || req.body?.challenge || '').trim().toLowerCase();
  return `${rateLimit.ipKeyGenerator(req.ip)}|${id.slice(0, 80)}`;
};
const tooMany = { success: false, message: 'Too many sign-in attempts. Please wait a few minutes and try again.' };
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 10 : 5000,
  keyGenerator: accountKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany
});
const ipFloodLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 600 : 50000,
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany
});

const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour window
  max: isProd ? 5 : 5000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { 
    success: false, 
    message: 'Too many organization registration attempts from this IP. Please try again after an hour.' 
  }
});

// router.use(authLimiter); // Removed global rate limiter to prevent /me from getting rate limited during dev reloads

router.post('/login', ipFloodLimiter, authLimiter, authController.login);
// Code sign-in (SMS/email) is built but switched off; set OTP_LOGIN_ENABLED=true to use it.
const otpEnabled = (req, res, next) => (process.env.OTP_LOGIN_ENABLED === 'true'
  ? next()
  : res.status(404).json({ success: false, message: 'Sign in with your email or Employee ID and password.' }));
router.post('/otp/request', otpEnabled, ipFloodLimiter, authLimiter, authController.requestOtp);
router.post('/otp/verify', otpEnabled, ipFloodLimiter, authLimiter, authController.verifyOtp);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.post('/register-organization', registrationLimiter, authController.registerOrganization);

// Account Activation routes (public)
router.get('/verify-activation', authController.verifyActivationToken);
router.post('/verify-activation', authController.verifyActivationToken);
router.post('/activate-account', ipFloodLimiter, authLimiter, authController.activateAccount);

// Protected routes
router.get('/me', authenticate, authController.getCurrentUser);

module.exports = router;
