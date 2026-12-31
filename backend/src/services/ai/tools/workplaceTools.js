/**
 * Everyday read-only answers for Stella: holidays, announcements, today's punch status, manager,
 * expenses, hiring, who is on leave, headcount and today's attendance. Every query is scoped to the
 * caller's organisation; employee answers are scoped to the caller.
 */
const db = require('../../../config/db');
const { istDateOf } = require('../../../utils/istTime');

const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const name = (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.name || 'Someone';
const today = () => istDateOf(new Date());

function readSessions(row) {
  let s = row?.sessions;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
  return Array.isArray(s) ? s : [];
}

async function getMyTodayStatus(organizationId, user) {
  if (!user.employee_id) return { success: false, message: 'No employee record is linked to your account.' };
  const [[rec]] = await db.query(
    'SELECT status, check_in_time, check_out_time, late_minutes, work_duration_minutes, sessions FROM attendance_records WHERE employee_id = ? AND date = ?',
    [user.employee_id, today()]
  );
  if (!rec || !rec.check_in_time) {
    return { success: true, message: 'You have **not punched in** today yet. Open the Home tab and tap **Clock In Now** (a selfie and your location are taken with the punch).', data: null };
  }
  const sessions = readSessions(rec);
  const open = sessions.length ? !sessions[sessions.length - 1].out : !rec.check_out_time;
  const lines = [`You punched in today at **${fmtTime(rec.check_in_time)}**${rec.late_minutes > 0 ? ` (${rec.late_minutes} min late)` : ''}.`];
  if (open) lines.push('You are **currently punched in**. Remember to punch out when you finish.');
  else lines.push(`You punched out at **${fmtTime(rec.check_out_time)}**. Worked **${Math.floor((rec.work_duration_minutes || 0) / 60)}h ${(rec.work_duration_minutes || 0) % 60}m**.`);
  if (sessions.length > 1) lines.push(`Sessions today: ${sessions.length}.`);
  return { success: true, message: lines.join('\n'), data: rec };
}

async function getHolidays(organizationId) {
  const [rows] = await db.query(
    `SELECT name, holiday_date, is_optional FROM holidays
     WHERE organization_id = ? AND holiday_date >= ? AND (is_active IS NULL OR is_active = 1)
     ORDER BY holiday_date LIMIT 8`,
    [organizationId, today()]
  );
  if (!rows.length) return { success: true, message: 'There are no upcoming holidays in the company calendar.', data: [] };
  return {
    success: true,
    message: `Upcoming holidays:\n${rows.map(h => `• **${h.name}** — ${fmtDate(h.holiday_date)}${h.is_optional ? ' (optional)' : ''}`).join('\n')}`,
    data: rows
  };
}

async function getAnnouncements(organizationId) {
  const [rows] = await db.query(
    `SELECT title, content, created_at FROM announcements
     WHERE organization_id = ? AND (status IS NULL OR status IN ('published', 'active', 'sent'))
       AND (scheduled_for IS NULL OR scheduled_for <= NOW())
     ORDER BY created_at DESC LIMIT 5`,
    [organizationId]
  );
  if (!rows.length) return { success: true, message: 'There are no announcements right now.', data: [] };
  const clip = (t) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  return {
    success: true,
    message: `Latest announcements:\n${rows.map(a => `• **${a.title}** (${fmtDate(a.created_at)})${a.content ? ` — ${clip(a.content)}` : ''}`).join('\n')}`,
    data: rows
  };
}

async function getMyManager(organizationId, user) {
  if (!user.employee_id) return { success: false, message: 'No employee record is linked to your account.' };
  const [[me]] = await db.query(
    `SELECT e.reporting_manager_id, d.name AS department
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.id = ? AND e.organization_id = ?`,
    [user.employee_id, organizationId]
  ).catch(() => [[null]]);
  if (me?.reporting_manager_id) {
    const [[m]] = await db.query(
      'SELECT first_name, last_name, email, phone FROM employees WHERE id = ? AND organization_id = ?',
      [me.reporting_manager_id, organizationId]
    );
    if (m) {
      return {
        success: true,
        message: `Your manager is **${name(m)}**${me.department ? ` (${me.department})` : ''}.${m.email ? `\nEmail: ${m.email}` : ''}${m.phone ? `\nPhone: ${m.phone}` : ''}`,
        data: m
      };
    }
  }
  const [hr] = await db.query(
    `SELECT DISTINCT u.first_name, u.last_name, u.email FROM users u
     JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
     WHERE u.organization_id = ? AND u.status = 'active' AND r.name IN ('HR_ADMIN', 'ORG_ADMIN') LIMIT 3`,
    [organizationId]
  );
  if (hr.length) {
    return {
      success: true,
      message: `No reporting manager is set on your profile yet. For anything work related, contact HR:\n${hr.map(h => `• **${name(h)}**${h.email ? ` — ${h.email}` : ''}`).join('\n')}`,
      data: null
    };
  }
  return { success: true, message: 'No reporting manager is set on your profile yet. HR can add it under Employees › your profile.', data: null };
}

async function getMyExpenses(organizationId, user) {
  if (!user.employee_id) return { success: false, message: 'No employee record is linked to your account.' };
  const [rows] = await db.query(
    `SELECT amount, expense_date, description, status FROM expenses
     WHERE organization_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 8`,
    [organizationId, user.employee_id]
  );
  if (!rows.length) return { success: true, message: 'You have not submitted any expense claims. Please send new claims to HR.', data: [] };
  const pending = rows.filter(r => r.status === 'pending').reduce((s, r) => s + Number(r.amount || 0), 0);
  return {
    success: true,
    message: `Your recent expense claims:\n${rows.map(r => `• ${rupees(r.amount)} — ${r.description || 'Expense'} (${fmtDate(r.expense_date)}) — **${String(r.status || '').toUpperCase()}**`).join('\n')}${pending ? `\n\nWaiting for approval: **${rupees(pending)}**` : ''}`,
    data: rows
  };
}

async function getPendingExpenses(organizationId) {
  const [rows] = await db.query(
    `SELECT x.amount, x.expense_date, x.description, x.created_at, e.first_name, e.last_name, e.employee_code
     FROM expenses x JOIN employees e ON e.id = x.employee_id
     WHERE x.organization_id = ? AND x.status = 'pending' ORDER BY x.created_at LIMIT 15`,
    [organizationId]
  );
  if (!rows.length) return { success: true, message: 'No expense claims are waiting for approval.', data: [] };
  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  return {
    success: true,
    message: `**${rows.length}** expense claim(s) waiting, total **${rupees(total)}**:\n${rows.map(r => `• **${name(r)}** (${r.employee_code || ''}) — ${rupees(r.amount)} — ${r.description || 'Expense'}`).join('\n')}`,
    data: rows
  };
}

async function getJobOpenings(organizationId) {
  const [rows] = await db.query(
    `SELECT j.title, j.location, j.openings_count, j.status,
       (SELECT COUNT(*) FROM candidates c WHERE c.job_opening_id = j.id) AS applicants
     FROM job_openings j
     WHERE j.organization_id = ? AND j.status IN ('Open', 'open', 'published', 'Published', 'active')
     ORDER BY j.created_at DESC LIMIT 15`,
    [organizationId]
  );
  if (!rows.length) return { success: true, message: 'There are no open job openings. Create one under **Recruitment**.', data: [] };
  return {
    success: true,
    message: `**${rows.length}** open position(s):\n${rows.map(j => `• **${j.title}**${j.location ? ` — ${j.location}` : ''}${j.openings_count ? ` (${j.openings_count} opening${j.openings_count > 1 ? 's' : ''})` : ''} — ${j.applicants} applicant(s)`).join('\n')}`,
    data: rows
  };
}

async function getJobApplications(organizationId) {
  const [rows] = await db.query(
    `SELECT COALESCE(name, CONCAT_WS(' ', first_name, last_name)) AS name, applied_role, stage, status, source, created_at
     FROM candidates WHERE organization_id = ? ORDER BY created_at DESC LIMIT 10`,
    [organizationId]
  );
  if (!rows.length) return { success: true, message: 'No job applications yet. Applications from the careers page appear here automatically.', data: [] };
  const [[week]] = await db.query('SELECT COUNT(*) AS n FROM candidates WHERE organization_id = ? AND created_at >= NOW() - INTERVAL 7 DAY', [organizationId]);
  return {
    success: true,
    message: `Recent applications (${week.n} in the last 7 days):\n${rows.map(c => `• **${c.name}** — ${c.applied_role || 'General'} — ${c.stage || c.status || 'New'} (${fmtDate(c.created_at)}${c.source ? `, ${c.source}` : ''})`).join('\n')}\n\nOpen **Recruitment** to review resumes and move candidates.`,
    data: rows
  };
}

async function getOnLeaveToday(organizationId) {
  const d = today();
  const [rows] = await db.query(
    `SELECT e.first_name, e.last_name, e.employee_code, lt.name AS leave_type, lr.end_date
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.organization_id = ? AND lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?
     ORDER BY e.first_name`,
    [organizationId, d, d]
  );
  if (!rows.length) return { success: true, message: 'Nobody is on approved leave today.', data: [] };
  return {
    success: true,
    message: `**${rows.length}** on leave today:\n${rows.map(r => `• **${name(r)}** (${r.employee_code || ''}) — ${r.leave_type || 'Leave'}, back after ${fmtDate(r.end_date)}`).join('\n')}`,
    data: rows
  };
}

async function getHeadcount(organizationId) {
  const [[t]] = await db.query(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(status = 'probation'), 0) AS probation,
       COALESCE(SUM(status = 'notice_period'), 0) AS notice,
       COALESCE(SUM(joining_date >= DATE_FORMAT(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')), '%Y-%m-01')), 0) AS joined_this_month
     FROM employees WHERE organization_id = ? AND deleted_at IS NULL
       AND status IN ('active', 'probation', 'notice_period', 'on_leave')`,
    [organizationId]
  );
  const [depts] = await db.query(
    `SELECT COALESCE(d.name, 'No department') AS department, COUNT(*) AS n
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status IN ('active', 'probation', 'notice_period', 'on_leave')
     GROUP BY d.name ORDER BY n DESC LIMIT 8`,
    [organizationId]
  );
  return {
    success: true,
    message: `You have **${t.total}** working employees${t.probation ? ` (${t.probation} on probation)` : ''}${t.notice ? `, ${t.notice} serving notice` : ''}. ${t.joined_this_month} joined this month.\n${depts.map(d => `• ${d.department}: ${d.n}`).join('\n')}`,
    data: { ...t, departments: depts }
  };
}

async function getTodayAttendanceSummary(organizationId) {
  const d = today();
  const [[total]] = await db.query(
    "SELECT COUNT(*) AS n FROM employees WHERE organization_id = ? AND deleted_at IS NULL AND status IN ('active', 'probation', 'notice_period')",
    [organizationId]
  );
  const [[a]] = await db.query(
    `SELECT COUNT(*) AS punched, COALESCE(SUM(status = 'late'), 0) AS late, COALESCE(SUM(status = 'half_day'), 0) AS half
     FROM attendance_records WHERE organization_id = ? AND date = ? AND check_in_time IS NOT NULL`,
    [organizationId, d]
  );
  const [[l]] = await db.query(
    `SELECT COUNT(DISTINCT employee_id) AS n FROM leave_requests
     WHERE organization_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
    [organizationId, d, d]
  );
  const notIn = Math.max(0, total.n - a.punched - l.n);
  return {
    success: true,
    message: `Attendance today (${fmtDate(d)}):\n• Punched in: **${a.punched}** of ${total.n}${a.late ? ` (${a.late} late)` : ''}\n• On leave: **${l.n}**\n• Not punched in yet: **${notIn}**${notIn ? '\n\nSay "who hasn\'t punched in" to see names, or "remind everyone who has not punched in".' : ''}`,
    data: { total: total.n, punched: a.punched, late: a.late, on_leave: l.n, not_in: notIn }
  };
}

function salaryPrivacy() {
  return {
    success: true,
    message: 'I can only show **your own** salary and payslips. Other people\'s pay is private and only HR and payroll admins can see it. Try "show my last payslip".',
    data: null
  };
}

module.exports = {
  getMyTodayStatus,
  getHolidays,
  getAnnouncements,
  getMyManager,
  getMyExpenses,
  getPendingExpenses,
  getJobOpenings,
  getJobApplications,
  getOnLeaveToday,
  getHeadcount,
  getTodayAttendanceSummary,
  salaryPrivacy
};
