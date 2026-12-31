/**
 * Stella AI Daily Briefing
 *
 * Turns everything that is waiting on the signed-in user into one ranked to-do
 * list with one-click actions, so nobody has to open five screens to find out
 * what needs doing today. Each section is computed independently and fails
 * soft: a missing table or a bad row never breaks the whole briefing.
 *
 * Actions it can run for admins (all audited by the caller):
 *  - approve_low_risk_leaves : approve pending leaves that Stella rates low risk
 *  - remind_missing_punch    : notify active employees who have not punched in today
 */

const db = require('../../config/db');
const { istNow, istDateString, isWorkingDay } = require('../../utils/istTime');
const leaveService = require('../leaveService');
const notificationService = require('../notificationService');
const { upcoming } = require('../celebrationService');
const { canManageLeads } = require('../../controllers/leadController');

const ADMIN_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'];
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

// Rough minutes a person spends doing each item by hand; used for the "time saved" figure.
const MANUAL_MINUTES = { leave: 4, punch: 1, regularization: 3, expense: 3, insight: 5, lead: 6 };

function fullName(row) {
  return [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || row.employee_code || 'Employee';
}

async function safe(label, fn, fallback = null) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[Briefing] ${label} skipped:`, err.message);
    return fallback;
  }
}

/**
 * Rate every pending leave request: low risk ones can be approved in bulk,
 * the rest are left for a human with the reason spelled out.
 */
async function assessPendingLeaves(organizationId) {
  const [pending] = await db.query(
    `SELECT lr.id, lr.employee_id, lr.leave_type_id, lr.start_date, lr.end_date, lr.total_days, lr.reason, lr.created_at,
            lt.name AS leave_type_name, e.first_name, e.last_name, e.employee_code, e.department_id
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       JOIN leave_types lt ON lt.id = lr.leave_type_id
      WHERE lr.organization_id = ? AND lr.status = 'pending'
      ORDER BY lr.start_date ASC
      LIMIT 100`,
    [organizationId]
  );

  const today = istDateString();
  const year = Number(today.slice(0, 4));
  const assessed = [];

  for (const lr of pending) {
    const risks = [];
    const days = Number(lr.total_days) || 0;
    if (days > 2) risks.push(`${days} days long`);

    const start = lr.start_date instanceof Date ? istDateString(lr.start_date) : String(lr.start_date).slice(0, 10);
    if (start < today) risks.push('start date already passed');

    const balance = await safe('leave balance', async () => {
      const [rows] = await db.query(
        `SELECT (allocated + carried_forward - used) AS remaining
           FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = ? LIMIT 1`,
        [lr.employee_id, lr.leave_type_id, year]
      );
      return rows.length ? Number(rows[0].remaining) : null;
    });
    if (balance !== null && balance < days) risks.push(`only ${balance} day(s) balance left`);

    if (lr.department_id) {
      const overlap = await safe('overlap', async () => {
        const [[row]] = await db.query(
          `SELECT COUNT(*) AS c FROM leave_requests lr2
             JOIN employees e2 ON e2.id = lr2.employee_id
            WHERE lr2.organization_id = ? AND e2.department_id = ? AND lr2.status = 'approved'
              AND lr2.id != ? AND lr2.start_date <= ? AND lr2.end_date >= ?`,
          [organizationId, lr.department_id, lr.id, lr.end_date, lr.start_date]
        );
        return Number(row?.c) || 0;
      }, 0);
      if (overlap >= 1) risks.push(`${overlap} teammate(s) already off`);
    }

    assessed.push({
      id: lr.id,
      employee: fullName(lr),
      employee_code: lr.employee_code,
      leave_type: lr.leave_type_name,
      start_date: start,
      days,
      risk: risks.length === 0 ? 'low' : 'review',
      risks
    });
  }
  return assessed;
}

async function employeesWithoutPunch(organizationId) {
  const today = istDateString();
  const [rows] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.employee_code
       FROM employees e
      WHERE e.organization_id = ?
        AND e.status IN ('active', 'probation', 'notice_period')
        AND NOT EXISTS (SELECT 1 FROM attendance_records ar WHERE ar.employee_id = e.id AND ar.date = ?)
        AND NOT EXISTS (SELECT 1 FROM leave_requests lr WHERE lr.employee_id = e.id AND lr.status = 'approved'
                          AND lr.start_date <= ? AND lr.end_date >= ?)
      ORDER BY e.first_name
      LIMIT 500`,
    [organizationId, today, today, today]
  );
  return rows;
}

async function buildAdminItems(organizationId, user) {
  const items = [];
  const now = istNow();
  const hour = now.getHours() + now.getMinutes() / 60;

  // 1. Leave approvals
  const leaves = await safe('leaves', () => assessPendingLeaves(organizationId), []);
  if (leaves.length > 0) {
    const lowRisk = leaves.filter(l => l.risk === 'low');
    const actions = [];
    if (lowRisk.length > 0) {
      actions.push({
        type: 'execute',
        action: 'approve_low_risk_leaves',
        label: `Approve ${lowRisk.length} low-risk`,
        confirm: `Approve ${lowRisk.length} leave request(s) that Stella rated low risk (2 days or less, balance available, no teammate already off)?`
      });
    }
    actions.push({ type: 'navigate', to: '/app/leave', label: 'Review all' });
    const startsSoon = leaves.filter(l => l.start_date <= istDateString(new Date(now.getTime() + 2 * 86400000)));
    items.push({
      id: 'leave_approvals',
      category: 'leave',
      priority: startsSoon.length > 0 ? 'high' : 'medium',
      title: `${leaves.length} leave request${leaves.length > 1 ? 's' : ''} waiting for you`,
      detail: lowRisk.length > 0
        ? `${lowRisk.length} look low risk and can be approved in one click. ${leaves.length - lowRisk.length} need a closer look.`
        : leaves.length === 1
          ? `Needs a closer look: ${leaves[0].risks.join(', ')}.`
          : `None are low risk, so each needs a closer look (e.g. ${leaves[0].risks.join(', ')}).`,
      count: leaves.length,
      preview: leaves.slice(0, 4).map(l => ({
        label: `${l.employee} · ${l.leave_type}`,
        meta: `${l.days} day(s) from ${l.start_date}`,
        tag: l.risk === 'low' ? 'Low risk' : l.risks[0]
      })),
      actions
    });
  }

  // 2. Missing punches (only on a working day, once the day has started)
  const isHoliday = !(await isWorkingDay(organizationId, now));
  if (hour >= 10.5 && !isHoliday) {
    const missing = await safe('missing punches', () => employeesWithoutPunch(organizationId), []);
    if (missing.length > 0) {
      items.push({
        id: 'missing_punch',
        category: 'punch',
        priority: missing.length >= 5 ? 'high' : 'medium',
        title: `${missing.length} employee${missing.length > 1 ? 's have' : ' has'} not punched in today`,
        detail: 'They are not on approved leave. Send a reminder to everyone in one go.',
        count: missing.length,
        preview: missing.slice(0, 4).map(m => ({ label: fullName(m), meta: m.employee_code })),
        actions: [
          { type: 'execute', action: 'remind_missing_punch', label: 'Send reminders', confirm: `Send a punch-in reminder to ${missing.length} employee(s)?` },
          { type: 'navigate', to: '/app/attendance', label: 'Open attendance' }
        ]
      });
    }
  }

  // 3. Attendance regularization requests
  const regs = await safe('regularization', async () => {
    const [[row]] = await db.query(
      "SELECT COUNT(*) AS c FROM attendance_regularization WHERE organization_id = ? AND status = 'pending'",
      [organizationId]
    );
    return Number(row?.c) || 0;
  }, 0);
  if (regs > 0) {
    items.push({
      id: 'regularization',
      category: 'regularization',
      priority: 'medium',
      title: `${regs} attendance correction${regs > 1 ? 's' : ''} to approve`,
      detail: 'Missed punches and time corrections raised by employees.',
      count: regs,
      actions: [{ type: 'navigate', to: '/app/attendance', label: 'Review corrections' }]
    });
  }

  // 4. Expense claims
  const expenses = await safe('expenses', async () => {
    const [[row]] = await db.query(
      "SELECT COUNT(*) AS c, COALESCE(SUM(amount), 0) AS total FROM expenses WHERE organization_id = ? AND status = 'pending'",
      [organizationId]
    );
    return { count: Number(row?.c) || 0, total: Number(row?.total) || 0 };
  }, { count: 0, total: 0 });
  if (expenses.count > 0) {
    items.push({
      id: 'expenses',
      category: 'expense',
      priority: 'low',
      title: `${expenses.count} expense claim${expenses.count > 1 ? 's' : ''} pending`,
      detail: `₹${Math.round(expenses.total).toLocaleString('en-IN')} waiting for approval.`,
      count: expenses.count,
      actions: [{ type: 'navigate', to: '/app/ai', label: 'Ask Stella for the list' }]
    });
  }

  // 5. Critical proactive insights from Stella's detectors
  const insights = await safe('insights', async () => {
    const [[row]] = await db.query(
      `SELECT COUNT(*) AS c, SUM(severity IN ('high', 'critical')) AS urgent
         FROM proactive_insights WHERE organization_id = ? AND is_dismissed = 0 AND is_read = 0`,
      [organizationId]
    );
    return { count: Number(row?.c) || 0, urgent: Number(row?.urgent) || 0 };
  }, { count: 0, urgent: 0 });
  if (insights.count > 0) {
    items.push({
      id: 'insights',
      category: 'insight',
      priority: insights.urgent > 0 ? 'high' : 'low',
      title: `${insights.count} new AI alert${insights.count > 1 ? 's' : ''}${insights.urgent ? ` (${insights.urgent} urgent)` : ''}`,
      detail: 'Absence streaks, burnout risk, overdue onboarding and missing documents spotted for you.',
      count: insights.count,
      actions: [
        { type: 'ask', command: 'show insights', label: 'Ask Stella' },
        { type: 'navigate', to: '/app/ai', label: 'Open alerts' }
      ]
    });
  }

  // 6. Birthdays and work anniversaries this week (a nice touch that people forget)
  const celebrations = await safe('celebrations', () => upcoming(organizationId, 6), []);
  if (celebrations.length > 0) {
    items.push({
      id: 'celebrations',
      category: 'people',
      priority: 'low',
      title: `${celebrations.length} celebration${celebrations.length > 1 ? 's' : ''} this week`,
      detail: 'Birthdays, work and wedding anniversaries coming up. A short post goes a long way.',
      count: celebrations.length,
      preview: celebrations.slice(0, 4).map(c => ({ label: c.name, meta: c.code })),
      actions: [{ type: 'navigate', to: '/app/social', label: 'Post wishes' }]
    });
  }

  // 7. Payroll reminder near month end
  if (now.getDate() >= 25) {
    const ranThisMonth = await safe('payroll', async () => {
      const [[row]] = await db.query(
        "SELECT COUNT(*) AS c FROM payroll_runs WHERE organization_id = ? AND created_at >= CONVERT_TZ(DATE_FORMAT(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')), '%Y-%m-01'), '+05:30', '+00:00')",
        [organizationId]
      );
      return Number(row?.c) > 0;
    }, true);
    if (!ranThisMonth) {
      items.push({
        id: 'payroll_due',
        category: 'payroll',
        priority: 'medium',
        title: 'Payroll for this month has not been started',
        detail: 'Attendance and LOP are already linked, so a draft run takes a few minutes.',
        actions: [{ type: 'navigate', to: '/app/payroll/runs', label: 'Start payroll run' }]
      });
    }
  }

  // 8. Website demo requests (sales team only)
  if (await canManageLeads(user)) {
    const leads = await safe('leads', async () => {
      const [[row]] = await db.query(
        "SELECT SUM(status = 'new') AS fresh, SUM(status = 'new' AND ai_priority = 'hot') AS hot FROM demo_requests"
      );
      return { fresh: Number(row?.fresh) || 0, hot: Number(row?.hot) || 0 };
    }, { fresh: 0, hot: 0 });
    if (leads.fresh > 0) {
      items.push({
        id: 'demo_requests',
        category: 'lead',
        priority: leads.hot > 0 ? 'high' : 'medium',
        title: `${leads.fresh} new demo request${leads.fresh > 1 ? 's' : ''} from the website`,
        detail: leads.hot > 0
          ? `${leads.hot} scored hot by Stella. Replies are already drafted.`
          : 'Each one is scored and has a reply drafted.',
        count: leads.fresh,
        actions: [{ type: 'navigate', to: '/app/leads', label: 'Open leads' }]
      });
    }
  }

  return items;
}

async function buildEmployeeItems(organizationId, user) {
  const items = [];
  const employeeId = user.employee_id;
  if (!employeeId) return items;
  const today = istDateString();

  const punch = await safe('my punch', async () => {
    const [rows] = await db.query(
      'SELECT check_in_time, check_out_time, status FROM attendance_records WHERE employee_id = ? AND date = ? LIMIT 1',
      [employeeId, today]
    );
    return rows[0] || null;
  });
  if (!punch || !punch.check_in_time) {
    items.push({
      id: 'my_punch',
      category: 'punch',
      priority: 'high',
      title: 'You have not punched in today',
      detail: 'Scan the office QR or punch in from the attendance screen.',
      actions: [
        { type: 'ask', command: 'check in', label: 'Punch in now' },
        { type: 'navigate', to: '/app/employee/attendance', label: 'Open attendance' }
      ]
    });
  } else if (!punch.check_out_time && istNow().getHours() >= 18) {
    items.push({
      id: 'my_punch_out',
      category: 'punch',
      priority: 'medium',
      title: 'Remember to punch out',
      detail: 'You are still clocked in.',
      actions: [{ type: 'ask', command: 'check out', label: 'Punch out' }]
    });
  }

  const myLeaves = await safe('my leaves', async () => {
    const [rows] = await db.query(
      "SELECT status, COUNT(*) AS c FROM leave_requests WHERE employee_id = ? AND status = 'pending' GROUP BY status",
      [employeeId]
    );
    return rows.reduce((n, r) => n + Number(r.c), 0);
  }, 0);
  if (myLeaves > 0) {
    items.push({
      id: 'my_pending_leaves',
      category: 'leave',
      priority: 'low',
      title: `${myLeaves} leave request${myLeaves > 1 ? 's' : ''} awaiting approval`,
      detail: 'You will be notified as soon as your manager responds.',
      actions: [{ type: 'navigate', to: '/app/employee/leave', label: 'View status' }]
    });
  }

  // Everyday paid leave only: special-purpose types (maternity, paternity, etc.) and
  // unpaid leave would make the number meaningless.
  const balances = await safe('my balance', async () => {
    const [rows] = await db.query(
      `SELECT lt.name, (lb.allocated + lb.carried_forward - lb.used) AS remaining
         FROM leave_balances lb
         JOIN leave_types lt ON lt.id = lb.leave_type_id
        WHERE lb.employee_id = ? AND lb.year = ? AND lt.is_paid = 1
          AND LOWER(lt.name) NOT REGEXP 'maternity|paternity|bereavement|marriage|adoption|sabbatical|compensatory'`,
      [employeeId, Number(today.slice(0, 4))]
    );
    return rows
      .map(r => ({ name: String(r.name).replace(/\s*leave$/i, ''), remaining: Math.max(0, Number(r.remaining) || 0) }))
      .filter(r => r.remaining > 0);
  }, []);
  const balance = balances.reduce((sum, r) => sum + r.remaining, 0);
  if (balance > 0) {
    items.push({
      id: 'my_balance',
      category: 'leave',
      priority: 'low',
      title: `${balance} day${balance === 1 ? '' : 's'} of leave left this year`,
      detail: `${balances.map(r => `${r.name} ${r.remaining}`).join(' · ')}. Stella can apply for you, e.g. "apply casual leave next Friday".`,
      actions: [
        { type: 'ask', command: 'show my leave balance', label: 'See breakdown' },
        { type: 'navigate', to: '/app/employee/leave/apply', label: 'Apply leave' }
      ]
    });
  }

  return items;
}

/**
 * Build the briefing for the signed-in user.
 */
async function getBriefing(user) {
  const organizationId = user.organization_id;
  const isAdmin = user.roles?.some(r => ADMIN_ROLES.includes(r));

  const items = isAdmin
    ? await buildAdminItems(organizationId, user)
    : await buildEmployeeItems(organizationId, user);

  items.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

  const minutes = items.reduce((sum, item) => sum + (MANUAL_MINUTES[item.category] || 2) * Math.max(1, item.count || 1), 0);
  const high = items.filter(i => i.priority === 'high').length;
  const hour = istNow().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  let headline;
  if (items.length === 0) {
    headline = isAdmin
      ? 'You are all caught up. Nothing needs your attention right now.'
      : 'You are all set for today.';
  } else if (high > 0) {
    headline = `${high} thing${high > 1 ? 's need' : ' needs'} your attention first. Stella has ranked the rest for you.`;
  } else {
    headline = `${items.length} item${items.length > 1 ? 's' : ''} on your list today, none urgent.`;
  }

  return {
    greeting,
    headline,
    role: isAdmin ? 'admin' : 'employee',
    generated_at: new Date().toISOString(),
    estimated_minutes_saved: isAdmin ? Math.round(minutes * 0.7) : 0,
    items
  };
}

/**
 * Run a one-click briefing action.
 */
async function runAction(user, action) {
  const organizationId = user.organization_id;
  const isAdmin = user.roles?.some(r => ADMIN_ROLES.includes(r));
  if (!isAdmin) {
    return { success: false, status: 403, message: "You don't have permission to perform that action." };
  }

  if (action === 'approve_low_risk_leaves') {
    const leaves = (await assessPendingLeaves(organizationId)).filter(l => l.risk === 'low');
    const approved = [];
    const skipped = [];
    for (const l of leaves) {
      try {
        await leaveService.reviewLeaveRequest(
          l.id, organizationId, user.id, 'approved', true,
          'Approved via Stella AI daily briefing (low risk: short leave, balance available, no team overlap).'
        );
        approved.push(l.employee);
      } catch (err) {
        skipped.push(`${l.employee} (${err.message})`);
      }
    }
    return {
      success: true,
      message: approved.length
        ? `Approved ${approved.length} leave request(s): ${approved.join(', ')}.${skipped.length ? ` Skipped ${skipped.length}: ${skipped.join('; ')}.` : ''}`
        : skipped.length ? `Nothing approved. ${skipped.join('; ')}.` : 'There were no low-risk leave requests left to approve.',
      approved: approved.length,
      skipped: skipped.length
    };
  }

  if (action === 'remind_missing_punch') {
    const missing = await employeesWithoutPunch(organizationId);
    if (missing.length === 0) {
      return { success: true, message: 'Everyone has punched in. No reminders needed.', sent: 0 };
    }
    await notificationService.notifyEmployees(missing.map(m => m.id), {
      title: 'Reminder: punch in for today',
      message: 'We have not received your attendance for today. Please scan the office QR or punch in from the app.',
      type: 'attendance',
      actionUrl: '/app/employee/attendance'
    });
    return { success: true, message: `Sent a punch-in reminder to ${missing.length} employee(s).`, sent: missing.length };
  }

  return { success: false, status: 400, message: 'Unknown briefing action.' };
}

/**
 * Plain-text version for the chat assistant ("what should I do today?").
 */
function briefingToText(briefing) {
  if (briefing.items.length === 0) return `${briefing.greeting}! ${briefing.headline}`;
  const icon = { high: '🔴', medium: '🟠', low: '🟢' };
  const lines = briefing.items.map((item, i) => `${i + 1}. ${icon[item.priority]} ${item.title}. ${item.detail}`);
  const saved = briefing.estimated_minutes_saved ? `\n\nHandling these from the dashboard briefing saves about ${briefing.estimated_minutes_saved} minutes.` : '';
  return `${briefing.greeting}! ${briefing.headline}\n\n${lines.join('\n')}${saved}`;
}

module.exports = {
  employeesWithoutPunch,
  getBriefing,
  runAction,
  briefingToText,
  assessPendingLeaves
};
