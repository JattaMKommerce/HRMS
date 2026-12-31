// Payroll runs store the month by name ("December"); older rows may hold its number.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "December" from "December", "12" or 12. */
const monthName = (value) => MONTHS[Number(value) - 1] || String(value || '');

/** SQL that puts a run_month column in calendar order (names alone would sort alphabetically). */
const monthOrder = (column) => `COALESCE(NULLIF(FIELD(${column}, ${MONTHS.map(m => `'${m}'`).join(', ')}), 0), ${column} + 0)`;

module.exports = { MONTHS, monthName, monthOrder };
