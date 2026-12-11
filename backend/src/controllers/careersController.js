const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../config/db');
const notificationService = require('../services/notificationService');
const emailService = require('../services/emailService');

/**
 * Public careers form (jattamkommerce.com/careers.html) → Recruitment pipeline.
 * Applications land in `candidates` of the company's own organisation with stage "Sourced",
 * HR admins get an in-app notification, and the applicant gets an email confirmation.
 */

const RESUME_DIR = path.join(require('../config/paths').UPLOADS_DIR, 'documents/resumes');
const RESUME_EXTS = ['.pdf', '.doc', '.docx', '.rtf', '.odt', '.txt', '.png', '.jpg', '.jpeg', '.zip', '.key', '.fig', '.ppt', '.pptx'];
const MAX_RESUME_MB = 15;

const resumeUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      try { fs.mkdirSync(RESUME_DIR, { recursive: true }); } catch (e) {}
      cb(null, RESUME_DIR);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    }
  }),
  limits: { fileSize: MAX_RESUME_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (RESUME_EXTS.includes(ext)) return cb(null, true);
    cb(Object.assign(new Error(`Please upload your resume as ${RESUME_EXTS.join(', ')}`), { status: 400 }));
  }
}).single('resume');

const clean = (v, max = 500) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v || '');
const validUrl = (v) => !v || /^https?:\/\/\S+$/i.test(v);

/** The organisation that owns the public website: CAREERS_ORG_ID, else the lead manager's organisation. */
async function resolveCareersOrgId() {
  if (process.env.CAREERS_ORG_ID) return Number(process.env.CAREERS_ORG_ID);
  const email = (process.env.LEAD_MANAGER_EMAILS || 'hrms@jattamkommerce.com').split(',')[0].trim();
  const [[row]] = await db.query('SELECT organization_id FROM users WHERE email = ? AND organization_id IS NOT NULL', [email]);
  return row ? row.organization_id : null;
}

// ?src= on a job's apply link says which job board the applicant came from.
const SOURCES = {
  linkedin: 'LinkedIn', naukri: 'Naukri', indeed: 'Indeed', apna: 'Apna', foundit: 'Foundit',
  instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', referral: 'Referral', website: 'Careers website'
};
const sourceFrom = (v) => SOURCES[String(v || '').toLowerCase().trim()] || 'Careers website';

const PUBLIC_JOB_COLUMNS = `jo.id, jo.title, jo.location, jo.employment_type, jo.experience_required, jo.salary_min, jo.salary_max,
  jo.openings_count, jo.deadline, jo.description, jo.responsibilities, jo.requirements, jo.skills, jo.benefits, jo.created_at,
  d.name AS department, o.name AS company`;

function removeUpload(file) {
  if (file && file.path) fs.unlink(file.path, () => {});
}

class CareersController {
  /** Open jobs on the public apply page (only the website's own company). */
  async listJobs(req, res, next) {
    try {
      const orgId = await resolveCareersOrgId();
      if (!orgId) return res.json({ success: true, data: [] });
      const [rows] = await db.query(
        `SELECT ${PUBLIC_JOB_COLUMNS} FROM job_openings jo
           LEFT JOIN departments d ON d.id = jo.department_id JOIN organizations o ON o.id = jo.organization_id
          WHERE jo.organization_id = ? AND jo.status IN ('Open', 'published') ORDER BY jo.created_at DESC LIMIT 100`, [orgId]);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async getJob(req, res, next) {
    try {
      const orgId = await resolveCareersOrgId();
      const [[job]] = orgId ? await db.query(
        `SELECT ${PUBLIC_JOB_COLUMNS} FROM job_openings jo
           LEFT JOIN departments d ON d.id = jo.department_id JOIN organizations o ON o.id = jo.organization_id
          WHERE jo.id = ? AND jo.organization_id = ? AND jo.status IN ('Open', 'published')`, [Number(req.params.id) || 0, orgId]) : [[null]];
      if (!job) return res.status(404).json({ success: false, message: 'This job is no longer open.' });
      res.json({ success: true, data: job });
    } catch (err) { next(err); }
  }

  /** Multer wrapper so upload errors come back as friendly JSON. */
  uploadResume(req, res, next) {
    resumeUpload(req, res, (err) => {
      if (!err) return next();
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      res.status(400).json({ success: false, message: tooBig ? `Resume must be under ${MAX_RESUME_MB} MB` : err.message });
    });
  }

  async apply(req, res, next) {
    const file = req.file;
    try {
      const b = req.body || {};
      // Honeypot: real people never fill this hidden field.
      if (b.website) { removeUpload(file); return res.status(201).json({ success: true, reference: 'JMK-APP-00000' }); }

      const source = sourceFrom(b.src);
      const data = {
        applied_role: clean(b.role, 200) || 'General Application',
        name: clean(b.full_name, 200),
        email: clean(b.email, 255),
        phone: clean(b.phone, 20),
        location: clean(b.location, 150),
        portfolio_url: clean(b.portfolio_url),
        linkedin_url: clean(b.linkedin_url),
        notice_period: clean(b.notice_period, 50),
        expected_salary: clean(b.expected_compensation, 100),
        cover_note: clean(b.note, 4000)
      };

      const errors = {};
      if (!data.name) errors.full_name = 'Please enter your name';
      if (!validEmail(data.email)) errors.email = 'Please enter a valid email';
      if (!data.phone || data.phone.replace(/\D/g, '').length < 8) errors.phone = 'Please enter a valid phone number';
      if (!validUrl(data.portfolio_url)) errors.portfolio_url = 'Link must start with http:// or https://';
      if (!validUrl(data.linkedin_url)) errors.linkedin_url = 'Link must start with http:// or https://';
      if (Object.keys(errors).length) {
        removeUpload(file);
        return res.status(400).json({ success: false, message: Object.values(errors)[0], errors });
      }

      const orgId = await resolveCareersOrgId();
      if (!orgId) {
        removeUpload(file);
        console.error('[Careers] No organisation configured for website applications (set CAREERS_ORG_ID).');
        return res.status(503).json({ success: false, message: 'Applications are temporarily unavailable. Please email hr@jattamkommerce.com.' });
      }

      // A job's own apply page sends job_id: link to that opening and use its exact title.
      let opening = null;
      if (Number(b.job_id)) {
        [[opening]] = await db.query(
          `SELECT id, title FROM job_openings WHERE id = ? AND organization_id = ? AND status IN ('Open', 'published')`,
          [Number(b.job_id), orgId]);
        if (opening) data.applied_role = opening.title;
      }
      if (!opening) {
        [[opening]] = await db.query(
          `SELECT id, title FROM job_openings WHERE organization_id = ? AND title = ? AND status IN ('Open', 'published') LIMIT 1`,
          [orgId, data.applied_role]);
      }
      // Same person applying again for the same role within 30 days: update instead of duplicating.
      const [[dupe]] = await db.query(
        `SELECT id, reference_code FROM candidates WHERE organization_id = ? AND email = ? AND applied_role = ?
           AND created_at > NOW() - INTERVAL 30 DAY ORDER BY id DESC LIMIT 1`,
        [orgId, data.email, data.applied_role]
      );
      const resumeUrl = file ? `/uploads/documents/resumes/${file.filename}` : null;
      const [first, ...rest] = data.name.split(/\s+/);

      let candidateId;
      let reference;
      if (dupe) {
        candidateId = dupe.id;
        reference = dupe.reference_code;
        await db.query(
          `UPDATE candidates SET name = ?, first_name = ?, last_name = ?, phone = ?, location = ?, portfolio_url = ?, linkedin_url = ?,
             notice_period = ?, expected_salary = ?, cover_note = COALESCE(?, cover_note), resume_url = COALESCE(?, resume_url)
           WHERE id = ?`,
          [data.name, first, rest.join(' ') || null, data.phone, data.location, data.portfolio_url, data.linkedin_url,
            data.notice_period, data.expected_salary, data.cover_note, resumeUrl, candidateId]
        );
      } else {
        const [result] = await db.query(
          `INSERT INTO candidates
             (organization_id, job_opening_id, name, first_name, last_name, email, phone, source, stage, status,
              applied_role, location, portfolio_url, linkedin_url, notice_period, expected_salary, cover_note, notes, resume_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Sourced', 'applied', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [orgId, opening ? opening.id : null, data.name, first, rest.join(' ') || null, data.email, data.phone, source,
            data.applied_role, data.location, data.portfolio_url, data.linkedin_url, data.notice_period,
            data.expected_salary, data.cover_note, data.cover_note, resumeUrl]
        );
        candidateId = result.insertId;
        reference = `JMK-APP-${String(candidateId).padStart(5, '0')}`;
        await db.query('UPDATE candidates SET reference_code = ? WHERE id = ?', [reference, candidateId]);
        await db.query(
          `INSERT INTO candidate_status_history (organization_id, candidate_id, stage, new_status, notes)
           VALUES (?, ?, 'Sourced', 'applied', ?)`,
          [orgId, candidateId, `Applied via ${source === 'Careers website' ? 'the careers website' : source}`]
        ).catch(() => {});
      }

      await notificationService.notifyAdmins(orgId, {
        title: `New job application: ${data.name}`,
        message: `${data.name} applied for ${data.applied_role}${data.location ? ` from ${data.location}` : ''}${source !== 'Careers website' ? ` (via ${source})` : ''}. Notice: ${data.notice_period || 'not given'}.${resumeUrl ? ' Resume attached.' : ''}`,
        type: 'job_application',
        actionUrl: `/app/recruitment?candidate=${candidateId}`
      });

      emailService.sendCareerApplicationEmails({ ...data, reference, resume_url: resumeUrl, organization_id: orgId, candidate_id: candidateId, source }).catch(() => {});

      res.status(201).json({ success: true, message: 'Application received', reference, updated: Boolean(dupe) });
    } catch (err) {
      removeUpload(file);
      next(err);
    }
  }
}

module.exports = new CareersController();
module.exports.resolveCareersOrgId = resolveCareersOrgId;
