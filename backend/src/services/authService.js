const db = require('../config/db');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { generateAccessToken, generateRefreshToken, verifyRefreshToken } = require('../utils/tokenUtils');
const { invalidateAuthCache } = require('../middleware/authMiddleware');
const passwordVault = require('./passwordVault');

/** True while the account still uses an HR-generated temporary password. */
async function mustChangePassword(userId) {
  try {
    const [[row]] = await db.query('SELECT must_change_password FROM users WHERE id = ?', [userId]);
    return Boolean(row && row.must_change_password);
  } catch (e) {
    return false; // column not migrated yet
  }
}

/** Tolerates surrounding spaces and a mobile keyboard capitalising the first letter. */
async function passwordMatches(password, hash) {
  if (!hash) return false;
  const clean = String(password || '').trim();
  for (const attempt of new Set([clean, password, clean.toLowerCase()])) if (await bcrypt.compare(attempt, hash)) return true;
  return false;
}

class AuthService {
  async login(identifier, password, ipAddress, userAgent) {
    const cleanId = (identifier || '').trim();
    if (!cleanId || !password) {
      throw new Error('Email/Employee ID and password are required');
    }

    // 1. Find user by direct email or employee_code using fast indexed lookups
    let users = [];
    const [emailUsers] = await db.execute(
      `SELECT id, organization_id, email, password_hash, first_name, last_name, status 
       FROM users 
       WHERE email = ? OR LOWER(email) = LOWER(?) 
       LIMIT 1`,
      [cleanId, cleanId]
    );

    if (emailUsers.length > 0) {
      users = emailUsers;
    } else {
      // Two companies can use the same Employee ID, so take everyone it matches; the password decides below
      [users] = await db.execute(
        `SELECT DISTINCT u.id, u.organization_id, u.email, u.password_hash, u.first_name, u.last_name, u.status
           FROM employees e
           JOIN users u ON u.id = e.user_id OR (e.user_id IS NULL AND LOWER(u.email) = LOWER(e.email))
          WHERE (e.employee_code = ? OR LOWER(e.email) = LOWER(?)) AND e.deleted_at IS NULL
          LIMIT 20`,
        [cleanId, cleanId]
      );
    }

    if (users.length === 0) {
      // Diagnostic check: Does employee exist in employees table without an active user account?
      try {
        const [empCheck] = await db.execute(
          `SELECT id, email, employee_code FROM employees 
           WHERE email = ? OR LOWER(email) = LOWER(?) OR employee_code = ? OR UPPER(employee_code) = UPPER(?) 
           LIMIT 1`,
          [cleanId, cleanId, cleanId, cleanId]
        );
        if (empCheck.length > 0) {
          throw new Error('Your employee account exists but login credentials have not been activated. Please use the activation link sent to your email or contact HR.');
        }
      } catch (checkErr) {
        if (checkErr.message.includes('activation')) throw checkErr;
      }
      throw new Error('Invalid email, employee ID, or password');
    }

    const matches = [];
    for (const u of users) if (await passwordMatches(password, u.password_hash)) matches.push(u);
    if (matches.length === 0) {
      if (users.length === 1) this.safeLogLogin(users[0].id, ipAddress, userAgent, 'failed');
      throw new Error('Invalid email or password');
    }
    if (matches.length > 1) throw new Error('This Employee ID is used in more than one company. Please sign in with your email address.');
    const user = matches[0];

    await this.assertCanSignIn(user, ipAddress, userAgent);
    return this.createSession(user, ipAddress, userAgent);
  }

  /**
   * Account and organisation checks shared by password and OTP sign-in.
   * A pending/inactive login is switched on only while the person is still a working employee,
   * so deactivated or exited staff cannot sign back in.
   */
  async assertCanSignIn(user, ipAddress, userAgent) {
    if (user.status !== 'active') {
      const [[emp]] = await db.execute(
        `SELECT status FROM employees WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY FIELD(status, 'active', 'probation', 'notice_period', 'on_leave') DESC LIMIT 1`,
        [user.id]
      );
      const workingEmployee = emp && ['active', 'probation', 'notice_period', 'on_leave'].includes(emp.status);
      const allowed = user.status === 'pending' ? (!emp || workingEmployee) : (user.status === 'inactive' && workingEmployee);
      if (!allowed) {
        this.safeLogLogin(user.id, ipAddress, userAgent, 'failed');
        throw new Error('User account is not active. Please contact HR.');
      }
      await db.execute('UPDATE users SET status = "active" WHERE id = ?', [user.id]).catch(() => {});
      user.status = 'active';
    }

    if (user.organization_id) {
      const [orgs] = await db.execute('SELECT status FROM organizations WHERE id = ? LIMIT 1', [user.organization_id]);
      if (orgs.length === 0 || orgs[0].status === 'suspended' || orgs[0].status === 'cancelled') {
        this.safeLogLogin(user.id, ipAddress, userAgent, 'failed');
        throw new Error('Organization account is suspended or cancelled');
      }
    }
  }

  /** Issue access + refresh tokens and the user profile the apps keep in state. */
  async createSession(user, ipAddress, userAgent) {
    invalidateAuthCache(user.id);
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    try {
      await db.execute('INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES (?, ?, ?)', [user.id, refreshToken, expiresAt]);
    } catch (refErr) {
      console.warn('[AuthService] Could not persist refresh token:', refErr.message);
    }
    this.safeLogLogin(user.id, ipAddress, userAgent, 'success');

    const [roles] = await db.execute(
      'SELECT r.name FROM roles r JOIN user_roles ur ON r.id = ur.role_id WHERE ur.user_id = ?',
      [user.id]
    );
    let userRoles = Array.from(new Set(roles.map(r => r.name)));

    // Link the employee record by email if it is not linked yet
    let [emp] = await db.execute('SELECT id, employee_code FROM employees WHERE user_id = ? LIMIT 1', [user.id]);
    if (emp.length === 0 && user.organization_id && user.email) {
      [emp] = await db.execute(
        'SELECT id, employee_code FROM employees WHERE LOWER(email) = LOWER(?) AND organization_id = ? AND user_id IS NULL LIMIT 1',
        [user.email, user.organization_id]
      );
      if (emp.length > 0) {
        db.execute('UPDATE employees SET user_id = ? WHERE id = ?', [user.id, emp[0].id]).catch(() => {});
      }
    }

    // An employee with no role at all gets the EMPLOYEE role
    if (emp.length > 0 && userRoles.length === 0) {
      const [empRole] = await db.execute('SELECT id FROM roles WHERE name = "EMPLOYEE" LIMIT 1');
      if (empRole.length > 0) {
        await db.execute('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [user.id, empRole[0].id]).catch(() => {});
        userRoles = ['EMPLOYEE'];
      }
    }

    const safeUser = {
      id: user.id,
      organization_id: user.organization_id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      name: `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
      employee_id: emp.length > 0 ? emp[0].id : null,
      employee_code: emp.length > 0 ? emp[0].employee_code : null,
      roles: userRoles,
      must_change_password: await mustChangePassword(user.id)
    };
    return { user: safeUser, accessToken, refreshToken };
  }

  safeLogLogin(userId, ipAddress, userAgent, status) {
    if (!userId) return; // user_id is NOT NULL in login_history
    db.execute(
      'INSERT INTO login_history (user_id, ip_address, user_agent, login_time, status) VALUES (?, ?, ?, NOW(), ?)',
      [userId, ipAddress || null, (userAgent || '').substring(0, 490) || null, status || 'success']
    ).catch(err => {
      console.warn('[AuthService] safeLogLogin warning:', err.message);
    });
  }

  async logLogin(userId, ipAddress, userAgent, status) {
    return this.safeLogLogin(userId, ipAddress, userAgent, status);
  }

  async refresh(refreshToken) {
    if (!refreshToken) {
      throw new Error('No refresh token provided');
    }

    // 1. Verify JWT signature
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      throw new Error('Invalid or expired refresh token');
    }

    // 2. Check if token exists in DB and is not revoked
    const [tokens] = await db.execute(
      'SELECT id, user_id, revoked_at FROM refresh_tokens WHERE token = ? AND expires_at > NOW()',
      [refreshToken]
    );

    if (tokens.length === 0 || tokens[0].revoked_at !== null) {
      throw new Error('Refresh token is invalid or revoked');
    }

    // 3. Find user
    const [users] = await db.execute(
      'SELECT id, organization_id, email, status FROM users WHERE id = ?',
      [decoded.id]
    );

    if (users.length === 0 || users[0].status !== 'active') {
      throw new Error('User account is not active');
    }

    // 4. Generate new access token
    const accessToken = generateAccessToken(users[0]);
    return { accessToken };
  }

  async logout(refreshToken) {
    if (!refreshToken) return;
    // Revoke token
    await db.execute(
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token = ? AND revoked_at IS NULL',
      [refreshToken]
    );
  }

  async getCurrentUser(userId) {
    const [users] = await db.execute(
      'SELECT id, organization_id, email, first_name, last_name, status FROM users WHERE id = ?',
      [userId]
    );

    if (users.length === 0) {
      throw new Error('User not found');
    }

    const user = users[0];

    const [roles] = await db.execute(
      `SELECT r.name FROM roles r JOIN user_roles ur ON r.id = ur.role_id WHERE ur.user_id = ?`,
      [userId]
    );

    const [rolePermissions] = await db.execute(
      `SELECT p.name 
       FROM permissions p 
       JOIN role_permissions rp ON p.id = rp.permission_id 
       JOIN user_roles ur ON rp.role_id = ur.role_id 
       WHERE ur.user_id = ?`,
      [userId]
    );

    const [userDirectPermissions] = await db.execute(
      `SELECT p.name 
       FROM permissions p 
       JOIN user_permissions up ON p.id = up.permission_id 
       WHERE up.user_id = ?`,
      [userId]
    );

    const permissionsSet = new Set([
      ...rolePermissions.map(p => p.name),
      ...userDirectPermissions.map(p => p.name)
    ]);

    let organization = null;
    if (user.organization_id) {
       const [orgs] = await db.execute('SELECT id, name, subdomain, status FROM organizations WHERE id = ?', [user.organization_id]);
       if(orgs.length > 0) organization = orgs[0];
    }

    let [emp] = await db.execute('SELECT id, employee_code FROM employees WHERE user_id = ?', [user.id]);
    if (emp.length === 0 && user.organization_id) {
      [emp] = await db.execute('SELECT id, employee_code FROM employees WHERE email = ? AND organization_id = ? AND user_id IS NULL', [user.email, user.organization_id]);
      if (emp.length > 0) {
        await db.execute('UPDATE employees SET user_id = ? WHERE id = ?', [user.id, emp[0].id]);
      }
    }
    const employee_id = emp.length > 0 ? emp[0].id : null;
    const employee_code = emp.length > 0 ? emp[0].employee_code : null;

    return {
      id: user.id,
      organization,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      name: `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
      employee_id,
      employee_code,
      must_change_password: await mustChangePassword(user.id),
      roles: roles.map(r => r.name),
      permissions: Array.from(permissionsSet)
    };
  }

  // Basic implementation of organization registration for Phase 3
  async registerOrganization({ orgName, email, password, firstName, lastName }) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const cleanEmail = email.trim();

      // 1. Check if email exists
      const [existingUsers] = await connection.execute('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [cleanEmail]);
      if (existingUsers.length > 0) {
        const err = new Error('Email is already in use');
        err.code = 'ER_DUP_ENTRY';
        err.status = 409;
        throw err;
      }

      // 2. Create organization
      const [orgResult] = await connection.execute(
        'INSERT INTO organizations (name, email, status) VALUES (?, ?, ?)',
        [orgName.trim(), cleanEmail, 'active']
      );
      const orgId = orgResult.insertId;

      // 3. Create ORG_ADMIN user
      const passwordHash = await bcrypt.hash(password, 10);
      const [userResult] = await connection.execute(
        'INSERT INTO users (organization_id, email, password_hash, first_name, last_name, status) VALUES (?, ?, ?, ?, ?, ?)',
        [orgId, cleanEmail, passwordHash, firstName.trim(), lastName.trim(), 'active']
      );
      const userId = userResult.insertId;
      await passwordVault.record(connection, userId, password, { temporary: false });

      // 4. Assign ORG_ADMIN role
      const [roles] = await connection.execute('SELECT id FROM roles WHERE name = ? AND is_system_role = 1', ['ORG_ADMIN']);
      if (roles.length > 0) {
        await connection.execute(
          'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)',
          [userId, roles[0].id]
        );
      }

      // 5. Create audit log
      await connection.execute(
        'INSERT INTO audit_logs (organization_id, user_id, action, module, target_id) VALUES (?, ?, ?, ?, ?)',
        [orgId, userId, 'ORGANIZATION_REGISTERED', 'platform', orgId]
      );

      await connection.commit();
      return { success: true };
    } catch (error) {
      await connection.rollback();
      if (
        error.code === 'ER_DUP_ENTRY' ||
        error.errno === 1062 ||
        (error.message && error.message.toLowerCase().includes('duplicate entry')) ||
        error.message === 'Email is already in use'
      ) {
        const dupError = new Error('Email is already in use');
        dupError.code = 'ER_DUP_ENTRY';
        dupError.status = 409;
        throw dupError;
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async verifyActivationToken(token) {
    if (!token) {
      throw new Error('Activation token is required');
    }

    let cleanToken = token.trim();
    if (cleanToken.includes('token=')) {
      const match = cleanToken.match(/token=([a-fA-F0-9]+)/);
      if (match) cleanToken = match[1];
    }

    const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');

    const [records] = await db.execute(
      `SELECT aa.id, aa.organization_id, aa.user_id, aa.employee_id, aa.expires_at, aa.used_at,
              u.email, u.first_name, u.last_name, u.status AS user_status,
              e.employee_code, o.name AS organization_name
       FROM account_activations aa
       JOIN users u ON aa.user_id = u.id
       JOIN employees e ON aa.employee_id = e.id
       LEFT JOIN organizations o ON aa.organization_id = o.id
       WHERE aa.token_hash = ?`,
      [tokenHash]
    );

    if (records.length === 0) {
      throw new Error('Invalid or non-existent activation link or code. Please check your invitation email.');
    }

    const record = records[0];

    if (record.used_at) {
      throw new Error('This activation link has already been used. Please log in with your credentials.');
    }

    if (new Date(record.expires_at) < new Date()) {
      throw new Error('This activation link has expired. Please contact HR to resend your invitation.');
    }

    return {
      email: record.email,
      first_name: record.first_name,
      last_name: record.last_name,
      employee_code: record.employee_code,
      organization_name: record.organization_name || 'Jatta M Kommerce'
    };
  }

  async verifyActivationCredentials(identifier, tempPassword) {
    if (!identifier || !tempPassword) {
      throw new Error('Employee ID / Email and temporary password are required');
    }

    const cleanId = identifier.trim();
    const cleanPass = tempPassword.trim();

    const [users] = await db.execute(
      `SELECT u.id, u.organization_id, u.email, u.first_name, u.last_name, u.password_hash,
              e.id AS employee_id, e.employee_code, o.name AS organization_name
       FROM users u
       LEFT JOIN employees e ON (e.user_id = u.id OR (e.email = u.email AND e.organization_id = u.organization_id))
       LEFT JOIN organizations o ON u.organization_id = o.id
       WHERE u.email = ? OR LOWER(u.email) = LOWER(?) OR e.employee_code = ? OR UPPER(e.employee_code) = UPPER(?)
       LIMIT 20`,
      [cleanId, cleanId, cleanId, cleanId]
    );

    if (users.length === 0) {
      throw new Error('No employee account found matching that email or employee ID');
    }

    const matches = new Map();
    for (const u of users) if (!matches.has(u.id) && u.password_hash && await bcrypt.compare(cleanPass, u.password_hash)) matches.set(u.id, u);
    if (matches.size === 0) throw new Error('Temporary password does not match. Please check your invitation email.');
    if (matches.size > 1) throw new Error('This Employee ID is used in more than one company. Please use your email address.');
    const [user] = matches.values();

    return {
      user_id: user.id,
      organization_id: user.organization_id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      employee_code: user.employee_code,
      organization_name: user.organization_name || 'Jatta M Kommerce'
    };
  }

  async activateAccount({ token, identifier, tempPassword, password }) {
    if (!password || password.length < 8) {
      throw new Error('Password must be at least 8 characters long');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      let targetUserId = null;
      let targetOrgId = null;
      let activationRecordId = null;
      let returnUser = null;

      if (token) {
        let cleanToken = token.trim();
        if (cleanToken.includes('token=')) {
          const match = cleanToken.match(/token=([a-fA-F0-9]+)/);
          if (match) cleanToken = match[1];
        }

        const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');

        const [records] = await connection.execute(
          `SELECT aa.id, aa.organization_id, aa.user_id, aa.employee_id, aa.expires_at, aa.used_at,
                  u.email, u.first_name, u.last_name
           FROM account_activations aa
           JOIN users u ON aa.user_id = u.id
           WHERE aa.token_hash = ?
           FOR UPDATE`,
          [tokenHash]
        );

        if (records.length === 0) {
          throw new Error('Invalid or non-existent activation token');
        }

        const record = records[0];
        if (record.used_at) {
          throw new Error('This activation token has already been used');
        }
        if (new Date(record.expires_at) < new Date()) {
          throw new Error('This activation token has expired');
        }

        targetUserId = record.user_id;
        targetOrgId = record.organization_id;
        activationRecordId = record.id;
        returnUser = {
          email: record.email,
          first_name: record.first_name,
          last_name: record.last_name
        };

      } else if (identifier && tempPassword) {
        const found = await this.verifyActivationCredentials(identifier, tempPassword);
        const user = { ...found, id: found.user_id };

        targetUserId = user.id;
        targetOrgId = user.organization_id;
        returnUser = {
          email: user.email,
          first_name: user.first_name,
          last_name: user.last_name
        };

      } else {
        throw new Error('Activation token or temporary password credentials are required');
      }

      // Update user account status to active with permanent password
      await connection.execute(
        'UPDATE users SET password_hash = ?, status = "active", updated_at = NOW() WHERE id = ?',
        [passwordHash, targetUserId]
      );
      await passwordVault.record(connection, targetUserId, password, { temporary: false });
      invalidateAuthCache(targetUserId);

      // Invalidate current activation token if present
      if (activationRecordId) {
        await connection.execute(
          'UPDATE account_activations SET used_at = NOW() WHERE id = ?',
          [activationRecordId]
        );
      }

      // Invalidate any other pending tokens for this user
      await connection.execute(
        'UPDATE account_activations SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
        [targetUserId]
      );

      // Record audit log
      if (targetOrgId) {
        await connection.execute(
          'INSERT INTO audit_logs (organization_id, user_id, action, module, target_id) VALUES (?, ?, ?, ?, ?)',
          [targetOrgId, targetUserId, 'ACCOUNT_ACTIVATED', 'auth', targetUserId]
        );
      }

      await connection.commit();
      return returnUser;

    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new AuthService();
