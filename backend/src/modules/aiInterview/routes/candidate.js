const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { db, insertId } = require('../db/knex');
const { config } = require('../config');
const storage = require('../services/storage');
const email = require('../services/email');
const { loadSet, buildSnapshot, candidateView } = require('../services/questionSets');
const { setSummary, OPEN } = require('../services/invites');
const { queueEvaluation } = require('../services/workers');
const { audit } = require('../services/audit');
const { fail, asyncRoute, sha256, randomToken, parseJson, toJson, intParam, normalizeEmail } = require('../lib/util');
const { candidateName } = require('../lib/hrms');
const { cleanAnswerSummary, summariseInterview, cleanAudio } = require('../services/proctoring');

/**
 * Candidate API, reached only through the personal link (/interview/:token). The server owns the state
 * (blueprint §03): a closed tab or lost connection never fails an interview; the candidate opens the link
 * again and continues from the question they were on. Every attempt is kept (never overwritten).
 */
const router = express.Router({ mergeParams: true });

const otpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many tries. Please wait a few minutes.' } });
const ALLOWED_EVENTS = new Set([
  'tab_hidden', 'tab_visible', 'window_blur', 'window_focus', 'offline', 'online', 'recorder_error', 'speech_error',
  'speech_unavailable', 'tts_unavailable', 'permission_denied', 'upload_retry', 'question_repeated', 'device_check_passed',
  'calibration_done', 'calibration_failed', 'face_tracking_unavailable', 'practice_done',
]);
const STARTED_GRACE_HOURS = 24; // an interview already under way can be finished a day past the deadline

/** A code is emailed to the candidate before they start, when email is set up and they have an address. */
const otpRequired = (candidate) => config.requireOtp && email.isConfigured() && !!normalizeEmail(candidate?.email);
const candidateOf = (iv) => db('candidates as c').where('c.id', iv.candidate_id).first({ name: candidateName('c') }, 'c.email').then((c) => c || { name: '', email: null });
const maskEmail = (e) => String(e || '').replace(/^(.)(.*)(.@.*)$/, (_, a, b, c) => a + '*'.repeat(Math.min(b.length, 6)) + c);

async function loadByToken(req) {
  const token = String(req.params.token || '');
  if (token.length < 20 || token.length > 100) throw fail(404, 'This interview link is not valid.');
  const iv = await db('aib_interviews').where({ token_hash: sha256(token) }).first();
  if (!iv) throw fail(404, 'This interview link is not valid. If you received a newer email or message from us, please use the link in that one.');

  const now = Date.now();
  const deadline = new Date(iv.expires_at).getTime();
  const started = ['in_progress', 'paused'].includes(iv.status);
  if (OPEN.includes(iv.status) && now > deadline + (started ? STARTED_GRACE_HOURS * 3600000 : 0)) {
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'expired' });
    await audit({ actorType: 'system', action: 'interview.expired', entityType: 'interview', entityId: iv.id });
    iv.status = 'expired';
  }
  return iv;
}

function requireSession(req, iv) {
  const key = req.get('x-interview-session');
  if (!key) throw fail(401, 'Please verify it is you first.', { code: 'VERIFY_REQUIRED' });
  if (!iv.session_key_hash || sha256(key) !== iv.session_key_hash) {
    throw fail(409, 'This interview was opened in another tab or device. Please continue there, or open your link again here.', { code: 'SESSION_REPLACED' });
  }
}

function requireOpen(iv) {
  if (iv.ended_reason === 'left_tab') {
    throw fail(410, 'Your interview has ended because you left the interview page. Your answers until then were sent to the hiring team.', { code: 'ENDED_LEFT_TAB' });
  }
  if (iv.status === 'expired') throw fail(410, 'The deadline for this interview has passed. Please contact the hiring team if you still want to take it.', { code: 'EXPIRED' });
  if (['cancelled', 'withdrawn'].includes(iv.status)) throw fail(410, 'This interview is no longer available.', { code: iv.status.toUpperCase() });
  if (iv.status === 'needs_support' && !iv.submitted_at) {
    throw fail(423, 'Your interview is on hold. The hiring team has been told and will contact you so you can continue from where you stopped.', { code: 'NEEDS_SUPPORT' });
  }
  if (!OPEN.includes(iv.status)) throw fail(409, 'You have already submitted this interview. Thank you!', { code: 'SUBMITTED' });
}

/** Loads the interview by link, checks the session and that the interview is still open. */
const withSession = (handler) =>
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    requireSession(req, iv);
    requireOpen(iv);
    return handler(req, res, iv);
  });

async function event(interviewId, type, { attemptId = null, offsetMs = null, data = null } = {}) {
  await db('aib_interview_events').insert({ interview_id: interviewId, attempt_id: attemptId, type, offset_ms: offsetMs, data_json: toJson(data) });
}

async function publicInfo(iv) {
  const candidate = await candidateOf(iv);
  const set = await loadSet(iv.question_set_id);
  const { questionCount, minutes } = await setSummary(iv.question_set_id);
  return {
    status: iv.status,
    company: await email.companyName(iv.organization_id),
    candidate_first_name: String(candidate.name || '').trim().split(/\s+/)[0],
    title: set.title,
    role: set.job_role || set.title,
    brand: set.brand,
    instructions: set.instructions,
    question_count: questionCount,
    minutes,
    expires_at: iv.expires_at,
    languages: set.languages,
    allow_audio_only: set.allow_audio_only,
    allow_text_mode: set.allow_text_mode,
    otp_required: otpRequired(candidate),
    ended_reason: iv.ended_reason || null,
    end_on_tab_switch: set.end_on_tab_switch !== false,
    face_tracking: set.face_tracking !== false,
    email_masked: maskEmail(candidate.email),
    consent_version: config.consentVersion,
    media_retention_days: config.mediaRetentionDays,
    hr_contact: config.hrContactEmail || null,
  };
}

async function sessionState(iv) {
  const fresh = await db('aib_interviews').where({ id: iv.id }).first();
  const inFlight = await db('aib_answer_attempts')
    .where({ interview_id: fresh.id, position: fresh.current_position, status: 'recording' })
    .orderBy('attempt_no', 'desc')
    .first('id', 'chunks_received', 'mode');
  return {
    status: fresh.status,
    consented: !!fresh.consent_at,
    answer_mode: fresh.answer_mode,
    language: fresh.language,
    current_position: fresh.current_position,
    question_count: fresh.question_count,
    started: !!fresh.started_at,
    end_on_tab_switch: parseJson(fresh.snapshot_json, null)?.end_on_tab_switch !== false,
    face_tracking: fresh.snapshot_json ? parseJson(fresh.snapshot_json, null)?.face_tracking === true : (await loadSet(fresh.question_set_id))?.face_tracking !== false,
    in_flight_attempt: inFlight || null,
  };
}

// ---------------------------------------------------------------------------------------------------
// Before the session

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    res.json(await publicInfo(iv));
  }),
);

router.post(
  '/otp/send',
  otpLimiter,
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    requireOpen(iv);
    const candidate = await candidateOf(iv);
    if (!otpRequired(candidate)) throw fail(400, 'No code is needed. Continue to the next step.');
    if (iv.otp_sent_at && Date.now() - new Date(iv.otp_sent_at).getTime() < 45000) throw fail(429, 'A code was just sent. Please wait a moment before asking for another.');
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await db('aib_interviews')
      .where({ id: iv.id })
      .update({ otp_hash: sha256(`${iv.id}:${code}`), otp_expires_at: new Date(Date.now() + config.otpTtlMin * 60000), otp_attempts: 0, otp_sent_at: new Date() });
    try {
      const msg = await email.otpEmail({ organizationId: iv.organization_id, candidateName: candidate.name, code, minutes: config.otpTtlMin });
      await email.sendMail({ organizationId: iv.organization_id, to: candidate.email, ...msg });
    } catch (err) {
      console.error('[otp] send failed:', err.message);
      throw fail(502, 'We could not send the code just now. Please try again in a minute.');
    }
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'otp.sent', entityType: 'interview', entityId: iv.id, ip: req.ip });
    res.json({ sent: true, email_masked: maskEmail(candidate.email) });
  }),
);

/** Verifies the code (or, without email, just the link) and gives this tab the session key. */
router.post(
  '/verify',
  otpLimiter,
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    requireOpen(iv);
    const needsCode = otpRequired(await candidateOf(iv));
    if (needsCode) {
      const code = String(req.body?.code || '').replace(/\D/g, '');
      if (!iv.otp_hash || !iv.otp_expires_at) throw fail(400, 'Ask for a code first.');
      if (iv.otp_attempts >= 5) throw fail(429, 'Too many wrong codes. Ask for a new code.');
      if (new Date(iv.otp_expires_at) < new Date()) throw fail(400, 'This code has expired. Ask for a new one.');
      const a = Buffer.from(sha256(`${iv.id}:${code}`));
      const b = Buffer.from(iv.otp_hash);
      if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) {
        await db('aib_interviews').where({ id: iv.id }).increment('otp_attempts', 1);
        throw fail(400, 'That code is not right. Check the latest email from us and try again.');
      }
    }
    const sessionKey = randomToken();
    const resumed = !!iv.session_key_hash;
    await db('aib_interviews')
      .where({ id: iv.id })
      .update({ session_key_hash: sha256(sessionKey), otp_hash: null, otp_expires_at: null, verified_at: iv.verified_at || new Date() });
    await event(iv.id, resumed ? 'session_reopened' : 'session_opened', { data: { ua: String(req.get('user-agent') || '').slice(0, 300) } });
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: needsCode ? 'otp.verified' : 'link.opened', entityType: 'interview', entityId: iv.id, ip: req.ip });
    res.json({ session_key: sessionKey, state: await sessionState(iv) });
  }),
);

// ---------------------------------------------------------------------------------------------------
// Session

router.get(
  '/state',
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    requireSession(req, iv);
    res.json(await sessionState(iv));
  }),
);

router.post(
  '/consent',
  withSession(async (req, res, iv) => {
    const { agree, terms, mode, language, device } = req.body || {};
    if (agree !== true || terms !== true) throw fail(400, 'Please read the terms and conditions and agree to them to continue, or contact the hiring team for another option.');
    const set = await loadSet(iv.question_set_id);
    // With face and eye tracking the camera must be on, so only video answers are possible.
    const modes = set.face_tracking ? ['video'] : ['video', ...(set.allow_audio_only ? ['audio'] : []), ...(set.allow_text_mode ? ['text'] : [])];
    if (!modes.includes(mode)) throw fail(400, set.face_tracking ? 'This interview is answered on video, with your camera on.' : 'Choose how you want to answer.');
    if (!set.languages.includes(language)) throw fail(400, 'Choose a language for your answers.');
    if (iv.started_at && iv.answer_mode && iv.answer_mode !== mode) throw fail(409, 'The answer mode cannot change once the interview has started.');
    await db('aib_interviews')
      .where({ id: iv.id })
      .update({
        consent_at: new Date(),
        consent_version: config.consentVersion,
        consent_ip: String(req.ip || '').slice(0, 64),
        consent_user_agent: String(req.get('user-agent') || '').slice(0, 500),
        answer_mode: mode,
        language,
        device_json: toJson(device && typeof device === 'object' ? device : null),
        status: iv.status === 'invited' ? 'consented' : iv.status,
      });
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'consent.given', entityType: 'interview', entityId: iv.id, details: { version: config.consentVersion, mode, language }, ip: req.ip });
    res.json(await sessionState(iv));
  }),
);

router.post(
  '/start',
  withSession(async (req, res, iv) => {
    if (!iv.consent_at) throw fail(409, 'Please agree to the notice first.');
    if (iv.status === 'in_progress') return res.json(await sessionState(iv));
    if (iv.status === 'paused') {
      await db('aib_interviews').where({ id: iv.id }).update({ status: 'in_progress' });
      await event(iv.id, 'resumed');
      return res.json(await sessionState(iv));
    }
    const set = await loadSet(iv.question_set_id);
    if (set.status !== 'published' && set.status !== 'archived') throw fail(409, 'This interview is not available right now. Please contact the hiring team.');
    const { json, hash, snapshot } = buildSnapshot(set);
    await db('aib_interviews')
      .where({ id: iv.id })
      .update({ status: 'in_progress', started_at: new Date(), snapshot_json: json, snapshot_hash: hash, question_count: snapshot.questions.length, current_position: 0 });
    await event(iv.id, 'started');
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'interview.started', entityType: 'interview', entityId: iv.id, details: { set_id: set.id, version: set.version }, ip: req.ip });
    res.json(await sessionState(iv));
  }),
);

/** Pausing is only allowed between questions (review §1). */
router.post(
  '/pause',
  withSession(async (req, res, iv) => {
    if (iv.status !== 'in_progress') throw fail(409, 'The interview is not running.');
    const recording = await db('aib_answer_attempts').where({ interview_id: iv.id, position: iv.current_position, status: 'recording' }).first('id');
    if (recording) throw fail(409, 'Please finish this answer first. You can take a break before the next question.');
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'paused' });
    await event(iv.id, 'paused');
    res.json(await sessionState(iv));
  }),
);

router.post(
  '/withdraw',
  withSession(async (req, res, iv) => {
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'withdrawn', session_key_hash: null });
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'interview.withdrawn', entityType: 'interview', entityId: iv.id, details: { reason: String(req.body?.reason || '').slice(0, 500) || null }, ip: req.ip });
    res.json({ status: 'withdrawn' });
  }),
);

/**
 * Opens the current question and starts a new attempt for it. If an earlier attempt for the same question
 * was interrupted (tab closed, connection lost), it is kept, marked abandoned, and shown to the reviewer.
 */
router.post(
  '/questions/current',
  withSession(async (req, res, iv) => {
    if (iv.status !== 'in_progress') throw fail(409, iv.status === 'paused' ? 'Resume the interview first.' : 'Start the interview first.');
    const snapshot = parseJson(iv.snapshot_json);
    const position = iv.current_position;
    if (position >= snapshot.questions.length) return res.json({ done: true, total: snapshot.questions.length });
    const q = snapshot.questions[position];

    // One request at a time per interview (the row lock), so two tabs or a double request from the
    // browser can't both open the same question. A request repeated within a few seconds, before anything
    // was recorded, gets the attempt the first one opened instead of counting as a restart.
    const opened = await db.transaction(async (trx) => {
      await trx('aib_interviews').where({ id: iv.id }).forUpdate().first('id');
      const previous = await trx('aib_answer_attempts').where({ interview_id: iv.id, position }).orderBy('attempt_no');
      const latest = previous.at(-1);
      if (latest?.status === 'recording' && !latest.chunks_received && Date.now() - new Date(latest.started_at).getTime() < 10000) {
        const redone = previous.filter((a) => a.status === 'redone').length;
        const before = previous.at(-2);
        return {
          attemptId: latest.id,
          attemptNo: latest.attempt_no,
          mode: latest.mode,
          interrupted: !!before && before.status !== 'redone',
          redosLeft: Math.max(0, redoAllowance(snapshot) - redone),
        };
      }
      const abandoned = previous.filter((a) => a.status === 'abandoned').length + previous.filter((a) => a.status === 'recording').length;
      if (abandoned > config.maxQuestionRestarts) {
        await trx('aib_interviews').where({ id: iv.id }).update({ status: 'needs_support' });
        await trx('aib_interview_events').insert({ interview_id: iv.id, type: 'restart_limit_reached', data_json: toJson({ position }) });
        return { needsSupport: true };
      }
      for (const a of previous.filter((x) => x.status === 'recording')) {
        await trx('aib_answer_attempts').where({ id: a.id }).update({ status: 'abandoned' });
        await trx('aib_interview_events').insert({ interview_id: iv.id, attempt_id: a.id, type: 'question_restarted', data_json: toJson({ position, attempt_no: a.attempt_no }) });
      }
      const mode = q.type === 'mcq' ? 'choice' : iv.answer_mode;
      const attemptNo = (latest?.attempt_no || 0) + 1;
      const interrupted = !!latest && latest.status !== 'redone';
      const attemptId = await insertId(trx, 'aib_answer_attempts', {
        interview_id: iv.id,
        position,
        question_id: q.id,
        attempt_no: attemptNo,
        status: 'recording',
        mode,
        language: iv.language,
        started_at: new Date(),
      });
      const redone = previous.filter((a) => a.status === 'redone').length;
      return { attemptId, attemptNo, mode, interrupted, redosLeft: Math.max(0, redoAllowance(snapshot) - redone) };
    });
    if (opened.needsSupport) {
      throw fail(409, 'This question was interrupted several times. The hiring team has been told and will contact you to continue.', { code: 'NEEDS_SUPPORT' });
    }
    const { attemptId, attemptNo, mode, interrupted, redosLeft } = opened;
    res.json({
      attempt_id: attemptId,
      attempt_no: attemptNo,
      interrupted,
      redos_left: ['video', 'audio'].includes(mode) ? redosLeft : 0,
      total: snapshot.questions.length,
      mode,
      language: iv.language,
      question: candidateView(q, snapshot),
    });
  }),
);

/** How many times the candidate may record one answer again (set per role; interviews started before this existed: none). */
function redoAllowance(snapshot) {
  const n = Number(snapshot?.answer_redos);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 2) : 0;
}

/**
 * The candidate listened back / looked at their answer and wants to record it again (blueprint §15:
 * "Review / submit — confirm recording; retry per policy"). The recording so far is kept and linked
 * (status 'redone'), never overwritten; the next /questions/current opens a fresh attempt.
 */
router.post(
  '/attempts/:attemptId/redo',
  withSession(async (req, res, iv) => {
    if (iv.status !== 'in_progress') throw fail(409, 'The interview is not running.');
    const attempt = await loadAttempt(iv, req.params.attemptId);
    if (attempt.status !== 'recording') throw fail(409, 'This answer is already finished.', { code: 'ATTEMPT_CLOSED' });
    if (!['video', 'audio'].includes(attempt.mode)) throw fail(400, 'Only spoken answers can be recorded again.');
    const snapshot = parseJson(iv.snapshot_json);
    const left = await db.transaction(async (trx) => {
      await trx('aib_interviews').where({ id: iv.id }).forUpdate().first('id');
      const redone = await trx('aib_answer_attempts').where({ interview_id: iv.id, position: attempt.position, status: 'redone' }).count({ n: 'id' }).first();
      const allowed = redoAllowance(snapshot);
      if (Number(redone?.n || 0) >= allowed) return -1;
      const changed = await trx('aib_answer_attempts').where({ id: attempt.id, status: 'recording' }).update({ status: 'redone' });
      if (!changed) return -2;
      await trx('aib_interview_events').insert({ interview_id: iv.id, attempt_id: attempt.id, type: 'answer_recorded_again', data_json: toJson({ position: attempt.position, attempt_no: attempt.attempt_no }) });
      return allowed - Number(redone?.n || 0) - 1;
    });
    if (left === -1) throw fail(409, 'You cannot record this answer again. Please submit it.', { code: 'NO_REDO_LEFT' });
    if (left === -2) throw fail(409, 'This answer is already finished.', { code: 'ATTEMPT_CLOSED' });
    res.json({ ok: true, redos_left: left });
  }),
);

async function loadAttempt(iv, id) {
  const attempt = await db('aib_answer_attempts').where({ id: intParam(id), interview_id: iv.id }).first();
  if (!attempt) throw fail(404, 'Answer not found.');
  return attempt;
}

/** One approved neutral clarification per answer, three per interview (blueprint §06). */
router.post(
  '/attempts/:attemptId/clarify',
  withSession(async (req, res, iv) => {
    const attempt = await loadAttempt(iv, req.params.attemptId);
    if (attempt.status !== 'recording') throw fail(409, 'This answer is already finished.');
    const q = parseJson(iv.snapshot_json).questions[attempt.position];
    const used = await db('aib_answer_attempts').where({ interview_id: iv.id }).sum({ n: 'clarifications_used' }).first();
    const list = q.clarifications || [];
    if (!list.length || attempt.clarifications_used >= 1 || Number(used?.n || 0) >= 3) throw fail(409, 'No further clarification is available for this question.');
    await db('aib_answer_attempts').where({ id: attempt.id }).update({ clarifications_used: attempt.clarifications_used + 1 });
    await event(iv.id, 'clarification_given', { attemptId: attempt.id });
    res.json({ text: list[0] });
  }),
);

/**
 * Receives one numbered piece of the recording. Pieces must arrive in order with their SHA-256; a piece
 * sent twice is accepted once (blueprint §05: contiguous sequence, checksum, ownership).
 */
router.put(
  '/attempts/:attemptId/chunks/:ordinal',
  express.raw({ type: () => true, limit: config.maxChunkBytes }),
  withSession(async (req, res, iv) => {
    const attempt = await loadAttempt(iv, req.params.attemptId);
    if (!['video', 'audio'].includes(attempt.mode)) throw fail(400, 'This answer is not recorded.');
    if (attempt.status !== 'recording') throw fail(409, 'This answer is already finished.', { code: 'ATTEMPT_CLOSED' });
    const ordinal = Number(req.params.ordinal);
    if (!Number.isInteger(ordinal) || ordinal < 0) throw fail(400, 'Invalid piece number.');
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!body.length) throw fail(400, 'Empty recording piece.');
    const declared = String(req.get('x-chunk-sha256') || '').toLowerCase();
    const actual = crypto.createHash('sha256').update(body).digest('hex');
    if (declared !== actual) throw fail(422, 'The recording piece was damaged on the way. Sending it again.', { code: 'CHECKSUM_MISMATCH' });

    if (ordinal < attempt.chunks_received) {
      const stored = await db('aib_media_chunks').where({ attempt_id: attempt.id, ordinal }).first('sha256');
      if (stored?.sha256 === actual) return res.json({ received: attempt.chunks_received, duplicate: true });
      throw fail(409, 'A different piece with this number was already received.', { code: 'CHUNK_CONFLICT' });
    }
    if (ordinal > attempt.chunks_received) throw fail(409, 'A piece is missing before this one.', { code: 'CHUNK_GAP', expected: attempt.chunks_received });

    let mime = attempt.recording_mime;
    let file = attempt.recording_file;
    if (ordinal === 0) {
      mime = String(req.get('x-recording-mime') || '').trim().toLowerCase();
      if (!storage.ALLOWED_MIME.test(mime)) throw fail(415, 'This recording format is not supported. Please use Chrome or Edge.');
      if (attempt.mode === 'audio' && !mime.startsWith('audio/')) throw fail(415, 'Audio-only answers must be audio recordings.');
      file = storage.recordingRelPath(iv.id, attempt.id, attempt.attempt_no, mime);
      await storage.removeFile(file); // a partial file from a crashed upload of piece 0
    }
    // Claim the ordinal first so two parallel uploads of the same piece cannot both append.
    try {
      await db('aib_media_chunks').insert({ attempt_id: attempt.id, ordinal, bytes: body.length, sha256: actual });
    } catch {
      return res.json({ received: ordinal + 1, duplicate: true });
    }
    await storage.appendChunk(file, body);
    await db('aib_answer_attempts')
      .where({ id: attempt.id })
      .update({ recording_file: file, recording_mime: mime, chunks_received: ordinal + 1, recording_bytes: Number(attempt.recording_bytes || 0) + body.length });
    res.json({ received: ordinal + 1 });
  }),
);

function cleanSegments(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 800)
    .map((s) => ({
      start_ms: Number.isFinite(Number(s?.start_ms)) ? Math.max(0, Math.round(Number(s.start_ms))) : null,
      end_ms: Number.isFinite(Number(s?.end_ms)) ? Math.max(0, Math.round(Number(s.end_ms))) : null,
      text: String(s?.text || '').replace(/\s+/g, ' ').trim().slice(0, 4000),
    }))
    .filter((s) => s.text)
    .map((s, i) => ({ id: `s${i + 1}`, ...s }));
}

/** Seals an answer: checks the recording is complete, stores the transcript or choice, moves to the next question. */
router.post(
  '/attempts/:attemptId/finalize',
  withSession(async (req, res, iv) => {
    const attempt = await loadAttempt(iv, req.params.attemptId);
    const snapshot = parseJson(iv.snapshot_json);
    const total = snapshot.questions.length;
    if (attempt.status === 'submitted') {
      // The same finalize sent twice (e.g. a retry after a lost response): same answer, no change.
      const fresh = await db('aib_interviews').where({ id: iv.id }).first('current_position');
      return res.json({ next_position: fresh.current_position, done: fresh.current_position >= total, duplicate: true });
    }
    if (attempt.status !== 'recording') throw fail(409, 'This answer was replaced by a newer attempt.', { code: 'ATTEMPT_CLOSED' });
    if (attempt.position !== iv.current_position) throw fail(409, 'This is not the current question.');
    const q = snapshot.questions[attempt.position];
    const body = req.body || {};
    const patch = { status: 'submitted', is_final: true, submitted_at: new Date(), timed_out: body.timed_out === true };

    if (attempt.mode === 'choice') {
      const sel = body.selected_option;
      if (sel != null && !(Number.isInteger(sel) && sel >= 0 && sel < (q.options || []).length)) throw fail(400, 'Choose one of the options.');
      if (sel == null && !patch.timed_out) throw fail(400, 'Choose one of the options.');
      patch.selected_option = sel ?? null;
    } else {
      const segments = cleanSegments(body.segments);
      const typed = String(body.transcript || '').trim().slice(0, 20000);
      if (attempt.mode === 'text') {
        if (!typed && !patch.timed_out) throw fail(400, 'Please type your answer, or wait for the time to run out to skip.');
        patch.transcript = typed;
        patch.segments_json = null;
      } else {
        patch.transcript = segments.length ? segments.map((s) => s.text).join(' ') : typed;
        patch.segments_json = toJson(segments);
        const expected = Number(body.expected_chunks);
        if (!Number.isInteger(expected) || expected < 0) throw fail(400, 'Missing recording summary.');
        if (expected > attempt.chunks_received && body.give_up_missing !== true) {
          throw fail(409, 'Some of the recording has not arrived yet.', { code: 'CHUNKS_MISSING', received: attempt.chunks_received, expected });
        }
        patch.expected_chunks = expected;
        patch.manifest_ok = expected === attempt.chunks_received && expected > 0;
        const proctoring = cleanAnswerSummary(body.proctoring);
        if (proctoring) patch.proctor_json = toJson(proctoring);
        const audio = cleanAudio(body.audio);
        if (audio) patch.audio_json = toJson(audio);
      }
      if (body.language && snapshot.languages.includes(body.language)) patch.language = body.language;
    }
    const started = new Date(attempt.started_at).getTime();
    patch.duration_ms = Date.now() - started;
    const prep = q.type === 'mcq' ? 0 : (q.prep_sec ?? snapshot.prep_sec ?? 15);
    patch.late = patch.duration_ms > (q.time_limit_sec + prep + config.answerGraceSec) * 1000;

    const nextPosition = attempt.position + 1;
    await db.transaction(async (trx) => {
      await trx('aib_answer_attempts').where({ interview_id: iv.id, position: attempt.position }).update({ is_final: false });
      await trx('aib_answer_attempts').where({ id: attempt.id }).update(patch);
      await trx('aib_interviews').where({ id: iv.id }).update({ current_position: nextPosition });
    });
    if (patch.manifest_ok === false) await event(iv.id, 'recording_incomplete', { attemptId: attempt.id, data: { expected: patch.expected_chunks, received: attempt.chunks_received } });
    res.json({ next_position: nextPosition, done: nextPosition >= total });
  }),
);

router.post(
  '/events',
  withSession(async (req, res, iv) => {
    const list = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    const attemptIds = new Set(await db('aib_answer_attempts').where({ interview_id: iv.id }).pluck('id'));
    const rows = list
      .filter((e) => ALLOWED_EVENTS.has(e?.type))
      .map((e) => ({
        interview_id: iv.id,
        attempt_id: attemptIds.has(Number(e.attempt_id)) ? Number(e.attempt_id) : null,
        type: e.type,
        offset_ms: Number.isFinite(Number(e.offset_ms)) ? Math.round(Number(e.offset_ms)) : null,
        data_json: e.data && typeof e.data === 'object' ? JSON.stringify(e.data).slice(0, 1000) : null,
      }));
    if (rows.length) await db('aib_interview_events').insert(rows);
    res.json({ stored: rows.length });
  }),
);

/**
 * The candidate left the interview page (another tab or app) while the interview was running. The terms
 * they accepted say this ends the interview: it is closed now, what they answered so far is sent to the
 * hiring team, and questions they did not reach count as not answered.
 */
router.post(
  '/end',
  withSession(async (req, res, iv) => {
    if (!['in_progress', 'paused'].includes(iv.status)) throw fail(409, 'The interview is not running.');
    if (parseJson(iv.snapshot_json, null)?.end_on_tab_switch === false) throw fail(409, 'This interview does not end when you leave the page.');
    const reason = 'left_tab';
    await db.transaction(async (trx) => {
      await trx('aib_answer_attempts').where({ interview_id: iv.id, status: 'recording' }).update({ status: 'abandoned' });
      await trx('aib_interviews')
        .where({ id: iv.id })
        .update({ status: 'submitted', submitted_at: new Date(), ended_reason: reason, session_key_hash: null });
      await trx('aib_interview_events').insert({ interview_id: iv.id, type: 'ended_left_tab', offset_ms: Number.isFinite(Number(req.body?.offset_ms)) ? Number(req.body.offset_ms) : null, data_json: toJson({ position: iv.current_position }) });
    });
    await summariseInterview(iv.id);
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'interview.ended_left_tab', entityType: 'interview', entityId: iv.id, details: { position: iv.current_position }, ip: req.ip });
    await queueEvaluation(iv.id, { reason: 'ended' });
    res.json({ status: 'submitted', ended_reason: reason });
  }),
);

/** Locks the interview and queues the evaluation (blueprint §03: SUBMITTED -> PROCESSING). */
router.post(
  '/submit',
  asyncRoute(async (req, res) => {
    const iv = await loadByToken(req);
    // A repeated submit (lost response) after the session key was cleared: same result, nothing changes.
    if (iv.submitted_at && ['submitted', 'review_required', 'reviewed', 'closed', 'needs_support'].includes(iv.status)) return res.json({ status: 'submitted', duplicate: true });
    requireSession(req, iv);
    requireOpen(iv);
    if (iv.status !== 'in_progress' && iv.status !== 'paused') throw fail(409, 'Start the interview first.');
    if (iv.current_position < iv.question_count) throw fail(409, 'Please answer every question before submitting.', { code: 'INCOMPLETE' });
    await db('aib_interviews').where({ id: iv.id }).update({ status: 'submitted', submitted_at: new Date(), session_key_hash: null });
    await summariseInterview(iv.id);
    await audit({ actorType: 'candidate', actorId: iv.candidate_id, action: 'interview.submitted', entityType: 'interview', entityId: iv.id, ip: req.ip });
    await queueEvaluation(iv.id);
    res.json({ status: 'submitted' });
  }),
);

module.exports = router;
