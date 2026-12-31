const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');

// Read-only figures behind the developer's Platform pages, straight from the database.
router.use(authenticate, authorizeRole('SUPER_ADMIN'));

const rows = async (sql, params = []) => (await db.query(sql, params))[0];
const yes = (v) => (v ? 'On' : 'Off');

const SECTIONS = {
  organizations: () => rows(
    `SELECT o.name, o.status, o.email, o.industry, o.created_at,
            (SELECT COUNT(*) FROM employees e WHERE e.organization_id = o.id AND e.deleted_at IS NULL) AS employees,
            (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.deleted_at IS NULL) AS logins
       FROM organizations o WHERE o.deleted_at IS NULL ORDER BY o.name`),
  subscriptions: () => rows(
    `SELECT o.name AS company, p.name AS plan, s.status, s.billing_cycle, s.current_period_start, s.current_period_end
       FROM subscriptions s JOIN organizations o ON o.id = s.organization_id JOIN plans p ON p.id = s.plan_id ORDER BY s.id DESC`),
  payments: () => rows(
    `SELECT o.name AS company, p.amount, p.currency, p.status, p.payment_method, p.transaction_id, p.created_at
       FROM payments p JOIN organizations o ON o.id = p.organization_id ORDER BY p.id DESC LIMIT 200`),
  plans: () => rows('SELECT name, description, price_monthly, price_annual, max_employees, max_admins, is_active FROM plans ORDER BY price_monthly'),
  features: () => rows('SELECT feature_name AS name, description, is_global_enabled AS is_active, created_at FROM feature_flags ORDER BY feature_name'),
  'ai-usage': () => rows(
    `SELECT CONCAT_WS(' ', u.first_name, u.last_name) AS name, o.name AS company, COUNT(*) AS requests, MAX(a.created_at) AS last_used
       FROM ai_action_logs a JOIN users u ON u.id = a.user_id JOIN organizations o ON o.id = a.organization_id
      GROUP BY u.id, u.first_name, u.last_name, o.name ORDER BY requests DESC LIMIT 200`),
  audit: () => rows(
    `SELECT a.created_at, a.actor_name AS name, o.name AS company, a.action, a.entity_type, a.entity_id
       FROM activity_logs a LEFT JOIN organizations o ON o.id = a.organization_id ORDER BY a.id DESC LIMIT 300`),
  async health() {
    const started = process.hrtime.bigint();
    await db.query('SELECT 1');
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const jobs = await rows(
      `SELECT job_key, ran_at, result FROM automation_runs WHERE id IN (SELECT MAX(id) FROM automation_runs GROUP BY job_key) ORDER BY ran_at DESC`);
    return [
      { check: 'Database', status: 'Working', detail: `Answered in ${ms.toFixed(1)} ms` },
      { check: 'Server', status: 'Working', detail: `Started ${Math.round(process.uptime() / 60)} minute(s) ago, Node ${process.versions.node}` },
      { check: 'Memory', status: 'Working', detail: `${Math.round(process.memoryUsage().rss / 1048576)} MB in use` },
      ...jobs.map(j => ({ check: `Job: ${j.job_key.replace(/_/g, ' ')}`, status: /^Failed/.test(j.result || '') ? 'Failed' : 'Ran', detail: j.result || 'Done', at: j.ran_at }))
    ];
  },
  async settings() {
    return [
      { check: 'Mode', status: process.env.NODE_ENV === 'production' ? 'Live' : 'Development', detail: 'NODE_ENV on the server' },
      { check: 'Employee emails', status: yes(require('../services/email/eventEmails').enabled()), detail: 'EMPLOYEE_EVENT_EMAILS on the server' },
      { check: 'Shared testing logins', status: yes(require('../config/testing').sharedLoginsEnabled()), detail: 'Shown on the sign-in page while testing' }
    ];
  }
};

router.get('/:section', async (req, res, next) => {
  try {
    const load = Object.hasOwn(SECTIONS, req.params.section) ? SECTIONS[req.params.section] : null;
    if (!load) return res.status(404).json({ success: false, message: 'Page not found' });
    res.json({ success: true, data: await load() });
  } catch (err) { next(err); }
});

module.exports = router;
