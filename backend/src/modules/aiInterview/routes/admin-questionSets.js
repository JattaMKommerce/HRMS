const express = require('express');
const { db, insertId } = require('../db/knex');
const { requirePermission } = require('../middleware/auth');
const { loadSet, publishSet } = require('../services/questionSets');
const { validateForPublish, DEFAULT_THRESHOLDS, DEFAULT_STAGE_WEIGHTS } = require('../services/scoringEngine');
const { auditReq } = require('../services/audit');
const { fail, asyncRoute, intParam, clip, toJson } = require('../lib/util');

/**
 * Question sets ("templates" in the blueprint). Only admins write them. A draft can change freely; a
 * published version never changes (blueprint §12: published templates cannot mutate). To change a
 * published set, make a new version, edit it, publish it; the older version is archived and interviews
 * already using it keep their own snapshot.
 */
const router = express.Router();

const LANGS = ['en-IN', 'hi-IN', 'en-US', 'en-GB', 'mr-IN', 'kn-IN', 'ta-IN', 'te-IN', 'bn-IN', 'gu-IN', 'ml-IN'];
const num = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
const intIn = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(num(v, d))));

function normalizeSet(body) {
  const title = clip(body.title, 200);
  if (!title) throw fail(400, 'Give the question set a title.');
  const languages = (Array.isArray(body.languages) ? body.languages : ['en-IN']).filter((l) => LANGS.includes(l));
  const minima = {};
  for (const [k, v] of Object.entries(body.competency_minima || {})) {
    const name = clip(k, 80);
    if (name && v !== '' && v != null && Number.isFinite(Number(v))) minima[name] = Number(v);
  }
  return {
    title,
    job_role: clip(body.job_role, 200),
    brand: clip(body.brand, 80),
    description: clip(body.description, 5000),
    instructions: clip(body.instructions, 5000),
    languages_json: toJson(languages.length ? [...new Set(languages)] : ['en-IN']),
    allow_audio_only: body.allow_audio_only !== false,
    allow_text_mode: body.allow_text_mode !== false,
    end_on_tab_switch: body.end_on_tab_switch !== false,
    face_tracking: body.face_tracking !== false,
    answer_redos: intIn(body.answer_redos, 0, 2, 1),
    prep_sec: intIn(body.prep_sec, 0, 120, 15),
    thresholds_json: toJson({
      low_match: num(body.thresholds?.low_match, DEFAULT_THRESHOLDS.low_match),
      priority: num(body.thresholds?.priority, DEFAULT_THRESHOLDS.priority),
    }),
    competency_minima_json: toJson(minima),
    stage_weights_json: toJson({
      ai: num(body.stage_weights?.ai, DEFAULT_STAGE_WEIGHTS.ai),
      founder: num(body.stage_weights?.founder, DEFAULT_STAGE_WEIGHTS.founder),
      practical: num(body.stage_weights?.practical, DEFAULT_STAGE_WEIGHTS.practical),
    }),
  };
}

function normalizeQuestions(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > 60) throw fail(400, 'A question set can have at most 60 questions.');
  return list.map((q, i) => {
    const type = q.type === 'mcq' ? 'mcq' : 'spoken';
    const options = type === 'mcq' ? (Array.isArray(q.options) ? q.options.map((o) => String(o ?? '').slice(0, 500)) : []).slice(0, 8) : null;
    const anchors = {};
    for (const k of ['0', '1', '2', '3', '4', '5']) {
      const v = clip(q.anchors?.[k], 1000);
      if (v) anchors[k] = v;
    }
    const clarifications = (Array.isArray(q.clarifications) ? q.clarifications : []).map((c) => clip(c, 300)).filter(Boolean).slice(0, 3);
    return {
      position: i,
      code: clip(q.code, 20),
      type,
      prompt: String(q.prompt ?? '').trim().slice(0, 4000),
      options_json: options ? toJson(options) : null,
      correct_option: type === 'mcq' && Number.isInteger(q.correct_option) ? q.correct_option : null,
      competency: clip(q.competency, 80),
      weight: num(q.weight, 0),
      scored: q.scored !== false,
      required: q.required !== false,
      time_limit_sec: intIn(q.time_limit_sec, 15, 1200, type === 'mcq' ? 60 : 150),
      prep_sec: q.prep_sec === '' || q.prep_sec == null ? null : intIn(q.prep_sec, 0, 120, 15),
      anchors_json: toJson(anchors),
      expected_answer: type === 'spoken' ? clip(q.expected_answer, 4000) : null,
      guidance: clip(q.guidance, 3000),
      clarifications_json: toJson(clarifications),
    };
  });
}

/** A question set of the user's organisation (another organisation's set is "not found"). */
async function ownSet(req, id, cols = ['id', 'status']) {
  const row = await db('aib_question_sets').where({ id, organization_id: req.user.organization_id }).first(...cols);
  if (!row) throw fail(404, 'Question set not found.');
  return row;
}

/** The HRMS job opening a set is linked to; imported candidates are filed under it in Recruitment. */
async function checkJobOpening(req, jobOpeningId) {
  if (!jobOpeningId) return null;
  const jo = await db('job_openings').where({ id: jobOpeningId, organization_id: req.user.organization_id }).first('id');
  if (!jo) throw fail(400, 'That job opening was not found.');
  return jo.id;
}

async function setWithMeta(id, req) {
  const set = await loadSet(id);
  if (!set || set.organization_id !== req.user.organization_id) throw fail(404, 'Question set not found.');
  const job = set.job_opening_id ? await db('job_openings').where({ id: set.job_opening_id }).first('id', 'title', 'status') : null;
  const interviews = await db('aib_interviews').where({ question_set_id: id }).count({ n: 'id' }).first();
  const versions = await db('aib_question_sets').where({ family_id: set.family_id }).orderBy('version').select('id', 'version', 'status', 'published_at');
  return { ...set, job_opening: job || null, interview_count: Number(interviews.n), versions, problems: validateForPublish(set, set.questions) };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const q = db('aib_question_sets as s')
      .leftJoin(db('aib_questions').select('question_set_id').count({ question_count: 'id' }).groupBy('question_set_id').as('qc'), 'qc.question_set_id', 's.id')
      .leftJoin(db('aib_interviews').select('question_set_id').count({ interview_count: 'id' }).groupBy('question_set_id').as('ic'), 'ic.question_set_id', 's.id')
      .leftJoin('job_openings as jo', 'jo.id', 's.job_opening_id')
      .where('s.organization_id', req.user.organization_id)
      .select('s.id', 's.family_id', 's.version', 's.status', 's.title', 's.job_role', 's.brand', 's.job_opening_id', 'jo.title as job_title', 's.published_at', 's.updated_at', 'qc.question_count', 'ic.interview_count')
      .orderBy([{ column: 's.title' }, { column: 's.version', order: 'desc' }]);
    if (req.query.status) q.where('s.status', String(req.query.status));
    const rows = await q;
    res.json({ sets: rows.map((r) => ({ ...r, question_count: Number(r.question_count || 0), interview_count: Number(r.interview_count || 0) })) });
  }),
);

router.get(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json({ set: await setWithMeta(intParam(req.params.id), req) });
  }),
);

router.post(
  '/',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const fields = normalizeSet(req.body || {});
    fields.job_opening_id = await checkJobOpening(req, Number(req.body?.job_opening_id) || null);
    const questions = normalizeQuestions(req.body?.questions);
    const id = await db.transaction(async (trx) => {
      const newId = await insertId(trx, 'aib_question_sets', { ...fields, organization_id: req.user.organization_id, status: 'draft', version: 1, created_by: req.user.id });
      await trx('aib_question_sets').where({ id: newId }).update({ family_id: newId });
      if (questions.length) await trx('aib_questions').insert(questions.map((q) => ({ ...q, question_set_id: newId })));
      return newId;
    });
    await auditReq(req, 'set.created', 'question_set', id);
    res.status(201).json({ set: await setWithMeta(id, req) });
  }),
);

router.put(
  '/:id',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await ownSet(req, id);
    if (row.status !== 'draft') throw fail(409, 'A published question set cannot be changed. Make a new version to edit it.');
    const fields = normalizeSet(req.body || {});
    fields.job_opening_id = await checkJobOpening(req, Number(req.body?.job_opening_id) || null);
    const questions = normalizeQuestions(req.body?.questions);
    await db.transaction(async (trx) => {
      await trx('aib_question_sets').where({ id }).update({ ...fields, updated_at: new Date() });
      await trx('aib_questions').where({ question_set_id: id }).del();
      if (questions.length) await trx('aib_questions').insert(questions.map((q) => ({ ...q, question_set_id: id })));
    });
    await auditReq(req, 'set.updated', 'question_set', id, { questions: questions.length });
    res.json({ set: await setWithMeta(id, req) });
  }),
);

router.post(
  '/:id/publish',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const set = await setWithMeta(id, req);
    if (set.status !== 'draft') throw fail(409, 'Only a draft can be published.');
    if (set.problems.length) throw fail(422, 'Fix these before publishing.', { problems: set.problems });
    await publishSet(id, req.user.id);
    await auditReq(req, 'set.published', 'question_set', id, { version: set.version });
    res.json({ set: await setWithMeta(id, req) });
  }),
);

router.post(
  '/:id/new-version',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const src = await db('aib_question_sets').where({ id, organization_id: req.user.organization_id }).first();
    if (!src) throw fail(404, 'Question set not found.');
    const familyId = src.family_id || src.id;
    const draft = await db('aib_question_sets').where({ family_id: familyId, status: 'draft' }).first('id');
    if (draft) throw fail(409, 'This set already has a draft version. Edit that one.', { draft_id: draft.id });
    const max = await db('aib_question_sets').where({ family_id: familyId }).max({ v: 'version' }).first();
    const newId = await db.transaction(async (trx) => {
      const { id: _i, created_at: _c, updated_at: _u, published_at: _p, published_by: _pb, ...rest } = src;
      const nid = await insertId(trx, 'aib_question_sets', { ...rest, family_id: familyId, version: Number(max.v) + 1, status: 'draft', created_by: req.user.id });
      const qs = await trx('aib_questions').where({ question_set_id: id }).orderBy('position');
      if (qs.length) await trx('aib_questions').insert(qs.map(({ id: _qid, ...q }) => ({ ...q, question_set_id: nid })));
      return nid;
    });
    await auditReq(req, 'set.new_version', 'question_set', newId, { from: id });
    res.status(201).json({ set: await setWithMeta(newId, req) });
  }),
);

router.post(
  '/:id/archive',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await ownSet(req, id);
    if (row.status !== 'published') throw fail(409, 'Only a published set can be archived.');
    await db('aib_question_sets').where({ id }).update({ status: 'archived', updated_at: new Date() });
    await auditReq(req, 'set.archived', 'question_set', id);
    res.json({ set: await setWithMeta(id, req) });
  }),
);

router.delete(
  '/:id',
  requirePermission('manage_sets'),
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await ownSet(req, id);
    if (row.status !== 'draft') throw fail(409, 'Only drafts can be deleted. Archive a published set instead.');
    const used = await db('aib_interviews').where({ question_set_id: id }).first('id');
    if (used) throw fail(409, 'This draft is used by interviews and cannot be deleted.');
    await db('aib_question_sets').where({ id }).del();
    await auditReq(req, 'set.deleted', 'question_set', id);
    res.json({ ok: true });
  }),
);

module.exports = router;
module.exports.LANGS = LANGS;
