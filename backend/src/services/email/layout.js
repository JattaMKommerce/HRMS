const { theme, BRAND_BLUE } = require('./themes');

/**
 * The one email design used by every email the HRMS sends: branded header line, an event poster
 * (see themes.js), structured content, a details card, buttons, and the company footer with the logo.
 * Table layout with inline styles so it renders the same in Gmail, Outlook, Apple Mail and phones.
 * Every value is escaped; pass { html } only for markup written in code (never user input).
 */

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = '#0B1736';
const BODY = '#334155';
const MUTED = '#64748B';
const LINE = '#E2E8F0';
const PAGE = '#EEF3F9';

const appUrl = () => (process.env.APP_URL || 'https://hrms.jattamkommerce.com').replace(/\/+$/, '');
const logoUrl = () => process.env.EMAIL_LOGO_URL || `${appUrl()}/email/jatta-logo.png`;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const html = (v) => (v && typeof v === 'object' && 'html' in v ? v.html : esc(v).replace(/\n/g, '<br>'));
const plain = (v) => (v && typeof v === 'object' && 'html' in v ? (v.text ?? String(v.html).replace(/<[^>]+>/g, '')) : String(v ?? ''));
const safeUrl = (u) => (/^(https?:|mailto:|tel:)/i.test(String(u || '')) ? String(u) : '#');

const DEFAULT_BRAND = {
  company: 'Jatta M Kommerce',
  team: 'HR Team',
  website: 'https://jattamkommerce.com',
  email: 'hr.jattamkommerce@gmail.com',
  address: ''
};

const REASONS = {
  employee: (b) => `You are receiving this because you work with ${b.company}.`,
  candidate: (b) => `You are receiving this because you applied for a role at ${b.company}.`,
  customer: (b) => `You are receiving this because you contacted ${b.company}.`,
  internal: () => 'Internal notification from JMK HRMS.',
  account: () => 'You are receiving this because someone tried to sign in to your JMK HRMS account.'
};

function button({ label, url }, color, { outline = false } = {}) {
  const bg = outline ? '#FFFFFF' : color;
  const fg = outline ? color : '#FFFFFF';
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;margin:4px 4px;"><tr>
    <td bgcolor="${bg}" style="border-radius:12px;background:${bg};${outline ? `border:1.5px solid ${color};` : ''}">
      <a href="${esc(safeUrl(url))}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:700;line-height:1.2;color:${fg};text-decoration:none;border-radius:12px;">${esc(label)}</a>
    </td></tr></table>`;
}

function poster(t, p) {
  const kicker = p.kicker ?? t.kicker;
  const headline = p.headline ?? t.headline;
  const emoji = p.emoji ?? t.emoji;
  const confetti = p.confetti ?? t.confetti;
  const pillBg = t.ink === '#FFFFFF' ? 'rgba(255,255,255,.22)' : 'rgba(11,23,54,.07)';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${t.bg}"
      style="width:100%;border-radius:18px;background-color:${t.bg};background-image:${t.grad};">
    <tr><td align="center" style="padding:26px 22px 30px;font-family:${FONT};">
      ${confetti ? `<div style="font-size:20px;line-height:1;letter-spacing:6px;margin:0 0 10px;">${esc(confetti)}</div>` : ''}
      <div style="font-size:52px;line-height:1.1;margin:0 0 12px;">${esc(emoji)}</div>
      <div style="display:inline-block;padding:5px 12px;border-radius:999px;background:${pillBg};color:${t.ink};font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;">${esc(kicker)}</div>
      <h1 class="poster-title" style="margin:14px 0 6px;font-family:${FONT};font-size:28px;line-height:1.25;font-weight:800;color:${t.ink};letter-spacing:-.3px;">${esc(headline)}</h1>
      ${p.sub ? `<p style="margin:0;font-size:15px;line-height:1.5;color:${t.sub};">${html(p.sub)}</p>` : ''}
    </td></tr>
  </table>`;
}

function detailsCard(details, accent) {
  if (!details || !details.rows || !details.rows.length) return '';
  const rows = details.rows.filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== '');
  if (!rows.length) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"
      style="width:100%;margin:22px 0 4px;border:1px solid ${LINE};border-left:4px solid ${accent};border-radius:12px;background:#F8FAFC;">
    ${details.title ? `<tr><td colspan="2" style="padding:14px 18px 4px;font-family:${FONT};font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">${esc(details.title)}</td></tr>` : ''}
    ${rows.map(([label, value, opt = {}], i) => `<tr>
      <td class="stack" width="38%" valign="top" style="padding:${i === 0 && !details.title ? 14 : 8}px 10px 8px 18px;font-family:${FONT};font-size:13px;color:${MUTED};">${esc(label)}</td>
      <td class="stack" valign="top" style="padding:${i === 0 && !details.title ? 14 : 8}px 18px 8px 10px;font-family:${opt.mono ? "'SFMono-Regular',Menlo,Consolas,monospace" : FONT};font-size:${opt.big ? 26 : 14}px;font-weight:${opt.big ? 800 : 650};letter-spacing:${opt.big ? '6px' : 'normal'};color:${INK};word-break:break-word;">
        ${opt.highlight ? `<span style="display:inline-block;padding:3px 9px;border-radius:6px;background:#FEF3C7;border:1px solid #FDE68A;color:#92400E;">${html(value)}</span>` : opt.link ? `<a href="${esc(safeUrl(opt.link))}" style="color:${accent};text-decoration:none;">${html(value)}</a>` : html(value)}
      </td></tr>`).join('')}
    <tr><td colspan="2" style="height:8px;line-height:8px;font-size:0;">&nbsp;</td></tr>
  </table>`;
}

function stepsBlock(steps, accent) {
  if (!steps || !steps.items || !steps.items.length) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:22px 0 0;">
    ${steps.title ? `<tr><td colspan="2" style="padding:0 0 8px;font-family:${FONT};font-size:15px;font-weight:800;color:${INK};">${esc(steps.title)}</td></tr>` : ''}
    ${steps.items.map((s, i) => `<tr>
      <td width="34" valign="top" style="padding:6px 0;"><div style="width:26px;height:26px;border-radius:13px;background:${accent};color:#fff;font-family:${FONT};font-size:13px;font-weight:800;line-height:26px;text-align:center;">${i + 1}</div></td>
      <td valign="top" style="padding:8px 0 6px;font-family:${FONT};font-size:14.5px;line-height:1.55;color:${BODY};">${html(s)}</td>
    </tr>`).join('')}
  </table>`;
}

function noteBlock(note) {
  if (!note || !note.text) return '';
  const tone = { warn: ['#FFFBEB', '#FDE68A', '#92400E'], ok: ['#ECFDF5', '#A7F3D0', '#065F46'], info: ['#EFF6FF', '#BFDBFE', '#1E3A8A'] }[note.tone || 'info'];
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:22px 0 0;">
    <tr><td style="padding:14px 16px;border-radius:12px;background:${tone[0]};border:1px solid ${tone[1]};font-family:${FONT};font-size:14px;line-height:1.55;color:${tone[2]};">${html(note.text)}</td></tr>
  </table>`;
}

/**
 * Build an email. Returns { html, text }.
 * opts: { event, title, preheader, poster: { headline, sub, kicker, emoji, confetti }, greeting,
 *         paragraphs: [], details: { title, rows: [[label, value, { mono, highlight, big, link }]] },
 *         cta: { label, url }, secondary: [{ label, url }], steps: { title, items: [] },
 *         note: { tone: 'info'|'warn'|'ok', text }, after: [], signoff, audience, brand }
 */
function renderEmail(opts = {}) {
  const t = theme(opts.event);
  const accent = t.accent || BRAND_BLUE;
  const brand = { ...DEFAULT_BRAND, ...(opts.brand || {}) };
  const p = opts.poster || {};
  const headline = p.headline ?? t.headline;
  const paragraphs = (opts.paragraphs || []).filter(x => x !== null && x !== undefined && x !== '');
  const after = (opts.after || []).filter(Boolean);
  const signoff = opts.signoff ?? `Warm regards,\n${brand.team}, ${brand.company}`;
  const reason = (REASONS[opts.audience] || REASONS.employee)(brand);
  const website = brand.website ? brand.website.replace(/\/+$/, '') : '';
  const websiteLabel = website.replace(/^https?:\/\//, '');
  const P = (x) => `<p style="margin:0 0 14px;font-family:${FONT};font-size:15.5px;line-height:1.65;color:${BODY};">${html(x)}</p>`;

  const buttons = [
    opts.cta ? button(opts.cta, accent) : '',
    ...(opts.secondary || []).map(s => button(s, accent, { outline: true }))
  ].filter(Boolean).join('');

  const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(opts.title || headline)}</title>
<style>
  body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
  img{border:0;outline:none;text-decoration:none;}
  a{color:${accent};}
  @media only screen and (max-width:620px){
    .container{width:100% !important;table-layout:fixed !important;}
    .px{padding-left:20px !important;padding-right:20px !important;}
    .poster-title{font-size:24px !important;}
    .stack{display:block !important;width:100% !important;box-sizing:border-box !important;padding-left:18px !important;padding-right:18px !important;}
    .stack + .stack{padding-top:0 !important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${esc(opts.preheader || p.sub || headline)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${PAGE}" style="width:100%;background:${PAGE};">
<tr><td align="center" style="padding:26px 12px 10px;">
  <table role="presentation" class="container" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;">
    <tr><td style="padding:0 6px 12px;font-family:${FONT};font-size:13px;color:${MUTED};">
      <span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:${BRAND_BLUE};margin-right:7px;vertical-align:1px;"></span><strong style="color:${INK};">${esc(brand.company)}</strong> &nbsp;·&nbsp; ${esc(t.kicker)}
    </td></tr>
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${LINE};border-radius:22px;overflow:hidden;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        <tr><td height="5" bgcolor="${accent}" style="height:5px;line-height:5px;font-size:0;background:${accent};background-image:linear-gradient(90deg,${BRAND_BLUE},${accent});">&nbsp;</td></tr>
        <tr><td class="px" style="padding:26px 32px 0;">${poster(t, p)}</td></tr>
        <tr><td class="px" style="padding:26px 32px 30px;word-break:break-word;overflow-wrap:anywhere;">
          ${opts.greeting ? `<p style="margin:0 0 14px;font-family:${FONT};font-size:17px;font-weight:700;color:${INK};">${esc(opts.greeting)}</p>` : ''}
          ${paragraphs.map(P).join('')}
          ${detailsCard(opts.details, accent)}
          ${stepsBlock(opts.steps, accent)}
          ${buttons ? `<div style="text-align:center;margin:26px 0 6px;">${buttons}</div>` : ''}
          ${noteBlock(opts.note)}
          ${after.length ? `<div style="margin-top:22px;">${after.map(P).join('')}</div>` : ''}
          ${signoff ? `<p style="margin:24px 0 0;font-family:${FONT};font-size:15px;line-height:1.6;color:${BODY};">${html(signoff)}</p>` : ''}
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:30px 16px 10px;font-family:${FONT};word-break:break-word;">
      <a href="${esc(website || appUrl())}" target="_blank" style="text-decoration:none;"><img src="${esc(logoUrl())}" width="132" height="38" alt="${esc(brand.company)}" style="display:block;margin:0 auto 12px;width:132px;height:auto;border:0;"></a>
      <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:${INK};">${esc(brand.company)}</p>
      ${brand.address ? `<p style="margin:0 0 4px;font-size:12.5px;line-height:1.5;color:${MUTED};">${esc(brand.address)}</p>` : ''}
      <p style="margin:0 0 12px;font-size:12.5px;color:${MUTED};">
        ${website ? `<a href="${esc(website)}" style="color:${MUTED};text-decoration:underline;">${esc(websiteLabel)}</a> &nbsp;·&nbsp; ` : ''}<a href="mailto:${esc(brand.email)}" style="color:${MUTED};text-decoration:underline;">${esc(brand.email)}</a>
      </p>
      <p style="margin:0;font-size:11.5px;line-height:1.5;color:#94A3B8;">${esc(reason)}<br>Sent with JMK HRMS · © ${new Date().getFullYear()} ${esc(brand.company)}</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  // Plain-text version (shown by mail apps that do not display HTML, and used by spam filters).
  const lines = [];
  lines.push(`${t.emoji} ${headline}`);
  if (p.sub) lines.push(plain(p.sub));
  lines.push('');
  if (opts.greeting) lines.push(opts.greeting, '');
  for (const x of paragraphs) lines.push(plain(x), '');
  if (opts.details && opts.details.rows) {
    const rows = opts.details.rows.filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== '');
    if (rows.length) {
      if (opts.details.title) lines.push(opts.details.title.toUpperCase());
      for (const [k, v] of rows) lines.push(`• ${k}: ${plain(v)}`);
      lines.push('');
    }
  }
  if (opts.steps && opts.steps.items && opts.steps.items.length) {
    if (opts.steps.title) lines.push(opts.steps.title);
    opts.steps.items.forEach((s, i) => lines.push(`${i + 1}. ${plain(s)}`));
    lines.push('');
  }
  if (opts.cta) lines.push(`${opts.cta.label}: ${opts.cta.url}`);
  for (const s of opts.secondary || []) lines.push(`${s.label}: ${s.url}`);
  if (opts.cta || (opts.secondary || []).length) lines.push('');
  if (opts.note && opts.note.text) lines.push(plain(opts.note.text), '');
  for (const x of after) lines.push(plain(x), '');
  if (signoff) lines.push(plain(signoff), '');
  lines.push('—', brand.company, ...(brand.address ? [brand.address] : []), [websiteLabel, brand.email].filter(Boolean).join(' · '), reason);

  return { html: htmlDoc, text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n' };
}

module.exports = { renderEmail, esc, appUrl, logoUrl, DEFAULT_BRAND };
