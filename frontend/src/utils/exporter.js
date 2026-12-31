import { formatDateTime, formatDay } from './dateTime';
/**
 * Download any table as Excel, CSV, PDF or JPG without leaving the HRMS.
 * Libraries load only when a download is requested. Inside the Android/iOS app the file is
 * saved to the app's storage and opened in the share sheet (Save to Files, WhatsApp, Drive, email...).
 *
 * columns: [{ key, label, format?: (value, row) => string, value?: (row) => any }]
 */
import { Capacitor } from '@capacitor/core';

export const EXPORT_FORMATS = [
  { id: 'xlsx', label: 'Excel (.xlsx)' },
  { id: 'csv', label: 'CSV' },
  { id: 'pdf', label: 'PDF' },
  { id: 'jpg', label: 'Image (JPG)' }
];

const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  pdf: 'application/pdf',
  jpg: 'image/jpeg'
};
const JPG_MAX_ROWS = 400;

const rawValue = (col, row) => (col.value ? col.value(row) : row?.[col.key]);
const textValue = (col, row) => {
  const v = rawValue(col, row);
  if (col.format) return String(col.format(v, row) ?? '');
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return formatDay(v);
  return String(v);
};

export const safeFileName = (name) =>
  String(name || 'report').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(0, 80) || 'report';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** Save a Blob: browser download, or app storage + share sheet on phones. */
export async function saveBlob(blob, fileName) {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share')
    ]);
    const data = await blobToBase64(blob);
    const written = await Filesystem.writeFile({ path: `exports/${fileName}`, data, directory: Directory.Cache, recursive: true });
    await Share.share({ title: fileName, url: written.uri, dialogTitle: 'Save or share' }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function toCsv(columns, rows) {
  const esc = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  // Cells a spreadsheet would run as a formula are neutralised.
  const safe = (s) => (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s);
  const lines = [columns.map(c => esc(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map(c => esc(safe(textValue(c, row)))).join(','));
  return new Blob(['﻿' + lines.join('\r\n')], { type: MIME.csv });
}

async function toXlsx(columns, rows, title) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const header = columns.map(c => ({ value: c.label, fontWeight: 'bold', backgroundColor: '#E2E8F0' }));
  const body = rows.map(row => columns.map(c => {
    const v = rawValue(c, row);
    if (!c.format && typeof v === 'number' && Number.isFinite(v)) return { value: v, type: Number };
    if (!c.format && c.numeric && v !== null && v !== '' && Number.isFinite(Number(v))) return { value: Number(v), type: Number };
    return { value: textValue(c, row), type: String };
  }));
  const widths = columns.map((c, i) => ({
    width: Math.min(45, Math.max(10, c.label.length + 2, ...body.slice(0, 200).map(r => String(r[i].value ?? '').length + 2)))
  }));
  return writeXlsxFile([header, ...body], {
    columns: widths,
    stickyRowsCount: 1,
    sheet: String(title || 'Report').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)
  }).toBlob();
}

async function toPdf(columns, rows, title, subtitle) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  // jsPDF's built-in fonts have no ₹ glyph.
  const pdfText = (s) => String(s).replace(/₹\s?/g, 'Rs ');
  doc.setFontSize(15);
  doc.text(pdfText(title || 'Report'), 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(pdfText(`${subtitle ? `${subtitle} · ` : ''}Generated ${formatDateTime(new Date())} · ${rows.length} rows`), 40, 56);
  autoTable(doc, {
    startY: 68,
    head: [columns.map(c => c.label)],
    body: rows.map(row => columns.map(c => pdfText(textValue(c, row)))),
    styles: { fontSize: 8, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
    didDrawPage: () => {
      const page = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text(`JMK HRMS · page ${page}`, doc.internal.pageSize.getWidth() - 40, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
    }
  });
  return doc.output('blob');
}

function toJpg(columns, rows, title, subtitle) {
  const shown = rows.slice(0, JPG_MAX_ROWS);
  const scale = 2;
  const pad = 12;
  const rowH = 30;
  const family = 'Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
  const font = `13px ${family}`;
  const bold = `600 13px ${family}`;
  const measure = document.createElement('canvas').getContext('2d');
  const cells = shown.map(row => columns.map(c => textValue(c, row)));
  const widths = columns.map((c, i) => {
    measure.font = bold;
    let w = measure.measureText(c.label).width;
    measure.font = font;
    for (const r of cells) w = Math.max(w, measure.measureText(r[i]).width);
    return Math.min(260, Math.ceil(w) + pad * 2);
  });
  const width = Math.max(480, widths.reduce((a, b) => a + b, 0) + 40);
  const headerH = 76;
  const footer = rows.length > shown.length ? 28 : 12;
  const height = headerH + rowH * (shown.length + 1) + footer + 20;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 18px ${family}`;
  ctx.fillText(title || 'Report', 20, 34);
  ctx.fillStyle = '#64748b';
  ctx.font = `12px ${family}`;
  ctx.fillText(`${subtitle ? `${subtitle} · ` : ''}Generated ${formatDateTime(new Date())} · ${rows.length} rows`, 20, 56);

  const clip = (text, w) => {
    if (ctx.measureText(text).width <= w) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > w) t = t.slice(0, -1);
    return `${t}…`;
  };
  let y = headerH;
  const drawRow = (values, isHeader, stripe) => {
    ctx.fillStyle = isHeader ? '#0f172a' : stripe ? '#f8fafc' : '#ffffff';
    ctx.fillRect(20, y, width - 40, rowH);
    ctx.font = isHeader ? bold : font;
    ctx.fillStyle = isHeader ? '#ffffff' : '#1e293b';
    let x = 20;
    values.forEach((v, i) => {
      ctx.fillText(clip(v, widths[i] - pad * 2), x + pad, y + 19);
      x += widths[i];
    });
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(20, y + rowH);
    ctx.lineTo(width - 20, y + rowH);
    ctx.stroke();
    y += rowH;
  };
  drawRow(columns.map(c => c.label), true, false);
  cells.forEach((r, i) => drawRow(r, false, i % 2 === 1));
  if (rows.length > shown.length) {
    ctx.fillStyle = '#b45309';
    ctx.font = font;
    ctx.fillText(`Showing the first ${shown.length} of ${rows.length} rows. Download PDF or Excel for everything.`, 20, y + 20);
  }
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
}

/** Build the file and save it. Returns the file name. */
export async function exportRows({ format, fileName, title, subtitle, columns, rows }) {
  if (!rows?.length) throw new Error('There is nothing to download yet.');
  const cols = columns.filter(c => c && c.label);
  let blob;
  if (format === 'csv') blob = toCsv(cols, rows);
  else if (format === 'xlsx') blob = await toXlsx(cols, rows, title);
  else if (format === 'pdf') blob = await toPdf(cols, rows, title, subtitle);
  else if (format === 'jpg') blob = await toJpg(cols, rows, title, subtitle);
  else throw new Error(`Unknown format ${format}`);
  const name = `${safeFileName(fileName || title)}.${format}`;
  await saveBlob(new Blob([blob], { type: MIME[format] }), name);
  return name;
}
