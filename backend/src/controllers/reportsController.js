const db = require('../config/db');
const { monthOrder } = require('../utils/payrollMonth');

class ReportsController {
  // ─── ATTENDANCE REPORT ───────────────────────────────────────────────────

  async attendanceReport(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { from_date, to_date, department_id, employee_id } = req.query;
      if (!from_date || !to_date) {
        return res.status(400).json({ success: false, message: 'from_date and to_date are required' });
      }

      let query = `
        SELECT
          e.id as employee_id, e.user_id,
          e.first_name, e.last_name,
          e.employee_code,
          d.name as department,
          deg.name as designation,
          COUNT(DISTINCT ar.date) as working_days,
          SUM(ar.status = 'present') as present_days,
          SUM(ar.status = 'absent') as absent_days,
          SUM(ar.status = 'late') as late_days,
          SUM(ar.status = 'half_day') as half_days,
          ROUND(AVG(
            CASE WHEN ar.check_in_time IS NOT NULL AND ar.check_out_time IS NOT NULL
            THEN TIMESTAMPDIFF(MINUTE, ar.check_in_time, ar.check_out_time) / 60.0
            ELSE NULL END
          ), 2) as avg_hours
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        LEFT JOIN attendance_records ar ON ar.employee_id = e.id
          AND ar.date BETWEEN ? AND ?
        WHERE e.organization_id = ? AND e.deleted_at IS NULL
          AND e.status IN ('active', 'probation', 'notice_period', 'on_leave')
      `;
      const params = [from_date, to_date, organizationId];

      if (department_id) { query += ` AND e.department_id = ?`; params.push(department_id); }
      if (employee_id) { query += ` AND e.id = ?`; params.push(employee_id); }
      query += ` GROUP BY e.id, e.user_id, e.first_name, e.last_name, e.employee_code, d.name, deg.name ORDER BY e.first_name`;

      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows, meta: { from_date, to_date, total_employees: rows.length } });
    } catch (err) { next(err); }
  }

  // ─── LEAVE REPORT ────────────────────────────────────────────────────────

  async leaveReport(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { from_date, to_date, department_id, leave_type_id, status } = req.query;

      let query = `
        SELECT
          lr.id, lr.start_date, lr.end_date, lr.total_days, lr.reason, lr.status,
          e.first_name, e.last_name, e.employee_code,
          d.name as department, lt.name as leave_type
        FROM leave_requests lr
        JOIN employees e ON e.id = lr.employee_id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
        WHERE lr.organization_id = ?
      `;
      const params = [organizationId];
      if (from_date) { query += ` AND lr.start_date >= ?`; params.push(from_date); }
      if (to_date) { query += ` AND lr.end_date <= ?`; params.push(to_date); }
      if (department_id) { query += ` AND e.department_id = ?`; params.push(department_id); }
      if (leave_type_id) { query += ` AND lr.leave_type_id = ?`; params.push(leave_type_id); }
      if (status) { query += ` AND lr.status = ?`; params.push(status); }
      query += ` ORDER BY lr.start_date DESC`;

      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows, meta: { total: rows.length } });
    } catch (err) { next(err); }
  }

  // ─── PAYROLL REPORT ───────────────────────────────────────────────────────

  async payrollReport(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { month, year, department_id } = req.query;

      let query = `
        SELECT
          p.id as payslip_id, r.run_month, r.run_year,
          COALESCE(e.first_name, u.first_name) as first_name, COALESCE(e.last_name, u.last_name) as last_name, e.employee_code,
          d.name as department, deg.name as designation,
          p.gross_pay, p.deductions, p.net_pay, p.payable_days, p.status,
          p.breakdown
        FROM payslips p
        JOIN payroll_runs r ON p.payroll_run_id = r.id
        JOIN users u ON p.user_id = u.id
        LEFT JOIN employees e ON u.id = e.user_id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        WHERE p.organization_id = ?
      `;
      const params = [organizationId];
      if (month) { query += ` AND r.run_month = ?`; params.push(month); }
      if (year) { query += ` AND r.run_year = ?`; params.push(year); }
      if (department_id) { query += ` AND e.department_id = ?`; params.push(department_id); }
      query += ` ORDER BY r.run_year DESC, ${monthOrder('r.run_month')} DESC, first_name`;

      const [rows] = await db.query(query, params);
      const totalGross = rows.reduce((s, r) => s + (parseFloat(r.gross_pay) || 0), 0);
      const totalNet = rows.reduce((s, r) => s + (parseFloat(r.net_pay) || 0), 0);
      const totalDeductions = rows.reduce((s, r) => s + (parseFloat(r.deductions) || 0), 0);

      res.json({ success: true, data: rows, meta: { total_employees: rows.length, total_gross: totalGross, total_net: totalNet, total_deductions: totalDeductions } });
    } catch (err) { next(err); }
  }

  // ─── HEADCOUNT REPORT ────────────────────────────────────────────────────

  async headcountReport(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [byDept] = await db.query(`
        SELECT d.name as department, COUNT(e.id) as employee_count,
          COALESCE(SUM(e.status IN ('active', 'probation', 'notice_period', 'on_leave')), 0) as active_count,
          COALESCE(SUM(e.status NOT IN ('active', 'probation', 'notice_period', 'on_leave')), 0) as inactive_count
        FROM departments d
        LEFT JOIN employees e ON e.department_id = d.id AND e.deleted_at IS NULL
        WHERE d.organization_id = ?
        GROUP BY d.id, d.name
      `, [organizationId]);
      // People with no department would otherwise be missing from the totals.
      const [[noDept]] = await db.query(`
        SELECT COUNT(*) as employee_count,
          COALESCE(SUM(status IN ('active', 'probation', 'notice_period', 'on_leave')), 0) as active_count,
          COALESCE(SUM(status NOT IN ('active', 'probation', 'notice_period', 'on_leave')), 0) as inactive_count
        FROM employees WHERE organization_id = ? AND deleted_at IS NULL AND department_id IS NULL
      `, [organizationId]);
      if (Number(noDept.employee_count) > 0) byDept.push({ department: 'No department', ...noDept });

      const [byEmploymentType] = await db.query(`
        SELECT employment_type, COUNT(*) as count
        FROM employees e
        WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status IN ('active', 'probation', 'notice_period', 'on_leave')
        GROUP BY employment_type
      `, [organizationId]);

      const [joinings] = await db.query(`
        SELECT DATE_FORMAT(e.joining_date, '%Y-%m') as month, COUNT(*) as count
        FROM employees e
        WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.joining_date >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
        GROUP BY DATE_FORMAT(e.joining_date, '%Y-%m')
        ORDER BY month
      `, [organizationId]);

      const [total] = await db.query(
        `SELECT COUNT(*) as total FROM employees
          WHERE organization_id = ? AND deleted_at IS NULL AND status IN ('active', 'probation', 'notice_period', 'on_leave')`,
        [organizationId]
      );

      res.json({ success: true, data: { total: total[0].total, byDepartment: byDept, byEmploymentType, monthlyJoinings: joinings } });
    } catch (err) { next(err); }
  }

  // ─── EMPLOYEE REPORT ─────────────────────────────────────────────────────

  async employeeReport(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { department_id, status, employment_type } = req.query;

      let query = `
        SELECT e.id, e.user_id, e.first_name, e.last_name, e.email, e.status,
          e.employee_code, e.joining_date as date_of_joining, e.employment_type,
          d.name as department, deg.name as designation,
          COALESCE(es.ctc, e.gross_salary * 12, 0) as ctc
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        LEFT JOIN employee_salaries es ON es.user_id = e.user_id
        WHERE e.organization_id = ? AND e.deleted_at IS NULL
      `;
      const params = [organizationId];
      if (department_id) { query += ` AND e.department_id = ?`; params.push(department_id); }
      if (status) { query += ` AND e.status = ?`; params.push(status); }
      if (employment_type) { query += ` AND e.employment_type = ?`; params.push(employment_type); }
      query += ` ORDER BY e.first_name`;

      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows, meta: { total: rows.length } });
    } catch (err) { next(err); }
  }
}

module.exports = new ReportsController();
