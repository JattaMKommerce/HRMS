/**
 * Builds the images used by the email design (served from the HRMS site under /email/):
 *   frontend/public/email/icons/<family>/<icon>.png  line icons in each colour family
 *   frontend/public/email/hero/<theme>.png           the illustration at the top of each email
 *
 * Icons are lucide (ISC licence, already a frontend dependency). Email apps do not show SVG,
 * so everything is rendered to PNG with Playwright (Chrome).
 *
 * Run: node backend/scripts/build-email-assets.js   (after changing themes.js or the icon list)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'frontend/public/email');
const LUCIDE = path.join(ROOT, 'frontend/node_modules/lucide-react/dist/esm/icons');
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'));
const { THEMES, FAMILIES } = require('../src/services/email/themes');
const { ICON_NAMES } = require('../src/services/email/layout');

function iconSvg(name, { size, color, stroke = 2 }) {
  let src = fs.readFileSync(path.join(LUCIDE, `${name}.mjs`), 'utf8');
  const alias = /export \{ default \} from '\.\/([a-z0-9-]+)\.mjs'/.exec(src); // renamed icons point to the new file
  if (alias) src = fs.readFileSync(path.join(LUCIDE, `${alias[1]}.mjs`), 'utf8');
  const m = /const __iconNode = (\[[\s\S]*?\]);\n/.exec(src);
  if (!m) throw new Error(`No icon data for ${name}`);
  // eslint-disable-next-line no-new-func
  const nodes = Function(`return ${m[1]}`)();
  const inner = nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key')
    .map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

/** Small deterministic random numbers so each theme's confetti is stable between builds. */
function rng(seed) {
  let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function heroHtml(key, t) {
  const r = rng(key);
  const pieces = [];
  if (t.celebrate) {
    // Confetti around the card, kept clear of its centre.
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + r() * 0.3;
      const d = 150 + r() * 42;
      const x = 200 + Math.cos(a) * d, y = 205 + Math.sin(a) * d * 0.92;
      const c = t.confetti[i % t.confetti.length];
      const rot = Math.round(r() * 180);
      const kind = i % 3;
      if (kind === 0) pieces.push(`<div style="position:absolute;left:${x - 5}px;top:${y - 11}px;width:10px;height:22px;border-radius:3px;background:${c};transform:rotate(${rot}deg);"></div>`);
      else if (kind === 1) pieces.push(`<div style="position:absolute;left:${x - 6}px;top:${y - 6}px;width:12px;height:12px;border-radius:6px;background:${c};"></div>`);
      else pieces.push(`<svg style="position:absolute;left:${x - 10}px;top:${y - 10}px;transform:rotate(${rot}deg)" width="20" height="20" viewBox="0 0 20 20"><path d="M10 0 C11 7 13 9 20 10 C13 11 11 13 10 20 C9 13 7 11 0 10 C7 9 9 7 10 0Z" fill="${c}"/></svg>`);
    }
  } else {
    for (const [x, y, s, o] of [[70, 110, 12, .35], [330, 300, 16, .25], [320, 95, 9, .35], [95, 315, 8, .3]]) {
      pieces.push(`<div style="position:absolute;left:${x}px;top:${y}px;width:${s}px;height:${s}px;border-radius:50%;background:${t.accent};opacity:${o};"></div>`);
    }
    pieces.push(`<div style="position:absolute;left:290px;top:60px;width:44px;height:44px;border-radius:50%;border:3px solid ${t.blob[0]};"></div>`);
  }
  const badge = t.celebrate
    ? `<div style="position:absolute;left:262px;top:262px;width:74px;height:74px;border-radius:37px;background:#fff;box-shadow:0 14px 30px -8px rgba(20,20,60,.28);display:flex;align-items:center;justify-content:center;">${iconSvg('sparkles', { size: 36, color: '#E0A21B', stroke: 2 })}</div>`
    : '';
  return `<div id="art" style="position:relative;width:400px;height:400px;overflow:hidden;">
    <div style="position:absolute;left:55px;top:62px;width:290px;height:290px;border-radius:50%;background:linear-gradient(135deg,${t.blob[0]},${t.blob[1]});"></div>
    <div style="position:absolute;left:285px;top:40px;width:84px;height:84px;border-radius:50%;background:${t.blob[1]};opacity:.75;"></div>
    <div style="position:absolute;left:40px;top:285px;width:58px;height:58px;border-radius:50%;background:${t.blob[0]};opacity:.8;"></div>
    ${pieces.join('')}
    <div style="position:absolute;left:105px;top:110px;width:190px;height:190px;border-radius:50px;background:#fff;box-shadow:0 34px 60px -18px rgba(20,20,60,.32),0 8px 18px rgba(20,20,60,.06);display:flex;align-items:center;justify-content:center;">
      ${iconSvg(t.art, { size: 104, color: t.accent, stroke: 1.6 })}
    </div>
    ${badge}
  </div>`;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 }, deviceScaleFactor: 1 });
  await page.setContent('<html><body style="margin:0;background:transparent;"><div id="root"></div></body></html>');

  let icons = 0, heroes = 0;
  for (const [family, f] of Object.entries(FAMILIES)) {
    const dir = path.join(OUT, 'icons', family);
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ICON_NAMES) {
      await page.evaluate(h => { document.getElementById('root').innerHTML = h; },
        `<div id="ic" style="width:64px;height:64px;display:flex;align-items:center;justify-content:center;">${iconSvg(name, { size: 60, color: f.accent, stroke: 1.9 })}</div>`);
      await page.locator('#ic').screenshot({ path: path.join(dir, `${name}.png`), omitBackground: true });
      icons++;
    }
  }

  fs.mkdirSync(path.join(OUT, 'hero'), { recursive: true });
  for (const [key, t] of Object.entries(THEMES)) {
    await page.evaluate(h => { document.getElementById('root').innerHTML = h; }, heroHtml(key, t));
    await page.locator('#art').screenshot({ path: path.join(OUT, 'hero', `${key}.png`), omitBackground: true });
    heroes++;
  }
  await browser.close();
  console.log(`Built ${icons} icons (${ICON_NAMES.length} × ${Object.keys(FAMILIES).length} colours) and ${heroes} illustrations in ${OUT}`);
})().catch(err => { console.error(err); process.exit(1); });
