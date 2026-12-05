const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/authMiddleware');
const messages = require('../services/messagesService');

// Everyone signed in to an organisation can message their colleagues.
router.use(authenticate, (req, res, next) => {
  if (!req.user?.organization_id) return res.status(403).json({ success: false, message: 'Messages are available inside a company account.' });
  next();
});

const handle = (fn) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await fn(req.user.organization_id, Number(req.user.id), req) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    next(err);
  }
};
const userParam = (req) => Number(req.params.userId) || 0;

router.get('/', handle((org, me) => messages.inbox(org, me)));
router.get('/unread', handle((org, me) => messages.unreadCount(org, me)));
router.get('/people', handle((org, me, req) => messages.people(org, me, String(req.query.search || ''))));
router.get('/group', handle((org, me, req) => messages.groupMessages(org, me, { afterId: Number(req.query.after) || 0 })));
router.post('/group', handle((org, me, req) => messages.sendGroup(org, me, req.body?.body)));
router.get('/with/:userId', handle((org, me, req) => messages.conversation(org, me, userParam(req), { afterId: Number(req.query.after) || 0 })));
router.post('/with/:userId', handle((org, me, req) => messages.send(org, me, userParam(req), req.body?.body)));

module.exports = router;
