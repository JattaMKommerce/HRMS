const express = require('express');
const router = express.Router();
const employeePortalController = require('../controllers/employeePortalController');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');

router.use(authenticate);

router.get('/', employeePortalController.getMyNotifications);
router.patch('/:id/read', employeePortalController.markNotificationRead);
router.patch('/read-all', employeePortalController.markAllNotificationsRead);
const notificationInbox = require('../controllers/notificationInboxController');
router.patch('/:id/unread', notificationInbox.markUnread);
router.post('/bulk', notificationInbox.bulk);
router.delete('/read', notificationInbox.clearRead);
router.delete('/:id', notificationInbox.remove);

// Send notification to employee or user (Admin actions)
router.post('/send', authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'), async (req, res, next) => {
  try {
    const notificationService = require('../services/notificationService');
    const { employee_id, user_id, email, target, title, message, type, action_url } = req.body;
    const recipient = employee_id ? { employee_id } : user_id ? { user_id } : (email || target);

    if (!recipient) {
      return res.status(400).json({ success: false, message: 'Target recipient (employee_id or user_id) is required' });
    }

    const delivered = await notificationService.notifyEmployee(recipient, {
      title: title || 'Administration Notice',
      message: message || 'You have an update from HR Administration.',
      type: type || 'general',
      actionUrl: action_url || '/app/employee/profile'
    });

    if (!delivered) {
      return res.status(404).json({ success: false, message: 'That person does not have an HRMS login yet, so the notification could not be delivered.' });
    }
    res.json({ success: true, message: 'Notification sent successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
