const express = require('express');
const router = express.Router();
const documentController = require('../controllers/documentController');
const { authenticate, authorizeRole } = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');

router.use(authenticate);

// Securely fetch a document file by its ID
router.get('/:id/download', documentController.downloadDocument);

// Company-wide document management is for HR only; employees use /employee/documents for their own.
const hrOnly = authorizeRole('SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN');
router.get('/checklist', hrOnly, documentController.getChecklist);
router.post('/remind/:employeeId', hrOnly, documentController.remindPending);
router.get('/', hrOnly, documentController.getDocuments);
router.post('/', hrOnly, upload.single('document'), documentController.uploadDocument);
router.delete('/:id', hrOnly, documentController.deleteDocument);

module.exports = router;
