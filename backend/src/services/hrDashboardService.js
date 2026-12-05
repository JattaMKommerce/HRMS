const db = require('../config/db');
const { istDateString, istNow, isWorkingDay } = require('../utils/istTime');

const ACTIVE = "('active', 'probation', 'notice_period', 'on_leave')";
const name = r => `${r.first_name || ''} ${r.last_name || ''}`.trim();
const ymd = d => (d instanceof Date ? istDateString(d) : String(d || '').slice(0, 10));

/**
 * Everything the HR dashboard shows, in one call: workforce numbers, the action queue (each item
 * with what the screen needs to act on it), attendance trend, departments, hiring funnel, the
 * coming week and recent activity. Built only from data the HRMS already keeps.
 */
async function getHrDashboard(orgId) {
  const today = istDateString();
  const workingToday = await isWorkingDay(orgId, istNow()).catch(() => true);

  // ── Workforce ────────────────────────────────────────────────────────────
  const [[wf]] = await db.query(
    `SELECT COUNT(*) AS headcount,
       COALESCE(SUM(status = 'probation'), 0) AS on_probation,
       COALESCE(SUM(status = 'notice_period'), 0) AS notice_period,
       COALESCE(SUM(joining_date >= DATE_FORMAT(?, '%Y-%m-01')), 0) AS joined_this_month
     FROM employees WHERE organization_id = ? AND deleted_at IS NULL AND status IN ${ACTIVE}`, [today, orgId]);
  // A manager is anyone with the Manager role or anyone others report to.
  const [[mg]] = await db.query(
    `SELECT COUNT(DISTINCT e.id) AS managers FROM employees e
     WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status IN ${ACTIVE}
       AND (e.id IN (SELECT reporting_manager_id FROM employees WHERE organization_id = ? AND reporting_manager_id IS NOT NULL AND deleted_at IS NULL)
         OR e.user_id IN (SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'MANAGER'))`,
    [orgId, orgId]);
  const [[exits]] = await db.query("SELECT COUNT(*) AS n FROM offboarding WHERE organization_id = ? AND status <> 'Completed'", [orgId]);
  const [[openJobs]] = await db.query("SELECT COUNT(*) AS jobs, COALESCE(SUM(COALESCE(openings_count, 1)), 0) AS seats FROM job_openings WHERE organization_id = ? AND LOWER(status) IN ('open', 'active', 'published')", [orgId]);

  // ── Today ────────────────────────────────────────────────────────────────
  const [[att]] = await db.query(
    `SELECT COUNT(*) AS present, COALESCE(SUM(ar.late_minutes > 0), 0) AS late
     FROM attendance_records ar JOIN employees e ON e.id = ar.employee_id AND e.deleted_at IS NULL
     WHERE ar.organization_id = ? AND ar.date = ? AND ar.check_in_time IS NOT NULL`, [orgId, today]);
  const [onLeaveToday] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, lt.name AS leave_type, lr.end_date
     FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.organization_id = ? AND lr.status = 'approved' AND ? BETWEEN lr.start_date AND lr.end_date AND e.deleted_at IS NULL
     ORDER BY e.first_name`, [orgId, today]);
  const [punches] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.employee_code, ar.check_in_time, ar.check_out_time, ar.late_minutes
     FROM attendance_records ar JOIN employees e ON e.id = ar.employee_id
     WHERE ar.organization_id = ? AND ar.date = ? AND ar.check_in_time IS NOT NULL AND e.deleted_at IS NULL
     ORDER BY ar.check_in_time DESC LIMIT 8`, [orgId, today]);
  const notPunched = workingToday ? Math.max(0, wf.headcount - att.present - onLeaveToday.length) : 0;

  // ── Action queue ─────────────────────────────────────────────────────────
  const [leaves] = await db.query(
    `SELECT lr.id, lr.start_date, lr.end_date, lr.total_days, lr.reason, lt.name AS leave_type, e.id AS employee_id, e.first_name, e.last_name
     FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.organization_id = ? AND lr.status = 'pending' ORDER BY lr.start_date LIMIT 10`, [orgId]);
  const [corrections] = await db.query(
    `SELECT r.id, r.attendance_date, r.request_type, r.check_in_time, r.check_out_time, r.reason, e.id AS employee_id, e.first_name, e.last_name
     FROM attendance_regularization r JOIN employees e ON e.id = r.employee_id
     WHERE r.organization_id = ? AND r.status = 'pending' ORDER BY r.attendance_date LIMIT 10`, [orgId]);
  const [probation] = await db.query(
    `SELECT id, first_name, last_name, employee_code, probation_end_date FROM employees
     WHERE organization_id = ? AND deleted_at IS NULL AND status = 'probation' AND probation_end_date IS NOT NULL
       AND probation_end_date <= ? + INTERVAL 14 DAY ORDER BY probation_end_date LIMIT 10`, [orgId, today]);
  const [pips] = await db.query(
    `SELECT p.id, p.review_date, e.id AS employee_id, e.first_name, e.last_name FROM performance_pips p JOIN employees e ON e.id = p.employee_id
     WHERE p.organization_id = ? AND p.status = 'Active' AND p.review_date <= ? + INTERVAL 7 DAY ORDER BY p.review_date LIMIT 10`, [orgId, today]).catch(() => [[]]);
  const docRows = await require('../controllers/documentController').checklistRows(orgId).catch(() => []);
  const docsPending = docRows.filter(r => r.pending > 0)
    .map(r => ({ employee_id: r.employee_id, name: r.name, pending: r.pending, missing: r.items.filter(i => !i.done).map(i => i.label) }))
    .sort((a, b) => b.pending - a.pending);
  const [applicants] = await db.query(
    `SELECT c.id, c.first_name, c.last_name, c.name, c.applied_role, c.source, c.created_at, j.title AS job_title
     FROM candidates c LEFT JOIN job_openings j ON j.id = c.job_opening_id
     WHERE c.organization_id = ? AND LOWER(COALESCE(c.stage, c.status, 'sourced')) IN ('sourced', 'applied', 'new')
     ORDER BY c.created_at DESC LIMIT 6`, [orgId]);
  const [[noSalary]] = await db.query(
    `SELECT COUNT(*) AS n FROM employees e
     WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status IN ${ACTIVE} AND COALESCE(e.gross_salary, 0) = 0
       AND NOT EXISTS (SELECT 1 FROM employee_salaries s WHERE s.user_id = e.user_id AND COALESCE(s.ctc, 0) > 0)`, [orgId]).catch(() => [[{ n: 0 }]]);
  const [offboarding] = await db.query(
    `SELECT ob.id, ob.last_working_date, ob.checklist, e.first_name, e.last_name FROM offboarding ob JOIN employees e ON e.id = ob.employee_id
     WHERE ob.organization_id = ? AND ob.status <> 'Completed' ORDER BY ob.last_working_date LIMIT 6`, [orgId]);

  // ── Attendance trend (last 14 days) ──────────────────────────────────────
  const [trendRows] = await db.query(
    `SELECT ar.date, COUNT(*) AS present, COALESCE(SUM(ar.late_minutes > 0), 0) AS late
     FROM attendance_records ar WHERE ar.organization_id = ? AND ar.date BETWEEN ? - INTERVAL 13 DAY AND ? AND ar.check_in_time IS NOT NULL
     GROUP BY ar.date`, [orgId, today, today]);
  const [leaveDays] = await db.query(
    `SELECT start_date, end_date FROM leave_requests WHERE organization_id = ? AND status = 'approved'
       AND end_date >= ? - INTERVAL 13 DAY AND start_date <= ?`, [orgId, today, today]);
  const trend = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    const row = trendRows.find(r => ymd(r.date) === key);
    const onLeave = leaveDays.filter(l => ymd(l.start_date) <= key && ymd(l.end_date) >= key).length;
    trend.push({ date: key, on_time: Number(row?.present || 0) - Number(row?.late || 0), late: Number(row?.late || 0), on_leave: onLeave });
  }

  // ── Departments & hiring funnel ──────────────────────────────────────────
  const [departments] = await db.query(
    `SELECT COALESCE(d.name, 'Unassigned') AS name, COUNT(*) AS count FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status IN ${ACTIVE} GROUP BY d.name ORDER BY count DESC`, [orgId]);
  const [stages] = await db.query(
    `SELECT LOWER(COALESCE(stage, status, 'sourced')) AS stage, COUNT(*) AS count FROM candidates WHERE organization_id = ? GROUP BY 1`, [orgId]);
  const funnelOrder = ['sourced', 'screening', 'interview', 'offered', 'hired'];
  const funnel = funnelOrder.map(s => ({ stage: s, count: Number(stages.find(r => r.stage === s || (s === 'offered' && r.stage === 'offer'))?.count || 0) }));

  // ── Coming week ──────────────────────────────────────────────────────────
  const [holidays] = await db.query(
    `SELECT name, holiday_date FROM holidays WHERE organization_id = ? AND COALESCE(is_active, 1) = 1
       AND holiday_date BETWEEN ? AND ? + INTERVAL 7 DAY ORDER BY holiday_date`, [orgId, today, today]);
  const [celebrations] = await db.query(
    `SELECT id, first_name, last_name, date_of_birth, joining_date FROM employees
     WHERE organization_id = ? AND deleted_at IS NULL AND status IN ${ACTIVE}
       AND ((date_of_birth IS NOT NULL AND DATE_FORMAT(date_of_birth, '%m-%d') BETWEEN DATE_FORMAT(?, '%m-%d') AND DATE_FORMAT(? + INTERVAL 7 DAY, '%m-%d'))
         OR (joining_date < ? - INTERVAL 300 DAY AND DATE_FORMAT(joining_date, '%m-%d') BETWEEN DATE_FORMAT(?, '%m-%d') AND DATE_FORMAT(? + INTERVAL 7 DAY, '%m-%d')))`,
    [orgId, today, today, today, today, today]);
  const [upcomingLeave] = await db.query(
    `SELECT e.first_name, e.last_name, lr.start_date, lr.end_date, lt.name AS leave_type
     FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.organization_id = ? AND lr.status = 'approved' AND lr.start_date > ? AND lr.start_date <= ? + INTERVAL 7 DAY
     ORDER BY lr.start_date LIMIT 8`, [orgId, today, today]);
  const week = [
    ...holidays.map(h => ({ kind: 'holiday', date: ymd(h.holiday_date), title: h.name })),
    ...upcomingLeave.map(l => ({ kind: 'leave', date: ymd(l.start_date), title: `${name(l)} on ${l.leave_type || 'leave'}`, until: ymd(l.end_date) })),
    ...probation.filter(p => ymd(p.probation_end_date) >= today && ymd(p.probation_end_date) <= ymd(new Date(Date.now() + 7 * 864e5)))
      .map(p => ({ kind: 'probation', date: ymd(p.probation_end_date), title: `${name(p)}'s probation ends` })),
    ...celebrations.flatMap(c => {
      const out = [];
      const thisYear = (d) => `${today.slice(0, 4)}-${ymd(d).slice(5)}`;
      const inWeek = (d) => { const x = thisYear(d); return x >= today && x <= ymd(new Date(Date.now() + 7 * 864e5)); };
      if (c.date_of_birth && inWeek(c.date_of_birth)) out.push({ kind: 'birthday', date: thisYear(c.date_of_birth), title: `${name(c)}'s birthday` });
      if (c.joining_date && inWeek(c.joining_date)) {
        const years = Number(today.slice(0, 4)) - Number(ymd(c.joining_date).slice(0, 4));
        if (years >= 1) out.push({ kind: 'anniversary', date: thisYear(c.joining_date), title: `${name(c)}: ${years} year${years > 1 ? 's' : ''} with us` });
      }
      return out;
    })
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);

  const [activity] = await db.query(
    `SELECT id, actor_name, action, entity_type, created_at FROM activity_logs WHERE organization_id = ? ORDER BY created_at DESC, id DESC LIMIT 8`, [orgId]).catch(() => [[]]);

  const parseList = v => { try { return typeof v === 'string' ? JSON.parse(v) : (v || []); } catch { return []; } };
  return {
    today, working_day: workingToday,
    workforce: {
      headcount: Number(wf.headcount), managers: Number(mg.managers), employees: Number(wf.headcount) - Number(mg.managers),
      on_probation: Number(wf.on_probation), notice_period: Number(wf.notice_period), joined_this_month: Number(wf.joined_this_month),
      exits_in_progress: Number(exits.n), open_jobs: Number(openJobs.jobs), open_seats: Number(openJobs.seats)
    },
    attendance_today: {
      present: Number(att.present), late: Number(att.late), on_leave: onLeaveToday.length, not_punched: notPunched,
      on_leave_list: onLeaveToday.map(l => ({ name: name(l), leave_type: l.leave_type, until: ymd(l.end_date) })),
      punches: punches.map(p => ({ id: p.id, name: name(p), code: p.employee_code, in: p.check_in_time, out: p.check_out_time, late: Number(p.late_minutes) > 0 }))
    },
    actions: {
      leaves: leaves.map(l => ({ id: l.id, employee_id: l.employee_id, name: name(l), leave_type: l.leave_type, start: ymd(l.start_date), end: ymd(l.end_date), days: Number(l.total_days), reason: l.reason })),
      corrections: corrections.map(c => ({ id: c.id, employee_id: c.employee_id, name: name(c), date: ymd(c.attendance_date), type: c.request_type, in: c.check_in_time, out: c.check_out_time, reason: c.reason })),
      probation: probation.map(p => ({ employee_id: p.id, name: name(p), code: p.employee_code, ends: ymd(p.probation_end_date) })),
      pips: pips.map(p => ({ id: p.id, employee_id: p.employee_id, name: name(p), review_date: ymd(p.review_date) })),
      documents: { employees: docsPending.length, items: docsPending.reduce((n, r) => n + r.pending, 0), top: docsPending.slice(0, 5) },
      not_punched: notPunched,
      applicants: applicants.map(a => ({ id: a.id, name: a.name || name(a), role: a.job_title || a.applied_role, source: a.source, at: a.created_at })),
      no_salary: Number(noSalary.n),
      offboarding: offboarding.map(o => { const list = parseList(o.checklist); return { id: o.id, name: name(o), last_day: ymd(o.last_working_date), done: list.filter(i => i.done).length, total: list.length }; })
    },
    trend, departments: departments.map(d => ({ name: d.name, count: Number(d.count) })), funnel, week,
    activity: activity.map(a => ({ id: a.id, actor: a.actor_name, action: a.action, entity: a.entity_type, at: a.created_at }))
  };
}

module.exports = { getHrDashboard };
