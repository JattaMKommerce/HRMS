const db = require('../config/db');
const passwordVault = require('../services/passwordVault');
const { invalidateAuthCache } = require('../middleware/authMiddleware');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const notificationService = require('../services/notificationService');
const punchVerification = require('../services/punchVerificationService');
const leaveService = require('../services/leaveService');
const { istDateOf, istTimeString } = require('../utils/istTime');

// Helper to safely resolve employee_id from user context, DB user_id, or email
async function resolveEmployeeId(req) {
  let empId = req.user?.employee_id;
  if (empId) return empId;
  try {
    const [emp] = await db.query('SELECT id FROM employees WHERE user_id = ? LIMIT 1', [req.user.id]);
    if (emp && emp.length > 0) {
      req.user.employee_id = emp[0].id;
      return emp[0].id;
    }
    if (req.user.email) {
      const [byEmail] = await db.query('SELECT id FROM employees WHERE email = ? AND organization_id = ? AND user_id IS NULL LIMIT 1', [req.user.email, req.user.organization_id]);
      if (byEmail && byEmail.length > 0) {
        req.user.employee_id = byEmail[0].id;
        try { await db.query('UPDATE employees SET user_id = ? WHERE id = ?', [req.user.id, byEmail[0].id]); } catch (e) {}
        return byEmail[0].id;
      }
    }
  } catch (e) {}
  return null;
}

const PUNCH_SOURCES = ['web', 'mobile', 'biometric', 'manual', 'qr', 'mobile_qr'];
const LATE_GRACE_MINUTES = 15;
const TZ = process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata';

function readSessions(record) {
  if (!record) return [];
  if (record.sessions) {
    try {
      const parsed = typeof record.sessions === 'string' ? JSON.parse(record.sessions) : record.sessions;
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { /* fall through */ }
  }
  return record.check_in_time
    ? [{ in: record.check_in_time, out: record.check_out_time || null, duration_minutes: record.work_duration_minutes || 0 }]
    : [];
}

const secondsOfDay = (hhmmss) => {
  const [h, m, sec] = String(hhmmss || '09:30:00').split(':').map(Number);
  return (h || 0) * 3600 + (m || 0) * 60 + (sec || 0);
};
const formatTime = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);

/**
 * Punch in or out for the signed-in employee. Time is the server's clock (a phone cannot back-date it),
 * the day is the IST calendar day, and the selfie/GPS proof is checked against the organisation policy
 * before anything is written.
 */
// One punch at a time per employee: a double tap (or two devices) must not open two sessions or
// hit the one-record-per-day key. MySQL/MariaDB named locks serialise them across all app workers.
async function punch(req, res, next, type) {
  let conn = null;
  let lockName = null;
  try {
    const empId = await resolveEmployeeId(req);
    if (empId) {
      conn = await db.getConnection();
      lockName = `jmk_punch_${empId}`;
      const [[lock]] = await conn.query("SELECT GET_LOCK(?, 8) AS got", [lockName]);
      if (!lock || !lock.got) {
        conn.release();
        return res.status(429).json({ success: false, message: "Your last punch is still being saved. Please try again in a moment." });
      }
    }
  } catch (error) {
    if (conn) conn.release();
    return next(error);
  }
  try {
    return await punchNow(req, res, next, type);
  } finally {
    if (conn) {
      try { await conn.query("SELECT RELEASE_LOCK(?)", [lockName]); } catch (e) { /* lock ends with the session anyway */ }
      conn.release();
    }
  }
}

async function punchNow(req, res, next, type) {
  try {
    const organizationId = req.user.organization_id;
    const empId = await resolveEmployeeId(req);
    if (!empId) return res.status(400).json({ success: false, message: 'Employee profile not linked' });

    const body = req.body || {};
    const source = PUNCH_SOURCES.includes(body.source) ? body.source : 'mobile';
    const now = new Date();
    const date = istDateOf(now);

    const [[existing]] = await db.query(
      `SELECT id, status, check_in_time, check_out_time, sessions, total_punches, work_duration_minutes, late_minutes
       FROM attendance_records WHERE employee_id = ? AND date = ?`,
      [empId, date]
    );
    const sessions = readSessions(existing);
    const open = sessions.length > 0 && !sessions[sessions.length - 1].out;
    if (type === 'check_in' && open) {
      return res.status(400).json({ success: false, message: 'You are already punched in. Punch out before starting a new session.' });
    }
    if (type === 'check_out' && !open) {
      return res.status(400).json({ success: false, message: sessions.length ? 'Already punched out. Punch in to start a new session.' : 'You have not punched in today yet' });
    }

    let proof;
    try {
      proof = await punchVerification.prepare(organizationId, empId, body, { source, userAgent: req.headers['user-agent'] });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message });
      throw err;
    }

    await db.query(
      `INSERT INTO attendance_logs (organization_id, employee_id, log_time, log_type, source, ip_address,
         location_lat, location_lng, location_accuracy_m, selfie_path, device_info)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [organizationId, empId, now, type, source, String(req.ip || '').slice(0, 45) || null,
        proof.location_lat, proof.location_lng, proof.location_accuracy_m, proof.selfie_path, proof.device_info]
    );

    let message;
    if (type === 'check_in') {
      sessions.push({ in: now.toISOString(), out: null, duration_minutes: 0 });
      const firstOfDay = sessions.length === 1;
      let lateMinutes = 0;
      let emp = {};
      if (firstOfDay) {
        const [[row]] = await db.query(
          `SELECT e.first_name, e.last_name, e.employee_code,
             COALESCE(e.shift_start_time, s.start_time, '09:30:00') AS start_time
           FROM employees e
           LEFT JOIN work_schedules ws ON ws.employee_id = e.id AND ws.organization_id = e.organization_id
           LEFT JOIN shifts s ON s.id = ws.shift_id
           WHERE e.id = ? AND e.organization_id = ? LIMIT 1`,
          [empId, organizationId]
        );
        emp = row || {};
        const punchSec = secondsOfDay(istTimeString(now));
        const shiftSec = secondsOfDay(emp.start_time);
        if (punchSec > shiftSec + LATE_GRACE_MINUTES * 60) lateMinutes = Math.round((punchSec - shiftSec) / 60);
      }
      const status = firstOfDay ? (lateMinutes > 0 ? 'late' : 'present') : (existing?.status || 'present');

      if (existing) {
        await db.query(
          `UPDATE attendance_records SET check_in_time = COALESCE(check_in_time, ?), check_out_time = NULL, status = ?,
             late_minutes = ?, sessions = ?, total_punches = ? WHERE id = ?`,
          [now, status, firstOfDay ? lateMinutes : (existing.late_minutes || 0), JSON.stringify(sessions), sessions.length, existing.id]
        );
      } else {
        await db.query(
          `INSERT INTO attendance_records (organization_id, employee_id, date, status, check_in_time, check_out_time, late_minutes, sessions, total_punches)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [organizationId, empId, date, status, now, lateMinutes, JSON.stringify(sessions), sessions.length]
        );
      }

      if (lateMinutes > 0) {
        const empName = `${emp.first_name || 'Employee'} ${emp.last_name || ''}`.trim();
        const at = formatTime(now);
        const shiftAt = formatTime(new Date(`${date}T${String(emp.start_time || '09:30:00').slice(0, 8)}+05:30`));
        Promise.all([
          notificationService.notifyAdmins(organizationId, {
            title: `Late arrival: ${empName}`,
            message: `${empName} (${emp.employee_code || 'EMP'}) punched in at ${at}, ${lateMinutes} min after the ${shiftAt} shift start.`,
            type: 'attendance_late',
            actionUrl: `/app/field-team?date=${date}`
          }),
          notificationService.notifyEmployee(empId, {
            title: 'Marked late today',
            message: `You punched in at ${at}, ${lateMinutes} min after your ${shiftAt} shift start. If this is wrong, request an attendance correction.`,
            type: 'attendance_late',
            actionUrl: '/app/employee/attendance'
          })
        ]).catch(err => console.warn('[Attendance] Late notification error:', err.message));
      }
      message = lateMinutes > 0
        ? `Punched in at ${formatTime(now)} (${lateMinutes} min late)`
        : `Punched in at ${formatTime(now)}${sessions.length > 1 ? ` (session ${sessions.length})` : ''}`;
    } else {
      const active = sessions[sessions.length - 1];
      active.out = now.toISOString();
      active.duration_minutes = Math.floor(Math.max(0, now.getTime() - new Date(active.in).getTime()) / 60000);
      const total = sessions.reduce((sum, x) => sum + (x.duration_minutes || 0), 0);
      await db.query(
        `UPDATE attendance_records SET check_out_time = ?, work_duration_minutes = ?, sessions = ?,
           status = CASE WHEN status IN ('late', 'half_day') THEN status ELSE 'present' END
         WHERE id = ?`,
        [now, total, JSON.stringify(sessions), existing.id]
      );
      message = `Punched out at ${formatTime(now)} — ${Math.floor(active.duration_minutes / 60)}h ${active.duration_minutes % 60}m this session`;
    }

    const [[record]] = await db.query('SELECT * FROM attendance_records WHERE employee_id = ? AND date = ?', [empId, date]);
    if (record) record.sessions = readSessions(record);
    res.json({ success: true, message, data: record });
  } catch (error) {
    next(error);
  }
}

class EmployeePortalController {
  async resolveEmployeeId(req) {
    return await resolveEmployeeId(req);
  }

  // ─── DASHBOARD AGGREGATION ────────────────────────────────────────────────
  async getDashboard(req, res, next) {
    try {
      const organizationId = req.user?.organization_id || 1;
      const empId = await resolveEmployeeId(req);
      const userId = req.user?.id;
      const today = istDateOf();
      const year = new Date().getFullYear();

      let todayAttendance = null;
      let balances = [];
      let shiftRow = null;
      let holidays = [];
      let announcements = [];
      let payslips = [];
      let pendingLeavesCount = 0;

      if (empId) {
        // 1. Today's attendance
        const [attendance] = await db.query(
          `SELECT * FROM attendance_records WHERE employee_id = ? AND date = ?`,
          [empId, today]
        );
        if (attendance.length > 0) {
          todayAttendance = attendance[0];
          if (typeof todayAttendance.sessions === 'string') {
            try { todayAttendance.sessions = JSON.parse(todayAttendance.sessions); } catch (e) {}
          }
        }

        // 2. Leave balances
        const [balRows] = await db.query(
          `SELECT lb.id, lb.allocated, lb.used, lb.carried_forward,
                  (lb.allocated - lb.used + lb.carried_forward) as remaining,
                  lt.name, lt.color_code
           FROM leave_balances lb
           JOIN leave_types lt ON lb.leave_type_id = lt.id
           WHERE lb.employee_id = ? AND lb.year = ?`,
          [empId, year]
        );
        balances = balRows;

        // 3. Shift (from employee record or work schedule)
        const [shiftRows] = await db.query(
          `SELECT s.id, COALESCE(e.shift_name, s.name, 'General Day Shift') as name,
                  COALESCE(e.shift_start_time, s.start_time, '09:30:00') as start_time,
                  COALESCE(e.shift_end_time, s.end_time, '18:30:00') as end_time,
                  s.break_duration_minutes
           FROM employees e
           LEFT JOIN work_schedules ws ON ws.employee_id = e.id AND ws.organization_id = e.organization_id
           LEFT JOIN shifts s ON ws.shift_id = s.id
           WHERE e.id = ? AND e.organization_id = ?
           LIMIT 1`,
          [empId, organizationId]
        );
        shiftRow = shiftRows.length > 0 ? shiftRows[0] : null;

        // 7. Pending leave requests count
        const [pendingLeaves] = await db.query(
          `SELECT COUNT(*) as count FROM leave_requests WHERE employee_id = ? AND status = 'pending'`,
          [empId]
        );
        pendingLeavesCount = pendingLeaves[0]?.count || 0;
      }

      // 4. Next holiday
      const [hols] = await db.query(
        `SELECT id, name, holiday_date, description, type, location
         FROM holidays
         WHERE organization_id = ? AND holiday_date >= ?
         ORDER BY holiday_date ASC
         LIMIT 1`,
        [organizationId, today]
      );
      holidays = hols;

      // 5. Recent announcements
      const [ann] = await db.query(
        `SELECT a.id, a.title, a.content, a.created_at,
                u.first_name as author_first_name, u.last_name as author_last_name
         FROM announcements a
         LEFT JOIN users u ON a.created_by = u.id
         WHERE a.organization_id = ? AND a.status = 'published'
         ORDER BY a.created_at DESC
         LIMIT 3`,
        [organizationId]
      );
      announcements = ann;

      // 6. Latest payslip
      if (userId) {
        const [pays] = await db.query(
          `SELECT p.id, p.net_pay, p.gross_pay, p.payable_days, r.run_month, r.run_year, p.status, p.breakdown
           FROM payslips p
           JOIN payroll_runs r ON p.payroll_run_id = r.id
           WHERE p.user_id = ? AND p.organization_id = ?
           ORDER BY r.run_year DESC, r.run_month DESC
           LIMIT 1`,
          [userId, organizationId]
        );
        payslips = pays;
      }

      res.json({
        success: true,
        data: {
          todayAttendance,
          leaveBalances: balances,
          shift: shiftRow,
          nextHoliday: holidays.length > 0 ? holidays[0] : null,
          announcements,
          latestPayslip: payslips.length > 0 ? payslips[0] : null,
          pendingLeavesCount
        }
      });
    } catch (error) {
      console.error('[EmployeePortal] getDashboard error:', error);
      next(error);
    }
  }

  // ─── ATTENDANCE ───────────────────────────────────────────────────────────
  async getTodayAttendance(req, res, next) {
    try {
      const empId = await resolveEmployeeId(req);
      if (!empId) {
        return res.json({ success: true, data: null });
      }
      const today = istDateOf();

      const [records] = await db.query(
        `SELECT * FROM attendance_records WHERE employee_id = ? AND date = ?`,
        [empId, today]
      );

      const record = records.length > 0 ? records[0] : null;
      if (record && typeof record.sessions === 'string') {
        try { record.sessions = JSON.parse(record.sessions); } catch (e) {}
      }

      res.json({ success: true, data: record });
    } catch (error) {
      next(error);
    }
  }

  // ─── CHECK IN (Supports Multiple Punch-Ins & Sessions) ────────────────────
  async checkIn(req, res, next) {
    return punch(req, res, next, 'check_in');
  }

  async checkOut(req, res, next) {
    return punch(req, res, next, 'check_out');
  }

  /** Whether this organisation asks for a selfie and GPS on every punch. */
  async getPunchPolicy(req, res, next) {
    try {
      res.json({ success: true, data: await punchVerification.getPolicy(req.user.organization_id) });
    } catch (error) { next(error); }
  }

  async getMyAttendanceHistory(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const { month, year } = req.query;
      const curYear = parseInt(year) || new Date().getFullYear();
      const curMonth = parseInt(month) || (new Date().getMonth() + 1);

      const startDate = `${curYear}-${String(curMonth).padStart(2, '0')}-01`;
      const lastDay = new Date(curYear, curMonth, 0).getDate();
      const endDate = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

      const [records] = await db.query(
        `SELECT * FROM attendance_records 
         WHERE employee_id = ? AND date BETWEEN ? AND ?
         ORDER BY date DESC`,
        [empId, startDate, endDate]
      );

      // Fetch active organization holidays for this month
      const [holidays] = await db.query(
        `SELECT id, name, DATE_FORMAT(holiday_date, '%Y-%m-%d') as holiday_date, type, description 
         FROM holidays 
         WHERE organization_id = ? AND is_active = 1 
           AND holiday_date BETWEEN ? AND ?
         ORDER BY holiday_date ASC`,
        [req.user.organization_id, startDate, endDate]
      );

      // Calculate summary metrics from real records
      let presentCount = 0;
      let absentCount = 0;
      let halfDayCount = 0;
      let lateCount = 0;
      let totalMinutes = 0;

      for (let r of records) {
        if (r.status === 'present' || r.status === 'wfh') presentCount++;
        else if (r.status === 'half_day') halfDayCount++;
        else if (r.status === 'absent') absentCount++;

        if (r.late_minutes > 0) lateCount++;
        totalMinutes += (r.work_duration_minutes || 0);
      }

      const totalHours = (totalMinutes / 60).toFixed(1);
      const daysWorked = presentCount + (halfDayCount * 0.5);
      const avgHours = daysWorked > 0 ? (totalMinutes / daysWorked / 60).toFixed(1) : '0.0';

      const summary = {
        totalDays: lastDay,
        present: presentCount,
        absent: absentCount,
        halfDay: halfDayCount,
        late: lateCount,
        holidays: holidays.length,
        workingHours: parseFloat(totalHours),
        averageHours: parseFloat(avgHours)
      };

      res.json({ success: true, data: { records, holidays, summary } });
    } catch (error) {
      next(error);
    }
  }

  // ─── LEAVE MANAGEMENT ─────────────────────────────────────────────────────
  async getLeaveTypes(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [types] = await db.query(
        `SELECT lt.*, lp.yearly_allowance, lp.max_carry_forward
         FROM leave_types lt
         LEFT JOIN leave_policies lp ON lt.id = lp.leave_type_id
         WHERE lt.organization_id = ?`,
        [organizationId]
      );
      res.json({ success: true, data: types });
    } catch (error) {
      next(error);
    }
  }

  async getMyLeaveBalance(req, res, next) {
    try {
      // Only the signed-in person's own balances; an admin without an employee record has none.
      const empId = await resolveEmployeeId(req);
      const year = new Date().getFullYear();

      if (!empId) {
        return res.json({ success: true, data: [] });
      }

      const [balances] = await db.query(
        `SELECT lb.id, lb.allocated, lb.used, lb.carried_forward,
                (lb.allocated - lb.used + lb.carried_forward) as remaining,
                (lb.allocated - lb.used + lb.carried_forward) as available_days,
                lb.allocated as total_days,
                lb.used as used_days,
                lt.id as leave_type_id, lt.name,
                CASE 
                  WHEN lt.name LIKE '%Casual%' THEN 'CL'
                  WHEN lt.name LIKE '%Sick%' THEN 'SL'
                  WHEN lt.name LIKE '%Earned%' THEN 'EL'
                  ELSE 'LV'
                END as code,
                lt.description, lt.color_code, lt.requires_attachment
         FROM leave_balances lb
         JOIN leave_types lt ON lb.leave_type_id = lt.id
         WHERE lb.employee_id = ? AND lb.year = ?`,
        [empId, year]
      );

      res.json({ success: true, data: balances });
    } catch (error) {
      next(error);
    }
  }

  async getMyLeaves(req, res, next) {
    try {
      let empId = req.user.employee_id;
      const { status, year } = req.query;

      if (!empId) {
        const [emp] = await db.query('SELECT id FROM employees WHERE user_id = ? LIMIT 1', [req.user.id]);
        if (emp.length > 0) {
          empId = emp[0].id;
        } else if (req.user.roles?.some(r => ['ORG_ADMIN', 'HR_ADMIN', 'SUPER_ADMIN', 'MANAGER'].includes(r))) {
          // Admin viewing employee leave portal - fallback to organization leaves with employee details!
          let query = `
            SELECT lr.*, lt.name as leave_type_name, lt.color_code,
                   CONCAT(e.first_name, ' ', COALESCE(e.last_name, '')) as employee_name,
                   e.employee_code,
                   lah.action as review_action, lah.comments as review_comments, lah.action_at as review_date,
                   u.first_name as reviewer_first_name, u.last_name as reviewer_last_name
            FROM leave_requests lr
            JOIN leave_types lt ON lr.leave_type_id = lt.id
            JOIN employees e ON lr.employee_id = e.id
            LEFT JOIN leave_approval_history lah ON lr.id = lah.leave_request_id
            LEFT JOIN users u ON lah.action_by = u.id
            WHERE lr.organization_id = ?
          `;
          const params = [req.user.organization_id];

          if (status && status !== 'all') {
            query += ` AND lr.status = ?`;
            params.push(status);
          }

          if (year) {
            query += ` AND YEAR(lr.start_date) = ?`;
            params.push(year);
          }

          query += ` ORDER BY lr.created_at DESC`;

          const [requests] = await db.query(query, params);
          return res.json({ success: true, data: requests, isAdminPreview: true });
        }
      }

      if (!empId) {
        return res.json({ success: true, data: [] });
      }

      let query = `
        SELECT lr.*, lt.name as leave_type_name, lt.color_code,
               lah.action as review_action, lah.comments as review_comments, lah.action_at as review_date,
               u.first_name as reviewer_first_name, u.last_name as reviewer_last_name
        FROM leave_requests lr
        JOIN leave_types lt ON lr.leave_type_id = lt.id
        LEFT JOIN leave_approval_history lah ON lr.id = lah.leave_request_id
        LEFT JOIN users u ON lah.action_by = u.id
        WHERE lr.employee_id = ?
      `;
      const params = [empId];

      if (status && status !== 'all') {
        query += ` AND lr.status = ?`;
        params.push(status);
      }

      if (year) {
        query += ` AND YEAR(lr.start_date) = ?`;
        params.push(year);
      }

      query += ` ORDER BY lr.created_at DESC`;

      const [requests] = await db.query(query, params);
      res.json({ success: true, data: requests });
    } catch (error) {
      next(error);
    }
  }

  async applyLeave(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const empId = req.user.employee_id;
      if (!empId) {
        return res.status(400).json({ success: false, message: 'Employee profile not linked' });
      }

      const leaveTypeId = req.body.leaveTypeId || req.body.leave_type_id;
      const startDate = req.body.startDate || req.body.start_date;
      const endDate = req.body.endDate || req.body.end_date;
      const duration = req.body.duration || req.body.total_days;
      const durationType = req.body.durationType || req.body.duration_type;
      const reason = req.body.reason;

      let attachmentUrl = null;
      if (req.file) {
        attachmentUrl = `/uploads/documents/${req.file.filename}`;
      }

      let result;
      try {
        result = await leaveService.submitLeaveRequest({
          organizationId, employeeId: empId, userId: req.user.id,
          actorName: `${req.user?.first_name || ''} ${req.user?.last_name || ''}`.trim(),
          leaveTypeId, startDate, endDate, totalDays: duration, durationType, reason, attachmentUrl
        });
      } catch (err) {
        if (err.status) return res.status(err.status).json({ success: false, message: err.message });
        throw err;
      }

      res.status(201).json({
        success: true,
        message: 'Leave request submitted successfully and is pending approval',
        data: { id: result.id, total_days: result.totalDays }
      });
    } catch (error) {
      next(error);
    }
  }

  async cancelLeave(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const { id } = req.params;

      const [requests] = await db.query(
        `SELECT lr.*, e.first_name, e.last_name, e.employee_code, lt.name as leave_type_name
         FROM leave_requests lr
         JOIN employees e ON lr.employee_id = e.id
         LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.id = ? AND lr.employee_id = ?`,
        [id, empId]
      );

      if (requests.length === 0) {
        return res.status(404).json({ success: false, message: 'Leave request not found' });
      }

      if (requests[0].status !== 'pending') {
        return res.status(400).json({ success: false, message: 'Only pending leave requests can be cancelled' });
      }

      await db.query(`UPDATE leave_requests SET status = 'cancelled' WHERE id = ?`, [id]);

      // Notify admins
      try {
        const emp = requests[0];
        const empName = `${emp.first_name} ${emp.last_name || ''}`.trim();
        await notificationService.notifyAdmins(organizationId, {
          title: `Leave Cancelled: ${empName}`,
          message: `${empName} (${emp.employee_code}) cancelled their ${emp.leave_type_name || 'leave'} request (${emp.start_date} to ${emp.end_date}).`,
          type: 'leave_request',
          actionUrl: '/app/leave?tab=requests'
        });
      } catch (notifErr) {
        console.warn('Failed to send cancel leave notification:', notifErr.message);
      }

      res.json({ success: true, message: 'Leave request cancelled successfully' });
    } catch (error) {
      next(error);
    }
  }

  // ─── PAYSLIPS ─────────────────────────────────────────────────────────────
  async getMyPayslips(req, res, next) {
    try {
      const userId = req.user.id;
      const organizationId = req.user.organization_id;
      const { year } = req.query;

      let query = `
        SELECT p.*, r.run_month, r.run_year, r.status as run_status
        FROM payslips p
        JOIN payroll_runs r ON p.payroll_run_id = r.id
        WHERE p.user_id = ? AND p.organization_id = ?
      `;
      const params = [userId, organizationId];

      if (year) {
        query += ` AND r.run_year = ?`;
        params.push(year);
      }

      query += ` ORDER BY r.run_year DESC, r.run_month DESC`;

      const [payslips] = await db.query(query, params);

      // Parse JSON breakdown safely
      const parsed = payslips.map(ps => {
        let breakdown = {};
        try {
          breakdown = typeof ps.breakdown === 'string' ? JSON.parse(ps.breakdown) : (ps.breakdown || {});
        } catch (_) {}
        return {
          ...ps,
          breakdown,
          monthName: new Date(2000, ps.run_month - 1).toLocaleString('en-US', { month: 'long' })
        };
      });

      res.json({ success: true, data: parsed });
    } catch (error) {
      next(error);
    }
  }

  async downloadPayslip(req, res, next) {
    try {
      const userId = req.user.id;
      const organizationId = req.user.organization_id;
      const { id } = req.params;

      const [payslips] = await db.query(
        `SELECT p.*, r.run_month, r.run_year,
                u.first_name, u.last_name, u.email,
                e.employee_code, d.name as department_name, deg.name as designation_name,
                o.name as organization_name
         FROM payslips p
         JOIN payroll_runs r ON p.payroll_run_id = r.id
         JOIN users u ON p.user_id = u.id
         LEFT JOIN employees e ON u.id = e.user_id
         LEFT JOIN departments d ON e.department_id = d.id
         LEFT JOIN designations deg ON e.designation_id = deg.id
         LEFT JOIN organizations o ON p.organization_id = o.id
         WHERE p.id = ? AND p.user_id = ? AND p.organization_id = ?`,
        [id, userId, organizationId]
      );

      if (payslips.length === 0) {
        return res.status(404).json({ success: false, message: 'Payslip not found or unauthorized' });
      }

      const p = payslips[0];
      let breakdown = {};
      try {
        breakdown = typeof p.breakdown === 'string' ? JSON.parse(p.breakdown) : (p.breakdown || {});
      } catch (_) {}

      const monthName = new Date(2000, p.run_month - 1).toLocaleString('en-US', { month: 'long' });

      // Generate PDF
      const doc = new PDFDocument({ margin: 50 });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="Payslip_${monthName}_${p.run_year}.pdf"`);

      doc.pipe(res);

      // Header
      doc.fontSize(20).text(p.organization_name || 'Jatta M Kommerce', { align: 'center' });
      doc.fontSize(14).text(`Payslip for ${monthName} ${p.run_year}`, { align: 'center' });
      doc.moveDown();

      doc.fontSize(10).text(`Employee Code: ${p.employee_code || 'N/A'}`, 50, 130);
      doc.text(`Employee Name: ${p.first_name} ${p.last_name}`, 50, 145);
      doc.text(`Department: ${p.department_name || 'N/A'}`, 50, 160);
      doc.text(`Designation: ${p.designation_name || 'N/A'}`, 50, 175);

      doc.text(`Payable Days: ${p.payable_days}`, 350, 130);
      doc.text(`Payment Status: ${p.status}`, 350, 145);
      doc.moveDown(3);

      doc.fontSize(12).text('Earnings & Deductions Summary', 50, 210, { underline: true });
      doc.moveDown();

      let y = 235;
      doc.fontSize(10);
      doc.text('Gross Pay:', 50, y);
      doc.text(`INR ${parseFloat(p.gross_pay || 0).toLocaleString()}`, 200, y);

      y += 20;
      doc.text('Total Deductions:', 50, y);
      doc.text(`INR ${parseFloat(p.deductions || 0).toLocaleString()}`, 200, y);

      y += 25;
      doc.fontSize(12).text('Net Pay:', 50, y);
      doc.fontSize(12).text(`INR ${parseFloat(p.net_pay || 0).toLocaleString()}`, 200, y);

      doc.moveDown(4);
      doc.fontSize(9).text('This is a system-generated document and does not require a physical signature.', 50, y + 60, { align: 'center', color: '#666' });

      doc.end();
    } catch (error) {
      next(error);
    }
  }

  // ─── DOCUMENTS ────────────────────────────────────────────────────────────
  async getMyDocuments(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;

      const [docs] = await db.query(
        `SELECT id, organization_id, employee_id, title, document_type, file_url, status, created_at
         FROM documents
         WHERE (employee_id = ? OR employee_id IS NULL) AND organization_id = ?
         ORDER BY created_at DESC`,
        [empId, organizationId]
      );

      res.json({ success: true, data: docs });
    } catch (error) {
      next(error);
    }
  }

  async uploadMyDocument(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;
      const { title, documentType } = req.body;

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Please select a document file to upload' });
      }

      const fileUrl = `/uploads/documents/${req.file.filename}`;
      const docTitle = title || req.file.originalname;
      const type = documentType || 'other';

      const [result] = await db.query(
        `INSERT INTO documents (organization_id, employee_id, title, document_type, file_url, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [organizationId, empId, docTitle, type, fileUrl]
      );

      // Notify admins
      try {
        const [empRows] = await db.query('SELECT first_name, last_name, employee_code FROM employees WHERE id = ?', [empId]);
        const empName = empRows.length > 0 ? `${empRows[0].first_name} ${empRows[0].last_name || ''}`.trim() : 'Employee';
        const empCode = empRows.length > 0 ? empRows[0].employee_code : '';
        await notificationService.notifyAdmins(organizationId, {
          title: `Document Uploaded: ${empName}`,
          message: `${empName} (${empCode}) uploaded a new document: "${docTitle}".`,
          type: 'document_upload',
          actionUrl: `/app/employees/${empId}`
        });
      } catch (notifErr) {
        console.warn('Failed to send document upload notification:', notifErr.message);
      }

      res.status(201).json({
        success: true,
        message: 'Document uploaded successfully',
        data: {
          id: result.insertId,
          title: docTitle,
          document_type: type,
          file_url: fileUrl,
          status: 'active'
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async downloadMyDocument(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;
      const { id } = req.params;

      const [docs] = await db.query(
        `SELECT * FROM documents 
         WHERE id = ? AND organization_id = ? AND (employee_id = ? OR employee_id IS NULL)`,
        [id, organizationId, empId]
      );

      if (docs.length === 0) {
        return res.status(404).json({ success: false, message: 'Document not found or access denied' });
      }

      const doc = docs[0];
      const filePath = require('../config/paths').uploadPathFromUrl(doc.file_url);

      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, message: 'File not found on server' });
      }

      res.download(filePath, doc.title + path.extname(doc.file_url));
    } catch (error) {
      next(error);
    }
  }

  // ─── PROFILE ──────────────────────────────────────────────────────────────
  async getMyProfile(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;

      if (!empId) {
        return res.status(404).json({ success: false, message: 'Employee profile not found' });
      }

      const [employees] = await db.query(
        `SELECT e.*,
                d.name as department_name,
                deg.name as designation_name,
                CONCAT(m.first_name, ' ', m.last_name) as manager_name
         FROM employees e
         LEFT JOIN departments d ON e.department_id = d.id
         LEFT JOIN designations deg ON e.designation_id = deg.id
         LEFT JOIN employee_managers em ON e.id = em.employee_id AND em.is_primary = TRUE
         LEFT JOIN employees m ON em.manager_id = m.id
         WHERE e.id = ?`,
        [empId]
      );

      if (employees.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee profile not found' });
      }

      const emp = employees[0];
      res.json({ success: true, data: emp });
    } catch (error) {
      next(error);
    }
  }

  async updateMyProfile(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;

      // Only allow employee-editable fields
      const {
        phone,
        current_address,
        permanent_address,
        emergency_contact_name,
        emergency_contact_phone,
        emergency_contact_relationship,
        emergency_contact_2_name,
        emergency_contact_2_phone,
        emergency_contact_2_relationship,
        nominee_name,
        nominee_relationship,
        nominee_dob,
        pan_number,
        aadhaar_number,
        passport_number,
        blood_group,
        marital_status,
        bank_name,
        account_number,
        ifsc_code,
        uan_number
      } = req.body;

      if (!empId) {
        return res.status(404).json({ success: false, message: 'No employee profile is linked to your account.' });
      }

      // Salary and identity details: an employee may fill them in when empty, but changing an existing
      // value goes through HR, so a stolen login cannot redirect salary.
      const [[current]] = await db.query(
        'SELECT bank_name, account_number, ifsc_code, pan_number, aadhaar_number, uan_number FROM employees WHERE id = ? AND organization_id = ?',
        [empId, organizationId]
      );
      if (!current) {
        return res.status(404).json({ success: false, message: 'Employee profile not found.' });
      }
      const norm = (v) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
      const LOCKED = { bank_name: 'bank name', account_number: 'bank account number', ifsc_code: 'IFSC code', pan_number: 'PAN', aadhaar_number: 'Aadhaar number', uan_number: 'UAN' };
      const blocked = Object.keys(LOCKED).filter(k => req.body[k] && current[k] && norm(req.body[k]) !== norm(current[k]));
      if (blocked.length) {
        return res.status(403).json({
          success: false,
          message: `To change your ${blocked.map(k => LOCKED[k]).join(', ')}, please ask HR. These details affect salary and are changed only by HR.`
        });
      }

      await db.query(
        `UPDATE employees SET
           phone = COALESCE(?, phone),
           current_address = COALESCE(?, current_address),
           permanent_address = COALESCE(?, permanent_address),
           emergency_contact_name = COALESCE(?, emergency_contact_name),
           emergency_contact_phone = COALESCE(?, emergency_contact_phone),
           emergency_contact_relationship = COALESCE(?, emergency_contact_relationship),
           emergency_contact_2_name = COALESCE(?, emergency_contact_2_name),
           emergency_contact_2_phone = COALESCE(?, emergency_contact_2_phone),
           emergency_contact_2_relationship = COALESCE(?, emergency_contact_2_relationship),
           nominee_name = COALESCE(?, nominee_name),
           nominee_relationship = COALESCE(?, nominee_relationship),
           nominee_dob = COALESCE(?, nominee_dob),
           pan_number = COALESCE(?, pan_number),
           aadhaar_number = COALESCE(?, aadhaar_number),
           passport_number = COALESCE(?, passport_number),
           blood_group = COALESCE(?, blood_group),
           marital_status = COALESCE(?, marital_status),
           bank_name = COALESCE(?, bank_name),
           account_number = COALESCE(?, account_number),
           ifsc_code = COALESCE(?, ifsc_code),
           uan_number = COALESCE(?, uan_number)
         WHERE id = ? AND organization_id = ?`,
        [
          phone || null,
          current_address || null,
          permanent_address || null,
          emergency_contact_name || null,
          emergency_contact_phone || null,
          emergency_contact_relationship || null,
          emergency_contact_2_name || null,
          emergency_contact_2_phone || null,
          emergency_contact_2_relationship || null,
          nominee_name || null,
          nominee_relationship || null,
          nominee_dob || null,
          pan_number ? pan_number.trim().toUpperCase() : null,
          aadhaar_number ? aadhaar_number.trim() : null,
          passport_number ? passport_number.trim().toUpperCase() : null,
          blood_group || null,
          marital_status || null,
          bank_name || null,
          account_number || null,
          ifsc_code ? ifsc_code.trim().toUpperCase() : null,
          uan_number || null,
          empId,
          organizationId
        ]
      );

      const [updated] = await db.query(
        `SELECT e.*, d.name as department_name, deg.name as designation_name
         FROM employees e
         LEFT JOIN departments d ON e.department_id = d.id
         LEFT JOIN designations deg ON e.designation_id = deg.id
         WHERE e.id = ? AND e.organization_id = ?`,
        [empId, organizationId]
      );

      // Notify admins
      try {
        const emp = updated[0] || {};
        const empName = `${emp.first_name || 'Employee'} ${emp.last_name || ''}`.trim();
        await notificationService.notifyAdmins(organizationId, {
          title: `Profile Updated: ${empName}`,
          message: `${empName} (${emp.employee_code || ''}) updated their profile details${emergency_contact_name ? ` (Emergency Contact: ${emergency_contact_name})` : ''}.`,
          type: 'profile_update',
          actionUrl: `/app/employees/${empId}`
        });
      } catch (notifErr) {
        console.warn('Failed to send profile update notification:', notifErr.message);
      }

      // Log activity
      try {
        const activityLogService = require('../services/activityLogService');
        const emp = updated[0] || {};
        const empName = `${emp.first_name || 'Employee'} ${emp.last_name || ''}`.trim();
        await activityLogService.logActivity({
          organizationId,
          userId: req.user.id,
          actorId: req.user.id,
          actorName: empName,
          action: 'PROFILE_UPDATED',
          entityType: 'employee',
          entityId: empId,
          details: { fields: Object.keys(req.body).filter(k => req.body[k] !== undefined) }
        });
      } catch (actErr) {
        console.warn('Failed to log profile activity:', actErr.message);
      }

      res.json({ success: true, message: 'Profile updated successfully', data: updated[0] });
    } catch (error) {
      next(error);
    }
  }

  async uploadMyPhoto(req, res, next) {
    try {
      const empId = req.user.employee_id;
      const organizationId = req.user.organization_id;

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No photo provided' });
      }

      const photoUrl = `/uploads/photos/${req.file.filename}`;
      await db.query(
        `UPDATE employees SET profile_image_url = ? WHERE id = ? AND organization_id = ?`,
        [photoUrl, empId, organizationId]
      );

      res.json({ success: true, message: 'Photo uploaded successfully', data: { url: photoUrl } });
    } catch (error) {
      next(error);
    }
  }

  // ─── ANNOUNCEMENTS ────────────────────────────────────────────────────────
  async getAnnouncements(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [announcements] = await db.query(
        `SELECT a.*, u.first_name as author_first_name, u.last_name as author_last_name
         FROM announcements a
         LEFT JOIN users u ON a.created_by = u.id
         WHERE a.organization_id = ? AND a.status = 'published'
         ORDER BY a.created_at DESC`,
        [organizationId]
      );
      res.json({ success: true, data: announcements });
    } catch (error) {
      next(error);
    }
  }

  // ─── NOTIFICATIONS ────────────────────────────────────────────────────────
  async getMyNotifications(req, res, next) {
    try {
      // Each notification is addressed to one user; everyone (admin or employee) sees only their own.
      const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
      const [notifications] = await db.query(
        `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
        [req.user.id, limit]
      );
      const [[{ unread }]] = await db.query(
        'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0',
        [req.user.id]
      );
      res.json({ success: true, data: notifications, unread_count: Number(unread) || 0 });
    } catch (error) {
      next(error);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const userId = req.user.id;
      const { id } = req.params;

      await db.query(
        `UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?`,
        [id, userId]
      );

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  async markAllNotificationsRead(req, res, next) {
    try {
      const userId = req.user.id;
      await db.query(`UPDATE notifications SET is_read = TRUE WHERE user_id = ?`, [userId]);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  // ─── DIRECTORY ────────────────────────────────────────────────────────────
  async getDirectory(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { search, department } = req.query;

      let query = `
        SELECT e.id, e.employee_code, e.first_name, e.last_name, e.email, e.phone,
               e.profile_image_url, e.office_city as location,
               d.name as department_name, deg.name as designation_name
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        WHERE e.organization_id = ? AND e.status = 'active'
      `;
      const params = [organizationId];

      if (department && department !== 'all') {
        query += ` AND d.name = ?`;
        params.push(department);
      }

      if (search) {
        query += ` AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.email LIKE ? OR deg.name LIKE ? OR d.name LIKE ?)`;
        const term = `%${search}%`;
        params.push(term, term, term, term, term);
      }

      query += ` ORDER BY e.first_name ASC`;

      const [employees] = await db.query(query, params);
      res.json({ success: true, data: employees });
    } catch (error) {
      next(error);
    }
  }

  // ─── SETTINGS ─────────────────────────────────────────────────────────────
  async changePassword(req, res, next) {
    try {
      const userId = req.user.id;
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ success: false, message: 'Current and new password are required' });
      }

      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return res.status(400).json({ success: false, message: 'New password must be at least 8 characters and include a letter and a number' });
      }
      if (newPassword === currentPassword) {
        return res.status(400).json({ success: false, message: 'Choose a new password that is different from the current one' });
      }

      const [users] = await db.query(`SELECT password_hash FROM users WHERE id = ?`, [userId]);
      if (users.length === 0) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      const isMatch = await bcrypt.compare(currentPassword, users[0].password_hash);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Current password is incorrect' });
      }

      const newHash = await bcrypt.hash(newPassword, 10);
      await db.query(`UPDATE users SET password_hash = ? WHERE id = ?`, [newHash, userId]);
      await passwordVault.record(db, userId, newPassword, { temporary: false });
      invalidateAuthCache(userId);

      res.json({ success: true, message: 'Password changed successfully' });
    } catch (error) {
      next(error);
    }
  }

  // ─── SHIFTS & HOLIDAYS ────────────────────────────────────────────────────
  async getMyShift(req, res, next) {
    try {
      const empId = await resolveEmployeeId(req);
      const organizationId = req.user.organization_id;

      let shiftData = null;
      if (empId) {
        const [shifts] = await db.query(
          `SELECT s.* 
           FROM work_schedules ws
           JOIN shifts s ON ws.shift_id = s.id
           WHERE ws.employee_id = ? AND ws.organization_id = ?
           LIMIT 1`,
          [empId, organizationId]
        );
        if (shifts.length > 0) {
          shiftData = shifts[0];
        } else {
          const [empRows] = await db.query(
            `SELECT shift_name, shift_start_time, shift_end_time FROM employees WHERE id = ?`,
            [empId]
          );
          if (empRows.length > 0 && (empRows[0].shift_name || empRows[0].shift_start_time)) {
            shiftData = {
              name: empRows[0].shift_name || 'General Day Shift',
              start_time: empRows[0].shift_start_time || '09:30:00',
              end_time: empRows[0].shift_end_time || '18:30:00'
            };
          }
        }
      }

      if (!shiftData) {
        shiftData = {
          name: 'General Day Shift',
          start_time: '09:30:00',
          end_time: '18:30:00'
        };
      }

      res.json({ success: true, data: shiftData });
    } catch (error) {
      next(error);
    }
  }

  async getHolidays(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { year, month } = req.query;

      let query = `
        SELECT id, name, DATE_FORMAT(holiday_date, '%Y-%m-%d') as holiday_date, description, type, location, is_active
        FROM holidays
        WHERE organization_id = ? AND is_active = TRUE
      `;
      const params = [organizationId];

      if (year) {
        query += ` AND YEAR(holiday_date) = ?`;
        params.push(year);
      }
      if (month) {
        query += ` AND MONTH(holiday_date) = ?`;
        params.push(month);
      }

      query += ` ORDER BY holiday_date ASC`;

      const [holidays] = await db.query(query, params);

      res.json({ success: true, data: holidays });
    } catch (error) {
      next(error);
    }
  }

  // ─── TEAM TEXT CHAT (WORKING-HOURS COORDINATION) ──────────────────────────
  async getChatMessages(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { channel = 'general' } = req.query;
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);

      // The newest messages, returned oldest-first for display.
      const [messages] = await db.query(
        `SELECT m.id, m.organization_id, m.user_id, m.employee_id,
                m.sender_name, m.sender_role, m.sender_avatar,
                m.message, m.channel, m.created_at,
                u.email as sender_email
         FROM team_chat_messages m
         LEFT JOIN users u ON m.user_id = u.id
         WHERE m.organization_id = ? AND m.channel = ?
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ?`,
        [organizationId, channel, limit]
      );

      res.json({ success: true, data: messages.reverse() });
    } catch (error) {
      next(error);
    }
  }

  async sendChatMessage(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const userId = req.user.id;
      const empId = await resolveEmployeeId(req);
      const { message, channel = 'general' } = req.body;

      if (!message || !message.trim()) {
        return res.status(400).json({ success: false, message: 'Message text cannot be empty' });
      }

      // Resolve sender name and role
      const [userRows] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [userId]);
      let [empRows] = empId ? await db.query('SELECT first_name, last_name, profile_image_url FROM employees WHERE id = ?', [empId]) : [[]];

      const u = userRows[0] || {};
      const emp = empRows[0] || {};
      const senderName = `${emp.first_name || u.first_name || 'Team'} ${emp.last_name || u.last_name || 'Member'}`.trim();
      const senderRole = req.user.roles?.includes('ORG_ADMIN') || req.user.roles?.includes('SUPER_ADMIN')
        ? 'ADMIN'
        : (req.user.roles?.includes('HR_ADMIN') ? 'HR' : 'EMPLOYEE');
      const senderAvatar = emp.profile_image_url || null;

      const [result] = await db.query(
        `INSERT INTO team_chat_messages (organization_id, user_id, employee_id, sender_name, sender_role, sender_avatar, message, channel)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [organizationId, userId, empId || null, senderName, senderRole, senderAvatar, message.trim(), channel]
      );

      const [inserted] = await db.query('SELECT * FROM team_chat_messages WHERE id = ?', [result.insertId]);

      res.status(201).json({ success: true, data: inserted[0] });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new EmployeePortalController();
