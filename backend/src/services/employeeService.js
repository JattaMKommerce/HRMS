const db = require('../config/db');
const { invalidateAuthCache } = require('../middleware/authMiddleware');
const passwordVault = require('./passwordVault');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const emailService = require('./emailService');

function generateTemporaryPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let rand = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    rand += chars[bytes[i] % chars.length];
  }
  return `Jmk@${rand}`;
}

function toDateOnly(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.substring(0, 10);
    // Support DD/MM/YYYY or DD-MM-YYYY format (e.g. 17/05/2000)
    const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      const d = dmy[1].padStart(2, '0');
      const m = dmy[2].padStart(2, '0');
      const y = dmy[3];
      return `${y}-${m}-${d}`;
    }
    // Support YYYY/MM/DD
    const ymd = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (ymd) {
      const y = ymd[1];
      const m = ymd[2].padStart(2, '0');
      const d = ymd[3].padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (trimmed.includes('T')) return trimmed.split('T')[0];
    if (trimmed.includes(' ')) return trimmed.split(' ')[0];
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
    return null;
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }
  return null;
}

function sanitizeDocType(type) {
  const allowed = ['identity', 'contract', 'certificate', 'policy', 'medical', 'leave_support', 'other'];
  if (!type || typeof type !== 'string') return 'other';
  const t = type.toLowerCase().trim();
  if (allowed.includes(t)) return t;
  if (t === 'education' || t === 'degree' || t === 'diploma') return 'certificate';
  if (t === 'resume' || t === 'cv') return 'contract';
  if (t === 'bank' || t === 'passbook' || t === 'cheque') return 'other';
  return 'other';
}

/**
 * The developer (SUPER_ADMIN) login can only be changed by its owner: onboarding, invitations,
 * email changes and removal done from an employee record must never reset or block it.
 */
async function assertNotDeveloper(conn, userId) {
  if (!userId) return;
  const [rows] = await conn.query(
    "SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'SUPER_ADMIN' LIMIT 1", [userId]);
  if (rows.length) throw Object.assign(new Error('This email belongs to the developer account. Only the developer can change it.'), { status: 403 });
}

class EmployeeService {
  async getEmployees(organizationId, filters = {}) {
    // Each company only ever sees its own employees.
    const orgId = organizationId || 0;
    let query = `
      SELECT e.id, e.employee_code, e.first_name, e.last_name, e.email, e.status, e.joining_date,
             e.gross_salary, e.basic_salary, e.incentives, e.employment_type,
             d.name as department_name, des.name as designation_name,
             u.id as user_id, u.status as user_status,
             (SELECT aa.used_at FROM account_activations aa WHERE aa.user_id = e.user_id ORDER BY aa.id DESC LIMIT 1) as activation_used_at,
             (SELECT aa.expires_at FROM account_activations aa WHERE aa.user_id = e.user_id ORDER BY aa.id DESC LIMIT 1) as activation_expires_at
      FROM employees e
      LEFT JOIN departments d ON e.department_id = d.id
      LEFT JOIN designations des ON e.designation_id = des.id
      LEFT JOIN users u ON e.user_id = u.id
      WHERE e.organization_id = ?
    `;
    const queryParams = [orgId];

    if (filters.search) {
      query += ` AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.email LIKE ? OR e.employee_code LIKE ?)`;
      const searchStr = `%${filters.search}%`;
      queryParams.push(searchStr, searchStr, searchStr, searchStr);
    }

    if (filters.department_id) {
      query += ` AND e.department_id = ?`;
      queryParams.push(filters.department_id);
    }

    if (filters.status) {
      query += ` AND e.status = ?`;
      queryParams.push(filters.status);
    }

    query += ` ORDER BY e.created_at DESC`;

    // Basic pagination (if passed)
    if (filters.limit && filters.offset) {
      query += ` LIMIT ? OFFSET ?`;
      queryParams.push(parseInt(filters.limit), parseInt(filters.offset));
    }

    const [rows] = await db.execute(query, queryParams);
    
    // Get total count for pagination
    const [countRows] = await db.execute(
      'SELECT COUNT(*) as total FROM employees WHERE organization_id = ?',
      [orgId]
    );
    
    return {
      employees: rows,
      total: countRows[0].total
    };
  }

  async getEmployeeById(organizationId, employeeId) {
    let query = `
      SELECT e.*, d.name as department_name, des.name as designation_name, o.name as organization_name,
              u.status as user_status,
              (SELECT aa.used_at FROM account_activations aa WHERE aa.user_id = e.user_id ORDER BY aa.id DESC LIMIT 1) as activation_used_at,
              (SELECT aa.expires_at FROM account_activations aa WHERE aa.user_id = e.user_id ORDER BY aa.id DESC LIMIT 1) as activation_expires_at
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       LEFT JOIN organizations o ON e.organization_id = o.id
       LEFT JOIN users u ON e.user_id = u.id
       WHERE e.id = ? AND e.organization_id = ?
    `;
    const params = [employeeId, organizationId];

    const [rows] = await db.execute(query, params);

    if (rows.length === 0) {
      throw new Error('Employee not found');
    }

    const employee = rows[0];
    if (employee.date_of_birth) employee.date_of_birth = toDateOnly(employee.date_of_birth);
    if (employee.joining_date) employee.joining_date = toDateOnly(employee.joining_date);
    if (employee.wedding_anniversary) employee.wedding_anniversary = toDateOnly(employee.wedding_anniversary);

    // Fetch experiences
    const [experiences] = await db.execute(
      'SELECT * FROM employee_experiences WHERE employee_id = ? ORDER BY start_date DESC',
      [employeeId]
    );
    employee.experiences = experiences;

    // Fetch education
    const [education] = await db.execute(
      'SELECT * FROM employee_education WHERE employee_id = ? ORDER BY passing_year DESC',
      [employeeId]
    );
    employee.education = education;

    // Fetch documents
    const [documents] = await db.execute(
      'SELECT id, title, document_type, file_url, expiry_date, created_at FROM documents WHERE employee_id = ? AND status = "active"',
      [employeeId]
    );
    employee.documents = documents;

    return employee;
  }

  async createEmployee(organizationId, data) {
    const connection = await db.getConnection();
    let rawToken = null;
    let employeeCode = data.employee_code ? data.employee_code.trim().toUpperCase() : null;
    let employeeId = null;
    let userId = null;
    let isExistingUpdate = false;
    let tempPassword = (data.temporary_password || data.initial_password || '').trim();
    if (!tempPassword) {
      tempPassword = generateTemporaryPassword();
    }

    try {
      await connection.beginTransaction();

      const email = data.email.trim();
      const initialHash = await bcrypt.hash(tempPassword, 10);

      // 1. Check if an employee with this email already exists in the organization
      const [existingEmpByEmail] = await connection.execute(
        'SELECT id, user_id, employee_code, status FROM employees WHERE organization_id = ? AND email = ? FOR UPDATE',
        [organizationId, email]
      );

      if (existingEmpByEmail.length > 0) {
        isExistingUpdate = true;
        employeeId = existingEmpByEmail[0].id;
        userId = existingEmpByEmail[0].user_id;
        if (!employeeCode) {
          employeeCode = existingEmpByEmail[0].employee_code;
        }
      }

      // 2. Resolve User Account in users table
      const [existingUser] = await connection.execute(
        'SELECT id FROM users WHERE email = ? FOR UPDATE',
        [email]
      );

      if (existingUser.length > 0) {
        userId = existingUser[0].id;
        await assertNotDeveloper(connection, userId);
        // Update user record: ensure password is set, names are updated, and status is active
        await connection.execute(
          'UPDATE users SET password_hash = ?, first_name = ?, last_name = ?, status = "active" WHERE id = ?',
          [initialHash, data.first_name.trim(), data.last_name.trim(), userId]
        );
      } else {
        // If employee previously had a user_id
        await assertNotDeveloper(connection, userId);
        if (userId) {
          const [uById] = await connection.execute('SELECT id FROM users WHERE id = ?', [userId]);
          if (uById.length > 0) {
            await connection.execute(
              'UPDATE users SET email = ?, password_hash = ?, first_name = ?, last_name = ?, status = "active" WHERE id = ?',
              [email, initialHash, data.first_name.trim(), data.last_name.trim(), userId]
            );
          } else {
            userId = null;
          }
        }

        if (!userId) {
          const [userResult] = await connection.execute(
            'INSERT INTO users (organization_id, email, password_hash, first_name, last_name, status) VALUES (?, ?, ?, ?, ?, "active")',
            [organizationId, email, initialHash, data.first_name.trim(), data.last_name.trim()]
          );
          userId = userResult.insertId;
        }
      }

      // HR can look the password up; the employee must create their own at first sign-in.
      await passwordVault.record(connection, userId, tempPassword, { temporary: true });

      // 3. Ensure EMPLOYEE role is assigned to user
      const [empRoles] = await connection.execute(
        'SELECT id FROM roles WHERE name = "EMPLOYEE" LIMIT 1'
      );
      if (empRoles.length > 0) {
        await connection.execute(
          'INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)',
          [userId, empRoles[0].id]
        );
      }

      // 4. Resolve Employee Code (guarantee uniqueness without duplicate key collision)
      let candidateCode = employeeCode;
      if (!candidateCode) {
        // Counted across all companies: people sign in with this ID, so two must never share one.
        const [latest] = await connection.execute("SELECT employee_code FROM employees WHERE employee_code LIKE 'EMP-%'");
        let maxNum = 0;
        for (const r of latest) {
          const m = r.employee_code && r.employee_code.match(/^EMP-(\d+)$/i);
          if (m) {
            const val = parseInt(m[1], 10);
            if (val > maxNum) maxNum = val;
          }
        }
        if (maxNum === 0) {
          const [cnt] = await connection.execute('SELECT COUNT(*) as total FROM employees WHERE organization_id = ?', [organizationId]);
          maxNum = cnt[0].total;
        }
        candidateCode = `EMP-${String(maxNum + 1).padStart(3, '0')}`;
      }

      let codeExists = true;
      let attempt = 0;
      while (codeExists) {
        const [check] = await connection.execute(
          'SELECT id FROM employees WHERE employee_code = ? AND id != ?',
          [candidateCode, employeeId || 0]
        );
        if (check.length === 0) {
          codeExists = false;
        } else {
          attempt++;
          candidateCode = `EMP-${String(attempt).padStart(3, '0')}`;
        }
      }
      employeeCode = candidateCode;

      // 5. Auto-resolve department and designation if names were provided
      let departmentId = data.department_id || null;
      if (!departmentId && data.department_name && data.department_name.trim()) {
        const [dRows] = await connection.execute(
          'SELECT id FROM departments WHERE organization_id = ? AND name = ? LIMIT 1',
          [organizationId, data.department_name.trim()]
        );
        if (dRows.length > 0) {
          departmentId = dRows[0].id;
        } else {
          const [dIns] = await connection.execute(
            'INSERT INTO departments (organization_id, name) VALUES (?, ?)',
            [organizationId, data.department_name.trim()]
          );
          departmentId = dIns.insertId;
        }
      }

      let designationId = data.designation_id || null;
      if (!designationId && data.designation_name && data.designation_name.trim()) {
        const [desRows] = await connection.execute(
          'SELECT id FROM designations WHERE organization_id = ? AND name = ? LIMIT 1',
          [organizationId, data.designation_name.trim()]
        );
        if (desRows.length > 0) {
          designationId = desRows[0].id;
        } else {
          const [desIns] = await connection.execute(
            'INSERT INTO designations (organization_id, name) VALUES (?, ?)',
            [organizationId, data.designation_name.trim()]
          );
          designationId = desIns.insertId;
        }
      }

      // 6. Insert OR Update Employee record
      if (isExistingUpdate) {
        await connection.execute(
          `UPDATE employees SET
            user_id = ?,
            employee_code = ?,
            first_name = ?,
            last_name = ?,
            email = ?,
            phone = ?,
            gender = ?,
            marital_status = ?,
            blood_group = ?,
            date_of_birth = ?,
            joining_date = ?,
            employment_type = ?,
            department_id = ?,
            designation_id = ?,
            status = 'active',
            profile_image_url = COALESCE(?, profile_image_url),
            experience_type = ?,
            terms_accepted = ?,
            terms_accepted_at = COALESCE(terms_accepted_at, ?),
            current_address = ?,
            permanent_address = ?,
            emergency_contact_name = ?,
            emergency_contact_phone = ?,
            emergency_contact_relationship = ?,
            emergency_contact_2_name = ?,
            emergency_contact_2_phone = ?,
            emergency_contact_2_relationship = ?,
            shift_name = ?,
            shift_start_time = ?,
            shift_end_time = ?,
            nominee_name = ?,
            nominee_relationship = ?,
            nominee_dob = ?,
            pan_number = ?,
            aadhaar_number = ?,
            passport_number = ?,
            probation_period_days = ?,
            work_location = ?,
            esi_number = ?,
            pf_applicable = ?,
            uan_number = ?,
            resume_url = COALESCE(?, resume_url),
            gross_salary = ?,
            basic_salary = ?,
            hra = ?,
            deductions = ?,
            office_state = ?,
            office_city = ?,
            monthly_paid_leaves = ?,
            bank_name = ?,
            account_number = ?,
            ifsc_code = ?
          WHERE id = ?`,
          [
            userId,
            employeeCode,
            data.first_name.trim(),
            data.last_name.trim(),
            email,
            data.phone || null,
            data.gender || null,
            data.marital_status || null,
            data.blood_group || null,
            toDateOnly(data.date_of_birth),
            toDateOnly(data.joining_date),
            data.employment_type || 'full_time',
            departmentId,
            designationId,
            data.profile_image_url || null,
            data.experience_type || 'fresher',
            data.terms_accepted ? 1 : 0,
            data.terms_accepted ? new Date() : null,
            data.current_address || null,
            data.permanent_address || null,
            data.emergency_contact_name || null,
            data.emergency_contact_phone || null,
            data.emergency_contact_relationship || null,
            data.emergency_contact_2_name || null,
            data.emergency_contact_2_phone || null,
            data.emergency_contact_2_relationship || null,
            data.shift_name || 'General Day Shift',
            data.shift_start_time || '09:30:00',
            data.shift_end_time || '18:30:00',
            data.nominee_name || null,
            data.nominee_relationship || null,
            toDateOnly(data.nominee_dob),
            data.pan_number ? data.pan_number.trim().toUpperCase() : null,
            data.aadhaar_number ? data.aadhaar_number.trim() : null,
            data.passport_number ? data.passport_number.trim().toUpperCase() : null,
            data.probation_period_days ? parseInt(data.probation_period_days, 10) : null,
            data.work_location || null,
            data.esi_number || null,
            data.pf_applicable !== undefined ? (data.pf_applicable ? 1 : 0) : 1,
            data.uan_number || null,
            data.resume_url || null,
            data.gross_salary || null,
            data.basic_salary || null,
            data.hra || null,
            data.deductions || null,
            data.office_state || null,
            data.office_city || null,
            data.monthly_paid_leaves !== undefined && data.monthly_paid_leaves !== '' ? parseInt(data.monthly_paid_leaves, 10) : 1,
            data.bank_name || null,
            data.account_number || null,
            data.ifsc_code ? data.ifsc_code.toUpperCase() : null,
            employeeId
          ]
        );
      } else {
        const [result] = await connection.execute(
          `INSERT INTO employees (
            organization_id, user_id, employee_code, first_name, last_name, email, phone, 
            gender, marital_status, blood_group, date_of_birth, joining_date, employment_type, department_id, designation_id, status,
            profile_image_url, experience_type, terms_accepted, terms_accepted_at,
            current_address, permanent_address, emergency_contact_name, emergency_contact_phone,
            emergency_contact_relationship, emergency_contact_2_name, emergency_contact_2_phone, emergency_contact_2_relationship,
            shift_name, shift_start_time, shift_end_time,
            nominee_name, nominee_relationship, nominee_dob,
            pan_number, aadhaar_number, passport_number, probation_period_days, work_location, esi_number, pf_applicable,
            uan_number, resume_url, gross_salary, basic_salary, hra, deductions,
            office_state, office_city, monthly_paid_leaves, bank_name, account_number, ifsc_code
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            organizationId,
            userId,
            employeeCode,
            data.first_name.trim(),
            data.last_name.trim(),
            email,
            data.phone || null,
            data.gender || null,
            data.marital_status || null,
            data.blood_group || null,
            toDateOnly(data.date_of_birth),
            toDateOnly(data.joining_date),
            data.employment_type || 'full_time',
            departmentId,
            designationId,
            'active',
            data.profile_image_url || null,
            data.experience_type || 'fresher',
            data.terms_accepted ? 1 : 0,
            data.terms_accepted ? new Date() : null,
            data.current_address || null,
            data.permanent_address || null,
            data.emergency_contact_name || null,
            data.emergency_contact_phone || null,
            data.emergency_contact_relationship || null,
            data.emergency_contact_2_name || null,
            data.emergency_contact_2_phone || null,
            data.emergency_contact_2_relationship || null,
            data.shift_name || 'General Day Shift',
            data.shift_start_time || '09:30:00',
            data.shift_end_time || '18:30:00',
            data.nominee_name || null,
            data.nominee_relationship || null,
            toDateOnly(data.nominee_dob),
            data.pan_number ? data.pan_number.trim().toUpperCase() : null,
            data.aadhaar_number ? data.aadhaar_number.trim() : null,
            data.passport_number ? data.passport_number.trim().toUpperCase() : null,
            data.probation_period_days ? parseInt(data.probation_period_days, 10) : null,
            data.work_location || null,
            data.esi_number || null,
            data.pf_applicable !== undefined ? (data.pf_applicable ? 1 : 0) : 1,
            data.uan_number || null,
            data.resume_url || null,
            data.gross_salary || null,
            data.basic_salary || null,
            data.hra || null,
            data.deductions || null,
            data.office_state || null,
            data.office_city || null,
            data.monthly_paid_leaves !== undefined && data.monthly_paid_leaves !== '' ? parseInt(data.monthly_paid_leaves, 10) : 1,
            data.bank_name || null,
            data.account_number || null,
            data.ifsc_code ? data.ifsc_code.toUpperCase() : null
          ]
        );
        employeeId = result.insertId;
      }

      if (data.wedding_anniversary) {
        await connection.execute('UPDATE employees SET wedding_anniversary = ? WHERE id = ?', [toDateOnly(data.wedding_anniversary), employeeId]);
      }

      // Probation chosen while onboarding (on probation? how many months?)
      await require('./probationService').applyAtOnboarding(connection, employeeId, data);

      // 7. Initialize onboarding record
      await connection.execute(
        'INSERT INTO employee_onboarding (organization_id, employee_id, status, started_at) VALUES (?, ?, "completed", NOW()) ON DUPLICATE KEY UPDATE status = "completed", completed_at = NOW()',
        [organizationId, employeeId]
      );

      // Clean old experiences/education on update to avoid duplicate rows
      if (isExistingUpdate) {
        await connection.execute('DELETE FROM employee_experiences WHERE employee_id = ?', [employeeId]);
        await connection.execute('DELETE FROM employee_education WHERE employee_id = ?', [employeeId]);
      }

      // 8. Insert experiences if any
      if (data.experience_type === 'experienced' && Array.isArray(data.experiences)) {
        for (const exp of data.experiences) {
          await connection.execute(
            `INSERT INTO employee_experiences (
              organization_id, employee_id, company_name, previous_designation, start_date, end_date, salary, reason_for_leaving
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              organizationId,
              employeeId,
              exp.company_name,
              exp.previous_designation,
              exp.start_date,
              exp.end_date || null,
              exp.salary || null,
              exp.reason_for_leaving || null
            ]
          );
        }
      }

      // 9. Insert education if any
      if (Array.isArray(data.education)) {
        for (const edu of data.education) {
          await connection.execute(
            `INSERT INTO employee_education (
              organization_id, employee_id, level, degree_name, university_name, passing_year
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              organizationId,
              employeeId,
              edu.level,
              edu.degree_name || null,
              edu.university_name || null,
              edu.passing_year || null
            ]
          );
        }
      }

      // 10. Insert documents if any
      const allDocs = [
        ...(Array.isArray(data.documents) ? data.documents : []),
        ...(Array.isArray(data.bank_documents) ? data.bank_documents.map(d => ({ ...d, document_type: 'bank_proof' })) : []),
        ...(Array.isArray(data.education) ? data.education.flatMap(edu =>
          Array.isArray(edu.edu_documents) ? edu.edu_documents.map(d => ({ ...d, document_type: 'certificate' })) : []
        ) : [])
      ];
      for (const doc of allDocs) {
        if (doc.file_url) {
          await connection.execute(
            `INSERT INTO documents (
              organization_id, employee_id, title, document_type, file_url, status
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              organizationId,
              employeeId,
              doc.title || 'Document',
              sanitizeDocType(doc.document_type),
              doc.file_url,
              'active'
            ]
          );
        }
      }

      // 10b. Auto-seed leave balances for new employee
      const currentYear = new Date().getFullYear();
      let [leaveTypes] = await connection.execute(
        'SELECT id, name FROM leave_types WHERE organization_id = ? ORDER BY id ASC',
        [organizationId]
      );

      if (leaveTypes.length === 0) {
        // Seed default leave types for the org if none exist
        const defaultLeaveTypes = [
          { name: 'Casual Leave', code: 'CL', days: 12 },
          { name: 'Sick Leave', code: 'SL', days: 12 },
          { name: 'Earned Leave', code: 'EL', days: 18 }
        ];
        for (const lt of defaultLeaveTypes) {
          const [ltRes] = await connection.execute(
            `INSERT IGNORE INTO leave_types (organization_id, name, description, color_code, is_paid, requires_attachment)
             VALUES (?, ?, ?, '#2563eb', 1, 0)`,
            [organizationId, lt.name, `${lt.name} - Default`]
          );
          if (ltRes.insertId) {
            await connection.execute(
              `INSERT IGNORE INTO leave_policies (organization_id, leave_type_id, yearly_allowance, max_carry_forward)
               VALUES (?, ?, ?, 0)`,
              [organizationId, ltRes.insertId, lt.days]
            );
            leaveTypes.push({ id: ltRes.insertId, name: lt.name });
          }
        }
        // Re-fetch after seeding
        [leaveTypes] = await connection.execute(
          'SELECT id, name FROM leave_types WHERE organization_id = ? ORDER BY id ASC',
          [organizationId]
        );
      }

      // Seed leave_balances for this employee (one row per leave type per year)
      for (const lt of leaveTypes) {
        const [policy] = await connection.execute(
          'SELECT yearly_allowance FROM leave_policies WHERE leave_type_id = ? AND organization_id = ? LIMIT 1',
          [lt.id, organizationId]
        );
        const allocated = policy.length > 0 ? (policy[0].yearly_allowance || 12) : 12;
        await connection.execute(
          `INSERT IGNORE INTO leave_balances (organization_id, employee_id, leave_type_id, year, allocated, used, carried_forward)
           VALUES (?, ?, ?, ?, ?, 0, 0)`,
          [organizationId, employeeId, lt.id, currentYear, allocated]
        );
      }

      // 10c. Assign a default shift if one exists in the org
      try {
        let [existingShifts] = await connection.execute(
          'SELECT id FROM shifts WHERE organization_id = ? ORDER BY id ASC LIMIT 1',
          [organizationId]
        );
        if (existingShifts.length > 0) {
          await connection.execute(
            `INSERT IGNORE INTO work_schedules (organization_id, employee_id, shift_id, effective_from)
             VALUES (?, ?, ?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')))`,
            [organizationId, employeeId, existingShifts[0].id]
          );
        } else {
          // Seed a default General shift for the org if none exists
          const [shiftRes] = await connection.execute(
            `INSERT IGNORE INTO shifts (organization_id, name, start_time, end_time, break_duration_minutes)
             VALUES (?, 'General Shift', '09:00:00', '18:00:00', 60)`,
            [organizationId]
          );
          const shiftId = shiftRes.insertId || 1;
          await connection.execute(
            `INSERT IGNORE INTO work_schedules (organization_id, employee_id, shift_id, effective_from)
             VALUES (?, ?, ?, DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')))`,
            [organizationId, employeeId, shiftId]
          );
        }
      } catch (shiftErr) {
        console.warn('[EmployeeService] Non-critical shift assignment warning:', shiftErr.message);
      }

      // 11. Generate secure cryptographic activation token
      rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

      await connection.execute(
        'DELETE FROM account_activations WHERE user_id = ? OR employee_id = ?',
        [userId, employeeId]
      );
      await connection.execute(
        'INSERT INTO account_activations (organization_id, user_id, employee_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
        [organizationId, userId, employeeId, tokenHash, expiresAt]
      );

      // 12. Audit log
      try {
        await connection.execute(
          'INSERT INTO audit_logs (organization_id, user_id, action, module, target_id) VALUES (?, ?, ?, "employee", ?)',
          [organizationId, userId, isExistingUpdate ? "EMPLOYEE_UPDATED" : "EMPLOYEE_CREATED", employeeId]
        );
      } catch (auditErr) {
        console.warn('[EmployeeService] Non-critical audit log note:', auditErr.message);
      }

      await connection.commit();

      // Dispatch welcome notification to the newly onboarded employee
      try {
        const notificationService = require('./notificationService');
        await notificationService.notifyUser(userId, {
          title: 'Welcome to the team',
          message: `We are delighted to have you with us. Your employee profile has been created with employee code ${employeeCode}. You can view your profile, attendance, leave and payslips in the employee portal.`,
          type: 'onboarding',
          actionUrl: '/app/employee/profile'
        });
      } catch (notifErr) {
        console.warn('[EmployeeService] Failed to send onboarding welcome notification:', notifErr.message);
      }
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    // 13. Handle onboarding email dispatch
    const [orgRows] = await db.execute('SELECT name FROM organizations WHERE id = ?', [organizationId]);
    const orgName = orgRows.length > 0 ? orgRows[0].name : 'Jatta M Kommerce';

    const appUrl = (process.env.APP_URL || 'https://hrms.jattamkommerce.com').replace(/\/+$/, '');
    const appDownloadUrl = process.env.APP_DOWNLOAD_URL || `${appUrl}/download`;
    const activationLink = `${appUrl}/activate?token=${rawToken}`;
    const shouldSendEmail = data.send_onboarding_email !== false;

    let emailResult = null;
    let gmailComposeUrl = null;

    if (shouldSendEmail) {
      try {
        emailResult = await emailService.sendOnboardingEmail({
          toEmail: data.email.trim(),
          employeeName: `${data.first_name.trim()} ${data.last_name.trim()}`,
          employeeCode: employeeCode,
          activationLink,
          token: rawToken,
          appDownloadUrl,
          organizationName: orgName,
          organizationId,
          temporaryPassword: tempPassword
        });
        gmailComposeUrl = emailResult?.gmailComposeUrl || null;
      } catch (err) {
        console.error('[EmployeeService] Error sending onboarding email:', err);
        emailResult = { success: false, error: err.message, activationLink, token: rawToken, appDownloadUrl };
      }
    } else {
      const subject = `Welcome to ${orgName} - Your HRMS Account Credentials (${employeeCode})`;
      const textContent = `Welcome to ${orgName} HRMS!\n\nDear ${data.first_name.trim()} ${data.last_name.trim()},\n\nYour official employee profile and HRMS account have been created.\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\nYOUR HRMS LOGIN CREDENTIALS & ACCESS\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n• Official Email: ${data.email.trim()}\n• Official Employee ID: ${employeeCode}\n• Temporary Login Password: ${tempPassword}\n• HRMS Web Portal URL: ${appUrl}/login\n• Mobile App Setup Center: ${appUrl}/download\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n📲 MOBILE APP INSTALLATION:\n• Android Users (APK Download): ${appUrl}/jmk-hrms.apk\n• iPhone / iPad Users (iOS): Open Safari -> Visit ${appUrl}/login -> Tap Share [↑] -> Tap "Add to Home Screen".\n\n⚠️ MANDATORY ACTION UPON FIRST LOGIN:\nSign in with your email (or Employee ID) and the temporary password. The app will then ask you to create your own password.\n\nAlternative web password set link: ${activationLink}`;
      gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(data.email.trim())}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(textContent.trim())}`;
    }

    return {
      id: employeeId,
      employee_id: employeeId,
      user_id: userId,
      employee_code: employeeCode,
      first_name: data.first_name.trim(),
      last_name: data.last_name.trim(),
      email: data.email.trim(),
      temporary_password: tempPassword,
      token: rawToken,
      account_status: 'ACTIVE',
      activation_status: 'CREDENTIALS_ISSUED',
      email_status: shouldSendEmail ? (emailResult?.success ? 'SENT' : 'FAILED') : 'SAVED_NO_EMAIL',
      email_error: emailResult?.error || null,
      activation_link: activationLink,
      app_download_url: appDownloadUrl,
      // Emails go only from the HR Gmail account on the server, never from whoever is signed in to
      // Gmail in this browser, so no "open in Gmail" link is offered.
      gmail_compose_url: null,
      requires_activation: false,
      is_updated: isExistingUpdate
    };
  }

  async resendInvitation(organizationId, employeeId) {
    const [emps] = await db.execute(
      `SELECT e.id, e.organization_id, e.user_id, e.employee_code, e.first_name, e.last_name, e.email,
              u.status AS user_status, o.name AS organization_name
       FROM employees e
       JOIN users u ON e.user_id = u.id
       LEFT JOIN organizations o ON e.organization_id = o.id
       WHERE e.id = ? AND e.organization_id = ?`,
      [employeeId, organizationId]
    );

    if (emps.length === 0) {
      throw new Error('Employee not found in your organization');
    }

    const emp = emps[0];
    await assertNotDeveloper(db, emp.user_id);

    // Re-send the temporary password HR already set (typed or generated) while the employee has not
    // replaced it. Only make a new one once they have set their own password, or if none is on record.
    const current = await passwordVault.lookup(emp.user_id).catch(() => null);
    const keepPassword = Boolean(current?.is_temporary && current.password);
    const tempPassword = keepPassword ? current.password : generateTemporaryPassword();
    if (keepPassword) {
      await db.execute('UPDATE users SET status = "active" WHERE id = ?', [emp.user_id]);
    } else {
      const newHash = await bcrypt.hash(tempPassword, 10);
      await db.execute('UPDATE users SET password_hash = ?, status = "active" WHERE id = ?', [newHash, emp.user_id]);
      await passwordVault.record(db, emp.user_id, tempPassword, { temporary: true });
    }
    invalidateAuthCache(emp.user_id);

    // Invalidate existing unused tokens for this user
    await db.execute(
      'UPDATE account_activations SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
      [emp.user_id]
    );

    // Generate fresh cryptographic token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

    await db.execute(
      'INSERT INTO account_activations (organization_id, user_id, employee_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
      [organizationId, emp.user_id, emp.id, tokenHash, expiresAt]
    );

    const appUrl = (process.env.APP_URL || 'https://hrms.jattamkommerce.com').replace(/\/+$/, '');
    const appDownloadUrl = process.env.APP_DOWNLOAD_URL || `${appUrl}/download`;
    const activationLink = `${appUrl}/activate?token=${rawToken}`;

    let emailResult;
    try {
      emailResult = await emailService.sendOnboardingEmail({
        toEmail: emp.email,
        employeeName: `${emp.first_name} ${emp.last_name}`,
        employeeCode: emp.employee_code,
        activationLink,
        token: rawToken,
        appDownloadUrl,
        organizationName: emp.organization_name || 'Jatta M Kommerce',
        organizationId: emp.organization_id || null,
        temporaryPassword: tempPassword
      });
    } catch (err) {
      console.error('[EmployeeService] Resend email dispatch error:', err);
      emailResult = { success: false, error: err.message, activationLink, token: rawToken, appDownloadUrl };
    }

    try {
      const notificationService = require('./notificationService');
      await notificationService.notifyEmployee(emp.id, {
        title: keepPassword ? 'Your sign-in details were sent again' : 'Your sign-in details were reset',
        message: keepPassword
          ? 'HR has sent your sign-in details to your email again. Your temporary password is unchanged; please change it after signing in.'
          : 'HR has reset your sign-in details. Please check your email for the new details and change your password after signing in. If you did not expect this, contact HR.',
        type: 'account_activation',
        actionUrl: '/app/employee/profile'
      });
    } catch (notifErr) {
      console.warn('[EmployeeService] Failed to notify on resend invite:', notifErr.message);
    }

    return {
      employee_id: emp.id,
      user_id: emp.user_id,
      employee_code: emp.employee_code,
      first_name: emp.first_name,
      last_name: emp.last_name,
      email: emp.email,
      temporary_password: tempPassword,
      password_reset: !keepPassword,
      token: rawToken,
      account_status: 'ACTIVE',
      activation_status: 'CREDENTIALS_ISSUED',
      email_status: emailResult.success ? 'SENT' : 'FAILED',
      email_error: emailResult.error || null,
      activation_link: activationLink,
      app_download_url: appDownloadUrl,
      gmail_compose_url: null // sent from the HR Gmail on the server only
    };
  }

  async updateEmployee(organizationId, employeeId, data) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      // 1. Verify existence
      let [existing] = await connection.execute('SELECT * FROM employees WHERE id = ? AND organization_id = ?', [employeeId, organizationId]);
      if (existing.length === 0) {
        throw new Error('Employee not found');
      }
      const targetOrgId = existing[0].organization_id || organizationId;

      // 2. Check for duplicate email or code (excluding self)
      if (data.email || data.employee_code) {
         const [duplicate] = await connection.execute(
          'SELECT id FROM employees WHERE organization_id = ? AND id != ? AND (email = ? OR employee_code = ?)',
          [targetOrgId, employeeId, data.email?.trim() || null, data.employee_code?.trim() || null]
         );
         if (duplicate.length > 0) {
           throw new Error('An employee with this email or code already exists');
         }
      }

      // 3. Update employee
      const emp = existing[0];
      const updatedFirstName = data.first_name !== undefined ? (data.first_name ? data.first_name.trim() : emp.first_name) : emp.first_name;
      const updatedLastName = data.last_name !== undefined ? (data.last_name ? data.last_name.trim() : emp.last_name) : emp.last_name;
      const updatedEmail = data.email !== undefined ? (data.email ? data.email.trim() : emp.email) : emp.email;
      const updatedPhone = data.phone !== undefined ? (data.phone ? String(data.phone).trim() : null) : emp.phone;
      const updatedGender = data.gender !== undefined ? (data.gender || null) : emp.gender;
      const updatedMaritalStatus = data.marital_status !== undefined ? (data.marital_status || null) : emp.marital_status;
      const updatedBloodGroup = data.blood_group !== undefined ? (data.blood_group || null) : emp.blood_group;
      const updatedDob = data.date_of_birth !== undefined ? toDateOnly(data.date_of_birth) : emp.date_of_birth;
      const updatedJoiningDate = data.joining_date !== undefined ? toDateOnly(data.joining_date) : emp.joining_date;
      const updatedEmploymentType = data.employment_type !== undefined ? (data.employment_type || emp.employment_type) : emp.employment_type;
      const updatedDeptId = data.department_id !== undefined ? (data.department_id || null) : emp.department_id;
      const updatedDesigId = data.designation_id !== undefined ? (data.designation_id || null) : emp.designation_id;
      const updatedCurrentAddr = data.current_address !== undefined ? (data.current_address || null) : emp.current_address;
      const updatedPermAddr = data.permanent_address !== undefined ? (data.permanent_address || null) : emp.permanent_address;
      const updatedEmergName = data.emergency_contact_name !== undefined ? (data.emergency_contact_name || null) : emp.emergency_contact_name;
      const updatedEmergPhone = data.emergency_contact_phone !== undefined ? (data.emergency_contact_phone || null) : emp.emergency_contact_phone;
      const updatedEmergRel = data.emergency_contact_relationship !== undefined ? (data.emergency_contact_relationship || null) : emp.emergency_contact_relationship;
      const updatedEmerg2Name = data.emergency_contact_2_name !== undefined ? (data.emergency_contact_2_name || null) : (emp.emergency_contact_2_name || null);
      const updatedEmerg2Phone = data.emergency_contact_2_phone !== undefined ? (data.emergency_contact_2_phone || null) : (emp.emergency_contact_2_phone || null);
      const updatedEmerg2Rel = data.emergency_contact_2_relationship !== undefined ? (data.emergency_contact_2_relationship || null) : (emp.emergency_contact_2_relationship || null);
      const updatedShiftName = data.shift_name !== undefined ? (data.shift_name || 'General Day Shift') : (emp.shift_name || 'General Day Shift');
      const updatedShiftStart = data.shift_start_time !== undefined ? (data.shift_start_time || '09:30:00') : (emp.shift_start_time || '09:30:00');
      const updatedShiftEnd = data.shift_end_time !== undefined ? (data.shift_end_time || '18:30:00') : (emp.shift_end_time || '18:30:00');
      const updatedNomineeName = data.nominee_name !== undefined ? (data.nominee_name || null) : emp.nominee_name;
      const updatedNomineeRel = data.nominee_relationship !== undefined ? (data.nominee_relationship || null) : emp.nominee_relationship;
      const updatedNomineeDob = data.nominee_dob !== undefined ? toDateOnly(data.nominee_dob) : emp.nominee_dob;
      const updatedPan = data.pan_number !== undefined ? (data.pan_number ? data.pan_number.trim().toUpperCase() : null) : emp.pan_number;
      const updatedAadhaar = data.aadhaar_number !== undefined ? (data.aadhaar_number ? data.aadhaar_number.trim() : null) : emp.aadhaar_number;
      const updatedPassport = data.passport_number !== undefined ? (data.passport_number ? data.passport_number.trim().toUpperCase() : null) : emp.passport_number;
      const updatedProbation = data.probation_period_days !== undefined ? (data.probation_period_days !== null && data.probation_period_days !== '' ? parseInt(data.probation_period_days, 10) : null) : emp.probation_period_days;
      const updatedWorkLocation = data.work_location !== undefined ? (data.work_location || null) : emp.work_location;
      const updatedEsiNumber = data.esi_number !== undefined ? (data.esi_number || null) : emp.esi_number;
      const updatedPfApplicable = data.pf_applicable !== undefined ? (data.pf_applicable ? 1 : 0) : (emp.pf_applicable !== undefined ? emp.pf_applicable : 1);
      const updatedUan = data.uan_number !== undefined ? (data.uan_number || null) : emp.uan_number;
      const updatedGross = data.gross_salary !== undefined ? (data.gross_salary !== null && data.gross_salary !== '' ? parseFloat(data.gross_salary) : null) : emp.gross_salary;
      const updatedBasic = data.basic_salary !== undefined ? (data.basic_salary !== null && data.basic_salary !== '' ? parseFloat(data.basic_salary) : null) : emp.basic_salary;
      const updatedHra = data.hra !== undefined ? (data.hra !== null && data.hra !== '' ? parseFloat(data.hra) : null) : emp.hra;
      const updatedDeductions = data.deductions !== undefined ? (data.deductions !== null && data.deductions !== '' ? parseFloat(data.deductions) : null) : emp.deductions;
      const updatedBankName = data.bank_name !== undefined ? (data.bank_name || null) : emp.bank_name;
      const updatedAccountNum = data.account_number !== undefined ? (data.account_number || null) : emp.account_number;
      const updatedIfsc = data.ifsc_code !== undefined ? (data.ifsc_code ? data.ifsc_code.toUpperCase() : null) : emp.ifsc_code;
      const updatedEsi = data.esi_percentage !== undefined ? (data.esi_percentage !== null && data.esi_percentage !== '' ? parseFloat(data.esi_percentage) : null) : emp.esi_percentage;
      const updatedPf = data.pf_percentage !== undefined ? (data.pf_percentage !== null && data.pf_percentage !== '' ? parseFloat(data.pf_percentage) : null) : emp.pf_percentage;
      const updatedLeaves = data.monthly_paid_leaves !== undefined ? (data.monthly_paid_leaves !== null && data.monthly_paid_leaves !== '' ? parseInt(data.monthly_paid_leaves, 10) : 1) : emp.monthly_paid_leaves;
      const updatedSpecial = data.special_allowance !== undefined ? (data.special_allowance !== null && data.special_allowance !== '' ? parseFloat(data.special_allowance) : null) : emp.special_allowance;
      const updatedOther = data.other_allowance !== undefined ? (data.other_allowance !== null && data.other_allowance !== '' ? parseFloat(data.other_allowance) : null) : emp.other_allowance;
      const updatedProfTax = data.professional_tax !== undefined ? (data.professional_tax !== null && data.professional_tax !== '' ? parseFloat(data.professional_tax) : null) : emp.professional_tax;
      const updatedAdvances = data.advances !== undefined ? (data.advances !== null && data.advances !== '' ? parseFloat(data.advances) : null) : emp.advances;
      const updatedIncentives = data.incentives !== undefined ? (data.incentives !== null && data.incentives !== '' ? parseFloat(data.incentives) : null) : emp.incentives;
      const updatedState = data.office_state !== undefined ? (data.office_state || null) : emp.office_state;
      const updatedCity = data.office_city !== undefined ? (data.office_city || null) : emp.office_city;
      const updatedPhoto = data.profile_image_url !== undefined ? (data.profile_image_url || null) : emp.profile_image_url;

      await connection.execute(
        `UPDATE employees SET
          first_name = ?,
          last_name = ?,
          email = ?,
          phone = ?,
          gender = ?,
          marital_status = ?,
          blood_group = ?,
          date_of_birth = ?,
          joining_date = ?,
          employment_type = ?,
          department_id = ?,
          designation_id = ?,
          current_address = ?,
          permanent_address = ?,
          emergency_contact_name = ?,
          emergency_contact_phone = ?,
          emergency_contact_relationship = ?,
          emergency_contact_2_name = ?,
          emergency_contact_2_phone = ?,
          emergency_contact_2_relationship = ?,
          shift_name = ?,
          shift_start_time = ?,
          shift_end_time = ?,
          nominee_name = ?,
          nominee_relationship = ?,
          nominee_dob = ?,
          pan_number = ?,
          aadhaar_number = ?,
          passport_number = ?,
          probation_period_days = ?,
          work_location = ?,
          esi_number = ?,
          pf_applicable = ?,
          uan_number = ?,
          gross_salary = ?,
          basic_salary = ?,
          hra = ?,
          deductions = ?,
          bank_name = ?,
          account_number = ?,
          ifsc_code = ?,
          esi_percentage = ?,
          pf_percentage = ?,
          monthly_paid_leaves = ?,
          special_allowance = ?,
          other_allowance = ?,
          professional_tax = ?,
          advances = ?,
          incentives = ?,
          office_state = ?,
          office_city = ?,
          profile_image_url = ?
        WHERE id = ?`,
        [
          updatedFirstName,
          updatedLastName,
          updatedEmail,
          updatedPhone,
          updatedGender,
          updatedMaritalStatus,
          updatedBloodGroup,
          updatedDob,
          updatedJoiningDate,
          updatedEmploymentType,
          updatedDeptId,
          updatedDesigId,
          updatedCurrentAddr,
          updatedPermAddr,
          updatedEmergName,
          updatedEmergPhone,
          updatedEmergRel,
          updatedEmerg2Name,
          updatedEmerg2Phone,
          updatedEmerg2Rel,
          updatedShiftName,
          updatedShiftStart,
          updatedShiftEnd,
          updatedNomineeName,
          updatedNomineeRel,
          updatedNomineeDob,
          updatedPan,
          updatedAadhaar,
          updatedPassport,
          updatedProbation,
          updatedWorkLocation,
          updatedEsiNumber,
          updatedPfApplicable,
          updatedUan,
          updatedGross,
          updatedBasic,
          updatedHra,
          updatedDeductions,
          updatedBankName,
          updatedAccountNum,
          updatedIfsc,
          updatedEsi,
          updatedPf,
          updatedLeaves,
          updatedSpecial,
          updatedOther,
          updatedProfTax,
          updatedAdvances,
          updatedIncentives,
          updatedState,
          updatedCity,
          updatedPhoto,
          employeeId
        ]
      );

      if (data.wedding_anniversary !== undefined) {
        await connection.execute('UPDATE employees SET wedding_anniversary = ? WHERE id = ?', [toDateOnly(data.wedding_anniversary), employeeId]);
      }

      // Sync user record if first_name, last_name, or email changed
      if (emp.user_id) {
        if (updatedEmail !== emp.email) await assertNotDeveloper(connection, emp.user_id);
        await connection.execute(
          'UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?',
          [updatedFirstName, updatedLastName, updatedEmail, emp.user_id]
        );
      }

      // Sync employee_salaries if gross or basic salary changed
      if (emp.user_id && (data.gross_salary !== undefined || data.basic_salary !== undefined)) {
        try {
          const [salRows] = await connection.execute('SELECT id FROM employee_salaries WHERE user_id = ?', [emp.user_id]);
          const gVal = updatedGross ? parseFloat(updatedGross) : 0;
          const bVal = updatedBasic ? parseFloat(updatedBasic) : 0;
          if (salRows.length > 0) {
            await connection.execute(
              'UPDATE employee_salaries SET ctc = ?, base_salary = ? WHERE user_id = ?',
              [gVal * 12, bVal, emp.user_id]
            );
          }
        } catch (salErr) {
          console.warn('[EmployeeService] salary sync warning:', salErr.message);
        }
      }

      // 4. Update Education if provided
      if (Array.isArray(data.education)) {
        await connection.execute('DELETE FROM employee_education WHERE organization_id = ? AND employee_id = ?', [organizationId, employeeId]);
        
        for (const edu of data.education) {
          await connection.execute(
            `INSERT INTO employee_education (
              organization_id, employee_id, level, degree_name, university_name, passing_year
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              organizationId,
              employeeId,
              edu.level,
              edu.degree_name || null,
              edu.university_name || null,
              edu.passing_year || null
            ]
          );
        }
      }

      // 5. Upsert documents if provided
      if (Array.isArray(data.documents)) {
        // Clear existing and re-insert
        await connection.execute('DELETE FROM documents WHERE organization_id = ? AND employee_id = ? AND status = "active"', [organizationId, employeeId]);
        for (const doc of data.documents) {
          if (doc.file_url) {
            await connection.execute(
              'INSERT INTO documents (organization_id, employee_id, title, document_type, file_url, status) VALUES (?, ?, ?, ?, ?, "active")',
              [organizationId, employeeId, doc.title || doc.document_type || 'Document', sanitizeDocType(doc.document_type), doc.file_url]
            );
          }
        }
      }

      if (data.on_probation !== undefined || data.probation_months !== undefined) {
        await require('./probationService').applyAtOnboarding(connection, employeeId, data);
      }

      await connection.commit();

      // Dispatch real-time notification to employee about profile updates
      try {
        const notificationService = require('./notificationService');
        let notifTitle = 'Your profile details were updated';
        let notifMsg = 'HR has updated the information in your employee profile. You can review it under My Profile. Please contact HR if anything looks incorrect.';
        let notifType = 'profile_updated';

        if (data.profile_image_url && !data.gross_salary && !data.first_name) {
          notifTitle = 'Your profile photo was updated';
          notifMsg = 'HR has updated the photo on your employee profile.';
          notifType = 'photo_updated';
        } else if (Array.isArray(data.documents) && data.documents.length > 0 && !data.gross_salary) {
          notifTitle = 'New documents added to your profile';
          notifMsg = 'HR has added new documents to your employee profile. You can view them under My Documents.';
          notifType = 'documents_updated';
        } else if (data.gross_salary || data.basic_salary || data.bank_name || data.account_number) {
          notifTitle = 'Your salary or bank details were updated';
          notifMsg = 'HR has updated your salary structure or bank details. You can review them under My Profile. Please contact HR if anything looks incorrect.';
          notifType = 'compensation_updated';
        }

        await notificationService.notifyEmployee(employeeId, {
          title: notifTitle,
          message: notifMsg,
          type: notifType,
          actionUrl: '/app/employee/profile'
        });
      } catch (notifErr) {
        console.warn('[EmployeeService] Failed to notify employee of profile update:', notifErr.message);
      }

      return await this.getEmployeeById(targetOrgId, employeeId);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async updateEmployeeStatus(organizationId, employeeId, newStatus, changedBy) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [existing] = await connection.execute('SELECT status, user_id FROM employees WHERE organization_id = ? AND id = ? FOR UPDATE', [organizationId, employeeId]);
      
      if (existing.length === 0) {
        throw new Error('Employee not found');
      }

      const oldStatus = existing[0].status;

      // Update status
      await connection.execute('UPDATE employees SET status = ? WHERE id = ?', [newStatus, employeeId]);

      // Record history
      await connection.execute(
        'INSERT INTO employee_status_history (organization_id, employee_id, old_status, new_status, changed_by) VALUES (?, ?, ?, ?, ?)',
        [organizationId, employeeId, oldStatus, newStatus, changedBy]
      );

      // Someone who has left can no longer sign in; coming back to work turns the login on again.
      const loginUserId = existing[0].user_id;
      const working = ['active', 'probation', 'notice_period', 'on_leave'];
      if (loginUserId && (working.includes(newStatus) || ['inactive', 'resigned', 'terminated'].includes(newStatus))) {
        const loginStatus = working.includes(newStatus) ? 'active' : 'inactive';
        await connection.query(
          `UPDATE users SET status = ? WHERE id = ? AND status = ? AND id NOT IN (
             SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'SUPER_ADMIN')`,
          [loginStatus, loginUserId, loginStatus === 'active' ? 'inactive' : 'active']
        );
      }

      await connection.commit();
      if (loginUserId) invalidateAuthCache(loginUserId);

      // Trigger real-time employee notification
      try {
        const notificationService = require('./notificationService');
        const { humanize } = require('../utils/notifyText');
        const CONTACT = 'If you have any questions, please contact HR.';
        let notifTitle = 'Update to your employment record';
        let notifMsg = `Your employment status has been updated to "${humanize(newStatus)}". ${CONTACT}`;

        if (newStatus === 'probation') {
          notifTitle = 'Your probation period has started';
          notifMsg = `Your probation period has begun. During this time your manager and HR will review your progress and share feedback with you. ${CONTACT}`;
        } else if (newStatus === 'active' && oldStatus === 'probation') {
          notifTitle = 'Confirmation of employment';
          notifMsg = 'We are pleased to confirm your employment following the successful completion of your probation period. Congratulations, and thank you for your contribution so far.';
        } else if (newStatus === 'active') {
          notifTitle = 'Your employment record is active';
          notifMsg = `Your employment record is now active and you have full access to the employee portal. ${CONTACT}`;
        } else if (newStatus === 'notice_period') {
          notifTitle = 'Your notice period has started';
          notifMsg = `As per our records, your notice period has begun. HR will share your last working day and the exit formalities with you shortly. ${CONTACT}`;
        } else if (newStatus === 'on_leave') {
          notifTitle = 'Your record is marked as on leave';
          notifMsg = `Your employment record has been marked as on leave. ${CONTACT}`;
        } else if (newStatus === 'inactive') {
          notifTitle = 'Your employment record is inactive';
          notifMsg = `Your employment record has been marked as inactive. ${CONTACT}`;
        } else if (newStatus === 'resigned') {
          notifTitle = 'Your resignation has been recorded';
          notifMsg = `Your resignation has been recorded. HR will guide you through the exit formalities. Thank you for your contribution to the team. ${CONTACT}`;
        } else if (newStatus === 'terminated') {
          notifTitle = 'Update to your employment record';
          notifMsg = 'Your employment record has been updated. HR will contact you with the details and next steps.';
        }

        await notificationService.notifyEmployee(employeeId, {
          title: notifTitle,
          message: notifMsg,
          type: 'probation_update',
          actionUrl: '/app/employee/profile'
        });
      } catch (notifErr) {
        console.warn('[EmployeeService] Failed to send status notification:', notifErr.message);
      }

      return { success: true };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async deleteEmployee(organizationId, employeeId) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      // Temporarily disable foreign key constraints to ensure complete cleanup without cascades locking
      await connection.execute('SET FOREIGN_KEY_CHECKS = 0');

      // Check if employee exists
      const [emp] = await connection.execute(
        'SELECT id, user_id, organization_id, first_name, last_name, email FROM employees WHERE id = ? AND organization_id = ?',
        [employeeId, organizationId || 0]
      );

      if (emp.length === 0) {
        await connection.execute('SET FOREIGN_KEY_CHECKS = 1');
        await connection.commit();
        return { success: true, message: 'Employee deleted successfully' };
      }

      const targetEmp = emp[0];
      const userId = targetEmp.user_id;

      // 1. Delete all dependent child records across all potential tables
      const childDeleteQueries = [
        'DELETE FROM employee_experiences WHERE employee_id = ?',
        'DELETE FROM employee_education WHERE employee_id = ?',
        'DELETE FROM employee_onboarding_tasks WHERE employee_onboarding_id IN (SELECT id FROM employee_onboarding WHERE employee_id = ?)',
        'DELETE FROM employee_onboarding WHERE employee_id = ?',
        'DELETE FROM employee_status_history WHERE employee_id = ?',
        'DELETE FROM employee_salaries WHERE employee_id = ?',
        'DELETE FROM employee_managers WHERE employee_id = ? OR manager_id = ?',
        'DELETE FROM work_schedules WHERE employee_id = ?',
        'DELETE FROM documents WHERE employee_id = ?',
        'DELETE FROM document_access WHERE employee_id = ?',
        'DELETE FROM attendance_logs WHERE employee_id = ?',
        'DELETE FROM attendance_records WHERE employee_id = ?',
        'DELETE FROM attendance_regularization WHERE employee_id = ?',
        'DELETE FROM leave_requests WHERE employee_id = ?',
        'DELETE FROM leave_balances WHERE employee_id = ?',
        'DELETE FROM payslips WHERE employee_id = ?',
        'DELETE FROM payroll_items WHERE payroll_record_id IN (SELECT id FROM payroll_records WHERE employee_id = ?)',
        'DELETE FROM payroll_records WHERE employee_id = ?',
        'DELETE FROM account_activations WHERE employee_id = ?',
        'DELETE FROM asset_assignments WHERE employee_id = ?',
        'DELETE FROM expenses WHERE employee_id = ?',
        'DELETE FROM announcement_audiences WHERE employee_id = ?',
        'DELETE FROM task_assignments WHERE employee_id = ?',
        'DELETE FROM employee_incentives WHERE employee_id = ?',
        'DELETE FROM rosters WHERE employee_id = ?',
        'DELETE FROM goals WHERE employee_id = ?',
        'DELETE FROM performance_reviews WHERE employee_id = ? OR reviewer_id = ?'
      ];

      for (const q of childDeleteQueries) {
        try {
          if (q.includes('OR manager_id = ?') || q.includes('OR reviewer_id = ?')) {
            await connection.execute(q, [employeeId, employeeId]);
          } else {
            await connection.execute(q, [employeeId]);
          }
        } catch (tblErr) {
          // Table or column might not exist in some schema versions
        }
      }

      // Nullify references in any other parent or related tables
      try {
        await connection.execute('UPDATE employees SET user_id = NULL WHERE id = ?', [employeeId]);
        await connection.execute('UPDATE departments SET parent_department_id = NULL WHERE parent_department_id = ?', [employeeId]);
        await connection.execute('UPDATE job_openings SET hiring_manager_id = NULL WHERE hiring_manager_id = ?', [employeeId]);
      } catch (nErr) {}

      // 2. Delete employee record
      await connection.execute('DELETE FROM employees WHERE id = ?', [employeeId]);

      // 3. Delete user account if NOT an admin/superadmin
      if (userId) {
        try {
          const [userRole] = await connection.execute(
            `SELECT r.name FROM user_roles ur JOIN roles r ON ur.role_id = r.id WHERE ur.user_id = ?`,
            [userId]
          );
          const [userRow] = await connection.execute('SELECT email FROM users WHERE id = ?', [userId]);
          const userEmail = (userRow[0]?.email || '').toLowerCase();

          const isAdmin = userRole.some(r => 
            ['admin', 'superadmin', 'ORG_ADMIN', 'SUPER_ADMIN', 'HR_ADMIN'].includes(r.name)
          ) || userEmail === 'hrms@jattamkommerce.com' || userEmail.includes('admin');

          if (!isAdmin) {
            await connection.execute('DELETE FROM user_roles WHERE user_id = ?', [userId]);
            await connection.execute('DELETE FROM user_permissions WHERE user_id = ?', [userId]);
            await connection.execute('DELETE FROM refresh_tokens WHERE user_id = ?', [userId]);
            await connection.execute('DELETE FROM account_activations WHERE user_id = ?', [userId]);
            await connection.execute('DELETE FROM users WHERE id = ?', [userId]);
            invalidateAuthCache(userId);
          }
        } catch (uErr) {
          console.warn('Could not delete user account for employee:', uErr.message);
        }
      }

      await connection.execute('SET FOREIGN_KEY_CHECKS = 1');
      await connection.commit();
      return { success: true, message: 'Employee deleted successfully' };
    } catch (err) {
      try {
        await connection.execute('SET FOREIGN_KEY_CHECKS = 1');
      } catch (e) {}
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }


  async getLookups(organizationId) {
    let orgId = organizationId;
    if (!orgId) {
      const [firstOrg] = await db.execute('SELECT id FROM organizations WHERE status = "active" ORDER BY id ASC LIMIT 1');
      orgId = firstOrg.length > 0 ? firstOrg[0].id : 2;
    }

    let [departments] = await db.execute(
      'SELECT id, name FROM departments WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name ASC',
      [orgId]
    );

    // Auto-seed default departments if none exist for this org
    if (departments.length === 0) {
      const defaultDepts = [
        'Human Resources',
        'Technology',
        'Sales & Marketing',
        'Operations',
        'Finance',
        'Customer Support',
        'Administration'
      ];
      for (const dName of defaultDepts) {
        await db.execute(
          'INSERT IGNORE INTO departments (organization_id, name, created_at, updated_at) VALUES (?, ?, NOW(), NOW())',
          [orgId, dName]
        ).catch(() => {});
      }
      [departments] = await db.execute(
        'SELECT id, name FROM departments WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name ASC',
        [orgId]
      );
    }

    let [designations] = await db.execute(
      'SELECT id, name FROM designations WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name ASC',
      [orgId]
    );

    // Auto-seed default designations if none exist for this org
    if (designations.length === 0) {
      const defaultDesigs = [
        { name: 'HR Manager', level: 2 },
        { name: 'HR Executive', level: 1 },
        { name: 'Software Engineer', level: 1 },
        { name: 'Senior Software Engineer', level: 2 },
        { name: 'Tech Lead', level: 3 },
        { name: 'Sales Executive', level: 1 },
        { name: 'Sales Manager', level: 2 },
        { name: 'Operations Executive', level: 1 },
        { name: 'Operations Manager', level: 2 },
        { name: 'Accountant', level: 1 },
        { name: 'Finance Analyst', level: 1 },
        { name: 'Customer Support Executive', level: 1 },
        { name: 'Team Lead', level: 2 },
        { name: 'Intern', level: 1 }
      ];
      for (const des of defaultDesigs) {
        await db.execute(
          'INSERT IGNORE INTO designations (organization_id, name, level, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())',
          [orgId, des.name, des.level]
        ).catch(() => {});
      }
      [designations] = await db.execute(
        'SELECT id, name FROM designations WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name ASC',
        [orgId]
      );
    }

    const [managers] = await db.execute(
      'SELECT id, first_name, last_name, employee_code FROM employees WHERE organization_id = ? AND status = "active" AND deleted_at IS NULL ORDER BY first_name ASC',
      [orgId]
    );
    
    return { departments, designations, managers };
  }

  async createDepartment(organizationId, { name, description }) {
    if (!name || !name.trim()) throw Object.assign(new Error('Department name is required'), { status: 400 });
    let orgId = organizationId;
    if (!orgId) {
      const [firstOrg] = await db.execute('SELECT id FROM organizations WHERE status = "active" ORDER BY id ASC LIMIT 1');
      orgId = firstOrg.length > 0 ? firstOrg[0].id : 2;
    }

    const [existing] = await db.execute(
      'SELECT id, name FROM departments WHERE organization_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1',
      [orgId, name.trim()]
    );
    if (existing.length > 0) return existing[0];

    const [ins] = await db.execute(
      'INSERT INTO departments (organization_id, name, description, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())',
      [orgId, name.trim(), description || null]
    );
    return { id: ins.insertId, name: name.trim() };
  }

  async createDesignation(organizationId, { name, description, level = 1 }) {
    if (!name || !name.trim()) throw Object.assign(new Error('Designation name is required'), { status: 400 });
    let orgId = organizationId;
    if (!orgId) {
      const [firstOrg] = await db.execute('SELECT id FROM organizations WHERE status = "active" ORDER BY id ASC LIMIT 1');
      orgId = firstOrg.length > 0 ? firstOrg[0].id : 2;
    }

    const [existing] = await db.execute(
      'SELECT id, name FROM designations WHERE organization_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL LIMIT 1',
      [orgId, name.trim()]
    );
    if (existing.length > 0) return existing[0];

    const [ins] = await db.execute(
      'INSERT INTO designations (organization_id, name, description, level, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())',
      [orgId, name.trim(), description || null, level]
    );
    return { id: ins.insertId, name: name.trim() };
  }
}

module.exports = new EmployeeService();
