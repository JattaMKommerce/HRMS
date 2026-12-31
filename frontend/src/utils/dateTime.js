/** One way of writing dates and times across the HRMS: always India time, always with the day. */
const IST = { timeZone: 'Asia/Kolkata' };
const valid = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "Fri, 5 Dec 2026" */
export const formatDay = (v, fallback = '') => {
  const d = valid(v);
  return d ? d.toLocaleDateString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/, (\d{4})$/, ' $1') : fallback;
};

/** "3:05 pm" */
export const formatTime = (v, fallback = '') => {
  const clock = /^(\d{2}):(\d{2})/.exec(String(v || '')); // a plain "09:30" is already India time
  if (clock) return `${((Number(clock[1]) + 11) % 12) + 1}:${clock[2]} ${Number(clock[1]) < 12 ? 'am' : 'pm'}`;
  const d = valid(v);
  return d ? d.toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit', hour12: true }) : fallback;
};

/** "Fri, 5 Dec 2026, 3:05 pm" */
export const formatDateTime = (v, fallback = '') => (valid(v) ? `${formatDay(v)}, ${formatTime(v)}` : fallback);

/** YYYY-MM-DD of a date as this device's calendar shows it (toISOString gives the UTC day, which is yesterday before 5:30 am). */
export const toYmd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Full years completed since a YYYY-MM-DD date, as of today in India. */
export const completedYears = (ymd) => {
  if (!ymd) return 0;
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = new Date().toLocaleDateString('en-CA', IST).split('-').map(Number);
  const leap = (ty % 4 === 0 && ty % 100 !== 0) || ty % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return Math.max(0, ty - y - (tm < m || (tm === m && td < day) ? 1 : 0));
};

export const yearsText = (n) => `${n} ${n === 1 ? 'year' : 'years'}`;
