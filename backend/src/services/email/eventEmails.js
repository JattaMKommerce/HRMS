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
    case 'birthday': return 'birthday';
    case 'wedding_anniversary': return 'wedding_anniversary';
    default: return null;
  }
}

// What an employee can switch off for themselves. Exit, probation and improvement plan mails are formal and always sent.
const EMAIL_GROUPS = {
  leave: ['leave_approved', 'leave_rejected', 'leave_balance'],
  attendance: ['attendance_updated', 'attendance_ok', 'attendance_rejected', 'attendance_late'],
  payslip: ['payslip', 'salary_update', 'expense_approved', 'expense_update'],
  documents: ['documents_pending', 'asset_assigned', 'asset_returned'],
  performance: ['review', 'goal_assigned'],
  celebrations: ['anniversary', 'birthday', 'wedding_anniversary']
};

async function getPreferences(userId) {
  const [[row]] = await db.query('SELECT email FROM notification_preferences WHERE user_id = ?', [userId]);
  let saved = row?.email || {};
  if (typeof saved === 'string') { try { saved = JSON.parse(saved); } catch { saved = {}; } }
  return Object.fromEntries(Object.keys(EMAIL_GROUPS).map(k => [k, saved[k] !== false]));
}

async function savePreferences(userId, changes) {
  const next = await getPreferences(userId);
  for (const key of Object.keys(EMAIL_GROUPS)) if (typeof changes?.[key] === 'boolean') next[key] = changes[key];
  await db.query('INSERT INTO notification_preferences (user_id, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE email = VALUES(email)', [userId, JSON.stringify(next)]);
  return next;
}

/** Has this person kept emails of this kind switched on? (Yes, if the setting cannot be read.) */
async function wantsEmail(userId, event) {
  const group = Object.keys(EMAIL_GROUPS).find(k => EMAIL_GROUPS[k].includes(event));
  if (!group) return true;
  try { return (await getPreferences(userId))[group]; } catch { return true; }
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
  anniversary: 'Open the app', birthday: 'Open the app', wedding_anniversary: 'Open the app'
};

function enabled() {
  return String(process.env.EMPLOYEE_EVENT_EMAILS || 'on').toLowerCase() !== 'off';
}

function niceToday() {
  return new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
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
  if (!(await wantsEmail(userId, event))) return;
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
    cta: { label: BUTTON[event] || 'Open JMK HRMS', url }
  });
}

module.exports = { getPreferences, savePreferences, wantsEmail, themeFor, maybeEmail, deliver, enabled, BUTTON };
