const db = require('../config/db');
const { uploadPathFromUrl } = require('../config/paths');
const path = require('path');
const fs = require('fs');

exports.downloadDocument = async (req, res) => {
  try {
    const documentId = req.params.id;
    const organizationId = req.user?.organization_id || req.user?.organizationId;
    const userId = req.user?.id;

    if (!organizationId) {
      return res.status(401).json({ success: false, message: 'Organization context missing' });
    }

    // Safely normalize user roles array
    const userRoles = Array.isArray(req.user?.roles) 
      ? req.user.roles 
      : (req.user?.role ? [req.user.role] : []);

    // Find the document within the tenant boundary
    const [docs] = await db.query(
      `SELECT d.*, e.user_id as employee_user_id 
       FROM documents d
       LEFT JOIN employees e ON d.employee_id = e.id
       WHERE d.id = ? AND d.organization_id = ?`,
      [documentId, organizationId]
    );

    if (docs.length === 0) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    const doc = docs[0];

    // RBAC: Check if the user is authorized to view this document
    let isAuthorized = false;
    
    // 1. HR or Admin can view all documents in their organization
    const isAdminOrHr = userRoles.some(r => 
      ['ORG_ADMIN', 'HR_ADMIN', 'ADMIN', 'SUPER_ADMIN', 1, 2, '1', '2'].includes(r)
    );
    if (isAdminOrHr) {
      isAuthorized = true;
    } 
    // 2. The employee who owns the document can view it
    else if (doc.employee_user_id && doc.employee_user_id === userId) {
      isAuthorized = true;
    } else if (req.user?.employee_id && doc.employee_id === req.user.employee_id) {
      isAuthorized = true;
    }
    
    // 3. Check explicit access grants in document_access table
    if (!isAuthorized) {
      const [access] = await db.query(
        `SELECT da.can_view FROM document_access da
         LEFT JOIN employees e ON da.employee_id = e.id
         WHERE da.document_id = ? AND (e.user_id = ? OR da.employee_id = ?)`,
        [documentId, userId, req.user?.employee_id || 0]
      );
      if (access.length > 0 && access[0].can_view) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return res.status(403).json({ success: false, message: 'Unauthorized to view this document' });
    }

    // Only files inside the uploads folder (no directory traversal)
    const filePath = uploadPathFromUrl(doc.file_url);

    if (!filePath) {
      return res.status(403).json({ success: false, message: 'Invalid document file path' });
    }
    
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'File not found on server' });
    }

    res.sendFile(filePath);
  } catch (error) {
    console.error('Download document error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.getDocuments = async (req, res) => {
  try {
    const organizationId = req.user.organization_id;
    const { employee_id, category, search } = req.query;
    let query = `
      SELECT d.*, u.first_name, u.last_name, e.employee_code, e.id as employee_db_id
      FROM documents d
      LEFT JOIN employees e ON d.employee_id = e.id
      LEFT JOIN users u ON e.user_id = u.id
      WHERE d.organization_id = ?
    `;
    const params = [organizationId];
    if (employee_id) { query += ` AND e.user_id = ?`; params.push(employee_id); }
    if (category) { query += ` AND d.document_type = ?`; params.push(category); }
    if (search) {
      query += ` AND (d.title LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    query += ` ORDER BY d.created_at DESC`;
    const [rows] = await db.query(query, params);
    res.json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.uploadDocument = async (req, res) => {
  try {
    const organizationId = req.user.organization_id;
    const { employee_id, title, document_type, description, expiry_date } = req.body;
    
    if (!req.file) return res.status(400).json({ success: false, message: 'File is required' });

    // Resolve employee DB id from user id
    let employeeDbId = null;
    if (employee_id) {
      // Accept either the employee's id or their login (user) id.
      const [emp] = await db.query(
        'SELECT id FROM employees WHERE organization_id = ? AND (id = ? OR user_id = ?) ORDER BY id = ? DESC LIMIT 1',
        [organizationId, employee_id, employee_id, employee_id]
      );
      if (emp.length) employeeDbId = emp[0].id;
    }

    const fileUrl = `/uploads/documents/${req.file.filename}`;
    const [result] = await db.query(`
      INSERT INTO documents (organization_id, employee_id, title, document_type, description, file_url, expiry_date, uploaded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [organizationId, employeeDbId || null, title || req.file.originalname, document_type || 'Other',
        description || null, fileUrl, expiry_date || null, req.user.id]);

    res.status(201).json({ success: true, message: 'Document uploaded', data: { id: result.insertId, file_url: fileUrl } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteDocument = async (req, res) => {
  try {
    const organizationId = req.user.organization_id;
    const { id } = req.params;
    const [docs] = await db.query(`SELECT file_url FROM documents WHERE id = ? AND organization_id = ?`, [id, organizationId]);
    if (!docs.length) return res.status(404).json({ success: false, message: 'Document not found' });
    // Optionally remove file from disk
    try {
      const filePath = uploadPathFromUrl(docs[0].file_url);
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (e) {}
    await db.query(`DELETE FROM documents WHERE id = ? AND organization_id = ?`, [id, organizationId]);
    res.json({ success: true, message: 'Document deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── Onboarding documents checklist ────────────────────────────────────────
// What every employee should hand in when they join; the Documents screen shows what is still missing.
const REQUIRED_DOCS = [
  { key: 'photo', label: 'Photo', field: 'profile_image_url' },
  { key: 'aadhaar', label: 'Aadhaar / ID proof', types: ['id_proof', 'aadhaar', 'aadhaar_card'] },
  { key: 'pan', label: 'PAN card', types: ['pan', 'pan_card'] },
  { key: 'resume', label: 'Resume', field: 'resume_url', types: ['resume'] },
  { key: 'education', label: 'Education certificate', types: ['educational', 'education', 'certificate'] },
  { key: 'bank', label: 'Bank proof (cheque / passbook)', types: ['bank_proof', 'bank'] },
  { key: 'experience', label: 'Relieving / experience letter', types: ['experience', 'relieving_letter', 'experience_letter'], onlyIf: e => e.experience_type === 'experienced' }
];
exports.REQUIRED_DOCS = REQUIRED_DOCS;

async function checklistRows(organizationId, employeeId = null) {
  const [emps] = await db.query(
    `SELECT e.id, e.first_name, e.last_name, e.employee_code, e.joining_date, e.status, e.experience_type,
       e.profile_image_url, e.resume_url, d.name AS department_name
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.organization_id = ? AND e.deleted_at IS NULL AND e.status NOT IN ('resigned', 'terminated', 'inactive')
       ${employeeId ? 'AND e.id = ?' : ''}
     ORDER BY e.joining_date DESC, e.id DESC`,
    employeeId ? [organizationId, employeeId] : [organizationId]
  );
  if (!emps.length) return [];
  const [docs] = await db.query(
    `SELECT id, employee_id, title, LOWER(document_type) AS document_type, file_url, created_at
     FROM documents WHERE organization_id = ? AND employee_id IN (?) AND (status IS NULL OR status <> 'deleted')
     ORDER BY created_at DESC`,
    [organizationId, emps.map(e => e.id)]
  );
  return emps.map(e => {
    const mine = docs.filter(d => d.employee_id === e.id);
    const items = REQUIRED_DOCS.filter(r => !r.onlyIf || r.onlyIf(e)).map(r => {
      const doc = mine.find(d => r.types?.includes(d.document_type));
      const done = Boolean((r.field && e[r.field]) || doc);
      return { key: r.key, label: r.label, done, file_url: doc?.file_url || (r.field ? e[r.field] : null) || null, document_id: doc?.id || null };
    });
    return {
      employee_id: e.id, name: `${e.first_name} ${e.last_name || ''}`.trim(), employee_code: e.employee_code,
      department_name: e.department_name, joining_date: e.joining_date, status: e.status,
      items, pending: items.filter(i => !i.done).length, total: items.length,
      other_documents: mine.filter(d => !REQUIRED_DOCS.some(r => r.types?.includes(d.document_type)))
        .map(d => ({ id: d.id, title: d.title, file_url: d.file_url, document_type: d.document_type }))
    };
  });
}

exports.checklistRows = checklistRows;

exports.getChecklist = async (req, res, next) => {
  try {
    const rows = await checklistRows(req.user.organization_id);
    res.json({
      success: true,
      data: rows,
      summary: { employees: rows.length, with_pending: rows.filter(r => r.pending).length, pending_items: rows.reduce((n, r) => n + r.pending, 0) }
    });
  } catch (err) { next(err); }
};

/** Politely asks an employee to upload the documents that are still missing. */
exports.remindPending = async (req, res, next) => {
  try {
    const [row] = await checklistRows(req.user.organization_id, req.params.employeeId);
    if (!row) return res.status(404).json({ success: false, message: 'Employee not found' });
    const missing = row.items.filter(i => !i.done).map(i => i.label);
    if (!missing.length) return res.json({ success: true, message: `${row.name} has submitted every document.` });
    await require('../services/notificationService').notifyEmployee(row.employee_id, {
      title: 'Documents pending for your employee file',
      message: `To complete your employee file, please upload the following: ${missing.join(', ')}. You can upload them from My Documents in the app. If you have already shared them with HR, please ignore this message.`,
      type: 'documents_pending',
      actionUrl: '/app/employee/documents'
    });
    res.json({ success: true, message: `Reminder sent to ${row.name} for ${missing.length} document(s).` });
  } catch (err) { next(err); }
};
