const express = require('express');
const router = express.Router();
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const employeeHistory = require('../services/employeeHistoryService');

// Sign-ins, devices and locations of the company's own employees: HR and admins only.
router.use(authenticate, authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    res.json({ success: true, data: await employeeHistory.people(req.user.organization_id) });
  } catch (error) { next(error); }
});

// GET /api/employee-history/12?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/:id', async (req, res, next) => {
  try {
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? v : null);
    const from = day(req.query.from);
    const to = day(req.query.to);
    if (from && to && from > to) return res.status(400).json({ success: false, message: 'The "from" date must be before the "to" date.' });
    const data = await employeeHistory.history(req.user.organization_id, parseInt(req.params.id, 10) || 0, { from, to });
    if (!data) return res.status(404).json({ success: false, message: 'Employee not found' });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

module.exports = router;
