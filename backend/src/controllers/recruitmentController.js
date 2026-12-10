const db = require('../config/db');

class RecruitmentController {
  // ─── JOB OPENINGS ───────────────────────────────────────────────────────

  async getJobOpenings(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { status, department_id } = req.query;
      let query = `
        SELECT jo.*, d.name as department_name,
          (SELECT COUNT(*) FROM candidates c WHERE c.job_opening_id = jo.id) as candidate_count,
          (SELECT COUNT(*) FROM candidates c WHERE c.job_opening_id = jo.id AND c.stage NOT IN ('Hired', 'Rejected')) as active_count,
          (SELECT COUNT(*) FROM candidates c WHERE c.job_opening_id = jo.id AND c.stage = 'Hired') as hired_count,
          (SELECT GROUP_CONCAT(p.platform) FROM job_postings p WHERE p.job_opening_id = jo.id) as posted_on
        FROM job_openings jo
        LEFT JOIN departments d ON jo.department_id = d.id
        WHERE jo.organization_id = ?
      `;
      const params = [organizationId];
      if (status) { query += ` AND jo.status = ?`; params.push(status); }
      if (department_id) { query += ` AND jo.department_id = ?`; params.push(department_id); }
      query += ` ORDER BY jo.created_at DESC`;
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createJobOpening(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const {
        title, department_id, location, employment_type, experience_required,
        description, requirements, responsibilities, salary_min, salary_max,
        openings_count, priority, deadline, skills, benefits
      } = req.body;
      if (!title) return res.status(400).json({ success: false, message: 'Job title is required' });
      const [result] = await db.query(`
        INSERT INTO job_openings
          (organization_id, title, department_id, location, employment_type, experience_required,
           description, requirements, responsibilities, salary_min, salary_max,
           openings_count, priority, deadline, status, created_by, skills, benefits)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?)
      `, [organizationId, title, department_id || null, location || null, employment_type || 'Full-Time',
          experience_required || null, description || null, requirements || null,
          responsibilities || null, salary_min || null, salary_max || null,
          openings_count || 1, priority || 'Medium', deadline || null, req.user.id, skills || null, benefits || null]);
      res.status(201).json({ success: true, message: 'Job opening created', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async updateJobOpening(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const {
        title, department_id, location, employment_type, experience_required,
        description, requirements, responsibilities, salary_min, salary_max,
        openings_count, priority, deadline, status, skills, benefits
      } = req.body;
      const [check] = await db.query(`SELECT id FROM job_openings WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      if (!check.length) return res.status(404).json({ success: false, message: 'Job opening not found' });
      await db.query(`
        UPDATE job_openings SET
          title = COALESCE(?, title), department_id = COALESCE(?, department_id),
          location = COALESCE(?, location), employment_type = COALESCE(?, employment_type),
          experience_required = COALESCE(?, experience_required), description = COALESCE(?, description),
          requirements = COALESCE(?, requirements), responsibilities = COALESCE(?, responsibilities),
          salary_min = COALESCE(?, salary_min), salary_max = COALESCE(?, salary_max),
          openings_count = COALESCE(?, openings_count), priority = COALESCE(?, priority),
          deadline = COALESCE(?, deadline), status = COALESCE(?, status),
          skills = COALESCE(?, skills), benefits = COALESCE(?, benefits)
        WHERE id = ? AND organization_id = ?
      `, [title, department_id, location, employment_type, experience_required, description,
          requirements, responsibilities, salary_min, salary_max, openings_count, priority,
          deadline, status, skills ?? null, benefits ?? null, id, organizationId]);
      res.json({ success: true, message: 'Job opening updated' });
    } catch (err) { next(err); }
  }

  async deleteJobOpening(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      await db.query(`DELETE FROM job_openings WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      res.json({ success: true, message: 'Job opening deleted' });
    } catch (err) { next(err); }
  }

  // ─── CANDIDATES ─────────────────────────────────────────────────────────

  async getCandidates(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { job_opening_id, stage, search } = req.query;
      let query = `
        SELECT c.*, jo.title as job_title, d.name as department_name,
          (SELECT ROUND(AVG(h.rating), 1) FROM candidate_status_history h WHERE h.candidate_id = c.id AND h.rating IS NOT NULL) as avg_rating,
          (SELECT MAX(h.created_at) FROM candidate_status_history h WHERE h.candidate_id = c.id) as stage_since,
          (SELECT CONCAT_WS('|', h.intimation, h.email_status, h.created_at) FROM candidate_status_history h
             WHERE h.candidate_id = c.id AND h.decision IS NOT NULL ORDER BY h.id DESC LIMIT 1) as last_intimation
        FROM candidates c
        LEFT JOIN job_openings jo ON c.job_opening_id = jo.id
        LEFT JOIN departments d ON jo.department_id = d.id
        WHERE c.organization_id = ?
      `;
      const params = [organizationId];
      if (job_opening_id) { query += ` AND c.job_opening_id = ?`; params.push(job_opening_id); }
      if (stage) { query += ` AND c.stage = ?`; params.push(stage); }
      if (search) {
        query += ` AND (c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)`;
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      query += ` ORDER BY c.created_at DESC`;
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createCandidate(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const {
        job_opening_id, name, email, phone, current_company, current_role,
        experience_years, expected_salary, source, notes, stage
      } = req.body;
      if (!name) return res.status(400).json({ success: false, message: 'Candidate name is required' });
      const [result] = await db.query(`
        INSERT INTO candidates
          (organization_id, job_opening_id, name, email, phone, current_company,
           current_role, experience_years, expected_salary, source, notes, stage, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [organizationId, job_opening_id || null, name, email || null, phone || null,
          current_company || null, current_role || null, experience_years || null,
          expected_salary || null, source || 'Direct', notes || null, stage || 'Sourced', req.user.id]);
      
      // Log initial status
      await db.query(`
        INSERT INTO candidate_status_history (candidate_id, stage, changed_by, notes)
        VALUES (?, ?, ?, ?)
      `, [result.insertId, stage || 'Sourced', req.user.id, 'Candidate added']);

      res.status(201).json({ success: true, message: 'Candidate added', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async updateCandidateStage(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const { stage, notes } = req.body;
      if (!stage) return res.status(400).json({ success: false, message: 'Stage is required' });
      const validStages = ['Sourced', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected'];
      if (!validStages.includes(stage)) return res.status(400).json({ success: false, message: 'Invalid stage' });

      const [check] = await db.query(`SELECT id FROM candidates WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      if (!check.length) return res.status(404).json({ success: false, message: 'Candidate not found' });

      await db.query(`UPDATE candidates SET stage = ? WHERE id = ? AND organization_id = ?`, [stage, id, organizationId]);
      await db.query(`
        INSERT INTO candidate_status_history (candidate_id, stage, changed_by, notes)
        VALUES (?, ?, ?, ?)
      `, [id, stage, req.user.id, notes || null]);

      res.json({ success: true, message: 'Candidate stage updated' });
    } catch (err) { next(err); }
  }

  async updateCandidate(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const {
        name, email, phone, current_company, current_role,
        experience_years, expected_salary, source, notes, stage, rating
      } = req.body;
      const [check] = await db.query(`SELECT id FROM candidates WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      if (!check.length) return res.status(404).json({ success: false, message: 'Candidate not found' });

      await db.query(`
        UPDATE candidates SET
          name = COALESCE(?, name), email = COALESCE(?, email), phone = COALESCE(?, phone),
          current_company = COALESCE(?, current_company), current_role = COALESCE(?, current_role),
          experience_years = COALESCE(?, experience_years), expected_salary = COALESCE(?, expected_salary),
          source = COALESCE(?, source), notes = COALESCE(?, notes), stage = COALESCE(?, stage),
          rating = COALESCE(?, rating)
        WHERE id = ? AND organization_id = ?
      `, [name, email, phone, current_company, current_role, experience_years,
          expected_salary, source, notes, stage, rating, id, organizationId]);
      res.json({ success: true, message: 'Candidate updated' });
    } catch (err) { next(err); }
  }

  async deleteCandidate(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      await db.query(`DELETE FROM candidates WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      res.json({ success: true, message: 'Candidate deleted' });
    } catch (err) { next(err); }
  }

  async getCandidateHistory(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const [history] = await db.query(`
        SELECT h.*, u.first_name, u.last_name
        FROM candidate_status_history h
        JOIN candidates c ON h.candidate_id = c.id
        LEFT JOIN users u ON h.changed_by = u.id
        WHERE h.candidate_id = ? AND c.organization_id = ?
        ORDER BY h.created_at DESC
      `, [id, organizationId]);
      res.json({ success: true, data: history });
    } catch (err) { next(err); }
  }

  // ─── INTERVIEWS ──────────────────────────────────────────────────────────

  async scheduleInterview(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const {
        candidate_id, interview_date, interview_type, interviewer_user_id, notes
      } = req.body;
      if (!candidate_id || !interview_date) {
        return res.status(400).json({ success: false, message: 'Candidate and interview date are required' });
      }
      const [check] = await db.query(`SELECT id FROM candidates WHERE id = ? AND organization_id = ?`, [candidate_id, organizationId]);
      if (!check.length) return res.status(404).json({ success: false, message: 'Candidate not found' });

      const [result] = await db.query(`
        INSERT INTO interviews (candidate_id, organization_id, interview_date, interview_type, interviewer_user_id, notes, status)
        VALUES (?, ?, ?, ?, ?, ?, 'Scheduled')
      `, [candidate_id, organizationId, interview_date, interview_type || 'In-Person', interviewer_user_id || null, notes || null]);

      res.status(201).json({ success: true, message: 'Interview scheduled', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async getInterviews(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { candidate_id } = req.query;
      let query = `
        SELECT i.*, c.name as candidate_name, u.first_name as interviewer_first, u.last_name as interviewer_last
        FROM interviews i
        JOIN candidates c ON i.candidate_id = c.id
        LEFT JOIN users u ON i.interviewer_user_id = u.id
        WHERE i.organization_id = ?
      `;
      const params = [organizationId];
      if (candidate_id) { query += ` AND i.candidate_id = ?`; params.push(candidate_id); }
      query += ` ORDER BY i.interview_date DESC`;
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async updateInterview(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const { status, feedback, rating, notes } = req.body;
      await db.query(`
        UPDATE interviews SET
          status = COALESCE(?, status), feedback = COALESCE(?, feedback),
          rating = COALESCE(?, rating), notes = COALESCE(?, notes)
        WHERE id = ? AND organization_id = ?
      `, [status, feedback, rating, notes, id, organizationId]);
      res.json({ success: true, message: 'Interview updated' });
    } catch (err) { next(err); }
  }

  // ─── PIPELINE STATS ──────────────────────────────────────────────────────

  async getPipelineStats(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [stages] = await db.query(`
        SELECT stage, COUNT(*) as count
        FROM candidates WHERE organization_id = ?
        GROUP BY stage
      `, [organizationId]);
      const [jobs] = await db.query(`
        SELECT status, COUNT(*) as count FROM job_openings WHERE organization_id = ? GROUP BY status
      `, [organizationId]);
      const [recentHires] = await db.query(`
        SELECT c.name, c.email, jo.title as role, c.updated_at as hired_date
        FROM candidates c LEFT JOIN job_openings jo ON c.job_opening_id = jo.id
        WHERE c.organization_id = ? AND c.stage = 'Hired'
        ORDER BY c.updated_at DESC LIMIT 5
      `, [organizationId]);
      res.json({ success: true, data: { stages, jobs, recentHires } });
    } catch (err) { next(err); }
  }
}

module.exports = new RecruitmentController();
