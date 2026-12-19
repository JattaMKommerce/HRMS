const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { config } = require('../config');

const RECORDINGS = () => path.join(config.storageDir, 'recordings');

const MIME_EXT = [
  [/^video\/webm/i, 'webm'],
  [/^video\/mp4/i, 'mp4'],
  [/^audio\/webm/i, 'weba'],
  [/^audio\/mp4/i, 'm4a'],
];
// Chrome/Edge/Firefox record WebM; Safari records MP4.
const ALLOWED_MIME = /^(video\/(webm|mp4)|audio\/(webm|mp4))(;\s*codecs=[\w.,\s"-]+)?$/i;

const extFor = (mime) => (MIME_EXT.find(([re]) => re.test(mime || '')) || [null, 'webm'])[1];

/** Relative to the storage folder, so the folder can move without touching the database. */
function recordingRelPath(interviewId, answerId, attempt, mime) {
  return path.posix.join('recordings', String(interviewId), `answer-${answerId}-a${attempt}.${extFor(mime)}`);
}

function absolute(relPath) {
  const abs = path.resolve(config.storageDir, relPath);
  if (!abs.startsWith(path.resolve(config.storageDir) + path.sep)) throw new Error('Path outside storage');
  return abs;
}

async function appendChunk(relPath, buffer) {
  const abs = absolute(relPath);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.appendFile(abs, buffer);
}

async function removeFile(relPath) {
  if (!relPath) return;
  await fsp.rm(absolute(relPath), { force: true });
}

async function removeInterviewFolder(interviewId) {
  await fsp.rm(path.join(RECORDINGS(), String(interviewId)), { recursive: true, force: true });
}

const exists = (relPath) => !!relPath && fs.existsSync(absolute(relPath));

module.exports = { ALLOWED_MIME, recordingRelPath, absolute, appendChunk, removeFile, removeInterviewFolder, exists };
