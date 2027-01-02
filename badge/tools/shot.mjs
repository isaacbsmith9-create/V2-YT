// Headless capture harness.  node shot.mjs <page#hash> <out.png> [--w 1280] [--h 720] [--js file.js] [--wait ms]
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(process.env.PW || 'playwright-core')); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(p.endsWith('/') ? p + 'index.html' : p, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'access-control-allow-origin': '*', ...(process.argv.includes('--csp') ? { 'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' data: blob:; worker-src blob:; sandbox allow-scripts allow-pointer-lock" } : {}) }); r.end(d); } });
}).listen(0);
const port = srv.address().port;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-watchdog'] });
const pg = await b.newPage({ viewport: { width: +arg('w', 1280), height: +arg('h', 720) }, deviceScaleFactor: 1, hasTouch: !!arg('touch', '') });
const errs = [];
pg.on('console', m => { const t = m.text(); if (m.type() === 'error' || /Content.Security|blocked/i.test(t) || t.startsWith('[badge]') || /Error|shader/i.test(t)) { if (errs.length < 40) console.log(m.type() + ': ' + t.slice(0, 1800)); errs.push(t); } });
pg.on('pageerror', e => console.log('PAGEERROR ' + (e.stack || e).slice(0, 1500)));
pg.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0, 140), r.failure()?.errorText)); pg.on('response', r => r.status() >= 400 && console.log('HTTP', r.status(), r.url().slice(0, 140)));
const t0 = Date.now();
await pg.goto(`http://localhost:${port}/${process.argv[2]}`);
for (const end = Date.now() + +arg('timeout', 90000); !(await pg.evaluate(() => window.__ready || window.__failed)); ) { if (Date.now() > end) { console.log('NOT READY'); break; } await new Promise(r => setTimeout(r, 250)); }
if (await pg.evaluate('window.__failed')) { console.log('BOOT FAILED'); await b.close(); process.exit(2); }
console.log('ready in', Date.now() - t0);
const js = arg('js', ''), out = process.argv[3];
if (js) { const mod = fs.readFileSync(js, 'utf8'); const shots = (await import('data:text/javascript,' + encodeURIComponent(mod))).default; await shots(pg, out); }
else { await pg.waitForTimeout(+arg('wait', 500)); await pg.screenshot({ path: out, timeout: 90000 }); }
console.log('done', Date.now() - t0); await b.close(); srv.close(); process.exit(0);
