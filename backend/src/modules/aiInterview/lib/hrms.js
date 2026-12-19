/**
 * The module's links to HRMS tables: candidates (the HRMS recruitment pipeline) and users (staff).
 * Candidates the module creates go into the HRMS `candidates` table at the Sourced stage, so they show
 * up in Recruitment like any other candidate; details the HRMS has no column for go in aib_candidate_info.
 */
const { db } = require('../db/knex');
const { toJson } = require('./util');

/** SQL for a candidate's display name (older rows have only first/last name). */
const candidateName = (alias = 'c') =>
  db.raw(`COALESCE(NULLIF(TRIM(${alias}.name), ''), TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)))`);

/** SQL for a staff member's name. */
const userName = (alias = 'u') => db.raw(`TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name))`);

/** The HRMS source label for an import source. */
const SOURCE_LABEL = { apna: 'Apna', manual: 'Direct', naukri: 'Naukri', linkedin: 'LinkedIn', indeed: 'Indeed', referral: 'Referral' };
const sourceLabel = (s) => SOURCE_LABEL[String(s || '').toLowerCase()] || String(s || 'Direct').slice(0, 100);

/**
 * Finds the organisation's candidate with this email, or adds one to the HRMS pipeline.
 * Returns { id, created } (created: a new HRMS candidate was added).
 * An existing candidate keeps their HRMS details; only empty fields are filled in.
 */
async function upsertCandidate(trx, { organizationId, name, email, phone, source, jobOpeningId, userId, externalRef, extra, importBatchId, profile = {} }) {
  // Recruitment details from the sheet (applied role, city, current job, experience); empty ones are left out.
  const details = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  if (details.experience_years != null && !(details.experience_years >= 0 && details.experience_years < 1000)) delete details.experience_years;
  const existing = await trx('candidates').where({ organization_id: organizationId }).whereRaw('LOWER(email) = ?', [email]).orderBy('id', 'desc').first();
  let id;
  const created = !existing;
  if (existing) {
    id = existing.id;
    const patch = {};
    if (!existing.name && name) patch.name = name;
    if (!existing.phone && phone) patch.phone = String(phone).slice(0, 20);
    if (!existing.job_opening_id && jobOpeningId) patch.job_opening_id = jobOpeningId;
    for (const [k, v] of Object.entries(details)) if (existing[k] == null || existing[k] === '') patch[k] = v;
    if (Object.keys(patch).length) await trx('candidates').where({ id }).update(patch);
  } else {
    const [first, ...rest] = String(name || '').trim().split(/\s+/);
    const [newId] = await trx('candidates').insert({
      organization_id: organizationId,
      job_opening_id: jobOpeningId || null,
      name: String(name || email).slice(0, 200),
      first_name: (first || '').slice(0, 100) || null,
      last_name: rest.join(' ').slice(0, 100) || null,
      email,
      phone: phone ? String(phone).slice(0, 20) : null,
      source: sourceLabel(source),
      stage: 'Sourced',
      status: 'applied',
      created_by: userId || null,
      notes: 'Added for an AI interview',
      ...details,
    });
    id = newId;
    await trx('candidate_status_history')
      .insert({ organization_id: organizationId, candidate_id: id, stage: 'Sourced', changed_by: userId || null, notes: 'Added for an AI interview' })
      .catch((err) => console.warn('[ai-interview] status history not written:', err.message));
  }
  const info = {
    organization_id: organizationId,
    external_ref: externalRef ? String(externalRef).slice(0, 120) : null,
    extra_json: extra && Object.keys(extra).length ? toJson(extra) : null,
    import_batch_id: importBatchId || null,
    updated_at: new Date(),
  };
  const had = await trx('aib_candidate_info').where({ candidate_id: id }).first('candidate_id');
  if (had) {
    const patch = Object.fromEntries(Object.entries(info).filter(([, v]) => v != null));
    await trx('aib_candidate_info').where({ candidate_id: id }).update(patch);
  } else {
    await trx('aib_candidate_info').insert({ candidate_id: id, ...info });
  }
  return { id, created };
}

module.exports = { candidateName, userName, upsertCandidate, sourceLabel };
