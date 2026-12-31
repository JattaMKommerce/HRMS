const db = require('../config/db');
const eventEmails = require('./email/eventEmails');

/**
 * Notification delivery.
 *
 * Every notification row belongs to exactly one user (notifications.user_id = users.id).
 * Recipients are resolved strictly: an employee target is looked up in `employees`, a user
 * target in `users`. A raw number is never used as a user id unless that user exists,
 * which previously sent alerts to the wrong person or to nobody.
 */
const ADMIN_ROLES = ['ORG_ADMIN', 'HR_ADMIN'];

class NotificationService {
  async _insert(orgId, userId, { title, message, type = 'general', actionUrl = null }) {
    await db.query(
      `INSERT INTO notifications (organization_id, user_id, title, message, type, action_url)
       VALUES (COALESCE(?, (SELECT MIN(id) FROM organizations)), ?, ?, ?, ?, ?)`,
      [orgId || null, userId, title, message, type, actionUrl]
    );
  }

  /** Find the user account behind an employee (id, employee code, email or { employee_id }). */
  async resolveEmployee(target) {
    if (target === null || target === undefined || target === '') return null;
    if (typeof target === 'object') {
      if (target.user_id) return this.resolveUser(target.user_id);
      target = target.employee_id || target.email || target.employee_code;
      if (!target) return null;
    }
    const key = String(target).trim();
    const cols = 'id, user_id, organization_id, email';
    let rows = [];
    if (/^\d+$/.test(key)) [rows] = await db.query(`SELECT ${cols} FROM employees WHERE id = ?`, [Number(key)]);
    if (!rows.length && key.includes('@')) [rows] = await db.query(`SELECT ${cols} FROM employees WHERE email = ?`, [key]);
    if (!rows.length && !/^\d+$/.test(key)) [rows] = await db.query(`SELECT ${cols} FROM employees WHERE employee_code = ?`, [key]);
    if (!rows.length) {
      // Not an employee record: allow an email that belongs to a user account.
      return key.includes('@') ? this.resolveUser(key) : null;
    }

    const emp = rows[0];
    if (emp.user_id) return { userId: emp.user_id, orgId: emp.organization_id };
    if (emp.email) {
      const [users] = await db.query('SELECT id, organization_id FROM users WHERE email = ?', [emp.email.trim()]);
      if (users.length) {
        // Repair the missing link so later lookups are direct.
        await db.query('UPDATE employees SET user_id = ? WHERE id = ?', [users[0].id, emp.id]).catch(() => {});
        return { userId: users[0].id, orgId: emp.organization_id || users[0].organization_id };
      }
    }
    return null;
  }

  /** Find a user account (users.id, email or { user_id }). */
  async resolveUser(target) {
    if (target === null || target === undefined || target === '') return null;
    if (typeof target === 'object') {
      if (target.user_id) target = target.user_id;
      else return this.resolveEmployee(target);
    }
    const key = String(target).trim();
    let rows = [];
    if (/^\d+$/.test(key)) [rows] = await db.query('SELECT id, organization_id FROM users WHERE id = ?', [Number(key)]);
    else if (key.includes('@')) [rows] = await db.query('SELECT id, organization_id FROM users WHERE email = ?', [key]);
    return rows.length ? { userId: rows[0].id, orgId: rows[0].organization_id } : null;
  }

  /** Backwards-compatible: resolve an employee first, then a user. */
  async resolveTarget(target) {
    const found = (await this.resolveEmployee(target)) || (await this.resolveUser(target));
    return found || { userId: null, orgId: null };
  }

  /** User ids of the admins who should act on employee requests in an organisation. */
  async getAdminUserIds(organizationId, { roles = ADMIN_ROLES, excludeUserId = null } = {}) {
    const [rows] = await db.query(
      `SELECT DISTINCT u.id FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
        WHERE u.organization_id = ? AND r.name IN (?)
          AND (u.status IS NULL OR u.status = 'active') AND u.deleted_at IS NULL`,
      [organizationId, roles]
    );
    let ids = rows.map(r => r.id);
    if (!ids.length) {
      // No admin in the organisation yet: route to platform super admins so nothing is lost.
      const [supers] = await db.query(
        `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id WHERE r.name = 'SUPER_ADMIN' AND u.deleted_at IS NULL`
      );
      ids = supers.map(r => r.id);
    }
    return ids.filter(id => id !== excludeUserId);
  }

  /** Notify the HR / organisation admins of an organisation. */
  async notifyAdmins(organizationId, payload, options = {}) {
    try {
      const ids = await this.getAdminUserIds(organizationId, options);
      for (const id of ids) await this._insert(organizationId, id, { actionUrl: '/app/dashboard', ...payload });
      return ids.length;
    } catch (err) {
      console.warn('[NotificationService] Failed to notify admins:', err.message);
      return 0;
    }
  }

  /** Notify one employee (employees.id, employee code, email or { employee_id }). */
  async notifyEmployee(employeeTarget, payload) {
    try {
      const found = await this.resolveEmployee(employeeTarget);
      if (!found) {
        console.warn('[NotificationService] No user account for employee target:', employeeTarget);
        return false;
      }
      await this._insert(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
      eventEmails.maybeEmail(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
      return true;
    } catch (err) {
      console.warn('[NotificationService] Failed to notify employee:', err.message);
      return false;
    }
  }

  /** Notify several employees, once each. */
  async notifyEmployees(employeeTargets = [], payload) {
    const seen = new Set();
    for (const target of employeeTargets) {
      try {
        const found = await this.resolveEmployee(target);
        if (found && !seen.has(found.userId)) {
          seen.add(found.userId);
          await this._insert(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
          eventEmails.maybeEmail(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
        }
      } catch (err) {
        console.warn('[NotificationService] Failed to notify employee in batch:', err.message);
      }
    }
    return seen.size;
  }

  /** Notify a user account (users.id or email). */
  async notifyUser(userTarget, payload) {
    try {
      const found = await this.resolveUser(userTarget);
      if (!found) {
        console.warn('[NotificationService] No user account for target:', userTarget);
        return false;
      }
      await this._insert(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
      eventEmails.maybeEmail(found.orgId, found.userId, { actionUrl: '/app/employee/dashboard', ...payload });
      return true;
    } catch (err) {
      console.warn('[NotificationService] Failed to notify user:', err.message);
      return false;
    }
  }

  /** Broadcast to every active member of one organisation. */
  async notifyOrganization(organizationId, { excludeUserId = null, ...payload }) {
    try {
      const [users] = await db.query(
        `SELECT id FROM users WHERE organization_id = ? AND deleted_at IS NULL
           AND (status IS NULL OR status = 'active') AND id <> ?`,
        [organizationId, excludeUserId || 0]
      );
      for (const u of users) await this._insert(organizationId, u.id, { actionUrl: '/app/employee/social', ...payload });
      return users.length;
    } catch (err) {
      console.warn('[NotificationService] Failed to notify organization:', err.message);
      return 0;
    }
  }
}

module.exports = new NotificationService();
module.exports.ADMIN_ROLES = ADMIN_ROLES;
