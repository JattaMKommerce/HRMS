const express = require('express');
const { db } = require('../db/knex');
const { config } = require('../config');
const { requirePermission } = require('../middleware/auth');
const email = require('../services/email');
const { getProvider } = require('../services/ai');
const { auditReq } = require('../services/audit');
const { asyncRoute, parseJson, fail, normalizeEmail } = require('../lib/util');
const { candidateName, userName } = require('../lib/hrms');

const router = express.Router();

const ROUTING_ORDER = ['PRIORITY_REVIEW', 'REVIEW', 'INCOMPLETE', 'LOW_MATCH_REVIEW'];

router.get(
  '/dashboard',
  asyncRoute(async (req, res) => {
    const org = req.user.organization_id;
    const byStatus = Object.fromEntries((await db('aib_interviews').where({ organization_id: org }).select('status').count({ n: 'id' }).groupBy('status')).map((r) => [r.status, Number(r.n)]));
    const emailFailed = await db('aib_interviews').where({ organization_id: org, email_status: 'failed' }).whereIn('status', ['invited', 'consented']).count({ n: 'id' }).first();
    const queue = await db('aib_interviews as i')
      .join('candidates as c', 'c.id', 'i.candidate_id')
      .join('aib_question_sets as s', 's.id', 'i.question_set_id')
      .where('i.organization_id', org)
      .whereIn('i.status', ['review_required', 'needs_support'])
      .select('i.id', 'i.status', 'i.routing', 'i.ai_status', 'i.ai_score', 'i.validated_score', 'i.score_json', 'i.submitted_at', 'i.ended_reason', { name: candidateName('c') }, 's.title as set_title', 's.brand')
      .orderBy('i.submitted_at', 'asc')
      .limit(200);
    queue.sort((a, b) => ROUTING_ORDER.indexOf(a.routing) - ROUTING_ORDER.indexOf(b.routing));
    const overrides = await db('aib_human_ratings as h')
      .join('aib_interviews as i', 'i.id', 'h.interview_id')
      .where('i.organization_id', org)
      .whereNotNull('h.ai_rating')
      .select('h.rating', 'h.ai_rating', 'h.status');
    const changed = overrides.filter((o) => o.status !== 'ASSESSED' || o.rating !== o.ai_rating).length;
    res.json({
      by_status: byStatus,
      email_failed: Number(emailFailed.n),
      review_queue: queue.map(({ score_json, ...r }) => ({ ...r, band: parseJson(score_json, {})?.band || null })),
      override_rate: overrides.length ? changed / overrides.length : null,
      overrides_total: overrides.length,
    });
  }),
);

/** Spreadsheet-safe CSV: values that start with = + - @ are prefixed so Excel doesn't run them as formulas. */
const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

router.get(
  '/export.csv',
  requirePermission('view_reports'),
  asyncRoute(async (req, res) => {
    const q = db('aib_interviews as i')
      .join('candidates as c', 'c.id', 'i.candidate_id')
      .join('aib_question_sets as s', 's.id', 'i.question_set_id')
      .where('i.organization_id', req.user.organization_id)
      .select({ name: candidateName('c') }, 'c.email', 'c.phone', 'c.source', 's.title', 's.version', 's.brand', 'i.status', 'i.invited_at', 'i.submitted_at', 'i.answer_mode', 'i.ai_score', 'i.validated_score', 'i.routing', 'i.combined_score', 'i.decision', 'i.decision_at', 'i.score_json')
      .orderBy('i.id', 'desc');
    if (req.query.status) q.whereIn('i.status', String(req.query.status).split(','));
    if (req.query.set) q.where('s.family_id', Number(req.query.set));
    const rows = await q;
    const header = ['Name', 'Email', 'Phone', 'Source', 'Question set', 'Version', 'Brand', 'Status', 'Invited', 'Submitted', 'Answer mode', 'AI-proposed score', 'Score band', 'HR-validated score', 'Review queue', 'Founder interview', 'Practical case', 'Combined', 'Decision', 'Decision date'];
    const lines = [header.join(',')];
    const r1 = (n) => (n == null ? '' : Number(n).toFixed(1));
    for (const r of rows) {
      const s = parseJson(r.score_json, {}) || {};
      const band = s.band ? `${r1(s.band.low)}-${r1(s.band.high)}` : '';
      lines.push(
        [r.name, r.email, r.phone, r.source, r.title, r.version, r.brand, r.status, r.invited_at && new Date(r.invited_at).toISOString(), r.submitted_at && new Date(r.submitted_at).toISOString(), r.answer_mode, r1(r.ai_score), band, r1(r.validated_score), r.routing, r1(s.stages?.founder?.score), r1(s.stages?.practical?.score), r1(r.combined_score), r.decision, r.decision_at && new Date(r.decision_at).toISOString()]
          .map(csvCell)
          .join(','),
      );
    }
    await auditReq(req, 'export.csv', null, null, { rows: rows.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="interviews-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  }),
);

router.get(
  '/audit',
  requirePermission('view_audit'),
  asyncRoute(async (req, res) => {
    const q = db('aib_audit_events as a').leftJoin('users as u', function joinUser() {
      this.on('u.id', '=', 'a.actor_id').andOn('a.actor_type', '=', db.raw('?', ['user']));
    });
    q.where('a.organization_id', req.user.organization_id);
    if (req.query.entity_type) q.where('a.entity_type', String(req.query.entity_type));
    if (req.query.entity_id) q.where('a.entity_id', Number(req.query.entity_id));
    if (req.query.action) q.where('a.action', 'like', `${String(req.query.action)}%`);
    const rows = await q.select('a.*', { user_name: userName('u') }).orderBy('a.id', 'desc').limit(Math.min(500, Number(req.query.limit) || 200));
    res.json({ events: rows.map((r) => ({ ...r, details: parseJson(r.details_json, null), details_json: undefined })) });
  }),
);

router.get(
  '/settings',
  asyncRoute(async (req, res) => {
    const provider = getProvider();
    const mail = await email.mailStatus({ fresh: req.query.fresh === '1' });
    res.json({
      company: await email.companyName(req.user.organization_id),
      app_url: config.appUrl,
      email_configured: email.isConfigured(),
      email_connected: !!mail.connected,
      email_error: mail.error || null,
      email_from: mail.from_email || null,
      otp_required: config.requireOtp && email.isConfigured(),
      ai_provider: provider ? { name: provider.name, model: provider.model, passes: config.ai.passes } : null,
      media_retention_days: config.mediaRetentionDays,
      invite_expiry_days: config.inviteExpiryDays,
      consent_version: config.consentVersion,
      hr_contact: config.hrContactEmail || null,
    });
  }),
);

router.post(
  '/settings/test-email',
  requirePermission('manage_settings'),
  asyncRoute(async (req, res) => {
    const me = await db('users').where({ id: req.user.id }).first('email');
    const to = normalizeEmail(req.body?.to) || normalizeEmail(me?.email);
    if (!to) throw fail(400, 'Enter an email address.');
    if (!email.isConfigured()) throw fail(400, 'Email is not set up on the server yet.');
    const company = await email.companyName(req.user.organization_id);
    await email.sendMail({ organizationId: req.user.organization_id, to, subject: `Test email from the ${company} AI interview system`, text: 'If you can read this, invite emails will work.', html: '<p>If you can read this, invite emails will work.</p>' });
    await auditReq(req, 'settings.test_email', null, null);
    res.json({ ok: true, to });
  }),
);

module.exports = router;
