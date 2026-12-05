const db = require('../config/db');
const notificationService = require('./notificationService');
const { niceDate } = require('../utils/notifyText');

const SOON_DAYS = 7;
const fail = (status, message) => Object.assign(new Error(message), { status });
const fullName = e => `${e.first_name || ''} ${e.last_name || ''}`.trim();

/**
 * Probation from onboarding to confirmation:
 * - onboarding says whether the employee is on probation and for how many months (applyAtOnboarding);
 * - HR is reminded a week before it ends and when it ends (sendReminders, run daily);
 * - HR confirms or extends it from the employee's profile.
 * Also reminds HR when a performance improvement plan is due for review.
 */
class ProbationService {
  /** Months on probation from onboarding input: 0 = not on probation, null = not stated. */
  monthsFrom(data = {}) {
    if (data.on_probation === false || data.on_probation === 'false' || data.on_probation === 'no') return 0;
    const months = Number(data.probation_months);
    if (Number.isFinite(months) && months >= 0) return Math.min(Math.round(months), 24);
    const days = Number(data.probation_period_days);
    if (Number.isFinite(days) && days > 0) return { days: Math.min(Math.round(days), 730) };
    return null;
  }

  async applyAtOnboarding(connection, employeeId, data) {
    const m = this.monthsFrom(data);
    if (m === null) return;
    if (m === 0) {
      await connection.execute(
        `UPDATE employees SET probation_end_date = NULL, probation_period_days = NULL,
           status = IF(status = 'probation', 'active', status) WHERE id = ?`, [employeeId]);
      return;
    }
    const interval = typeof m === 'object' ? `INTERVAL ${m.days} DAY` : `INTERVAL ${m} MONTH`;
    await connection.execute(
      `UPDATE employees SET status = 'probation',
         probation_end_date = DATE_ADD(COALESCE(joining_date, CURDATE()), ${interval}),
         probation_period_days = DATEDIFF(DATE_ADD(COALESCE(joining_date, CURDATE()), ${interval}), COALESCE(joining_date, CURDATE())),
         probation_notice_soon_at = NULL, probation_notice_due_at = NULL, probation_confirmed_at = NULL
       WHERE id = ?`, [employeeId]);
  }

  async _employee(organizationId, employeeId) {
    const [[emp]] = await db.query(
      'SELECT id, first_name, last_name, employee_code, status, probation_end_date FROM employees WHERE id = ? AND organization_id = ? AND deleted_at IS NULL',
      [employeeId, organizationId]);
    if (!emp) throw fail(404, 'Employee not found');
    return emp;
  }

  async confirm(organizationId, employeeId, userId) {
    const emp = await this._employee(organizationId, employeeId);
    if (emp.status !== 'probation') throw fail(400, `${fullName(emp)} is not on probation`);
    // Sends the employee the confirmation-of-employment message and records the status history.
    await require('./employeeService').updateEmployeeStatus(organizationId, emp.id, 'active', userId);
    await db.query('UPDATE employees SET probation_confirmed_at = NOW() WHERE id = ?', [emp.id]);
    return { message: `${fullName(emp)} is confirmed. They have been sent a confirmation of employment.` };
  }

  async extend(organizationId, employeeId, months) {
    const m = Math.round(Number(months));
    if (!(m >= 1 && m <= 12)) throw fail(400, 'Extend by 1 to 12 months');
    const emp = await this._employee(organizationId, employeeId);
    if (emp.status !== 'probation') throw fail(400, `${fullName(emp)} is not on probation`);
    await db.query(
      `UPDATE employees SET probation_end_date = DATE_ADD(GREATEST(COALESCE(probation_end_date, CURDATE()), CURDATE()), INTERVAL ? MONTH),
         probation_notice_soon_at = NULL, probation_notice_due_at = NULL WHERE id = ?`, [m, emp.id]);
    const [[row]] = await db.query('SELECT probation_end_date FROM employees WHERE id = ?', [emp.id]);
    const end = niceDate(row.probation_end_date);
    await notificationService.notifyEmployee(emp.id, {
      title: 'Your probation period has been extended',
      message: `Your probation period has been extended by ${m} ${m === 1 ? 'month' : 'months'} and will now end on ${end}. Your manager and HR will continue to review your progress and share feedback with you. If you have any questions, please contact HR.`,
      type: 'probation_update',
      actionUrl: '/app/employee/profile'
    });
    return { message: `Probation extended to ${end}. ${fullName(emp)} has been informed.`, probation_end_date: row.probation_end_date };
  }

  /** Daily: probation ending within a week / ended, and improvement plans due for review. */
  async sendReminders() {
    let sent = 0;
    const [soon] = await db.query(
      `SELECT id, organization_id, first_name, last_name, employee_code, probation_end_date FROM employees
       WHERE status = 'probation' AND deleted_at IS NULL AND probation_end_date IS NOT NULL
         AND probation_end_date > CURDATE() AND probation_end_date <= CURDATE() + INTERVAL ? DAY
         AND probation_notice_soon_at IS NULL`, [SOON_DAYS]);
    for (const e of soon) {
      await notificationService.notifyAdmins(e.organization_id, {
        title: `Probation ends soon: ${fullName(e)}`,
        message: `${fullName(e)} (${e.employee_code})'s probation ends on ${niceDate(e.probation_end_date)}. Open their profile to confirm their employment or extend the probation.`,
        type: 'probation_reminder',
        actionUrl: `/app/employees/${e.id}`
      });
      await db.query('UPDATE employees SET probation_notice_soon_at = NOW() WHERE id = ?', [e.id]);
      sent++;
    }
    const [due] = await db.query(
      `SELECT id, organization_id, first_name, last_name, employee_code, probation_end_date FROM employees
       WHERE status = 'probation' AND deleted_at IS NULL AND probation_end_date IS NOT NULL
         AND probation_end_date <= CURDATE() AND probation_notice_due_at IS NULL`);
    for (const e of due) {
      await notificationService.notifyAdmins(e.organization_id, {
        title: `Probation has ended: ${fullName(e)}`,
        message: `${fullName(e)} (${e.employee_code})'s probation ended on ${niceDate(e.probation_end_date)}. Please confirm their employment or extend the probation from their profile.`,
        type: 'probation_reminder',
        actionUrl: `/app/employees/${e.id}`
      });
      await db.query('UPDATE employees SET probation_notice_due_at = NOW(), probation_notice_soon_at = COALESCE(probation_notice_soon_at, NOW()) WHERE id = ?', [e.id]);
      sent++;
    }
    const [pips] = await db.query(
      `SELECT p.id, p.organization_id, p.review_date, e.first_name, e.last_name, e.employee_code
       FROM performance_pips p JOIN employees e ON e.id = p.employee_id
       WHERE p.status = 'Active' AND p.review_date <= CURDATE() AND p.review_notice_at IS NULL`);
    for (const p of pips) {
      await notificationService.notifyAdmins(p.organization_id, {
        title: `Improvement plan review due: ${fullName(p)}`,
        message: `${fullName(p)} (${p.employee_code})'s performance improvement plan was due for review on ${niceDate(p.review_date)}. Close it as improved, or start separation if it has not worked.`,
        type: 'performance',
        actionUrl: '/app/performance?tab=pip'
      });
      await db.query('UPDATE performance_pips SET review_notice_at = NOW() WHERE id = ?', [p.id]);
      sent++;
    }
    return sent;
  }
}

module.exports = new ProbationService();
