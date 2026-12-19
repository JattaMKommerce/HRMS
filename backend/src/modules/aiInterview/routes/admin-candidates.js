const express = require('express');
const multer = require('multer');
const { db, insertId } = require('../db/knex');
const { config } = require('../config');
const { requirePermission } = require('../middleware/auth');
const { readSheet, guessMapping, validateMapping, toCandidates } = require('../services/excelImport');
const { createInterview, issueLink } = require('../services/invites');
const { auditReq } = require('../services/audit');
const { fail, asyncRoute, intParam, clip, normalizeEmail, normalizePhone, toJson, parseJson } = require('../lib/util');
const { candidateName, userName, upsertCandidate } = require('../lib/hrms');
const { publishSet } = require('../services/questionSets');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(/\.(xlsx|csv|xls)$/i.test(file.originalname) ? null : Object.assign(new Error('Upload an .xlsx or .csv file.'), { status: 400 }), true),
});
/** A published question set of the user's organisation, or a 400. */
async function publishedSet(req, setId) {
  const set = await db('aib_question_sets').where({ id: setId, organization_id: req.user.organization_id }).first('id', 'status', 'job_opening_id');
  if (!set || set.status !== 'published') throw fail(400, 'Choose a published question set.');
  return set;
}

const SOURCES = ['apna', 'naukri', 'linkedin', 'indeed', 'referral', 'manual', 'other'];


// ---------------------------------------------------------------------------------------------------
// List

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(10, Number(req.query.page_size) || 50));
    const base = db('aib_interviews as i')
      .join('candidates as c', 'c.id', 'i.candidate_id')
      .join('aib_question_sets as s', 's.id', 'i.question_set_id')
      .where('i.organization_id', req.user.organization_id);
    if (req.query.candidate_id) base.where('i.candidate_id', Number(req.query.candidate_id));
    if (req.query.status) base.whereIn('i.status', String(req.query.status).split(','));
    if (req.query.routing) base.where('i.routing', String(req.query.routing));
    if (req.query.decision) base.where('i.decision', String(req.query.decision));
    if (req.query.set) base.where('s.family_id', Number(req.query.set));
    if (req.query.brand) base.where('s.brand', String(req.query.brand));
    if (req.query.q) {
      const like = `%${String(req.query.q).trim().toLowerCase()}%`;
      base.where((w) => w.whereRaw(`LOWER(${candidateName('c').toQuery()}) LIKE ?`, [like]).orWhereRaw('LOWER(c.email) LIKE ?', [like]).orWhere('c.phone', 'like', like));
    }
    const total = await base.clone().count({ n: 'i.id' }).first();
    const sort = { score: 'i.validated_score', submitted: 'i.submitted_at', name: 'c.name' }[req.query.sort] || 'i.created_at';
    const rows = await base
      .clone()
      .select(
        'i.id', 'i.status', 'i.email_status', 'i.email_error', 'i.expires_at', 'i.invited_at', 'i.started_at', 'i.submitted_at',
        'i.current_position', 'i.question_count', 'i.ai_status', 'i.ai_score', 'i.validated_score', 'i.routing', 'i.combined_score',
        'i.decision', 'i.reviewed_at', 'i.answer_mode', 'i.ended_reason', 'i.attention_pct', 'i.proctor_json',
        'c.id as candidate_id', { name: candidateName('c') }, 'c.email', 'c.phone', 'c.source', 'c.stage as hrms_stage',
        's.id as set_id', 's.title as set_title', 's.version as set_version', 's.brand', 's.job_role',
      )
      .orderBy(sort, req.query.order === 'asc' ? 'asc' : 'desc')
      .orderBy('i.id', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    res.json({
      rows: rows.map(({ proctor_json: pj, ...r }) => {
        const p = parseJson(pj, null);
        return { ...r, attention_pct: r.attention_pct == null ? null : Number(r.attention_pct), people_seen: p?.multiple_faces?.times || 0, face_missing: p?.no_face?.times || 0 };
      }),
      total: Number(total.n),
      page,
      page_size: pageSize,
    });
  }),
);

// ---------------------------------------------------------------------------------------------------
// Add one candidate

router.post(
  '/',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const name = clip(req.body?.name, 200);
    const email = normalizeEmail(req.body?.email);
    const phone = clip(normalizePhone(req.body?.phone), 40);
    const setId = intParam(req.body?.question_set_id, 'question set');
    const sendEmail = req.body?.send_email !== false;
    if (!name) throw fail(400, 'Enter the candidate name.');
    if (!email) throw fail(400, 'Enter a valid email address.');
    const source = SOURCES.includes(req.body?.source) ? req.body.source : 'manual';

    const set = await publishedSet(req, setId);
    const result = await db.transaction(async (trx) => {
      const { id: candidateId } = await upsertCandidate(trx, { organizationId: req.user.organization_id, name, email, phone, source, jobOpeningId: set.job_opening_id, userId: req.user.id });
      return { candidateId, ...(await createInterview({ organizationId: req.user.organization_id, candidateId, questionSetId: setId, userId: req.user.id, expiresDays: req.body?.expires_days, sendEmail, trx })) };
    });
    if (!result.created) throw fail(409, `${name}: ${result.reason.toLowerCase()}.`, { interview_id: result.interviewId });
    await auditReq(req, 'candidate.invited', 'interview', result.interviewId, { via: sendEmail ? 'email' : 'link' });
    const link = sendEmail ? null : await issueLink(result.interviewId);
    res.status(201).json({ interview_id: result.interviewId, link });
  }),
);

// ---------------------------------------------------------------------------------------------------
// Invite a candidate who is already in the HRMS Recruitment pipeline

router.post(
  '/from-hrms',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const candidateId = intParam(req.body?.candidate_id, 'candidate');
    const setId = intParam(req.body?.question_set_id, 'question set');
    const sendEmail = req.body?.send_email !== false;
    const candidate = await db('candidates').where({ id: candidateId, organization_id: req.user.organization_id }).first('id', 'email', { name: candidateName('candidates') });
    if (!candidate) throw fail(404, 'Candidate not found.');
    if (sendEmail && !normalizeEmail(candidate.email)) throw fail(400, 'This candidate has no valid email address. Add one in Recruitment, or copy the link instead.');
    await publishedSet(req, setId);
    const result = await db.transaction((trx) =>
      createInterview({ organizationId: req.user.organization_id, candidateId, questionSetId: setId, userId: req.user.id, expiresDays: req.body?.expires_days, sendEmail, trx }),
    );
    if (!result.created) throw fail(409, `${candidate.name}: ${result.reason.toLowerCase()}.`, { interview_id: result.interviewId });
    await auditReq(req, 'candidate.invited', 'interview', result.interviewId, { via: sendEmail ? 'email' : 'link', from: 'recruitment' });
    const link = sendEmail ? null : await issueLink(result.interviewId);
    res.status(201).json({ interview_id: result.interviewId, link });
  }),
);

// ---------------------------------------------------------------------------------------------------
// Excel import (Apna Jobs export, or any sheet with a header row)

router.post(
  '/imports/preview',
  requirePermission('invite'),
  upload.single('file'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw fail(400, 'Choose a file to upload.');
    const sheet = await readSheet(req.file.buffer, req.file.originalname);
    if (sheet.rows.length > config.maxImportRows) throw fail(400, `This file has ${sheet.rows.length} rows; the limit is ${config.maxImportRows} per upload. Split it into smaller files.`);
    res.json({
      filename: req.file.originalname,
      sheet_name: sheet.sheetName,
      headers: sheet.headers,
      rows_total: sheet.rows.length,
      sample: sheet.rows.slice(0, 8),
      mapping: guessMapping(sheet.headers),
    });
  }),
);

/**
 * Saves everyone in the sheet as a candidate (into Recruitment at "Sourced"). Choosing a question set is
 * optional: without one, the admin sorts the candidates by role and sends interviews later.
 */
router.post(
  '/imports',
  requirePermission('invite'),
  upload.single('file'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw fail(400, 'Choose a file to upload.');
    const setId = req.body?.question_set_id ? intParam(req.body.question_set_id, 'question set') : null;
    const set = setId ? await publishedSet(req, setId) : null;
    const sendEmail = !!set && req.body?.send_email !== 'false';
    const source = SOURCES.includes(req.body?.source) ? req.body.source : 'apna';
    const sheet = await readSheet(req.file.buffer, req.file.originalname);
    if (sheet.rows.length > config.maxImportRows) throw fail(400, `This file has more than ${config.maxImportRows} rows.`);
    const mapping = validateMapping(parseJson(req.body?.mapping, null), sheet.headers);
    const { valid, skipped } = toCandidates(sheet, mapping);

    const batchId = await insertId(db, 'aib_import_batches', { organization_id: req.user.organization_id, filename: clip(req.file.originalname, 255), source, question_set_id: setId, user_id: req.user.id, rows_total: sheet.rows.length });
    const created = [];
    const updated = [];
    let invited = 0;
    // Small transactions so one bad row can't undo the rest, and a big file doesn't hold a long lock.
    for (const row of valid) {
      try {
        const r = await db.transaction(async (trx) => {
          const cand = await upsertCandidate(trx, {
            organizationId: req.user.organization_id, name: row.name, email: row.email, phone: row.phone, source,
            jobOpeningId: set?.job_opening_id, userId: req.user.id, externalRef: row.external_ref, extra: row.extra, importBatchId: batchId, profile: row.profile,
          });
          const iv = set ? await createInterview({ organizationId: req.user.organization_id, candidateId: cand.id, questionSetId: setId, userId: req.user.id, expiresDays: req.body?.expires_days, sendEmail, trx }) : null;
          return { cand, iv };
        });
        const item = { row: row.row, name: row.name, email: row.email, candidate_id: r.cand.id, role: row.profile?.applied_role || null };
        (r.cand.created ? created : updated).push(item);
        if (r.iv?.created) invited += 1;
        else if (r.iv) skipped.push({ row: row.row, name: row.name, email: row.email, reason: r.iv.reason });
      } catch (err) {
        skipped.push({ row: row.row, name: row.name, email: row.email, reason: err.status ? err.message : 'Could not be saved' });
        if (!err.status) console.error('[import] row', row.row, err.message);
      }
    }
    skipped.sort((a, b) => a.row - b.row);
    const report = { created, updated, skipped, invited, mapping, send_email: sendEmail };
    await db('aib_import_batches').where({ id: batchId }).update({ rows_created: created.length + updated.length, rows_skipped: skipped.length, report_json: toJson(report) });
    await auditReq(req, 'candidates.imported', 'import_batch', batchId, { created: created.length, updated: updated.length, skipped: skipped.length, set_id: setId });
    res.status(201).json({
      batch_id: batchId,
      rows_total: sheet.rows.length,
      created: created.length,
      updated: updated.length,
      saved: created.length + updated.length,
      invited,
      skipped,
      send_email: sendEmail,
      roles: [...new Set([...created, ...updated].map((x) => x.role).filter(Boolean))],
    });
  }),
);

router.get(
  '/imports',
  asyncRoute(async (req, res) => {
    const rows = await db('aib_import_batches as b')
      .where('b.organization_id', req.user.organization_id)
      .leftJoin('aib_question_sets as s', 's.id', 'b.question_set_id')
      .leftJoin('users as u', 'u.id', 'b.user_id')
      .select('b.id', 'b.filename', 'b.source', 'b.rows_total', 'b.rows_created', 'b.rows_skipped', 'b.created_at', 's.title as set_title', 's.version as set_version', { uploaded_by: userName('u') })
      .orderBy('b.id', 'desc')
      .limit(100);
    res.json({ imports: rows });
  }),
);

router.get(
  '/imports/:id',
  asyncRoute(async (req, res) => {
    const b = await db('aib_import_batches').where({ id: intParam(req.params.id), organization_id: req.user.organization_id }).first();
    if (!b) throw fail(404, 'Import not found.');
    res.json({ import: { ...b, report: parseJson(b.report_json, {}), report_json: undefined } });
  }),
);

// ---------------------------------------------------------------------------------------------------
// People: everyone in the AI-interview list (uploaded or invited), sorted by the role they applied for,
// with their latest interview. The admin picks one or many and sends them an interview.

const OPEN_STATES = ['invited', 'consented', 'in_progress', 'paused'];
const DONE_STATES = ['submitted', 'review_required', 'reviewed', 'closed', 'needs_support'];

/**
 * Every candidate of the organisation (uploaded here, added here, or added in HRMS Recruitment), with
 * their latest AI interview. Their role is the job they applied for, or else their job opening's title.
 */
function peopleBase(req) {
  const org = req.user.organization_id;
  const latest = db('aib_interviews').where('organization_id', org).groupBy('candidate_id').select('candidate_id').max({ last_id: 'id' }).as('li');
  return db('candidates as c')
    .where('c.organization_id', org)
    .leftJoin('job_openings as jo', 'jo.id', 'c.job_opening_id')
    .leftJoin(latest, 'li.candidate_id', 'c.id')
    .leftJoin('aib_interviews as i', 'i.id', 'li.last_id')
    .leftJoin('aib_question_sets as s', 's.id', 'i.question_set_id');
}

const ROLE_SQL = "COALESCE(NULLIF(TRIM(c.applied_role), ''), NULLIF(TRIM(jo.title), ''), '')";
const roleOf = db.raw(ROLE_SQL);

router.get(
  '/people',
  asyncRoute(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(500, Math.max(10, Number(req.query.page_size) || 100));
    const base = peopleBase(req);
    if (req.query.role !== undefined && req.query.role !== '*') {
      const role = String(req.query.role);
      // "Delivery executive" and " Delivery Executive " are the same role.
      base.whereRaw(`LOWER(${ROLE_SQL}) = LOWER(TRIM(?))`, [role]);
    }
    const show = String(req.query.show || '');
    if (show === 'not_sent') base.where((w) => w.whereNull('i.id').orWhereIn('i.status', ['cancelled', 'expired', 'withdrawn']));
    if (show === 'sent') base.whereIn('i.status', OPEN_STATES);
    if (show === 'completed') base.whereIn('i.status', DONE_STATES).whereNotNull('i.submitted_at');
    if (req.query.q) {
      const like = `%${String(req.query.q).trim().toLowerCase()}%`;
      base.where((w) => w.whereRaw(`LOWER(${candidateName('c').toQuery()}) LIKE ?`, [like]).orWhereRaw('LOWER(c.email) LIKE ?', [like]).orWhere('c.phone', 'like', like));
    }
    const total = await base.clone().count({ n: 'c.id' }).first();
    const rows = await base
      .clone()
      .select(
        'c.id', { name: candidateName('c') }, 'c.email', 'c.phone', { applied_role: roleOf }, 'c.location', 'c.experience_years', 'c.current_role', 'c.source', 'c.stage as hrms_stage', 'c.created_at',
        'i.id as interview_id', 'i.status as interview_status', 'i.email_status', 'i.expires_at', 'i.submitted_at', 'i.ai_status', 'i.ai_score', 'i.validated_score',
        'i.routing', 'i.decision', 'i.ended_reason', 's.title as set_title',
      )
      .orderBy('c.id', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    res.json({ rows, total: Number(total.n), page, page_size: pageSize });
  }),
);

/** Adds one person to the list (no interview yet; send it from the list like everyone else). */
router.post(
  '/people',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const name = clip(req.body?.name, 200);
    const email = normalizeEmail(req.body?.email);
    const phone = clip(normalizePhone(req.body?.phone), 40);
    if (!name) throw fail(400, 'Enter the candidate name.');
    if (!email) throw fail(400, 'Enter a valid email address.');
    const role = clip(req.body?.applied_role, 200);
    const r = await db.transaction(async (trx) => {
      const out = await upsertCandidate(trx, { organizationId: req.user.organization_id, name, email, phone, source: 'manual', userId: req.user.id, profile: { applied_role: role } });
      // The admin typed a role for someone already in the list: use it, so they show up under that role.
      if (!out.created && role) await trx('candidates').where({ id: out.id }).update({ applied_role: role });
      return out;
    });
    await auditReq(req, 'candidate.added', 'candidate', r.id, { created: r.created });
    const person = await peopleBase(req)
      .where('c.id', r.id)
      .first('c.id', { name: candidateName('c') }, 'c.email', 'c.phone', { applied_role: roleOf }, 'i.id as interview_id', 'i.status as interview_status', 's.title as set_title');
    res.status(201).json({ candidate_id: r.id, created: r.created, person });
  }),
);

/** The roles people applied for (Apna's "Job Applied"), with how many are in each and how many still need an interview. */
router.get(
  '/people/roles',
  asyncRoute(async (req, res) => {
    const rows = await peopleBase(req)
      .select({ role: roleOf })
      .count({ total: 'c.id' })
      .select(db.raw("SUM(CASE WHEN i.id IS NULL OR i.status IN ('cancelled','expired','withdrawn') THEN 1 ELSE 0 END) AS not_sent"))
      .groupByRaw(ROLE_SQL)
      .orderBy('total', 'desc');
    res.json({ roles: rows.map((r) => ({ role: r.role, total: Number(r.total), not_sent: Number(r.not_sent) })) });
  }),
);

/**
 * Sends an AI interview to one or many candidates. A draft question set that is ready is made live first.
 * Returns who was sent one and who was skipped, with the reason.
 */
router.post(
  '/people/invite',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const ids = [...new Set((Array.isArray(req.body?.candidate_ids) ? req.body.candidate_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw fail(400, 'Choose at least one candidate.');
    if (ids.length > 1000) throw fail(400, 'Send to at most 1000 candidates at a time.');
    const setId = intParam(req.body?.question_set_id, 'question set');
    const sendEmail = req.body?.send_email !== false;
    const retake = req.body?.retake === true;
    const row = await db('aib_question_sets').where({ id: setId, organization_id: req.user.organization_id }).first('id', 'status', 'job_opening_id');
    if (!row) throw fail(404, 'Question set not found.');
    if (row.status === 'archived') throw fail(400, 'These questions are no longer used. Choose other questions.');
    if (row.status === 'draft') {
      await publishSet(setId, req.user.id);
      await auditReq(req, 'set.published', 'question_set', setId, { via: 'send' });
    }

    const people = await db('candidates as c').where('c.organization_id', req.user.organization_id).whereIn('c.id', ids).select('c.id', 'c.email', { name: candidateName('c') });
    const found = new Map(people.map((p) => [p.id, p]));
    const sent = [];
    const skipped = [];
    for (const id of ids) {
      const p = found.get(id);
      if (!p) {
        skipped.push({ candidate_id: id, name: null, reason: 'Not found' });
        continue;
      }
      if (sendEmail && !normalizeEmail(p.email)) {
        skipped.push({ candidate_id: id, name: p.name, reason: 'No valid email address' });
        continue;
      }
      try {
        const r = await db.transaction((trx) =>
          createInterview({ organizationId: req.user.organization_id, candidateId: id, questionSetId: setId, userId: req.user.id, expiresDays: req.body?.expires_days, sendEmail, retake, trx }),
        );
        if (r.created) {
          if (row.job_opening_id) await db('candidates').where({ id }).whereNull('job_opening_id').update({ job_opening_id: row.job_opening_id });
          sent.push({ candidate_id: id, name: p.name, interview_id: r.interviewId, link: sendEmail ? null : await issueLink(r.interviewId) });
        } else skipped.push({ candidate_id: id, name: p.name, reason: r.reason, already: r.already, interview_id: r.interviewId });
      } catch (err) {
        skipped.push({ candidate_id: id, name: p.name, reason: err.status ? err.message : 'Could not be sent' });
        if (!err.status) console.error('[invite] candidate', id, err.message);
      }
    }
    await auditReq(req, 'candidates.invited', 'question_set', setId, { sent: sent.length, skipped: skipped.length, via: sendEmail ? 'email' : 'link', retake });
    res.status(201).json({ sent, skipped, send_email: sendEmail });
  }),
);

module.exports = router;
