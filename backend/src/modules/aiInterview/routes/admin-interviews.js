const express = require('express');
const { db } = require('../db/knex');
const { config } = require('../config');
const { requirePermission, signMedia, can, permissionsOf } = require('../middleware/auth');
const { loadSet } = require('../services/questionSets');
const { recomputeInterview, latestStageScores } = require('../services/evaluation');
const { queueEvaluation, deleteRecordings } = require('../services/workers');
const { issueLink, queueInviteEmail, whatsappShare, OPEN } = require('../services/invites');
const { cleanNextRound, queueNextRoundEmail, nextRoundWhatsapp } = require('../services/nextRound');
const { auditReq } = require('../services/audit');
const { fail, asyncRoute, intParam, parseJson, clip, addDays } = require('../lib/util');
const { candidateName, userName } = require('../lib/hrms');

const router = express.Router();
const SUBMITTED = ['submitted', 'review_required', 'reviewed', 'closed', 'needs_support'];
const DECISIONS = ['pending', 'shortlisted', 'on_hold', 'rejected', 'selected'];

/** An interview of the user's organisation (another organisation's interview is "not found"). */
/**
 * Sheet columns shown on the report. Personal details that must play no part in rating an answer
 * (gender, age, date of birth, religion, caste, marital status, photo) stay stored but are not shown.
 */
const HIDDEN_DETAILS = /\b(gender|sex|age|d\.?o\.?b|date\s*of\s*birth|birth|religion|caste|marital|photo|picture)\b/i;
const reviewableExtra = (extra) => Object.fromEntries(Object.entries(extra || {}).filter(([k]) => !HIDDEN_DETAILS.test(k)));

async function getInterview(id, req) {
  const iv = await db('aib_interviews').where({ id: intParam(id), organization_id: req.user.organization_id }).first();
  if (!iv) throw fail(404, 'Interview not found.');
  return iv;
}

// ---------------------------------------------------------------------------------------------------
// The evidence report (blueprint §15: score + completeness, competencies, evidence playback, human decision)

router.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const candidate = (await db('candidates as c')
      .leftJoin('aib_candidate_info as x', 'x.candidate_id', 'c.id')
      .leftJoin('job_openings as jo', 'jo.id', 'c.job_opening_id')
      .where('c.id', iv.candidate_id)
      .first('c.id', { name: candidateName('c') }, 'c.email', 'c.phone', 'c.source', 'c.stage', 'c.job_opening_id', 'jo.title as job_title', 'x.extra_json')) || { id: iv.candidate_id, name: '(removed from Recruitment)' };
    const snapshot = parseJson(iv.snapshot_json, null);
    const set = snapshot || (await loadSet(iv.question_set_id));
    const questions = snapshot ? snapshot.questions : set.questions.map((q, i) => ({ ...q, position: i }));

    const attempts = await db('aib_answer_attempts').where({ interview_id: iv.id }).orderBy(['position', 'attempt_no']);
    const run = await db('aib_evaluation_runs').where({ interview_id: iv.id, is_active: true }).first();
    const aiRows = run ? await db('aib_question_ratings').where({ run_id: run.id }) : [];
    const humanRows = await db('aib_human_ratings as h').leftJoin('users as u', 'u.id', 'h.user_id').where('h.interview_id', iv.id).orderBy('h.id').select('h.*', { reviewer: userName('u') });
    const stageRows = await db('aib_stage_scores as st').leftJoin('users as u', 'u.id', 'st.user_id').where('st.interview_id', iv.id).orderBy('st.id').select('st.*', { scorer: userName('u') });
    const events = await db('aib_interview_events').where({ interview_id: iv.id }).orderBy('id').limit(500);
    const runs = await db('aib_evaluation_runs').where({ interview_id: iv.id }).orderBy('id', 'desc').select('id', 'status', 'is_active', 'provider', 'model', 'prompt_version', 'passes', 'error', 'started_at', 'finished_at');
    const peopleIds = [iv.reviewed_by, iv.decision_by].filter(Boolean);
    const people = Object.fromEntries((await db('users as u').whereIn('u.id', peopleIds).select('u.id', { name: userName('u') })).map((u) => [u.id, u.name]));

    const report = {
      interview: {
        id: iv.id,
        status: iv.status,
        invited_at: iv.invited_at,
        expires_at: iv.expires_at,
        email_status: iv.email_status,
        email_error: iv.email_error,
        email_sent_at: iv.email_sent_at,
        verified_at: iv.verified_at,
        consent_at: iv.consent_at,
        consent_version: iv.consent_version,
        answer_mode: iv.answer_mode,
        language: iv.language,
        started_at: iv.started_at,
        submitted_at: iv.submitted_at,
        ended_reason: iv.ended_reason || null,
        face_tracking: snapshot ? snapshot.face_tracking === true : !!set.face_tracking,
        attention_pct: iv.attention_pct == null ? null : Number(iv.attention_pct),
        proctor: parseJson(iv.proctor_json, null),
        current_position: iv.current_position,
        question_count: iv.question_count || questions.length,
        device: parseJson(iv.device_json, null),
        ai_status: iv.ai_status,
        ai_error: iv.ai_error,
        routing: iv.routing,
        reviewed_at: iv.reviewed_at,
        reviewed_by: people[iv.reviewed_by] || null,
        decision: iv.decision,
        decision_reason: iv.decision_reason,
        decision_by: people[iv.decision_by] || null,
        decision_at: iv.decision_at,
        next_round: parseJson(iv.next_round_json, null),
        next_round_email_status: iv.next_round_email_status || null,
        next_round_email_error: iv.next_round_email_error || null,
        next_round_email_sent_at: iv.next_round_email_sent_at || null,
        recruiter_notes: iv.recruiter_notes,
        media_deleted_at: iv.media_deleted_at,
        snapshot_hash: iv.snapshot_hash,
      },
      candidate: {
        id: candidate.id, name: candidate.name, email: candidate.email, phone: candidate.phone, source: candidate.source,
        hrms_stage: candidate.stage || null, job_opening_id: candidate.job_opening_id || null, job_title: candidate.job_title || null,
        extra: reviewableExtra(parseJson(candidate.extra_json, {})),
      },
      set: { id: set.set_id || set.id, title: set.title, version: set.version, job_role: set.job_role, brand: set.brand, thresholds: set.thresholds, competency_minima: set.competency_minima, stage_weights: set.stage_weights },
      score: parseJson(iv.score_json, null),
      stages: { latest: await latestStageScores(iv.id), history: stageRows.map((s) => ({ stage: s.stage, score: Number(s.score), notes: s.notes, scorer: s.scorer, created_at: s.created_at })) },
      questions: questions.map((q) => {
        const ai = aiRows.find((r) => r.position === q.position);
        const humans = humanRows.filter((h) => h.position === q.position);
        return {
          ...q,
          attempts: attempts
            .filter((a) => a.position === q.position)
            .map((a) => ({
              id: a.id,
              attempt_no: a.attempt_no,
              status: a.status,
              is_final: !!a.is_final,
              mode: a.mode,
              language: a.language,
              started_at: a.started_at,
              submitted_at: a.submitted_at,
              duration_ms: a.duration_ms,
              timed_out: !!a.timed_out,
              late: !!a.late,
              transcript: a.transcript,
              segments: parseJson(a.segments_json, []),
              selected_option: a.selected_option,
              manifest_ok: a.manifest_ok == null ? null : !!a.manifest_ok,
              chunks_received: a.chunks_received,
              expected_chunks: a.expected_chunks,
              recording_bytes: Number(a.recording_bytes || 0),
              recording_mime: a.recording_mime,
              proctoring: parseJson(a.proctor_json, null),
              audio: parseJson(a.audio_json, null),
              media_url: a.recording_file ? signMedia(a.id, req.user) : null,
            })),
          ai: ai
            ? {
                status: ai.status,
                rating: ai.rating,
                passes: parseJson(ai.pass_ratings_json, []),
                evidence: parseJson(ai.evidence_json, []),
                reason: ai.reason,
                missing: parseJson(ai.missing_json, []),
                follow_up: ai.follow_up,
                flags: parseJson(ai.flags_json, []),
              }
            : null,
          human: humans.length ? humans.at(-1) : null,
          human_history: humans.map((h) => ({ status: h.status, rating: h.rating, reason: h.reason, ai_rating: h.ai_rating, reviewer: h.reviewer, created_at: h.created_at })),
        };
      }),
      events: events.map((e) => ({ id: e.id, type: e.type, attempt_id: e.attempt_id, offset_ms: e.offset_ms, data: parseJson(e.data_json, null), created_at: e.created_at })),
      runs,
      permissions: permissionsOf(req.user),
    };
    await auditReq(req, 'report.viewed', 'interview', iv.id);
    res.json(report);
  }),
);

// ---------------------------------------------------------------------------------------------------
// Human review (blueprint §09 step 5, §11)

router.post(
  '/:id/ratings',
  requirePermission('review'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (!SUBMITTED.includes(iv.status)) throw fail(409, 'The candidate has not submitted this interview yet.');
    const snapshot = parseJson(iv.snapshot_json);
    const position = Number(req.body?.position);
    const q = snapshot.questions.find((x) => x.position === position);
    if (!q) throw fail(400, 'Unknown question.');
    if (!q.scored) throw fail(400, 'This question is not scored.');
    const status = req.body?.status === 'NOT_ASSESSED' ? 'NOT_ASSESSED' : 'ASSESSED';
    const rating = status === 'ASSESSED' ? Number(req.body?.rating) : null;
    if (status === 'ASSESSED' && !(Number.isInteger(rating) && rating >= 0 && rating <= 5)) throw fail(400, 'Choose a rating from 0 to 5.');
    const reason = clip(req.body?.reason, 2000);
    if (!reason || reason.length < 5) throw fail(400, 'Write a short reason for your rating. It is kept with the record.');

    const run = await db('aib_evaluation_runs').where({ interview_id: iv.id, is_active: true }).first('id');
    const ai = run ? await db('aib_question_ratings').where({ run_id: run.id, position }).first('rating') : null;
    await db('aib_human_ratings').insert({ interview_id: iv.id, position, user_id: req.user.id, status, rating, reason, ai_rating: ai?.rating ?? null });
    // A change after review was completed re-opens it, so the validated score is confirmed again.
    if (iv.status === 'reviewed') await db('aib_interviews').where({ id: iv.id }).update({ status: 'review_required', reviewed_at: null, reviewed_by: null });
    await auditReq(req, 'rating.set', 'interview', iv.id, { position, status, rating, ai_rating: ai?.rating ?? null });
    res.json({ score: await recomputeInterview(iv.id) });
  }),
);

router.post(
  '/:id/complete-review',
  requirePermission('review'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const open = ['review_required', 'needs_support'].includes(iv.status);
    // A decision can be recorded before the answers are checked; checking them afterwards keeps the decision.
    const decidedUnchecked = iv.status === 'closed' && !iv.reviewed_at;
    if (!open && !decidedUnchecked) throw fail(409, iv.reviewed_at ? 'These answers are already marked as checked.' : 'This interview is not waiting for review.');
    const score = await recomputeInterview(iv.id);
    if (score?.validated?.status !== 'COMPLETE') {
      throw fail(422, 'Rate every required question first. Questions the AI could not assess need your rating.', { not_assessed: score?.validated?.not_assessed || [] });
    }
    await db('aib_interviews').where({ id: iv.id }).update({ ...(open ? { status: 'reviewed' } : {}), reviewed_at: new Date(), reviewed_by: req.user.id });
    await auditReq(req, 'review.completed', 'interview', iv.id, { validated_score: score.validated.overall, overrides: score.overrides });
    res.json({ score: await recomputeInterview(iv.id) });
  }),
);

router.post(
  '/:id/stage-scores',
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const stage = req.body?.stage;
    if (!['founder', 'practical'].includes(stage)) throw fail(400, 'Unknown stage.');
    if (!can(req.user, stage === 'founder' ? 'score_founder' : 'score_practical')) throw fail(403, 'Your role does not allow this.');
    if (!SUBMITTED.includes(iv.status)) throw fail(409, 'The first round is not finished yet.');
    const score = Number(req.body?.score);
    if (!(Number.isFinite(score) && score >= 0 && score <= 100)) throw fail(400, 'Enter a score from 0 to 100.');
    await db('aib_stage_scores').insert({ interview_id: iv.id, stage, user_id: req.user.id, score, notes: clip(req.body?.notes, 4000) });
    await auditReq(req, 'stage_score.set', 'interview', iv.id, { stage, score });
    res.json({ score: await recomputeInterview(iv.id) });
  }),
);

router.post(
  '/:id/decision',
  requirePermission('decide'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const decision = req.body?.decision;
    if (!DECISIONS.includes(decision)) throw fail(400, 'Choose a decision.');
    const reason = clip(req.body?.reason, 2000);
    if (!reason || reason.length < 5) throw fail(400, 'Write the reason for this decision. It is kept with the record.');
    if (!SUBMITTED.includes(iv.status)) throw fail(409, 'The candidate has not submitted this interview yet.');
    const patch = { decision, decision_reason: reason, decision_by: req.user.id, decision_at: new Date() };
    if (['selected', 'rejected'].includes(decision)) patch.status = 'closed';
    else if (iv.status === 'closed') patch.status = iv.reviewed_at ? 'reviewed' : 'review_required';
    // "Next round": keep the details and email the candidate automatically, unless HR untick it.
    const notify = decision === 'shortlisted' && req.body?.notify !== false;
    if (decision === 'shortlisted') patch.next_round_json = JSON.stringify(cleanNextRound(req.body?.next_round));
    await db.transaction(async (trx) => {
      await trx('aib_interviews').where({ id: iv.id }).update(patch);
      if (notify) await queueNextRoundEmail(iv.id, trx);
      else if (decision === 'shortlisted') await trx('aib_interviews').where({ id: iv.id }).update({ next_round_email_status: 'skipped', next_round_email_error: null });
    });
    await auditReq(req, 'decision.recorded', 'interview', iv.id, { decision, next_round_email: notify });
    res.json({ ok: true, next_round_email: notify ? 'pending' : null });
  }),
);

/** Sends the next-round email again (optionally with changed details). */
router.post(
  '/:id/next-round-email',
  requirePermission('decide'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (iv.decision !== 'shortlisted') throw fail(409, 'Choose “Next round” as the decision first.');
    if (req.body?.next_round) await db('aib_interviews').where({ id: iv.id }).update({ next_round_json: JSON.stringify(cleanNextRound(req.body.next_round)) });
    await queueNextRoundEmail(iv.id);
    await auditReq(req, 'next_round.email', 'interview', iv.id);
    res.json({ ok: true, next_round_email: 'pending' });
  }),
);

/** The next-round message as a WhatsApp link, for HR to send from their own phone. */
router.post(
  '/:id/next-round-whatsapp',
  requirePermission('decide'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (iv.decision !== 'shortlisted') throw fail(409, 'Choose “Next round” as the decision first.');
    const share = await nextRoundWhatsapp(iv.id);
    await auditReq(req, 'next_round.whatsapp', 'interview', iv.id);
    res.json(share);
  }),
);

router.patch(
  '/:id/notes',
  requirePermission('review'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    await db('aib_interviews').where({ id: iv.id }).update({ recruiter_notes: clip(req.body?.recruiter_notes, 10000) });
    await auditReq(req, 'notes.updated', 'interview', iv.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/reevaluate',
  requirePermission('review'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (!SUBMITTED.includes(iv.status)) throw fail(409, 'The candidate has not submitted this interview yet.');
    await db('aib_interviews').where({ id: iv.id }).update({ ai_status: 'pending', ai_error: null });
    await queueEvaluation(iv.id, { requestedBy: req.user.id, reason: 'manual' });
    await auditReq(req, 'evaluation.requested', 'interview', iv.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/reveal-video',
  requirePermission('view_reports'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    await auditReq(req, 'video.revealed', 'interview', iv.id, { attempt_id: Number(req.body?.attempt_id) || null });
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------------------------------------------
// Invite management

router.post(
  '/:id/resend',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (!OPEN.includes(iv.status) && iv.status !== 'expired') throw fail(409, 'This interview can no longer be resent.');
    const minExpiry = addDays(new Date(), 2);
    if (new Date(iv.expires_at) < minExpiry) await db('aib_interviews').where({ id: iv.id }).update({ expires_at: addDays(new Date(), config.inviteExpiryDays) });
    if (iv.status === 'expired') await db('aib_interviews').where({ id: iv.id }).update({ status: iv.started_at ? 'paused' : iv.consent_at ? 'consented' : 'invited' });
    await queueInviteEmail(iv.id);
    await auditReq(req, 'invite.resent', 'interview', iv.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/link',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const link = await issueLink(iv.id, { extendDays: config.inviteExpiryDays });
    await auditReq(req, 'invite.link_copied', 'interview', iv.id);
    res.json({ link });
  }),
);

router.post(
  '/:id/whatsapp',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    const share = await whatsappShare(iv.id);
    await auditReq(req, 'invite.whatsapp', 'interview', iv.id);
    res.json(share);
  }),
);

router.post(
  '/:id/cancel',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (!OPEN.includes(iv.status) && iv.status !== 'expired') throw fail(409, 'Only an interview that has not been submitted can be cancelled.');
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'cancelled', session_key_hash: null });
    await auditReq(req, 'interview.cancelled', 'interview', iv.id);
    res.json({ ok: true });
  }),
);

/** NEEDS_SUPPORT -> lets the candidate continue from the question they were on (blueprint §03). */
router.post(
  '/:id/allow-continue',
  requirePermission('invite'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    if (iv.status !== 'needs_support' || iv.submitted_at) throw fail(409, 'Only an interview that stopped for support can be continued.');
    await db('aib_answer_attempts').where({ interview_id: iv.id, position: iv.current_position, status: 'abandoned' }).update({ status: 'superseded' });
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'paused', expires_at: addDays(new Date(), Math.max(2, Math.min(config.inviteExpiryDays, 7))) });
    await db('aib_interview_events').insert({ interview_id: iv.id, type: 'support_allowed_continue' });
    await auditReq(req, 'interview.allowed_continue', 'interview', iv.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/delete-media',
  requirePermission('delete_media'),
  asyncRoute(async (req, res) => {
    const iv = await getInterview(req.params.id, req);
    await deleteRecordings(iv.id, { actorType: 'user', actorId: req.user.id, reason: clip(req.body?.reason, 500) || 'manual' });
    res.json({ ok: true });
  }),
);

module.exports = router;
