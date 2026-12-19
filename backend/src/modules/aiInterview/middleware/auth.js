const crypto = require('crypto');
const { config } = require('../config');
const { fail } = require('../lib/util');

/**
 * Who may do what, in HRMS roles (signing in is the HRMS's own authenticate middleware):
 *   SUPER_ADMIN, ORG_ADMIN  everything: question sets, invites, review, founder score, final decision,
 *                           deleting recordings, the audit log
 *   HR_ADMIN                question sets, import and invite candidates, review evidence and override AI
 *                           ratings, practical-case scores
 *   MANAGER                 read reports, practical-case scores
 * Employees and the other roles do not see AI interviews at all.
 */
const PERMISSIONS = {
  manage_sets: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'],
  manage_settings: ['SUPER_ADMIN', 'ORG_ADMIN'],
  view_audit: ['SUPER_ADMIN', 'ORG_ADMIN'],
  invite: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'],
  review: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'],
  view_reports: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'],
  score_founder: ['SUPER_ADMIN', 'ORG_ADMIN'],
  score_practical: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'],
  decide: ['SUPER_ADMIN', 'ORG_ADMIN'],
  delete_media: ['SUPER_ADMIN', 'ORG_ADMIN'],
};
const ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'];

const can = (user, permission) => !!user && (user.roles || []).some((r) => (PERMISSIONS[permission] || []).includes(r));
const permissionsOf = (user) => Object.keys(PERMISSIONS).filter((p) => can(user, p));

/** After the HRMS authenticate middleware: only the roles above get into the module. */
const requireModuleAccess = (req, _res, next) => next(can(req.user, 'view_reports') ? undefined : fail(403, 'Your role does not have access to AI interviews.'));

const requirePermission = (permission) => (req, _res, next) => next(can(req.user, permission) ? undefined : fail(403, 'Your role does not allow this.'));

/**
 * Recordings are played by <audio>/<video> elements, which cannot send an Authorization header, so the
 * report hands out short-lived URLs signed for one recording, one user and one organisation. The path is
 * relative to the API base (the web app puts its API address in front).
 */
function signMedia(attemptId, user, ttlSec = 2 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const u = Number(user.id);
  const o = Number(user.organization_id);
  const sig = crypto.createHmac('sha256', config.mediaSecret).update(`${attemptId}.${u}.${o}.${exp}`).digest('base64url');
  return `/ai-interviews/media/attempts/${attemptId}?u=${u}&o=${o}&exp=${exp}&sig=${sig}`;
}

function verifyMedia(attemptId, userId, orgId, exp, sig) {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Date.now() / 1000) return false;
  const expected = crypto.createHmac('sha256', config.mediaSecret).update(`${attemptId}.${Number(userId)}.${Number(orgId)}.${expNum}`).digest('base64url');
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { ROLES, PERMISSIONS, can, permissionsOf, requireModuleAccess, requirePermission, signMedia, verifyMedia };
