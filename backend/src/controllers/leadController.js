/**
 * Website Leads (Book a Demo) Controller
 *
 * Public:   POST /public/demo-requests   -> stores the lead, scores it with Stella AI, emails sales
 * Private:  GET  /leads                  -> pipeline for the JMK sales team
 *           GET  /leads/access           -> whether the signed-in user can see the pipeline
 *           PATCH /leads/:id             -> update status / notes
 *           POST /leads/:id/rescore      -> re-run Stella AI scoring
 */

const db = require('../config/db');
const emailService = require('../services/emailService');
const { analyseLead, normaliseInterests } = require('../services/leadIntelligenceService');

const VALID_SEGMENTS = ['business', 'individual'];
const VALID_TEAM_SIZES = ['1-10', '11-50', '51-200', '201-500', '500+'];
const VALID_STATUSES = ['new', 'contacted', 'demo_scheduled', 'won', 'lost'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const clip = (value, max) => {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Who may work the sales pipeline: platform super admins, plus the vendor
 * organisation's own admins listed in LEAD_MANAGER_EMAILS (comma separated).
 * Other tenants' admins never see JMK's sales leads.
 */
async function canManageLeads(user) {
  if (!user) return false;
  if (user.roles?.includes('SUPER_ADMIN')) return true;
  if (!user.roles?.some(r => ['ORG_ADMIN', 'HR_ADMIN'].includes(r))) return false;

  const allowList = (process.env.LEAD_MANAGER_EMAILS || 'hrms@jattamkommerce.com')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  try {
    const [rows] = await db.query('SELECT email FROM users WHERE id = ? LIMIT 1', [user.id]);
    return rows.length > 0 && allowList.includes(String(rows[0].email).toLowerCase());
  } catch {
    return false;
  }
}

exports.canManageLeads = canManageLeads;

exports.createDemoRequest = async (req, res) => {
  try {
    const body = req.body || {};

    // Honeypot: bots fill every field, people never see this one.
    if (body.website) {
      return res.status(201).json({ success: true, message: 'Thanks! We will be in touch shortly.' });
    }

    const segment = VALID_SEGMENTS.includes(body.segment) ? body.segment : 'business';
    const lead = {
      segment,
      full_name: clip(body.fullName || body.full_name, 150),
      email: clip(body.email, 255)?.toLowerCase() || null,
      phone: clip(body.phone, 30),
      company_name: clip(body.companyName || body.company_name, 200),
      team_size: VALID_TEAM_SIZES.includes(body.teamSize || body.team_size) ? (body.teamSize || body.team_size) : null,
      industry: clip(body.industry, 100),
      interests: normaliseInterests(body.interests).slice(0, 10).map(i => i.slice(0, 40)).join(',') || null,
      preferred_date: /^\d{4}-\d{2}-\d{2}$/.test(body.preferredDate || '') ? body.preferredDate : null,
      preferred_slot: clip(body.preferredSlot, 40),
      message: clip(body.message, 2000),
      source: clip(body.source, 60) || 'website'
    };

    const errors = {};
    if (!lead.full_name || lead.full_name.length < 2) errors.fullName = 'Please enter your name';
    if (!lead.email || !EMAIL_RE.test(lead.email)) errors.email = 'Please enter a valid email address';
    if (lead.phone && lead.phone.replace(/\D/g, '').length < 10) errors.phone = 'Please enter a valid phone number';
    if (segment === 'business' && !lead.company_name) errors.companyName = 'Please enter your company name';
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, message: 'Please check the highlighted fields', errors });
    }

    const ai = analyseLead(lead);
    const [result] = await db.query(
      `INSERT INTO demo_requests
        (segment, full_name, email, phone, company_name, team_size, industry, interests,
         preferred_date, preferred_slot, message, source, ai_score, ai_priority, ai_summary,
         ai_next_action, ai_reply_draft, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lead.segment, lead.full_name, lead.email, lead.phone, lead.company_name, lead.team_size,
        lead.industry, lead.interests, lead.preferred_date, lead.preferred_slot, lead.message,
        lead.source, ai.ai_score, ai.ai_priority, ai.ai_summary, ai.ai_next_action,
        ai.ai_reply_draft, clip(req.ip, 64)
      ]
    );

    // Emails are best-effort and must not delay or fail the visitor's request.
    emailService.sendDemoRequestEmails({ ...lead, ...ai }).catch(() => {});

    res.status(201).json({
      success: true,
      id: result.insertId,
      message: segment === 'individual'
        ? 'Thanks! We have emailed you the next steps. You can also start free right away.'
        : 'Thanks! Our team will contact you within one business day to confirm your demo.'
    });
  } catch (error) {
    console.error('[LeadController] createDemoRequest failed:', error.message);
    res.status(500).json({ success: false, message: 'We could not save your request. Please email hr.jattamkommerce@gmail.com.' });
  }
};

exports.getAccess = async (req, res) => {
  res.json({ success: true, allowed: await canManageLeads(req.user) });
};

exports.getLeads = async (req, res) => {
  try {
    if (!(await canManageLeads(req.user))) {
      return res.status(403).json({ success: false, message: 'Only the sales team can view demo requests.' });
    }

    const { status, segment, priority, search } = req.query;
    let sql = 'SELECT * FROM demo_requests WHERE 1=1';
    const params = [];
    if (status && VALID_STATUSES.includes(status)) { sql += ' AND status = ?'; params.push(status); }
    if (segment && VALID_SEGMENTS.includes(segment)) { sql += ' AND segment = ?'; params.push(segment); }
    if (priority && ['hot', 'warm', 'cold'].includes(priority)) { sql += ' AND ai_priority = ?'; params.push(priority); }
    if (search) {
      sql += ' AND (full_name LIKE ? OR email LIKE ? OR company_name LIKE ?)';
      const like = `%${String(search).slice(0, 80)}%`;
      params.push(like, like, like);
    }
    sql += " ORDER BY FIELD(status, 'new', 'contacted', 'demo_scheduled', 'won', 'lost'), ai_score DESC, created_at DESC LIMIT 300";
    const [leads] = await db.query(sql, params);

    const [[stats]] = await db.query(`
      SELECT
        COUNT(*) AS total,
        SUM(status = 'new') AS new_count,
        SUM(ai_priority = 'hot' AND status IN ('new', 'contacted')) AS hot_open,
        SUM(status = 'demo_scheduled') AS scheduled,
        SUM(status = 'won') AS won,
        SUM(segment = 'business') AS business,
        SUM(segment = 'individual') AS individual,
        SUM(created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)) AS last_7_days
      FROM demo_requests
    `);

    const normalised = Object.fromEntries(Object.entries(stats || {}).map(([k, v]) => [k, Number(v) || 0]));
    res.json({ success: true, data: leads, stats: normalised });
  } catch (error) {
    console.error('[LeadController] getLeads failed:', error.message);
    res.status(500).json({ success: false, message: 'Failed to load demo requests' });
  }
};

exports.updateLead = async (req, res) => {
  try {
    if (!(await canManageLeads(req.user))) {
      return res.status(403).json({ success: false, message: 'Only the sales team can update demo requests.' });
    }
    const id = parseInt(req.params.id, 10);
    const { status, notes } = req.body || {};
    const sets = [];
    const params = [];
    if (status !== undefined) {
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      sets.push('status = ?');
      params.push(status);
    }
    if (notes !== undefined) {
      sets.push('notes = ?');
      params.push(clip(notes, 4000));
    }
    if (sets.length === 0) {
      return res.status(400).json({ success: false, message: 'Nothing to update' });
    }
    params.push(id);
    const [result] = await db.query(`UPDATE demo_requests SET ${sets.join(', ')} WHERE id = ?`, params);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Demo request not found' });
    }
    const [[lead]] = await db.query('SELECT * FROM demo_requests WHERE id = ?', [id]);
    res.json({ success: true, data: lead });
  } catch (error) {
    console.error('[LeadController] updateLead failed:', error.message);
    res.status(500).json({ success: false, message: 'Failed to update demo request' });
  }
};

exports.rescoreLead = async (req, res) => {
  try {
    if (!(await canManageLeads(req.user))) {
      return res.status(403).json({ success: false, message: 'Only the sales team can update demo requests.' });
    }
    const id = parseInt(req.params.id, 10);
    const [[lead]] = await db.query('SELECT * FROM demo_requests WHERE id = ?', [id]);
    if (!lead) return res.status(404).json({ success: false, message: 'Demo request not found' });
    const ai = analyseLead(lead);
    await db.query(
      'UPDATE demo_requests SET ai_score = ?, ai_priority = ?, ai_summary = ?, ai_next_action = ?, ai_reply_draft = ? WHERE id = ?',
      [ai.ai_score, ai.ai_priority, ai.ai_summary, ai.ai_next_action, ai.ai_reply_draft, id]
    );
    res.json({ success: true, data: { ...lead, ...ai } });
  } catch (error) {
    console.error('[LeadController] rescoreLead failed:', error.message);
    res.status(500).json({ success: false, message: 'Failed to rescore demo request' });
  }
};
