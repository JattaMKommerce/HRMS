const express = require('express');
const router = express.Router();
const employeePortalController = require('../controllers/employeePortalController');
const { authenticate } = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');

// Apply auth middleware to all employee portal routes
router.use(authenticate);
router.use(async (req, res, next) => {
  try {
    await employeePortalController.resolveEmployeeId(req);
  } catch (e) {
    console.warn('[EmployeePortal] Error resolving employee id:', e.message);
  }
  next();
});

// Aggregated Dashboard
router.get('/dashboard', employeePortalController.getDashboard);

// Profile
router.get('/profile', employeePortalController.getMyProfile);
router.put('/profile', employeePortalController.updateMyProfile);
router.post('/photo', upload.single('photo'), employeePortalController.uploadMyPhoto);

// Attendance
router.get('/attendance/today', employeePortalController.getTodayAttendance);
router.get('/attendance/punch-policy', employeePortalController.getPunchPolicy);
router.post('/attendance/check-in', employeePortalController.checkIn);
router.post('/attendance/check-out', employeePortalController.checkOut);
router.get('/attendance', employeePortalController.getMyAttendanceHistory);

// Leave
router.get('/leaves/types', employeePortalController.getLeaveTypes);
router.get('/leaves/balance', employeePortalController.getMyLeaveBalance);
router.get('/leaves', employeePortalController.getMyLeaves);
router.post('/leaves', upload.single('document'), employeePortalController.applyLeave);
router.delete('/leaves/:id', employeePortalController.cancelLeave);

// Payslips
router.get('/payslips', employeePortalController.getMyPayslips);
router.get('/payslips/:id/download', employeePortalController.downloadPayslip);

// Documents
router.get('/documents', employeePortalController.getMyDocuments);
router.post('/documents', upload.single('document'), employeePortalController.uploadMyDocument);
router.get('/documents/:id/download', employeePortalController.downloadMyDocument);

// Announcements
router.get('/announcements', employeePortalController.getAnnouncements);

// Notifications
router.get('/notifications', employeePortalController.getMyNotifications);
router.patch('/notifications/:id/read', employeePortalController.markNotificationRead);
router.patch('/notifications/read-all', employeePortalController.markAllNotificationsRead);
// Inbox actions on your own notifications
const notificationInbox = require('../controllers/notificationInboxController');
router.patch('/notifications/:id/unread', notificationInbox.markUnread);
router.post('/notifications/bulk', notificationInbox.bulk);
router.delete('/notifications/read', notificationInbox.clearRead);
router.delete('/notifications/:id', notificationInbox.remove);

// Directory
router.get('/directory', employeePortalController.getDirectory);

// Team Text Chat
router.get('/chat/messages', employeePortalController.getChatMessages);
router.post('/chat/messages', employeePortalController.sendChatMessage);

// Settings
const eventEmails = require('../services/email/eventEmails');
router.get('/notification-preferences', async (req, res, next) => {
  try { res.json({ success: true, data: await eventEmails.getPreferences(req.user.id) }); } catch (err) { next(err); }
});
router.put('/notification-preferences', async (req, res, next) => {
  try { res.json({ success: true, data: await eventEmails.savePreferences(req.user.id, req.body) }); } catch (err) { next(err); }
});
router.post('/change-password', employeePortalController.changePassword);

// Shifts & Holidays
router.get('/shift', employeePortalController.getMyShift);
router.get('/holidays', employeePortalController.getHolidays);

// Field location sharing (only stored while punched in, with the employee's consent)
const fieldTrackingController = require('../controllers/fieldTrackingController');
router.get('/location/status', fieldTrackingController.myStatus);
router.post('/location/consent', fieldTrackingController.consent);
router.post('/location/pings', fieldTrackingController.submitPings);

module.exports = router;
