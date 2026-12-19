const { db } = require('../db/knex');
const { toJson } = require('../lib/util');

/**
 * Append-only audit trail (blueprint §16): report and media views, rating overrides, decisions,
 * question-set publishing, invites. Details hold ids and short facts, never transcripts or contact data.
 */
async function audit({ organizationId = null, actorType = 'user', actorId = null, action, entityType = null, entityId = null, details = null, ip = null }, trx = db) {
  try {
    if (!organizationId && entityType === 'interview' && entityId) {
      organizationId = (await trx('aib_interviews').where({ id: entityId }).first('organization_id'))?.organization_id ?? null;
    }
    await trx('aib_audit_events').insert({
      organization_id: organizationId,
      actor_type: actorType,
      actor_id: actorId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details_json: toJson(details),
      ip: ip ? String(ip).slice(0, 64) : null,
    });
  } catch (err) {
    console.error('[audit] failed to record', action, err.message);
  }
}

/** Shorthand for route handlers: audit(req, 'action', 'entity', id, details). */
const auditReq = (req, action, entityType, entityId, details) =>
  audit({ organizationId: req.user?.organization_id ?? null, actorType: req.user ? 'user' : 'candidate', actorId: req.user?.id ?? null, action, entityType, entityId, details, ip: req.ip });

module.exports = { audit, auditReq };
