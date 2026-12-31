const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/authMiddleware');
const { getCelebrations } = require('../services/celebrationService');

router.use(authenticate);

// Wishes, upcoming celebrations and milestones of the signed-in user's own organisation.
router.get('/', async (req, res, next) => {
  try {
    res.json({ success: true, data: await getCelebrations(req.user.organization_id) });
  } catch (err) { next(err); }
});

module.exports = router;
