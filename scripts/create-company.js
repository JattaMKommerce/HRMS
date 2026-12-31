#!/usr/bin/env node
/**
 * Set up a separate company (office) with its own HR admin. It uses the same pages, but its
 * employees, attendance, leave, payroll and everything else are visible only to that company.
 *
 *   node scripts/create-company.js "<company name>" <existing admin email>
 *
 * The admin login must already exist (scripts/create-admin.js) and is moved to the new company with
 * full HR access. Departments, designations, leave types and rules, and shifts are copied from the
 * main company as a starting point; no people or records are copied.
 */
const path = require('path');
const BACKEND = path.join(__dirname, '../backend');
const db = require(path.join(BACKEND, 'src/config/db'));

const COPY = {
  departments: 'name, description',
  designations: 'name, description, level',
  leave_types: 'name, description, color_code, is_paid, requires_attachment',
  shifts: 'name, start_time, end_time, break_duration_minutes'
};

async function main() {
  const [name, email] = process.argv.slice(2);
  if (!name || !email) throw new Error('Usage: node scripts/create-company.js "<company name>" <existing admin email>');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[main]] = await conn.query("SELECT organization_id AS id FROM users WHERE email = 'hrms@jattamkommerce.com'");
    const [[user]] = await conn.query('SELECT id FROM users WHERE LOWER(email) = LOWER(?) FOR UPDATE', [email]);
    if (!main || !user) throw new Error('Main company or admin login not found.');
    const [[same]] = await conn.query('SELECT id FROM organizations WHERE name = ?', [name]);
    if (same) throw new Error('A company with this name already exists.');

    const [org] = await conn.query("INSERT INTO organizations (name, email, status) VALUES (?, ?, 'active')", [name, email]);
    const id = org.insertId;
    for (const [table, cols] of Object.entries(COPY)) {
      const live = ['departments', 'designations'].includes(table) ? ' AND deleted_at IS NULL' : '';
      await conn.query(`INSERT INTO ${table} (organization_id, ${cols}) SELECT ?, ${cols} FROM ${table} WHERE organization_id = ?${live}`, [id, main.id]);
    }
    await conn.query(
      `INSERT INTO leave_policies (organization_id, leave_type_id, yearly_allowance, max_carry_forward, require_attachment_after_days, accrual_type, applicable_gender, min_months_service)
       SELECT ?, n.id, p.yearly_allowance, p.max_carry_forward, p.require_attachment_after_days, p.accrual_type, p.applicable_gender, p.min_months_service
         FROM leave_policies p JOIN leave_types o ON o.id = p.leave_type_id JOIN leave_types n ON n.organization_id = ? AND n.name = o.name
        WHERE p.organization_id = ?`, [id, id, main.id]);
    await conn.query('INSERT INTO holidays (organization_id, name, holiday_date) SELECT ?, name, holiday_date FROM holidays WHERE organization_id = ?', [id, main.id]);
    await conn.query('UPDATE users SET organization_id = ? WHERE id = ?', [id, user.id]);
    await conn.query('DELETE FROM user_roles WHERE user_id = ?', [user.id]);
    // Notices this login received while it belonged to the main company stay behind.
    await conn.query('DELETE FROM notifications WHERE user_id = ?', [user.id]);
    await conn.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name IN ('ORG_ADMIN', 'HR_ADMIN')", [user.id]);
    await conn.commit();
    console.log(`Created company ${id} "${name}" with HR admin ${email}.`);
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

main().then(() => process.exit(0)).catch(err => { console.error('Failed:', err.message); process.exit(1); });
