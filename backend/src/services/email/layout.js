const { theme } = require('./themes');

/**
 * The one email design used by every email the HRMS sends.
 *
 *   logo header → hero (kicker, serif headline, greeting, illustration) → message → details as
 *   icon tiles → main button → steps / notes → closing banner → sign-off → footer with the logo,
 *   tagline and contact icons.
 *
 * Table layout with inline styles so it renders the same in Gmail, Outlook, Apple Mail and phones.
 * Images (logo, icons, illustrations) are PNGs served from the HRMS site under /email/, made by
 * scripts/build-email-assets.js. Every value is escaped; pass { html } only for markup written in
 * code (never user input).
 */

const SANS = "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "'Lora',Georgia,'Times New Roman',serif";
const BODY = '#3B4256';
const MUTED = '#6B7287';
const PAGE = '#F5F4F8';

const appUrl = () => (process.env.APP_URL || 'https://hrms.jattamkommerce.com').replace(/\/+$/, '');
const assetBase = () => (process.env.EMAIL_ASSET_URL || `${appUrl()}/email`).replace(/\/+$/, '');
// Bump when the images change: mail apps (Gmail's image proxy) cache images by URL.
const ASSET_VERSION = '2';
const logoUrl = () => process.env.EMAIL_LOGO_URL || `${assetBase()}/jatta-logo.png?v=${ASSET_VERSION}`;
const iconUrl = (family, name) => `${assetBase()}/icons/${family}/${name}.png?v=${ASSET_VERSION}`;
const heroUrl = (key) => `${assetBase()}/hero/${key}.png?v=${ASSET_VERSION}`;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const html = (v) => (v && typeof v === 'object' && 'html' in v ? v.html : esc(v).replace(/\n/g, '<br>'));
const plain = (v) => (v && typeof v === 'object' && 'html' in v ? (v.text ?? String(v.html).replace(/<[^>]+>/g, '')) : String(v ?? ''));
const safeUrl = (u) => (/^(https?:|mailto:|tel:)/i.test(String(u || '')) ? String(u) : '#');

const DEFAULT_BRAND = {
  company: 'Jatta M Kommerce',
  legalName: 'Jatta M Kommerce Pvt. Ltd.',
  tagline: 'AI Technology Company & SaaS Platforms',
  team: 'HR Team',
  website: 'https://jattamkommerce.com',
  email: 'hr.jattamkommerce@gmail.com',
  address: 'Regus, Unit 2201A, 22nd Floor, World Trade Center, Brigade Gateway, Malleswaram (W), Bangalore 560055'
};

const REASONS = {
  employee: (b) => `You are receiving this because you work with ${b.company}.`,
  candidate: (b) => `You are receiving this because you applied for a role at ${b.company}.`,
  customer: (b) => `You are receiving this because you contacted ${b.company}.`,
  internal: () => 'Internal notification from JMK HRMS.',
  account: () => 'You are receiving this because someone tried to sign in to your JMK HRMS account.'
};

/** Detail label → icon. First match wins, so the specific rules come first. */
const LABEL_ICONS = [
  [/password|sign-in code|otp/i, 'key-round'],
  [/e-?mail|login|sent from/i, 'mail'],
  [/employee id|reference|\bid\b|code/i, 'id-card'],
  [/portal|website|url/i, 'globe'],
  [/link|resume|portfolio|linkedin/i, 'link'],
  [/joining|joined|date|day|when|from|until|last working/i, 'calendar'],
  [/time|slot|valid/i, 'clock'],
  [/depart/i, 'layers'],
  [/designation|role|position|job/i, 'briefcase'],
  [/manager|reporting|interviewer/i, 'user-round'],
  [/type|mode/i, 'video'],
  [/where|location|address|city/i, 'map-pin'],
  [/milestone|rating|score/i, 'trophy'],
  [/pay|salary|amount|ctc|expected/i, 'indian-rupee'],
  [/stage|status|priority/i, 'flag'],
  [/phone|mobile/i, 'smartphone'],
  [/company|organi|segment|industry|team size/i, 'building-2'],
  [/notice/i, 'hourglass'],
  [/message|note|summary|cover|interest|next action/i, 'file-text'],
  [/name|employee|candidate/i, 'user']
];
const iconFor = (label) => (LABEL_ICONS.find(([re]) => re.test(String(label))) || [null, 'hash'])[1];

/** Every icon the layout can ask for (the asset script renders these for each colour family). */
const ICON_NAMES = [...new Set([
  ...LABEL_ICONS.map(r => r[1]), 'hash', 'clipboard-check', 'list-checks', 'globe', 'mail',
  ...Object.values(require('./themes').THEMES).map(x => x.banner && x.banner.icon).filter(Boolean)
])];

const img = (src, size, alt = '') =>
  `<img src="${esc(src)}" width="${size}" height="${size}" alt="${esc(alt)}" style="display:block;width:${size}px;height:${size}px;border:0;">`;

function chip(t, icon, size = 44, iconSize = 22) {
  const pad = Math.round((size - iconSize) / 2);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="${size}" height="${size}" bgcolor="${t.soft}" align="center" valign="middle"
    style="width:${size}px;height:${size}px;padding:${pad}px;border-radius:${Math.round(size * 0.3)}px;background:${t.soft};box-sizing:border-box;">${img(iconUrl(t.family, icon), iconSize)}</td></tr></table>`;
}

function button({ label, url }, t, { outline = false, arrow = true } = {}) {
  const bg = outline ? '#FFFFFF' : t.accent;
  const fg = outline ? t.accent : '#FFFFFF';
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="display:inline-table;margin:5px;"><tr>
    <td bgcolor="${bg}" align="center" style="border-radius:14px;background:${bg};${outline ? `border:1.5px solid ${t.line};` : ''}">
      <a href="${esc(safeUrl(url))}" target="_blank" style="display:inline-block;padding:${outline ? '12px 24px' : '17px 40px'};font-family:${SANS};font-size:${outline ? 14.5 : 17}px;font-weight:650;line-height:1.2;color:${fg};text-decoration:none;border-radius:14px;white-space:nowrap;" class="btn">${esc(label)}${arrow && !outline ? ' &nbsp;&rarr;' : ''}</a>
    </td></tr></table>`;
}

function hero(t, key, p, greeting) {
  const kicker = p.kicker ?? t.kicker;
  const headline = p.headline ?? t.headline;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${t.tint}"
      style="width:100%;background-color:${t.tint};background-image:${t.grad};">
    <tr><td style="padding:0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" dir="rtl" style="width:100%;">
        <tr>
          <td class="hero-art" dir="ltr" width="220" align="center" valign="middle" style="width:220px;padding:28px 26px 28px 0;">
            <img src="${esc(heroUrl(key))}" width="200" height="200" alt="" style="display:block;width:200px;height:200px;border:0;margin:0 auto;">
          </td>
          <td class="hero-text" dir="ltr" align="left" valign="middle" style="padding:40px 10px 40px 40px;text-align:left;">
            <p style="margin:0 0 14px;font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:${t.accent};">${esc(kicker)}</p>
            <h1 class="hero-title" style="margin:0;font-family:${SERIF};font-size:38px;line-height:1.15;font-weight:600;color:${t.ink};letter-spacing:-.3px;">${esc(headline)}</h1>
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 18px;"><tr><td width="56" height="3" bgcolor="${t.accent}" style="width:56px;height:3px;line-height:3px;font-size:0;border-radius:2px;background:${t.accent};">&nbsp;</td></tr></table>
            ${greeting ? `<p style="margin:0 0 6px;font-family:${SERIF};font-size:22px;font-weight:700;color:${t.ink};">${esc(greeting)}</p>` : ''}
            ${p.sub ? `<p style="margin:0;font-family:${SANS};font-size:15px;line-height:1.6;color:${BODY};">${html(p.sub)}</p>` : ''}
          </td>
        </tr>
      </table>
    </td></tr>
  </table>`;
}

function tile(t, [label, value, opt = {}]) {
  let v;
  if (opt.big) v = `<span style="font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${t.ink};">${html(value)}</span>`;
  else if (opt.highlight) v = `<span style="display:inline-block;padding:4px 10px;border-radius:8px;background:${t.soft};border:1px solid ${t.line};color:${t.ink};font-family:${opt.mono ? "'SFMono-Regular',Menlo,Consolas,monospace" : SERIF};">${html(value)}</span>`;
  else if (opt.link) v = `<a href="${esc(safeUrl(opt.link))}" target="_blank" style="color:${t.accent};text-decoration:none;">${html(value)}</a>`;
  else v = html(value);
  const valueFont = opt.mono && !opt.highlight ? "'SFMono-Regular',Menlo,Consolas,monospace" : SERIF;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FFFFFF"
      style="width:100%;background:#FFFFFF;border:1px solid ${t.line};border-radius:16px;">
    <tr>
      <td width="64" valign="middle" style="width:64px;padding:14px 0 14px 16px;">${chip(t, opt.icon || iconFor(label))}</td>
      <td valign="middle" style="padding:14px 16px 14px 14px;word-break:break-word;overflow-wrap:anywhere;">
        <p style="margin:0 0 3px;font-family:${SANS};font-size:13px;color:${MUTED};">${esc(label)}</p>
        <p style="margin:0;font-family:${valueFont};font-size:${opt.big ? 30 : 17}px;line-height:1.35;font-weight:700;color:${t.ink};">${v}</p>
      </td>
    </tr>
  </table>`;
}

function detailsPanel(details, t) {
  if (!details || !details.rows) return '';
  const rows = details.rows.filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== '');
  if (!rows.length) return '';
  // Two tiles per line; long values, links and codes take a whole line.
  const wide = ([l, v, o = {}]) => /e-?mail/i.test(l) || o.full || o.big || o.link || plain(v).length > (o.highlight ? 16 : 26);
  const lines = [];
  for (let i = 0; i < rows.length; i++) {
    if (wide(rows[i]) || i === rows.length - 1 || wide(rows[i + 1])) lines.push([rows[i]]);
    else { lines.push([rows[i], rows[i + 1]]); i++; }
  }
  const title = details.title || 'Details';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${t.tint}"
      style="width:100%;margin:26px 0 6px;background:${t.tint};border-radius:22px;">
    <tr><td style="padding:20px 20px 8px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
        <td valign="middle" style="padding-right:12px;">${chip({ ...t, soft: '#FFFFFF' }, details.icon || 'clipboard-check', 38, 18)}</td>
        <td valign="middle" style="font-family:${SERIF};font-size:13.5px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:${t.ink};">${esc(title)}</td>
      </tr></table>
    </td></tr>
    ${lines.map(line => `<tr><td style="padding:6px 20px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;"><tr>
        ${line.length === 1
          ? `<td class="tile" valign="top">${tile(t, line[0])}</td>`
          : `<td class="tile" width="50%" valign="top" style="width:50%;padding-right:6px;">${tile(t, line[0])}</td><td class="tile tile2" width="50%" valign="top" style="width:50%;padding-left:6px;">${tile(t, line[1])}</td>`}
      </tr></table>
    </td></tr>`).join('')}
    <tr><td style="height:14px;line-height:14px;font-size:0;">&nbsp;</td></tr>
  </table>`;
}

function stepsPanel(steps, t) {
  if (!steps || !steps.items || !steps.items.length) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:26px 0 0;border:1px solid ${t.line};border-radius:20px;">
    <tr><td style="padding:20px 22px 6px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
        <td valign="middle" style="padding-right:12px;">${chip(t, 'list-checks', 38, 18)}</td>
        <td valign="middle" style="font-family:${SERIF};font-size:18px;font-weight:700;color:${t.ink};">${esc(steps.title || 'Next steps')}</td>
      </tr></table>
    </td></tr>
    ${steps.items.map((s, i) => `<tr><td style="padding:8px 22px ${i === steps.items.length - 1 ? 20 : 8}px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
        <td width="40" valign="top" style="width:40px;"><div style="width:28px;height:28px;border-radius:14px;background:${t.accent};color:#FFFFFF;font-family:${SANS};font-size:13px;font-weight:700;line-height:28px;text-align:center;">${i + 1}</div></td>
        <td valign="top" style="padding-top:4px;font-family:${SANS};font-size:14.5px;line-height:1.6;color:${BODY};">${html(s)}</td>
      </tr></table>
    </td></tr>`).join('')}
  </table>`;
}

function notePanel(note) {
  if (!note || !note.text) return '';
  const tone = { warn: ['#FAF8F3', '#ECE6D8', '#5C4A26'], ok: ['#F5F8F6', '#E1E9E4', '#2F4A3C'], info: ['#F6F6FA', '#E6E4EF', '#36345A'] }[note.tone || 'info'] || ['#F6F6FA', '#E6E4EF', '#36345A'];
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:22px 0 0;">
    <tr><td style="padding:15px 18px;border-radius:14px;background:${tone[0]};border:1px solid ${tone[1]};font-family:${SANS};font-size:14px;line-height:1.6;color:${tone[2]};word-break:break-word;overflow-wrap:anywhere;">${html(note.text)}</td></tr>
  </table>`;
}

function bannerPanel(b, t) {
  if (!b || !b.title) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${t.tint}"
      style="width:100%;margin:28px 0 0;background-color:${t.tint};background-image:${t.grad};border-radius:20px;">
    <tr>
      <td width="72" valign="middle" align="center" style="width:72px;padding:20px 0 20px 22px;">${img(iconUrl(t.family, b.icon || 'sparkles'), 34)}</td>
      <td width="1" style="width:1px;padding:22px 0;"><div style="width:1px;height:44px;background:${t.line};"></div></td>
      <td valign="middle" style="padding:18px 22px;">
        <p style="margin:0 0 4px;font-family:${SERIF};font-size:19px;font-weight:700;color:${t.ink};">${esc(b.title)}</p>
        ${b.text ? `<p style="margin:0;font-family:${SANS};font-size:14px;line-height:1.55;color:${BODY};">${esc(b.text)}</p>` : ''}
      </td>
    </tr>
  </table>`;
}

function signoffBlock(signoff, t) {
  const lines = plain(signoff).split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return '';
  const [first, second, ...rest] = lines;
  return `<p style="margin:30px 0 0;font-family:${SANS};font-size:15px;line-height:1.6;color:${BODY};">${esc(first)}</p>
    ${second ? `<p style="margin:2px 0 0;font-family:${SERIF};font-size:18px;font-weight:700;color:${t.ink};">${esc(second)}</p>` : ''}
    ${rest.length ? `<p style="margin:2px 0 0;font-family:${SANS};font-size:14.5px;line-height:1.6;color:${MUTED};">${rest.map(esc).join('<br>')}</p>` : ''}`;
}

/**
 * Build an email. Returns { html, text }.
 * opts: { event, title, preheader, poster: { headline, sub, kicker }, greeting,
 *         paragraphs: [], details (one panel or a list): { title, icon, rows: [[label, value, { mono, highlight, big, link, full, icon }]] },
 *         cta: { label, url }, ctaNote, secondary: [{ label, url }], steps: { title, items: [] },
 *         note: { tone: 'info'|'warn'|'ok', text }, after: [], banner: { icon, title, text } | false,
 *         signoff, audience, brand }
 */
function renderEmail(opts = {}) {
  const key = opts.event && require('./themes').THEMES[opts.event] ? opts.event : 'general';
  const t = theme(key);
  const brand = { ...DEFAULT_BRAND, ...(opts.brand || {}) };
  const ours = brand.company === DEFAULT_BRAND.company;
  const legal = (ours && brand.legalName) || brand.company;
  const tagline = ours ? brand.tagline : brand.tagline !== DEFAULT_BRAND.tagline ? brand.tagline : '';
  const address = brand.address || (ours ? DEFAULT_BRAND.address : '');
  const p = opts.poster || {};
  const headline = p.headline ?? t.headline;
  const paragraphs = (opts.paragraphs || []).filter(x => x !== null && x !== undefined && x !== '');
  const after = (opts.after || []).filter(Boolean);
  const signoff = opts.signoff ?? `Warm regards,\n${brand.team}\n${legal}`;
  const banner = opts.banner === false ? null : (opts.banner || t.banner);
  const reason = (REASONS[opts.audience] || REASONS.employee)(brand);
  const website = brand.website ? brand.website.replace(/\/+$/, '') : '';
  const websiteLabel = website.replace(/^https?:\/\//, '');
  const P = (x) => `<p style="margin:0 0 15px;font-family:${SANS};font-size:15.5px;line-height:1.7;color:${BODY};">${html(x)}</p>`;
  const year = new Date().getFullYear();

  const secondary = (opts.secondary || []).map(s => button(s, t, { outline: true })).join('');
  const footIcon = (href, icon, alt) => `<td style="padding-left:8px;"><a href="${esc(safeUrl(href))}" target="_blank" style="text-decoration:none;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="38" height="38" align="center" valign="middle" style="width:38px;height:38px;border:1px solid #D9DCE6;border-radius:10px;padding:9px;box-sizing:border-box;">${img(iconUrl('slate', icon), 18, alt)}</td></tr></table></a></td>`;

  const htmlDoc = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(opts.title || headline)}</title>
<link href="https://fonts.googleapis.com/css2?family=Lora:wght@600;700&amp;family=Inter:wght@400;600;700&amp;display=swap" rel="stylesheet">
<style>
  body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
  img{border:0;outline:none;text-decoration:none;}
  a{color:${t.accent};}
  @media only screen and (max-width:620px){
    .container{width:100% !important;table-layout:fixed !important;}
    .px{padding-left:20px !important;padding-right:20px !important;}
    .hero-art{display:block !important;width:100% !important;padding:28px 0 0 !important;box-sizing:border-box !important;}
    .hero-art img{width:150px !important;height:150px !important;}
    .hero-text{display:block !important;width:100% !important;padding:16px 24px 32px !important;box-sizing:border-box !important;}
    .hero-title{font-size:30px !important;}
    .tile{display:block !important;width:100% !important;padding:0 !important;box-sizing:border-box !important;}
    .tile2{padding-top:12px !important;}
    .btn{padding-left:22px !important;padding-right:22px !important;font-size:16px !important;}
    .foot-l,.foot-r{display:block !important;width:100% !important;text-align:center !important;padding:0 0 14px !important;box-sizing:border-box !important;}
    .foot-l table,.foot-r table{margin:0 auto !important;}
    .foot-rule{display:none !important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${PAGE};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${esc(opts.preheader || p.sub || headline)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${PAGE}" style="width:100%;background:${PAGE};">
<tr><td align="center" style="padding:28px 12px 12px;">
  <table role="presentation" class="container" width="620" cellspacing="0" cellpadding="0" border="0" style="width:620px;max-width:620px;">
    <tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border-radius:28px;overflow:hidden;border:1px solid #E6E4EF;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;">
        <tr><td align="center" style="padding:28px 24px 24px;">
          <a href="${esc(website || appUrl())}" target="_blank" style="text-decoration:none;"><img src="${esc(logoUrl())}" width="150" height="43" alt="${esc(brand.company)}" style="display:block;width:150px;height:auto;border:0;margin:0 auto;"></a>
        </td></tr>
        <tr><td style="padding:0;">${hero(t, key, p, opts.greeting)}</td></tr>
        <tr><td class="px" style="padding:32px 40px 8px;word-break:break-word;overflow-wrap:anywhere;">
          ${paragraphs.map(P).join('')}
          ${[].concat(opts.details || []).map(d => detailsPanel(d, t)).join('')}
          ${stepsPanel(opts.steps, t)}
          ${opts.cta ? `<div style="text-align:center;margin:30px 0 4px;">${button(opts.cta, t)}</div>` : ''}
          ${opts.ctaNote ? `<p style="margin:10px 0 0;text-align:center;font-family:${SANS};font-size:14.5px;line-height:1.55;color:${BODY};">${html(opts.ctaNote)}</p>` : ''}
          ${secondary ? `<div style="text-align:center;margin:${opts.cta ? 12 : 26}px 0 0;">${secondary}</div>` : ''}
          ${notePanel(opts.note)}
          ${after.length ? `<div style="margin-top:24px;">${after.map(P).join('')}</div>` : ''}
          ${bannerPanel(banner, t)}
          ${signoffBlock(signoff, t)}
        </td></tr>
        <tr><td class="px" style="padding:28px 40px 0;"><div style="height:1px;line-height:1px;font-size:0;background:#E6E4EF;">&nbsp;</div></td></tr>
        <tr><td class="px" style="padding:22px 40px 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;"><tr>
            <td class="foot-l" valign="middle" style="padding:0;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                <td valign="middle"><a href="${esc(website || appUrl())}" target="_blank" style="text-decoration:none;"><img src="${esc(logoUrl())}" width="112" height="32" alt="${esc(brand.company)}" style="display:block;width:112px;height:auto;border:0;"></a></td>
                ${tagline ? `<td class="foot-rule" valign="middle" style="padding:0 16px;"><div style="width:1px;height:34px;background:#D9DCE6;"></div></td>
                <td valign="middle" style="font-family:${SANS};font-size:13px;line-height:1.4;color:${MUTED};">${esc(tagline)}</td>` : ''}
              </tr></table>
            </td>
            <td class="foot-r" align="right" valign="middle" style="padding:0;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="right"><tr>
                ${website ? footIcon(website, 'globe', 'Website') : ''}
                ${brand.email ? footIcon(`mailto:${brand.email}`, 'mail', 'Email') : ''}
              </tr></table>
            </td>
          </tr></table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:20px 24px 8px;font-family:${SANS};word-break:break-word;">
      ${address ? `<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:${MUTED};">${esc(legal)} · ${esc(address)}</p>` : ''}
      <p style="margin:0 0 6px;font-size:12px;color:${MUTED};">${website ? `<a href="${esc(website)}" style="color:${MUTED};">${esc(websiteLabel)}</a> &nbsp;·&nbsp; ` : ''}<a href="mailto:${esc(brand.email)}" style="color:${MUTED};">${esc(brand.email)}</a></p>
      <p style="margin:0;font-size:11.5px;line-height:1.5;color:#9AA0B4;">${esc(reason)}<br>Sent with JMK HRMS · © ${year} ${esc(legal)}</p>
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
  for (const d of [].concat(opts.details || [])) {
    const rows = (d && d.rows || []).filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== '');
    if (rows.length) {
      lines.push((d.title || 'Details').toUpperCase());
      for (const [k, v] of rows) lines.push(`• ${k}: ${plain(v)}`);
      lines.push('');
    }
  }
  if (opts.steps && opts.steps.items && opts.steps.items.length) {
    lines.push(opts.steps.title || 'Next steps');
    opts.steps.items.forEach((s, i) => lines.push(`${i + 1}. ${plain(s)}`));
    lines.push('');
  }
  if (opts.cta) lines.push(`${opts.cta.label}: ${opts.cta.url}`);
  if (opts.ctaNote) lines.push(plain(opts.ctaNote));
  for (const s of opts.secondary || []) lines.push(`${s.label}: ${s.url}`);
  if (opts.cta || (opts.secondary || []).length) lines.push('');
  if (opts.note && opts.note.text) lines.push(plain(opts.note.text), '');
  for (const x of after) lines.push(plain(x), '');
  if (banner && banner.title) lines.push(`${banner.title} ${banner.text || ''}`.trim(), '');
  if (signoff) lines.push(plain(signoff), '');
  lines.push('—', legal, ...(address ? [address] : []), [websiteLabel, brand.email].filter(Boolean).join(' · '), reason);

  return { html: htmlDoc, text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n' };
}

module.exports = { renderEmail, esc, appUrl, logoUrl, assetBase, iconFor, ICON_NAMES, DEFAULT_BRAND };
