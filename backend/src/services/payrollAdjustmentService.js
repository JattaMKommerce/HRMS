const db = require('../config/db');
const notificationService = require('./notificationService');
const { MONTHS, monthName, monthOrder } = require('../utils/payrollMonth');

/** Bonuses, incentives and other one-off amounts. Approved ones are paid with that month's payroll. */
const EARNINGS = ['Bonus', 'Incentive', 'Overtime', 'Arrears', 'Retro Pay', 'Off-cycle Payment', 'Other Earning'];
const DEDUCTIONS = ['Advance Recovery', 'Other Deduction'];
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

const SELECT = `
  SELECT a.id, a.employee_id, a.type, a.kind, a.amount, a.reason, a.run_month, a.run_year, a.status, a.created_at, a.reviewed_at,
         e.employee_code, CONCAT_WS(' ', e.first_name, e.last_name) AS employee_name, d.name AS department,
         CONCAT_WS(' ', c.first_name, c.last_name) AS created_by_name, CONCAT_WS(' ', v.first_name, v.last_name) AS reviewed_by_name
    FROM payroll_adjustments a JOIN employees e ON e.id = a.employee_id
    LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN users c ON c.id = a.created_by LEFT JOIN users v ON v.id = a.reviewed_by`;

async function list(organizationId, { type } = {}) {
  const params = [organizationId];
  if (type) params.push(type);
  const [rows] = await db.query(`${SELECT} WHERE a.organization_id = ? ${type ? 'AND a.type = ?' : ''}
    ORDER BY a.run_year DESC, ${monthOrder('a.run_month')} DESC, a.id DESC`, params);
  return rows.map(r => ({ ...r, amount: Number(r.amount) }));
}

async function find(organizationId, id) {
  const [[row]] = await db.query(`${SELECT} WHERE a.organization_id = ? AND a.id = ?`, [organizationId, Number(id) || 0]);
  if (!row) throw bad('Adjustment not found', 404);
  return row;
}

async function assertOpen(organizationId, month, year) {
  const [[run]] = await db.query("SELECT id FROM payroll_runs WHERE organization_id = ? AND run_month = ? AND run_year = ? AND status <> 'Draft'", [organizationId, month, year]);
  if (run) throw bad(`Payroll for ${month} ${year} is already processed. Choose a later month.`, 409);
}

async function clean(organizationId, body) {
  const kind = EARNINGS.includes(body.type) ? 'earning' : DEDUCTIONS.includes(body.type) ? 'deduction' : null;
  if (!kind) throw bad('Choose what this amount is for');
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!(amount > 0 && amount <= 99999999)) throw bad('Enter an amount above zero');
  const month = monthName(body.run_month), year = Number(body.run_year);
  if (!MONTHS.includes(month) || !(year >= 2020 && year <= 2100)) throw bad('Choose the payroll month');
  const reason = String(body.reason || '').trim();
  if (reason.length > 500) throw bad('The reason is too long (500 characters at most)');
  const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND organization_id = ? AND deleted_at IS NULL', [Number(body.employee_id) || 0, organizationId]);
  if (!emp) throw bad('Please choose an employee');
  await assertOpen(organizationId, month, year);
  return [emp.id, body.type, kind, amount, reason || null, month, year];
}

async function create(organizationId, body, userId) {
  const values = await clean(organizationId, body);
  const [r] = await db.query(
    `INSERT INTO payroll_adjustments (organization_id, employee_id, type, kind, amount, reason, run_month, run_year, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [organizationId, ...values, userId]);
  return find(organizationId, r.insertId);
}

async function edit(organizationId, id, body) {
  const values = await clean(organizationId, body);
  const [r] = await db.query(
    `UPDATE payroll_adjustments SET employee_id = ?, type = ?, kind = ?, amount = ?, reason = ?, run_month = ?, run_year = ?, updated_at = NOW()
      WHERE id = ? AND organization_id = ? AND status = 'Pending'`, [...values, Number(id) || 0, organizationId]);
  if (!r.affectedRows) { await find(organizationId, id); throw bad('Only a pending adjustment can be edited', 409); }
  return find(organizationId, id);
}

async function review(organizationId, id, status, userId) {
  if (!['Approved', 'Rejected'].includes(status)) throw bad('Choose approve or reject');
  const row = await find(organizationId, id);
  if (status === 'Approved') await assertOpen(organizationId, row.run_month, row.run_year);
  const from = status === 'Approved' ? ['Pending'] : ['Pending', 'Approved'];
  const [r] = await db.query('UPDATE payroll_adjustments SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND organization_id = ? AND status IN (?)',
    [status, userId, row.id, organizationId, from]);
  if (!r.affectedRows) throw bad(`This adjustment is already ${row.status.toLowerCase()}`, 409);
  if (status === 'Approved') {
    await notificationService.notifyEmployee(row.employee_id, {
      title: `${row.type} approved`,
      message: `₹${Number(row.amount).toLocaleString('en-IN')} will be ${row.kind === 'earning' ? 'added to' : 'deducted from'} your ${row.run_month} ${row.run_year} salary.${row.reason ? ` Reason: ${row.reason}` : ''}`,
      type: 'payroll_adjustment', actionUrl: '/app/employee/payslips'
    });
  }
  return find(organizationId, id);
}

async function remove(organizationId, id) {
  const [r] = await db.query("DELETE FROM payroll_adjustments WHERE id = ? AND organization_id = ? AND status IN ('Pending', 'Rejected')", [Number(id) || 0, organizationId]);
  if (!r.affectedRows) { await find(organizationId, id); throw bad('Approved adjustments cannot be deleted. Reject it first.', 409); }
}

/** Approved adjustments of one payroll month, by employee id. */
async function approvedFor(organizationId, month, year) {
  const [rows] = await db.query(
    "SELECT employee_id, type, kind, amount FROM payroll_adjustments WHERE organization_id = ? AND run_month = ? AND run_year = ? AND status = 'Approved' ORDER BY id",
    [organizationId, month, year]);
  const byEmployee = {};
  for (const r of rows) (byEmployee[r.employee_id] ||= []).push({ type: r.type, kind: r.kind, amount: Number(r.amount) });
  return byEmployee;
}

module.exports = { EARNINGS, DEDUCTIONS, list, create, edit, review, remove, approvedFor };
