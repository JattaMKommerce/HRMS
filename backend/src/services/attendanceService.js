const db = require('../config/db');
const { istDateOf, istHour, istInstant, istTimeString } = require('../utils/istTime');

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const STATUSES = ['present', 'absent', 'late', 'half_day', 'leave', 'holiday', 'weekend', 'wfh'];
const REQUEST_TYPES = ['missed_punch', 'correction', 'other'];
const LATE_GRACE_MINUTES = 15; // same as the punch screen

/** Late is decided against the person's own shift when they punch (late_minutes), or set by HR. */
const isLate = (r) => r.status === 'late' || Number(r.late_minutes) > 0;

/** A past day, or today after 6 pm, in India. */
const dayIsOver = (ymd) => ymd < istDateOf() || (ymd === istDateOf() && istHour() >= 18);

const minutesBetween = (from, to) => (from && to ? Math.max(0, Math.round((new Date(to) - new Date(from)) / 60000)) : 0);

async function assertEmployee(organizationId, employeeId) {
  const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND organization_id = ? AND deleted_at IS NULL', [employeeId || 0, organizationId]);
  if (!emp) throw bad('Employee not found', 404);
}

/** Minutes a check-in is past the employee's shift start, or 0 within the grace period. */
async function lateMinutesFor(conn, employeeId, checkIn) {
  const [[row]] = await conn.query(
    `SELECT COALESCE(e.shift_start_time, s.start_time, '09:30:00') AS start_time FROM employees e
       LEFT JOIN work_schedules ws ON ws.employee_id = e.id AND ws.organization_id = e.organization_id
       LEFT JOIN shifts s ON s.id = ws.shift_id WHERE e.id = ? LIMIT 1`, [employeeId]);
  const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const late = minutes(istTimeString(new Date(checkIn))) - minutes(row?.start_time || '09:30:00');
  return late > LATE_GRACE_MINUTES ? late : 0;
}

class AttendanceService {
  _buildEmployeeFilters(filters, alias = '') {
    let query = '';
    let params = [];
    const prefix = alias ? `${alias}.` : '';

    if (filters.department) {
      query += ` AND ${prefix}department_id = ?`;
      params.push(filters.department);
    }
    if (filters.search) {
      const searchStr = `%${filters.search}%`;
      query += ` AND (${prefix}first_name LIKE ? OR ${prefix}last_name LIKE ? OR ${prefix}employee_code LIKE ?)`;
      params.push(searchStr, searchStr, searchStr);
    }
    if (filters.shift) {
      query += ` AND ws.shift_id = ?`;
      params.push(filters.shift);
    }
    return { query, params };
  }

  // --- Overview ---
  async getOverview(organizationId, date, filters = {}) {
    const aliasFilter = this._buildEmployeeFilters(filters, 'e');

    let wsJoin = '';
    let wsParams = [];
    if (filters.shift) {
      wsJoin = ' JOIN work_schedules ws ON e.id = ws.employee_id AND ? >= ws.effective_from AND (ws.effective_to IS NULL OR ? <= ws.effective_to)';
      wsParams = [date, date];
    }

    // Total Employees
    const [employees] = await db.execute(
      `SELECT COUNT(e.id) as total FROM employees e${wsJoin} WHERE e.organization_id = ? AND e.status = "active"${aliasFilter.query}`, 
      [...wsParams, organizationId, ...aliasFilter.params]
    );
    const totalEmployees = employees[0].total;

    // Get all attendance records for the date to compute present/late
    const [attendanceRows] = await db.execute(
      `SELECT a.status, a.late_minutes, e.id as emp_id
       FROM attendance_records a
       JOIN employees e ON a.employee_id = e.id
       ${wsJoin}
       WHERE a.organization_id = ? AND a.date = ?${aliasFilter.query}`,
      [...wsParams, organizationId, date, ...aliasFilter.params]
    );

    let present = 0;
    let late = 0;
    let onLeave = 0;
    let absentFromRecords = 0;

    const attendedEmpIds = new Set();

    attendanceRows.forEach(row => {
      attendedEmpIds.add(row.emp_id);
      if (row.status === 'leave') onLeave++;
      else if (row.status === 'absent') absentFromRecords++;
      else {
        present++;
        if (isLate(row)) late++;
      }
    });

    let calculatedAbsent = absentFromRecords;
    
    // Calculate implicit absents if past date or past cutoff (e.g. 18:00) today
    if (dayIsOver(date)) {
       calculatedAbsent += Math.max(0, totalEmployees - (present + onLeave + absentFromRecords));
    }

    // Missing punches (Check in exists, check out missing)
    const [missingPunches] = await db.execute(
      `SELECT COUNT(*) as total FROM attendance_records a
       JOIN employees e ON a.employee_id = e.id
       ${wsJoin}
       WHERE a.organization_id = ? AND a.date = ? AND a.check_in_time IS NOT NULL AND a.check_out_time IS NULL${aliasFilter.query}`,
      [...wsParams, organizationId, date, ...aliasFilter.params]
    );

    // Pending Requests
    let pendingRequestsTotal = 0;
    try {
      let reqWsJoin = '';
      let reqWsParams = [];
      if (filters.shift) {
        reqWsJoin = ' JOIN work_schedules ws ON e.id = ws.employee_id AND r.attendance_date >= ws.effective_from AND (ws.effective_to IS NULL OR r.attendance_date <= ws.effective_to)';
      }

      const [pendingRequests] = await db.execute(
        `SELECT COUNT(*) as total FROM attendance_regularization r
         JOIN employees e ON r.employee_id = e.id
         ${reqWsJoin}
         WHERE r.organization_id = ? AND r.status = "pending"${aliasFilter.query}`,
        [...reqWsParams, organizationId, ...aliasFilter.params]
      );
      pendingRequestsTotal = pendingRequests[0]?.total || 0;
    } catch (e) {
      console.warn('[AttendanceService] Could not query attendance_regularization:', e.message);
    }

    return {
      totalEmployees,
      present,
      absent: calculatedAbsent,
      late,
      onLeave,
      missingPunches: missingPunches[0]?.total || 0,
      pendingRequests: pendingRequestsTotal
    };
  }

  // --- Records ---
  async getRecords(organizationId, filters = {}) {
    const aliasFilter = this._buildEmployeeFilters(filters, 'e');
    const targetDate = filters.date || istDateOf();
    
    let query = `
      SELECT 
        e.id as employee_id, e.first_name, e.last_name, e.employee_code, e.status as employee_status,
        d.name as department_name, s.name as shift_name,
        a.id as record_id, a.date, a.status as record_status, a.check_in_time, a.check_out_time,
        a.work_duration_minutes, a.late_minutes, a.overtime_minutes, a.sessions, a.total_punches
      FROM employees e
      LEFT JOIN departments d ON e.department_id = d.id
      LEFT JOIN (
        SELECT ws1.employee_id, ws1.shift_id
        FROM work_schedules ws1
        INNER JOIN (
          SELECT employee_id, MAX(id) as max_id 
          FROM work_schedules 
          WHERE ? >= effective_from AND (effective_to IS NULL OR ? <= effective_to)
          GROUP BY employee_id
        ) ws2 ON ws1.id = ws2.max_id
      ) ws ON e.id = ws.employee_id
      LEFT JOIN shifts s ON ws.shift_id = s.id
      LEFT JOIN (
        SELECT a1.id, a1.employee_id, a1.date, a1.status, a1.check_in_time, a1.check_out_time,
               a1.work_duration_minutes, a1.late_minutes, a1.overtime_minutes, a1.sessions, a1.total_punches
        FROM attendance_records a1
        INNER JOIN (
          SELECT employee_id, MAX(id) as max_id
          FROM attendance_records
          WHERE date = ?
          GROUP BY employee_id
        ) a2 ON a1.id = a2.max_id
      ) a ON e.id = a.employee_id
      WHERE e.organization_id = ? AND e.status = 'active'${aliasFilter.query}
      ORDER BY e.first_name ASC
    `;
    const queryParams = [targetDate, targetDate, targetDate, organizationId, ...aliasFilter.params];

    const [rows] = await db.execute(query, queryParams);
    
    let finalRecords = rows.map(r => {
      let currentStatus = r.record_status || 'absent';
      
      if (['present', 'half_day'].includes(currentStatus) && isLate(r)) currentStatus = 'late';

      // Strict absent logic: if it's today and before cutoff, they aren't "absent" yet, just "not punched in"
      if (!r.record_id && currentStatus === 'absent' && !dayIsOver(targetDate)) currentStatus = 'not_marked';

      return {
        id: r.record_id,
        employee_id: r.employee_id,
        first_name: r.first_name,
        last_name: r.last_name,
        employee_code: r.employee_code,
        department_name: r.department_name,
        shift_name: r.shift_name || 'General (9 AM - 6 PM)',
        date: r.date || targetDate,
        status: currentStatus,
        check_in_time: r.check_in_time,
        check_out_time: r.check_out_time,
        work_duration_minutes: r.work_duration_minutes,
        late_minutes: r.late_minutes,
        overtime_minutes: r.overtime_minutes,
        sessions: typeof r.sessions === 'string' ? (() => { try { return JSON.parse(r.sessions); } catch(e) { return []; } })() : (r.sessions || []),
        total_punches: r.total_punches || (r.check_in_time ? 1 : 0)
      };
    });

    // Safeguard Deduplication: Ensure each employee appears strictly once in attendance records
    const uniqueMap = new Map();
    for (const r of finalRecords) {
      if (!uniqueMap.has(r.employee_id)) {
        uniqueMap.set(r.employee_id, r);
      } else {
        const existing = uniqueMap.get(r.employee_id);
        if (!existing.id && r.id) {
          uniqueMap.set(r.employee_id, r);
        }
      }
    }
    finalRecords = Array.from(uniqueMap.values());

    // Apply status filter post-processing since we compute strict status in JS
    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'present') {
        finalRecords = finalRecords.filter(r => r.status === 'present' || r.status === 'late' || r.status === 'half_day');
      } else {
        finalRecords = finalRecords.filter(r => r.status === filters.status);
      }
    }

    const total = finalRecords.length;

    if (filters.limit && filters.offset !== undefined) {
      const offset = parseInt(filters.offset);
      const limit = parseInt(filters.limit);
      finalRecords = finalRecords.slice(offset, offset + limit);
    }

    return {
      records: finalRecords,
      total: total
    };
  }

  async getEmployeeAttendanceHistory(organizationId, employeeId, year, month) {
    const query = `
      SELECT 
        a.id as record_id, a.date, a.status as record_status, a.check_in_time, a.check_out_time,
        a.work_duration_minutes, a.late_minutes, a.overtime_minutes,
        s.name as shift_name
      FROM attendance_records a
      LEFT JOIN work_schedules ws ON a.employee_id = ws.employee_id AND a.date >= ws.effective_from AND (ws.effective_to IS NULL OR a.date <= ws.effective_to)
      LEFT JOIN shifts s ON ws.shift_id = s.id
      WHERE a.organization_id = ? AND a.employee_id = ? AND YEAR(a.date) = ? AND MONTH(a.date) = ?
      ORDER BY a.date ASC
    `;
    const [rows] = await db.execute(query, [organizationId, employeeId, year, month]);

    // Fetch active holidays for the same month/year to merge into history
    let holidayRows = [];
    try {
      const [hols] = await db.query(
        `SELECT id, name, DATE_FORMAT(holiday_date, '%Y-%m-%d') as holiday_date, description, type
         FROM holidays 
         WHERE organization_id = ? AND is_active = TRUE AND YEAR(holiday_date) = ? AND MONTH(holiday_date) = ?`,
        [organizationId, year, month]
      );
      holidayRows = hols;
    } catch (hErr) {
      console.warn('[AttendanceService] Could not fetch holidays for history:', hErr.message);
    }

    const records = rows.map(r => {
      let currentStatus = r.record_status || 'absent';
      
      if (['present', 'half_day'].includes(currentStatus) && isLate(r)) currentStatus = 'late';

      return {
        id: r.record_id,
        date: r.date,
        status: currentStatus,
        check_in_time: r.check_in_time,
        check_out_time: r.check_out_time,
        work_duration_minutes: r.work_duration_minutes,
        late_minutes: r.late_minutes,
        overtime_minutes: r.overtime_minutes,
        sessions: typeof r.sessions === 'string' ? (() => { try { return JSON.parse(r.sessions); } catch(e) { return []; } })() : (r.sessions || []),
        total_punches: r.total_punches || (r.check_in_time ? 1 : 0),
        shift_name: r.shift_name || 'General (9 AM - 6 PM)'
      };
    });

    // Merge scheduled holidays if not already marked in attendance records
    for (const h of holidayRows) {
      const alreadyHas = records.some(rec => {
        const recDateStr = typeof rec.date === 'string' ? rec.date.split('T')[0] : new Date(rec.date).toISOString().split('T')[0];
        return recDateStr === h.holiday_date;
      });
      if (!alreadyHas) {
        records.push({
          id: `holiday-${h.id}`,
          date: h.holiday_date,
          status: 'holiday',
          holiday_name: h.name,
          holiday_type: h.type,
          check_in_time: null,
          check_out_time: null,
          work_duration_minutes: 0,
          late_minutes: 0,
          overtime_minutes: 0,
          shift_name: 'Holiday'
        });
      }
    }

    const dayKey = (d) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10));
    return records.sort((a, b) => dayKey(a.date).localeCompare(dayKey(b.date)));
  }

  async addManualRecord(organizationId, data) {
    const { employeeId, date, status, checkInTime, checkOutTime, workDurationMinutes, lateMinutes, earlyLeavingMinutes, overtimeMinutes } = data;
    if (!employeeId || !isYmd(date)) throw bad('Employee and date are required');
    if (!STATUSES.includes(status)) throw bad('Choose an attendance status');
    await assertEmployee(organizationId, employeeId);
    const checkIn = istInstant(checkInTime, date);
    const checkOut = istInstant(checkOutTime, date);
    if (checkIn && checkOut && checkOut < checkIn) throw bad('Check-out cannot be before check-in');
    const worked = workDurationMinutes || minutesBetween(checkIn, checkOut);
    
    // Check if record exists
    const [existing] = await db.execute(
      'SELECT id FROM attendance_records WHERE organization_id = ? AND employee_id = ? AND date = ?',
      [organizationId, employeeId, date]
    );

    if (existing.length > 0) {
      // Update
      await db.execute(
        `UPDATE attendance_records 
         SET status = ?, check_in_time = ?, check_out_time = ?, work_duration_minutes = ?, late_minutes = ?, early_leaving_minutes = ?, overtime_minutes = ?, sessions = NULL
         WHERE id = ?`,
        [status, checkIn, checkOut, worked, lateMinutes || 0, earlyLeavingMinutes || 0, overtimeMinutes || 0, existing[0].id]
      );
    } else {
      // Insert
      await db.execute(
        `INSERT INTO attendance_records 
         (organization_id, employee_id, date, status, check_in_time, check_out_time, work_duration_minutes, late_minutes, early_leaving_minutes, overtime_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [organizationId, employeeId, date, status, checkIn, checkOut, worked, lateMinutes || 0, earlyLeavingMinutes || 0, overtimeMinutes || 0]
      );
    }

    // Real-time notification to employee
    try {
      const notificationService = require('./notificationService');
      const { niceDate, humanize } = require('../utils/notifyText');
      const hhmm = t => istTimeString(t).slice(0, 5);
      const timeDetails = [
        checkIn ? `in at ${hhmm(checkIn)}` : null,
        checkOut ? `out at ${hhmm(checkOut)}` : null
      ].filter(Boolean).join(', ');

      await notificationService.notifyEmployee(employeeId, {
        title: 'Your attendance was updated',
        message: `HR has updated your attendance for ${niceDate(date)}. It is now recorded as ${humanize(status || 'present')}${timeDetails ? ` (${timeDetails})` : ''}. If this does not look right, you can request a correction from My Attendance.`,
        type: 'attendance_adjustment',
        actionUrl: '/app/employee/attendance'
      });
    } catch (notifErr) {
      console.warn('[AttendanceService] Failed to notify employee of manual attendance:', notifErr.message);
    }

    return { message: existing.length > 0 ? 'Attendance record updated successfully' : 'Attendance record created successfully' };
  }

  // --- Regularization ---
  async getRegularizationRequests(organizationId, filters = {}) {
    let query = `
      SELECT r.*, e.first_name, e.last_name, e.employee_code, d.name as department_name, COALESCE(a.first_name, u.first_name) as approver_first_name, COALESCE(a.last_name, u.last_name) as approver_last_name
      FROM attendance_regularization r
      JOIN employees e ON r.employee_id = e.id
      LEFT JOIN departments d ON e.department_id = d.id
      LEFT JOIN users u ON r.approver_id = u.id
      LEFT JOIN employees a ON a.user_id = u.id
      WHERE r.organization_id = ?
    `;
    const queryParams = [organizationId];

    if (filters.status) {
      query += ` AND r.status = ?`;
      queryParams.push(filters.status);
    }
    if (filters.employeeId) {
      query += ` AND r.employee_id = ?`;
      queryParams.push(filters.employeeId);
    }
    
    query += ` ORDER BY r.created_at DESC`;

    const [rows] = await db.execute(query, queryParams);
    return rows;
  }

  async createRegularizationRequest(organizationId, data) {
    const { employeeId, attendanceDate, requestType, reason, checkInTime, checkOutTime } = data;
    if (!isYmd(attendanceDate)) throw bad('Please pick a valid date');
    if (attendanceDate > istDateOf()) throw bad('Attendance can only be corrected for today or a past day');
    if (!REQUEST_TYPES.includes(requestType)) throw bad('Choose what needs correcting');
    await assertEmployee(organizationId, employeeId);
    const checkIn = istInstant(checkInTime, attendanceDate);
    const checkOut = istInstant(checkOutTime, attendanceDate);
    if (checkIn && checkOut && checkOut < checkIn) throw bad('Check-out cannot be before check-in');
    
    const [existing] = await db.execute(
      'SELECT id FROM attendance_regularization WHERE employee_id = ? AND attendance_date = ? AND request_type = ? AND status = "pending"',
      [employeeId, attendanceDate, requestType]
    );

    if (existing.length > 0) {
      throw bad('A pending regularization request already exists for this date and type', 409);
    }

    await db.execute(
      `INSERT INTO attendance_regularization 
       (organization_id, employee_id, attendance_date, request_type, check_in_time, check_out_time, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE check_in_time = VALUES(check_in_time), check_out_time = VALUES(check_out_time), reason = VALUES(reason),
         status = 'pending', approver_id = NULL, rejection_reason = NULL, created_at = NOW()`, // asking again after an earlier decision
      [organizationId, employeeId, attendanceDate, requestType, checkIn, checkOut, reason]
    );

    try {
      const [empRows] = await db.execute('SELECT first_name, last_name, employee_code FROM employees WHERE id = ?', [employeeId]);
      const empName = empRows[0] ? `${empRows[0].first_name} ${empRows[0].last_name || ''}`.trim() : `Employee #${employeeId}`;
      const notificationService = require('./notificationService');
      await notificationService.notifyAdmins(organizationId, {
        title: `Attendance correction: ${empName}`,
        message: `${empName} asked to correct attendance for ${attendanceDate} (${String(requestType).replace('_', ' ')}). Reason: ${reason || 'None given'}`,
        type: 'attendance_regularization',
        actionUrl: '/app/attendance'
      }, { excludeUserId: data.requestedByUserId });
    } catch (notifErr) {
      console.warn('[AttendanceService] Failed to notify admins of regularization:', notifErr.message);
    }

    return { message: 'Regularization request submitted successfully' };
  }

  async cancelRegularizationRequest(organizationId, requestId, employeeId) {
    const [r] = await db.execute(
      "UPDATE attendance_regularization SET status = 'cancelled' WHERE id = ? AND organization_id = ? AND employee_id = ? AND status = 'pending'",
      [Number(requestId) || 0, organizationId, employeeId || 0]
    );
    if (!r.affectedRows) throw bad('Only your own pending request can be cancelled', 404);
  }

  async updateRegularizationRequest(organizationId, requestId, status, approverId, rejectionReason = null) {
    if (!['approved', 'rejected'].includes(status)) throw bad('Status must be approved or rejected');
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [requests] = await connection.execute(
        'SELECT * FROM attendance_regularization WHERE id = ? AND organization_id = ? FOR UPDATE',
        [requestId, organizationId]
      );

      if (requests.length === 0) throw bad('Request not found', 404);
      
      const req = requests[0];
      if (req.status !== 'pending') throw bad('Request is already processed', 409);

      await connection.execute(
        'UPDATE attendance_regularization SET status = ?, approver_id = ?, rejection_reason = ? WHERE id = ?',
        [status, approverId, rejectionReason, requestId]
      );

      if (status === 'approved') {
        // Update the day: corrected times, hours worked, and present/late against the person's shift
        const [[rec]] = await connection.execute(
          'SELECT id, status, check_in_time, check_out_time, late_minutes FROM attendance_records WHERE organization_id = ? AND employee_id = ? AND date = ?',
          [organizationId, req.employee_id, req.attendance_date]
        );
        const checkIn = req.check_in_time || rec?.check_in_time || null;
        const checkOut = req.check_out_time || rec?.check_out_time || null;
        const late = req.check_in_time ? await lateMinutesFor(connection, req.employee_id, checkIn) : (rec?.late_minutes || 0);
        const dayStatus = !rec || ['present', 'late', 'absent'].includes(rec.status) ? (late > 0 ? 'late' : 'present') : rec.status;

        if (!rec) {
          await connection.execute(
            'INSERT INTO attendance_records (organization_id, employee_id, date, status, check_in_time, check_out_time, work_duration_minutes, late_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [organizationId, req.employee_id, req.attendance_date, dayStatus, checkIn, checkOut, minutesBetween(checkIn, checkOut), late]
          );
        } else if (req.check_in_time || req.check_out_time) {
          await connection.execute(
            'UPDATE attendance_records SET status = ?, check_in_time = ?, check_out_time = ?, work_duration_minutes = ?, late_minutes = ?, sessions = NULL WHERE id = ?',
            [dayStatus, checkIn, checkOut, minutesBetween(checkIn, checkOut), late, rec.id]
          );
        } else if (rec.status === 'absent') {
          await connection.execute("UPDATE attendance_records SET status = 'present' WHERE id = ?", [rec.id]);
        }
      }

      await connection.commit();

      try {
        const notificationService = require('./notificationService');
        await notificationService.notifyEmployee(req.employee_id, {
          title: status === 'approved' ? 'Attendance correction approved' : 'Attendance correction not approved',
          message: status === 'approved'
            ? `Your attendance correction request for ${require('../utils/notifyText').niceDate(req.attendance_date)} has been approved and your attendance has been updated.`
            : `Your attendance correction request for ${require('../utils/notifyText').niceDate(req.attendance_date)} could not be approved.${rejectionReason ? ` Reason: ${rejectionReason}.` : ''} Please contact your manager or HR if you would like to discuss it.`,
          type: 'attendance_regularization',
          actionUrl: '/app/employee/attendance'
        });
      } catch (notifErr) {
        console.warn('[AttendanceService] Failed to notify employee of regularization update:', notifErr.message);
      }

      return { message: `Request ${status} successfully` };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  // --- Shifts ---
  async getShifts(organizationId) {
    const [rows] = await db.execute(
      'SELECT * FROM shifts WHERE organization_id = ? ORDER BY name ASC',
      [organizationId]
    );
    return rows;
  }

  async createShift(organizationId, data) {
    const { name, startTime, endTime, breakDurationMinutes } = data;
    if (!String(name || '').trim() || !startTime || !endTime) throw bad('Shift name, start time and end time are required');
    await db.execute(
      'INSERT INTO shifts (organization_id, name, start_time, end_time, break_duration_minutes) VALUES (?, ?, ?, ?, ?)',
      [organizationId, name, startTime, endTime, breakDurationMinutes || 60]
    );
    return { message: 'Shift created successfully' };
  }
  
  async logAttendanceEvent(organizationId, employeeId, source, note) {
      // Stub for audit logging if required
  }
}

module.exports = new AttendanceService();
