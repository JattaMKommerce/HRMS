const express = require('express');
const attendanceController = require('../controllers/attendanceController');
const { authenticate, authorizePermission, authorizeRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticate);

// Everyone-in-the-company views are for managers and HR only; employees see their own attendance
// under /employee/attendance (their own regularizations and punches are filtered below).
const managers = authorizeRole("SUPER_ADMIN", "ORG_ADMIN", "HR_ADMIN", "MANAGER", "ADMIN", "HR");

// Overview
router.get('/overview', managers, authorizePermission('attendance.view'), attendanceController.getOverview);

// Records
router.get('/records', managers, authorizePermission('attendance.view'), attendanceController.getRecords);
router.post('/records/manual', authorizePermission('attendance.manage'), attendanceController.addManualRecord);
router.get('/employee/:id/history', managers, authorizePermission('attendance.view'), attendanceController.getEmployeeHistory);

// Regularization
router.get('/regularization', authorizePermission('attendance.view'), attendanceController.getRegularizationRequests);
// Any employee can request a correction for their own attendance; admins can file for others.
router.post('/regularization', authorizePermission('attendance.view'), attendanceController.createRegularizationRequest);
router.delete('/regularization/:id', authorizePermission('attendance.view'), attendanceController.cancelRegularizationRequest);
router.patch('/regularization/:id', authorizePermission('attendance.manage'), attendanceController.updateRegularizationRequest);

// Punch proof (selfie + GPS)
router.get('/punches', authorizePermission('attendance.view'), attendanceController.getPunches);
router.get('/punches/:id/selfie', authorizePermission('attendance.view'), attendanceController.getPunchSelfie);
router.get('/punch-policy', authorizePermission('attendance.view'), attendanceController.getPunchPolicy);
router.put('/punch-policy', authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'), attendanceController.updatePunchPolicy);

// Shifts
router.get('/shifts', authorizePermission('attendance.view'), attendanceController.getShifts);
router.post('/shifts', authorizePermission('attendance.manage'), attendanceController.createShift);

module.exports = router;
