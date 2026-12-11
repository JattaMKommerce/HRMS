const db = require('../config/db');
const notificationService = require('../services/notificationService');

/**
 * Review cycles, goals and reviews.
 * Tables store employee_id / performance_cycle_id / target_date / progress_percentage; the API keeps
 * the field names the Performance screen uses (user_id = the employee's id, cycle_id, due_date, progress).
 */
const employeeIdFrom = (src) => src.employee_id ?? src.user_id ?? null;

async function assertEmployee(organizationId, employeeId) {
  if (!employeeId) return null;
  const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND organization_id = ?', [employeeId, organizationId]);
  return emp || null;
}

/** A rating from 1 to 5 (halves allowed), or null. */
function ratingOf(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v) * 2) / 2;
  return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null;
}

/** Saves a review's content, marks it Completed and tells the employee. */
async function saveReview(organizationId, reviewId, employeeId, body) {
  const text = v => (String(v ?? '').trim() || null);
  const overall = ratingOf(body.overall_rating);
  await db.query(
    `UPDATE performance_reviews SET overall_rating = ?, strengths = ?, improvements = ?, comments = ?,
       goals_rating = ?, status = 'Completed', submitted_at = NOW()
     WHERE id = ? AND organization_id = ?`,
    [overall, text(body.strengths), text(body.improvements), text(body.comments), ratingOf(body.goals_rating), reviewId, organizationId]
  );
  if (Array.isArray(body.competencies)) {
    for (const comp of body.competencies) {
      const name = String(comp?.name || '').trim().slice(0, 120);
      if (!name) continue;
      await db.query(
        `INSERT INTO review_competencies (review_id, competency_name, rating, comments) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE rating = VALUES(rating), comments = VALUES(comments)`,
        [reviewId, name, ratingOf(comp.rating), text(comp.comments)]
      );
    }
  }
  await notificationService.notifyEmployee(employeeId, {
    title: 'New performance review',
    message: `You have a new performance review${overall ? ` (overall rating ${overall}/5)` : ''}. Open My Performance to read it.`,
    type: 'performance',
    actionUrl: '/app/employee/performance'
  });
}

/** Adds each review's skill ratings as review.competencies. */
async function attachCompetencies(reviews) {
  if (!reviews.length) return;
  const [rows] = await db.query(
    'SELECT review_id, competency_name AS name, rating, comments FROM review_competencies WHERE review_id IN (?) ORDER BY id',
    [reviews.map(r => r.id)]
  );
  for (const r of reviews) r.competencies = rows.filter(c => c.review_id === r.id).map(({ review_id, ...c }) => c);
}

class PerformanceController {
  // ─── Cycles ───────────────────────────────────────────────────────────────
  async getCycles(req, res, next) {
    try {
      const [rows] = await db.query(
        `SELECT pc.*,
           (SELECT COUNT(*) FROM performance_reviews pr WHERE pr.performance_cycle_id = pc.id) AS review_count,
           (SELECT COUNT(*) FROM performance_reviews pr WHERE pr.performance_cycle_id = pc.id AND pr.status = 'Completed') AS completed_count
         FROM performance_cycles pc
         WHERE pc.organization_id = ?
         ORDER BY pc.created_at DESC`,
        [req.user.organization_id]
      );
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createCycle(req, res, next) {
    try {
      const { name, cycle_type, start_date, end_date, description } = req.body || {};
      if (!name || !start_date || !end_date) {
        return res.status(400).json({ success: false, message: 'Name, start date and end date are required' });
      }
      if (new Date(end_date) < new Date(start_date)) {
        return res.status(400).json({ success: false, message: 'End date must be after the start date' });
      }
      const [result] = await db.query(
        `INSERT INTO performance_cycles (organization_id, name, cycle_type, start_date, end_date, description, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'Active', ?)`,
        [req.user.organization_id, name, cycle_type || 'Annual', start_date, end_date, description || null, req.user.id]
      );
      res.status(201).json({ success: true, message: 'Review cycle created', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async updateCycle(req, res, next) {
    try {
      const { name, cycle_type, start_date, end_date, description, status } = req.body || {};
      await db.query(
        `UPDATE performance_cycles SET
           name = COALESCE(?, name), cycle_type = COALESCE(?, cycle_type),
           start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date),
           description = COALESCE(?, description), status = COALESCE(?, status)
         WHERE id = ? AND organization_id = ?`,
        [name, cycle_type, start_date, end_date, description, status, req.params.id, req.user.organization_id]
      );
      res.json({ success: true, message: 'Cycle updated' });
    } catch (err) { next(err); }
  }

  // ─── Goals ────────────────────────────────────────────────────────────────
  async getGoals(req, res, next) {
    try {
      const { cycle_id, status } = req.query;
      const employeeId = employeeIdFrom(req.query);
      let query = `
        SELECT g.*, g.employee_id AS user_id, g.performance_cycle_id AS cycle_id, g.target_date AS due_date,
          g.progress_percentage AS progress, e.first_name, e.last_name, e.employee_code,
          d.name AS department_name, pc.name AS cycle_name
        FROM goals g
        LEFT JOIN employees e ON e.id = g.employee_id
        LEFT JOIN departments d ON d.id = e.department_id
        LEFT JOIN performance_cycles pc ON pc.id = g.performance_cycle_id
        WHERE g.organization_id = ?`;
      const params = [req.user.organization_id];
      if (employeeId) { query += ' AND g.employee_id = ?'; params.push(employeeId); }
      if (cycle_id) { query += ' AND g.performance_cycle_id = ?'; params.push(cycle_id); }
      if (status) { query += ' AND g.status = ?'; params.push(status); }
      query += ' ORDER BY g.created_at DESC';
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createGoal(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { cycle_id, title, description, target_value, unit, due_date, weight } = req.body || {};
      const emp = await assertEmployee(organizationId, employeeIdFrom(req.body || {}));
      if (!emp || !title) return res.status(400).json({ success: false, message: 'Employee and goal title are required' });

      const [result] = await db.query(
        `INSERT INTO goals (organization_id, employee_id, performance_cycle_id, title, description, target_value, unit,
           target_date, weight, status, progress_percentage, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 0, ?)`,
        [organizationId, emp.id, cycle_id || null, title, description || null, target_value || null, unit || null,
          due_date || null, weight || 1, req.user.id]
      );
      await notificationService.notifyEmployee(emp.id, {
        title: 'New goal assigned',
        message: `"${title}"${due_date ? ` (due ${due_date})` : ''} was added to your goals.`,
        type: 'performance',
        actionUrl: '/app/employee/performance'
      });
      res.status(201).json({ success: true, message: 'Goal created', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async updateGoal(req, res, next) {
    try {
      const { title, description, target_value, current_value, status, due_date, weight } = req.body || {};
      const progress = req.body?.progress === undefined ? null : Math.max(0, Math.min(100, Number(req.body.progress) || 0));
      await db.query(
        `UPDATE goals SET
           title = COALESCE(?, title), description = COALESCE(?, description),
           target_value = COALESCE(?, target_value), current_value = COALESCE(?, current_value),
           progress_percentage = COALESCE(?, progress_percentage), status = COALESCE(?, status),
           target_date = COALESCE(?, target_date), weight = COALESCE(?, weight)
         WHERE id = ? AND organization_id = ?`,
        [title, description, target_value, current_value, progress, status, due_date, weight, req.params.id, req.user.organization_id]
      );
      res.json({ success: true, message: 'Goal updated' });
    } catch (err) { next(err); }
  }

  // ─── Reviews ──────────────────────────────────────────────────────────────
  async getReviews(req, res, next) {
    try {
      const { cycle_id, reviewer_id, status } = req.query;
      const employeeId = employeeIdFrom(req.query);
      let query = `
        SELECT pr.*, pr.employee_id AS user_id, pr.performance_cycle_id AS cycle_id,
          e.first_name AS employee_first, e.last_name AS employee_last, e.employee_code,
          d.name AS department_name, ru.first_name AS reviewer_first, ru.last_name AS reviewer_last,
          pc.name AS cycle_name
        FROM performance_reviews pr
        LEFT JOIN employees e ON e.id = pr.employee_id
        LEFT JOIN departments d ON d.id = e.department_id
        LEFT JOIN users ru ON ru.id = pr.reviewer_id
        LEFT JOIN performance_cycles pc ON pc.id = pr.performance_cycle_id
        WHERE pr.organization_id = ?`;
      const params = [req.user.organization_id];
      if (cycle_id) { query += ' AND pr.performance_cycle_id = ?'; params.push(cycle_id); }
      if (employeeId) { query += ' AND pr.employee_id = ?'; params.push(employeeId); }
      if (reviewer_id) { query += ' AND pr.reviewer_id = ?'; params.push(reviewer_id); }
      if (status) { query += ' AND pr.status = ?'; params.push(status); }
      query += ' ORDER BY pr.created_at DESC';
      const [rows] = await db.query(query, params);
      await attachCompetencies(rows);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createReview(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const body = req.body || {};
      const { cycle_id, reviewer_id, review_type, due_date } = body;
      const emp = await assertEmployee(organizationId, employeeIdFrom(body));
      if (!emp) return res.status(400).json({ success: false, message: 'Employee is required' });
      const rating = ratingOf(body.overall_rating);
      if (body.overall_rating !== undefined && body.overall_rating !== '' && rating === null) {
        return res.status(400).json({ success: false, message: 'Overall rating must be between 1 and 5' });
      }
      const [result] = await db.query(
        `INSERT INTO performance_reviews
           (organization_id, performance_cycle_id, employee_id, reviewer_id, review_type, due_date, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)`,
        [organizationId, cycle_id || null, emp.id, reviewer_id || req.user.id, review_type || 'Manager Review', due_date || null, req.user.id]
      );
      // A review written in one go (rating given) is completed and sent to the employee straight away.
      if (rating !== null) {
        await saveReview(organizationId, result.insertId, emp.id, body);
        return res.status(201).json({ success: true, message: 'Review sent to the employee', data: { id: result.insertId, status: 'Completed' } });
      }
      res.status(201).json({ success: true, message: 'Review created', data: { id: result.insertId, status: 'Pending' } });
    } catch (err) { next(err); }
  }

  async submitReview(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [[review]] = await db.query('SELECT id, employee_id FROM performance_reviews WHERE id = ? AND organization_id = ?', [req.params.id, organizationId]);
      if (!review) return res.status(404).json({ success: false, message: 'Review not found' });
      if (ratingOf(req.body?.overall_rating) === null) {
        return res.status(400).json({ success: false, message: 'Overall rating must be between 1 and 5' });
      }
      await saveReview(organizationId, review.id, review.employee_id, req.body || {});
      res.json({ success: true, message: 'Review sent to the employee' });
    } catch (err) { next(err); }
  }

  // ─── Employee portal: my reviews and goals ───────────────────────────────
  async getMine(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [[emp]] = await db.query(
        'SELECT id FROM employees WHERE user_id = ? AND organization_id = ? LIMIT 1', [req.user.id, organizationId]);
      if (!emp) return res.json({ success: true, data: { reviews: [], goals: [], pips: [] } });

      const [reviews] = await db.query(
        `SELECT pr.id, pr.review_type, pr.overall_rating, pr.goals_rating, pr.strengths, pr.improvements, pr.comments,
           pr.submitted_at, pr.employee_acknowledged_at, pr.employee_comment, pc.name AS cycle_name,
           ru.first_name AS reviewer_first, ru.last_name AS reviewer_last
         FROM performance_reviews pr
         LEFT JOIN users ru ON ru.id = pr.reviewer_id
         LEFT JOIN performance_cycles pc ON pc.id = pr.performance_cycle_id
         WHERE pr.organization_id = ? AND pr.employee_id = ? AND pr.status = 'Completed'
         ORDER BY pr.submitted_at DESC, pr.id DESC`,
        [organizationId, emp.id]
      );
      await attachCompetencies(reviews);
      const [goals] = await db.query(
        `SELECT g.id, g.title, g.description, g.target_value, g.unit, g.target_date AS due_date,
           g.progress_percentage AS progress, g.status, pc.name AS cycle_name
         FROM goals g LEFT JOIN performance_cycles pc ON pc.id = g.performance_cycle_id
         WHERE g.organization_id = ? AND g.employee_id = ?
         ORDER BY g.status = 'Completed', g.target_date IS NULL, g.target_date, g.id DESC`,
        [organizationId, emp.id]
      );
      const [pips] = await db.query(
        `SELECT id, reason, expectations, start_date, review_date, status, closed_at FROM performance_pips
         WHERE organization_id = ? AND employee_id = ? AND status IN ('Active', 'Improved') ORDER BY id DESC`,
        [organizationId, emp.id]
      );
      res.json({ success: true, data: { reviews, goals, pips } });
    } catch (err) { next(err); }
  }

  async acknowledgeMine(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [[review]] = await db.query(
        `SELECT pr.id, pr.reviewer_id, pr.employee_acknowledged_at, e.first_name, e.last_name
         FROM performance_reviews pr JOIN employees e ON e.id = pr.employee_id
         WHERE pr.id = ? AND pr.organization_id = ? AND e.user_id = ? AND pr.status = 'Completed'`,
        [req.params.id, organizationId, req.user.id]
      );
      if (!review) return res.status(404).json({ success: false, message: 'Review not found' });
      const comment = String(req.body?.comment || '').trim().slice(0, 2000) || null;
      await db.query(
        'UPDATE performance_reviews SET employee_acknowledged_at = COALESCE(employee_acknowledged_at, NOW()), employee_comment = COALESCE(?, employee_comment) WHERE id = ?',
        [comment, review.id]
      );
      if (review.reviewer_id) {
        await notificationService.notifyUser(review.reviewer_id, {
          title: 'Review acknowledged',
          message: `${review.first_name} ${review.last_name || ''}`.trim() + ' has read their performance review' + (comment ? `: "${comment.slice(0, 140)}"` : '.'),
          type: 'performance',
          actionUrl: '/app/performance'
        });
      }
      res.json({ success: true, message: 'Thanks, your acknowledgement was sent' });
    } catch (err) { next(err); }
  }

  // ─── Performance improvement plans ──────────────────────────────────────
  async getPips(req, res, next) {
    try {
      const [rows] = await db.query(
        `SELECT p.*, e.first_name, e.last_name, e.employee_code, d.name AS department_name,
           cu.first_name AS created_by_first, cu.last_name AS created_by_last
         FROM performance_pips p
         JOIN employees e ON e.id = p.employee_id
         LEFT JOIN departments d ON d.id = e.department_id
         LEFT JOIN users cu ON cu.id = p.created_by
         WHERE p.organization_id = ?
         ORDER BY p.status = 'Active' DESC, p.review_date, p.id DESC`,
        [req.user.organization_id]
      );
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createPip(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const body = req.body || {};
      const emp = await assertEmployee(organizationId, employeeIdFrom(body));
      if (!emp) return res.status(400).json({ success: false, message: 'Employee is required' });
      const reviewDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.review_date || '')) ? body.review_date : null;
      if (!reviewDate) return res.status(400).json({ success: false, message: 'Review date is required' });
      if (!String(body.expectations || '').trim()) return res.status(400).json({ success: false, message: 'Say what needs to improve' });
      const [[open]] = await db.query("SELECT id FROM performance_pips WHERE employee_id = ? AND organization_id = ? AND status = 'Active'", [emp.id, organizationId]);
      if (open) return res.status(400).json({ success: false, message: 'This employee already has an active improvement plan' });

      const [result] = await db.query(
        `INSERT INTO performance_pips (organization_id, employee_id, reason, expectations, start_date, review_date, status, created_by)
         VALUES (?, ?, ?, ?, CURDATE(), ?, 'Active', ?)`,
        [organizationId, emp.id, String(body.reason || '').trim() || null, String(body.expectations).trim(), reviewDate, req.user.id]
      );
      const { niceDate } = require('../utils/notifyText');
      await notificationService.notifyEmployee(emp.id, {
        title: 'Performance improvement plan',
        message: `We have put in place a performance improvement plan to support you in meeting the expectations of your role. Please read the details under My Performance. Your progress will be reviewed on ${niceDate(reviewDate)}, and your manager and HR are available to help you throughout.`,
        type: 'performance',
        actionUrl: '/app/employee/performance'
      });
      res.status(201).json({ success: true, message: 'Improvement plan started. The employee has been informed.', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  /** outcome "improved" closes the plan; "separate" closes it and starts the employee's exit (offboarding). */
  async closePip(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { outcome, note, last_working_date } = req.body || {};
      const [[pip]] = await db.query("SELECT * FROM performance_pips WHERE id = ? AND organization_id = ?", [req.params.id, organizationId]);
      if (!pip) return res.status(404).json({ success: false, message: 'Improvement plan not found' });
      if (pip.status !== 'Active') return res.status(400).json({ success: false, message: 'This improvement plan is already closed' });

      if (outcome === 'improved') {
        await db.query("UPDATE performance_pips SET status = 'Improved', outcome_note = ?, closed_by = ?, closed_at = NOW() WHERE id = ?",
          [note || null, req.user.id, pip.id]);
        await notificationService.notifyEmployee(pip.employee_id, {
          title: 'Your improvement plan is complete',
          message: 'We are pleased to let you know that you have met the goals of your performance improvement plan, and it has now been closed. Thank you for your effort, and please keep up the good work.',
          type: 'performance',
          actionUrl: '/app/employee/performance'
        });
        return res.json({ success: true, message: 'Improvement plan closed as improved. The employee has been informed.' });
      }
      if (outcome === 'separate') {
        const { startOffboarding } = require('../services/offboardingService');
        let started;
        try {
          started = await startOffboarding(organizationId, pip.employee_id, {
            type: 'Termination', reason: 'Performance improvement plan not met', last_working_date,
            notice_date: require('../utils/istTime').istDateOf(), notes: note || null
          }, req.user.id);
        } catch (err) {
          if (err.status) return res.status(err.status).json({ success: false, message: err.message });
          throw err;
        }
        await db.query("UPDATE performance_pips SET status = 'Separated', outcome_note = ?, offboarding_id = ?, closed_by = ?, closed_at = NOW() WHERE id = ?",
          [note || null, started.id, req.user.id, pip.id]);
        return res.json({ success: true, message: 'Separation started. Follow the exit checklist under Separation & Offboarding.', data: { offboarding_id: started.id } });
      }
      res.status(400).json({ success: false, message: 'Choose an outcome: improved or separate' });
    } catch (err) { next(err); }
  }

  // ─── Stats ────────────────────────────────────────────────────────────────
  async getPerformanceStats(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [[cycles]] = await db.query('SELECT COUNT(*) AS total FROM performance_cycles WHERE organization_id = ?', [organizationId]);
      const [[goals]] = await db.query(
        `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Completed'), 0) AS completed,
           COALESCE(SUM(status = 'Active'), 0) AS active, AVG(progress_percentage) AS avg_progress
         FROM goals WHERE organization_id = ?`,
        [organizationId]
      );
      const [[reviews]] = await db.query(
        `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Completed'), 0) AS completed,
           COALESCE(SUM(status = 'Pending'), 0) AS pending, AVG(overall_rating) AS avg_rating
         FROM performance_reviews WHERE organization_id = ?`,
        [organizationId]
      );
      const [deptStats] = await db.query(
        `SELECT d.name AS department, COUNT(DISTINCT e.id) AS employees, AVG(pr.overall_rating) AS avg_rating,
           COUNT(pr.id) AS review_count, COALESCE(SUM(pr.status = 'Completed'), 0) AS completed_reviews
         FROM departments d
         JOIN employees e ON e.department_id = d.id
         LEFT JOIN performance_reviews pr ON pr.employee_id = e.id
         WHERE d.organization_id = ?
         GROUP BY d.id, d.name
         ORDER BY avg_rating DESC`,
        [organizationId]
      );
      res.json({ success: true, data: { cycles: cycles.total, goals, reviews, deptStats } });
    } catch (err) { next(err); }
  }
}

module.exports = new PerformanceController();
