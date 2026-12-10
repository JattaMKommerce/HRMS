const db = require('../config/db');

/**
 * Inbox actions on the signed-in user's own notifications: mark unread, delete, bulk actions, clear read.
 * Every query is limited to user_id = req.user.id, so nobody can touch someone else's notifications.
 */
const cleanIds = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 500);

async function unreadCount(userId) {
  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [userId]);
  return Number(n) || 0;
}

module.exports = {
  async markUnread(req, res, next) {
    try {
      const [r] = await db.query('UPDATE notifications SET is_read = FALSE WHERE id = ? AND user_id = ?', [Number(req.params.id) || 0, req.user.id]);
      res.json({ success: true, affected: r.affectedRows, unread: await unreadCount(req.user.id) });
    } catch (err) { next(err); }
  },

  async remove(req, res, next) {
    try {
      const [r] = await db.query('DELETE FROM notifications WHERE id = ? AND user_id = ?', [Number(req.params.id) || 0, req.user.id]);
      res.json({ success: true, affected: r.affectedRows, unread: await unreadCount(req.user.id) });
    } catch (err) { next(err); }
  },

  /** body: { ids: number[], action: 'read' | 'unread' | 'delete' } */
  async bulk(req, res, next) {
    try {
      const ids = cleanIds(req.body?.ids);
      const action = req.body?.action;
      if (!ids.length) return res.status(400).json({ success: false, message: 'Select at least one notification.' });
      if (!['read', 'unread', 'delete'].includes(action)) return res.status(400).json({ success: false, message: 'Unknown action.' });
      const marks = ids.map(() => '?').join(',');
      const sql = action === 'delete'
        ? `DELETE FROM notifications WHERE user_id = ? AND id IN (${marks})`
        : `UPDATE notifications SET is_read = ${action === 'read' ? 'TRUE' : 'FALSE'} WHERE user_id = ? AND id IN (${marks})`;
      const [r] = await db.query(sql, [req.user.id, ...ids]);
      res.json({ success: true, affected: r.affectedRows, unread: await unreadCount(req.user.id) });
    } catch (err) { next(err); }
  },

  async clearRead(req, res, next) {
    try {
      const [r] = await db.query('DELETE FROM notifications WHERE user_id = ? AND is_read = 1', [req.user.id]);
      res.json({ success: true, affected: r.affectedRows, unread: await unreadCount(req.user.id) });
    } catch (err) { next(err); }
  }
};
