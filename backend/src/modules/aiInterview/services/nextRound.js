/**
 * The automatic "you are through to the next round" message. Sent by email in the background (with
 * retries) when HR records the decision "Next round"; HR can also send it again, or open it in WhatsApp.
 */
const { db } = require('../db/knex');
const jobs = require('./jobs');
const email = require('./email');
const { randomToken, parseJson, clip } = require('../lib/util');
const { candidateName } = require('../lib/hrms');

/** The details HR may give for the next round, cleaned. */
function cleanNextRound(body) {
  const b = body && typeof body === 'object' ? body : {};
  return { round: clip(b.round, 120) || '', when: clip(b.when, 200) || '', where: clip(b.where, 500) || '', note: clip(b.note, 1500) || '' };
}

async function context(interviewId) {
  return db('aib_interviews as i')
    .join('candidates as c', 'c.id', 'i.candidate_id')
    .join('aib_question_sets as s', 's.id', 'i.question_set_id')
    .where('i.id', interviewId)
    .first('i.id', 'i.organization_id', 'i.decision', 'i.next_round_json', { name: candidateName('c') }, 'c.email', 'c.phone', 's.title', 's.job_role');
}

const mark = (interviewId, patch) => db('aib_interviews').where({ id: interviewId }).update(patch);

/** Job handler. Does nothing if the decision changed before it ran; transient SMTP errors throw so it retries. */
async function sendNextRoundNow({ interviewId }) {
  const iv = await context(interviewId);
  if (!iv || iv.decision !== 'shortlisted') {
    if (iv) await mark(interviewId, { next_round_email_status: 'skipped', next_round_email_error: 'The decision changed before the email was sent.' });
    return;
  }
  if (!email.isConfigured()) return mark(interviewId, { next_round_email_status: 'not_configured', next_round_email_error: null });
  if (!iv.email) return mark(interviewId, { next_round_email_status: 'failed', next_round_email_error: 'The candidate has no email address.' });
  const msg = await email.nextRoundEmail({ organizationId: iv.organization_id, candidateName: iv.name, role: iv.job_role || iv.title, next: parseJson(iv.next_round_json, {}) });
  try {
    await email.sendMail({ organizationId: iv.organization_id, to: iv.email, ...msg });
  } catch (err) {
    await mark(interviewId, { next_round_email_status: 'failed', next_round_email_error: String(err.message).slice(0, 1000) });
    if (/^5\d\d/.test(String(err.responseCode || ''))) err.permanent = true;
    throw err;
  }
  await mark(interviewId, { next_round_email_status: 'sent', next_round_email_sent_at: new Date(), next_round_email_error: null });
}

jobs.register('next_round_email', {
  lane: 'mail',
  run: sendNextRoundNow,
  onDead: async ({ interviewId }, message) => mark(interviewId, { next_round_email_status: 'failed', next_round_email_error: String(message).slice(0, 1000) }),
});

async function queueNextRoundEmail(interviewId, trx = db) {
  await trx('aib_interviews').where({ id: interviewId }).update({ next_round_email_status: 'pending', next_round_email_error: null });
  await jobs.enqueue('next_round_email', `next_round:${interviewId}:${randomToken(6)}`, { interviewId }, { trx, maxAttempts: 4 });
}

/** A wa.me link with the same message, for HR to send from their own WhatsApp. */
async function nextRoundWhatsapp(interviewId) {
  const iv = await context(interviewId);
  const text = await email.nextRoundText({ organizationId: iv.organization_id, candidateName: iv.name, role: iv.job_role || iv.title, next: parseJson(iv.next_round_json, {}) });
  const digits = String(iv.phone || '').replace(/\D/g, '');
  return { text, whatsapp_url: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null };
}

module.exports = { cleanNextRound, queueNextRoundEmail, sendNextRoundNow, nextRoundWhatsapp };
