/**
 * AI Interviews: asynchronous one-way interviews for candidates in the HRMS Recruitment pipeline.
 *
 *   /api/ai-interviews/admin/...   HRMS admin portal (signed-in staff; roles in middleware/auth.js)
 *   /api/ai-interviews/media/...   recording playback through short-lived signed links
 *   /api/ai-interview/:token/...   the public interview page a candidate opens from their email
 *
 * Every route is also mounted without the /api prefix, like the rest of the HRMS (Passenger base URL).
 * Tables are created by the module's own Knex migrations (all named aib_*), run at start-up.
 */
const express = require('express');
const { config } = require('./config');
const { requireModuleAccess, requirePermission, permissionsOf } = require('./middleware/auth');

function errorHandler(err, req, res, _next) {
  if (err?.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'That upload is too large.', error: 'That upload is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ success: false, message: 'The request body is not valid JSON.', error: 'The request body is not valid JSON.' });
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: 'That file is too large (10 MB at most).', error: 'That file is too large (10 MB at most).' });
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) {
    console.error(`[ai-interview] ${req.method} ${req.originalUrl}`, err);
    const message = 'Something went wrong on the server. Please try again.';
    return res.status(status).json({ success: false, message, error: message });
  }
  const { status: _s, message, stack: _st, expose: _e, statusCode: _sc, type: _t, ...extra } = err;
  res.status(status).json({ success: false, message, error: message, ...extra });
}

/** Builds the module's routers. authenticate is the HRMS middleware (tests pass their own). */
function routers({ authenticate }) {
  const admin = express.Router();
  admin.use(authenticate, requireModuleAccess);
  admin.get('/me', (req, res) => res.json({ id: req.user.id, organization_id: req.user.organization_id, roles: req.user.roles, permissions: permissionsOf(req.user) }));
  admin.use('/question-sets', require('./routes/admin-questionSets'));
  admin.use('/candidates', require('./routes/admin-candidates'));
  admin.use('/interviews', require('./routes/admin-interviews'));
  admin.use('/', require('./routes/admin-overview'));
  admin.use((_req, res) => res.status(404).json({ success: false, message: 'Not found.', error: 'Not found.' }));
  admin.use(errorHandler);

  const media = express.Router();
  media.use(require('./routes/media'));
  media.use(errorHandler);

  const candidate = express.Router({ mergeParams: true });
  candidate.use(require('./routes/candidate'));
  candidate.use(errorHandler);

  return { admin, media, candidate };
}

/** Mounts the module on the HRMS app. */
function mount(app, { authenticate }) {
  const r = routers({ authenticate });
  for (const base of ['', '/api']) {
    app.use(`${base}/ai-interviews/admin`, r.admin);
    app.use(`${base}/ai-interviews/media`, r.media);
    app.use(`${base}/ai-interview/:token`, r.candidate);
  }
}

let started = false;

/** Creates or updates the module's tables, then starts the background jobs (emails, AI rating, retention). */
async function start({ workers = true } = {}) {
  if (started) return;
  started = true;
  const { migrateLatest } = require('./db/knex');
  await migrateLatest();
  if (workers && !config.isTest) require('./services/workers').startWorkers();
}

async function stop() {
  require('./services/workers').stopWorkers();
  await require('./db/knex').db.destroy();
  started = false;
}

module.exports = { mount, routers, start, stop, requirePermission };
