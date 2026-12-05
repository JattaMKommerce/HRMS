const express = require('express');
const router = express.Router();
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const { getHrDashboard } = require('../services/hrDashboardService');

router.use(authenticate);

// The HR dashboard: workforce numbers, everything waiting for action, trends.
router.get('/hr', authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    res.json({ success: true, data: await getHrDashboard(req.user.organization_id) });
  } catch (err) { next(err); }
});

module.exports = router;
