const db = require('../config/db');

/**
 * Internal messages: one-to-one chats between people in the same organisation (employees, HR,
 * admins), plus the company-wide group chat (team_chat_messages, channel 'general').
 */

const GROUP = 'general';
const MAX_LEN = 4000;
const fail = (status, message) => Object.assign(new Error(message), { status });

const ADMIN_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'PAYROLL_MANAGER', 'FINANCE'];

/** Everyone who can be messaged in an organisation, with a display name and a short label. */
const PEOPLE_SQL = `
  SELECT u.id AS user_id,
         TRIM(CONCAT_WS(' ', COALESCE(e.first_name, u.first_name), COALESCE(e.last_name, u.last_name))) AS name,
         e.id AS employee_id, e.employee_code, e.profile_image_url AS avatar,
         d.name AS department, deg.name AS designation,
         (SELECT GROUP_CONCAT(r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
  FROM users u
  LEFT JOIN employees e ON e.user_id = u.id AND e.deleted_at IS NULL
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations deg ON deg.id = e.designation_id
  WHERE u.organization_id = ? AND u.deleted_at IS NULL AND (u.status IS NULL OR u.status = 'active')
    AND (e.id IS NULL OR e.status IN ('active', 'probation', 'notice_period', 'on_leave'))`;

function label(p) {
  const roles = String(p.roles || '').split(',');
  if (p.designation) return p.designation;
  if (roles.includes('ORG_ADMIN') || roles.includes('SUPER_ADMIN')) return 'Admin';
  if (roles.includes('HR_ADMIN')) return 'HR';
  if (roles.includes('MANAGER')) return 'Manager';
  return p.department || 'Team member';
}
const shape = (p) => ({
  user_id: p.user_id,
  name: p.name || 'Team member',
  label: label(p),
  avatar: p.avatar || null,
  employee_code: p.employee_code || null,
  is_staff: String(p.roles || '').split(',').some(r => ADMIN_ROLES.includes(r))
});

const pair = (a, b) => (a < b ? [a, b] : [b, a]);

class MessagesService {
  async person(orgId, userId) {
    const [[p]] = await db.query(`${PEOPLE_SQL} AND u.id = ?`, [orgId, userId]);
    return p ? shape(p) : null;
  }

  async people(orgId, me, search = '') {
    const params = [orgId, me];
    let sql = `${PEOPLE_SQL} AND u.id <> ?`;
    if (search.trim()) {
      const like = `%${search.trim()}%`;
      sql += ` AND (CONCAT_WS(' ', COALESCE(e.first_name, u.first_name), COALESCE(e.last_name, u.last_name)) LIKE ? OR e.employee_code LIKE ? OR deg.name LIKE ? OR d.name LIKE ?)`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY name LIMIT 200';
    const [rows] = await db.query(sql, params);
    return rows.map(shape);
  }

  /** The inbox list: the company group first, then direct chats, newest first. */
  async inbox(orgId, me) {
    const [threads] = await db.query(
      `SELECT t.id, t.last_message, t.last_message_at, t.last_sender_id,
              IF(t.user_low = ?, t.user_high, t.user_low) AS other_id,
              (SELECT COUNT(*) FROM direct_messages m WHERE m.thread_id = t.id AND m.recipient_id = ? AND m.read_at IS NULL) AS unread
       FROM direct_threads t
       WHERE t.organization_id = ? AND (t.user_low = ? OR t.user_high = ?) AND t.last_message_at IS NOT NULL
       ORDER BY t.last_message_at DESC LIMIT 200`,
      [me, me, orgId, me, me]
    );
    const people = new Map();
    if (threads.length) {
      const ids = [...new Set(threads.map(t => t.other_id))];
      const [rows] = await db.query(`${PEOPLE_SQL} AND u.id IN (${ids.map(() => '?').join(',')})`, [orgId, ...ids]);
      rows.forEach(r => people.set(r.user_id, shape(r)));
    }
    const direct = threads
      .filter(t => people.has(t.other_id))
      .map(t => ({
        type: 'direct', thread_id: t.id, person: people.get(t.other_id),
        last_message: t.last_message, last_message_at: t.last_message_at,
        last_from_me: t.last_sender_id === me, unread: Number(t.unread) || 0
      }));
    return { group: await this.groupSummary(orgId, me), direct };
  }

  async groupSummary(orgId, me) {
    const [[last]] = await db.query(
      `SELECT id, sender_name, message, created_at, user_id FROM team_chat_messages
        WHERE organization_id = ? AND channel = ? ORDER BY id DESC LIMIT 1`, [orgId, GROUP]);
    const [[read]] = await db.query('SELECT last_read_id FROM chat_group_reads WHERE user_id = ? AND channel = ?', [me, GROUP]);
    const [[{ n }]] = await db.query(
      `SELECT COUNT(*) AS n FROM team_chat_messages
        WHERE organization_id = ? AND channel = ? AND id > ? AND user_id <> ?`, [orgId, GROUP, read?.last_read_id || 0, me]);
    return {
      type: 'group', name: 'Everyone at the company',
      last_message: last ? `${last.user_id === me ? 'You' : String(last.sender_name).split(' ')[0]}: ${last.message}`.slice(0, 200) : null,
      last_message_at: last?.created_at || null,
      unread: Number(n) || 0
    };
  }

  async unreadCount(orgId, me) {
    const [[{ n }]] = await db.query(
      'SELECT COUNT(*) AS n FROM direct_messages WHERE organization_id = ? AND recipient_id = ? AND read_at IS NULL', [orgId, me]);
    const group = await this.groupSummary(orgId, me);
    return { direct: Number(n) || 0, group: group.unread, total: (Number(n) || 0) + group.unread };
  }

  // ── one-to-one ───────────────────────────────────────────────────────────
  async conversation(orgId, me, otherId, { afterId = 0 } = {}) {
    const other = await this.person(orgId, otherId);
    if (!other || otherId === me) throw fail(404, 'That person is not available to message.');
    const [low, high] = pair(me, otherId);
    const [[thread]] = await db.query(
      'SELECT id FROM direct_threads WHERE organization_id = ? AND user_low = ? AND user_high = ?', [orgId, low, high]);
    let messages = [];
    if (thread) {
      const [rows] = afterId
        ? await db.query(
          `SELECT id, sender_id, body, read_at, created_at FROM direct_messages
            WHERE thread_id = ? AND id > ? ORDER BY id LIMIT 500`, [thread.id, afterId])
        : await db.query(
          `SELECT * FROM (SELECT id, sender_id, body, read_at, created_at FROM direct_messages
            WHERE thread_id = ? ORDER BY id DESC LIMIT 300) x ORDER BY id`, [thread.id]);
      messages = rows.map(m => ({ ...m, from_me: m.sender_id === me }));
      await db.query('UPDATE direct_messages SET read_at = NOW() WHERE thread_id = ? AND recipient_id = ? AND read_at IS NULL', [thread.id, me]);
    }
    return { person: other, thread_id: thread?.id || null, messages };
  }

  async send(orgId, me, otherId, text) {
    const body = String(text || '').trim();
    if (!body) throw fail(400, 'Message is empty.');
    if (body.length > MAX_LEN) throw fail(400, `Message is too long (max ${MAX_LEN} characters).`);
    if (otherId === me) throw fail(400, 'You cannot message yourself.');
    const other = await this.person(orgId, otherId);
    if (!other) throw fail(404, 'That person is not available to message.');
    const sender = await this.person(orgId, me);

    const [low, high] = pair(me, otherId);
    await db.query(
      'INSERT IGNORE INTO direct_threads (organization_id, user_low, user_high) VALUES (?, ?, ?)', [orgId, low, high]);
    const [[thread]] = await db.query(
      'SELECT id FROM direct_threads WHERE organization_id = ? AND user_low = ? AND user_high = ?', [orgId, low, high]);
    // Only the first unread message in a run raises a notification, so a busy chat does not flood the bell.
    const [[{ waiting }]] = await db.query(
      'SELECT COUNT(*) AS waiting FROM direct_messages WHERE thread_id = ? AND recipient_id = ? AND read_at IS NULL', [thread.id, otherId]);
    const [r] = await db.query(
      'INSERT INTO direct_messages (thread_id, organization_id, sender_id, recipient_id, body) VALUES (?, ?, ?, ?, ?)',
      [thread.id, orgId, me, otherId, body]);
    await db.query(
      'UPDATE direct_threads SET last_message = ?, last_message_at = NOW(), last_sender_id = ? WHERE id = ?',
      [body.slice(0, 500), me, thread.id]);

    if (!Number(waiting)) {
      const notificationService = require('./notificationService');
      notificationService.notifyUser(otherId, {
        title: `New message from ${sender?.name || 'a colleague'}`,
        message: body.slice(0, 180),
        type: 'message',
        actionUrl: other.is_staff ? `/app/messages?u=${me}` : `/app/employee/messages?u=${me}`
      }).catch(() => {});
    }
    const [[msg]] = await db.query('SELECT id, sender_id, body, read_at, created_at FROM direct_messages WHERE id = ?', [r.insertId]);
    return { ...msg, from_me: true, thread_id: thread.id };
  }

  // ── company group ────────────────────────────────────────────────────────
  async groupMessages(orgId, me, { afterId = 0 } = {}) {
    const [rows] = afterId
      ? await db.query(
        `SELECT id, user_id, sender_name, sender_role, sender_avatar, message AS body, created_at FROM team_chat_messages
          WHERE organization_id = ? AND channel = ? AND id > ? ORDER BY id LIMIT 500`, [orgId, GROUP, afterId])
      : await db.query(
        `SELECT * FROM (SELECT id, user_id, sender_name, sender_role, sender_avatar, message AS body, created_at FROM team_chat_messages
          WHERE organization_id = ? AND channel = ? ORDER BY id DESC LIMIT 300) x ORDER BY id`, [orgId, GROUP]);
    if (rows.length) {
      const lastId = rows[rows.length - 1].id;
      await db.query(
        `INSERT INTO chat_group_reads (user_id, channel, last_read_id) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))`, [me, GROUP, lastId]);
    }
    return rows.map(m => ({ ...m, from_me: m.user_id === me }));
  }

  async sendGroup(orgId, me, text) {
    const body = String(text || '').trim();
    if (!body) throw fail(400, 'Message is empty.');
    if (body.length > MAX_LEN) throw fail(400, `Message is too long (max ${MAX_LEN} characters).`);
    const p = await this.person(orgId, me);
    if (!p) throw fail(403, 'Your account cannot post here.');
    const role = p.is_staff ? (p.label === 'Admin' ? 'ADMIN' : 'HR') : 'EMPLOYEE';
    const [r] = await db.query(
      `INSERT INTO team_chat_messages (organization_id, user_id, employee_id, sender_name, sender_role, sender_avatar, message, channel)
       SELECT ?, ?, (SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL LIMIT 1), ?, ?, ?, ?, ?`,
      [orgId, me, me, p.name, role, p.avatar, body, GROUP]);
    await db.query(
      `INSERT INTO chat_group_reads (user_id, channel, last_read_id) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))`, [me, GROUP, r.insertId]);
    const [[m]] = await db.query(
      'SELECT id, user_id, sender_name, sender_role, sender_avatar, message AS body, created_at FROM team_chat_messages WHERE id = ?', [r.insertId]);
    return { ...m, from_me: true };
  }
}

module.exports = new MessagesService();
