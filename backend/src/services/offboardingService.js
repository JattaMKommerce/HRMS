const db = require('../config/db');
const notificationService = require('./notificationService');
const { niceDate } = require('../utils/notifyText');

const CHECKLIST_TEMPLATE = [
  { id: 'resignation',    label: 'Resignation Letter Received',          category: 'Documentation' },
  { id: 'exit_interview', label: 'Exit Interview Scheduled',             category: 'Documentation' },
  { id: 'kt',             label: 'Knowledge Transfer Completed',         category: 'Knowledge' },
  { id: 'assets',         label: 'Company Assets Returned',              category: 'Assets' },
  { id: 'access',         label: 'System Access Revoked',                category: 'IT & Security' },
  { id: 'email',          label: 'Official Email Deactivated',           category: 'IT & Security' },
  { id: 'payroll',        label: 'Final Payroll Processed',              category: 'Finance' },
  { id: 'pf',             label: 'PF / Gratuity Settlement',             category: 'Finance' },
  { id: 'relieving',      label: 'Relieving / Experience Letter Issued', category: 'Documentation' },
  { id: 'noc',            label: 'NOC / Clearance Certificate Issued',   category: 'Documentation' }
];

const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * Starts an employee's exit (separation and offboarding clearance). Used by the Offboarding screen
 * and by "Start separation" on a performance improvement plan.
 */
async function startOffboarding(organizationId, employeeId, fields, userId) {
  const { type, reason, notice_date, last_working_date, notes } = fields || {};
  if (!employeeId || !last_working_date) throw fail(400, 'Employee and last working date are required');
  const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND organization_id = ?', [employeeId, organizationId]);
  if (!emp) throw fail(404, 'Employee not found');

  const [[existing]] = await db.query(
    "SELECT id FROM offboarding WHERE employee_id = ? AND organization_id = ? AND status <> 'Completed'",
    [emp.id, organizationId]
  );
  if (existing) throw fail(400, 'Active offboarding already exists for this employee');

  const checklist = CHECKLIST_TEMPLATE.map(item => ({ ...item, done: false, done_at: null }));
  const [result] = await db.query(
    `INSERT INTO offboarding (organization_id, employee_id, type, reason, notice_date, last_working_date, notes, status, checklist, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'In Progress', ?, ?)`,
    [organizationId, emp.id, type || 'Resignation', reason || null, notice_date || null, last_working_date,
      notes || null, JSON.stringify(checklist), userId || null]
  );

  await notificationService.notifyEmployee(emp.id, {
    title: 'Your exit process has started',
    message: `Your exit process has been initiated and your last working day is ${niceDate(last_working_date)}. HR will guide you through the clearance formalities, including the handover of work and company assets. If you have any questions, please contact HR.`,
    type: 'offboarding',
    actionUrl: '/app/employee/profile'
  });
  return { id: result.insertId };
}

module.exports = { CHECKLIST_TEMPLATE, startOffboarding };
