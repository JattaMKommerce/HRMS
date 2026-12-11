const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

// Ensure upload directories exist safely without blocking server boot
const { UPLOADS_DIR: uploadBase } = require('../config/paths');
['photos', 'documents', 'social'].forEach(subDir => {
  try {
    const dirPath = path.join(uploadBase, subDir);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch (err) {
    console.warn(`[UploadMiddleware] Warning: Could not create upload directory ${subDir}:`, err.message);
  }
});

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    let targetDir = uploadBase;
    if (file.fieldname === 'photo') {
      targetDir = path.join(uploadBase, 'photos');
    } else if (file.fieldname === 'document' || file.fieldname === 'resume') {
      targetDir = path.join(uploadBase, 'documents');
    } else if (file.fieldname === 'media') {
      targetDir = path.join(uploadBase, 'social');
    }

    // Guard: Ensure directory physically exists right before saving
    if (!fs.existsSync(targetDir)) {
      try {
        fs.mkdirSync(targetDir, { recursive: true });
      } catch (err) {
        console.error('[UploadMiddleware] Failed to create directory:', targetDir, err);
      }
    }
    cb(null, targetDir);
  },
  filename: function (req, file, cb) {
    cb(null, uuidv4() + safeExt(file));
  }
});

// Only these extensions are ever written to disk. Files are served from the app's own origin, so
// anything that a browser could run (.html, .svg, .js …) must never get through, whatever MIME the
// client claims.
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic', '.heif', '.jfif', '.avif'];
const DOC_EXTS = [...IMAGE_EXTS, '.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.xls', '.xlsx'];
const ALLOWED_EXTS = { photo: IMAGE_EXTS, media: IMAGE_EXTS, document: DOC_EXTS, resume: DOC_EXTS };

// Extension the file will be saved with (camera captures often have none: derive it from the MIME).
function safeExt(file) {
  let ext = path.extname(file.originalname || '').toLowerCase();
  if (!ext) {
    const mime = (file.mimetype || '').toLowerCase();
    if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
    else if (mime.includes('png')) ext = '.png';
    else if (mime.includes('webp')) ext = '.webp';
    else if (mime.includes('gif')) ext = '.gif';
    else if (mime.includes('heic')) ext = '.heic';
    else if (mime.includes('heif')) ext = '.heif';
    else if (mime.includes('pdf')) ext = '.pdf';
    else if (mime.startsWith('image/') || mime === 'application/octet-stream' || !mime) ext = '.jpg';
  }
  return ext;
}

const fileFilter = (req, file, cb) => {
  const allowed = ALLOWED_EXTS[file.fieldname];
  if (!allowed) return cb(new Error('Unexpected upload field.'), false);
  if (allowed.includes(safeExt(file))) return cb(null, true);
  const msg = allowed === IMAGE_EXTS
    ? 'Invalid image format. Use JPG, PNG, WEBP, GIF or HEIC.'
    : 'Invalid document format. Supported formats: PDF, JPG, PNG, WEBP, DOC, DOCX, XLS, XLSX, TXT.';
  cb(new Error(msg), false);
};

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: parseInt(process.env.MAX_UPLOAD_SIZE_BYTES, 10) || (50 * 1024 * 1024),
    files: 5
  },
  fileFilter: fileFilter
});

const uploadSocial = multer({
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 5
  },
  fileFilter: fileFilter
});

// Middleware helper that catches Multer errors and returns clean JSON error response
const handleSingleUpload = (fieldName) => {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        console.error(`[Upload Error on ${fieldName}]:`, err.message);
        return res.status(400).json({
          success: false,
          message: err.message || `Failed to upload ${fieldName}. Ensure the file is under 50MB and in a valid format.`
        });
      }
      next();
    });
  };
};

upload.social = uploadSocial;
upload.uploadSocial = uploadSocial;
upload.handleSingleUpload = handleSingleUpload;

module.exports = upload;
