/**
 * End-to-end test of the AI Interviews module on a throwaway MySQL database (AIB_TEST_DB, default
 * hrms_aib_test, created and dropped here; the HRMS tables it needs are copied from the database in
 * backend/.env, structure only). Question set -> invite -> candidate interview with a chunked recording
 * -> AI evaluation (fake provider) -> HR review -> decision, plus HRMS roles, organisation separation,
 * the Excel import into the HRMS candidates table and the CSV export.
 *
 * Run: npm run test:ai-interviews   (needs the local MySQL from backend/.env)
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

require('dotenv').config({ path: path.resolve(__dirname, '../../../../.env') });
const SOURCE_DB = process.env.DB_NAME;
const TEST_DB = process.env.AIB_TEST_DB || 'hrms_aib_test';
if (!/^[a-z0-9_]*test[a-z0-9_]*$/i.test(TEST_DB)) throw new Error('AIB_TEST_DB must contain "test"; it is dropped by this test.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aib-test-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_NAME: TEST_DB,
  AIB_STORAGE_DIR: path.join(tmp, 'storage'),
  APP_URL: 'http://app.test',
  AI_PROVIDER: '',
  AIB_AI_PROVIDER: '',
  AIB_EVAL_PASSES: '2',
  GMAIL_USER: '',
  GMAIL_APP_PASSWORD: '',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
});

const mysql = require('mysql2/promise');
const express = require('express');
const request = require('supertest');
const ExcelJS = require('exceljs');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Staff as the HRMS authenticate middleware would set them: Bearer <name>.
const STAFF = {
  admin: { id: 1, organization_id: 1, roles: ['ORG_ADMIN'] },
  hr: { id: 2, organization_id: 1, roles: ['HR_ADMIN'] },
  manager: { id: 3, organization_id: 1, roles: ['MANAGER'] },
  employee: { id: 4, organization_id: 1, roles: ['EMPLOYEE'] },
  other: { id: 5, organization_id: 2, roles: ['ORG_ADMIN'] },
};
function fakeAuthenticate(req, res, next) {
  const who = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!STAFF[who]) return res.status(401).json({ success: false, message: 'Not authenticated.' });
  req.user = { ...STAFF[who], permissions: [] };
  next();
}
const auth = (who) => ({ Authorization: `Bearer ${who}` });

let db;
let jobs;
let setProviderForTests;
let api;

/** Rates every spoken answer 4, quoting the first words of the first segment. */
const goodProvider = {
  name: 'fake',
  model: 'fake-1',
  async completeJson({ user }) {
    const m = user.match(/\[(s\d+)\] (.+)/);
    return { status: 'ASSESSED', rating: 4, evidence: [{ segment_id: m[1], quote: m[2].split(' ').slice(0, 4).join(' ') }], reason: 'Clear example with a result.', missing: [], follow_up: '', flags: [] };
  },
};
/** Makes up a quote that is not in the answer, every time. */
const inventingProvider = {
  name: 'fake',
  model: 'fake-1',
  async completeJson() {
    return { status: 'ASSESSED', rating: 5, evidence: [{ segment_id: 's1', quote: 'I led a team of fifty people' }], reason: 'Great.', missing: [], follow_up: '', flags: [] };
  },
};

// Test content only: real question sets are written by the company's admins in the app.
const SET = {
  title: 'Store Associate',
  job_role: 'Store Associate',
  face_tracking: false, // these tests answer by typing; face tracking (camera only) has its own test
  brand: 'Test Brand',
  languages: ['en-IN', 'hi-IN'],
  questions: [
    {
      type: 'spoken',
      prompt: 'Tell us about a time you helped an unhappy customer.',
      competency: 'Customer handling',
      weight: 60,
      time_limit_sec: 120,
      anchors: { 1: 'Vague, no example.', 3: 'Real example, some detail.', 5: 'Specific example with actions and result.' },
      clarifications: ['Any job, internship or college example is fine.'],
    },
    { type: 'mcq', prompt: 'A customer wants to return an item without a bill. What do you do first?', competency: 'Policy', weight: 30, options: ['Refuse', 'Check the policy and ask a manager', 'Refund in cash'], correct_option: 0 },
  ],
};

before(async () => {
  const root = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true,
  });
  await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\`; CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  for (const t of ['organizations', 'users', 'candidates', 'candidate_status_history', 'job_openings']) {
    await root.query(`CREATE TABLE \`${TEST_DB}\`.\`${t}\` LIKE \`${SOURCE_DB}\`.\`${t}\``);
  }
  await root.query(`USE \`${TEST_DB}\``);
  await root.query("INSERT INTO organizations (id, name, email) VALUES (1, 'Test Company', 'a@test.example'), (2, 'Other Company', 'b@test.example')");
  for (const [name, u] of Object.entries(STAFF)) {
    await root.query('INSERT INTO users (id, organization_id, email, password_hash, first_name, last_name) VALUES (?, ?, ?, ?, ?, ?)', [u.id, u.organization_id, `${name}@test.example`, 'x', name, 'User']);
  }
  await root.query("INSERT INTO job_openings (id, organization_id, title) VALUES (7, 1, 'Store Associate'), (8, 2, 'Other job')");
  await root.end();

  const aib = require('..');
  await aib.start({ workers: false });
  db = require('../db/knex').db;
  jobs = require('../services/jobs');
  ({ setProviderForTests } = require('../services/ai'));
  require('../services/workers');
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  aib.mount(app, { authenticate: fakeAuthenticate });
  api = request(app);
});

after(async () => {
  jobs?.stop();
  await db?.destroy();
  await require('../../../config/db').end().catch(() => {});
  const root = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await root.end();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const A = '/api/ai-interviews/admin';
let setId;
test('access: only admin-portal roles get in, and each sees what their role allows', async () => {
  await api.get(`${A}/dashboard`).expect(401);
  await api.get(`${A}/dashboard`).set(auth('employee')).expect(403);
  const me = (await api.get(`${A}/me`).set(auth('manager')).expect(200)).body;
  assert.ok(me.permissions.includes('view_reports'));
  assert.ok(!me.permissions.includes('invite'));
  const admin = (await api.get(`/ai-interviews/admin/me`).set(auth('admin')).expect(200)).body; // also without /api, like the HRMS
  assert.ok(admin.permissions.includes('decide'));
});

test('question sets: managers cannot write, publishing checks weights, sets belong to one organisation', async () => {
  await api.post(`${A}/question-sets`).set(auth('manager')).send(SET).expect(403);
  await api.post(`${A}/question-sets`).set(auth('hr')).send({ ...SET, job_opening_id: 8 }).expect(400); // another organisation's job
  const created = await api.post(`${A}/question-sets`).set(auth('hr')).send({ ...SET, job_opening_id: 7 }).expect(201);
  setId = created.body.set.id;
  assert.equal(created.body.set.job_opening.title, 'Store Associate');
  const bad = await api.post(`${A}/question-sets/${setId}/publish`).set(auth('hr')).expect(422);
  assert.ok(bad.body.problems.some((p) => /100/.test(p)), 'weights must add up to 100');
  assert.equal(bad.body.success, false);
  assert.ok(bad.body.message);

  SET.questions[1].weight = 40;
  SET.questions[1].correct_option = 1;
  await api.put(`${A}/question-sets/${setId}`).set(auth('hr')).send({ ...SET, job_opening_id: 7 }).expect(200);
  const pub = await api.post(`${A}/question-sets/${setId}/publish`).set(auth('admin')).expect(200);
  assert.equal(pub.body.set.status, 'published');
  await api.put(`${A}/question-sets/${setId}`).set(auth('admin')).send(SET).expect(409);
  const view = await api.get(`${A}/question-sets/${setId}`).set(auth('manager')).expect(200);
  assert.equal(view.body.set.questions.length, 2);

  await api.get(`${A}/question-sets/${setId}`).set(auth('other')).expect(404);
  assert.equal((await api.get(`${A}/question-sets`).set(auth('other')).expect(200)).body.sets.length, 0);
});

let ivId;
let token;
test('candidate interview: HRMS candidate, link, consent, chunked recording with checks, multiple choice, submit', async () => {
  const add = await api.post(`${A}/candidates`).set(auth('hr')).send({ name: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', question_set_id: setId, send_email: false }).expect(201);
  ivId = add.body.interview_id;
  token = add.body.link.split('/interview/')[1];
  assert.ok(add.body.link.startsWith('http://app.test/interview/'));
  assert.ok(token.length > 20);
  await api.post(`${A}/candidates`).set(auth('hr')).send({ name: 'Asha Rao', email: 'ASHA@example.com', question_set_id: setId, send_email: false }).expect(409);
  await api.post(`${A}/candidates`).set(auth('other')).send({ name: 'X', email: 'x@example.com', question_set_id: setId, send_email: false }).expect(400);

  // The candidate is in the HRMS Recruitment pipeline, filed under the set's job opening.
  const hrms = await db('candidates').where({ email: 'asha@example.com' });
  assert.equal(hrms.length, 1);
  assert.equal(hrms[0].organization_id, 1);
  assert.equal(hrms[0].job_opening_id, 7);
  assert.equal(hrms[0].stage, 'Sourced');
  assert.equal(hrms[0].first_name, 'Asha');
  assert.ok(await db('candidate_status_history').where({ candidate_id: hrms[0].id }).first());

  const base = `/api/ai-interview/${token}`;
  const info = await api.get(base).expect(200);
  assert.equal(info.body.candidate_first_name, 'Asha');
  assert.equal(info.body.company, 'Test Company');
  assert.equal(info.body.question_count, 2);
  assert.equal(info.body.otp_required, false);
  assert.equal(info.body.weight, undefined);
  await api.get('/api/ai-interview/not-a-real-token-but-long-enough').expect(404);

  const session = (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key;
  const S = { 'X-Interview-Session': session };
  await api.post(`${base}/start`).set(S).expect(409); // consent first
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'video', language: 'xx-XX' }).expect(400);
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'video', language: 'en-IN', device: { browser: 'test' } }).expect(200);
  assert.equal((await api.post(`${base}/start`).set(S).expect(200)).body.status, 'in_progress');

  // The browser may ask twice at once (React runs effects twice in development): both get one attempt.
  const [qa, qb] = await Promise.all([api.post(`${base}/questions/current`).set(S), api.post(`${base}/questions/current`).set(S)]);
  assert.equal(qa.status, 200);
  assert.equal(qb.status, 200);
  assert.equal(qa.body.attempt_id, qb.body.attempt_id);
  const q0 = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  assert.equal(q0.attempt_id, qa.body.attempt_id, 'asking again right away is not a restart');
  assert.equal(q0.question.prompt, SET.questions[0].prompt);
  assert.equal(q0.question.anchors, undefined, 'rating anchors stay hidden from candidates');
  assert.equal(q0.question.weight, undefined);
  await api.post(`${base}/pause`).set(S).expect(409); // not while answering

  const clar = await api.post(`${base}/attempts/${q0.attempt_id}/clarify`).set(S).expect(200);
  assert.match(clar.body.text, /college/);
  await api.post(`${base}/attempts/${q0.attempt_id}/clarify`).set(S).expect(409);

  const c0 = Buffer.from('first-piece-of-webm');
  const c1 = Buffer.from('second-piece');
  const put = (ord, buf, sum = sha(buf)) =>
    api.put(`${base}/attempts/${q0.attempt_id}/chunks/${ord}`).set(S).set('Content-Type', 'application/octet-stream').set('X-Chunk-SHA256', sum).set('X-Recording-Mime', 'video/webm;codecs=vp8,opus').send(buf);
  assert.equal((await put(0, c0, sha('other')).expect(422)).body.code, 'CHECKSUM_MISMATCH');
  assert.equal((await put(1, c1).expect(409)).body.code, 'CHUNK_GAP');
  await put(0, c0).expect(200);
  assert.equal((await put(0, c0).expect(200)).body.duplicate, true);
  assert.equal((await put(0, c1).expect(409)).body.code, 'CHUNK_CONFLICT');
  await put(1, c1).expect(200);

  const segments = [
    { start_ms: 0, end_ms: 4000, text: 'A customer was angry because her order was late.' },
    { start_ms: 4000, end_ms: 9000, text: 'I apologised, tracked the parcel and gave her a discount, and she ordered again.' },
  ];
  assert.equal((await api.post(`${base}/attempts/${q0.attempt_id}/finalize`).set(S).send({ expected_chunks: 3, segments }).expect(409)).body.code, 'CHUNKS_MISSING');
  const fin = await api.post(`${base}/attempts/${q0.attempt_id}/finalize`).set(S).send({ expected_chunks: 2, segments }).expect(200);
  assert.deepEqual(fin.body, { next_position: 1, done: false });

  // Opening the link in a second tab takes the session over; the first tab is refused.
  const S2 = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  assert.equal((await api.post(`${base}/questions/current`).set(S).expect(409)).body.code, 'SESSION_REPLACED');
  await api.post(`${base}/pause`).set(S2).expect(200);
  await api.post(`${base}/start`).set(S2).expect(200);
  const q1 = (await api.post(`${base}/questions/current`).set(S2).expect(200)).body;
  assert.equal(q1.mode, 'choice');
  assert.equal(q1.question.correct_option, undefined, 'the answer is not sent to the candidate');
  await api.post(`${base}/events`).set(S2).send({ events: [{ type: 'tab_hidden', offset_ms: 100 }, { type: 'not_allowed' }] }).expect(200);
  assert.equal((await api.post(`${base}/attempts/${q1.attempt_id}/finalize`).set(S2).send({ selected_option: 1 }).expect(200)).body.done, true);
  assert.equal((await api.post(`${base}/submit`).set(S2).expect(200)).body.status, 'submitted');
  assert.equal((await api.post(`${base}/submit`).set(S2).expect(200)).body.duplicate, true);
});

test('evaluation: evidence-backed ratings, deterministic score, signed media for the right organisation', async () => {
  setProviderForTests(goodProvider);
  await jobs.drain();
  const iv = await db('aib_interviews').where({ id: ivId }).first();
  assert.equal(iv.status, 'review_required');
  assert.equal(iv.ai_status, 'done');
  assert.equal(Number(iv.ai_score), 88); // 4/5 x 60 + 5/5 x 40
  assert.equal(iv.routing, 'PRIORITY_REVIEW');

  await api.get(`${A}/interviews/${ivId}`).set(auth('other')).expect(404);
  const report = (await api.get(`${A}/interviews/${ivId}`).set(auth('manager')).expect(200)).body;
  assert.equal(report.candidate.name, 'Asha Rao');
  assert.equal(report.candidate.job_title, 'Store Associate');
  assert.equal(report.candidate.hrms_stage, 'Sourced');
  const spoken = report.questions[0];
  assert.equal(spoken.ai.rating, 4);
  assert.deepEqual(spoken.ai.passes, [4, 4]);
  assert.equal(spoken.ai.evidence[0].start_ms, 0);
  assert.equal(report.questions[1].ai.rating, 5);
  assert.ok(report.events.some((e) => e.type === 'tab_hidden'));

  const url = spoken.attempts[0].media_url;
  assert.ok(url.startsWith('/ai-interviews/media/attempts/'));
  const media = await api.get(`/api${url}`).buffer(true).parse((res, cb) => {
    const parts = [];
    res.on('data', (d) => parts.push(d));
    res.on('end', () => cb(null, Buffer.concat(parts)));
  }).expect(200);
  assert.equal(media.body.toString(), 'first-piece-of-webmsecond-piece');
  await api.get(`/api${url.replace(/sig=[^&]+/, 'sig=bad')}`).expect(403);
  await api.get(`/api${url.replace(/o=1/, 'o=2')}`).expect(403);
  assert.ok(await db('aib_audit_events').where({ action: 'media.viewed', entity_id: ivId, organization_id: 1 }).first());
});

test('review: managers cannot rate, HR overrides need a reason, only org admins decide', async () => {
  await api.post(`${A}/interviews/${ivId}/ratings`).set(auth('manager')).send({ position: 0, rating: 3, reason: 'Some reason' }).expect(403);
  await api.post(`${A}/interviews/${ivId}/ratings`).set(auth('hr')).send({ position: 0, rating: 3 }).expect(400);
  const r = await api.post(`${A}/interviews/${ivId}/ratings`).set(auth('hr')).send({ position: 0, rating: 3, reason: 'Result was not measured.' }).expect(200);
  assert.equal(r.body.score.validated.overall, 76);
  assert.equal(r.body.score.ai.overall, 88);

  await api.post(`${A}/interviews/${ivId}/complete-review`).set(auth('hr')).expect(200);
  await api.post(`${A}/interviews/${ivId}/stage-scores`).set(auth('hr')).send({ stage: 'founder', score: 90 }).expect(403);
  await api.post(`${A}/interviews/${ivId}/stage-scores`).set(auth('admin')).send({ stage: 'founder', score: 90 }).expect(200);
  const s = await api.post(`${A}/interviews/${ivId}/stage-scores`).set(auth('manager')).send({ stage: 'practical', score: 70 }).expect(200);
  assert.equal(s.body.score.combined, 79.8); // 0.30 x 76 + 0.40 x 90 + 0.30 x 70

  await api.post(`${A}/interviews/${ivId}/decision`).set(auth('hr')).send({ decision: 'selected', reason: 'Strong overall.' }).expect(403);
  await api.post(`${A}/interviews/${ivId}/decision`).set(auth('admin')).send({ decision: 'selected' }).expect(400);
  await api.post(`${A}/interviews/${ivId}/decision`).set(auth('admin')).send({ decision: 'selected', reason: 'Strong overall.' }).expect(200);
  assert.equal((await db('aib_interviews').where({ id: ivId }).first()).status, 'closed');
  const history = (await api.get(`${A}/interviews/${ivId}`).set(auth('admin')).expect(200)).body;
  assert.equal(history.interview.decision_by, 'admin User');
  assert.equal(history.stages.history[0].scorer, 'admin User');
});

test('typed answers: invented quotes are rejected and HR must rate before review completes', async () => {
  const add = await api.post(`${A}/candidates`).set(auth('admin')).send({ name: 'Ravi Kumar', email: 'ravi@example.com', question_set_id: setId, send_email: false }).expect(201);
  const id = add.body.interview_id;
  const base = `/api/ai-interview/${add.body.link.split('/interview/')[1]}`;
  const S = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'text', language: 'en-IN' }).expect(200);
  await api.post(`${base}/start`).set(S).expect(200);
  const q0 = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  await api.post(`${base}/attempts/${q0.attempt_id}/finalize`).set(S).send({ transcript: 'I listened to the customer. Then I fixed the billing error.' }).expect(200);
  const q1 = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  await api.post(`${base}/attempts/${q1.attempt_id}/finalize`).set(S).send({ selected_option: 0 }).expect(200);
  await api.post(`${base}/submit`).set(S).expect(200);

  setProviderForTests(inventingProvider);
  await jobs.drain();
  assert.equal((await db('aib_interviews').where({ id }).first()).routing, 'INCOMPLETE');
  const report = (await api.get(`${A}/interviews/${id}`).set(auth('hr')).expect(200)).body;
  assert.equal(report.questions[0].ai.status, 'NOT_ASSESSED');
  assert.ok(report.questions[0].ai.flags.includes('needs_human_rating'));

  // The admin decides before the answers are checked; checking them afterwards still works and keeps the decision.
  await api.post(`${A}/interviews/${id}/decision`).set(auth('admin')).send({ decision: 'selected', reason: 'Decided in person.' }).expect(200);
  const blocked = await api.post(`${A}/interviews/${id}/complete-review`).set(auth('hr')).expect(422);
  assert.deepEqual(blocked.body.not_assessed.map(Number), [0]);
  await api.post(`${A}/interviews/${id}/ratings`).set(auth('hr')).send({ position: 0, rating: 2, reason: 'Short but relevant.' }).expect(200);
  const ok = await api.post(`${A}/interviews/${id}/complete-review`).set(auth('hr')).expect(200);
  assert.equal(ok.body.score.validated.overall, 24);
  assert.equal(ok.body.score.validated.routing, 'LOW_MATCH_REVIEW');
  const after = await db('aib_interviews').where({ id }).first();
  assert.equal(after.status, 'closed');
  assert.equal(after.decision, 'selected');
  assert.ok(after.reviewed_at);
  const again = await api.post(`${A}/interviews/${id}/complete-review`).set(auth('hr')).expect(409);
  assert.match(again.body.error?.message || again.body.message || JSON.stringify(again.body), /already marked as checked/);
});

test('with AI rating off, multiple choice is still marked and spoken answers wait for HR', async () => {
  const add = await api.post(`${A}/candidates`).set(auth('admin')).send({ name: 'Meena', email: 'meena@example.com', question_set_id: setId, send_email: false }).expect(201);
  const base = `/api/ai-interview/${add.body.link.split('/interview/')[1]}`;
  const S = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'text', language: 'hi-IN' }).expect(200);
  await api.post(`${base}/start`).set(S).expect(200);
  for (const body of [{ transcript: 'Maine customer ki baat suni.' }, { selected_option: 1 }]) {
    const q = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
    await api.post(`${base}/attempts/${q.attempt_id}/finalize`).set(S).send(body).expect(200);
  }
  await api.post(`${base}/submit`).set(S).expect(200);
  setProviderForTests(null);
  await jobs.drain();
  const iv = await db('aib_interviews').where({ id: add.body.interview_id }).first();
  assert.equal(iv.status, 'review_required');
  assert.equal(iv.ai_status, 'disabled');
  assert.equal(JSON.parse(iv.score_json).validated.status, 'INCOMPLETE');
  assert.equal(iv.routing, 'INCOMPLETE');
});

test('invite from Recruitment: an existing HRMS candidate without email gets a link', async () => {
  const [cid] = await db('candidates').insert({ organization_id: 1, name: 'Phone Only', phone: '9000011111', source: 'Walk-in', stage: 'Screening' });
  await api.post(`${A}/candidates/from-hrms`).set(auth('hr')).send({ candidate_id: cid, question_set_id: setId }).expect(400); // email needs an address
  await api.post(`${A}/candidates/from-hrms`).set(auth('other')).send({ candidate_id: cid, question_set_id: setId, send_email: false }).expect(404);
  const r = await api.post(`${A}/candidates/from-hrms`).set(auth('hr')).send({ candidate_id: cid, question_set_id: setId, send_email: false }).expect(201);
  assert.ok(r.body.link);
  const list = (await api.get(`${A}/candidates?candidate_id=${cid}`).set(auth('manager')).expect(200)).body;
  assert.equal(list.rows.length, 1);
  assert.equal(list.rows[0].hrms_stage, 'Screening');
  assert.equal((await db('candidates').where({ id: cid }).first()).stage, 'Screening', 'the HRMS stage is left alone');
});

test('Excel import: the Apna export layout fills HRMS candidates; bad and duplicate rows are skipped', async () => {
  // Same columns as Apna's applicant export (made-up people).
  const H = ['Matched Candidate', 'Candidate Name', 'Phone number', 'Email ID', 'Job Applied', 'Job city', 'Job Area', 'Recruiter Name', 'Gender', 'Age', 'Applied on',
    'Candidate city', 'Candidate Area', 'Education', 'Highest Degree', 'Institute', 'Experience', 'Current Job title', 'Current Company', 'Department', 'Sub Department',
    'Industry', 'Open to Relocate', 'Candidate Job Interest', 'English Level', 'Assets', 'Your Notes', 'Candidate Status', 'Connection Status'];
  const row = (name, phone, email, gender, age, city, exp, title, company) =>
    ['Matched', name, phone, email, 'IT Coordinator', 'Hubli', 'Vidya Nagar', 'Test Recruiter', gender, age, '2026-04-09 21:00:49.589329 +0530 IST',
      city, 'Not Available', 'Graduate', 'BCA', 'Test College', exp, title, company, 'Not Available', 'Not Available',
      'Software', 'Willing to Relocate', 'Work from Office,Day Shift', 'good', 'Laptop', 'Not Available', 'new_candidate', 'Application Reviewed'];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(H);
  ws.addRow(row('Kiran Patel', '9123456780', 'kiran@example.com', 'm', 28, 'Dharwad', '1yr 7mos', 'Web Developer', 'Test Pvt Ltd'));
  ws.addRow(row('No Email', '9000000000', 'not-an-email', 'f', 24, 'Hubli', 'Fresher', 'Not Available', 'Not Available'));
  ws.addRow(row('Kiran Again', '9123456780', 'KIRAN@example.com', 'm', 28, 'Dharwad', '1yr 7mos', '', ''));
  ws.addRow(row('=HYPERLINK("http://x")', '', 'formula@example.com', 'f', 30, 'Goa', '8yrs 4mos', 'Support Engineer', 'Other Co'));
  ws.addRow(row('Asha Rao', '', 'asha@example.com', 'f', 26, 'Mumbai', '2yrs', 'Sales', 'Shop'));
  const file = Buffer.from(await wb.xlsx.writeBuffer());

  const preview = await api.post(`${A}/candidates/imports/preview`).set(auth('hr')).attach('file', file, 'apna.xlsx').expect(200);
  assert.deepEqual(preview.body.mapping, {
    email: 'Email ID', phone: 'Phone number', name: 'Candidate Name', applied_role: 'Job Applied', location: 'Candidate city',
    current_role: 'Current Job title', current_company: 'Current Company', experience: 'Experience', matched: 'Matched Candidate',
  });

  await api.post(`${A}/candidates/imports`).set(auth('manager')).attach('file', file, 'apna.xlsx').field('question_set_id', String(setId)).expect(403);
  const imp = await api
    .post(`${A}/candidates/imports`)
    .set(auth('hr'))
    .attach('file', file, 'apna.xlsx')
    .field('question_set_id', String(setId))
    .field('mapping', JSON.stringify(preview.body.mapping))
    .field('send_email', 'false')
    .expect(201);
  assert.equal(imp.body.created, 2);
  assert.equal(imp.body.skipped.length, 3);
  const kiran = await db('candidates').where({ email: 'kiran@example.com' }).first();
  assert.equal(kiran.phone, '+919123456780');
  assert.equal(kiran.source, 'Apna');
  assert.equal(kiran.job_opening_id, 7);
  assert.equal(kiran.applied_role, 'IT Coordinator');
  assert.equal(kiran.location, 'Dharwad');
  assert.equal(kiran.current_role, 'Web Developer');
  assert.equal(kiran.current_company, 'Test Pvt Ltd');
  assert.equal(Number(kiran.experience_years), 1.6);
  const info = await db('aib_candidate_info').where({ candidate_id: kiran.id }).first();
  const extra = JSON.parse(info.extra_json);
  assert.equal(extra['Job city'], 'Hubli');
  assert.equal(extra.Gender, 'm', 'kept in the record');
  assert.equal(extra['Candidate Area'], undefined, '"Not Available" is empty');
  assert.equal(info.import_batch_id, imp.body.batch_id);
  const asha = await db('candidates').where({ email: 'asha@example.com' });
  assert.equal(asha.length, 1, 'no duplicate HRMS candidate');
  assert.equal(asha[0].location, 'Mumbai', 'empty details of an existing candidate are filled in');

  const kiranIv = await db('aib_interviews').where({ candidate_id: kiran.id }).first('id');
  const report = (await api.get(`${A}/interviews/${kiranIv.id}`).set(auth('hr')).expect(200)).body;
  assert.equal(report.candidate.extra['Job city'], 'Hubli');
  assert.equal(report.candidate.extra.Gender, undefined, 'gender is not shown to reviewers');
  assert.equal(report.candidate.extra.Age, undefined, 'age is not shown to reviewers');

  const imports = (await api.get(`${A}/candidates/imports`).set(auth('hr')).expect(200)).body.imports;
  assert.equal(imports[0].uploaded_by, 'hr User');
  assert.equal((await api.get(`${A}/candidates/imports`).set(auth('other')).expect(200)).body.imports.length, 0);

  const csv = await api.get(`${A}/export.csv`).set(auth('hr')).expect(200);
  assert.match(csv.text, /'=HYPERLINK/);
  assert.match(csv.text, /Asha Rao/);
  assert.doesNotMatch((await api.get(`${A}/export.csv`).set(auth('other')).expect(200)).text, /Asha/);
});

test('simple flow: upload without questions, sort by role, send to many, terms, leaving the page ends the interview', async () => {
  // 1. Upload the matched sheet; no questions chosen yet. "Not matched" rows stay out.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['Matched Candidate', 'Candidate Name', 'Phone number', 'Email ID', 'Job Applied', 'Candidate city']);
  ws.addRow(['Matched', 'Deepa Rao', '9000000201', 'deepa@example.com', 'Delivery Executive', 'Hubli']);
  ws.addRow(['Matched', 'Manoj K', '9000000202', 'manoj@example.com', 'Delivery Executive', 'Dharwad']);
  ws.addRow(['Matched', 'Sunil P', '9000000203', 'sunil@example.com', 'Store Keeper', 'Hubli']);
  ws.addRow(['Not Matched', 'Other Person', '9000000204', 'other@example.com', 'Delivery Executive', 'Hubli']);
  const file = Buffer.from(await wb.xlsx.writeBuffer());
  const preview = await api.post(`${A}/candidates/imports/preview`).set(auth('hr')).attach('file', file, 'matched.xlsx').expect(200);
  assert.equal(preview.body.mapping.matched, 'Matched Candidate');
  const up = await api.post(`${A}/candidates/imports`).set(auth('hr')).attach('file', file, 'matched.xlsx').field('mapping', JSON.stringify(preview.body.mapping)).expect(201);
  assert.equal(up.body.saved, 3);
  assert.equal(up.body.invited, 0);
  assert.equal(up.body.skipped.length, 1);
  assert.match(up.body.skipped[0].reason, /Not a matched candidate/);
  assert.deepEqual(up.body.roles.sort(), ['Delivery Executive', 'Store Keeper']);

  // 2. Sort by role.
  const roles = (await api.get(`${A}/candidates/people/roles`).set(auth('hr')).expect(200)).body.roles;
  const delivery = roles.find((r) => r.role === 'Delivery Executive');
  assert.equal(delivery.total, 2);
  assert.equal(delivery.not_sent, 2);
  const list = (await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive' }).set(auth('hr')).expect(200)).body;
  assert.equal(list.rows.length, 2);
  assert.equal(list.rows[0].interview_id, null);
  assert.equal((await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive' }).set(auth('other')).expect(200)).body.rows.length, 0);

  // 3. Questions: question + expected answer, and one multiple choice. Left as a draft on purpose.
  const set = (
    await api
      .post(`${A}/question-sets`)
      .set(auth('hr'))
      .send({
        title: 'Delivery Executive',
        job_role: 'Delivery Executive',
        face_tracking: false,
        questions: [
          { type: 'spoken', prompt: 'A customer is not at home when you arrive. What do you do?', expected_answer: 'Call the customer, wait a few minutes, inform the hub, and reschedule.', competency: 'General', weight: 50, time_limit_sec: 120 },
          { type: 'mcq', prompt: 'A parcel looks damaged. What do you do?', options: ['Deliver it anyway', 'Report it before delivering'], correct_option: 1, competency: 'General', weight: 50, time_limit_sec: 60 },
        ],
      })
      .expect(201)
  ).body.set;
  assert.equal(set.status, 'draft');
  assert.deepEqual(set.problems, []);

  // 4. Send to both Delivery Executives at once (by link here; email is not set up in tests). The draft goes live.
  const ids = list.rows.map((r) => r.id);
  await api.post(`${A}/candidates/people/invite`).set(auth('manager')).send({ candidate_ids: ids, question_set_id: set.id, send_email: false }).expect(403);
  const sent = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: ids, question_set_id: set.id, send_email: false }).expect(201)).body;
  assert.equal(sent.sent.length, 2);
  assert.ok(sent.sent.every((x) => x.link));
  assert.equal((await api.get(`${A}/question-sets/${set.id}`).set(auth('hr')).expect(200)).body.set.status, 'published');
  const again = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: ids, question_set_id: set.id, send_email: false }).expect(201)).body;
  assert.equal(again.sent.length, 0);
  assert.equal(again.skipped.length, 2);

  // 5. The candidate must accept the terms; leaving the page ends the interview.
  const [first, second] = sent.sent;
  const base = `/api/ai-interview/${first.link.split('/interview/')[1]}`;
  const info = (await api.get(base).expect(200)).body;
  assert.equal(info.end_on_tab_switch, true);
  const S = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  await api.post(`${base}/consent`).set(S).send({ agree: true, mode: 'text', language: 'en-IN' }).expect(400);
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'text', language: 'en-IN' }).expect(200);
  await api.post(`${base}/end`).set(S).send({}).expect(409); // not started yet: nothing to end
  await api.post(`${base}/start`).set(S).expect(200);
  await api.post(`${base}/questions/current`).set(S).expect(200);
  const ended = (await api.post(`${base}/end`).set(S).send({ offset_ms: 4000 }).expect(200)).body;
  assert.equal(ended.ended_reason, 'left_tab');
  assert.equal((await api.post(`${base}/questions/current`).set(S).expect(409)).body.code, 'SESSION_REPLACED');
  assert.equal((await api.get(base).expect(200)).body.ended_reason, 'left_tab');

  // The other candidate finishes normally; the AI is given the expected answer.
  const base2 = `/api/ai-interview/${second.link.split('/interview/')[1]}`;
  const S2 = { 'X-Interview-Session': (await api.post(`${base2}/verify`).send({}).expect(200)).body.session_key };
  await api.post(`${base2}/consent`).set(S2).send({ agree: true, terms: true, mode: 'text', language: 'en-IN' }).expect(200);
  await api.post(`${base2}/start`).set(S2).expect(200);
  const q0 = (await api.post(`${base2}/questions/current`).set(S2).expect(200)).body;
  assert.equal(q0.question.expected_answer, undefined, 'the expected answer is never sent to the candidate');
  await api.post(`${base2}/attempts/${q0.attempt_id}/finalize`).set(S2).send({ transcript: 'I would call the customer and wait. Then I tell the hub.' }).expect(200);
  const q1 = (await api.post(`${base2}/questions/current`).set(S2).expect(200)).body;
  await api.post(`${base2}/attempts/${q1.attempt_id}/finalize`).set(S2).send({ selected_option: 1 }).expect(200);
  await api.post(`${base2}/submit`).set(S2).expect(200);

  const prompts = [];
  setProviderForTests({ ...goodProvider, async completeJson(args) { prompts.push(args.user); return goodProvider.completeJson(args); } });
  await jobs.drain();
  assert.ok(prompts.length > 0 && prompts.every((u) => u.includes('Expected answer') && u.includes('reschedule')));

  // 6. Both are in "completed": the one who left the page is marked, unanswered questions count 0.
  const r1 = (await api.get(`${A}/interviews/${first.interview_id}`).set(auth('hr')).expect(200)).body;
  assert.equal(r1.interview.ended_reason, 'left_tab');
  assert.equal(r1.interview.status, 'review_required');
  assert.equal(r1.score.validated.overall, 0);
  assert.ok(r1.events.some((e) => e.type === 'ended_left_tab'));
  const r2 = (await api.get(`${A}/interviews/${second.interview_id}`).set(auth('hr')).expect(200)).body;
  assert.equal(r2.score.ai.overall, 90); // 4/5 x 50 + 5/5 x 50
  const done = (await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive', show: 'completed' }).set(auth('hr')).expect(200)).body.rows;
  assert.equal(done.length, 2);
  assert.ok(done.some((d) => d.ended_reason === 'left_tab'));
  const completed = (await api.get(`${A}/candidates`).query({ status: 'submitted,review_required,reviewed,closed,needs_support' }).set(auth('hr')).expect(200)).body.rows;
  assert.ok(completed.some((c) => c.id === first.interview_id && c.ended_reason === 'left_tab'));
});

test('add one person, people from Recruitment, and a second attempt', async () => {
  // A new person shows up under the role typed in, ready to be sent an interview.
  const added = (await api.post(`${A}/candidates/people`).set(auth('hr')).send({ name: 'Lata Shetty', email: 'lata@example.com', phone: '9000000501', applied_role: 'Delivery Executive' }).expect(201)).body;
  assert.equal(added.created, true);
  assert.equal(added.person.name, 'Lata Shetty');
  assert.equal(added.person.applied_role, 'Delivery Executive');
  assert.equal(added.person.interview_id, null);
  const de = (await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive', show: 'not_sent' }).set(auth('hr')).expect(200)).body.rows;
  assert.ok(de.some((r) => r.id === added.candidate_id));
  await api.post(`${A}/candidates/people`).set(auth('manager')).send({ name: 'X', email: 'x2@example.com' }).expect(403);
  await api.post(`${A}/candidates/people`).set(auth('hr')).send({ name: 'No Email' }).expect(400);

  // Adding the same email again: nobody new, the page is told, and the role typed in is used.
  const again = (await api.post(`${A}/candidates/people`).set(auth('hr')).send({ name: 'Lata S', email: 'LATA@example.com', applied_role: 'Store Keeper' }).expect(201)).body;
  assert.equal(again.created, false);
  assert.equal(again.candidate_id, added.candidate_id);
  assert.equal(again.person.applied_role, 'Store Keeper');
  assert.equal((await db('candidates').where({ email: 'lata@example.com' })).length, 1);

  // Someone added in HRMS Recruitment (not through AI interviews) is in the list too, under their opening's title.
  const [rid] = await db('candidates').insert({ organization_id: 1, name: 'Recruitment Person', email: 'rec@example.com', job_opening_id: 7, stage: 'Screening' });
  const rec = (await api.get(`${A}/candidates/people`).query({ role: 'Store Associate' }).set(auth('hr')).expect(200)).body.rows;
  assert.ok(rec.some((r) => r.id === rid && r.applied_role === 'Store Associate'));
  const roles = (await api.get(`${A}/candidates/people/roles`).set(auth('hr')).expect(200)).body.roles;
  assert.ok(roles.some((r) => r.role === 'Store Associate'));

  // A second attempt for someone who already did the questions.
  const done = (await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive', show: 'completed' }).set(auth('hr')).expect(200)).body.rows[0];
  const iv = await db('aib_interviews').where({ id: done.interview_id }).first('question_set_id');
  const first = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: [done.id], question_set_id: iv.question_set_id, send_email: false }).expect(201)).body;
  assert.equal(first.sent.length, 0);
  assert.equal(first.skipped[0].already, 'done');
  const retake = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: [done.id], question_set_id: iv.question_set_id, send_email: false, retake: true }).expect(201)).body;
  assert.equal(retake.sent.length, 1);
  assert.ok(retake.sent[0].link);
  // The earlier interview is kept; the list now shows the new one.
  assert.ok(await db('aib_interviews').where({ id: done.interview_id }).first());
  const now = (await api.get(`${A}/candidates/people`).query({ role: 'Delivery Executive', q: done.name }).set(auth('hr')).expect(200)).body.rows[0];
  assert.equal(now.interview_id, retake.sent[0].interview_id);
  // Someone with an open link is never sent a second one, retake or not.
  const open = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: [done.id], question_set_id: iv.question_set_id, send_email: false, retake: true }).expect(201)).body;
  assert.equal(open.sent.length, 0);
  assert.equal(open.skipped[0].already, 'open');
});

test('face and eye tracking: camera required, results stored with each answer and added up per interview', async () => {
  const set = (
    await api
      .post(`${A}/question-sets`)
      .set(auth('hr'))
      .send({ title: 'Tracked role', job_role: 'Tracked role', questions: [{ type: 'spoken', prompt: 'Tell us about your last job.', expected_answer: 'What they did and what they achieved.', competency: 'General', weight: 100, time_limit_sec: 120 }] })
      .expect(201)
  ).body.set;
  assert.equal(set.face_tracking, true, 'on by default');
  const person = (await api.post(`${A}/candidates/people`).set(auth('hr')).send({ name: 'Tara Track', email: 'tara@example.com', applied_role: 'Tracked role' }).expect(201)).body;
  const sent = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: [person.candidate_id], question_set_id: set.id, send_email: false }).expect(201)).body.sent[0];
  const base = `/api/ai-interview/${sent.link.split('/interview/')[1]}`;
  assert.equal((await api.get(base).expect(200)).body.face_tracking, true);
  const S = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  // The camera must be on: typing or voice only is refused.
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'text', language: 'en-IN' }).expect(400);
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'audio', language: 'en-IN' }).expect(400);
  const st = (await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'video', language: 'en-IN' }).expect(200)).body;
  assert.equal(st.face_tracking, true);
  await api.post(`${base}/start`).set(S).expect(200);
  const q = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  const chunk = Buffer.from('video-bytes');
  await api.put(`${base}/attempts/${q.attempt_id}/chunks/0`).set(S).set('Content-Type', 'application/octet-stream').set('X-Chunk-SHA256', sha(chunk)).set('X-Recording-Mime', 'video/webm').send(chunk).expect(200);
  const proctoring = {
    v: 1, calibrated: true, people_check: true, frames: 100, duration_ms: 20000, face_visible_pct: 96, looking_pct: 80, away_pct: 12, no_face_pct: 4, multiple_faces_pct: 4, eyes_closed_pct: 0, max_faces: 2,
    no_face_ms: 1200, multiple_faces_ms: 3000, looking_away_ms: 2500, eyes_closed_ms: 0,
    episodes: [
      { type: 'multiple_faces', start_ms: 4000, end_ms: 7000 },
      { type: 'looking_away', start_ms: 9000, end_ms: 11500 },
      { type: 'no_face', start_ms: 15000, end_ms: 16200 },
      { type: 'made_up_type', start_ms: 1, end_ms: 2 }, // unknown types are dropped
    ],
    extra_field: 'dropped',
  };
  await api.post(`${base}/attempts/${q.attempt_id}/finalize`).set(S).send({ expected_chunks: 1, segments: [{ start_ms: 0, end_ms: 5000, text: 'I managed the store and grew sales.' }], proctoring, audio: { heard_pct: 1.5, peak: 0.02, seconds: 20, junk: 1 } }).expect(200);
  await api.post(`${base}/submit`).set(S).expect(200);

  const rep = (await api.get(`${A}/interviews/${sent.interview_id}`).set(auth('hr')).expect(200)).body;
  assert.equal(rep.interview.face_tracking, true);
  assert.equal(rep.interview.attention_pct, 80);
  assert.equal(rep.interview.proctor.multiple_faces.times, 1);
  assert.equal(rep.interview.proctor.looking_away.times, 1);
  assert.equal(rep.interview.proctor.no_face.times, 1);
  assert.equal(rep.interview.proctor.max_faces, 2);
  assert.equal(rep.interview.proctor.time.away_pct, 12, 'short glances are counted in the time breakdown');
  assert.deepEqual(rep.questions[0].attempts[0].audio, { heard_pct: 1.5, peak: 0.02, seconds: 20 });
  const p = rep.questions[0].attempts[0].proctoring;
  assert.equal(p.episodes.length, 3);
  assert.equal(p.extra_field, undefined);
  assert.deepEqual(p.episodes[0], { type: 'multiple_faces', start_ms: 4000, end_ms: 7000 });
  const row = (await api.get(`${A}/candidates`).query({ q: 'Tara' }).set(auth('hr')).expect(200)).body.rows[0];
  assert.equal(row.attention_pct, 80);
  assert.equal(row.people_seen, 1);
  assert.equal(row.face_missing, 1);
  // Tracking is facts for a person to look at; the score does not use it.
  setProviderForTests(goodProvider);
  await jobs.drain();
  const after = (await api.get(`${A}/interviews/${sent.interview_id}`).set(auth('hr')).expect(200)).body;
  assert.equal(after.score.ai.overall, 80); // 4/5 x 100, whatever the tracking says
});

test('review before submit: record an answer again within the role\'s limit, earlier recordings kept', async () => {
  const set = (
    await api
      .post(`${A}/question-sets`)
      .set(auth('hr'))
      .send({ title: 'Redo role', job_role: 'Redo role', face_tracking: false, answer_redos: 1, questions: [{ type: 'spoken', prompt: 'Tell us about your last job.', expected_answer: 'What they did.', competency: 'General', weight: 100, time_limit_sec: 120 }] })
      .expect(201)
  ).body.set;
  assert.equal(set.answer_redos, 1);
  const person = (await api.post(`${A}/candidates/people`).set(auth('hr')).send({ name: 'Rita Redo', email: 'rita@example.com', applied_role: 'Redo role' }).expect(201)).body;
  const sent = (await api.post(`${A}/candidates/people/invite`).set(auth('hr')).send({ candidate_ids: [person.candidate_id], question_set_id: set.id, send_email: false }).expect(201)).body.sent[0];
  const base = `/api/ai-interview/${sent.link.split('/interview/')[1]}`;
  const S = { 'X-Interview-Session': (await api.post(`${base}/verify`).send({}).expect(200)).body.session_key };
  await api.post(`${base}/consent`).set(S).send({ agree: true, terms: true, mode: 'video', language: 'en-IN' }).expect(200);
  await api.post(`${base}/start`).set(S).expect(200);
  const put = (attemptId, bytes) =>
    api.put(`${base}/attempts/${attemptId}/chunks/0`).set(S).set('Content-Type', 'application/octet-stream').set('X-Chunk-SHA256', sha(bytes)).set('X-Recording-Mime', 'video/webm').send(bytes).expect(200);

  const first = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  assert.equal(first.redos_left, 1);
  assert.equal(first.interrupted, false);
  await put(first.attempt_id, Buffer.from('first-try'));
  assert.equal((await api.post(`${base}/attempts/${first.attempt_id}/redo`).set(S).expect(200)).body.redos_left, 0);
  // The old attempt is closed: no more pieces, no finalize.
  await api.post(`${base}/attempts/${first.attempt_id}/finalize`).set(S).send({ expected_chunks: 1 }).expect(409);

  const second = (await api.post(`${base}/questions/current`).set(S).expect(200)).body;
  assert.equal(second.attempt_no, 2);
  assert.equal(second.interrupted, false, 'recording again is not an interruption');
  assert.equal(second.redos_left, 0);
  await put(second.attempt_id, Buffer.from('second-try'));
  assert.equal((await api.post(`${base}/attempts/${second.attempt_id}/redo`).set(S).expect(409)).body.code, 'NO_REDO_LEFT');
  await api.post(`${base}/attempts/${second.attempt_id}/finalize`).set(S).send({ expected_chunks: 1, segments: [{ start_ms: 0, end_ms: 3000, text: 'I ran the front desk.' }] }).expect(200);
  await api.post(`${base}/submit`).set(S).expect(200);

  const rep = (await api.get(`${A}/interviews/${sent.interview_id}`).set(auth('hr')).expect(200)).body;
  const attempts = rep.questions[0].attempts;
  assert.deepEqual(attempts.map((a) => [a.attempt_no, a.status, a.is_final]), [[1, 'redone', false], [2, 'submitted', true]]);
  assert.ok(attempts[0].media_url, 'the earlier recording stays playable for the hiring team');
  assert.ok(rep.events.some((e) => e.type === 'answer_recorded_again'));

  // A role that allows no second recording.
  const strict = (await api.post(`${A}/question-sets`).set(auth('hr')).send({ title: 'Strict role', answer_redos: 0, face_tracking: false, questions: [{ type: 'spoken', prompt: 'Why this job?', expected_answer: 'A reason.', competency: 'General', weight: 100 }] }).expect(201)).body.set;
  assert.equal(strict.answer_redos, 0);
});

test('next round: the candidate is emailed automatically, can be skipped, sent again or shared on WhatsApp', async () => {
  const emailService = require('../../../services/emailService');
  const sent = [];
  const realTransporter = emailService.getTransporter;
  emailService.getTransporter = () => ({ sendMail: async (m) => (sent.push(m), { messageId: `m${sent.length}`, response: '250 OK' }) });
  try {
    const add = await api.post(`${A}/candidates`).set(auth('admin')).send({ name: 'Meera Nair', email: 'meera@example.com', question_set_id: setId, send_email: false }).expect(201);
    const id = add.body.interview_id;
    // The candidate flow itself is covered above; here the interview only needs to be finished.
    await db('aib_interviews').where({ id }).update({ status: 'review_required', submitted_at: new Date() });
    sent.length = 0;

    // Only an admin decides; "next round" with details queues the email, which then goes out.
    const next = { round: 'Founder interview', when: 'Monday 29 Dec, 11:00 am', where: 'Office, 2nd floor', note: 'Please bring a copy of your CV.' };
    await api.post(`${A}/interviews/${id}/decision`).set(auth('hr')).send({ decision: 'shortlisted', reason: 'Good answers.', next_round: next }).expect(403);
    const d = await api.post(`${A}/interviews/${id}/decision`).set(auth('admin')).send({ decision: 'shortlisted', reason: 'Good answers.', next_round: next }).expect(200);
    assert.equal(d.body.next_round_email, 'pending');
    await jobs.drain();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'meera@example.com');
    assert.match(sent[0].subject, /through to the Founder interview/);
    for (const part of ['Hi Meera', 'Monday 29 Dec, 11:00 am', 'Office, 2nd floor', 'Please bring a copy of your CV.']) assert.ok(sent[0].text.includes(part), part);
    let r = (await api.get(`${A}/interviews/${id}`).set(auth('admin')).expect(200)).body.interview;
    assert.equal(r.next_round_email_status, 'sent');
    assert.ok(r.next_round_email_sent_at);
    assert.deepEqual(r.next_round, next);

    // HR can choose not to email (e.g. they will phone), then send it later with changed details.
    await api.post(`${A}/interviews/${id}/decision`).set(auth('admin')).send({ decision: 'shortlisted', reason: 'Calling first.', notify: false, next_round: next }).expect(200);
    await jobs.drain();
    assert.equal(sent.length, 1);
    r = (await api.get(`${A}/interviews/${id}`).set(auth('admin')).expect(200)).body.interview;
    assert.equal(r.next_round_email_status, 'skipped');
    await api.post(`${A}/interviews/${id}/next-round-email`).set(auth('admin')).send({ next_round: { ...next, when: 'Tuesday 30 Dec, 3:00 pm' } }).expect(200);
    await jobs.drain();
    assert.equal(sent.length, 2);
    assert.ok(sent[1].text.includes('Tuesday 30 Dec, 3:00 pm'));

    const wa = (await api.post(`${A}/interviews/${id}/next-round-whatsapp`).set(auth('admin')).expect(200)).body;
    assert.match(wa.text, /^Hi Meera, good news/);
    assert.ok(wa.text.includes('When: Tuesday 30 Dec, 3:00 pm.'));

    // Another decision: no next-round message, and a queued one is not sent.
    await api.post(`${A}/interviews/${id}/next-round-email`).set(auth('admin')).send({}).expect(200);
    await api.post(`${A}/interviews/${id}/decision`).set(auth('admin')).send({ decision: 'on_hold', reason: 'Waiting for budget.' }).expect(200);
    await jobs.drain();
    assert.equal(sent.length, 2);
    r = (await api.get(`${A}/interviews/${id}`).set(auth('admin')).expect(200)).body.interview;
    assert.equal(r.next_round_email_status, 'skipped');
    await api.post(`${A}/interviews/${id}/next-round-email`).set(auth('admin')).send({}).expect(409);
  } finally {
    emailService.getTransporter = realTransporter;
  }
});

test('admin-only areas and the dashboard', async () => {
  await api.get(`${A}/audit`).set(auth('hr')).expect(403);
  const audit = await api.get(`${A}/audit`).set(auth('admin')).expect(200);
  assert.ok(audit.body.events.some((e) => e.action === 'rating.set' && e.user_name === 'hr User'));
  // The other organisation sees only its own trail (its CSV export above), nothing of organisation 1.
  assert.deepEqual((await api.get(`${A}/audit`).set(auth('other')).expect(200)).body.events.map((e) => e.action), ['export.csv']);
  const dash = await api.get(`${A}/dashboard`).set(auth('manager')).expect(200);
  assert.ok(dash.body.review_queue.length >= 1);
  assert.equal(dash.body.overrides_total, 1);
  assert.equal((await api.get(`${A}/dashboard`).set(auth('other')).expect(200)).body.review_queue.length, 0);
  const settings = await api.get(`${A}/settings`).set(auth('hr')).expect(200);
  assert.equal(settings.body.company, 'Test Company');
  await api.post(`${A}/settings/test-email`).set(auth('hr')).send({}).expect(403);
});
