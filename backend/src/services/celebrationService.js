const db = require('../config/db');
const { istDateString } = require('../utils/istTime');

const ACTIVE = ['active', 'probation', 'notice_period', 'on_leave'];
const DAY = 864e5;
const KINDS = [
  ['birthday', 'born'],
  ['work_anniversary', 'joined'],
  ['wedding_anniversary', 'wedded']
];

const utc = (ymd) => Date.parse(`${ymd}T00:00:00Z`);
const addDays = (ymd, n) => new Date(utc(ymd) + n * DAY).toISOString().slice(0, 10);
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The date an event falls on in a given year. 29 February is celebrated on 28 February in other years. */
function inYear(ymd, year) {
  const md = String(ymd).slice(5, 10);
  return `${year}-${md === '02-29' && !isLeap(year) ? '02-28' : md}`;
}

/** The next time a yearly event comes round, counting `from` itself (so it works across New Year). */
function nextOccurrence(ymd, from) {
  const year = Number(from.slice(0, 4));
  const thisYear = inYear(ymd, year);
  return thisYear >= from ? thisYear : inYear(ymd, year + 1);
}

/** Full years completed between a date and `on`. */
function completedYears(ymd, on) {
  const year = Number(on.slice(0, 4));
  return Math.max(0, year - Number(String(ymd).slice(0, 4)) - (inYear(ymd, year) > on ? 1 : 0));
}

const yearsText = (n) => `${n} ${n === 1 ? 'year' : 'years'}`;

async function people(organizationId) {
  const [rows] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.employee_code, e.profile_image_url, d.name AS department,
            DATE_FORMAT(e.date_of_birth, '%Y-%m-%d') AS born,
            DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joined,
            IF(LOWER(COALESCE(e.marital_status, '')) IN ('divorced', 'widowed'), NULL, DATE_FORMAT(e.wedding_anniversary, '%Y-%m-%d')) AS wedded
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.organization_id = ? AND e.deleted_at IS NULL AND (e.status IS NULL OR e.status IN (?))`,
    [organizationId, ACTIVE]
  );
  return rows.map(r => ({ ...r, name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() }));
}

function eventsFor(rows, from, days) {
  const until = addDays(from, days);
  const events = [];
  for (const p of rows) {
    for (const [kind, field] of KINDS) {
      if (!p[field] || p[field] > from) continue;
      const date = nextOccurrence(p[field], from);
      if (date > until) continue;
      const event = { kind, date, employee_id: p.id, name: p.name, code: p.employee_code, department: p.department, photo: p.profile_image_url };
      if (kind === 'work_anniversary') {
        event.years = completedYears(p.joined, date);
        if (event.years < 1) continue;
      }
      events.push(event);
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** Birthdays, work anniversaries and wedding anniversaries from today through the next `days` days. */
async function upcoming(organizationId, days = 30, from = istDateString()) {
  return eventsFor(await people(organizationId), from, days);
}

/**
 * What everyone in the company sees: today's wishes, what is coming, years completed by each
 * employee and recent achievement posts. Birth and wedding years are never sent out.
 */
async function getCelebrations(organizationId, { days = 30 } = {}) {
  const today = istDateString();
  const rows = await people(organizationId);
  const events = eventsFor(rows, today, days);
  const milestones = rows
    .filter(p => p.joined && p.joined <= today)
    .map(p => ({ employee_id: p.id, name: p.name, department: p.department, photo: p.profile_image_url, years: completedYears(p.joined, today), joined: p.joined }))
    .filter(p => p.years >= 1)
    .sort((a, b) => a.joined.localeCompare(b.joined));
  const [achievements] = await db.query(
    `SELECT p.id, p.content, p.post_type, p.created_at, u.first_name, u.last_name
       FROM social_posts p LEFT JOIN users u ON u.id = p.author_id
      WHERE p.organization_id = ? AND p.deleted_at IS NULL AND p.post_type IN ('achievement', 'milestone')
        AND p.created_at >= NOW() - INTERVAL 90 DAY
      ORDER BY p.created_at DESC LIMIT 5`, [organizationId]).catch(() => [[]]);
  const [runs] = await db.query(
    "SELECT job_key, ran_at FROM automation_runs WHERE organization_id = ? AND run_date = ? AND result LIKE 'Wished%'", [organizationId, today]).catch(() => [[]]);
  const wishedAt = Object.fromEntries(runs.map(r => [r.job_key, r.ran_at]));
  return {
    today,
    today_events: events.filter(e => e.date === today).map(e => ({ ...e, wished_at: wishedAt[e.kind] || null })),
    upcoming: events.filter(e => e.date > today),
    milestones,
    achievements: achievements.map(a => ({
      id: a.id, type: a.post_type, text: String(a.content || '').slice(0, 220), at: a.created_at,
      by: [a.first_name, a.last_name].filter(Boolean).join(' ')
    }))
  };
}

module.exports = { getCelebrations, upcoming, nextOccurrence, completedYears, yearsText };
