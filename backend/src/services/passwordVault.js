const crypto = require('crypto');
const db = require('../config/db');

/**
 * Keeps a readable copy of each sign-in password so HR admins can look it up in the HRMS, as the
 * company asked. The copy is encrypted with AES-256-GCM using PASSWORD_VAULT_KEY (falls back to a
 * key derived from JWT_SECRET; changing that secret makes old copies unreadable, so HR would reset
 * them). Bcrypt hashes in users.password_hash remain the only thing used to sign in.
 */
function key() {
  const secret = process.env.PASSWORD_VAULT_KEY || process.env.JWT_SECRET || 'jmk-dev-vault';
  return crypto.createHash('sha256').update(`password-vault:${secret}`).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}

function decrypt(stored) {
  try {
    const [v, iv, tag, data] = String(stored || '').split(':');
    if (v !== 'v1') return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch (e) {
    return null;
  }
}

/**
 * Record a password that was just set. A temporary (HR-generated) password makes the person create
 * their own at the next sign-in.
 * @param conn a pool or a transaction connection
 */
async function record(conn, userId, plain, { temporary }) {
  // The time comes from the app (sent as UTC) rather than MySQL's NOW(), so it reads back correctly
  // whatever timezone the database server runs in.
  const now = new Date();
  // Nobody can look up the developer's password, so no readable copy of it is kept.
  const [dev] = await (conn || db).query(
    "SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'SUPER_ADMIN' LIMIT 1", [userId]);
  const copy = dev.length ? null : encrypt(plain);
  await (conn || db).query(
    `UPDATE users SET password_enc = ?, must_change_password = ?,
       password_changed_at = ${temporary ? 'password_changed_at' : '?'}, password_set_at = ?
     WHERE id = ?`,
    temporary ? [copy, 1, now, userId] : [copy, 0, now, now, userId]
  );
}

/** What HR sees for one account. */
async function lookup(userId) {
  const [[row]] = await db.query(
    'SELECT password_enc, must_change_password, password_changed_at, password_set_at FROM users WHERE id = ?',
    [userId]
  );
  if (!row) return null;
  return {
    password: row.password_enc ? decrypt(row.password_enc) : null,
    is_temporary: Boolean(row.must_change_password),
    changed_by_employee_at: row.password_changed_at,
    set_at: row.password_set_at
  };
}

module.exports = { encrypt, decrypt, record, lookup };
