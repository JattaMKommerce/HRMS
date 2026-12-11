/**
 * Email copies of the important in-app notifications an employee receives.
 *
 * The notification itself is unchanged: this only decides whether a given notification also
 * deserves an email, and with which poster. Routine or noisy ones (chat, roster, reminders,
 * field tracking, AI briefings) stay in the app only. Admin alerts are never emailed here.
 *
 * Turn it off with EMPLOYEE_EVENT_EMAILS=off.
 */
const db = require('../../config/db');

/** type + title of a notification -> email theme, or null for "in-app only". */
function themeFor(type, title = '') {
  const t = String(title);
  switch (type) {
    case 'leave_status':
      return /not approved|rejected|declined/i.test(t) ? 'leave_rejected' : /approved/i.test(t) ? 'leave_approved' : null;
    case 'leave_balance_adjustment': return 'leave_balance';
    case 'attendance_adjustment': return 'attendance_updated';
    case 'attendance_regularization':
      return /not approved|rejected/i.test(t) ? 'attendance_rejected' : /approved/i.test(t) ? 'attendance_ok' : null;
    case 'attendance_late': return 'attendance_late';
    case 'payslip_ready': return 'payslip';
    case 'salary_update': return 'salary_update';
    case 'offboarding':
      if (/exit process has started/i.test(t)) return 'exit_started';
      if (/exit formalities are complete/i.test(t)) return 'farewell';
      return null; // one email per checklist item would be noise
    case 'probation_update':
      if (/extended/i.test(t)) return 'probation_extended';
      if (/confirmation of employment/i.test(t)) return 'probation_confirmed';
      if (/resignation|notice period/i.test(t)) return 'exit_started';
      return 'status_update';
    case 'performance':
      if (/new performance review/i.test(t)) return 'review';
      if (/new goal assigned/i.test(t)) return 'goal_assigned';
      if (/improvement plan is complete/i.test(t)) return 'pip_closed';
      if (/performance improvement plan/i.test(t)) return 'pip_started';
      return null;
    case 'asset_assigned': return 'asset_assigned';
    case 'asset_returned': return 'asset_returned';
    case 'documents_pending': return 'documents_pending';
    case 'expense_update':
      return /was approved/i.test(t) ? 'expense_approved' : /not approved|paid|reimbursed/i.test(t) ? 'expense_update' : null;
    case 'work_anniversary': return 'anniversary';
    default: return null;
  }
}

const BUTTON = {
  leave_approved: 'View my leave', leave_rejected: 'View my leave', leave_balance: 'View my leave',
  attendance_updated: 'View my attendance', attendance_ok: 'View my attendance', attendance_rejected: 'View my attendance', attendance_late: 'View my attendance',
  payslip: 'View my payslip', salary_update: 'View my profile',
  exit_started: 'Open the app', farewell: 'Open the app',
  probation_extended: 'Open the app', probation_confirmed: 'Open the app', status_update: 'Open the app',
  review: 'Read my review', goal_assigned: 'View my goals', pip_started: 'View my plan', pip_closed: 'Open My Performance',
  asset_assigned: 'View my assets', asset_returned: 'View my assets',
  documents_pending: 'Upload documents',
  expense_approved: 'View my expenses', expense_update: 'View my expenses',
  anniversary: 'Open the app'
};

/** A gentle second line under the notification text, where the event calls for one. */
const AFTER = {
  leave_rejected: 'We know this may not be the answer you hoped for. If you would like to talk it through or plan different dates, your manager and HR are happy to help.',
  attendance_rejected: 'If you think something was missed, reply to this email or speak to HR, and we will look at it again together.',
  pip_started: 'This plan is here to support you. Your manager and HR will meet you regularly, and you are always welcome to ask for help along the way.',
  exit_started: 'Thank you for your time with us. We will make the handover as smooth as we can.',
  farewell: 'It has been a pleasure working with you. We wish you every success in what comes next, and our doors stay open.',
  anniversary: 'Thank you for your dedication, your ideas and everything you bring to the team. Here is to the year ahead!',
  probation_confirmed: 'Thank you for everything you have contributed so far. We are glad to have you with us.',
  payslip: 'Please review it and let HR know if anything looks wrong.'
};

function enabled() {
  return String(process.env.EMPLOYEE_EVENT_EMAILS || 'on').toLowerCase() !== 'off';
}

function niceToday() {
  return new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

/**
 * Send the email copy of a notification for a user, if the notification calls for one.
 * Fire-and-forget: never throws and never delays the notification.
 */
function maybeEmail(orgId, userId, payload = {}) {
  if (!enabled() || !userId) return;
  const event = themeFor(payload.type, payload.title);
  if (!event) return;
  setImmediate(() => deliver(orgId, userId, event, payload).catch(err =>
    console.warn('[EventEmails] skipped:', err.message)));
}

async function deliver(orgId, userId, event, { title, message, actionUrl, email: extra = {} }) {
  const [rows] = await db.query(
    `SELECT u.email, u.first_name, u.last_name, e.employee_code, e.first_name AS emp_first, e.last_name AS emp_last,
            e.email AS emp_email, COALESCE(e.organization_id, u.organization_id) AS org_id
       FROM users u LEFT JOIN employees e ON e.user_id = u.id AND e.deleted_at IS NULL
      WHERE u.id = ? LIMIT 1`, [userId]);
  const r = rows[0];
  const to = r && (r.email || r.emp_email);
  if (!to || !/@/.test(to)) return;
  const first = (r.emp_first || r.first_name || '').trim();
  const name = [r.emp_first || r.first_name, r.emp_last || r.last_name].filter(Boolean).join(' ').trim();
  const { appUrl } = require('./layout');
  const url = appUrl() + (actionUrl && actionUrl.startsWith('/') ? actionUrl : '/app/employee/dashboard');

  const rowsOut = [['Employee', name || to]];
  if (r.employee_code) rowsOut.push(['Employee ID', r.employee_code, { mono: true }]);
  for (const row of extra.rows || []) rowsOut.push(row);
  rowsOut.push(['Date', niceToday()]);

  await require('../emailService').sendEventEmail({
    to,
    subject: extra.subject || title,
    event,
    organizationId: orgId || r.org_id || null,
    audience: 'employee',
    preheader: message ? String(message).slice(0, 140) : title,
    poster: { sub: extra.posterSub || title, ...(extra.headline ? { headline: extra.headline } : {}) },
    greeting: first ? `Hi ${first},` : 'Hello,',
    paragraphs: [message].filter(Boolean),
    details: { title: 'Details', rows: rowsOut },
    cta: { label: BUTTON[event] || 'Open JMK HRMS', url },
    after: AFTER[event] ? [AFTER[event]] : []
  });
}

module.exports = { themeFor, maybeEmail, deliver, enabled };
