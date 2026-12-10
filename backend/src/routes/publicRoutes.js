const express = require('express');
const rateLimit = require('express-rate-limit');
const leadController = require('../controllers/leadController');
const careersController = require('../controllers/careersController');

const router = express.Router();

// Public website endpoints (no authentication). Kept tightly rate limited.
const demoRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many demo requests from this network. Please try again in a few minutes.'
  }
});

router.post('/demo-requests', demoRequestLimiter, leadController.createDemoRequest);

// Careers form on jattamkommerce.com → Recruitment pipeline
const careersLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many applications from this network. Please try again in a few minutes.' }
});
router.post('/careers/apply', careersLimiter, careersController.uploadResume, careersController.apply);
// Open jobs for the public apply page (/jobs/:id), which HR shares on LinkedIn, Naukri, Indeed, Apna…
router.get('/jobs', careersController.listJobs);
router.get('/jobs/:id', careersController.getJob);


module.exports = router;
