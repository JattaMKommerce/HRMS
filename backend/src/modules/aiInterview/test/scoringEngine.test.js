const test = require('node:test');
const assert = require('node:assert/strict');
const { computeScore, computeBand, combineStages, validateForPublish } = require('../services/scoringEngine');

// The manager template from the blueprint (§07-§09): 3 unscored eligibility questions, 12 scored.
const COMPETENCIES = [
  ['Recruitment', 25],
  ['Leadership', 25],
  ['Commercial', 20],
  ['Operations', 15],
  ['HRMS / CRM / MIS', 10],
  ['Communication', 5],
];
const MINIMA = { Recruitment: 15, Leadership: 15, Commercial: 10, Operations: 7.5, 'HRMS / CRM / MIS': 5, Communication: 2.5 };

function managerSnapshot() {
  const questions = [0, 1, 2].map((position) => ({ position, scored: false, required: true, weight: 0 }));
  let position = 3;
  for (const [competency, weight] of COMPETENCIES) {
    for (let i = 0; i < 2; i++) questions.push({ position: position++, competency, weight: weight / 2, scored: true, required: true });
  }
  return { questions, thresholds: { low_match: 65, priority: 80 }, competency_minima: MINIMA };
}

const ratingsFrom = (list) => new Map(list.map((rating, i) => [i + 3, { status: 'ASSESSED', rating }]));
// Worked example (§09): 4,5 | 5,4 | 4,4 | 4,4 | 3,4 | 4,4
const WORKED = [4, 5, 5, 4, 4, 4, 4, 4, 3, 4, 4, 4];

test('worked manager example scores 84.0 and routes to priority review', () => {
  const r = computeScore(managerSnapshot(), ratingsFrom(WORKED));
  assert.equal(r.status, 'COMPLETE');
  assert.ok(Math.abs(r.overall - 84) < 1e-9);
  assert.deepEqual(
    r.competencies.map((c) => [c.name, +c.points.toFixed(4)]),
    [['Recruitment', 22.5], ['Leadership', 22.5], ['Commercial', 16], ['Operations', 12], ['HRMS / CRM / MIS', 7], ['Communication', 4]],
  );
  assert.equal(r.routing, 'PRIORITY_REVIEW');
  assert.equal(r.minima_met, true);
});

test('scored weights add up to 100 and unscored questions are ignored', () => {
  const snap = managerSnapshot();
  assert.equal(snap.questions.filter((q) => q.scored).reduce((s, q) => s + q.weight, 0), 100);
  const ratings = ratingsFrom(WORKED);
  ratings.set(0, { status: 'NOT_ASSESSED', rating: null }); // eligibility question: never counts
  assert.ok(Math.abs(computeScore(snap, ratings).overall - 84) < 1e-9);
});

test('a required question that is NOT_ASSESSED makes the result INCOMPLETE with no score', () => {
  const ratings = ratingsFrom(WORKED);
  ratings.set(7, { status: 'NOT_ASSESSED', rating: null });
  const r = computeScore(managerSnapshot(), ratings);
  assert.equal(r.status, 'INCOMPLETE');
  assert.equal(r.overall, null);
  assert.equal(r.routing, 'INCOMPLETE');
  assert.deepEqual(r.not_assessed, [7]);
});

test('a valid answer rated 0 is scored, not treated as missing', () => {
  const ratings = ratingsFrom(WORKED);
  ratings.set(3, { status: 'ASSESSED', rating: 0 });
  const r = computeScore(managerSnapshot(), ratings);
  assert.equal(r.status, 'COMPLETE');
  assert.ok(Math.abs(r.overall - (84 - 10)) < 1e-9);
});

// Boundaries: build a two-question set where the totals land exactly on the thresholds.
const twoQ = (thresholds, minima = {}) => ({
  questions: [
    { position: 0, competency: 'A', weight: 50, scored: true, required: true },
    { position: 1, competency: 'B', weight: 50, scored: true, required: true },
  ],
  thresholds,
  competency_minima: minima,
});
const two = (a, b) => new Map([[0, { status: 'ASSESSED', rating: a }], [1, { status: 'ASSESSED', rating: b }]]);

test('exact boundary at 65: 65 is REVIEW, just below is LOW_MATCH_REVIEW', () => {
  // 4/5*50 + 3/5*50 = 40 + 30 = 70; use thresholds so the totals sit exactly on them.
  assert.equal(computeScore(twoQ({ low_match: 70, priority: 90 }), two(4, 3)).routing, 'REVIEW');
  assert.equal(computeScore(twoQ({ low_match: 70.000001, priority: 90 }), two(4, 3)).routing, 'LOW_MATCH_REVIEW');
  // The default 65 line: 3/5*50 + 3.5 is not possible with integers, so check 60 (< 65) and 70 (>= 65).
  assert.equal(computeScore(twoQ({ low_match: 65, priority: 80 }), two(3, 3)).routing, 'LOW_MATCH_REVIEW');
  assert.equal(computeScore(twoQ({ low_match: 65, priority: 80 }), two(4, 3)).routing, 'REVIEW');
});

test('exact boundary at 80: 80 with minima met is PRIORITY_REVIEW, a missed minimum is REVIEW', () => {
  assert.equal(computeScore(twoQ({ low_match: 65, priority: 80 }), two(4, 4)).routing, 'PRIORITY_REVIEW'); // exactly 80
  assert.equal(computeScore(twoQ({ low_match: 65, priority: 80 }), two(5, 3)).routing, 'PRIORITY_REVIEW');
  const r = computeScore(twoQ({ low_match: 65, priority: 80 }, { B: 35 }), two(5, 3)); // B = 30 < 35
  assert.equal(r.overall, 80);
  assert.equal(r.minima_met, false);
  assert.equal(r.routing, 'REVIEW');
});

test('score band spans the evaluator passes', () => {
  const passes = new Map([
    [0, { status: 'ASSESSED', passes: [3, 5] }],
    [1, { status: 'ASSESSED', passes: [4, 4] }],
  ]);
  assert.deepEqual(computeBand(twoQ({}), passes), { low: 70, high: 90 });
});

test('combined score uses stage weights and waits for every stage', () => {
  assert.ok(Math.abs(combineStages({ ai: 30, founder: 40, practical: 30 }, { ai: 84, founder: 88, practical: 80 }) - 84.4) < 1e-9);
  assert.equal(combineStages({ ai: 30, founder: 40, practical: 30 }, { ai: 84, founder: 88 }), null);
  assert.equal(combineStages({ ai: 100, founder: 0, practical: 0 }, { ai: 72 }), 72);
});

test('publish validation catches weights, anchors and MCQ answers', () => {
  const good = [
    { prompt: 'Q', type: 'spoken', scored: true, competency: 'A', weight: 60, time_limit_sec: 120, anchors: { 1: 'a', 3: 'b', 5: 'c' } },
    { prompt: 'Pick', type: 'mcq', scored: true, competency: 'B', weight: 40, time_limit_sec: 60, options: ['x', 'y'], correct_option: 1 },
  ];
  assert.deepEqual(validateForPublish({}, good), []);

  const bad = [
    { prompt: 'Q', type: 'spoken', scored: true, competency: 'A', weight: 50, time_limit_sec: 120, anchors: { 1: 'a' } },
    { prompt: 'Pick', type: 'mcq', scored: true, competency: 'B', weight: 40, time_limit_sec: 60, options: ['x', 'y'], correct_option: 5 },
  ];
  const problems = validateForPublish({ competency_minima: { C: 5 } }, bad);
  assert.ok(problems.some((p) => p.includes('add up to 90')));
  assert.ok(problems.some((p) => p.includes('write the expected answer')));
  // An expected answer is enough on its own.
  assert.deepEqual(validateForPublish({}, [{ ...good[0], anchors: {}, expected_answer: 'Listens, fixes it, follows up.' }, good[1]]), []);
  assert.ok(problems.some((p) => p.includes('mark the correct choice')));
  assert.ok(problems.some((p) => p.includes('"C"')));
});
