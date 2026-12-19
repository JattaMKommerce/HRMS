const express = require('express');
const { db } = require('../db/knex');
const storage = require('../services/storage');
const { verifyMedia } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { asyncRoute, fail, intParam } = require('../lib/util');

/**
 * Plays one recording for one signed-in staff member, through a short-lived signed URL (blueprint §05:
 * "authorised reviewer receives time-limited playback URL only"). Supports range requests for seeking.
 */
const router = express.Router();

router.get(
  '/attempts/:id',
  asyncRoute(async (req, res) => {
    const id = intParam(req.params.id);
    const { u, o, exp, sig } = req.query;
    if (!verifyMedia(id, u, o, exp, sig)) throw fail(403, 'This playback link has expired. Reload the report.');
    const user = await db('users').where({ id: Number(u), status: 'active' }).whereNull('deleted_at').first('id');
    if (!user) throw fail(403, 'Not allowed.');
    const attempt = await db('aib_answer_attempts as a')
      .join('aib_interviews as i', 'i.id', 'a.interview_id')
      .where('a.id', id)
      .where('i.organization_id', Number(o))
      .first('a.id', 'a.interview_id', 'a.recording_file', 'a.recording_mime');
    if (!attempt?.recording_file || !storage.exists(attempt.recording_file)) throw fail(404, 'This recording is not available. It may have been deleted under the retention policy.');

    const range = req.get('range');
    if (!range || /^bytes=0-/.test(range)) {
      await audit({ organizationId: Number(o), actorType: 'user', actorId: user.id, action: 'media.viewed', entityType: 'interview', entityId: attempt.interview_id, details: { attempt_id: id }, ip: req.ip });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(storage.absolute(attempt.recording_file), { headers: { 'Content-Type': (attempt.recording_mime || 'video/webm').split(';')[0] }, dotfiles: 'deny' });
  }),
);

module.exports = router;
