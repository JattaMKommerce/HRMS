/**
 * Wording helpers for messages sent to employees (notifications and inbox).
 * Keep messages in plain professional English: no raw status codes, no emojis.
 */

/** "Tue, 8 Dec 2026" from a Date or a YYYY-MM-DD string (date-only strings are not shifted by time zones). */
function niceDate(value) {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value === 'string' ? value : '');
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: m ? 'UTC' : 'Asia/Kolkata' });
}

/** "notice_period" -> "Notice period", "PRESENT" -> "Present". */
function humanize(value) {
  const s = String(value || '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

const days = n => `${Number(n)} ${Number(n) === 1 ? 'day' : 'days'}`;

module.exports = { niceDate, humanize, days };
