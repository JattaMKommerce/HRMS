const crypto = require('crypto');
const db = require('../config/db');
const authService = require('./authService');
const smsService = require('./smsService');
const { normalizeMobile } = require('../utils/phone');
const emailService = require('./emailService');

/**
 * Passwordless sign-in: a 6-digit code sent to the person's phone by SMS or, failing that, their email. Codes are stored hashed, expire in 5 minutes, allow 5 tries,
 * and an account can request at most 3 codes per 15 minutes.
 */
const CODE_TTL_MIN = 5;
const MAX_ATTEMPTS = 5;
const MAX_PER_WINDOW = 3;
const WINDOW_MIN = 15;
const RESEND_SECONDS = 30;
const WORKING = "('active', 'probation', 'notice_period', 'on_leave')";

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const secret = () => process.env.JWT_SECRET || 'jmk-otp';
const hashCode = (challenge, code) => crypto.createHmac('sha256', secret()).update(`${challenge}:${code}`).digest('hex');
const digits = (v) => String(v || '').replace(/\D/g, '');
const maskPhone = (p) => { const d = digits(p); return d.length >= 4 ? `••••••${d.slice(-4)}` : ''; };
const maskEmail = (e) => {
  const [u, dom] = String(e || '').split('@');
  return dom ? `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${dom}` : '';
};

/** Phone number, employee ID or email -> the sign-in accounts it points to. */
async function findAccounts(identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return [];
  const select = `SELECT u.id AS user_id, u.organization_id, u.email AS user_email, u.first_name, e.phone, e.email AS emp_email
    FROM users u LEFT JOIN employees e ON e.user_id = u.id AND e.deleted_at IS NULL`;

  const phone = digits(raw);
  if (!raw.includes('@') && phone.length >= 10 && phone.length <= 13 && /^[+\d\s()-]+$/.test(raw)) {
    const last10 = phone.slice(-10);
    const where = `e.status IN ${WORKING} AND u.status <> 'suspended'`;
    try {
      const [rows] = await db.query(`${select} WHERE e.phone_last10 = ? AND ${where}`, [last10]);
      return rows;
    } catch (err) {
      if (err.code !== 'ER_BAD_FIELD_ERROR') throw err;
      // Databases without REGEXP_REPLACE (MySQL 5.7) have no phone_last10 column.
      const [rows] = await db.query(
        `${select} WHERE REPLACE(REPLACE(REPLACE(REPLACE(e.phone, ' ', ''), '-', ''), '+', ''), '(', '') LIKE ? AND ${where}`,
        [`%${last10}`]
      );
      return rows;
    }
  }
  if (raw.includes('@')) {
    const [rows] = await db.query(`${select} WHERE LOWER(u.email) = LOWER(?) LIMIT 2`, [raw]);
    return rows;
  }
  const [rows] = await db.query(
    `${select} WHERE UPPER(e.employee_code) = UPPER(?) AND e.status IN ${WORKING} LIMIT 2`,
    [raw]
  );
  return rows;
}

class OtpService {
  async request(identifier, ipAddress) {
    const accounts = await findAccounts(identifier);
    if (!accounts.length) {
      throw fail(404, 'No active account was found for that number or ID. Check it, or ask HR to add your phone number.');
    }
    if (accounts.length > 1) {
      throw fail(409, 'This number is linked to more than one account. Enter your Employee ID instead.');
    }
    const acc = accounts[0];

    const [[recent]] = await db.query(
      `SELECT COUNT(*) AS n, TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS since_last
       FROM login_otps WHERE user_id = ? AND created_at > NOW() - INTERVAL ${WINDOW_MIN} MINUTE`,
      [acc.user_id]
    );
    if (recent.n > 0 && recent.since_last !== null && recent.since_last < RESEND_SECONDS) {
      throw fail(429, `Please wait ${RESEND_SECONDS - recent.since_last} seconds before asking for another code.`, { retry_after: RESEND_SECONDS - recent.since_last });
    }
    if (recent.n >= MAX_PER_WINDOW) {
      throw fail(429, `Too many codes requested. Try again in ${WINDOW_MIN} minutes or sign in with your password.`);
    }

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const challenge = crypto.randomBytes(24).toString('hex');
    const email = acc.emp_email || acc.user_email;
    const sentTo = [];

    const mobile = acc.phone ? normalizeMobile(acc.phone) : '';
    if (mobile && smsService.isConfigured() && await smsService.sendOtp(mobile, code)) {
      sentTo.push({ channel: 'sms', to: maskPhone(acc.phone) });
    }
    if (!sentTo.length && email && await emailService.sendLoginCode(email, code, acc.first_name)) {
      sentTo.push({ channel: 'email', to: maskEmail(email) });
    }

    // Showing the code on screen is only for a developer's own machine and must be switched on explicitly.
    const devMode = process.env.OTP_DEV_MODE === 'true' && process.env.NODE_ENV !== 'production';
    if (!sentTo.length && !devMode) {
      throw fail(503, 'We could not send a code right now. Sign in with your password, or ask HR to check the SMS settings.');
    }

    await db.query(
      `INSERT INTO login_otps (user_id, challenge, code_hash, channels, expires_at, ip_address)
       VALUES (?, ?, ?, ?, NOW() + INTERVAL ${CODE_TTL_MIN} MINUTE, ?)`,
      [acc.user_id, challenge, hashCode(challenge, code), sentTo.map(s => s.channel).join(',') || 'dev', String(ipAddress || '').slice(0, 45)]
    );

    const result = { challenge, sent_to: sentTo, expires_in: CODE_TTL_MIN * 60, resend_after: RESEND_SECONDS };
    if (!sentTo.length && devMode) {
      console.log(`[OTP] No SMS/email channel available; development code for user ${acc.user_id}: ${code}`);
      result.dev_code = code;
    }
    return result;
  }

  async verify(challenge, code, ipAddress, userAgent) {
    const cleanCode = digits(code);
    if (!challenge || cleanCode.length !== 6) throw fail(400, 'Enter the 6-digit code.');

    const [[row]] = await db.query(
      `SELECT id, user_id, code_hash, attempts, expires_at > NOW() AS live, consumed_at
       FROM login_otps WHERE challenge = ? LIMIT 1`,
      [String(challenge).slice(0, 64)]
    );
    if (!row || row.consumed_at || !row.live) throw fail(400, 'This code has expired. Request a new one.');
    // Count the attempt before checking, atomically, so parallel guesses cannot skip the limit.
    const [counted] = await db.query('UPDATE login_otps SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [row.id, MAX_ATTEMPTS]);
    if (!counted.affectedRows) throw fail(429, 'Too many wrong attempts. Request a new code.');

    const expected = Buffer.from(row.code_hash, 'hex');
    const given = Buffer.from(hashCode(challenge, cleanCode), 'hex');
    if (!crypto.timingSafeEqual(expected, given)) {
      const left = MAX_ATTEMPTS - row.attempts - 1;
      throw fail(400, left > 0 ? `Incorrect code. ${left} attempt${left > 1 ? 's' : ''} left.` : 'Too many wrong attempts. Request a new code.');
    }

    // Single use: only the request that flips consumed_at may sign in.
    const [claimed] = await db.query('UPDATE login_otps SET consumed_at = NOW() WHERE id = ? AND consumed_at IS NULL', [row.id]);
    if (!claimed.affectedRows) throw fail(400, 'This code was already used. Request a new one.');

    const [[user]] = await db.query(
      'SELECT id, organization_id, email, first_name, last_name, status FROM users WHERE id = ?',
      [row.user_id]
    );
    if (!user) throw fail(400, 'Account not found.');
    try {
      await authService.assertCanSignIn(user, ipAddress, userAgent);
    } catch (err) {
      throw fail(401, err.message);
    }
    return authService.createSession(user, ipAddress, userAgent);
  }

  async purgeExpired() {
    const [r] = await db.query('DELETE FROM login_otps WHERE created_at < NOW() - INTERVAL 1 DAY');
    return r.affectedRows;
  }
}

module.exports = new OtpService();
