// Copies the game to an output folder with models stored as JSON, for hosts that do not serve .glb.
// Usage: node tools/pack_web.mjs <empty output folder>
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2];
if (!out || (existsSync(out) && readdirSync(out).length)) { console.error('Give an output folder that is empty or does not exist yet.'); process.exit(1); }
mkdirSync(out, { recursive: true });
for (const n of ['style.css', 'CREDITS.md', 'licenses', 'lib', 'src', 'assets']) cpSync(join(root, n), join(out, n), { recursive: true, filter: f => !f.endsWith('.glb') });
writeFileSync(join(out, 'index.html'), readFileSync(join(root, 'index.html'), 'utf8').replace('<html lang="en">', '<html lang="en" data-models="json">'));
let n = 0; for (const e of readdirSync(join(root, 'assets'), { recursive: true, withFileTypes: true })) if (e.name.endsWith('.glb')) { const f = join(e.parentPath, e.name), to = join(out, relative(root, f) + '.json'); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, JSON.stringify({ glb: readFileSync(f).toString('base64') })); n++; }
console.log(`${n} models packed into ${out}`);
