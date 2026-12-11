const express = require('express');
const router = express.Router();
const recruitmentController = require('../controllers/recruitmentController');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const workflow = require('../services/recruitmentWorkflow');

const handle = (fn) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await fn(req.user.organization_id, Number(req.user.id), req) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    next(err);
  }
};
const idParam = (req) => Number(req.params.id) || 0;

router.use(authenticate);
router.use(authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'));

// Job Openings
router.get('/jobs', recruitmentController.getJobOpenings);
router.post('/jobs/ai-draft', handle((org, me, req) => workflow.draftJob(org, req.body || {})));
router.get('/jobs/:id/postings', handle((org, me, req) => workflow.postings(org, idParam(req))));
router.post('/jobs/:id/postings', handle((org, me, req) => workflow.markPosted(org, me, idParam(req), req.body || {})));
router.delete('/jobs/:id/postings/:platform', handle((org, me, req) => workflow.unmarkPosted(org, idParam(req), String(req.params.platform))));
router.post('/jobs', recruitmentController.createJobOpening);
router.put('/jobs/:id', recruitmentController.updateJobOpening);
router.delete('/jobs/:id', recruitmentController.deleteJobOpening);

// Candidates
router.get('/candidates', recruitmentController.getCandidates);
router.post('/candidates', recruitmentController.createCandidate);
router.put('/candidates/:id', recruitmentController.updateCandidate);
router.patch('/candidates/:id/stage', recruitmentController.updateCandidateStage);
router.delete('/candidates/:id', recruitmentController.deleteCandidate);
router.get('/candidates/:id/history', recruitmentController.getCandidateHistory);
// Moving a candidate is a decision: rating + reason + how they were told (email receipt kept as proof).
// Is the Gmail account that sends candidate emails connected right now? (?fresh=1 re-checks)
router.get('/mail-status', handle((org, me, req) => require('../services/emailService').mailStatus({ fresh: req.query.fresh === '1' })));
router.post('/candidates/:id/decision/preview', handle((org, me, req) => workflow.preview(org, me, idParam(req), req.body || {})));
router.post('/candidates/:id/decision', handle((org, me, req) => workflow.decide(org, me, idParam(req), req.body || {})));
router.get('/candidates/:id/timeline', handle((org, me, req) => workflow.timeline(org, idParam(req))));

// Interviews
router.get('/interviews', recruitmentController.getInterviews);
router.post('/interviews', recruitmentController.scheduleInterview);
router.patch('/interviews/:id', recruitmentController.updateInterview);

// Pipeline Stats
router.get('/stats', recruitmentController.getPipelineStats);

module.exports = router;
