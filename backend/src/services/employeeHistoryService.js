const db = require('../config/db');
const { istDateOf } = require('../utils/istTime');

/** One employee's whole story in the HRMS, built from the records each module already keeps. */
const PAGE_DAYS = 90;
const DAY_MS = 86400000;

const ymd = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const dayStart = (day) => new Date(`${day}T00:00:00+05:30`);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const words = (v) => String(v || '').replace(/_/g, ' ').trim().toLowerCase();
const sentence = (v) => { const t = words(v); return t.charAt(0).toUpperCase() + t.slice(1); };

function readSessions(record) {
  let list = record.sessions;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = null; } }
  if (Array.isArray(list) && list.length) return list;
  return record.check_in_time ? [{ in: record.check_in_time, out: record.check_out_time }] : [];
}

/** "Chrome on Android" from a browser's user agent. */
function deviceName(ua) {
  const text = String(ua || '');
  if (!text) return null;
  const system = /iPhone|iPad/.test(text) ? 'iPhone/iPad' : /Android/.test(text) ? 'Android' : /Windows/.test(text) ? 'Windows' : /Mac OS X|Macintosh/.test(text) ? 'Mac' : /Linux/.test(text) ? 'Linux' : null;
  const browser = /; wv\)/.test(text) ? 'JMK app' : /Edg/.test(text) ? 'Edge' : /OPR/.test(text) ? 'Opera' : /Firefox/.test(text) ? 'Firefox' : /Chrome|CriOS/.test(text) ? 'Chrome' : /Safari/.test(text) ? 'Safari' : null;
  return [browser, system].filter(Boolean).join(' on ') || null;
}

const ACTIONS = {
  EMPLOYEE_UPDATED: 'Profile details updated',
  EMPLOYEE_DELETED: 'Profile deleted',
  CREATED_EMPLOYEE_RESEND_INVITE: 'New sign-in details sent',
  CREATED_EMPLOYEE_CHANGE_PASSWORD: 'Password changed',
  CREATED_EMPLOYEE_PHOTO: 'Profile photo changed',
  PASSWORD_VIEWED: 'Password looked up'
};
// Shown from their own tables, with more detail.
const SHOWN_ELSEWHERE = ['EMPLOYEE_CREATED', 'CHECKED_IN_EMPLOYEE_ATTENDANCE', 'CHECKED_OUT_EMPLOYEE_ATTENDANCE', 'LEAVE_REQUEST_SUBMITTED'];

const PEOPLE = `
  SELECT e.id, e.user_id, e.employee_code, e.first_name, e.last_name, e.email, e.status, e.joining_date, e.created_at,
         d.name AS department, g.name AS designation,
         (SELECT MAX(l.login_time) FROM login_history l WHERE l.user_id = e.user_id AND l.status = 'success') AS last_sign_in,
         (SELECT COUNT(*) FROM login_history l WHERE l.user_id = e.user_id AND l.status = 'success') AS sign_ins,
         (SELECT COUNT(*) FROM attendance_records r WHERE r.employee_id = e.id AND r.check_in_time IS NOT NULL) AS days_worked,
         (SELECT COUNT(*) FROM attendance_records r WHERE r.employee_id = e.id AND r.status = 'late') AS days_late,
         (SELECT COALESCE(SUM(r.work_duration_minutes), 0) FROM attendance_records r WHERE r.employee_id = e.id) AS minutes_worked,
         (SELECT COUNT(*) FROM attendance_records r WHERE r.employee_id = e.id AND r.check_in_time IS NOT NULL AND r.check_out_time IS NULL AND r.date < ?) AS missing_punch_outs,
         (SELECT COALESCE(SUM(v.total_days), 0) FROM leave_requests v WHERE v.employee_id = e.id AND v.status = 'approved') AS leave_days
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN designations g ON g.id = e.designation_id
   WHERE e.organization_id = ? AND e.deleted_at IS NULL`;

const shapePerson = (row) => ({
  ...row,
  name: `${row.first_name || ''} ${row.last_name || ''}`.trim(),
  joining_date: ymd(row.joining_date),
  minutes_worked: Number(row.minutes_worked),
  leave_days: Number(row.leave_days)
});

exports.people = async (organizationId) => {
  const [rows] = await db.query(`${PEOPLE} ORDER BY e.employee_code`, [istDateOf(), organizationId]);
  return rows.map(shapePerson);
};

/**
 * Days from `to` back to `from` (90 days when `from` is not given), newest first. `older` is the date to
 * ask for next, or null when the history starts within this page.
 */
exports.history = async (organizationId, employeeId, { from, to } = {}) => {
  const [[row]] = await db.query(`${PEOPLE} AND e.id = ?`, [istDateOf(), organizationId, employeeId]);
  if (!row) return null;
  const person = shapePerson(row);
  const userId = person.user_id || 0;
  const last = to || istDateOf();
  const first = from || addDays(last, -(PAGE_DAYS - 1));
  const range = [dayStart(first), dayStart(addDays(last, 1))];

  const events = [];
  const add = (type, at, title, extra = {}) => {
    if (!at || at < range[0] || at >= range[1]) return;
    events.push({ type, at, title, ...extra });
  };
  // One module's trouble (e.g. an older table on the server) must not hide the rest of the history.
  const missing = [];
  const read = async (label, sql, params) => {
    try { return (await db.query(sql, params))[0]; } catch (err) {
      console.error(`[EmployeeHistory] ${label}:`, err.message);
      missing.push(label);
      return [];
    }
  };
  const between = (col) => `${col} >= ? AND ${col} < ?`;

  const [records, punches, signIns, signOuts, activated, actions, created, leaves, corrections, statuses, onboarding, documents, assets, goals, lifecycle, expenses, exits, starts] = await Promise.all([
    read('attendance', 'SELECT * FROM attendance_records WHERE employee_id = ? AND date BETWEEN ? AND ?', [employeeId, first, last]),
    read('punches', `SELECT id, log_time, log_type, source, location_lat, location_lng, location_accuracy_m, device_info, selfie_path IS NOT NULL AS has_selfie
                       FROM attendance_logs WHERE employee_id = ? AND ${between('log_time')}`, [employeeId, ...range]),
    read('sign-ins', `SELECT login_time, status, ip_address, user_agent FROM login_history WHERE user_id = ? AND ${between('login_time')}`, [userId, ...range]),
    read('sign-outs', `SELECT revoked_at FROM refresh_tokens WHERE user_id = ? AND ${between('revoked_at')}`, [userId, ...range]),
    read('activation', `SELECT used_at FROM account_activations WHERE employee_id = ? AND ${between('used_at')}`, [employeeId, ...range]),
    read('activity', `SELECT actor_id, actor_name, action, entity_type, entity_id, created_at FROM activity_logs
                       WHERE organization_id = ? AND ${between('created_at')} AND action NOT IN (?)
                         AND ((entity_type = 'employee' AND entity_id = ?) OR (entity_type = 'user' AND entity_id = ?) OR actor_id = ?)`,
    [organizationId, ...range, SHOWN_ELSEWHERE, employeeId, userId, userId]),
    read('activity', "SELECT actor_name FROM activity_logs WHERE organization_id = ? AND action = 'EMPLOYEE_CREATED' AND entity_type = 'employee' AND entity_id = ? LIMIT 1", [organizationId, employeeId]),
    read('leave', `SELECT r.*, t.name AS leave_type FROM leave_requests r LEFT JOIN leave_types t ON t.id = r.leave_type_id WHERE r.employee_id = ? AND ${between('r.created_at')}`, [employeeId, ...range]),
    read('corrections', `SELECT attendance_date, reason, status, created_at FROM attendance_regularization WHERE employee_id = ? AND ${between('created_at')}`, [employeeId, ...range]),
    read('status changes', `SELECT old_status, new_status, reason, changed_at FROM employee_status_history WHERE employee_id = ? AND ${between('changed_at')}`, [employeeId, ...range]),
    read('onboarding', 'SELECT status, started_at, completed_at FROM employee_onboarding WHERE employee_id = ?', [employeeId]),
    read('documents', `SELECT title, document_type, status, created_at FROM documents WHERE employee_id = ? AND ${between('created_at')}`, [employeeId, ...range]),
    read('assets', 'SELECT s.*, a.assigned_date AS given_on, a.return_date AS returned_on FROM asset_assignments a LEFT JOIN assets s ON s.id = a.asset_id WHERE a.employee_id = ?', [employeeId]),
    read('goals', `SELECT title, status, progress_percentage, created_at FROM goals WHERE employee_id = ? AND ${between('created_at')}`, [employeeId, ...range]),
    read('employee actions', `SELECT kind, reference, status, created_at FROM lifecycle_records WHERE employee_id = ? AND organization_id = ? AND ${between('created_at')}`, [employeeId, organizationId, ...range]),
    read('expenses', `SELECT description, status, created_at FROM expenses WHERE employee_id = ? AND ${between('created_at')}`, [employeeId, ...range]),
    read('offboarding', `SELECT type, status, last_working_date, created_at FROM offboarding WHERE employee_id = ? AND ${between('created_at')}`, [employeeId, ...range]),
    read('attendance', 'SELECT MIN(date) AS first_day FROM attendance_records WHERE employee_id = ?', [employeeId])
  ]);

  add('work', dayStart(person.joining_date || '1970-01-01'), 'Joined the company', { all_day: true });
  add('work', person.created_at, 'Added to the HRMS', { by: created[0]?.actor_name || null });
  for (const o of onboarding) {
    add('work', o.started_at, 'Onboarding started');
    add('work', o.completed_at, 'Onboarding completed');
  }
  for (const a of activated) add('login', a.used_at, 'Account activated');
  for (const l of signIns) {
    add('login', l.login_time, l.status === 'success' ? 'Signed in' : 'Sign-in failed', { warn: l.status !== 'success', device: deviceName(l.user_agent), ip: l.ip_address });
  }
  for (const s of signOuts) add('login', s.revoked_at, 'Signed out');
  for (const p of punches) {
    add('punch', p.log_time, p.log_type === 'check_out' ? 'Punched out' : 'Punched in', {
      device: deviceName(p.device_info),
      detail: /qr/.test(p.source || '') ? 'Office QR' : null,
      punch_id: p.has_selfie ? p.id : null,
      lat: p.location_lat === null ? null : Number(p.location_lat),
      lng: p.location_lng === null ? null : Number(p.location_lng),
      accuracy: p.location_accuracy_m === null ? null : Math.round(Number(p.location_accuracy_m))
    });
  }
  for (const a of actions) {
    const own = a.actor_id === person.user_id;
    const status = /^EMPLOYEE_STATUS_(.+)$/.exec(a.action);
    add('change', a.created_at, ACTIONS[a.action] || (status ? `Status set to ${words(status[1])}` : sentence(a.action)), { by: own ? null : a.actor_name || 'System' });
  }
  for (const l of leaves) {
    const days = Number(l.total_days);
    add('leave', l.created_at, `Asked for ${l.leave_type || 'leave'}`, { dates: [ymd(l.start_date), ymd(l.end_date)], detail: [`${days} day${days === 1 ? '' : 's'}`, l.reason].filter(Boolean).join(' · '), status: words(l.status) });
  }
  for (const c of corrections) add('leave', c.created_at, 'Asked for an attendance correction', { dates: [ymd(c.attendance_date)], detail: c.reason, status: words(c.status) });
  for (const s of statuses) add('change', s.changed_at, `Status changed from ${words(s.old_status) || 'none'} to ${words(s.new_status)}`, { detail: s.reason });
  for (const d of documents) add('work', d.created_at, `Document added: ${d.title || words(d.document_type)}`, { status: words(d.status) });
  for (const a of assets) {
    const name = a.asset_name || a.name || 'company asset';
    if (a.given_on) add('work', dayStart(ymd(a.given_on)), `Given: ${name}`, { all_day: true });
    if (a.returned_on) add('work', dayStart(ymd(a.returned_on)), `Returned: ${name}`, { all_day: true });
  }
  for (const g of goals) add('work', g.created_at, `Goal set: ${g.title}`, { status: words(g.status), detail: `${Number(g.progress_percentage) || 0}% done` });
  for (const l of lifecycle) add('change', l.created_at, `${{ action: 'Employee action', settlement: 'Final settlement' }[l.kind] || sentence(l.kind)}${l.reference ? ` ${l.reference}` : ''}`, { status: words(l.status) });
  for (const x of expenses) add('work', x.created_at, `Expense claim${x.description ? `: ${x.description}` : ''}`, { status: words(x.status) });
  for (const x of exits) add('change', x.created_at, `Leaving the company (${words(x.type)})`, { status: words(x.status), dates: x.last_working_date ? [ymd(x.last_working_date)] : undefined });

  // Group by India-time day, with that day's attendance on top.
  const days = new Map();
  const dayOf = (date) => { if (!days.has(date)) days.set(date, { date, attendance: null, events: [] }); return days.get(date); };
  for (const r of records) {
    const sessions = readSessions(r);
    dayOf(ymd(r.date)).attendance = {
      status: r.status, in: r.check_in_time, out: sessions.length && !sessions[sessions.length - 1].out ? null : r.check_out_time,
      minutes: r.work_duration_minutes || 0, late_minutes: r.late_minutes || 0, sessions: sessions.length
    };
  }
  events.sort((a, b) => b.at - a.at);
  for (const e of events) dayOf(istDateOf(e.at)).events.push(e);

  const begins = [person.joining_date, istDateOf(person.created_at), ymd(starts[0]?.first_day)].filter(Boolean).sort()[0];
  let older = null;
  if (!from && begins < first) {
    // Skip the empty stretch between joining the company and being added to the HRMS.
    const recorded = [istDateOf(person.created_at), ymd(starts[0]?.first_day)].filter(Boolean).sort()[0];
    older = recorded < first ? addDays(first, -1) : begins;
  }
  return {
    person, from: first, to: last, older, missing: [...new Set(missing)],
    days: [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
  };
};
