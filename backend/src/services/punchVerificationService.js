const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../config/db');

/**
 * Proof of presence for punches: a selfie and the phone's GPS position.
 * Selfies are kept outside the public uploads folder and are only served through an
 * authenticated endpoint (the employee themself, or HR/admins/managers of the same organisation).
 */
const STORAGE_ROOT = path.join(require('../config/paths').STORAGE_DIR, 'attendance-selfies');
const MAX_BYTES = 1024 * 1024;
const MANAGER_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'];

const fail = (message) => Object.assign(new Error(message), { status: 400 });

function decodeImage(dataUrl) {
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) return null;
  return { buf, ext: isJpeg ? 'jpg' : isPng ? 'png' : 'webp' };
}

class PunchVerificationService {
  async getPolicy(organizationId) {
    try {
      const [[row]] = await db.query(
        'SELECT punch_selfie_required, punch_location_required FROM organization_settings WHERE organization_id = ? LIMIT 1',
        [organizationId]
      );
      return {
        selfie_required: row ? Boolean(row.punch_selfie_required) : true,
        location_required: row ? Boolean(row.punch_location_required) : true
      };
    } catch {
      return { selfie_required: false, location_required: false };
    }
  }

  async setPolicy(organizationId, { selfie_required, location_required }) {
    const current = await this.getPolicy(organizationId);
    const next = {
      selfie_required: selfie_required === undefined ? current.selfie_required : Boolean(selfie_required),
      location_required: location_required === undefined ? current.location_required : Boolean(location_required)
    };
    await db.query(
      `INSERT INTO organization_settings (organization_id, punch_selfie_required, punch_location_required) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE punch_selfie_required = VALUES(punch_selfie_required), punch_location_required = VALUES(punch_location_required)`,
      [organizationId, next.selfie_required ? 1 : 0, next.location_required ? 1 : 0]
    );
    return next;
  }

  /**
   * Validate the selfie/location sent with a punch against the organisation policy, without touching the
   * database or disk. `error` holds a 400 with a plain message when the proof is not good enough.
   */
  check(policy, body, { source, userAgent } = {}) {
    const number = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
    const lat = number(body.location_lat);
    const lng = number(body.location_lng);
    const hasLocation = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
    const accuracy = Number(body.location_accuracy ?? NaN);
    const image = body.selfie ? decodeImage(body.selfie) : null;

    let error = null;
    if (policy.location_required && !hasLocation) error = fail('Turn on location (GPS) and allow it for this app to punch in or out.');
    else if (body.selfie && !image) error = fail('The selfie could not be read. Please take it again.');
    else if (image && image.buf.length > MAX_BYTES) error = fail('The selfie is too large. Please take it again.');
    else if (policy.selfie_required && !image) {
      error = fail(source === 'mobile' || source === 'qr'
        ? 'A selfie is needed to punch. Please update the app to the latest version if you do not see the camera.'
        : 'A selfie is needed to punch. Allow camera access and try again.');
    }
    return {
      error,
      image,
      location_lat: hasLocation ? lat : null,
      location_lng: hasLocation ? lng : null,
      location_accuracy_m: Number.isFinite(accuracy) && accuracy >= 0 ? Math.min(accuracy, 999999) : null,
      device_info: String(userAgent || '').slice(0, 250) || null
    };
  }

  /** Store a checked selfie; returns its relative path (null without one). */
  async saveSelfie(organizationId, employeeId, image) {
    if (!image) return null;
    const month = new Date().toISOString().slice(0, 7);
    const rel = path.join(String(organizationId), month, `${employeeId}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${image.ext}`);
    const abs = path.join(STORAGE_ROOT, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    await fs.promises.writeFile(abs, image.buf, { mode: 0o640 });
    return rel;
  }

  /** Drop the selfie of a punch that was not saved. */
  removeSelfie(rel) {
    if (rel) fs.promises.unlink(path.join(STORAGE_ROOT, rel)).catch(() => {});
  }

  /** Punches (with location and whether a selfie exists) for a day, for the admin view or the employee's own. */
  async listPunches(user, { date, employeeId }) {
    const isManager = (user.roles || []).some(r => MANAGER_ROLES.includes(r));
    const dayStart = new Date(`${date}T00:00:00+05:30`);
    if (Number.isNaN(dayStart.getTime())) throw fail('Invalid date');
    const params = [user.organization_id, dayStart, new Date(dayStart.getTime() + 86400000)];
    let where = 'l.organization_id = ? AND l.log_time >= ? AND l.log_time < ?';
    if (!isManager) { where += ' AND l.employee_id = ?'; params.push(user.employee_id || 0); }
    else if (employeeId) { where += ' AND l.employee_id = ?'; params.push(employeeId); }
    const [rows] = await db.query(
      `SELECT l.id, l.employee_id, l.log_time, l.log_type, l.source, l.location_lat, l.location_lng, l.location_accuracy_m,
         l.selfie_path IS NOT NULL AS has_selfie, e.first_name, e.last_name, e.employee_code, d.name AS department_name,
         ar.status AS day_status, ar.late_minutes
       FROM attendance_logs l
       JOIN employees e ON e.id = l.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN attendance_records ar ON ar.employee_id = l.employee_id AND ar.date = ?
       WHERE ${where}
       ORDER BY l.log_time DESC
       LIMIT 2000`,
      [date, ...params]
    );
    return rows.map(r => ({ ...r, has_selfie: Boolean(r.has_selfie) }));
  }

  /** Absolute file path of a punch selfie the user may see, or null. */
  async selfieFile(user, logId) {
    const [[row]] = await db.query(
      'SELECT employee_id, selfie_path FROM attendance_logs WHERE id = ? AND organization_id = ?',
      [logId, user.organization_id]
    );
    if (!row || !row.selfie_path) return null;
    const isManager = (user.roles || []).some(r => MANAGER_ROLES.includes(r));
    if (!isManager && Number(row.employee_id) !== Number(user.employee_id)) return null;
    const abs = path.resolve(STORAGE_ROOT, row.selfie_path);
    if (!abs.startsWith(STORAGE_ROOT + path.sep)) return null;
    return fs.existsSync(abs) ? abs : null;
  }
}

module.exports = new PunchVerificationService();
