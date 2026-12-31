const db = require('../config/db');

/**
 * ESI, professional tax and overtime in payroll. Each has an on/off switch in Payroll settings and is off
 * until someone switches it on. They are added to a payslip as extra earning and deduction lines.
 */
const SWITCHES = ['is_esi_enabled', 'is_professional_tax_enabled', 'is_overtime_enabled'];
const ESI_SALARY_LIMIT = 21000;
const MIN_OVERTIME_MINUTES = 30; // a few minutes past the shift is not overtime

const isOn = (v) => v === true || v === 1 || v === '1' || v === 'true';
const parse = (v) => { try { return (typeof v === 'string' ? JSON.parse(v) : v) || {}; } catch { return {}; } };
const number = (v, fallback) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? fallback : Number(v));

/** A plain message when a figure makes no sense, otherwise null. */
function check(body) {
  const limits = { esic_percentage: [0, 100, 'ESI percentage'], professional_tax: [0, 100000, 'Professional tax'],
    professional_tax_min_salary: [0, 1e8, 'The professional tax salary limit'], overtime_multiplier: [1, 5, 'Overtime multiplier'] };
  for (const [key, [min, max, label]] of Object.entries(limits)) {
    const v = body[key];
    if (v === undefined || v === null || v === '') continue;
    if (!Number.isFinite(Number(v)) || Number(v) < min || Number(v) > max) return `${label} must be between ${min} and ${max}.`;
  }
  return null;
}

async function rulesFor(organizationId) {
  const [[row]] = await db.query('SELECT settings_data, working_hours_per_day FROM organization_settings WHERE organization_id = ?', [organizationId]);
  const s = parse(row?.settings_data);
  return {
    esi: isOn(s.is_esi_enabled), esiPercent: number(s.esic_percentage, 0.75),
    professionalTax: isOn(s.is_professional_tax_enabled), taxAmount: number(s.professional_tax, 200), taxFrom: number(s.professional_tax_min_salary, 25000),
    overtime: isOn(s.is_overtime_enabled), multiplier: number(s.overtime_multiplier, 1.5), hoursPerDay: number(row?.working_hours_per_day, 8) || 8
  };
}

/** Overtime minutes per employee for a month: what HR recorded for the day, otherwise the time worked beyond the full shift. */
async function overtimeMinutes(organizationId, month, year, rules) {
  const [rows] = await db.query(
    `SELECT a.employee_id, a.date, a.overtime_minutes, a.work_duration_minutes, MAX(s.start_time) AS start_time, MAX(s.end_time) AS end_time
       FROM attendance_records a
       LEFT JOIN work_schedules ws ON ws.employee_id = a.employee_id AND ws.organization_id = a.organization_id
       LEFT JOIN shifts s ON s.id = ws.shift_id
      WHERE a.organization_id = ? AND MONTH(a.date) = ? AND YEAR(a.date) = ?
      GROUP BY a.id, a.employee_id, a.date, a.overtime_minutes, a.work_duration_minutes`, [organizationId, month, year]);
  const clock = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const total = {};
  for (const r of rows) {
    const shift = r.start_time && r.end_time ? (clock(r.end_time) - clock(r.start_time) + 1440) % 1440 : 0; // night shifts end the next day
    const extra = Number(r.overtime_minutes) || Math.max(0, (Number(r.work_duration_minutes) || 0) - (shift || rules.hoursPerDay * 60));
    if (extra >= MIN_OVERTIME_MINUTES) total[r.employee_id] = (total[r.employee_id] || 0) + extra;
  }
  return total;
}

/** The payslip lines these rules add for one employee. */
function linesFor(rules, { gross, lossOfPay, daysInMonth, minutes = 0 }) {
  if (!(gross > 0)) return [];
  const lines = [];
  const overtime = rules.overtime && minutes > 0
    ? Math.round((gross / daysInMonth / rules.hoursPerDay) * (minutes / 60) * rules.multiplier) : 0;
  if (overtime > 0) lines.push({ kind: 'earning', type: 'Overtime', amount: overtime, reason: `${Math.floor(minutes / 60)} h ${minutes % 60} min` });
  const earned = Math.max(0, gross - lossOfPay) + overtime;
  if (rules.esi && gross <= ESI_SALARY_LIMIT && earned > 0) {
    const amount = Math.ceil(Number((earned * rules.esiPercent / 100).toFixed(4))); // ESI is rounded up to the next rupee
    if (amount > 0) lines.push({ kind: 'deduction', type: 'ESI', amount });
  }
  if (rules.professionalTax && gross >= rules.taxFrom && earned > 0 && rules.taxAmount > 0) {
    lines.push({ kind: 'deduction', type: 'Professional tax', amount: Math.min(rules.taxAmount, earned) });
  }
  return lines;
}

module.exports = { SWITCHES, isOn, parse, check, rulesFor, overtimeMinutes, linesFor };
