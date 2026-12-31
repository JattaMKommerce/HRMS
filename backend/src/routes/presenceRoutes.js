const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticate } = require('../middleware/authMiddleware');
const activityLogService = require('../services/activityLogService');

/**
 * Who else is using the HRMS right now. Each open browser tab sends a heartbeat every few seconds
 * with the person's name and the page they are on; everyone in the organisation sees the others,
 * like the coloured markers in a shared spreadsheet. Works across server instances (it is in MySQL).
 */
router.use(authenticate);

const ACTIVE_MS = 35 * 1000;       // seen within this long = online
const FORGET_MS = 60 * 60 * 1000;  // older sessions are deleted
let lastCleanup = 0; // clearing on every heartbeat made open tabs lock each other out of the table
const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;
const clean = (value, max) => String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

// POST /presence/heartbeat { sessionId, path, label } → { people, lastAction }
router.post('/heartbeat', async (req, res, next) => {
  try {
    const sessionId = String(req.body?.sessionId || '');
    if (!SESSION_ID.test(sessionId)) {
      return res.status(400).json({ success: false, message: 'A valid sessionId is required.' });
    }
    const orgId = req.user.organization_id;
    const name = req.actorName || clean(req.body?.name, 60) || 'Someone';
    const now = new Date();

    await db.query(
      `INSERT INTO presence_sessions (session_id, organization_id, user_id, display_name, page_path, page_label, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE organization_id = VALUES(organization_id), user_id = VALUES(user_id),
         display_name = VALUES(display_name), page_path = VALUES(page_path), page_label = VALUES(page_label),
         last_seen = VALUES(last_seen)`,
      [sessionId, orgId, req.user.id, name, clean(req.body?.path, 255), clean(req.body?.label, 160), now]
    );
    if (now - lastCleanup > FORGET_MS) {
      lastCleanup = now;
      db.query('DELETE FROM presence_sessions WHERE last_seen < ?', [new Date(now - FORGET_MS)]).catch(() => {});
    }

    const [rows] = await db.query(
      `SELECT session_id, display_name, page_path, page_label, last_seen FROM presence_sessions
       WHERE organization_id = ? AND last_seen >= ? ORDER BY display_name, session_id`,
      [orgId, new Date(now - ACTIVE_MS)]
    );
    const lastAction = await activityLogService.lastChange(orgId).catch(() => null);

    res.json({
      success: true,
      people: rows.map(r => ({
        sessionId: r.session_id,
        name: r.display_name,
        path: r.page_path,
        label: r.page_label,
        lastSeen: r.last_seen,
        isMe: r.session_id === sessionId
      })),
      lastAction
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /presence/:sessionId: the tab signed out or closed
router.delete('/:sessionId', async (req, res, next) => {
  try {
    await db.query('DELETE FROM presence_sessions WHERE session_id = ? AND organization_id = ? AND user_id = ?',
      [req.params.sessionId, req.user.organization_id, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
