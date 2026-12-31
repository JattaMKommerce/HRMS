const express = require('express');
const router = express.Router();
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const activityLogService = require('../services/activityLogService');

router.use(authenticate);

// GET /api/activity-logs (or /activity-logs)
router.get('/', async (req, res, next) => {
  try {
    const roles = Array.isArray(req.user.roles) ? req.user.roles : (req.user.role ? [req.user.role] : []);
    const isStaff = roles.some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'ADMIN'].includes(r)) || req.user.role === 'admin';
    const logs = await activityLogService.getActivityLogs(req.user.organization_id || 1, req.user.id, isStaff);
    res.json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
});

// GET /api/activity-logs/team?user_id=&date=YYYY-MM-DD&before=: everything everyone did (developer only)
router.get('/team', authorizeRole('SUPER_ADMIN'), async (req, res, next) => {
  try {
    const { user_id: userId, date, before } = req.query;
    res.json({ success: true, data: await activityLogService.getTeamActivity({
      companyId: parseInt(req.query.company_id, 10) || null,
      userId: parseInt(userId, 10) || null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : null,
      before: parseInt(before, 10) || null
    }) });
  } catch (error) {
    next(error);
  }
});

// GET /api/activity-logs/last?entity_type=employee&entity_id=12: who changed this record last
router.get('/last', async (req, res, next) => {
  try {
    const entityType = String(req.query.entity_type || '').slice(0, 100);
    const entityId = parseInt(req.query.entity_id, 10);
    if (!entityType || !Number.isInteger(entityId)) {
      return res.status(400).json({ success: false, message: 'entity_type and entity_id are required.' });
    }
    const last = await activityLogService.lastChange(req.user.organization_id || 1, { entityType, entityId });
    res.json({ success: true, data: last });
  } catch (error) {
    next(error);
  }
});

module.exports = router;

