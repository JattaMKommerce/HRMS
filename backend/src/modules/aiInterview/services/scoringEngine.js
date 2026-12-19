/**
 * Deterministic scoring (blueprint §09). The AI only proposes a 0-5 rating per question; weights, totals,
 * minima and routing are computed here, from the interview's question-set snapshot. Full precision is
 * stored; rounding is for display only.
 *
 *   question_points    = rating / 5 * question_weight
 *   competency_points  = sum(question_points)
 *   overall_score      = sum(competency_points)
 *   any required scored question NOT_ASSESSED  -> INCOMPLETE, overall = null
 *   score < low_match                           -> LOW_MATCH_REVIEW
 *   score >= priority and every minimum met     -> PRIORITY_REVIEW
 *   otherwise                                   -> REVIEW
 *
 * Routing decides which queue a candidate appears in. It never accepts or rejects anyone.
 */

const DEFAULT_THRESHOLDS = { low_match: 65, priority: 80 };
const DEFAULT_STAGE_WEIGHTS = { ai: 30, founder: 40, practical: 30 };
const EPS = 1e-9;

const scoredQuestions = (snapshot) => snapshot.questions.filter((q) => q.scored);

/**
 * @param snapshot  { questions: [{position, competency, weight, scored, required}], thresholds, competency_minima }
 * @param ratings   Map(position -> { status: 'ASSESSED'|'NOT_ASSESSED', rating: 0..5|null })
 */
function computeScore(snapshot, ratings) {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(snapshot.thresholds || {}) };
  const minima = snapshot.competency_minima || {};
  const byCompetency = new Map();
  const notAssessedRequired = [];
  const notAssessedOptional = [];

  for (const q of scoredQuestions(snapshot)) {
    const name = q.competency || 'General';
    if (!byCompetency.has(name)) byCompetency.set(name, { name, weight: 0, points: 0, questions: [] });
    const c = byCompetency.get(name);
    const weight = Number(q.weight) || 0;
    c.weight += weight;

    const r = ratings.get(q.position);
    const assessed = r && r.status === 'ASSESSED' && Number.isInteger(r.rating) && r.rating >= 0 && r.rating <= 5;
    if (!assessed) {
      (q.required ? notAssessedRequired : notAssessedOptional).push(q.position);
      c.questions.push({ position: q.position, weight, rating: null, points: null });
      continue;
    }
    const points = (r.rating / 5) * weight;
    c.points += points;
    c.questions.push({ position: q.position, weight, rating: r.rating, points });
  }

  const competencies = [...byCompetency.values()].map((c) => {
    const minimum = minima[c.name] == null ? null : Number(minima[c.name]);
    return { ...c, minimum, meets_minimum: minimum == null ? true : c.points + EPS >= minimum };
  });

  if (notAssessedRequired.length) {
    return { status: 'INCOMPLETE', overall: null, routing: 'INCOMPLETE', competencies, not_assessed: notAssessedRequired, not_assessed_optional: notAssessedOptional, thresholds };
  }

  const overall = competencies.reduce((s, c) => s + c.points, 0);
  const minimaMet = competencies.every((c) => c.meets_minimum);
  let routing;
  if (overall + EPS < thresholds.low_match) routing = 'LOW_MATCH_REVIEW';
  else if (overall + EPS >= thresholds.priority && minimaMet) routing = 'PRIORITY_REVIEW';
  else routing = 'REVIEW';

  return { status: 'COMPLETE', overall, routing, minima_met: minimaMet, competencies, not_assessed: [], not_assessed_optional: notAssessedOptional, thresholds };
}

/**
 * A score band from the spread of evaluator passes (review §1): the lowest and highest totals the
 * passes support. Compare candidates by band, not by one decimal.
 */
function computeBand(snapshot, passRatings) {
  const low = new Map();
  const high = new Map();
  for (const [position, r] of passRatings) {
    if (r.status !== 'ASSESSED' || !r.passes?.length) {
      low.set(position, r);
      high.set(position, r);
      continue;
    }
    low.set(position, { status: 'ASSESSED', rating: Math.min(...r.passes) });
    high.set(position, { status: 'ASSESSED', rating: Math.max(...r.passes) });
  }
  const lo = computeScore(snapshot, low).overall;
  const hi = computeScore(snapshot, high).overall;
  return lo == null || hi == null ? null : { low: lo, high: hi };
}

/** Combined score across stages (blueprint §11). Null until every stage with a weight has a score. */
function combineStages(stageWeights, scores) {
  const weights = { ...DEFAULT_STAGE_WEIGHTS, ...(stageWeights || {}) };
  let total = 0;
  for (const [stage, w] of Object.entries(weights)) {
    if (!w) continue;
    const s = scores[stage];
    if (s == null || !Number.isFinite(Number(s))) return null;
    total += (Number(w) / 100) * Number(s);
  }
  return total;
}

/** Checks a question set before it can be published. Returns a list of problems (empty = ready). */
function validateForPublish(set, questions) {
  const problems = [];
  if (!questions.length) problems.push('Add at least one question.');
  const scored = questions.filter((q) => q.scored);
  const sum = scored.reduce((s, q) => s + (Number(q.weight) || 0), 0);
  if (scored.length && Math.abs(sum - 100) > 0.01) problems.push(`The marks add up to ${+sum.toFixed(2)}; they must add up to 100. (Or choose “Every question counts the same”.)`);

  questions.forEach((q, i) => {
    const label = `Question ${i + 1}`;
    if (!String(q.prompt || '').trim()) problems.push(`${label}: write the question.`);
    if (!(q.time_limit_sec >= 15 && q.time_limit_sec <= 1200)) problems.push(`${label}: the time to answer must be between 15 seconds and 20 minutes.`);
    if (q.type === 'mcq') {
      const opts = q.options || [];
      if (opts.length < 2 || opts.some((o) => !String(o).trim())) problems.push(`${label}: fill in at least two answer choices (remove empty ones).`);
      if (!Number.isInteger(q.correct_option) || q.correct_option < 0 || q.correct_option >= opts.length) problems.push(`${label}: mark the correct choice (click the circle next to it).`);
    }
    if (q.scored) {
      if (!String(q.competency || '').trim()) problems.push(`${label}: say which skill it checks (under More options).`);
      if (!(Number(q.weight) > 0)) problems.push(`${label}: give it some marks, or untick “Gives marks” under More options.`);
      // A spoken answer is rated against the answer the admin expects, or against level descriptions.
      if (q.type === 'spoken' && !String(q.expected_answer || '').trim()) {
        const a = q.anchors || {};
        const missing = ['5', '3', '1'].filter((k) => !String(a[k] || '').trim());
        if (missing.length) problems.push(`${label}: write the expected answer, so the answers can be rated.`);
      }
    }
  });

  const competencies = new Set(scored.map((q) => q.competency));
  for (const [name, min] of Object.entries(set.competency_minima || {})) {
    if (!competencies.has(name)) problems.push(`A lowest mark is set for "${name}", but no question checks that skill (Scoring settings).`);
    const weight = scored.filter((q) => q.competency === name).reduce((s, q) => s + Number(q.weight), 0);
    if (Number(min) > weight + EPS) problems.push(`The lowest mark for "${name}" (${min}) is more than its questions give (${weight}) (Scoring settings).`);
  }
  const t = { ...DEFAULT_THRESHOLDS, ...(set.thresholds || {}) };
  if (!(t.low_match >= 0 && t.priority <= 100 && t.low_match <= t.priority)) problems.push('Scoring settings: the “Weak match” score must be below the “Strong match” score, both between 0 and 100.');
  const sw = { ...DEFAULT_STAGE_WEIGHTS, ...(set.stage_weights || {}) };
  const swSum = Object.values(sw).reduce((s, v) => s + Number(v || 0), 0);
  if (Math.abs(swSum - 100) > 0.01) problems.push(`Scoring settings: the hiring rounds add up to ${swSum}; they must add up to 100.`);
  return problems;
}

module.exports = { computeScore, computeBand, combineStages, validateForPublish, DEFAULT_THRESHOLDS, DEFAULT_STAGE_WEIGHTS };
