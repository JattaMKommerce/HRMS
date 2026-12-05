const express = require('express');
const router = express.Router();
const performanceController = require('../controllers/performanceController');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');

router.use(authenticate);

// Employee portal: anyone signed in sees and acknowledges their own reviews and goals.
router.get('/my', performanceController.getMine);
router.post('/my/reviews/:id/acknowledge', performanceController.acknowledgeMine);

router.use(authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'));

router.get('/stats', performanceController.getPerformanceStats);

// Cycles
router.get('/cycles', performanceController.getCycles);
router.post('/cycles', performanceController.createCycle);
router.put('/cycles/:id', performanceController.updateCycle);

// Goals
router.get('/goals', performanceController.getGoals);
router.post('/goals', performanceController.createGoal);
router.put('/goals/:id', performanceController.updateGoal);

// Reviews
router.get('/reviews', performanceController.getReviews);
router.post('/reviews', performanceController.createReview);
router.patch('/reviews/:id/submit', performanceController.submitReview);

// Performance improvement plans
router.get('/pips', performanceController.getPips);
router.post('/pips', performanceController.createPip);
router.post('/pips/:id/close', performanceController.closePip);

module.exports = router;
