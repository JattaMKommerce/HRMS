const db = require('../config/db');
const notificationService = require('../services/notificationService');

// Roles that review and see every claim in the organisation.
const REVIEWER_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'FINANCE'];
const isReviewer = (user) => (user.roles || []).some(r => REVIEWER_ROLES.includes(r));

// The table stores lowercase statuses; the UI shows 'Pending' / 'Approved' / 'Rejected' / 'Paid'.
const toDbStatus = (s) => (s ? String(s).trim().toLowerCase() : s);
const toUiStatus = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

class ExpenseController {
  async getExpenses(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { status, category_id, employee_id, user_id, from_date, to_date } = req.query;
      let query = `
        SELECT ex.*, ec.name AS category_name,
          e.first_name, e.last_name, e.employee_code, e.user_id, d.name AS department_name,
          au.first_name AS approved_by_first, au.last_name AS approved_by_last
        FROM expenses ex
        LEFT JOIN expense_categories ec ON ex.category_id = ec.id
        LEFT JOIN employees e ON ex.employee_id = e.id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN users au ON ex.approved_by = au.id
        WHERE ex.organization_id = ?
      `;
      const params = [organizationId];
      if (!isReviewer(req.user)) {
        // Employees and managers only see their own claims.
        query += ' AND ex.employee_id = ?';
        params.push(req.user.employee_id || 0);
      } else if (employee_id) {
        query += ' AND ex.employee_id = ?'; params.push(employee_id);
      } else if (user_id) {
        query += ' AND e.user_id = ?'; params.push(user_id);
      }
      if (status) { query += ' AND ex.status = ?'; params.push(toDbStatus(status)); }
      if (category_id) { query += ' AND ex.category_id = ?'; params.push(category_id); }
      if (from_date) { query += ' AND ex.expense_date >= ?'; params.push(from_date); }
      if (to_date) { query += ' AND ex.expense_date <= ?'; params.push(to_date); }
      query += ' ORDER BY ex.created_at DESC';
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows.map(r => ({ ...r, status: toUiStatus(r.status) })) });
    } catch (err) { next(err); }
  }

  async createExpense(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { category_id, amount, expense_date, description, receipt_url } = req.body;
      if (!amount || Number(amount) <= 0 || !expense_date) {
        return res.status(400).json({ success: false, message: 'Amount and expense date are required' });
      }

      // Reviewers may file a claim on an employee's behalf (the admin form sends the employee's id).
      const requested = req.body.employee_id || req.body.user_id;
      const employeeId = isReviewer(req.user) && requested ? Number(requested) : req.user.employee_id;
      if (!employeeId) {
        return res.status(400).json({ success: false, message: 'Choose the employee this expense belongs to' });
      }
      const [[emp]] = await db.query(
        'SELECT id, first_name, last_name, user_id FROM employees WHERE id = ? AND organization_id = ?',
        [employeeId, organizationId]
      );
      if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });

      // The table requires a category; fall back to the organisation's "General" category.
      let categoryId = category_id || null;
      if (!categoryId) {
        const [[general]] = await db.query(
          "SELECT id FROM expense_categories WHERE organization_id = ? AND name = 'General' LIMIT 1", [organizationId]
        );
        categoryId = general
          ? general.id
          : (await db.query("INSERT INTO expense_categories (organization_id, name) VALUES (?, 'General')", [organizationId]))[0].insertId;
      }

      const [result] = await db.query(
        `INSERT INTO expenses (organization_id, employee_id, category_id, amount, expense_date, description, receipt_url, status, submitted_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [organizationId, emp.id, categoryId, amount, expense_date, description || null, receipt_url || null, req.user.id]
      );

      const name = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'An employee';
      const what = description ? ` for "${String(description).slice(0, 80)}"` : '';
      if (emp.user_id === req.user.id) {
        // Employee submitted their own claim: tell the reviewers.
        await notificationService.notifyAdmins(organizationId, {
          title: `Expense claim: ${name}`,
          message: `${name} submitted an expense claim of ${rupees(amount)}${what}. It needs your review.`,
          type: 'expense_request',
          actionUrl: '/app/expenses'
        }, { roles: ['ORG_ADMIN', 'HR_ADMIN', 'FINANCE'], excludeUserId: req.user.id });
      } else {
        // Filed on the employee's behalf: tell the employee.
        await notificationService.notifyEmployee(emp.id, {
          title: 'Expense claim filed for you',
          message: `HR filed an expense claim of ${rupees(amount)}${what} on your behalf.`,
          type: 'expense_update',
          actionUrl: '/app/employee/dashboard'
        });
      }

      res.status(201).json({ success: true, message: 'Expense submitted', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async reviewExpense(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const status = toDbStatus(req.body.status);
      const { rejection_reason } = req.body;
      if (!['approved', 'rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected' });
      }
      const [[expense]] = await db.query(
        'SELECT id, employee_id, amount, description, status FROM expenses WHERE id = ? AND organization_id = ?',
        [id, organizationId]
      );
      if (!expense) return res.status(404).json({ success: false, message: 'Expense not found' });
      if (expense.status !== 'pending') {
        return res.status(409).json({ success: false, message: `This claim is already ${expense.status}` });
      }

      await db.query(
        `UPDATE expenses SET status = ?, approved_by = ?, approved_at = NOW(), rejection_reason = ?
         WHERE id = ? AND organization_id = ?`,
        [status, req.user.id, status === 'rejected' ? (rejection_reason || null) : null, id, organizationId]
      );
      await db.query(
        `INSERT INTO expense_approval_history (organization_id, expense_id, action_by, action, comments)
         VALUES (?, ?, ?, ?, ?)`,
        [organizationId, id, req.user.id, status, rejection_reason || null]
      );

      const label = toUiStatus(status);
      const reason = status === 'rejected' && rejection_reason ? ` Reason: ${rejection_reason}` : '';
      await notificationService.notifyEmployee(expense.employee_id, {
        title: status === 'approved' ? 'Your expense claim was approved' : status === 'rejected' ? 'Your expense claim was not approved' : `Your expense claim is ${String(label).toLowerCase()}`,
        message: `Your expense claim of ${rupees(expense.amount)}${expense.description ? ` for "${String(expense.description).slice(0, 80)}"` : ''} ${status === 'approved' ? 'has been approved and will be reimbursed as per company policy.' : status === 'rejected' ? `could not be approved.${reason} Please contact HR if you would like to discuss it.` : `is now ${String(label).toLowerCase()}.`}`,
        type: 'expense_update',
        actionUrl: '/app/employee/dashboard'
      });

      res.json({ success: true, message: `Expense ${status}` });
    } catch (err) { next(err); }
  }

  async deleteExpense(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const params = [req.params.id, organizationId];
      let query = "DELETE FROM expenses WHERE id = ? AND organization_id = ? AND status = 'pending'";
      if (!isReviewer(req.user)) { query += ' AND employee_id = ?'; params.push(req.user.employee_id || 0); }
      const [result] = await db.query(query, params);
      if (!result.affectedRows) {
        return res.status(404).json({ success: false, message: 'Only your own pending claims can be deleted' });
      }
      res.json({ success: true, message: 'Expense deleted' });
    } catch (err) { next(err); }
  }

  async getCategories(req, res, next) {
    try {
      const [rows] = await db.query('SELECT * FROM expense_categories WHERE organization_id = ? ORDER BY name', [req.user.organization_id]);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createCategory(req, res, next) {
    try {
      const { name } = req.body;
      if (!name) return res.status(400).json({ success: false, message: 'Category name required' });
      const [result] = await db.query(
        'INSERT INTO expense_categories (organization_id, name) VALUES (?, ?)',
        [req.user.organization_id, name]
      );
      res.status(201).json({ success: true, message: 'Category created', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async getExpenseStats(req, res, next) {
    try {
      const params = [req.user.organization_id];
      let scope = '';
      if (!isReviewer(req.user)) { scope = ' AND employee_id = ?'; params.push(req.user.employee_id || 0); }
      const [[stats]] = await db.query(`
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(status = 'pending'), 0) AS pending,
          COALESCE(SUM(status = 'approved'), 0) AS approved,
          COALESCE(SUM(status = 'rejected'), 0) AS rejected,
          COALESCE(SUM(CASE WHEN status = 'approved' THEN amount ELSE 0 END), 0) AS total_approved_amount,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0) AS total_pending_amount
        FROM expenses
        WHERE organization_id = ? AND MONTH(expense_date) = MONTH(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))) AND YEAR(expense_date) = YEAR(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')))${scope}
      `, params);
      res.json({ success: true, data: stats });
    } catch (err) { next(err); }
  }
}

module.exports = new ExpenseController();
