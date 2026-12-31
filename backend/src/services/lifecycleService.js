const db = require('../config/db');
const notificationService = require('./notificationService');
const { niceDate } = require('../utils/notifyText');
const { istDateString } = require('../utils/istTime');

/**
 * Employee lifecycle records: promotions / transfers / salary revisions ("action"), employee
 * relations cases ("relation") and full & final settlements ("settlement"). Every record keeps its
 * own dated history. An approved action changes the employee's record on its effective date.
 */
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const parse = (v, empty) => {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v) || empty; } catch { return empty; }
};
const text = (v, max, label, required = true) => {
  const s = String(v ?? '').trim();
  if (required && !s) throw bad(`${label} is required`);
  if (s.length > max) throw bad(`${label} is too long (${max} characters at most)`);
  return s;
};
const money = (v, label) => {
  const n = v === '' || v === null || v === undefined ? 0 : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 99999999) throw bad(`${label} must be a valid amount`);
  return Math.round(n * 100) / 100;
};

const ACTION_TYPES = ['Promotion', 'Transfer', 'Salary Revision', 'Role Change'];
const CASE_TYPES = ['Policy Violation', 'Warning', 'Investigation', 'Misconduct', 'Attendance Issue'];
const CASE_STATUSES = ['Under Review', 'In Progress', 'Issued', 'Warning Issued', 'Closed'];
const SETTLEMENT_FLOW = {
  Pending: ['In Process', 'Approved', 'Rejected'],
  'In Process': ['Approved', 'Rejected'],
  Approved: ['In Process', 'Completed'],
  Rejected: ['In Process'],
  Completed: []
};
const PREFIX = { action: 'EA', relation: 'ER', settlement: 'FS' };

const SELECT = `
  SELECT r.id, r.kind, r.employee_id, r.reference, r.status, DATE_FORMAT(r.event_date, '%Y-%m-%d') AS event_date,
         r.data, r.history, r.applied_at, r.created_at, r.updated_at,
         e.employee_code, e.first_name, e.last_name, d.name AS department
    FROM lifecycle_records r
    JOIN employees e ON e.id = r.employee_id
    LEFT JOIN departments d ON d.id = e.department_id`;

const shape = (r) => ({
  recordId: r.id, id: r.employee_code, rawId: r.employee_id, reference: r.reference,
  name: [r.first_name, r.last_name].filter(Boolean).join(' '), department: r.department || '',
  status: r.status, date: r.event_date, appliedAt: r.applied_at, createdAt: r.created_at,
  history: parse(r.history, []), ...parse(r.data, {})
});

const entry = (actor, action, note) => ({ at: new Date().toISOString(), by: actor.name, action, note: note || '' });

async function employee(organizationId, id, conn = db) {
  const [[emp]] = await conn.query(
    `SELECT e.*, DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joined, d.name AS department_name, g.name AS designation_name
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id
      WHERE e.id = ? AND e.organization_id = ? AND e.deleted_at IS NULL`, [Number(id) || 0, organizationId]);
  if (!emp) throw bad('Please choose an employee', id ? 404 : 400);
  return emp;
}

async function list(organizationId, kind) {
  if (kind === 'action') await applyDue(organizationId);
  const [rows] = await db.query(`${SELECT} WHERE r.organization_id = ? AND r.kind = ? ORDER BY r.id DESC`, [organizationId, kind]);
  return rows.map(shape);
}

async function one(organizationId, kind, id, conn = db) {
  const [[row]] = await conn.query(`${SELECT} WHERE r.organization_id = ? AND r.kind = ? AND r.id = ?`, [organizationId, kind, Number(id) || 0]);
  if (!row) throw bad('Record not found', 404);
  return shape(row);
}

async function insert(organizationId, kind, employeeId, status, eventDate, data, actor, note) {
  const [res] = await db.query(
    `INSERT INTO lifecycle_records (organization_id, kind, employee_id, status, event_date, data, history, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [organizationId, kind, employeeId, status, eventDate, JSON.stringify(data), JSON.stringify([entry(actor, note)]), actor.id]);
  await db.query('UPDATE lifecycle_records SET reference = ? WHERE id = ?',
    [`${PREFIX[kind]}-${istDateString().slice(0, 4)}-${String(res.insertId).padStart(4, '0')}`, res.insertId]);
  return one(organizationId, kind, res.insertId);
}

/** Run `change(record, conn)` on a locked record and save what it returns. */
async function update(organizationId, kind, id, change) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[lock]] = await conn.query('SELECT id, data, history FROM lifecycle_records WHERE id = ? AND organization_id = ? AND kind = ? FOR UPDATE',
      [Number(id) || 0, organizationId, kind]);
    if (!lock) throw bad('Record not found', 404);
    const record = await one(organizationId, kind, id, conn);
    const next = await change(record, conn);
    await conn.query(
      `UPDATE lifecycle_records SET status = ?, event_date = ?, data = ?, history = ?, applied_at = ? WHERE id = ?`,
      [next.status || record.status, next.eventDate || record.date, JSON.stringify({ ...parse(lock.data, {}), ...next.data }),
        JSON.stringify([...record.history, next.entry]), next.appliedAt || record.appliedAt || null, lock.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return one(organizationId, kind, id);
}

// ── Employee actions ──────────────────────────────────────────────────────
async function createAction(organizationId, body, actor) {
  if (!ACTION_TYPES.includes(body.type)) throw bad('Choose the type of action');
  if (!isYmd(body.effective)) throw bad('Please pick a valid effective date');
  const emp = await employee(organizationId, body.employeeId);
  const data = { type: body.type, effective: body.effective, reason: text(body.reason, 1000, 'Reason') };

  if (body.type === 'Salary Revision') {
    const salary = Number(String(body.proposed ?? '').replace(/[₹,\s]/g, ''));
    if (!(salary > 0 && salary <= 99999999)) throw bad('Enter the new monthly gross salary as a number');
    Object.assign(data, {
      value: salary, proposed: `${rupees(salary)} per month`,
      current: Number(emp.gross_salary) > 0 ? `${rupees(emp.gross_salary)} per month` : 'Not set'
    });
  } else if (body.type === 'Transfer') {
    const [[dept]] = await db.query('SELECT id, name FROM departments WHERE organization_id = ? AND name = ? AND deleted_at IS NULL',
      [organizationId, text(body.proposed, 100, 'New department')]);
    if (!dept) throw bad('Choose one of your departments');
    if (dept.id === emp.department_id) throw bad('The employee is already in that department');
    Object.assign(data, { value: dept.id, proposed: dept.name, current: emp.department_name || 'Not set' });
  } else {
    const title = text(body.proposed, 100, 'New designation');
    if (title.toLowerCase() === String(emp.designation_name || '').toLowerCase()) throw bad('That is already the employee’s designation');
    Object.assign(data, { value: title, proposed: title, current: emp.designation_name || 'Not set' });
  }

  const [open] = await db.query("SELECT data FROM lifecycle_records WHERE organization_id = ? AND kind = 'action' AND employee_id = ? AND status = 'Pending Approval'",
    [organizationId, emp.id]);
  if (open.some(r => parse(r.data, {}).type === data.type)) throw bad(`A ${data.type.toLowerCase()} for this employee is already waiting for approval`, 409);

  const record = await insert(organizationId, 'action', emp.id, 'Pending Approval', data.effective, data, actor, 'Initiated');
  await notificationService.notifyAdmins(organizationId, {
    title: `Approval needed: ${data.type} for ${record.name}`,
    message: `${data.current} to ${data.proposed}, effective ${niceDate(data.effective)}. Initiated by ${actor.name}.`,
    type: 'employee_action', actionUrl: '/app/lifecycle/actions'
  }, { excludeUserId: actor.id });
  return record;
}

/** Put an approved action into the employee's record. */
async function applyAction(conn, organizationId, record) {
  if (record.type === 'Transfer') {
    await conn.query('UPDATE employees SET department_id = ? WHERE id = ? AND organization_id = ?', [record.value, record.rawId, organizationId]);
  } else if (record.type === 'Salary Revision') {
    const [[e]] = await conn.query('SELECT gross_salary FROM employees WHERE id = ? FOR UPDATE', [record.rawId]);
    const ratio = Number(e.gross_salary) > 0 ? record.value / Number(e.gross_salary) : 1;
    await conn.query( // the parts of the salary keep their share of the new total
      `UPDATE employees SET gross_salary = ?, basic_salary = ROUND(basic_salary * ?, 2), hra = ROUND(hra * ?, 2),
         special_allowance = ROUND(special_allowance * ?, 2), other_allowance = ROUND(other_allowance * ?, 2) WHERE id = ? AND organization_id = ?`,
      [record.value, ratio, ratio, ratio, ratio, record.rawId, organizationId]);
  } else {
    const [g] = await conn.query(
      'INSERT INTO designations (organization_id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), deleted_at = NULL',
      [organizationId, record.value]);
    await conn.query('UPDATE employees SET designation_id = ? WHERE id = ? AND organization_id = ?', [g.insertId, record.rawId, organizationId]);
  }
}

async function decideAction(organizationId, id, status, note, actor) {
  if (!['Approved', 'Rejected'].includes(status)) throw bad('Choose approve or reject');
  const record = await update(organizationId, 'action', id, async (r, conn) => {
    if (r.status !== 'Pending Approval') throw bad(`This action is already ${r.status.toLowerCase()}`, 409);
    const now = status === 'Approved' && r.effective <= istDateString();
    if (now) await applyAction(conn, organizationId, r);
    return { status, appliedAt: now ? new Date() : null, entry: entry(actor, status, text(note, 500, 'Note', false)) };
  });
  if (status === 'Approved') {
    await notificationService.notifyEmployee(record.rawId, {
      title: `Your ${record.type.toLowerCase()} has been approved`,
      message: `${record.current} to ${record.proposed}, effective ${niceDate(record.effective)}. Please contact HR if you have any questions.`,
      type: 'employee_action', actionUrl: '/app/employee/profile'
    });
  }
  return record;
}

/** Approved actions whose effective date has arrived. Safe to call often. */
async function applyDue(organizationId = null) {
  const [due] = await db.query(
    `SELECT id, organization_id FROM lifecycle_records WHERE kind = 'action' AND status = 'Approved' AND applied_at IS NULL AND event_date <= ?
       ${organizationId ? 'AND organization_id = ?' : ''} ORDER BY event_date, id`,
    organizationId ? [istDateString(), organizationId] : [istDateString()]);
  for (const row of due) {
    await update(row.organization_id, 'action', row.id, async (r, conn) => {
      if (r.appliedAt) throw bad('Already applied', 409);
      await applyAction(conn, row.organization_id, r);
      return { appliedAt: new Date(), entry: entry({ name: 'HRMS' }, 'Took effect', 'Employee record updated on the effective date') };
    }).catch(err => console.warn(`[Lifecycle] action ${row.id} not applied:`, err.message));
  }
  return due.length;
}

// ── Employee relations cases ──────────────────────────────────────────────
async function createCase(organizationId, body, actor) {
  if (!CASE_TYPES.includes(body.caseType)) throw bad('Choose the type of case');
  if (!isYmd(body.date)) throw bad('Please pick a valid incident date');
  if (body.date > istDateString()) throw bad('The incident date cannot be in the future');
  const emp = await employee(organizationId, body.employeeId);
  const data = {
    caseType: body.caseType, reason: text(body.reason, 255, 'Reason'), description: text(body.description, 4000, 'Description', false),
    assignedTo: text(body.assignedTo, 150, 'Assigned to'), shared: Boolean(body.notifyEmployee)
  };
  const record = await insert(organizationId, 'relation', emp.id, 'Under Review', body.date, data, actor, 'Case opened');
  if (data.shared) await tellCase(record, `A ${data.caseType.toLowerCase()} case (${record.reference}) has been opened: ${data.reason}.`);
  return record;
}

const tellCase = (record, message) => notificationService.notifyEmployee(record.rawId, {
  title: `Employee relations: case ${record.reference}`,
  message: `${message} Please contact HR if you have any questions.`,
  type: 'employee_relations', actionUrl: '/app/employee/inbox'
});

async function updateCase(organizationId, id, body, actor) {
  if (!CASE_STATUSES.includes(body.status)) throw bad('Choose a valid case status');
  const note = text(body.note, 1000, 'Note', false);
  let changed = false;
  const record = await update(organizationId, 'relation', id, async (r) => {
    changed = r.status !== body.status;
    if (!changed && !note) throw bad('Add a note or choose a new status');
    // A formal warning always reaches the employee.
    return { status: body.status, data: { shared: r.shared || body.status === 'Warning Issued' }, entry: entry(actor, changed ? body.status : 'Note added', note) };
  });
  if (changed && record.shared) await tellCase(record, `The case status is now "${record.status}".`);
  return record;
}

// ── Full & final settlement ───────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Starting figures for a settlement, from the employee's own salary, leave, assets and payroll. */
async function suggestSettlement(organizationId, employeeId, lastDay) {
  const emp = await employee(organizationId, employeeId);
  const [[exit]] = await db.query(
    "SELECT DATE_FORMAT(last_working_date, '%Y-%m-%d') AS last_day, checklist, status FROM offboarding WHERE employee_id = ? AND organization_id = ? ORDER BY id DESC LIMIT 1",
    [emp.id, organizationId]);
  const day = isYmd(lastDay) ? lastDay : (exit?.last_day || istDateString());
  const [y, m, d] = day.split('-').map(Number);
  const gross = Number(emp.gross_salary) || 0;
  const [[paid]] = emp.user_id ? await db.query(
    `SELECT p.id FROM payslips p JOIN payroll_runs r ON r.id = p.payroll_run_id
      WHERE p.user_id = ? AND r.run_year = ? AND r.run_month IN (?, ?)`, [emp.user_id, y, MONTHS[m - 1], String(m)]) : [[]];
  const [[leave]] = await db.query(
    `SELECT COALESCE(SUM(GREATEST(b.allocated + b.carried_forward - b.used, 0)), 0) AS days
       FROM leave_balances b JOIN leave_types t ON t.id = b.leave_type_id
      WHERE b.employee_id = ? AND b.year = ? AND (t.name LIKE '%earned%' OR t.name LIKE '%privilege%')`, [emp.id, y]);
  const [assets] = await db.query('SELECT name, asset_tag FROM assets WHERE organization_id = ? AND assigned_employee_id = ?', [organizationId, emp.id]);
  const account = String(emp.account_number || '');
  return {
    lastWorkingDay: day,
    salary: paid ? 0 : Math.round(gross * d / new Date(Date.UTC(y, m, 0)).getUTCDate()),
    salaryNote: paid ? `Payroll for ${MONTHS[m - 1]} ${y} already includes this salary` : `${d} day(s) of ${MONTHS[m - 1]} at ${rupees(gross)} per month`,
    leaveEncashment: Math.round(gross / 30 * Number(leave.days)), leaveDays: Number(leave.days),
    otherDeductions: Number(emp.advances) || 0,
    bankAccount: account ? `${emp.bank_name || 'Bank'} - ${account.slice(-4)}` : '',
    assets: assets.map(a => [a.name, a.asset_tag].filter(Boolean).join(' · '))
  };
}

function settlementData(body) {
  if (!isYmd(body.lastWorkingDay)) throw bad('Please pick a valid last working day');
  const data = {
    lastWorkingDay: body.lastWorkingDay,
    salary: money(body.salary, 'Salary due'), leaveEncashment: money(body.leaveEncashment, 'Leave encashment'), bonus: money(body.bonus, 'Bonus'),
    lop: money(body.lop, 'Loss of pay'), assetRecovery: money(body.assetRecovery, 'Asset recovery'), otherDeductions: money(body.otherDeductions, 'Other deductions'),
    bankAccount: text(body.bankAccount, 150, 'Bank account', false)
  };
  data.grossEarnings = data.salary + data.leaveEncashment + data.bonus;
  data.totalDeductions = data.lop + data.assetRecovery + data.otherDeductions;
  data.net = Math.max(0, Math.round((data.grossEarnings - data.totalDeductions) * 100) / 100);
  data.dues = [['Salary', data.salary], ['Leave encashment', data.leaveEncashment], ['Bonus', data.bonus]].filter(x => x[1] > 0).map(x => x[0]).join(', ') || 'No dues';
  return data;
}

async function listSettlements(organizationId) {
  const rows = await list(organizationId, 'settlement');
  if (!rows.length) return rows;
  const [exits] = await db.query('SELECT employee_id, checklist FROM offboarding WHERE organization_id = ? AND employee_id IN (?) ORDER BY id',
    [organizationId, rows.map(r => r.rawId)]);
  const clearance = Object.fromEntries(exits.map(x => [x.employee_id, parse(x.checklist, [])]));
  return rows.map(r => ({ ...r, clearance: (clearance[r.rawId] || []).map(c => ({ label: c.label, done: Boolean(c.done) })) }));
}

async function createSettlement(organizationId, body, actor) {
  const emp = await employee(organizationId, body.employeeId);
  const data = settlementData(body);
  if (data.lastWorkingDay < emp.joined) throw bad('The last working day is before the joining date');
  const [[open]] = await db.query("SELECT reference FROM lifecycle_records WHERE organization_id = ? AND kind = 'settlement' AND employee_id = ? AND status <> 'Rejected'",
    [organizationId, emp.id]);
  if (open) throw bad(`This employee already has a settlement (${open.reference})`, 409);
  return insert(organizationId, 'settlement', emp.id, 'Pending', data.lastWorkingDay, data, actor, 'Settlement calculated');
}

async function editSettlement(organizationId, id, body, actor) {
  const data = settlementData(body);
  return update(organizationId, 'settlement', id, async (r) => {
    if (r.status === 'Completed') throw bad('A paid settlement cannot be changed', 409);
    return { status: 'In Process', eventDate: data.lastWorkingDay, data, entry: entry(actor, 'Recalculated', `Net payable ${rupees(data.net)}`) };
  });
}

async function moveSettlement(organizationId, id, status, note, actor) {
  const record = await update(organizationId, 'settlement', id, async (r) => {
    if (!(SETTLEMENT_FLOW[r.status] || []).includes(status)) {
      throw bad(status === 'Completed' ? 'Approve the settlement before marking it as paid' : `A settlement that is ${r.status.toLowerCase()} cannot be moved to ${status || 'that status'}`, 409);
    }
    return { status, entry: entry(actor, status === 'Completed' ? 'Marked as paid' : status, text(note, 500, 'Note', false)) };
  });
  if (['Approved', 'Completed'].includes(status)) {
    await notificationService.notifyEmployee(record.rawId, {
      title: status === 'Completed' ? 'Your full and final settlement has been paid' : 'Your full and final settlement is approved',
      message: `Net settlement: ${rupees(record.net)}. Last working day: ${niceDate(record.lastWorkingDay)}. Please contact HR if you have any questions.`,
      type: 'settlement', actionUrl: '/app/employee/inbox'
    });
  }
  return record;
}

/** People to choose from, for the pickers on the lifecycle and payroll screens. */
async function people(organizationId) {
  const [rows] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.employee_code, e.email, e.profile_image_url, e.status, e.gross_salary,
            d.name AS department_name, g.name AS designation_name
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id
      WHERE e.organization_id = ? AND e.deleted_at IS NULL ORDER BY e.first_name, e.last_name`, [organizationId]);
  const [departments] = await db.query('SELECT name FROM departments WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name', [organizationId]);
  const [designations] = await db.query('SELECT name FROM designations WHERE organization_id = ? AND deleted_at IS NULL ORDER BY name', [organizationId]);
  return { employees: rows, departments: departments.map(x => x.name), designations: designations.map(x => x.name) };
}

module.exports = {
  list, listSettlements, people, createAction, decideAction, applyDue, createCase, updateCase,
  suggestSettlement, createSettlement, editSettlement, moveSettlement
};
