const { db } = require('../db/knex');
const { config } = require('../config');
const jobs = require('./jobs');
const storage = require('./storage');
const { runEvaluation } = require('./evaluation');
const { audit } = require('./audit');
const { addDays } = require('../lib/util');
require('./invites'); // registers the invite_email job
require('./nextRound'); // registers the next_round_email job

/** After submission: evaluate, then put the interview in HR's review queue. */
jobs.register('evaluate', {
  lane: 'work',
  run: async ({ interviewId, requestedBy }) => {
    try {
      await runEvaluation(interviewId, { requestedBy });
    } catch (err) {
      await db('aib_interviews').where({ id: interviewId }).update({ ai_status: 'retrying', ai_error: String(err.message).slice(0, 1000) });
      throw err;
    }
    await db('aib_interviews').where({ id: interviewId }).whereIn('status', ['submitted', 'needs_support']).update({ status: 'review_required' });
  },
  // Retries ran out: a person needs to look (blueprint §03, NEEDS_SUPPORT). The answers are safe; HR can
  // rate by hand or retry the evaluation from the report.
  onDead: async ({ interviewId }, message) => {
    await db('aib_interviews').where({ id: interviewId }).update({ ai_status: 'failed', ai_error: message.slice(0, 1000) });
    await db('aib_interviews').where({ id: interviewId }).where({ status: 'submitted' }).update({ status: 'needs_support' });
  },
});

const queueEvaluation = (interviewId, { requestedBy = null, reason = 'submitted' } = {}) =>
  jobs.enqueue('evaluate', `evaluate:${interviewId}:${reason}:${Date.now()}`, { interviewId, requestedBy }, { maxAttempts: 4 });

/**
 * Retention (blueprint §16, review §5): recordings are deleted MEDIA_RETENTION_DAYS after the final
 * decision, after the link expired or was cancelled, or at the latest twice that long after submission.
 * Transcripts, ratings and decisions stay. Interviews still being reviewed keep their recordings.
 */
async function applyRetention() {
  const days = config.mediaRetentionDays;
  const cutoff = addDays(new Date(), -days);
  const hardCutoff = addDays(new Date(), -2 * days);
  const due = await db('aib_interviews')
    .whereNull('media_deleted_at')
    .where((q) =>
      q
        .where((a) => a.whereNotNull('decision_at').where('decision_at', '<', cutoff))
        .orWhere((b) => b.whereIn('status', ['expired', 'cancelled', 'withdrawn']).where('expires_at', '<', cutoff))
        .orWhere((c) => c.whereNotNull('submitted_at').where('submitted_at', '<', hardCutoff)),
    )
    .pluck('id');
  for (const id of due) await deleteRecordings(id, { actorType: 'system', reason: `retention (${days} days)` });
  return due.length;
}

async function deleteRecordings(interviewId, { actorType = 'user', actorId = null, reason = null } = {}) {
  await storage.removeInterviewFolder(interviewId);
  await db('aib_answer_attempts').where({ interview_id: interviewId }).update({ recording_file: null, recording_bytes: 0 });
  await db('aib_interviews').where({ id: interviewId }).update({ media_deleted_at: new Date() });
  await audit({ actorType, actorId, action: 'media.deleted', entityType: 'interview', entityId: interviewId, details: { reason } });
}

jobs.register('retention', { lane: 'work', run: applyRetention, onDead: () => {} });

let retentionTimer = null;
function scheduleRetention() {
  const enqueueToday = () => jobs.enqueue('retention', `retention:${new Date().toISOString().slice(0, 10)}`, {}, { maxAttempts: 3 }).catch(() => {});
  enqueueToday();
  retentionTimer = setInterval(enqueueToday, 6 * 3600 * 1000);
  retentionTimer.unref?.();
}

function startWorkers() {
  jobs.start();
  scheduleRetention();
}

function stopWorkers() {
  jobs.stop();
  if (retentionTimer) clearInterval(retentionTimer);
}

module.exports = { queueEvaluation, applyRetention, deleteRecordings, startWorkers, stopWorkers };
