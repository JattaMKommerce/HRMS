const db = require('../../config/db');
const notificationService = require('../notificationService');
const briefingService = require('../ai/briefingService');
const fieldTracking = require('../fieldTrackingService');
const { upcoming, yearsText } = require('../celebrationService');
const { istNow, istDateString, istHour, isWorkingDay } = require('../../utils/istTime');

/**
 * Stella autopilot: routine HR follow-ups that run on their own, once a day each.
 * Every job only reminds or summarises. Nothing here approves, rejects or changes records;
 * decisions stay with people (one click from the briefing).
 */
const JOBS = {
  morning_briefing: {
    label: 'Morning briefing for HR',
    description: 'At 9:30 am on working days, HR admins get a notification with what needs attention today.',
    at: 9.5, workingDaysOnly: true, defaultOn: true
  },
  punch_reminder: {
    label: 'Punch-in reminder',
    description: 'At 10:30 am on working days, anyone who has not punched in (and is not on leave) gets a reminder.',
    at: 10.5, workingDaysOnly: true, defaultOn: true
  },
  approval_escalation: {
    label: 'Pending approvals nudge',
    description: 'At 3 pm on working days, HR gets one reminder about leave requests waiting more than a day and expenses waiting more than 3 days.',
    at: 15, workingDaysOnly: true, defaultOn: true
  },
  punch_out_reminder: {
    label: 'Forgot to punch out',
    description: 'At 8:30 pm, anyone still punched in gets a reminder to punch out.',
    at: 20.5, workingDaysOnly: false, defaultOn: true
  },
  birthday: {
    label: 'Birthday wishes',
    description: 'At 9 am, anyone with a birthday today gets a birthday wish by notification and email, and HR is told.',
    at: 9, workingDaysOnly: false, defaultOn: true
  },
  wedding_anniversary: {
    label: 'Wedding anniversary wishes',
    description: 'At 9 am, anyone with a wedding anniversary today gets a wish by notification and email, and HR is told.',
    at: 9, workingDaysOnly: false, defaultOn: true
  },
  work_anniversary: {
    label: 'Work anniversary wishes',
    description: 'At 9 am, anyone completing another year with the company gets a congratulations notification and email, and HR is told.',
    at: 9, workingDaysOnly: false, defaultOn: true
  }
};
const WISHES = ['birthday', 'wedding_anniversary', 'work_anniversary'];
const WISH_UNTIL = 21; // a wish is still worth sending later the same day, up to 9 pm
const RUN_WINDOW_HOURS = 3; // a job that missed its time (server asleep) still runs within this window

async function getSettings(organizationId) {
  const [[row]] = await db.query('SELECT settings FROM automation_settings WHERE organization_id = ?', [organizationId]);
  let saved = row?.settings || {};
  if (typeof saved === 'string') { try { saved = JSON.parse(saved); } catch { saved = {}; } }
  const out = {};
  for (const [key, job] of Object.entries(JOBS)) out[key] = saved[key] === undefined ? job.defaultOn : Boolean(saved[key]);
  return out;
}

async function saveSettings(organizationId, changes, userId) {
  const current = await getSettings(organizationId);
  for (const key of Object.keys(JOBS)) if (changes[key] !== undefined) current[key] = Boolean(changes[key]);
  await db.query(
    `INSERT INTO automation_settings (organization_id, settings, updated_by) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE settings = VALUES(settings), updated_by = VALUES(updated_by)`,
    [organizationId, JSON.stringify(current), userId || null]
  );
  return current;
}

async function isEnabled(organizationId, key) {
  try { return (await getSettings(organizationId))[key]; } catch { return false; }
}

/** Settings plus the last run of each job, for the admin screen. */
async function describe(organizationId) {
  const settings = await getSettings(organizationId);
  const [runs] = await db.query(
    `SELECT job_key, MAX(ran_at) AS last_run,
       SUBSTRING_INDEX(GROUP_CONCAT(result ORDER BY ran_at DESC SEPARATOR '\\n'), '\\n', 1) AS last_result
     FROM automation_runs WHERE organization_id = ? GROUP BY job_key`,
    [organizationId]
  );
  const byKey = Object.fromEntries(runs.map(r => [r.job_key, r]));
  return Object.entries(JOBS).map(([key, job]) => ({
    key, label: job.label, description: job.description, enabled: settings[key],
    last_run: byKey[key]?.last_run || null, last_result: byKey[key]?.last_result || null
  }));
}

// ── jobs ─────────────────────────────────────────────────────────────────
async function adminUsers(organizationId) {
  const ids = await notificationService.getAdminUserIds(organizationId);
  return ids.map(id => ({ id, organization_id: organizationId, roles: ['HR_ADMIN'] }));
}

/** Wish everyone celebrating `kind` today, then tell HR who was wished. */
async function wishToday(organizationId, kind, { wish, adminTitle, adminName = e => e.name }) {
  const due = (await upcoming(organizationId, 0)).filter(e => e.kind === kind);
  if (!due.length) return `${adminTitle}: none`;
  for (const e of due) {
    await notificationService.notifyEmployee(e.employee_id, { type: kind, actionUrl: '/app/employee/dashboard', ...wish(e) });
  }
  const names = due.map(adminName);
  await notificationService.notifyAdmins(organizationId, {
    title: adminTitle,
    message: `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}. They have been sent a wish.`,
    type: `${kind}_admin`,
    actionUrl: '/app/dashboard'
  });
  return `Wished ${due.length} employee(s)`;
}

const RUNNERS = {
  async morning_briefing(organizationId) {
    let sent = 0;
    for (const user of await adminUsers(organizationId)) {
      const briefing = await briefingService.getBriefing(user);
      if (!briefing.items.length) continue;
      const top = briefing.items.slice(0, 3).map(i => i.title).join(' · ');
      await notificationService.notifyUser(user.id, {
        title: `Today: ${briefing.items.length} item${briefing.items.length > 1 ? 's' : ''} need attention`,
        message: `${top}. Open Stella for one-click actions.`,
        type: 'stella_briefing',
        actionUrl: '/app/dashboard'
      });
      sent++;
    }
    return `Briefing sent to ${sent} admin(s)`;
  },

  async punch_reminder(organizationId) {
    const result = await briefingService.runAction({ id: null, organization_id: organizationId, roles: ['HR_ADMIN'] }, 'remind_missing_punch');
    return result.message;
  },

  async approval_escalation(organizationId) {
    const [[leaves]] = await db.query(
      "SELECT COUNT(*) AS n FROM leave_requests WHERE organization_id = ? AND status = 'pending' AND created_at < NOW() - INTERVAL 1 DAY",
      [organizationId]
    );
    const [[expenses]] = await db.query(
      "SELECT COUNT(*) AS n FROM expenses WHERE organization_id = ? AND status = 'pending' AND created_at < NOW() - INTERVAL 3 DAY",
      [organizationId]
    );
    const parts = [];
    if (leaves.n) parts.push(`${leaves.n} leave request${leaves.n > 1 ? 's' : ''} waiting over a day`);
    if (expenses.n) parts.push(`${expenses.n} expense claim${expenses.n > 1 ? 's' : ''} waiting over 3 days`);
    if (!parts.length) return 'Nothing overdue';
    const lowRisk = (await briefingService.assessPendingLeaves(organizationId)).filter(l => l.risk === 'low').length;
    await notificationService.notifyAdmins(organizationId, {
      title: 'Approvals are waiting',
      message: `${parts.join(' and ')}.${lowRisk ? ` ${lowRisk} leave request(s) are low risk and can be approved in one click from Stella.` : ''}`,
      type: 'stella_escalation',
      actionUrl: '/app/dashboard'
    });
    return parts.join('; ');
  },

  async punch_out_reminder(organizationId) {
    const [rows] = await db.query(
      `SELECT ar.employee_id, ar.sessions, ar.check_out_time FROM attendance_records ar
        WHERE ar.organization_id = ? AND ar.date = ? AND ar.check_in_time IS NOT NULL`,
      [organizationId, istDateString()]
    );
    const open = rows.filter(r => {
      let s = r.sessions;
      if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
      return Array.isArray(s) && s.length ? !s[s.length - 1].out : !r.check_out_time;
    });
    if (!open.length) return 'Everyone has punched out';
    await notificationService.notifyEmployees(open.map(r => r.employee_id), {
      title: 'Still punched in?',
      message: 'You are still punched in for today. If you have finished work, please punch out in the app so your hours are correct.',
      type: 'attendance',
      actionUrl: '/app/employee/attendance'
    });
    return `Reminded ${open.length} employee(s)`;
  },

  birthday: (organizationId) => wishToday(organizationId, 'birthday', {
    adminTitle: 'Birthdays today',
    wish: e => ({
      title: `Happy Birthday, ${e.name}!`,
      message: 'The whole Jatta Family wishes you a very happy birthday. Have a wonderful day and a great year ahead!'
    })
  }),

  wedding_anniversary: (organizationId) => wishToday(organizationId, 'wedding_anniversary', {
    adminTitle: 'Wedding anniversaries today',
    wish: e => ({
      title: `Happy Wedding Anniversary, ${e.name}!`,
      message: 'The whole Jatta Family wishes you and your partner a very happy wedding anniversary and many more happy years together!'
    })
  }),

  work_anniversary: (organizationId) => wishToday(organizationId, 'work_anniversary', {
    adminTitle: 'Work anniversaries today',
    adminName: e => `${e.name} (${yearsText(e.years)})`,
    wish: e => ({
      title: `Happy ${e.years}-year work anniversary!`,
      message: `Congratulations on successfully completing ${yearsText(e.years)} with the Jatta Family. Thank you for everything you do!`,
      email: { rows: [['Milestone', `${yearsText(e.years)} with the Jatta Family`, { highlight: true }]] }
    })
  })
};

/** Claim today's run (unique key makes this safe with several server processes). */
async function claim(organizationId, key, date) {
  const [r] = await db.query(
    'INSERT IGNORE INTO automation_runs (organization_id, job_key, run_date) VALUES (?, ?, ?)',
    [organizationId, key, date]
  );
  return r.affectedRows === 1;
}

async function tick() {
  const now = istNow();
  const hour = istHour(now);
  const date = istDateString(now);

  // Housekeeping (all organisations), once a day after 3 am: location history retention and old sign-in codes.
  if (hour >= 3 && await claim(0, 'housekeeping', date)) {
    const pings = await fieldTracking.purgeOldPings().catch(() => 0);
    const codes = await require('../otpService').purgeExpired().catch(() => 0);
    await require('../ai/confirmationService').purgeExpired().catch(() => {});
    // New year: everyone's leave balances are opened, with unused days carried forward per policy.
    const [companies] = await db.query('SELECT id FROM organizations WHERE deleted_at IS NULL');
    for (const { id } of companies) {
      await require('../leaveService').ensureYearBalances(id).catch(err => console.warn('[Autopilot] leave balances:', err.message));
    }
    await db.query('UPDATE automation_runs SET result = ? WHERE organization_id = 0 AND job_key = ? AND run_date = ?',
      [`Removed ${pings} old location point(s) and ${codes} old sign-in code(s)`, 'housekeeping', date]);
  }

  // Approved promotions, transfers and salary revisions take effect on their date.
  await require('../lifecycleService').applyDue().catch(err => console.warn('[Autopilot] employee actions:', err.message));

  // Probation ending / ended and improvement plans due for review: HR is reminded once a day after 9 am.
  if (hour >= 9 && await claim(0, 'lifecycle_reminders', date)) {
    const n = await require('../probationService').sendReminders().catch(err => { console.warn('[Autopilot] lifecycle reminders:', err.message); return 0; });
    await db.query('UPDATE automation_runs SET result = ? WHERE organization_id = 0 AND job_key = ? AND run_date = ?',
      [`Sent ${n} probation / improvement plan reminder(s)`, 'lifecycle_reminders', date]);
  }

  const [orgs] = await db.query("SELECT id FROM organizations WHERE deleted_at IS NULL AND (status IS NULL OR status IN ('active', 'trial'))");
  for (const { id: orgId } of orgs) {
    let settings;
    try { settings = await getSettings(orgId); } catch { continue; }
    let workingDay = null;
    for (const [key, job] of Object.entries(JOBS)) {
      if (job.event || !settings[key] || hour < job.at || hour > (WISHES.includes(key) ? WISH_UNTIL : job.at + RUN_WINDOW_HOURS)) continue;
      if (job.workingDaysOnly) {
        if (workingDay === null) workingDay = await isWorkingDay(orgId, now);
        if (!workingDay) continue;
      }
      if (!(await claim(orgId, key, date))) continue;
      let result;
      try { result = await RUNNERS[key](orgId); } catch (err) { result = `Failed: ${err.message}`; }
      await db.query(
        'UPDATE automation_runs SET result = ? WHERE organization_id = ? AND job_key = ? AND run_date = ?',
        [String(result || 'Done').slice(0, 480), orgId, key, date]
      );
      console.log(`[Autopilot] org ${orgId} ${key}: ${result}`);
    }
  }
}

let timer = null;
function start(intervalMs = 5 * 60 * 1000) {
  if (timer) return;
  const run = () => tick().catch(err => console.warn('[Autopilot] tick failed:', err.message));
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, intervalMs);
  timer.unref();
  console.log('[Autopilot] Scheduler started (checks every 5 minutes).');
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { JOBS, RUNNERS, getSettings, saveSettings, isEnabled, describe, tick, start, stop };
