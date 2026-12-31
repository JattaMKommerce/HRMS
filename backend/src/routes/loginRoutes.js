const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const passwordVault = require('../services/passwordVault');
const activityLogService = require('../services/activityLogService');

// Every login in every company, for the developer only.
router.use(authenticate, authorizeRole('SUPER_ADMIN'));

const LOGINS = `
  SELECT u.id, u.email, u.status, u.organization_id, o.name AS company,
         TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS name,
         u.must_change_password = 1 AS is_temporary, u.password_changed_at,
         u.password_enc IS NOT NULL AS has_copy,
         (SELECT GROUP_CONCAT(r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles,
         (SELECT MAX(h.login_time) FROM login_history h WHERE h.user_id = u.id AND h.status = 'success') AS last_sign_in
    FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
   WHERE u.deleted_at IS NULL`;

const shape = (row) => {
  const roles = String(row.roles || '').split(',').filter(Boolean);
  // A developer login's password is never shown, to anyone.
  const developer = roles.includes('SUPER_ADMIN');
  const { has_copy: hasCopy, ...rest } = row;
  return { ...rest, roles, developer, is_temporary: Boolean(row.is_temporary), can_view: Boolean(hasCopy) && !developer };
};

// GET /api/logins: the list, without any passwords
router.get('/', async (req, res, next) => {
  try {
    const [rows] = await db.query(`${LOGINS} ORDER BY o.name, u.email`);
    res.json({ success: true, data: rows.map(shape) });
  } catch (error) {
    next(error);
  }
});

// GET /api/logins/:id/password: one password at a time, and each look is recorded
router.get('/:id/password', async (req, res, next) => {
  try {
    const [[row]] = await db.query(`${LOGINS} AND u.id = ?`, [parseInt(req.params.id, 10) || 0]);
    if (!row) return res.status(404).json({ success: false, message: 'Login not found.' });
    const login = shape(row);
    if (login.developer) return res.status(403).json({ success: false, message: 'Developer passwords cannot be viewed.' });
    const info = await passwordVault.lookup(login.id);
    if (!info?.password) return res.status(404).json({ success: false, message: 'No saved password for this login.' });

    const [[me]] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [req.user.id]);
    await activityLogService.logActivity({
      organizationId: req.user.organization_id,
      userId: req.user.id,
      actorId: req.user.id,
      actorName: `${me.first_name || ''} ${me.last_name || ''}`.trim() || me.email,
      action: 'PASSWORD_VIEWED',
      entityType: 'user',
      entityId: login.id,
      details: { email: login.email }
    });
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { password: info.password, is_temporary: info.is_temporary } });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
