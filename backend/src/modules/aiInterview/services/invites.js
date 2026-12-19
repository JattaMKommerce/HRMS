const { db, insertId } = require('../db/knex');
const { config } = require('../config');
const jobs = require('./jobs');
const email = require('./email');
const { randomToken, sha256, addDays, fail } = require('../lib/util');
const { candidateName } = require('../lib/hrms');

const interviewLink = (token) => `${config.appUrl}/interview/${token}`;
// States in which the candidate can still use their link.
const OPEN = ['invited', 'consented', 'in_progress', 'paused'];

async function setSummary(questionSetId, trx = db) {
  const qs = await trx('aib_questions').where({ question_set_id: questionSetId }).select('time_limit_sec', 'prep_sec');
  const seconds = qs.reduce((s, q) => s + (q.time_limit_sec || 0) + (q.prep_sec ?? 15), 0);
  return { questionCount: qs.length, minutes: Math.max(5, Math.ceil((seconds + qs.length * 10) / 60)) };
}

/**
 * Gives the interview a new link and returns it. Only the hash is stored, so this is the only time the
 * link exists in full; the previous link stops working (blueprint §13: "issue short-lived invite;
 * rotate/revoke").
 */
async function issueLink(interviewId, { extendDays } = {}) {
  const iv = await db('aib_interviews').where({ id: interviewId }).first('status', 'expires_at');
  if (!iv) throw fail(404, 'Interview not found');
  if (!OPEN.includes(iv.status) && iv.status !== 'expired') throw fail(409, `This interview is ${iv.status.replace('_', ' ')}; a new link can't be sent.`);
  const token = randomToken();
  const patch = { token_hash: sha256(token) };
  if (extendDays) {
    const newExpiry = addDays(new Date(), extendDays);
    if (new Date(iv.expires_at) < newExpiry) patch.expires_at = newExpiry;
    if (iv.status === 'expired') patch.status = 'invited';
  }
  await db('aib_interviews').where({ id: interviewId }).update(patch);
  return interviewLink(token);
}

async function inviteContext(interviewId) {
  return db('aib_interviews as i')
    .join('candidates as c', 'c.id', 'i.candidate_id')
    .join('aib_question_sets as s', 's.id', 'i.question_set_id')
    .where('i.id', interviewId)
    .first('i.id', 'i.organization_id', 'i.status', 'i.expires_at', 'i.question_set_id', { name: candidateName('c') }, 'c.email', 'c.phone', 's.title', 's.job_role');
}

/** Job handler: rotates the link and emails it. Transient SMTP errors throw so the job retries. */
async function sendInviteNow({ interviewId }) {
  const iv = await inviteContext(interviewId);
  if (!iv || !OPEN.includes(iv.status)) return;
  if (!email.isConfigured()) {
    await db('aib_interviews').where({ id: interviewId }).update({ email_status: 'not_configured', email_error: null });
    return;
  }
  const link = await issueLink(interviewId);
  const { questionCount, minutes } = await setSummary(iv.question_set_id);
  if (!iv.email) {
    await db('aib_interviews').where({ id: interviewId }).update({ email_status: 'failed', email_error: 'The candidate has no email address.' });
    return;
  }
  const msg = await email.inviteEmail({ organizationId: iv.organization_id, candidateName: iv.name, role: iv.job_role || iv.title, link, expiresAt: iv.expires_at, questionCount, minutes });
  try {
    await email.sendMail({ organizationId: iv.organization_id, to: iv.email, ...msg });
  } catch (err) {
    await db('aib_interviews').where({ id: interviewId }).update({ email_status: 'failed', email_error: String(err.message).slice(0, 1000) });
    // 5xx responses are permanent (bad address, rejected); anything else may pass on retry.
    if (/^5\d\d/.test(String(err.responseCode || ''))) err.permanent = true;
    throw err;
  }
  await db('aib_interviews').where({ id: interviewId }).update({ email_status: 'sent', email_sent_at: new Date(), email_error: null });
}

jobs.register('invite_email', {
  lane: 'mail',
  run: sendInviteNow,
  onDead: async ({ interviewId }, message) => {
    await db('aib_interviews').where({ id: interviewId }).update({ email_status: 'failed', email_error: message.slice(0, 1000) });
  },
});

async function queueInviteEmail(interviewId, trx = db) {
  await trx('aib_interviews').where({ id: interviewId }).update({ email_status: 'pending', email_error: null });
  await jobs.enqueue('invite_email', `invite:${interviewId}:${randomToken(6)}`, { interviewId }, { trx, maxAttempts: 4 });
}

/**
 * Creates an interview for a candidate, or explains why not: one open interview per candidate per
 * question-set family, and no new invite to a set they already finished.
 */
async function createInterview({ organizationId, candidateId, questionSetId, userId, expiresDays = config.inviteExpiryDays, sendEmail = true, retake = false, trx = db }) {
  const set = await trx('aib_question_sets').where({ id: questionSetId, organization_id: organizationId }).first('id', 'status', 'family_id');
  if (!set || set.status !== 'published') throw fail(400, 'Only a published question set can be used for interviews.');
  const familyIds = await trx('aib_question_sets').where({ family_id: set.family_id || set.id }).orWhere({ id: set.family_id || set.id }).pluck('id');
  const existing = await trx('aib_interviews')
    .where({ candidate_id: candidateId })
    .whereIn('question_set_id', familyIds)
    .whereNotIn('status', ['expired', 'cancelled', 'withdrawn'])
    .orderBy('id', 'desc')
    .first('id', 'status');
  if (existing) {
    const done = !OPEN.includes(existing.status);
    // A finished interview can be given again when the admin asks for a retake (the old one is kept);
    // someone who still has an open link is never sent a second one.
    if (!(done && retake)) {
      return {
        created: false,
        already: done ? 'done' : 'open',
        reason: done ? 'Already did these questions (use “Send again” for a second attempt)' : 'Already has a link for these questions',
        interviewId: existing.id,
      };
    }
  }
  const days = Math.min(Math.max(Number(expiresDays) || config.inviteExpiryDays, 1), 60);
  const interviewId = await insertId(trx, 'aib_interviews', {
    organization_id: organizationId,
    candidate_id: candidateId,
    question_set_id: questionSetId,
    token_hash: sha256(randomToken()), // replaced when the link is sent or copied
    status: 'invited',
    expires_at: addDays(new Date(), days),
    email_status: sendEmail ? 'pending' : 'skipped',
    created_by: userId || null,
  });
  if (sendEmail) await jobs.enqueue('invite_email', `invite:${interviewId}:first`, { interviewId }, { trx, maxAttempts: 4 });
  return { created: true, interviewId };
}

/** A wa.me link HR can open to send the invite from their own WhatsApp. Rotates the link. */
async function whatsappShare(interviewId) {
  const iv = await inviteContext(interviewId);
  if (!iv) throw fail(404, 'Interview not found');
  const link = await issueLink(interviewId, { extendDays: config.inviteExpiryDays });
  const fresh = await db('aib_interviews').where({ id: interviewId }).first('expires_at');
  const text = await email.inviteText({ organizationId: iv.organization_id, candidateName: iv.name, role: iv.job_role || iv.title, link, expiresAt: fresh.expires_at });
  const digits = String(iv.phone || '').replace(/\D/g, '');
  return { link, text, whatsapp_url: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null };
}

module.exports = { OPEN, createInterview, issueLink, queueInviteEmail, sendInviteNow, whatsappShare, setSummary, interviewLink };
