const db = require('../config/db');
const notificationService = require('../services/notificationService');

const { startOffboarding } = require('../services/offboardingService');

const parseChecklist = (value) => (typeof value === 'string' ? JSON.parse(value) : (value || []));

/**
 * Exit process for an employee. The Offboarding screen sends the employee's id as `user_id`;
 * it is stored as employee_id.
 */
class OffboardingController {
  async getOffboardingRecords(req, res, next) {
    try {
      const { search } = req.query;
      let query = `
        SELECT ob.*, ob.employee_id AS user_id, e.first_name, e.last_name, e.employee_code,
          d.name AS department_name, deg.name AS designation_name
        FROM offboarding ob
        JOIN employees e ON e.id = ob.employee_id
        LEFT JOIN departments d ON d.id = e.department_id
        LEFT JOIN designations deg ON deg.id = e.designation_id
        WHERE ob.organization_id = ?`;
      const params = [req.user.organization_id];
      if (search) {
        query += ' AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.employee_code LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      query += ' ORDER BY ob.created_at DESC';
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows.map(r => ({ ...r, checklist: parseChecklist(r.checklist) })) });
    } catch (err) { next(err); }
  }

  async createOffboarding(req, res, next) {
    try {
      const employeeId = req.body?.employee_id || req.body?.user_id;
      const { id } = await startOffboarding(req.user.organization_id, employeeId, req.body || {}, req.user.id);
      res.status(201).json({ success: true, message: 'Offboarding initiated', data: { id } });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message });
      next(err);
    }
  }

  async updateChecklist(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const { item_id, done } = req.body || {};
      if (!item_id) return res.status(400).json({ success: false, message: 'item_id is required' });
      const [[record]] = await db.query('SELECT id, checklist, employee_id FROM offboarding WHERE id = ? AND organization_id = ?', [id, organizationId]);
      if (!record) return res.status(404).json({ success: false, message: 'Record not found' });

      const checklist = parseChecklist(record.checklist);
      const item = checklist.find(i => i.id === item_id);
      if (!item) return res.status(404).json({ success: false, message: 'Checklist item not found' });
      item.done = Boolean(done);
      item.done_at = done ? new Date().toISOString() : null;
      const allDone = checklist.every(i => i.done);

      await db.query(
        'UPDATE offboarding SET checklist = ?, status = ? WHERE id = ? AND organization_id = ?',
        [JSON.stringify(checklist), allDone ? 'Completed' : 'In Progress', id, organizationId]
      );
      if (done) {
        await notificationService.notifyEmployee(record.employee_id, {
          title: allDone ? 'Your exit formalities are complete' : `Exit formality completed: ${item.label}`,
          message: allDone
            ? 'All your exit formalities are now complete. Thank you for your contribution to the team, and we wish you every success in the future.'
            : `HR has marked "${item.label}" as complete in your exit process.`,
          type: 'offboarding',
          actionUrl: '/app/employee/profile'
        });
      }
      res.json({ success: true, message: 'Checklist updated', allDone });
    } catch (err) { next(err); }
  }

  async deleteOffboarding(req, res, next) {
    try {
      await db.query('DELETE FROM offboarding WHERE id = ? AND organization_id = ?', [req.params.id, req.user.organization_id]);
      res.json({ success: true, message: 'Record deleted' });
    } catch (err) { next(err); }
  }

  async getOffboardingStats(req, res, next) {
    try {
      const [[stats]] = await db.query(
        `SELECT COUNT(*) AS total,
           COALESCE(SUM(status = 'In Progress'), 0) AS in_progress,
           COALESCE(SUM(status = 'Completed'), 0) AS completed,
           COALESCE(SUM(status = 'Not Started'), 0) AS not_started
         FROM offboarding WHERE organization_id = ?`,
        [req.user.organization_id]
      );
      res.json({ success: true, data: stats });
    } catch (err) { next(err); }
  }
}

module.exports = new OffboardingController();
