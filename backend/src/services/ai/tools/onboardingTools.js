/**
 * Onboarding Backend Tools for AI Assistant
 * 
 * Supports:
 * - Multi-step Onboarding Workflow execution with granular step reporting
 * - Onboarding status queries for self ("Show my onboarding status")
 */

const db = require('../../../config/db');
const { istDateOf } = require('../../../utils/istTime');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const employeeService = require('../../employeeService');

/**
 * Get onboarding status for self (employee)
 */
async function getMyOnboardingStatus(organizationId, userContext) {
  if (!userContext.employee_id) {
    return { success: false, message: 'No employee record is linked to your account.' };
  }

  const [onboarding] = await db.query(
    'SELECT * FROM employee_onboarding WHERE employee_id = ? AND organization_id = ?',
    [userContext.employee_id, organizationId]
  );

  if (onboarding.length === 0) {
    return {
      success: true,
      message: 'You have no active onboarding process recorded. Your profile is fully onboarded.'
    };
  }

  const record = onboarding[0];
  const [tasks] = await db.query(
    'SELECT * FROM employee_onboarding_tasks WHERE employee_onboarding_id = ? ORDER BY created_at ASC',
    [record.id]
  );

  const completed = tasks.filter(t => t.status === 'completed').length;
  const total = tasks.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 100;

  const taskList = tasks.map(t => {
    const icon = t.status === 'completed' ? '✓' : '○';
    return `${icon} ${t.title} (${t.status.toUpperCase()})`;
  }).join('\n');

  const message = `**Your Onboarding Status**: ${record.status.toUpperCase()} (${percent}% Complete - ${completed}/${total} Tasks, ${completed === total ? 'fully onboarded' : 'onboarding in progress'})

${taskList}`;


  return {
    success: true,
    message,
    data: { onboarding: record, tasks, progress: percent }
  };
}

/**
 * Execute multi-step onboarding workflow
 * 
 * Steps:
 * 1. Create employee profile
 * 2. Assign employee ID
 * 3. Assign designation
 * 4. Assign department
 * 5. Create onboarding record
 * 6. Create onboarding checklist & tasks
 * 7. Identify and record required documents
 * 8. Configure account access & activation token
 */
/** A joining date as YYYY-MM-DD from what the AI extracted: '2026-12-05', 'today', 'tomorrow', '5 Dec 2026', '05/12/2026'. */
function toJoiningDate(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v || v === 'today' || v === 'now' || v === 'immediately') return istDateOf();
  if (v === 'tomorrow') return istDateOf(new Date(Date.now() + 86400000));
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const dmy = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // Indian day/month/year
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const parsed = new Date(`${value} 12:00 UTC`);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return istDateOf();
}

async function executeOnboardWorkflow(organizationId, params, userContext) {
  const firstName = params.firstName || (params.name ? params.name.split(' ')[0] : 'Employee');
  const lastName = params.lastName || (params.name ? params.name.split(' ').slice(1).join(' ') : '');
  const email = params.email || `${firstName.toLowerCase()}.${lastName ? lastName.toLowerCase() : 'user'}.${Date.now().toString().slice(-4)}@example.com`;
  const joiningDate = toJoiningDate(params.joiningDate);

  const phone = params.phone || params.mobile || null;
  const emergencyContactName = params.emergencyContactName || params.emergency_contact_name || null;
  const emergencyContactPhone = params.emergencyContactPhone || params.emergency_contact_phone || null;
  const emergencyContactRelationship = params.emergencyContactRelationship || params.emergency_contact_relationship || null;
  const nomineeName = params.nomineeName || params.nominee_name || null;
  const nomineeRelationship = params.nomineeRelationship || params.nominee_relationship || null;
  const nomineeDob = params.nomineeDob || params.nominee_dob || null;
  const panNumber = params.panNumber || params.pan_number || null;
  const aadhaarNumber = params.aadhaarNumber || params.aadhaar_number || null;
  const passportNumber = params.passportNumber || params.passport_number || null;
  const workLocation = params.workLocation || params.work_location || null;
  const probationPeriodDays = params.probationPeriodDays || params.probation_period_days || null;
  const pfApplicable = params.pfApplicable !== undefined ? (params.pfApplicable ? 1 : 0) : (params.pf_applicable !== undefined ? (params.pf_applicable ? 1 : 0) : 1);
  const bankName = params.bankName || params.bank_name || null;
  const accountNumber = params.accountNumber || params.account_number || null;
  const ifscCode = params.ifscCode || params.ifsc_code || null;
  const uanNumber = params.uanNumber || params.uan_number || null;

  let departmentId = params.departmentId || params.department_id || null;
  let departmentName = params.departmentName || params.department || 'Engineering';
  let designationId = params.designationId || params.designation_id || null;
  let designationName = params.designationName || params.designation || 'Software Engineer';

  const steps = [
    { key: 'user_account', label: 'User account created', status: 'pending' },
    { key: 'profile', label: 'Employee profile created', status: 'pending' },
    { key: 'emp_id', label: 'Employee ID assigned', status: 'pending' },
    { key: 'dept', label: `Department assigned (${departmentName})`, status: 'pending' },
    { key: 'desig', label: `Designation assigned (${designationName})`, status: 'pending' },
    { key: 'leave_balance', label: 'Leave balance initialized', status: 'pending' },
    { key: 'checklist', label: 'Onboarding checklist created', status: 'pending' }
  ];

  const connection = await db.getConnection();
  let employeeId = null;
  let employeeCode = null;
  let userId = null;

  try {
    await connection.beginTransaction();

    // 1. Resolve or verify department
    if (!departmentId) {
      const [depts] = await connection.query(
        'SELECT id, name FROM departments WHERE organization_id = ? AND LOWER(name) = LOWER(?)',
        [organizationId, departmentName]
      );
      if (depts.length > 0) {
        departmentId = depts[0].id;
        departmentName = depts[0].name;
      } else {
        const [newDept] = await connection.query(
          'INSERT INTO departments (organization_id, name, description) VALUES (?, ?, "Created during onboarding")',
          [organizationId, departmentName]
        );
        departmentId = newDept.insertId;
      }
    }
    steps[3].label = `Department assigned (${departmentName})`;

    // 2. Resolve or verify designation
    if (!designationId) {
      const [desigs] = await connection.query(
        'SELECT id, name FROM designations WHERE organization_id = ? AND (LOWER(name) = LOWER(?) OR LOWER(name) LIKE ?)',
        [organizationId, designationName, `%${designationName}%`]
      );
      if (desigs.length > 0) {
        designationId = desigs[0].id;
        designationName = desigs[0].name;
      } else {
        const [newDesig] = await connection.query(
          'INSERT INTO designations (organization_id, name, level) VALUES (?, ?, 1)',
          [organizationId, designationName]
        );
        designationId = newDesig.insertId;
      }
    }
    steps[4].label = `Designation assigned (${designationName})`;

    // 3. Generate Employee ID / Code
    // Counted across all companies: people sign in with this ID, so two must never share one.
    const [latest] = await connection.query("SELECT employee_code FROM employees WHERE employee_code LIKE 'EMP-%'");
    let maxNum = 0;
    for (const r of latest) {
      const m = r.employee_code && r.employee_code.match(/^EMP-(\d+)$/i);
      if (m) {
        const val = parseInt(m[1], 10);
        if (val > maxNum) maxNum = val;
      }
    }
    if (maxNum === 0) {
      const [cnt] = await connection.query('SELECT COUNT(*) as total FROM employees WHERE organization_id = ?', [organizationId]);
      maxNum = cnt[0].total;
    }
    employeeCode = `EMP-${String(maxNum + 1).padStart(3, '0')}`;

    // 4. Create User Record
    const placeholderPassword = crypto.randomBytes(16).toString('hex');
    const passwordHash = await bcrypt.hash(placeholderPassword, 10);
    const [userRes] = await connection.query(
      'INSERT INTO users (organization_id, email, password_hash, first_name, last_name, status) VALUES (?, ?, ?, ?, ?, "inactive")',
      [organizationId, email, passwordHash, firstName, lastName]
    );
    userId = userRes.insertId;

    // Assign EMPLOYEE role
    const [roles] = await connection.query('SELECT id FROM roles WHERE name = "EMPLOYEE" LIMIT 1');
    if (roles.length > 0) {
      await connection.query('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, roles[0].id]);
    }
    steps[0].status = 'success';

    // 5. Create Employee Profile
    const [empRes] = await connection.query(
      `INSERT INTO employees (
        organization_id, user_id, employee_code, first_name, last_name, email,
        phone, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship,
        nominee_name, nominee_relationship, nominee_dob,
        pan_number, aadhaar_number, passport_number, work_location, probation_period_days, pf_applicable,
        bank_name, account_number, ifsc_code, uan_number,
        joining_date, employment_type, department_id, designation_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'full_time', ?, ?, 'active')`,
      [
        organizationId, userId, employeeCode, firstName, lastName, email,
        phone, emergencyContactName, emergencyContactPhone, emergencyContactRelationship,
        nomineeName, nomineeRelationship, nomineeDob,
        panNumber ? panNumber.toUpperCase() : null, aadhaarNumber, passportNumber ? passportNumber.toUpperCase() : null,
        workLocation, probationPeriodDays ? parseInt(probationPeriodDays, 10) : null, pfApplicable,
        bankName, accountNumber, ifscCode ? ifscCode.toUpperCase() : null, uanNumber,
        joiningDate, departmentId, designationId
      ]
    );
    employeeId = empRes.insertId;
    steps[1].status = 'success';
    steps[2].status = 'success';
    steps[2].label = `Employee ID (${employeeCode}) assigned`;
    steps[3].status = 'success';
    steps[4].status = 'success';

    // 6. Initialize Default Leave Balance for current year
    const currentYear = new Date().getFullYear();
    const [leaveTypes] = await connection.query(
      'SELECT id FROM leave_types WHERE organization_id = ?',
      [organizationId]
    );
    if (leaveTypes.length > 0) {
      for (const lt of leaveTypes) {
        await connection.query(
          `INSERT INTO leave_balances (organization_id, employee_id, leave_type_id, year, allocated, used, carried_forward)
           VALUES (?, ?, ?, ?, 12.0, 0.0, 0.0)
           ON DUPLICATE KEY UPDATE allocated = allocated`,
          [organizationId, employeeId, lt.id, currentYear]
        );
      }
    }
    steps[5].status = 'success';

    // 7. Create Onboarding Record & Tasks
    const [onbRes] = await connection.query(
      'INSERT INTO employee_onboarding (organization_id, employee_id, status, started_at) VALUES (?, ?, "in_progress", NOW())',
      [organizationId, employeeId]
    );
    const onboardingId = onbRes.insertId;

    const standardTasks = [
      { title: 'Submit Identification Proof (Aadhaar / Passport)', type: 'document_upload' },
      { title: 'Sign Employment Agreement & NDA', type: 'document_upload' },
      { title: 'Set up Workstation & Development Tools', type: 'it_setup' },
      { title: 'Attend HR Orientation & Team Introduction', type: 'manager_meeting' }
    ];

    for (const t of standardTasks) {
      await connection.query(
        `INSERT INTO employee_onboarding_tasks (
          organization_id, employee_onboarding_id, title, task_type, status, due_date
        ) VALUES (?, ?, ?, ?, 'pending', DATE_ADD(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')), INTERVAL 7 DAY))`,
        [organizationId, onboardingId, t.title, t.type]
      );
    }
    steps[6].status = 'success';

    // 8. Documents & Activation Token
    const requiredDocTypes = ['identity', 'contract'];
    for (const dt of requiredDocTypes) {
      await connection.query(
        `INSERT INTO documents (
          organization_id, employee_id, title, document_type, file_url, status
        ) VALUES (?, ?, ?, ?, '/uploads/documents/placeholder.pdf', 'archived')`,
        [organizationId, employeeId, `Required: ${dt.toUpperCase()}`, dt]
      );
    }

    await connection.commit();

    // Same welcome email as HR's "Add employee": auto-generated password, then the employee must
    // create their own at first sign-in. HR can see the password on the employee's profile.
    let emailLine = '';
    try {
      const invite = await employeeService.resendInvitation(organizationId, employeeId);
      emailLine = invite.email_status === 'SENT'
        ? `\n\nLogin details were emailed to ${email}.`
        : `\n\nThe welcome email could not be sent. Open the employee's profile to see the temporary password.`;
    } catch (inviteErr) {
      emailLine = `\n\nThe welcome email could not be sent (${inviteErr.message}). Use "Resend invite" on the employee's profile.`;
    }

    const summaryText = steps.map(s => `✓ ${s.label}`).join('\n');
    const fullName = `${firstName} ${lastName}`.trim();
    const message = `**${fullName}** has been onboarded successfully.\n\n${summaryText}${emailLine}`;

    return {
      success: true,
      message,
      data: {
        employee_id: employeeId,
        employee_code: employeeCode,
        name: fullName,
        department: departmentName,
        designation: designationName,
        email: email,
        phone: phone,
        emergency_contact_name: emergencyContactName,
        emergency_contact_phone: emergencyContactPhone,
        uan_number: uanNumber,
        steps: steps
      }
    };
  } catch (error) {
    await connection.rollback();

    // Determine which step failed
    const completedSteps = steps.filter(s => s.status === 'success');
    const failedStep = steps.find(s => s.status === 'pending');
    if (failedStep) failedStep.status = 'failed';

    const checklistText = steps.map(s => {
      if (s.status === 'success') return `✓ ${s.label}`;
      if (s.status === 'failed') return `✗ ${s.label} (Failed: ${error.message})`;
      return `○ ${s.label}`;
    }).join('\n');

    return {
      success: false,
      message: `Onboarding could not be completed, so nothing was saved. Fix the problem below and try again.\n\n${checklistText}`,
      error: error.message,
      data: { steps }
    };
  } finally {
    connection.release();
  }
}

/**
 * Accepts array of {firstName, lastName, email, department, designation, joiningDate}
 */
async function executeBulkOnboardWorkflow(organizationId, employees, userContext) {
  if (!Array.isArray(employees) || employees.length === 0) {
    return { success: false, message: 'No employees provided for bulk onboarding.' };
  }

  const results = [];
  const errors = [];

  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    try {
      const result = await executeOnboardWorkflow(organizationId, emp, userContext);
      if (result.success) {
        results.push({
          index: i + 1,
          name: result.data?.name || emp.name || `${emp.firstName || ''} ${emp.lastName || ''}`.trim(),
          employee_code: result.data?.employee_code,
          department: result.data?.department,
          designation: result.data?.designation,
          email: emp.email || result.data?.email
        });
      } else {
        errors.push({
          index: i + 1,
          name: emp.name || `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || `Employee ${i+1}`,
          error: result.error || result.message || 'Unknown error'
        });
      }
    } catch (err) {
      errors.push({
        index: i + 1,
        name: emp.name || `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || `Employee ${i+1}`,
        error: err.message
      });
    }
  }

  const successCount = results.length;
  const failCount = errors.length;

  let message = `**Bulk Onboarding Complete: ${successCount}/${employees.length} employees onboarded successfully.**\n\n`;

  if (results.length > 0) {
    message += '✅ **Successfully Onboarded:**\n';
    results.forEach(r => {
      message += `${r.index}. ${r.name} (${r.employee_code}) — ${r.designation} @ ${r.department}\n`;
    });
  }

  if (errors.length > 0) {
    message += `\n❌ **Failed (${failCount}):**\n`;
    errors.forEach(e => {
      message += `${e.index}. ${e.name} — ${e.error}\n`;
    });
  }

  return {
    success: successCount > 0,
    message,
    data: {
      created: results,
      errors,
      summary: { total: employees.length, success: successCount, failed: failCount }
    }
  };
}

module.exports = {
  getMyOnboardingStatus,
  executeOnboardWorkflow,
  executeBulkOnboardWorkflow
};
