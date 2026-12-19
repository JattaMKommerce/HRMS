const { db } = require('../db/knex');
const { parseJson, toJson } = require('../lib/util');

/**
 * Face and eye tracking results. The candidate's browser measures each answer (see the web app's
 * faceTracker.js) and sends a summary; here it is checked and stored, and added up per interview.
 * These are facts for a person to look at next to the video. They never change the score.
 */
const TYPES = ['no_face', 'multiple_faces', 'looking_away', 'eyes_closed'];
const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null;
};

/** The summary of one answer as sent by the browser, reduced to known fields and sane values. */
function cleanAnswerSummary(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const episodes = (Array.isArray(raw.episodes) ? raw.episodes : [])
    .filter((e) => e && TYPES.includes(e.type))
    .slice(0, 200)
    .map((e) => ({ type: e.type, start_ms: num(e.start_ms, 0, 36e5) ?? 0, end_ms: num(e.end_ms, 0, 36e5) ?? 0 }))
    .filter((e) => e.end_ms >= e.start_ms);
  return {
    v: 1,
    calibrated: raw.calibrated === true,
    people_check: raw.people_check === true,
    frames: num(raw.frames, 0, 1e6) ?? 0,
    duration_ms: num(raw.duration_ms, 0, 36e5) ?? 0,
    face_visible_pct: num(raw.face_visible_pct, 0, 100),
    looking_pct: num(raw.looking_pct, 0, 100),
    away_pct: num(raw.away_pct, 0, 100),
    no_face_pct: num(raw.no_face_pct, 0, 100),
    multiple_faces_pct: num(raw.multiple_faces_pct, 0, 100),
    eyes_closed_pct: num(raw.eyes_closed_pct, 0, 100),
    max_faces: num(raw.max_faces, 0, 20) ?? 0,
    no_face_ms: num(raw.no_face_ms, 0, 36e5) ?? 0,
    multiple_faces_ms: num(raw.multiple_faces_ms, 0, 36e5) ?? 0,
    looking_away_ms: num(raw.looking_away_ms, 0, 36e5) ?? 0,
    eyes_closed_ms: num(raw.eyes_closed_ms, 0, 36e5) ?? 0,
    unavailable: raw.unavailable === true,
    episodes,
  };
}

/** Adds up the answers of an interview into one summary and an attention percentage; stores both. */
async function summariseInterview(interviewId, trx = db) {
  const iv = await trx('aib_interviews').where({ id: interviewId }).first('snapshot_json');
  const tracking = parseJson(iv?.snapshot_json, {})?.face_tracking === true;
  const rows = await trx('aib_answer_attempts').where({ interview_id: interviewId }).whereIn('status', ['submitted', 'abandoned']).whereNot('mode', 'choice').select('position', 'is_final', 'proctor_json');
  const answers = rows.map((r) => parseJson(r.proctor_json, null)).filter(Boolean);
  if (!tracking && !answers.length) return null;
  const measured = answers.filter((a) => a.frames > 0 && a.looking_pct != null);
  const frames = measured.reduce((n, a) => n + a.frames, 0);
  const weighted = (key) => (frames ? Math.round((10 * measured.reduce((n, a) => n + (a[key] || 0) * a.frames, 0)) / frames) / 10 : null);
  const attention = weighted('looking_pct');
  const count = (type) => answers.reduce((n, a) => n + a.episodes.filter((e) => e.type === type).length, 0);
  const total = (key) => answers.reduce((n, a) => n + (a[key] || 0), 0);
  const summary = {
    tracking,
    answers_measured: measured.length,
    answers_without_tracking: answers.filter((a) => a.unavailable || !a.frames).length,
    attention_pct: attention,
    // Where the rest of the answering time went, including short moments (under 2 s) that are not listed.
    time: { away_pct: weighted('away_pct'), no_face_pct: weighted('no_face_pct'), multiple_faces_pct: weighted('multiple_faces_pct'), eyes_closed_pct: weighted('eyes_closed_pct') },
    max_faces: answers.reduce((n, a) => Math.max(n, a.max_faces || 0), 0),
    no_face: { times: count('no_face'), ms: total('no_face_ms') },
    multiple_faces: { times: count('multiple_faces'), ms: total('multiple_faces_ms') },
    looking_away: { times: count('looking_away'), ms: total('looking_away_ms') },
    eyes_closed: { times: count('eyes_closed'), ms: total('eyes_closed_ms') },
    calibrated: answers.length ? answers.every((a) => a.calibrated) : false,
  };
  await trx('aib_interviews').where({ id: interviewId }).update({ attention_pct: attention, proctor_json: toJson(summary) });
  return summary;
}

/** The microphone summary of one answer: share of the time sound was heard, and the loudest moment. */
function cleanAudio(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return { heard_pct: num(raw.heard_pct, 0, 100) ?? 0, peak: num(raw.peak, 0, 1) ?? 0, seconds: num(raw.seconds, 0, 7200) ?? 0 };
}

module.exports = { cleanAnswerSummary, summariseInterview, cleanAudio, TYPES };
