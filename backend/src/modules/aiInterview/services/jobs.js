const { db } = require('../db/knex');
const { toJson, parseJson } = require('../lib/util');

/**
 * Durable job queue in the database (review §2: a DB-backed queue instead of a separate broker).
 *
 * - enqueue() is idempotent by key: the same key never runs twice.
 * - Workers claim a job by flipping queued -> running with a lease; a crashed or restarted process
 *   (Hostinger's Passenger stops idle apps) leaves the lease to expire, and the job is picked up again.
 * - Failures retry with exponential backoff and jitter; after max_attempts the job is marked dead and its
 *   onDead hook records the problem where a person will see it.
 *
 * Two lanes run side by side so a long AI evaluation never holds up an invite email.
 */

const handlers = new Map(); // type -> { run, onDead, lane }
const LANES = ['mail', 'work'];
const LEASE_MS = 15 * 60 * 1000;
let timer = null;
const busy = new Set();
let stopped = true;

function register(type, { run, onDead, lane = 'work' }) {
  handlers.set(type, { run, onDead, lane });
}

async function enqueue(type, idemKey, payload = {}, { delayMs = 0, maxAttempts = 5, trx = db } = {}) {
  const existing = await trx('aib_jobs').where({ idem_key: idemKey }).first('id');
  if (existing) return existing.id;
  try {
    await trx('aib_jobs').insert({
      type,
      idem_key: idemKey,
      payload_json: toJson(payload),
      max_attempts: maxAttempts,
      run_after: new Date(Date.now() + delayMs),
    });
  } catch (err) {
    if (!/unique|duplicate/i.test(err.message)) throw err; // a concurrent enqueue of the same key won
  }
  if (!stopped && trx === db) setImmediate(tick);
  return null;
}

const backoffMs = (attempt) => Math.min(30 * 60 * 1000, 30000 * 2 ** (attempt - 1)) * (0.8 + Math.random() * 0.4);

async function claim(lane) {
  const types = [...handlers].filter(([, h]) => h.lane === lane).map(([t]) => t);
  if (!types.length) return null;
  const now = new Date();
  // Leases that ran out belong to a process that stopped; put those jobs back in the queue.
  await db('aib_jobs').where({ status: 'running' }).where('locked_until', '<', now).update({ status: 'queued', updated_at: now });
  const job = await db('aib_jobs').whereIn('type', types).where({ status: 'queued' }).where('run_after', '<=', now).orderBy('id').first();
  if (!job) return null;
  const claimed = await db('aib_jobs')
    .where({ id: job.id, status: 'queued' })
    .update({ status: 'running', attempts: job.attempts + 1, locked_until: new Date(Date.now() + LEASE_MS), updated_at: now });
  return claimed ? { ...job, attempts: job.attempts + 1 } : null;
}

async function runOne(lane) {
  const job = await claim(lane);
  if (!job) return false;
  const handler = handlers.get(job.type);
  const payload = parseJson(job.payload_json, {});
  try {
    await handler.run(payload, job);
    await db('aib_jobs').where({ id: job.id }).update({ status: 'done', locked_until: null, last_error: null, updated_at: new Date() });
  } catch (err) {
    const message = String(err?.message || err).slice(0, 2000);
    console.error(`[jobs] ${job.type} #${job.id} attempt ${job.attempts} failed:`, message);
    const permanent = err?.permanent === true;
    if (!permanent && job.attempts < job.max_attempts) {
      await db('aib_jobs')
        .where({ id: job.id })
        .update({ status: 'queued', locked_until: null, last_error: message, run_after: new Date(Date.now() + backoffMs(job.attempts)), updated_at: new Date() });
    } else {
      await db('aib_jobs').where({ id: job.id }).update({ status: 'dead', locked_until: null, last_error: message, updated_at: new Date() });
      try {
        await handler.onDead?.(payload, message);
      } catch (hookErr) {
        console.error(`[jobs] onDead for ${job.type} #${job.id} failed:`, hookErr.message);
      }
    }
  }
  return true;
}

async function tick() {
  if (stopped) return;
  for (const lane of LANES) {
    if (busy.has(lane)) continue;
    busy.add(lane);
    (async () => {
      try {
        while (!stopped && (await runOne(lane)));
      } catch (err) {
        console.error(`[jobs] lane ${lane}:`, err.message);
      } finally {
        busy.delete(lane);
      }
    })();
  }
}

function start({ intervalMs = 3000 } = {}) {
  stopped = false;
  if (!timer) timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setImmediate(tick);
}

function stop() {
  stopped = true;
  if (timer) clearInterval(timer);
  timer = null;
}

/** Runs every due job to completion in this process (tests and scripts). */
async function drain() {
  for (let guard = 0; guard < 1000; guard++) {
    let did = false;
    for (const lane of LANES) did = (await runOne(lane)) || did;
    if (!did) return;
  }
}

module.exports = { register, enqueue, start, stop, drain };
