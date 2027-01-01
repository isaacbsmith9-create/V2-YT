// Packs the built game into one HTML file that needs nothing beside it: node scripts/single-page.mjs [out]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const out = process.argv[2] ?? 'single/index.html', dir = 'dist/assets/', files = readdirSync(dir);
const read = (ext) => files.filter((f) => f.endsWith(ext)).map((f) => readFileSync(dir + f, 'utf8'));
const js = read('.js'), css = read('.css').join('\n');
if (js.length !== 1) throw new Error(`Expected one script in ${dir}, found ${js.length}`);
const safe = js[0].replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const about = 'A first-person wilderness survival game for a laptop or desktop browser, playable with the keyboard alone or with a mouse or trackpad. Explore six regions of mountain forest, lake and river, gather, craft, hunt, fish and build through changing weather, day and night. Realistic 3D open world with saves kept in the browser.';
const html = readFileSync('dist/index.html', 'utf8')
  .replace(/<script type="module"[^>]*><\/script>\s*/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace('</title>', () => `</title>\n    <meta name="claude:search" content="${about}" />`)
  .replace('<div id="root"></div>', () => `<div id="root"><p style="margin:0;height:100vh;display:grid;place-items:center;background:#12160f;color:#e9e4d6;font:16px system-ui">Loading the wilderness…</p></div>\n    <script type="module">${safe}</script>`);
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html);
console.log(out, (html.length / 1e6).toFixed(2), 'MB');
