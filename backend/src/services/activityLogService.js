const db = require('../config/db');
const actorContext = require('../middleware/actorContext');

class ActivityLogService {
  /**
   * Insert an action into activity_logs
   */
  async logActivity({ organizationId, userId, actorId, actorName, action, entityType, entityId, details }) {
    try {
      if (!organizationId) organizationId = 1;
      const targetUserId = userId || actorId || 1;
      const actId = actorId || userId || targetUserId;
      // The person at the keyboard (shared testing logins send their name), else the account's name.
      const ctx = actorContext.current();
      if (ctx) ctx.logged = true;
      const name = ctx?.actorName || actorName || 'System';
      const detailStr = typeof details === 'object' ? JSON.stringify(details) : (details || null);

      await db.query(
        `INSERT INTO activity_logs (organization_id, user_id, actor_id, actor_name, action, entity_type, entity_id, details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [organizationId, targetUserId, actId, name, action, entityType || 'general', entityId || null, detailStr]
      );
    } catch (err) {
      console.warn('[ActivityLogService] Warning logging activity:', err.message);
    }
  }

  /** The most recent change in the organisation, or to one record (entity type + id). */
  async lastChange(organizationId, { entityType, entityId } = {}) {
    const where = ['organization_id = ?'];
    const params = [organizationId];
    if (entityType) {
      where.push('entity_type = ?', 'entity_id = ?');
      params.push(entityType, entityId);
    }
    where.push("action <> 'PASSWORD_VIEWED'");
    const [[row]] = await db.query(
      `SELECT id, actor_name, action, entity_type, entity_id, created_at FROM activity_logs
       WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 1`,
      params
    );
    return row || null;
  }

  /** Who is online, every login that has acted, and what was done (newest first, 100 at a time). */
  async getTeamActivity({ userId, date, before, companyId } = {}) {
    const where = ['1 = 1'];
    const params = [];
    if (companyId) { where.push('a.organization_id = ?'); params.push(companyId); }
    if (userId) { where.push('a.actor_id = ?'); params.push(userId); }
    if (date) { // an India-time day; created_at is stored in UTC
      where.push("a.created_at >= ? - INTERVAL 330 MINUTE AND a.created_at < ? + INTERVAL 1 DAY - INTERVAL 330 MINUTE");
      params.push(`${date} 00:00:00`, `${date} 00:00:00`);
    }
    if (before) { where.push('a.id < ?'); params.push(before); }
    const [actions] = await db.query(
      `SELECT a.id, a.actor_id, a.actor_name, a.action, a.entity_type, a.entity_id, a.created_at, u.email, o.name AS company,
              CASE WHEN a.entity_type = 'employee' THEN CONCAT_WS(' ', e.first_name, e.last_name) END AS entity_name
         FROM activity_logs a LEFT JOIN users u ON u.id = a.actor_id
         LEFT JOIN organizations o ON o.id = a.organization_id
         LEFT JOIN employees e ON a.entity_type = 'employee' AND e.id = a.entity_id AND e.organization_id = a.organization_id
        WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT 100`, params);
    const [people] = await db.query(
      `SELECT u.id, u.email, CONCAT_WS(' ', u.first_name, u.last_name) AS name, MAX(a.created_at) AS last_action
         FROM activity_logs a JOIN users u ON u.id = a.actor_id
        GROUP BY u.id, u.email, u.first_name, u.last_name ORDER BY last_action DESC`);
    const [online] = await db.query(
      `SELECT p.session_id, p.display_name, p.page_label, p.last_seen, u.email, o.name AS company FROM presence_sessions p
         LEFT JOIN users u ON u.id = p.user_id LEFT JOIN organizations o ON o.id = p.organization_id
        WHERE p.last_seen >= ? ORDER BY p.last_seen DESC`,
      [new Date(Date.now() - 35 * 1000)]);
    const [companies] = await db.query('SELECT id, name FROM organizations WHERE deleted_at IS NULL ORDER BY name');
    return { actions, people, online, companies, more: actions.length === 100 };
  }

  /**
   * Retrieve activity logs
   */
  async getActivityLogs(organizationId, userId, isStaff = false) {
    try {
      let query;
      let params;

      if (isStaff) {
        query = `SELECT * FROM activity_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 50`;
        params = [organizationId];
      } else {
        query = `SELECT * FROM activity_logs 
                 WHERE organization_id = ? AND (user_id = ? OR actor_id = ?) 
                 ORDER BY created_at DESC LIMIT 50`;
        params = [organizationId, userId, userId];
      }

      const [rows] = await db.query(query, params);
      return rows;
    } catch (err) {
      console.warn('[ActivityLogService] Error fetching logs:', err.message);
      return [];
    }
  }
}

module.exports = new ActivityLogService();

