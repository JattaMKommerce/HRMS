const { AsyncLocalStorage } = require('async_hooks');
const db = require('../config/db');

/**
 * Who is acting. While the company tests the HRMS, several people share one admin login, so the web
 * app asks each person for their name and sends it with every request (X-Actor-Name). This puts
 * that name where the activity log can read it, and records every successful change (add, edit,
 * delete, approve…) so anyone can see who did what, and who made the last change.
 */
const store = new AsyncLocalStorage();

// Requests that change nothing worth showing, or that happen too often to be useful in the log.
const SKIP_PATH = /^\/(?:auth|presence|notifications|ai|activity-logs|social|public|messages)(?:\/|$)|\/(?:location|locations|ping|heartbeat|read|read-all|mark-read|messages|chat|typing|notifications)(?:\/|$)/i;

// A last path word that names what was done (POST /leaves/requests/5/approve → "approve").
const VERBS = new Set(['confirm', 'extend', 'close', 'remind', 
  'approve', 'reject', 'cancel', 'submit', 'publish', 'close', 'reopen', 'assign', 'unassign', 'return',
  'resend', 'resend-invitation', 'activate', 'deactivate', 'terminate', 'process', 'finalize', 'lock',
  'unlock', 'upload', 'punch', 'check-in', 'check-out', 'import', 'generate', 'send', 'restore',
  'archive', 'complete', 'hire', 'shortlist', 'schedule', 'status', 'seed-indian', 'regularize', 'mark'
]);
const METHOD_VERB = { POST: 'created', PUT: 'updated', PATCH: 'updated', DELETE: 'deleted' };
const PAST = {
  send: 'sent', resend: 'resent', 'resend-invitation': 'resent invitation to', submit: 'submitted',
  cancel: 'cancelled', 'check-in': 'checked in', 'check-out': 'checked out', status: 'changed status of',
  'seed-indian': 'added Indian holidays to', unassign: 'unassigned', confirm: 'confirmed', extend: 'extended', close: 'closed', remind: 'reminded'
};
const pastTense = verb => PAST[verb] || (verb.endsWith('e') ? `${verb}d` : `${verb}ed`);

function readName(req) {
  const raw = req.get('x-actor-name');
  if (!raw) return null;
  let name;
  try { name = decodeURIComponent(raw); } catch (e) { name = raw; }
  name = name.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name || null;
}

const singular = word => word.replace(/ies$/i, 'y').replace(/(?<![su])s$/i, '');

/** "POST /api/leaves/requests/5/approve" → { action: 'APPROVE_LEAVE_REQUEST', entityType: 'leave', entityId: 5 } */
function describe(method, url) {
  const segs = url.split('?')[0].replace(/^\/api(?=\/)/, '').split('/').filter(Boolean);
  const idSeg = segs.find(s => /^\d+$/.test(s));
  const words = segs.filter(s => !/^\d+$/.test(s) && !/^[0-9a-f-]{20,}$/i.test(s));
  let verb = null;
  if (words.length > 1 && VERBS.has(words[words.length - 1].toLowerCase())) verb = words.pop();
  verb = verb ? pastTense(verb.toLowerCase()) : (METHOD_VERB[method] || method.toLowerCase());
  const resource = words.slice(0, 2).map(singular).join(' ');
  return {
    action: `${verb} ${resource}`.trim().toUpperCase().replace(/[\s-]+/g, '_'),
    entityType: singular(words[0] || 'general').replace(/-/g, '_'),
    entityId: idSeg ? Number(idSeg) : null
  };
}

async function accountName(userId) {
  try {
    const [[u]] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [userId]);
    return u ? (`${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email) : null;
  } catch (e) {
    return null;
  }
}

async function recordChange(req, res, ctx) {
  if (ctx.logged || !METHOD_VERB[req.method] || res.statusCode >= 400 || !req.user?.id) return;
  const path = req.originalUrl.split('?')[0].replace(/^\/api(?=\/)/, '');
  if (SKIP_PATH.test(path)) return;
  const { action, entityType, entityId } = describe(req.method, req.originalUrl);
  // Required lazily: the activity log service needs this module too.
  const activityLogService = require('../services/activityLogService');
  await activityLogService.logActivity({
    organizationId: req.user.organization_id,
    userId: req.user.id,
    actorId: req.user.id,
    actorName: ctx.actorName || await accountName(req.user.id),
    action,
    entityType,
    entityId,
    details: { method: req.method, path }
  });
}

function actorContext(req, res, next) {
  const ctx = { actorName: readName(req), logged: false };
  req.actorName = ctx.actorName;
  res.on('finish', () => { recordChange(req, res, ctx).catch(() => {}); });
  store.run(ctx, next);
}

/** The current request's context ({ actorName, logged }), or undefined outside a request. */
const current = () => store.getStore();

module.exports = { actorContext, current, describe };
