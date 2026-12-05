const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const { authenticate, authorizePermission, authorizeRole } = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');

router.use(authenticate);

// File Uploads
router.post('/upload-photo', authorizePermission('employee.create'), upload.handleSingleUpload('photo'), employeeController.uploadPhoto);
router.post('/upload-document', authorizePermission('employee.create'), upload.handleSingleUpload('document'), employeeController.uploadDocument);
router.post('/upload-resume', authorizePermission('employee.create'), upload.handleSingleUpload('resume'), employeeController.uploadResume);

// Get lookups for dropdowns (Departments, Designations, Managers)
router.get('/lookups', authorizePermission('employee.view'), employeeController.getLookups);
router.post('/departments', authorizePermission('employee.create'), employeeController.createDepartment);
router.post('/designations', authorizePermission('employee.create'), employeeController.createDesignation);

// Standard CRUD
router.get('/', authorizePermission('employee.view'), employeeController.getEmployees);
router.get('/:id', authorizePermission('employee.view'), employeeController.getEmployeeById);
router.get('/:id/id-card', authorizePermission('employee.view'), employeeController.getEmployeeIdCard);
router.post('/', authorizePermission('employee.create'), employeeController.createEmployee);
router.post('/batch', authorizePermission('employee.create'), employeeController.createEmployeesBatch);
router.post('/:id/resend-invite', authorizePermission('employee.create'), employeeController.resendInvitation);
// HR admins can look up an employee's sign-in password (every view is logged)
router.get('/:id/login-password', authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'), employeeController.getLoginPassword);
router.put('/:id', authorizePermission('employee.update'), employeeController.updateEmployee);
router.patch('/:id/status', authorizePermission('employee.manage_status'), employeeController.updateEmployeeStatus);
router.post('/:id/probation/confirm', authorizePermission('employee.manage_status'), employeeController.confirmProbation);
router.post('/:id/probation/extend', authorizePermission('employee.manage_status'), employeeController.extendProbation);
router.delete('/:id', authorizePermission('employee.delete'), employeeController.deleteEmployee);

module.exports = router;
