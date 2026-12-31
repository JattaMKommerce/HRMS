const db = require('../config/db');
const { istDateOf, istNow } = require('../utils/istTime');

/**
 * Creates the leave balances a year needs, for one employee or the whole company. Each new balance
 * gets the policy's yearly allowance plus last year's unused days, up to the policy's carry-forward
 * limit. Balances that already exist keep their allowance and used days.
 */
exports.ensureYearBalances = async (organizationId, { year = istNow().getFullYear(), employeeId = null, conn = db } = {}) => {
  const carried = 'LEAST(GREATEST(COALESCE(prev.allocated + prev.carried_forward - prev.used, 0), 0), COALESCE(p.carry, 0))';
  const policies = '(SELECT leave_type_id, MAX(yearly_allowance) AS allowance, MAX(max_carry_forward) AS carry FROM leave_policies GROUP BY leave_type_id)';
  // On 1 January the whole office opens the app together and these inserts can deadlock: try again.
  // (Inside a caller's transaction a deadlock has already rolled everything back, so it is passed on.)
  const run = async (sql, params) => {
    for (let attempt = 1; ; attempt++) {
      try { return await conn.query(sql, params); } catch (err) {
        if (conn !== db || err.code !== 'ER_LOCK_DEADLOCK' || attempt >= 6) throw err;
        await new Promise(resolve => setTimeout(resolve, attempt * 40 * Math.random() + 10));
      }
    }
  };
  await run(
    `INSERT IGNORE INTO leave_balances (organization_id, employee_id, leave_type_id, year, allocated, used, carried_forward)
     SELECT e.organization_id, e.id, lt.id, ?, COALESCE(p.allowance, 12), 0, ${carried}
       FROM employees e
       JOIN leave_types lt ON lt.organization_id = e.organization_id
       LEFT JOIN ${policies} p ON p.leave_type_id = lt.id
       LEFT JOIN leave_balances prev ON prev.employee_id = e.id AND prev.leave_type_id = lt.id AND prev.year = ?
       LEFT JOIN leave_balances cur ON cur.employee_id = e.id AND cur.leave_type_id = lt.id AND cur.year = ?
      WHERE e.organization_id = ? AND e.deleted_at IS NULL AND cur.id IS NULL
        AND ${employeeId ? 'e.id = ?' : "e.status IN ('active', 'probation', 'notice_period', 'on_leave')"}`,
    [year, year - 1, year, organizationId, ...(employeeId ? [employeeId] : [])]
  );
  // A balance opened before its year began (leave approved in advance) did not know the final unused days.
  if (!employeeId && year === istNow().getFullYear()) {
    await run(
      `UPDATE leave_balances lb
         JOIN leave_balances prev ON prev.employee_id = lb.employee_id AND prev.leave_type_id = lb.leave_type_id AND prev.year = lb.year - 1
         LEFT JOIN ${policies} p ON p.leave_type_id = lb.leave_type_id
          SET lb.carried_forward = ${carried}
        WHERE lb.organization_id = ? AND lb.year = ? AND lb.created_at < ?`,
      [organizationId, year, new Date(`${year}-01-01T00:00:00+05:30`)]
    );
  }
};

const workingDaysBetween = (startDate, endDate) => {
  let count = 0;
  const cur = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  while (cur <= end) {
    const d = cur.getDay();
    if (d !== 0 && d !== 6) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count || 1;
};

/**
 * File a leave request for an employee (employee portal, mobile app and Stella all use this):
 * validates dates and overlaps, stores it, tells HR/admins and writes the activity log.
 * Throws an error with status 400 and a plain message when the request is not valid.
 */
exports.submitLeaveRequest = async ({ organizationId, employeeId, userId, actorName, leaveTypeId, startDate, endDate, totalDays, durationType, reason, attachmentUrl = null, via = 'portal' }) => {
  const bad = (message) => Object.assign(new Error(message), { status: 400 });
  if (!employeeId) throw bad('Employee profile not linked');
  if (!leaveTypeId || !startDate || !endDate || !reason) throw bad('Leave type, dates and reason are required');
  startDate = String(startDate).slice(0, 10);
  endDate = String(endDate).slice(0, 10);
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
  if (!isDay(startDate) || !isDay(endDate)) throw bad('Please pick valid leave dates');
  if (endDate < startDate) throw bad('End date cannot be earlier than start date');
  if (String(reason).trim().length < 3) throw bad('Please write a short reason for the leave');

  const [[type]] = await db.query('SELECT id, name FROM leave_types WHERE id = ? AND organization_id = ?', [leaveTypeId, organizationId]);
  if (!type) throw bad('That leave type does not exist');

  const [overlaps] = await db.query(
    `SELECT id FROM leave_requests WHERE employee_id = ? AND status IN ('pending', 'approved') AND start_date <= ? AND end_date >= ? LIMIT 1`,
    [employeeId, endDate, startDate]
  );
  if (overlaps.length) throw bad('You already have a pending or approved leave request for these dates');

  // The server counts the days itself (the balance is charged with this number), the same way the
  // app does: working days (Mon-Fri) in the range, or 0.5 for a half day when that is a single day.
  const workDays = workingDaysBetween(startDate, endDate);
  const days = durationType && durationType !== 'full_day' && workDays === 1 ? 0.5 : workDays;
  if (totalDays !== undefined && totalDays !== null && totalDays !== '' && Math.abs(parseFloat(totalDays) - days) > 0.01) {
    console.warn(`[LeaveService] Client sent ${totalDays} day(s) for ${startDate}..${endDate}; using ${days}.`);
  }

  const [result] = await db.query(
    `INSERT INTO leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date, total_days, reason, attachment_url, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [organizationId, employeeId, leaveTypeId, startDate, endDate, days, reason, attachmentUrl]
  );

  const [[emp]] = await db.query('SELECT first_name, last_name, employee_code FROM employees WHERE id = ?', [employeeId]);
  const empName = `${emp?.first_name || 'Employee'} ${emp?.last_name || ''}`.trim();
  try {
    const notificationService = require('./notificationService');
    await notificationService.notifyAdmins(organizationId, {
      title: `Leave request: ${empName}`,
      message: `${empName} (${emp?.employee_code || ''}) applied for ${days} day(s) ${type.name} (${startDate} to ${endDate}). Reason: "${reason}"`,
      type: 'leave_request',
      actionUrl: `/app/leave?tab=requests&requestId=${result.insertId}&employee=${encodeURIComponent(empName)}`
    }, { excludeUserId: userId });
  } catch (err) {
    console.warn('[LeaveService] Could not notify admins of leave request:', err.message);
  }
  try {
    await require('./activityLogService').logActivity({
      organizationId, userId, actorId: userId, actorName: actorName || empName,
      action: 'LEAVE_REQUEST_SUBMITTED', entityType: 'leave_request', entityId: result.insertId,
      details: { total_days: days, start_date: startDate, end_date: endDate, reason, via }
    });
  } catch (err) {
    console.warn('[LeaveService] Could not log leave activity:', err.message);
  }
  return { id: result.insertId, totalDays: days, leaveTypeName: type.name, startDate, endDate };
};

exports.getLeaveTypes = async (organizationId) => {
  const [types] = await db.query(`
    SELECT lt.*, lp.yearly_allowance, lp.max_carry_forward, lp.require_attachment_after_days
    FROM leave_types lt
    LEFT JOIN leave_policies lp ON lt.id = lp.leave_type_id
    WHERE lt.organization_id = ?
  `, [organizationId]);
  return types;
};

// ... ApplyLeave/MyRequests removed as this is an HR-only portal now.
// For historical consistency if employees still hit the API, we can leave them, but we focus on HR.

exports.getLeaveRequests = async (organizationId, filters = {}) => {
  let query = `
    SELECT lr.*, lt.name as leave_type_name, lt.color_code, e.first_name, e.last_name, e.employee_code, e.department_id, d.name as department_name
    FROM leave_requests lr
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    JOIN employees e ON lr.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE (lr.organization_id = ? OR ? IS NULL)
  `;
  const params = [organizationId, organizationId];

  if (filters.status && filters.status !== 'all') {
    query += ' AND lr.status = ?';
    params.push(filters.status);
  }
  
  if (filters.departmentId) {
    query += ' AND e.department_id = ?';
    params.push(filters.departmentId);
  }

  query += ' ORDER BY lr.created_at DESC LIMIT 100'; // Add pagination for 500+ orgs in real-world

  const [requests] = await db.query(query, params);
  return requests;
};

exports.reviewLeaveRequest = async (requestId, organizationId, actionBy, action, isPaid, comments) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const [requests] = await connection.query(
      'SELECT * FROM leave_requests WHERE id = ? AND organization_id = ? FOR UPDATE',
      [requestId, organizationId]
    );

    if (requests.length === 0) {
      throw new Error('Leave request not found');
    }

    const request = requests[0];
    if (request.status !== 'pending') {
      throw new Error('Leave request is already processed');
    }

    // Overlap Validation
    if (action === 'approved') {
      const [overlaps] = await connection.query(`
        SELECT COUNT(*) as overlapCount 
        FROM leave_requests lr
        JOIN employees e ON lr.employee_id = e.id
        WHERE lr.organization_id = ? 
        AND e.department_id = ?
        AND lr.status = 'approved'
        AND lr.id != ?
        AND (
          (lr.start_date <= ? AND lr.end_date >= ?)
        )
      `, [organizationId, request.department_id, requestId, request.end_date, request.start_date]);
      
      if (overlaps[0].overlapCount >= 2) {
        throw new Error('Critical Overlap: 2 or more employees in this department are already on leave during this period.');
      }
    }

    let status = action === 'approved' ? 'approved' : 'rejected';

    await connection.query(
      'UPDATE leave_requests SET status = ?, approved_as_paid = ? WHERE id = ?',
      [status, isPaid, requestId]
    );

    await connection.query(
      'INSERT INTO leave_approval_history (organization_id, leave_request_id, action_by, action, comments) VALUES (?, ?, ?, ?, ?)',
      [organizationId, requestId, actionBy, action, comments]
    );

    if (status === 'approved' && isPaid) {
      const year = new Date(request.start_date).getUTCFullYear(); // DATE columns read back as UTC midnight
      await exports.ensureYearBalances(organizationId, { year, employeeId: request.employee_id, conn: connection });
      await connection.query(`
        INSERT INTO leave_balances (organization_id, employee_id, leave_type_id, year, used)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE used = used + ?
      `, [organizationId, request.employee_id, request.leave_type_id, year, request.total_days, request.total_days]);
    }

    await connection.commit();

    // Trigger notification to employee
    try {
      const notificationService = require('./notificationService');
      const { niceDate, days } = require('../utils/notifyText');
      const what = `Your leave request for ${days(request.total_days)} from ${niceDate(request.start_date)}`;
      await notificationService.notifyEmployee(request.employee_id, {
        title: status === 'approved' ? 'Your leave has been approved' : 'Your leave request was not approved',
        message: status === 'approved'
          ? `${what} has been approved.${comments ? ` Comments: "${comments}"` : ''} Your leave balance has been updated accordingly.`
          : `${what} could not be approved.${comments ? ` Reason: "${comments}".` : ''} Please contact your manager or HR if you would like to discuss it.`,
        type: 'leave_status',
        actionUrl: '/app/employee/leave'
      });
    } catch (notifErr) {
      console.warn('Failed to notify employee of leave status:', notifErr.message);
    }

    try {
      const activityLogService = require('./activityLogService');
      await activityLogService.logActivity({
        organizationId,
        userId: request.employee_id,
        actorId: actionBy,
        action: status === 'approved' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
        entityType: 'leave_request',
        entityId: requestId,
        details: { total_days: request.total_days, start_date: request.start_date, end_date: request.end_date, comments }
      });
    } catch (actErr) {
      console.warn('Failed to log leave activity:', actErr.message);
    }
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

exports.getDashboardMetrics = async (organizationId) => {
  const today = istDateOf();
  const nextWeekStr = istDateOf(new Date(Date.now() + 7 * 864e5));
  
  // People on leave today
  const [onLeaveToday] = await db.query(`
    SELECT COUNT(*) as count FROM leave_requests 
    WHERE organization_id = ? AND status = 'approved' 
    AND start_date <= ? AND end_date >= ?
  `, [organizationId, today, today]);

  // Pending requests count
  const [pendingCount] = await db.query(`
    SELECT COUNT(*) as count FROM leave_requests 
    WHERE organization_id = ? AND status = 'pending'
  `, [organizationId]);

  // Action required (pending with attachments)
  const [actionRequiredCount] = await db.query(`
    SELECT COUNT(*) as count FROM leave_requests 
    WHERE organization_id = ? AND status = 'pending' AND attachment_url IS NOT NULL
  `, [organizationId]);

  // Upcoming leaves (starts in next 7 days)
  const [upcomingLeavesCount] = await db.query(`
    SELECT COUNT(*) as count FROM leave_requests 
    WHERE organization_id = ? AND status = 'approved'
    AND start_date > ? AND start_date <= ?
  `, [organizationId, today, nextWeekStr]);

  // Needs Attention list (Pending with documents or emergency)
  const [needsAttention] = await db.query(`
    SELECT lr.id, lr.start_date, lr.end_date, lr.status, 
           e.first_name, e.last_name, lt.name as leave_type_name
    FROM leave_requests lr
    JOIN employees e ON lr.employee_id = e.id
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    WHERE lr.organization_id = ? AND lr.status = 'pending' AND lr.attachment_url IS NOT NULL
    ORDER BY lr.created_at ASC
    LIMIT 5
  `, [organizationId]);

  // Upcoming Impact (Group by date and find most affected department)
  // We'll fetch upcoming leaves and process in JS
  const [upcomingRaw] = await db.query(`
    SELECT lr.start_date, d.name as department_name
    FROM leave_requests lr
    JOIN employees e ON lr.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE lr.organization_id = ? AND lr.status = 'approved'
    AND lr.start_date > ? AND start_date <= ?
  `, [organizationId, today, nextWeekStr]);

  // Process impact
  const dateMap = {};
  for (const row of upcomingRaw) {
    const dStr = row.start_date.toISOString().split('T')[0];
    if (!dateMap[dStr]) dateMap[dStr] = { total: 0, depts: {} };
    dateMap[dStr].total += 1;
    const dept = row.department_name || 'Unassigned';
    dateMap[dStr].depts[dept] = (dateMap[dStr].depts[dept] || 0) + 1;
  }

  const upcomingImpact = Object.keys(dateMap).map(date => {
    const data = dateMap[date];
    const maxDept = Object.keys(data.depts).reduce((a, b) => data.depts[a] > data.depts[b] ? a : b);
    return {
      date,
      count: data.total,
      mostAffected: maxDept
    };
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);

  return {
    onLeaveToday: onLeaveToday[0].count,
    pendingRequests: pendingCount[0].count,
    actionRequired: actionRequiredCount[0].count,
    upcomingLeaves: upcomingLeavesCount[0].count,
    needsAttention,
    upcomingImpact
  };
};

exports.getCalendarLeaves = async (organizationId, startDate, endDate) => {
  const [leaves] = await db.query(`
    SELECT lr.id, lr.start_date, lr.end_date, lr.status, 
           lt.name as leave_type_name, lt.color_code, 
           e.first_name, e.last_name, d.name as department_name
    FROM leave_requests lr
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    JOIN employees e ON lr.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE lr.organization_id = ? 
      AND lr.status = 'approved'
      AND lr.start_date <= ? AND lr.end_date >= ?
  `, [organizationId, endDate, startDate]);
  return leaves;
};

exports.getEmployeeBalances = async (organizationId, employeeId) => {
  const year = istNow().getFullYear();
  const [balances] = await db.query(`
    SELECT lt.id as leave_type_id, lt.name as leave_type_name, lt.color_code,
           COALESCE(lb.allocated, lp.yearly_allowance) as allocated,
           COALESCE(lb.used, 0) as used,
           COALESCE(lb.carried_forward, 0) as carried_forward
    FROM leave_types lt
    LEFT JOIN leave_policies lp ON lt.id = lp.leave_type_id
    LEFT JOIN leave_balances lb ON lt.id = lb.leave_type_id AND lb.employee_id = ? AND lb.year = ?
    WHERE lt.organization_id = ?
  `, [employeeId, year, organizationId]);
  
  return balances;
};

exports.getAllBalances = async (organizationId, search = '') => {
  let query = `
    SELECT e.id, e.first_name, e.last_name, e.employee_code, d.name as department_name
    FROM employees e
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE e.organization_id = ? AND e.status = 'active'
  `;
  const params = [organizationId];

  if (search) {
    query += ' AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.employee_code LIKE ?)';
    const term = `%${search}%`;
    params.push(term, term, term);
  }

  query += ' LIMIT 50'; // Pagination would be better, limit for now

  const [employees] = await db.query(query, params);
  
  // For each employee, get their balances
  for (let emp of employees) {
    emp.balances = await this.getEmployeeBalances(organizationId, emp.id);
  }

  return employees;
};

/**
 * One row per active employee for this year: days taken, days left and days waiting
 * for approval, plus the same per leave type. Shown in the Attendance sheet.
 */
exports.getBalanceSummary = async (organizationId) => {
  const year = istNow().getFullYear();
  const [types] = await db.query(
    `SELECT lt.id, lt.name, lt.color_code, lt.is_paid, COALESCE(MAX(lp.yearly_allowance), 0) AS allowance
       FROM leave_types lt LEFT JOIN leave_policies lp ON lp.leave_type_id = lt.id
      WHERE lt.organization_id = ? GROUP BY lt.id, lt.name, lt.color_code, lt.is_paid ORDER BY lt.id`, [organizationId]);
  // "Days left" counts the everyday paid leave only; maternity/paternity and unpaid leave are shown per type.
  const regular = (t) => Number(t.is_paid) === 1 && !/maternity|paternity/i.test(t.name);
  const [balances] = await db.query(
    `SELECT lb.employee_id, lb.leave_type_id, lb.allocated, lb.used, lb.carried_forward
       FROM leave_balances lb JOIN employees e ON e.id = lb.employee_id
      WHERE e.organization_id = ? AND lb.year = ?`, [organizationId, year]);
  const [pending] = await db.query(
    `SELECT employee_id, leave_type_id, SUM(total_days) AS days FROM leave_requests
      WHERE organization_id = ? AND status = 'pending' GROUP BY employee_id, leave_type_id`, [organizationId]);
  const [employees] = await db.query(
    `SELECT id FROM employees WHERE organization_id = ? AND deleted_at IS NULL AND status IN ('active', 'probation', 'notice_period', 'on_leave')`, [organizationId]);

  const key = (e, t) => `${e}:${t}`;
  const balMap = new Map(balances.map(b => [key(b.employee_id, b.leave_type_id), b]));
  const pendMap = new Map(pending.map(p => [key(p.employee_id, p.leave_type_id), Number(p.days) || 0]));
  const out = {};
  for (const { id } of employees) {
    const row = { taken: 0, left: 0, pending: 0, types: [] };
    for (const t of types) {
      const b = balMap.get(key(id, t.id));
      const allocated = Number(b ? b.allocated : t.allowance) || 0;
      const carried = Number(b?.carried_forward) || 0;
      const used = Number(b?.used) || 0;
      const waiting = pendMap.get(key(id, t.id)) || 0;
      const left = allocated + carried - used;
      row.taken += used; row.pending += waiting;
      if (regular(t)) row.left += left;
      row.types.push({ leave_type_id: t.id, name: t.name, color: t.color_code, regular: regular(t), allocated: allocated + carried, used, left, pending: waiting });
    }
    out[id] = row;
  }
  return { year, employees: out };
};

exports.adjustBalance = async (organizationId, employeeId, leaveTypeId, action, amount, reason, actionBy) => {
  const year = istNow().getFullYear();
  
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    
    // Make sure this year's balance exists, with its normal allowance
    await exports.ensureYearBalances(organizationId, { year, employeeId, conn: connection });
    
    const modifier = action === 'credit' ? amount : -amount;
    
    // Update allocated
    await connection.query(`
      UPDATE leave_balances 
      SET allocated = allocated + ?
      WHERE organization_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ?
    `, [modifier, organizationId, employeeId, leaveTypeId, year]);
    
    // We would log the adjustment in an audit table ideally
    
    await connection.commit();

    try {
      const notificationService = require('./notificationService');
      const [ltRows] = await db.query('SELECT name FROM leave_types WHERE id = ?', [leaveTypeId]);
      const typeName = ltRows.length > 0 ? ltRows[0].name : 'Leave';

      await notificationService.notifyEmployee(employeeId, {
        title: 'Your leave balance was adjusted',
        message: `HR has ${action === 'credit' ? 'added' : 'deducted'} ${require('../utils/notifyText').days(amount)} ${action === 'credit' ? 'to' : 'from'} your ${typeName} balance.${reason ? ` Reason: ${reason}.` : ''} You can see your updated balance under My Leave.`,
        type: 'leave_balance_adjustment',
        actionUrl: '/app/employee/leave'
      });
    } catch (notifErr) {
      console.warn('[LeaveService] Failed to notify employee of leave adjustment:', notifErr.message);
    }
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
};
