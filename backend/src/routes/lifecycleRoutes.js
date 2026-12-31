const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const lifecycle = require('../services/lifecycleService');

const HR = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];
const hr = authorizeRole(...HR);
const actions = authorizeRole(...HR, 'MANAGER');
const settle = authorizeRole(...HR, 'FINANCE');

router.use(authenticate);

/** Run a handler with the organisation and the acting person's name, and send its result as data. */
const run = (fn, status = 200) => async (req, res, next) => {
  try {
    const [[u]] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [req.user.id]);
    const actor = { id: req.user.id, name: req.actorName || [u?.first_name, u?.last_name].filter(Boolean).join(' ') || u?.email || 'HR' };
    res.status(status).json({ success: true, data: await fn(req.user.organization_id, req, actor) });
  } catch (err) { next(err); }
};

router.get('/people', authorizeRole(...HR, 'MANAGER', 'FINANCE', 'PAYROLL_MANAGER'), run(async (org, req) => {
  const data = await lifecycle.people(org);
  // Managers start promotions and transfers; pay is for HR, finance and payroll.
  if (!req.user.roles.some(r => r !== 'MANAGER' && r !== 'EMPLOYEE')) data.employees.forEach(e => { delete e.gross_salary; });
  return data;
}));

router.get('/actions', actions, run(org => lifecycle.list(org, 'action')));
router.post('/actions', actions, run((org, req, actor) => lifecycle.createAction(org, req.body, actor), 201));
router.patch('/actions/:id', hr, run((org, req, actor) => lifecycle.decideAction(org, req.params.id, req.body.status, req.body.note, actor)));

router.get('/relations', hr, run(org => lifecycle.list(org, 'relation')));
router.post('/relations', hr, run((org, req, actor) => lifecycle.createCase(org, req.body, actor), 201));
router.patch('/relations/:id', hr, run((org, req, actor) => lifecycle.updateCase(org, req.params.id, req.body, actor)));

router.get('/settlements', settle, run(org => lifecycle.listSettlements(org)));
router.get('/settlements/suggest/:employeeId', settle, run((org, req) => lifecycle.suggestSettlement(org, req.params.employeeId, req.query.last_day)));
router.post('/settlements', settle, run((org, req, actor) => lifecycle.createSettlement(org, req.body, actor), 201));
router.put('/settlements/:id', settle, run((org, req, actor) => lifecycle.editSettlement(org, req.params.id, req.body, actor)));
router.patch('/settlements/:id', settle, run((org, req, actor) => lifecycle.moveSettlement(org, req.params.id, req.body.status, req.body.note, actor)));

module.exports = router;
