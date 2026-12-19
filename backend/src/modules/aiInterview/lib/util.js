const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}
const fail = (status, message, extra) => new HttpError(status, message, extra);

const parseJson = (value, fallback = null) => {
  if (value == null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};
const toJson = (value) => (value == null ? null : JSON.stringify(value));

const clip = (value, max) => {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
};

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

const EMAIL_RE = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[a-z]{2,}$/i;
const normalizeEmail = (value) => {
  const s = String(value ?? '').trim().toLowerCase().replace(/^mailto:/, '');
  return EMAIL_RE.test(s) ? s : null;
};

/** Indian numbers as +91XXXXXXXXXX; anything else kept as digits with a leading + if it had one. */
const normalizePhone = (value) => {
  if (value == null) return null;
  let s = String(value).trim();
  if (!s) return null;
  if (/e\+?\d+$/i.test(s) && !Number.isNaN(Number(s))) s = BigInt(Math.round(Number(s))).toString(); // Excel scientific notation
  const plus = s.startsWith('+');
  const digits = s.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  return (plus ? '+' : '') + digits;
};

const addDays = (date, days) => new Date(date.getTime() + days * 86400000);
const toDate = (value) => (value == null ? null : value instanceof Date ? value : new Date(value));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const intParam = (value, name = 'id') => {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw fail(400, `Invalid ${name}`);
  return n;
};

module.exports = {
  HttpError,
  fail,
  parseJson,
  toJson,
  clip,
  randomToken,
  sha256,
  normalizeEmail,
  normalizePhone,
  addDays,
  toDate,
  sleep,
  asyncRoute,
  intParam,
};
