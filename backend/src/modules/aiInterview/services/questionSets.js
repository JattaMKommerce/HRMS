const crypto = require('crypto');
const { db } = require('../db/knex');
const { parseJson, fail } = require('../lib/util');
const { DEFAULT_THRESHOLDS, DEFAULT_STAGE_WEIGHTS, validateForPublish } = require('./scoringEngine');

/** Database rows -> the plain objects the API, the scorer and the snapshots use. */
function setFromRow(row) {
  return {
    id: row.id,
    organization_id: row.organization_id,
    job_opening_id: row.job_opening_id || null,
    family_id: row.family_id || row.id,
    version: row.version,
    status: row.status,
    title: row.title,
    job_role: row.job_role,
    brand: row.brand,
    description: row.description,
    instructions: row.instructions,
    languages: parseJson(row.languages_json, ['en-IN']),
    allow_audio_only: !!row.allow_audio_only,
    allow_text_mode: !!row.allow_text_mode,
    end_on_tab_switch: row.end_on_tab_switch == null ? true : !!row.end_on_tab_switch,
    face_tracking: row.face_tracking == null ? true : !!row.face_tracking,
    answer_redos: row.answer_redos == null ? 1 : Number(row.answer_redos),
    prep_sec: row.prep_sec,
    thresholds: { ...DEFAULT_THRESHOLDS, ...parseJson(row.thresholds_json, {}) },
    competency_minima: parseJson(row.competency_minima_json, {}),
    stage_weights: { ...DEFAULT_STAGE_WEIGHTS, ...parseJson(row.stage_weights_json, {}) },
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function questionFromRow(row) {
  return {
    id: row.id,
    position: row.position,
    code: row.code,
    type: row.type,
    prompt: row.prompt,
    options: parseJson(row.options_json, null),
    correct_option: row.correct_option,
    competency: row.competency,
    weight: Number(row.weight),
    scored: !!row.scored,
    required: !!row.required,
    time_limit_sec: row.time_limit_sec,
    prep_sec: row.prep_sec,
    anchors: parseJson(row.anchors_json, {}),
    expected_answer: row.expected_answer || '',
    guidance: row.guidance,
    clarifications: parseJson(row.clarifications_json, []),
  };
}

async function loadSet(id, trx = db) {
  const row = await trx('aib_question_sets').where({ id }).first();
  if (!row) return null;
  const questions = (await trx('aib_questions').where({ question_set_id: id }).orderBy('position')).map(questionFromRow);
  return { ...setFromRow(row), questions };
}

/** The immutable copy an interview keeps of the published set (blueprint §03: "load immutable template snapshot"). */
function buildSnapshot(set) {
  const snapshot = {
    set_id: set.id,
    family_id: set.family_id,
    version: set.version,
    title: set.title,
    job_role: set.job_role,
    brand: set.brand,
    description: set.description,
    languages: set.languages,
    prep_sec: set.prep_sec,
    end_on_tab_switch: set.end_on_tab_switch,
    face_tracking: set.face_tracking,
    answer_redos: set.answer_redos,
    thresholds: set.thresholds,
    competency_minima: set.competency_minima,
    stage_weights: set.stage_weights,
    questions: set.questions.map((q, i) => ({ ...q, position: i })),
  };
  const json = JSON.stringify(snapshot);
  return { snapshot, json, hash: crypto.createHash('sha256').update(json).digest('hex') };
}

/** What the candidate may see of a question: never the answer, weight, anchors or guidance. */
function candidateView(q, set) {
  return {
    position: q.position,
    type: q.type,
    prompt: q.prompt,
    options: q.type === 'mcq' ? q.options : undefined,
    time_limit_sec: q.time_limit_sec,
    prep_sec: q.type === 'mcq' ? 0 : (q.prep_sec ?? set.prep_sec ?? 15),
    clarifications: (q.clarifications || []).length,
  };
}

/**
 * Makes a draft live. The family's earlier live version stops taking new invites; interviews already
 * sent keep their own copy. Throws 422 with the list of problems when the draft is not ready.
 */
async function publishSet(id, userId) {
  const set = await loadSet(id);
  if (!set) throw fail(404, 'Question set not found.');
  if (set.status !== 'draft') throw fail(409, 'Only a draft can be made live.');
  const problems = validateForPublish(set, set.questions);
  if (problems.length) throw fail(422, `“${set.title}” is not ready yet. Fix these first.`, { problems });
  await db.transaction(async (trx) => {
    await trx('aib_question_sets').where({ family_id: set.family_id, status: 'published' }).update({ status: 'archived', updated_at: new Date() });
    await trx('aib_question_sets').where({ id }).update({ status: 'published', published_at: new Date(), published_by: userId || null, updated_at: new Date() });
  });
  return set;
}

module.exports = { setFromRow, questionFromRow, loadSet, buildSnapshot, candidateView, publishSet };
