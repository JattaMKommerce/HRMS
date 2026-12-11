const db = require('../config/db');

/**
 * Recruitment workflow: every move of a candidate is a decision with a rating, a reason, and a record of
 * how the candidate was told (an email whose server receipt is stored, or a phone call / meeting noted by HR).
 * Also: AI-drafted job posts, and tracking where each opening was posted.
 */

const STAGES = ['Sourced', 'Screening', 'Interview', 'Offered', 'Hired'];
const INTIMATIONS = ['email', 'phone', 'in_person', 'none'];
const PLATFORMS = ['linkedin', 'naukri', 'indeed', 'apna', 'foundit', 'other'];
const fail = (status, message) => Object.assign(new Error(message), { status });
const clip = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);

const nextStage = (stage) => {
  const i = STAGES.indexOf(stage);
  return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1] : null;
};

async function orgName(orgId) {
  const [[o]] = await db.query('SELECT name FROM organizations WHERE id = ?', [orgId]);
  return o?.name || 'our company';
}
async function userName(userId) {
  const [[u]] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [userId]);
  return { name: [u?.first_name, u?.last_name].filter(Boolean).join(' ') || 'HR Team', email: u?.email || null };
}
async function loadCandidate(orgId, id) {
  const [[c]] = await db.query(
    `SELECT c.*, jo.title AS job_title FROM candidates c
       LEFT JOIN job_openings jo ON jo.id = c.job_opening_id
      WHERE c.id = ? AND c.organization_id = ?`, [id, orgId]);
  if (!c) throw fail(404, 'Candidate not found');
  c.display_name = c.name || [c.first_name, c.last_name].filter(Boolean).join(' ') || 'Candidate';
  c.role = c.job_title || c.applied_role || 'the role you applied for';
  return c;
}

/** Interview time for the email, always in India time. ISO strings with a zone are exact; bare "2026-12-12T10:30" is taken as India time. */
function fmtWhen(dt) {
  const str = String(dt || '');
  const opts = { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' };
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('en-IN', { ...opts, timeZone: 'Asia/Kolkata' });
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(str);
  if (!m) return str;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toLocaleString('en-IN', { ...opts, timeZone: 'UTC' });
}
/** The stored interview time (the pool writes JS dates in UTC). */
function toDbDate(dt) {
  const str = String(dt || '');
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(str)) { const d = new Date(str); if (!Number.isNaN(d.getTime())) return d; }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(str);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 330 * 60000) : null;
}

/** The default email for a decision. HR can edit it before it goes. */
function template({ candidate, toStage, org, hr, interview }) {
  const first = String(candidate.display_name).split(/\s+/)[0];
  const role = candidate.role;
  const sign = `Regards,\n${hr.name}\nHR Team, ${org}`;
  switch (toStage) {
    case 'Screening':
      return {
        subject: `Your application for ${role} has been shortlisted`,
        body: `Hi ${first},\n\nThank you for applying for ${role} at ${org}. We have reviewed your profile and are happy to let you know you have been shortlisted for the next step, a short screening conversation.\n\nSomeone from our team will contact you within the next 2–3 working days. Please keep your phone handy.\n\n${sign}`
      };
    case 'Interview': {
      const when = interview?.date ? fmtWhen(interview.date) : null;
      const mode = interview?.mode || 'In-person';
      const place = interview?.location ? `\n${mode === 'Video call' ? 'Link' : 'Where'}: ${interview.location}` : '';
      return {
        subject: `Interview invitation: ${role} at ${org}`,
        body: when
          ? `Hi ${first},\n\nWe would like to invite you to an interview for ${role} at ${org}.\n\nWhen: ${when}\nType: ${mode}${place}\n\nPlease reply to this email to confirm you can make it, or suggest another time if this does not work for you.\n\n${sign}`
          : `Hi ${first},\n\nGood news: you have cleared the screening for ${role} at ${org}, and we would like to invite you to an interview.\n\nWe will share the date, time and details shortly. Please reply with the days and times that suit you this week.\n\n${sign}`
      };
    }
    case 'Offered':
      return {
        subject: `Offer for ${role} at ${org}`,
        body: `Hi ${first},\n\nWe are pleased to let you know that you have been selected for ${role} at ${org}. Congratulations!\n\nOur HR team will send your formal offer letter with compensation and joining details shortly. Please reply to this email to confirm your interest.\n\n${sign}`
      };
    case 'Hired':
      return {
        subject: `Welcome to ${org}!`,
        body: `Hi ${first},\n\nYour joining as ${role} at ${org} is confirmed. Welcome to the team!\n\nBefore your first day you will receive your employee login for JMK HRMS, where you can complete your documents, mark attendance and see your payslips.\n\nWe look forward to working with you.\n\n${sign}`
      };
    case 'Rejected':
      return {
        subject: `Your application for ${role} at ${org}`,
        body: `Hi ${first},\n\nThank you for your interest in ${role} at ${org} and for the time you gave us.\n\nAfter careful consideration, we have decided to move forward with other candidates whose experience more closely matches what this role needs right now. This was not an easy decision.\n\nWe will keep your profile on file and reach out if a suitable opening comes up. We wish you all the best.\n\n${sign}`
      };
    default:
      return { subject: `Update on your application for ${role}`, body: `Hi ${first},\n\nThere is an update on your application for ${role} at ${org}.\n\n${sign}` };
  }
}

class RecruitmentWorkflow {
  get STAGES() { return STAGES; }

  resolveTarget(candidate, decision, requested) {
    if (decision === 'reject') return 'Rejected';
    if (requested && STAGES.includes(requested) && STAGES.indexOf(requested) > STAGES.indexOf(candidate.stage)) return requested;
    return nextStage(candidate.stage);
  }

  /** What the decision dialog shows before HR confirms: the target stage and the draft email. */
  async preview(orgId, userId, candidateId, { decision = 'advance', to_stage, interview } = {}) {
    const candidate = await loadCandidate(orgId, candidateId);
    if (candidate.stage === 'Hired' || candidate.stage === 'Rejected') throw fail(400, `${candidate.display_name} is already ${candidate.stage.toLowerCase()}.`);
    const toStage = this.resolveTarget(candidate, decision, to_stage);
    if (!toStage) throw fail(400, 'This candidate has no next stage.');
    const [org, hr] = await Promise.all([orgName(orgId), userName(userId)]);
    return {
      from_stage: candidate.stage, to_stage: toStage, email_to: candidate.email || null,
      ...template({ candidate, toStage, org, hr, interview })
    };
  }

  /**
   * Record a decision: move the stage, store the rating and reason, and tell the candidate.
   * payload: { decision: 'advance'|'reject', to_stage?, rating 1-5, feedback, intimation: 'email'|'phone'|'in_person'|'none',
   *            email_subject?, email_body?, interview?: { date, mode, location } }
   */
  async decide(orgId, userId, candidateId, payload = {}) {
    const decision = payload.decision === 'reject' ? 'reject' : 'advance';
    const rating = Number(payload.rating);
    const feedback = clip(payload.feedback, 2000);
    const intimation = INTIMATIONS.includes(payload.intimation) ? payload.intimation : 'email';
    if (!(rating >= 1 && rating <= 5)) throw fail(400, 'Give a rating from 1 to 5 stars.');
    if (!feedback || feedback.length < 5) throw fail(400, 'Write a short reason for this decision.');

    const candidate = await loadCandidate(orgId, candidateId);
    if (candidate.stage === 'Hired' || candidate.stage === 'Rejected') throw fail(400, `${candidate.display_name} is already ${candidate.stage.toLowerCase()}.`);
    const toStage = this.resolveTarget(candidate, decision, payload.to_stage);
    if (!toStage) throw fail(400, 'This candidate has no next stage.');
    if (intimation === 'email' && !candidate.email) throw fail(400, 'This candidate has no email address. Choose phone call or in person, or add their email first.');

    const interview = toStage === 'Interview' && payload.interview?.date && toDbDate(payload.interview.date) ? {
      date: payload.interview.date, mode: clip(payload.interview.mode, 30) || 'In-person', location: clip(payload.interview.location, 400)
    } : null;

    const [org, hr] = await Promise.all([orgName(orgId), userName(userId)]);
    const draft = template({ candidate, toStage, org, hr, interview });
    const subject = clip(payload.email_subject, 300) || draft.subject;
    const body = clip(payload.email_body, 10000) || draft.body;

    let interviewId = null;
    if (interview) {
      const [r] = await db.query(
        `INSERT INTO interviews (candidate_id, organization_id, job_opening_id, interview_date, interview_type, interviewer_user_id, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Scheduled')`,
        [candidate.id, orgId, candidate.job_opening_id || null, toDbDate(interview.date), interview.mode, userId, interview.location]);
      interviewId = r.insertId;
    }

    let email = { status: null };
    if (intimation === 'email') {
      const emailService = require('./emailService');
      const details = [['Role', candidate.job_title || candidate.applied_role || 'Open role']];
      if (toStage !== 'Rejected') details.push(['Stage', toStage]);
      if (interview) {
        details.push(['When', fmtWhen(interview.date), { highlight: true }], ['Type', interview.mode]);
        if (interview.location) details.push([interview.mode === 'Video call' ? 'Link' : 'Where', interview.location, /^https?:\/\//i.test(interview.location) ? { link: interview.location } : {}]);
      }
      email = await emailService.sendCandidateUpdate({
        to: candidate.email, subject, body, fromName: `${org} Careers`, stage: toStage, organizationId: orgId, details
      });
      // Nothing moves if the candidate could not be told: HR fixes the address or picks another way.
      if (email.status !== 'sent') {
        if (interviewId) await db.query('DELETE FROM interviews WHERE id = ?', [interviewId]).catch(() => {});
        throw fail(502, `The email could not be sent (${email.error || email.status}). The stage was not changed.`);
      }
    }

    await db.query('UPDATE candidates SET stage = ? WHERE id = ? AND organization_id = ?', [toStage, candidate.id, orgId]);
    const [h] = await db.query(
      `INSERT INTO candidate_status_history
         (organization_id, candidate_id, old_status, new_status, stage, from_stage, decision, rating, notes, changed_by,
          intimation, email_to, email_subject, email_body, email_status, email_message_id, email_error, email_sent_at, interview_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orgId, candidate.id, candidate.stage, toStage, toStage, candidate.stage, decision, rating, feedback, userId,
        intimation,
        intimation === 'email' ? candidate.email : null,
        intimation === 'email' ? subject : null,
        intimation === 'email' ? body : null,
        email.status, clip(email.messageId, 300), clip(email.error, 300),
        intimation === 'email' ? new Date() : null,
        interviewId]);
    const [[avg]] = await db.query(
      'SELECT ROUND(AVG(rating)) AS r FROM candidate_status_history WHERE candidate_id = ? AND rating IS NOT NULL', [candidate.id]);
    await db.query('UPDATE candidates SET rating = ? WHERE id = ?', [avg?.r || rating, candidate.id]);

    // HR sees it in the notification bell, like onboarding emails: who was told, how, and by whom.
    const fromEmail = intimation === "email" ? ((email.from || "").match(/<([^>]+)>/) || [])[1] || email.from || null : null;
    try {
      const notificationService = require("./notificationService");
      const who = candidate.display_name || "Candidate";
      const moved = toStage === "Rejected" ? "was rejected" : `moved to ${toStage}`;
      const how = intimation === "email"
        ? `Email "${subject}" sent to ${candidate.email} from ${fromEmail || "the HR Gmail"}`
        : intimation === "phone" ? "Told by phone call" : intimation === "in_person" ? "Told in person" : "Not told yet";
      await notificationService.notifyAdmins(orgId, {
        title: intimation === "email" ? `Email sent to ${who}` : `${who} ${moved}`,
        message: `${who} ${moved} by ${hr.name}. ${how}.`,
        type: "recruitment",
        actionUrl: `/app/recruitment?candidate=${candidate.id}`
      });
    } catch (err) {
      console.warn("[Recruitment] Could not notify HR:", err.message);
    }

    return {
      id: h.insertId, from_stage: candidate.stage, to_stage: toStage, email_status: email.status, interview_id: interviewId,
      intimation, email_to: intimation === "email" ? candidate.email : null, email_from: fromEmail
    };
  }

  /** Everything that happened to a candidate, newest first: the proof trail. */
  async timeline(orgId, candidateId) {
    await loadCandidate(orgId, candidateId);
    const [rows] = await db.query(
      `SELECT h.id, h.created_at, COALESCE(h.stage, h.new_status) AS stage, h.from_stage, h.decision, h.rating, h.notes,
              h.intimation, h.email_to, h.email_subject, h.email_body, h.email_status, h.email_message_id, h.email_error, h.email_sent_at,
              h.interview_id, i.interview_date, i.interview_type, i.notes AS interview_place,
              TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS by_name
         FROM candidate_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         LEFT JOIN interviews i ON i.id = h.interview_id
        WHERE h.candidate_id = ?
        ORDER BY h.created_at DESC, h.id DESC`, [candidateId]);
    return rows;
  }

  // ── Job posts ────────────────────────────────────────────────────────────
  /** A complete job post from a few basics. Uses the AI provider when configured, otherwise a solid template. */
  async draftJob(orgId, input = {}) {
    const title = clip(input.title, 150);
    if (!title) throw fail(400, 'Enter the job title first.');
    const org = await orgName(orgId);
    const basics = {
      title, company: org,
      department: clip(input.department, 100), location: clip(input.location, 100),
      employment_type: clip(input.employment_type, 30), experience: clip(input.experience_required, 60),
      salary: input.salary_min || input.salary_max ? `${input.salary_min || ''}-${input.salary_max || ''} INR per year` : null,
      hr_notes: clip(input.notes || input.description, 800)
    };
    let ai = null;
    try {
      const { getProvider } = require('./ai/aiProviderFactory');
      const provider = getProvider();
      ai = await provider?.completeJson?.(
        'You write clear, inclusive, specific job posts for Indian job boards (LinkedIn, Naukri, Indeed, Apna). ' +
        'Reply with JSON only: {"summary": string (2-3 sentences about the role and why it matters), ' +
        '"responsibilities": string[] (5-7 items), "requirements": string[] (4-6 items, must-haves only), ' +
        '"skills": string[] (5-8 short keywords), "benefits": string[] (3-5 items, only generic ones unless given)}. ' +
        'No emojis, no salary unless given, no made-up facts about the company.',
        JSON.stringify(basics), { maxTokens: 900, timeoutMs: 20000 });
    } catch { ai = null; }
    const list = (v) => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).slice(0, 10) : []);
    if (ai && ai.summary && list(ai.responsibilities).length) {
      return {
        source: 'ai',
        description: String(ai.summary).trim(),
        responsibilities: list(ai.responsibilities).join('\n'),
        requirements: list(ai.requirements).join('\n'),
        skills: list(ai.skills).join(', '),
        benefits: list(ai.benefits).join('\n')
      };
    }
    const where = basics.location ? ` in ${basics.location}` : '';
    return {
      source: 'template',
      description: `${org} is hiring a ${title}${where}. You will work closely with the ${basics.department || 'team'} to deliver great results, own your work end to end, and grow with a fast-moving company.`,
      responsibilities: [`Own the day-to-day work of the ${title} role`, 'Plan, prioritise and deliver work on time', 'Work with teammates across departments', 'Track results and suggest improvements', 'Keep records and reports up to date'].join('\n'),
      requirements: [basics.experience ? `${basics.experience} of relevant experience` : 'Relevant experience or a strong willingness to learn', 'Clear communication in English and Hindi or a regional language', 'Comfortable with computers and common office tools', 'Ownership and attention to detail'].join('\n'),
      skills: '',
      benefits: ['Competitive salary', 'Paid leave and holidays', 'Learning and growth opportunities'].join('\n')
    };
  }

  async postings(orgId, jobId) {
    const [rows] = await db.query(
      `SELECT p.platform, p.post_url, p.posted_at, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS posted_by_name
         FROM job_postings p LEFT JOIN users u ON u.id = p.posted_by
        WHERE p.organization_id = ? AND p.job_opening_id = ?`, [orgId, jobId]);
    const [sources] = await db.query(
      `SELECT COALESCE(source, 'Direct') AS source, COUNT(*) AS n FROM candidates
        WHERE organization_id = ? AND job_opening_id = ? GROUP BY COALESCE(source, 'Direct')`, [orgId, jobId]);
    return { postings: rows, applicants_by_source: sources.map(s => ({ source: s.source, count: Number(s.n) })) };
  }

  async markPosted(orgId, userId, jobId, { platform, post_url } = {}) {
    if (!PLATFORMS.includes(platform)) throw fail(400, 'Unknown job board.');
    const url = clip(post_url, 500);
    if (url && !/^https?:\/\//i.test(url)) throw fail(400, 'The post link must start with http:// or https://');
    const [[job]] = await db.query('SELECT id FROM job_openings WHERE id = ? AND organization_id = ?', [jobId, orgId]);
    if (!job) throw fail(404, 'Job opening not found');
    await db.query(
      `INSERT INTO job_postings (organization_id, job_opening_id, platform, post_url, posted_by, posted_at)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE post_url = COALESCE(VALUES(post_url), post_url), posted_by = VALUES(posted_by), posted_at = NOW()`,
      [orgId, jobId, platform, url, userId]);
    return this.postings(orgId, jobId);
  }

  async unmarkPosted(orgId, jobId, platform) {
    await db.query('DELETE FROM job_postings WHERE organization_id = ? AND job_opening_id = ? AND platform = ?', [orgId, jobId, platform]);
    return this.postings(orgId, jobId);
  }
}

module.exports = new RecruitmentWorkflow();
module.exports.template = template;
