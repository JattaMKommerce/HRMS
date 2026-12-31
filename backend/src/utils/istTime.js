const db = require('../config/db');

/** A Date whose local fields (getHours, getDay, ...) read as India time for the given instant. */
function toIst(instant = new Date()) {
  return new Date(instant.getTime() + (330 + instant.getTimezoneOffset()) * 60000);
}

/** Current time as a Date whose local fields read as India time. */
function istNow() {
  return toIst(new Date());
}

/** YYYY-MM-DD for an istNow()-style date. */
function istDateString(d = istNow()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Hour of day in India as a decimal (10:30 → 10.5). */
function istHour(d = istNow()) {
  return d.getHours() + d.getMinutes() / 60;
}

/** HH:MM:SS in India for a real instant. */
function istTimeString(instant = new Date()) {
  const d = toIst(instant);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
}

/** YYYY-MM-DD in India for a real instant. */
function istDateOf(instant = new Date()) {
  return istDateString(toIst(instant));
}

/**
 * A real instant from what a form sends: "YYYY-MM-DD HH:MM[:SS]" (India wall-clock time), "HH:MM" on the
 * given date, or a full ISO time with a zone. Returns null when empty and throws a 400 when unreadable.
 */
function istInstant(value, date) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return value;
  const text = String(value).trim();
  const full = /^\d{2}:\d{2}(:\d{2})?$/.test(text) && date ? `${date} ${text}` : text;
  const wall = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?$/.exec(full);
  const instant = new Date(wall ? `${wall[1]}T${wall[2]}${wall[3] || ':00'}+05:30` : full);
  if (Number.isNaN(instant.getTime())) throw Object.assign(new Error('Please enter a valid time'), { status: 400 });
  return instant;
}

/** Not a Sunday and not an active holiday of the organisation. */
async function isWorkingDay(organizationId, d = istNow()) {
  if (d.getDay() === 0) return false;
  try {
    const [rows] = await db.query(
      'SELECT id FROM holidays WHERE organization_id = ? AND holiday_date = ? AND (is_active IS NULL OR is_active = 1) LIMIT 1',
      [organizationId, istDateString(d)]
    );
    return rows.length === 0;
  } catch {
    return true;
  }
}

module.exports = { toIst, istNow, istDateString, istDateOf, istTimeString, istHour, istInstant, isWorkingDay };
