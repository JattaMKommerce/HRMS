const db = require('../config/db');
const { monthOrder } = require('../utils/payrollMonth');
const { payslipLines, amountInWords } = require('../utils/payslipLines');
const notificationService = require('../services/notificationService');
const lifecycleService = require('../services/lifecycleService');
const adjustmentService = require('../services/payrollAdjustmentService');
const statutory = require('../services/statutoryPayService');

/**
 * What payroll works out for one month: salary, loss of pay, PF and approved adjustments per employee.
 * Used by the preview and by the run itself, so the saved figures never depend on the browser.
 */
async function computePayroll(organizationId, month, year) {
  await lifecycleService.applyDue(organizationId); // salary revisions that have taken effect
  const adjustmentsFor = await adjustmentService.approvedFor(organizationId, month, year);
  // Check company-level PF setting
  const [orgRows] = await db.query(
    'SELECT is_pf_enabled FROM organizations WHERE id = ?',
    [organizationId]
  );
  const isCompanyPfEnabled = orgRows.length > 0 && orgRows[0].is_pf_enabled !== null && orgRows[0].is_pf_enabled !== undefined
    ? Boolean(orgRows[0].is_pf_enabled)
    : true;

  // 1. Fetch all active employees, their salaries and monthly paid leave quota
  const query = `
    SELECT 
      u.id as user_id, u.first_name, u.last_name, e.id as employee_db_id, e.employee_code as employee_id, d.name as department, deg.name as designation,
      e.uan_number, e.pf_percentage, e.esi_percentage, e.pf_applicable,
      COALESCE(NULLIF(e.gross_salary, 0), NULLIF(es.ctc / 12, 0), es.ctc, 0) as gross_salary,
      COALESCE(NULLIF(e.basic_salary, 0), es.base_salary, 0) as base_salary,
      COALESCE(e.deductions, 0) as other_deductions,
      COALESCE(e.monthly_paid_leaves, 1) as monthly_paid_leaves,
      COALESCE(es.bank_verification_status, 'Verified') as bank_verification_status
    FROM users u
    LEFT JOIN employees e ON u.id = e.user_id
    LEFT JOIN departments d ON e.department_id = d.id
    LEFT JOIN designations deg ON e.designation_id = deg.id
    LEFT JOIN employee_salaries es ON u.id = es.user_id
    WHERE u.organization_id = ? AND u.status = 'active'
  `;
  const [employees] = await db.query(query, [organizationId]);

  // 2. Map month string to number to calculate days
  const monthMap = {
    'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5,
    'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11
  };
  const monthIndex = monthMap[month];
  if (monthIndex === undefined) {
    throw Object.assign(new Error('Invalid month'), { status: 400 });
  }

  const totalDaysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const targetMonthNum = monthIndex + 1;

  // 3. Fetch approved leaves for all employees for this month
  // Note: leave_requests has employee_id only (no user_id column)
  const [leaveRows] = await db.query(`
    SELECT lr.employee_id, SUM(lr.total_days) as total_leaves
    FROM leave_requests lr
    WHERE lr.organization_id = ? 
      AND lr.status = 'approved'
      AND MONTH(lr.start_date) = ? AND YEAR(lr.start_date) = ?
    GROUP BY lr.employee_id
  `, [organizationId, targetMonthNum, year]);

  const leaveMap = {};
  leaveRows.forEach(l => {
    if (l.employee_id) leaveMap[`emp_${l.employee_id}`] = parseFloat(l.total_leaves) || 0;
  });

  // 4. Fetch absent marks from attendance_records for this month
  const [absentRows] = await db.query(`
    SELECT employee_id, COUNT(*) as absent_count
    FROM attendance_records
    WHERE organization_id = ?
      AND status = 'absent'
      AND MONTH(date) = ? AND YEAR(date) = ?
    GROUP BY employee_id
  `, [organizationId, targetMonthNum, year]);

  const attendanceAbsentMap = {};
  absentRows.forEach(a => {
    attendanceAbsentMap[a.employee_id] = parseInt(a.absent_count, 10) || 0;
  });

  // ESI, professional tax and overtime, each only when it is switched on in Payroll settings
  const rules = await statutory.rulesFor(organizationId);
  const overtimeMinutes = rules.overtime ? await statutory.overtimeMinutes(organizationId, targetMonthNum, year, rules) : {};

  // 5. Calculate salary, company 1-paid-leave quota, and excess absence LOP deduction
  const previewData = employees.map(emp => {
    const monthlyGross = parseFloat(emp.gross_salary) || 0;
    const perDayGross = totalDaysInMonth > 0 ? (monthlyGross / totalDaysInMonth) : 0;
    
    // Sum total absence days from attendance records and approved leaves
    const leavesTaken = leaveMap[`emp_${emp.employee_db_id}`] || leaveMap[`user_${emp.user_id}`] || 0;
    const attendanceAbsents = attendanceAbsentMap[emp.employee_db_id] || 0;
    // Total time-off is the combined or maximum of recorded absences
    const totalAbsenceDays = Math.max(leavesTaken, attendanceAbsents);

    // Company policy: 1 Paid Leave allowed per month (default 1)
    const paidQuota = emp.monthly_paid_leaves !== null ? parseInt(emp.monthly_paid_leaves, 10) : 1;
    
    let paidLeavesUsed = 0;
    let unpaidDays = 0;
    
    if (totalAbsenceDays <= paidQuota) {
      paidLeavesUsed = totalAbsenceDays;
      unpaidDays = 0;
    } else {
      paidLeavesUsed = paidQuota;
      unpaidDays = totalAbsenceDays - paidQuota;
    }

    const payableDays = Math.max(0, totalDaysInMonth - unpaidDays);
    
    // Loss of Pay (LOP) amount for unpaid days
    const lopAmount = Math.round(unpaidDays * perDayGross);

    // Provident Fund (PF) calculation following EPFO / Indian compliance rules
    // Base wage: basic salary (or 50% of monthly gross if not specified)
    const basicWage = (parseFloat(emp.base_salary) > 0) ? parseFloat(emp.base_salary) : Math.round(monthlyGross * 0.50);
    // Statutory wage ceiling for PF: ₹15,000 / month
    const pfWageBase = Math.min(basicWage, 15000);
    const pfRate = (parseFloat(emp.pf_percentage) > 0 ? parseFloat(emp.pf_percentage) : 12) / 100;

    const isEmployeePfApplicable = emp.pf_applicable !== 0 && emp.pf_applicable !== false && emp.pf_applicable !== null;
    const isPfActive = isCompanyPfEnabled && isEmployeePfApplicable;
    
    let pfDeduction = 0;
    let employerPf = 0;
    let eps = 0;
    let epf = 0;

    if (isPfActive && monthlyGross > 0) {
      // Employee PF contribution (12% of pfWageBase or custom rate)
      pfDeduction = Math.round(pfWageBase * pfRate);
      // Employer PF contribution (12% total: 8.33% EPS capped at ₹1,250 + 3.67% EPF)
      eps = Math.min(1250, Math.round(pfWageBase * 0.0833));
      employerPf = Math.round(pfWageBase * 0.12);
      epf = employerPf - eps;
    }

    const otherDeductions = parseFloat(emp.other_deductions) || 0;
    const approved = adjustmentsFor[emp.employee_db_id] || [];
    const adjustments = [...approved, ...statutory.linesFor(rules, {
      gross: monthlyGross, lossOfPay: lopAmount, daysInMonth: totalDaysInMonth,
      // Overtime HR has already added for this month is not paid a second time
      minutes: approved.some(a => a.type === 'Overtime') ? 0 : overtimeMinutes[emp.employee_db_id]
    })];
    const sum = kind => adjustments.filter(a => a.kind === kind).reduce((t, a) => t + a.amount, 0);
    const grossPay = monthlyGross + sum('earning');
    const totalDeductions = lopAmount + pfDeduction + otherDeductions + sum('deduction');
    const netPay = Math.max(0, Math.round(grossPay - totalDeductions));

    return {
      user_id: emp.user_id,
      name: `${emp.first_name} ${emp.last_name}`,
      employeeId: emp.employee_id,
      employeeDbId: emp.employee_db_id,
      department: emp.department,
      designation: emp.designation,
      bankStatus: emp.bank_verification_status,
      monthlyGross: monthlyGross,
      grossPay,
      payableDays: payableDays,
      unpaidDays: unpaidDays,
      paidLeavesAllowed: paidQuota,
      paidLeavesUsed: paidLeavesUsed,
      absentDays: totalAbsenceDays,
      deductions: totalDeductions,
      netPay: netPay,
      breakdown: {
        basic: basicWage,
        hra: Math.round(monthlyGross * 0.4 > 0 ? monthlyGross * 0.4 : monthlyGross * 0.2),
        lop: lopAmount,
        pf: pfDeduction,
        employer_pf: employerPf,
        eps: eps,
        epf: epf,
        uan: isPfActive ? (emp.uan_number || null) : null,
        pf_applicable: isPfActive,
        is_pf_enabled: isPfActive,
        other: otherDeductions,
        adjustments,
        paidLeaveCoveredDays: paidLeavesUsed,
        unpaidDeductedDays: unpaidDays,
        dailyRate: Math.round(perDayGross)
      },
      status: emp.bank_verification_status === 'Verified' ? 'Ready' : 'Review'
    };
  });
  return { totalDaysInMonth, is_pf_enabled: isCompanyPfEnabled, employees: previewData };
}

/** A run is Paid once every payslip in it is paid. */
async function syncRunStatus(runId) {
  await db.query(
    `UPDATE payroll_runs SET status = IF((SELECT COUNT(*) FROM payslips WHERE payroll_run_id = ? AND status <> 'Paid') = 0, 'Paid', 'Processed') WHERE id = ?`,
    [runId, runId]);
}

async function tellPaid(slips) {
  for (const s of slips) {
    await notificationService.notifyUser(s.user_id, {
      title: `Your ${s.run_month} ${s.run_year} salary has been paid`,
      message: `Net pay of ₹${Number(s.net_pay).toLocaleString('en-IN')} has been marked as paid. Your payslip is under My Payslips.`,
      type: 'salary_paid', actionUrl: '/app/employee/payslips'
    });
  }
}

class PayrollController {
  // 1. Employee Salary Management
  async getEmployeeSalaries(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      
      const query = `
        SELECT 
          u.id as user_id, u.first_name, u.last_name, e.employee_code as employee_id, d.name as department, deg.name as designation,
          COALESCE(NULLIF(e.gross_salary * 12, 0), es.ctc, 0) as ctc, COALESCE(NULLIF(e.basic_salary, 0), es.base_salary, 0) as base_salary,
          COALESCE(NULLIF(e.bank_name, ''), es.bank_name) as bank_name, COALESCE(NULLIF(e.account_number, ''), es.account_no) as account_no, COALESCE(NULLIF(e.ifsc_code, ''), es.ifsc_code) as ifsc_code, COALESCE(es.bank_verification_status, 'Pending') as bank_verification_status
        FROM users u
        JOIN employees e ON u.id = e.user_id AND e.deleted_at IS NULL
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        LEFT JOIN employee_salaries es ON u.id = es.user_id
        WHERE u.organization_id = ? AND u.status = 'active'
      `;
      const [salaries] = await db.query(query, [organizationId]);
      
      res.status(200).json({
        success: true,
        data: salaries
      });
    } catch (error) {
      next(error);
    }
  }

  async updateEmployeeSalary(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { user_id, ctc, base_salary, bank_name, account_no, ifsc_code, bank_verification_status } = req.body;

      if ([ctc, base_salary].some(v => v && !(Number(v) >= 0 && Number(v) <= 99999999))) {
        return res.status(400).json({ success: false, message: 'Enter the salary as a valid amount' });
      }

      if (!user_id) {
        return res.status(400).json({ success: false, message: 'User ID is required' });
      }

      // Check if user belongs to org
      const [user] = await db.query(`SELECT id FROM users WHERE id = ? AND organization_id = ?`, [user_id, organizationId]);
      if (user.length === 0) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      // Upsert
      await db.query(`
        INSERT INTO employee_salaries (user_id, organization_id, ctc, base_salary, bank_name, account_no, ifsc_code, bank_verification_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          ctc = VALUES(ctc),
          base_salary = VALUES(base_salary),
          bank_name = VALUES(bank_name),
          account_no = VALUES(account_no),
          ifsc_code = VALUES(ifsc_code),
          bank_verification_status = VALUES(bank_verification_status)
      `, [user_id, organizationId, ctc || 0, base_salary || 0, bank_name || '', account_no || '', ifsc_code || '', bank_verification_status || 'Pending']);

      // Payroll pays from the employee's record, so the same figures go there.
      await db.query(
        `UPDATE employees SET gross_salary = COALESCE(?, gross_salary), basic_salary = COALESCE(?, basic_salary),
           bank_name = COALESCE(NULLIF(?, ''), bank_name), account_number = COALESCE(NULLIF(?, ''), account_number), ifsc_code = COALESCE(NULLIF(?, ''), ifsc_code)
          WHERE user_id = ? AND organization_id = ?`,
        [Number(ctc) > 0 ? Math.round(Number(ctc) / 12 * 100) / 100 : null, Number(base_salary) > 0 ? Number(base_salary) : null,
          bank_name || '', account_no || '', ifsc_code || '', user_id, organizationId]);

      // Notify employee of compensation / bank verification update
      try {
        const notificationService = require('../services/notificationService');
        await notificationService.notifyUser(user_id, {
          title: 'Your salary details were updated',
          message: 'HR has updated your salary structure and bank details. You can review them under My Profile. Please contact HR if anything looks incorrect.',
          type: 'salary_update',
          actionUrl: '/app/employee/payslips'
        });
      } catch (notifErr) {
        console.warn('[PayrollController] Failed to notify user of salary update:', notifErr.message);
      }

      res.status(200).json({
        success: true,
        message: 'Employee salary updated successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  // 2. Payroll Runs
  async getPayrollRuns(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [runs] = await db.query(`
        SELECT r.*, u.first_name as processed_by_first, u.last_name as processed_by_last
        FROM payroll_runs r
        LEFT JOIN users u ON r.processed_by = u.id
        WHERE r.organization_id = ?
        ORDER BY r.run_year DESC, ${monthOrder('r.run_month')} DESC
      `, [organizationId]);
      
      res.status(200).json({
        success: true,
        data: runs
      });
    } catch (error) {
      next(error);
    }
  }

  // Preview: the same calculation as the run, without saving anything
  async previewPayrollRun(req, res, next) {
    try {
      const { month, year } = req.query; // month is a name, e.g. "September"
      if (!month || !year) {
        return res.status(400).json({ success: false, message: 'Month and Year are required' });
      }
      const result = await computePayroll(req.user.organization_id, month, year);
      res.status(200).json({ success: true, data: { month, year, ...result } });
    } catch (error) {
      next(error);
    }
  }

  /** The Payroll screen: every employee's figures and payment status for a month, plus earlier runs. */
  async getOverview(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { month, year } = req.query;
      const result = await computePayroll(organizationId, month, year);
      const [runs] = await db.query(
        `SELECT id, run_month, run_year, status, total_gross, total_net, created_at, updated_at FROM payroll_runs r
          WHERE organization_id = ? ORDER BY run_year DESC, ${monthOrder('run_month')} DESC LIMIT 12`, [organizationId]);
      const [[run]] = await db.query('SELECT * FROM payroll_runs WHERE organization_id = ? AND run_month = ? AND run_year = ?', [organizationId, month, year]);
      const [slips] = run ? await db.query('SELECT * FROM payslips WHERE payroll_run_id = ?', [run.id]) : [[]];
      const slipOf = new Map(slips.map(p => [p.user_id, p]));
      const [people] = await db.query('SELECT id, email, employment_type, profile_image_url FROM employees WHERE organization_id = ?', [organizationId]);
      const personOf = new Map(people.map(p => [p.id, p]));
      const employees = result.employees.map(e => {
        const slip = slipOf.get(e.user_id);
        const person = personOf.get(e.employeeDbId) || {};
        const saved = slip && (typeof slip.breakdown === 'string' ? JSON.parse(slip.breakdown || '{}') : slip.breakdown);
        const adjustments = (slip ? saved?.adjustments : e.breakdown.adjustments) || [];
        const extra = adjustments.filter(a => a.kind === 'earning');
        const total = (rows) => rows.reduce((t, a) => t + Number(a.amount), 0);
        const incentives = total(extra.filter(a => a.type === 'Incentive'));
        const gross = slip ? Number(slip.gross_pay) : e.grossPay;
        return {
          user_id: e.user_id, employee_id: e.employeeDbId, code: e.employeeId, name: e.name, email: person.email, photo: person.profile_image_url,
          position: e.designation || e.department || '', type: person.employment_type, payslip_id: slip?.id || null,
          salary: gross - total(extra), incentives, bonus: total(extra) - incentives,
          deductions: slip ? Number(slip.deductions) : e.deductions, net: slip ? Number(slip.net_pay) : e.netPay,
          status: slip ? (slip.status === 'Paid' ? 'Paid' : 'Payment pending') : gross > 0 ? 'Not processed' : 'No salary set'
        };
      });
      res.json({ success: true, data: { month, year: Number(year), run: run || null, runs: runs.reverse(), employees } });
    } catch (error) {
      next(error);
    }
  }

  // Record that salaries were paid: one payslip, or every payslip of a run
  async setPayslipStatus(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { status } = req.body;
      if (!['Pending', 'Paid'].includes(status)) return res.status(400).json({ success: false, message: 'Status must be Pending or Paid' });
      const [[slip]] = await db.query(
        'SELECT p.id, p.user_id, p.status, p.net_pay, p.payroll_run_id, r.run_month, r.run_year FROM payslips p JOIN payroll_runs r ON r.id = p.payroll_run_id WHERE p.id = ? AND p.organization_id = ?',
        [req.params.id, organizationId]);
      if (!slip) return res.status(404).json({ success: false, message: 'Payslip not found' });
      if (slip.status !== status) {
        await db.query('UPDATE payslips SET status = ? WHERE id = ?', [status, slip.id]);
        await syncRunStatus(slip.payroll_run_id);
        if (status === 'Paid') await tellPaid([slip]);
      }
      res.json({ success: true, message: status === 'Paid' ? 'Marked as paid' : 'Marked as payment pending' });
    } catch (error) {
      next(error);
    }
  }

  async markRunPaid(req, res, next) {
    try {
      const [slips] = await db.query(
        `SELECT p.id, p.user_id, p.net_pay, r.run_month, r.run_year FROM payslips p JOIN payroll_runs r ON r.id = p.payroll_run_id
          WHERE p.payroll_run_id = ? AND p.organization_id = ? AND p.status <> 'Paid'`, [req.params.id, req.user.organization_id]);
      if (!slips.length) return res.status(409).json({ success: false, message: 'There are no unpaid payslips in this payroll run' });
      await db.query("UPDATE payslips SET status = 'Paid' WHERE id IN (?)", [slips.map(s => s.id)]);
      await syncRunStatus(req.params.id);
      await tellPaid(slips);
      res.json({ success: true, message: `${slips.length} ${slips.length === 1 ? 'salary' : 'salaries'} marked as paid` });
    } catch (error) {
      next(error);
    }
  }

  // Bonuses, incentives and other one-off amounts
  async getAdjustments(req, res, next) {
    try { res.json({ success: true, data: await adjustmentService.list(req.user.organization_id, { type: req.query.type }) }); } catch (error) { next(error); }
  }

  async createAdjustment(req, res, next) {
    try { res.status(201).json({ success: true, data: await adjustmentService.create(req.user.organization_id, req.body, req.user.id) }); } catch (error) { next(error); }
  }

  async updateAdjustment(req, res, next) {
    try { res.json({ success: true, data: await adjustmentService.edit(req.user.organization_id, req.params.id, req.body) }); } catch (error) { next(error); }
  }

  async reviewAdjustment(req, res, next) {
    try { res.json({ success: true, data: await adjustmentService.review(req.user.organization_id, req.params.id, req.body.status, req.user.id) }); } catch (error) { next(error); }
  }

  async deleteAdjustment(req, res, next) {
    try { await adjustmentService.remove(req.user.organization_id, req.params.id); res.json({ success: true, message: 'Adjustment deleted' }); } catch (error) { next(error); }
  }

  async processPayrollRun(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { month, year } = req.body;

      if (!month || !year || !Array.isArray(req.body.employees)) {
        return res.status(400).json({ success: false, message: 'Invalid data' });
      }

      // Check if already processed
      const [existingRun] = await db.query(`
        SELECT id, status FROM payroll_runs 
        WHERE organization_id = ? AND run_month = ? AND run_year = ?
      `, [organizationId, month, year]);

      if (existingRun.length > 0 && existingRun[0].status !== 'Draft') {
        return res.status(400).json({ success: false, message: 'Payroll for this month is already processed' });
      }

      // The browser only says who is included; the figures are worked out here.
      const chosen = new Set(req.body.employees.map(e => Number(e.user_id)));
      const { employees: everyone } = await computePayroll(organizationId, month, year);
      const included = everyone.filter(e => chosen.has(e.user_id));
      const employees = included.filter(e => e.grossPay > 0);
      if (!employees.length) {
        return res.status(400).json({ success: false, message: 'None of these employees has a salary set. Add salaries under Payroll › Salary Structures first.' });
      }

      // Start transaction
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();

        let totalGross = 0;
        let totalNet = 0;
        employees.forEach(emp => {
          totalGross += emp.grossPay;
          totalNet += emp.netPay;
        });

        let runId;
        if (existingRun.length > 0) {
          runId = existingRun[0].id;
          await connection.query(`
            UPDATE payroll_runs SET status = 'Processed', total_gross = ?, total_net = ?, processed_by = ?
            WHERE id = ?
          `, [totalGross, totalNet, req.user.id, runId]);
          
          // Delete existing payslips for overwrite
          await connection.query(`DELETE FROM payslips WHERE payroll_run_id = ?`, [runId]);
        } else {
          const [insertRun] = await connection.query(`
            INSERT INTO payroll_runs (organization_id, run_month, run_year, status, total_gross, total_net, processed_by)
            VALUES (?, ?, ?, 'Processed', ?, ?, ?)
          `, [organizationId, month, year, totalGross, totalNet, req.user.id]);
          runId = insertRun.insertId;
        }

        // Insert Payslips
        for (let emp of employees) {
          await connection.query(`
            INSERT INTO payslips (payroll_run_id, user_id, organization_id, payable_days, gross_pay, deductions, net_pay, status, breakdown)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
          `, [runId, emp.user_id, organizationId, emp.payableDays, emp.grossPay, emp.deductions, emp.netPay, JSON.stringify(emp.breakdown)]);
        }

        // These adjustments are now part of this payroll and cannot be changed any more.
        await connection.query(
          "UPDATE payroll_adjustments SET status = 'Processed', payroll_run_id = ? WHERE organization_id = ? AND run_month = ? AND run_year = ? AND status = 'Approved' AND employee_id IN (?)",
          [runId, organizationId, month, year, employees.map(e => e.employeeDbId)]);

        await connection.commit();

        // Notify each employee about their newly generated payslip
        try {
          const notificationService = require('../services/notificationService');
          for (let emp of employees) {
            if (emp.user_id) {
              await notificationService.notifyUser(emp.user_id, {
                title: `Your payslip for ${month} ${year} is ready`,
                message: `Your payslip for ${month} ${year} with Net Pay ₹${Number(emp.netPay || 0).toLocaleString('en-IN')} is ready to view.`,
                type: 'payslip_ready',
                actionUrl: '/app/employee/payslips'
              });
            }
          }
        } catch (notifErr) {
          console.warn('[PayrollController] Failed to send payslip notifications:', notifErr.message);
        }

        try {
          const activityLogService = require('../services/activityLogService');
          const actorName = `${req.user?.first_name || 'Admin'} ${req.user?.last_name || ''}`.trim();
          await activityLogService.logActivity({
            organizationId,
            actorId: req.user?.id,
            actorName,
            action: 'PAYROLL_PROCESSED',
            entityType: 'payroll_run',
            entityId: runId,
            details: { month, year, total_gross: totalGross, total_net: totalNet, employee_count: employees.length }
          });
        } catch (actErr) {
          console.warn('[PayrollController] Failed to log activity:', actErr.message);
        }

        res.status(200).json({
          success: true,
          message: `Payroll processed for ${employees.length} employee${employees.length === 1 ? '' : 's'}${included.length > employees.length ? `. ${included.length - employees.length} skipped because no salary is set` : ''}`
        });
      } catch (err) {
        await connection.rollback();
        throw err;
      } finally {
        connection.release();
      }
    } catch (error) {
      console.error("Process error", error);
      next(error);
    }
  }

  async getPayslips(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [payslips] = await db.query(`
        SELECT p.*, r.run_month, r.run_year, u.first_name, u.last_name, e.employee_code as employee_id, d.name as department, deg.name as designation,
          DATE_FORMAT(e.joining_date, '%Y-%m-%d') as joining_date, e.employment_type, e.pan_number, e.uan_number,
          COALESCE(NULLIF(e.bank_name, ''), es.bank_name) as bank_name, RIGHT(COALESCE(NULLIF(e.account_number, ''), es.account_no, ''), 4) as account_last4,
          o.name as company_name, o.address as company_address, o.logo_url as company_logo
        FROM payslips p
        JOIN payroll_runs r ON p.payroll_run_id = r.id
        JOIN users u ON p.user_id = u.id
        LEFT JOIN employees e ON u.id = e.user_id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN designations deg ON e.designation_id = deg.id
        LEFT JOIN employee_salaries es ON u.id = es.user_id
        JOIN organizations o ON o.id = p.organization_id
        WHERE p.organization_id = ? ${req.query.employee_id ? 'AND e.id = ?' : ''} ${req.query.run_id ? 'AND r.id = ?' : ''}
        ORDER BY r.run_year DESC, ${monthOrder('r.run_month')} DESC, u.first_name
      `, [organizationId, req.query.employee_id, req.query.run_id].filter(v => v !== undefined && v !== ''));
      
      res.status(200).json({
        success: true,
        data: payslips.map(p => ({ ...p, lines: payslipLines(p), net_in_words: amountInWords(p.net_pay) }))
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new PayrollController();
