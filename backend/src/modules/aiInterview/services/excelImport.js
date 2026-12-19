const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const { fail, normalizeEmail, normalizePhone, clip } = require('../lib/util');

/**
 * Reads a candidate sheet (the Apna Jobs export, or any .xlsx/.csv with a header row) into
 * { headers, rows } and guesses which column holds the name, email and phone. The admin confirms
 * or changes that guess before anything is created, so a change in Apna's format doesn't break it.
 */

const FIELDS = ['name', 'first_name', 'last_name', 'email', 'phone', 'external_ref', 'applied_role', 'location', 'current_role', 'current_company', 'experience', 'matched'];

/** Optional columns that fill the candidate's HRMS Recruitment details (only where they are still empty). */
const PROFILE_FIELDS = ['applied_role', 'location', 'current_role', 'current_company', 'experience'];

const GUESS = {
  email: [/^e-?mail(\s*(id|address))?$/i, /e-?mail/i],
  phone: [/^(phone|mobile|contact)(\s*(no\.?|number))?$/i, /mobile|phone|contact\s*(no|number)|whatsapp/i],
  first_name: [/^first\s*name$/i],
  last_name: [/^(last|sur)\s*name$/i],
  name: [/^(candidate|applicant|full)?\s*name$/i, /^candidate$/i, /name/i],
  external_ref: [/^(candidate|applicant|application)\s*id$/i, /^id$/i],
  // Apna export: "Job Applied", "Candidate city", "Current Job title", "Current Company", "Experience".
  applied_role: [/^job\s*applied(\s*for)?$/i, /^(applied\s*(for|role|job|position)|position\s*applied(\s*for)?)$/i],
  location: [/^candidate\s*city$/i, /^(current\s*)?(city|location)$/i],
  current_role: [/^current\s*(job(\s*title)?|designation|role|title|position)/i],
  current_company: [/^current\s*(company|employer|organi[sz]ation)/i],
  experience: [/^(total\s*)?(work\s*)?experience(\s*\(?(years|yrs)\)?)?$/i],
  // Apna's "Matched Candidate" column: rows that say "Not matched" are left out.
  matched: [/^matched(\s*candidates?)?$/i],
};
const NOT_MATCHED = /\bnot\b|\bun-?matched\b|^no$|^false$/i;

/** Apna writes "Not Available" in empty cells. */
const BLANK = /^(not\s*available|n\/?a|na|none|nil|-+|—)$/i;
const blankToEmpty = (v) => (BLANK.test(String(v || '').trim()) ? '' : String(v || '').trim());

/** "1yr 7mos" -> 1.6, "5yrs 3mos" -> 5.3, "8 months" -> 0.7, "Fresher" -> 0, "3" -> 3; null when unclear. */
function parseExperience(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return null;
  if (/fresher|no\s*experience/.test(t)) return 0;
  const y = /(\d+(?:\.\d+)?)\s*(?:y|yr|yrs|year|years)\b/.exec(t);
  const m = /(\d+)\s*(?:m|mo|mos|month|months)\b/.exec(t);
  if (y || m) return Math.round(((y ? Number(y[1]) : 0) + (m ? Number(m[1]) / 12 : 0)) * 10) / 10;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

function cellText(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((r) => r.text).join('');
    if (value.text != null) return String(value.text); // hyperlink cells (mailto: links)
    if (value.result != null) return cellText(value.result); // formula cells
    if (value.error) return '';
    return '';
  }
  if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) >= 1e9) return value.toFixed(0); // phone numbers stored as numbers
  return String(value);
}

async function loadWorkbook(buffer, filename = '') {
  const wb = new ExcelJS.Workbook();
  if (buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw fail(400, 'This is an old-format Excel file (.xls). Open it in Excel and save it as .xlsx, then upload it again.');
  }
  const isZip = buffer.subarray(0, 2).equals(Buffer.from('PK')); // .xlsx files are zip archives
  const isCsv = !isZip || /\.csv$/i.test(filename);
  try {
    if (isCsv) await wb.csv.read(Readable.from(buffer));
    else await wb.xlsx.load(buffer);
  } catch {
    throw fail(400, 'This file could not be read. Please upload the .xlsx or .csv file exported from Apna, without changes to its format.');
  }
  return wb;
}

/** First sheet with data; header = the first row in the top 15 that has at least two filled cells. */
async function readSheet(buffer, filename) {
  const wb = await loadWorkbook(buffer, filename);
  const sheet = wb.worksheets.find((ws) => ws.actualRowCount > 0);
  if (!sheet) throw fail(400, 'The file is empty.');

  const grid = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = [];
    for (let c = 1; c <= sheet.columnCount; c++) values.push(cellText(row.getCell(c).value).trim());
    grid.push(values);
  });

  const headerIdx = grid.slice(0, 15).findIndex((r) => r.filter(Boolean).length >= 2);
  if (headerIdx < 0) throw fail(400, 'No header row found. The first rows of the sheet should name the columns (Name, Email, Phone...).');

  const rawHeaders = grid[headerIdx];
  let lastCol = rawHeaders.length;
  while (lastCol > 0 && !rawHeaders[lastCol - 1] && !grid.some((r) => r[lastCol - 1])) lastCol--;
  const seen = new Map();
  const headers = rawHeaders.slice(0, lastCol).map((h, i) => {
    const base = h || `Column ${i + 1}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });

  const rows = grid
    .slice(headerIdx + 1)
    .map((r) => r.slice(0, lastCol))
    .filter((r) => r.some(Boolean));

  return { sheetName: sheet.name, headers, rows, headerRowNumber: headerIdx + 1 };
}

function guessMapping(headers) {
  const mapping = {};
  const used = new Set();
  for (const field of ['email', 'phone', 'first_name', 'last_name', 'name', 'external_ref', ...PROFILE_FIELDS, 'matched']) {
    for (const re of GUESS[field]) {
      const idx = headers.findIndex((h, i) => !used.has(i) && re.test(h.trim()));
      if (idx >= 0) {
        mapping[field] = headers[idx];
        used.add(idx);
        break;
      }
    }
  }
  if (mapping.name && (mapping.first_name || mapping.last_name)) {
    delete mapping.first_name;
    delete mapping.last_name;
  }
  return mapping;
}

function validateMapping(mapping, headers) {
  if (!mapping || typeof mapping !== 'object') throw fail(400, 'Choose which columns hold the name and email.');
  const clean = {};
  for (const field of FIELDS) {
    const h = mapping[field];
    if (h == null || h === '') continue;
    if (!headers.includes(h)) throw fail(400, `Column "${h}" is not in the file.`);
    clean[field] = h;
  }
  if (!clean.email) throw fail(400, 'Choose the column that holds the email address.');
  if (!clean.name && !clean.first_name) throw fail(400, 'Choose the column that holds the candidate name.');
  return clean;
}

/** Turns sheet rows into candidate records, with a reason for every row that can't be used. */
function toCandidates({ headers, rows, headerRowNumber }, mapping) {
  const col = Object.fromEntries(Object.entries(mapping).map(([f, h]) => [f, headers.indexOf(h)]));
  const mappedCols = new Set(Object.values(col));
  const seenEmails = new Set();
  const valid = [];
  const skipped = [];

  rows.forEach((r, i) => {
    const rowNumber = headerRowNumber + 1 + i;
    const get = (f) => (col[f] == null ? '' : blankToEmpty(r[col[f]]));
    const name = clip(get('name') || [get('first_name'), get('last_name')].filter(Boolean).join(' '), 200);
    const rawEmail = get('email');
    const email = normalizeEmail(rawEmail);
    const phone = normalizePhone(get('phone'));

    if (NOT_MATCHED.test(get('matched'))) return skipped.push({ row: rowNumber, name: name || null, email: rawEmail || null, reason: `Not a matched candidate ("${get('matched')}")` });
    if (!name) return skipped.push({ row: rowNumber, email: rawEmail || null, reason: 'No name' });
    if (!email) {
      return skipped.push({ row: rowNumber, name, phone, reason: rawEmail ? `Email "${rawEmail}" is not valid` : 'No email address' });
    }
    if (seenEmails.has(email)) return skipped.push({ row: rowNumber, name, email, reason: 'Same email appears earlier in the file' });
    seenEmails.add(email);

    const extra = {};
    headers.forEach((h, idx) => {
      const v = blankToEmpty(r[idx]);
      if (!mappedCols.has(idx) && v) extra[h] = v.slice(0, 500);
    });
    const profile = {
      applied_role: clip(get('applied_role'), 200),
      location: clip(get('location'), 150),
      current_role: clip(get('current_role'), 200),
      current_company: clip(get('current_company'), 200),
      experience_years: parseExperience(get('experience')),
    };
    valid.push({ row: rowNumber, name, email, phone: clip(phone, 40), external_ref: clip(get('external_ref'), 120), profile, extra });
  });

  return { valid, skipped };
}

module.exports = { FIELDS, readSheet, guessMapping, validateMapping, toCandidates, parseExperience };
