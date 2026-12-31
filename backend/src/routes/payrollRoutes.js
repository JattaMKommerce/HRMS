const express = require('express');
const router = express.Router();
const payrollController = require('../controllers/payrollController');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');

router.use(authenticate);
router.use(authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER', 'FINANCE'));
// Finance sees payroll, proposes adjustments and records payments; salaries, approvals and runs stay with HR and payroll.
const payrollStaff = authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER');

router.get('/salaries', payrollController.getEmployeeSalaries);
router.post('/salaries', payrollStaff, payrollController.updateEmployeeSalary);

router.get('/runs', payrollController.getPayrollRuns);
router.get('/preview', payrollController.previewPayrollRun);
router.post('/process', payrollStaff, payrollController.processPayrollRun);

router.get('/payslips', payrollController.getPayslips);
router.patch('/payslips/:id/status', payrollController.setPayslipStatus);
router.post('/runs/:id/paid', payrollController.markRunPaid);
router.get('/overview', payrollController.getOverview);

router.get('/adjustments', payrollController.getAdjustments);
router.post('/adjustments', payrollController.createAdjustment);
router.put('/adjustments/:id', payrollController.updateAdjustment);
router.patch('/adjustments/:id/review', payrollStaff, payrollController.reviewAdjustment);
router.delete('/adjustments/:id', payrollController.deleteAdjustment);

module.exports = router;
