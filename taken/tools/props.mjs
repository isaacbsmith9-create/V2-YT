// Unpacks CC0 Poly Haven props and material swatches from the fitout-assets npm package into the game's asset folders.
// usage: node props.mjs <fitout_package_dir> <models_out> <tex_out>
import fs from 'fs'; import path from 'path'; import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer';
const [,, P, M, T] = process.argv; await MeshoptDecoder.ready; fs.mkdirSync(M, { recursive: true }); fs.mkdirSync(T, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const b64 = f => { const m = fs.readFileSync(f, 'utf8').match(/["'`]([A-Za-z0-9+/=]{100,})["'`]/); return Buffer.from(m[1], 'base64'); };   // data only: never imported as code
const lib = JSON.parse(fs.readFileSync(`${P}/library.json`)).assets, FULL = new Set(['sofa.three-seat', 'chair.dining', 'chair.arm-classic', 'table.coffee-rect', 'chair.shell-stacking']); let n = 0, bytes = 0;
const info = {};
for (const [id, a] of Object.entries(lib)) {
  const k = (FULL.has(id) ? a.files.full : a.files.lite || a.files.full) , buf = b64(path.join(P, (a.kind === 'material' ? a.files.full || k : k).path));
  if (a.kind === 'material') { const d = await io.readBinary(new Uint8Array(buf)), m = d.getRoot().listMaterials()[0]; const s = id.replace(/\./g, '_');
    for (const [q, t] of [['c', m.getBaseColorTexture()], ['n', m.getNormalTexture()], ['r', m.getMetallicRoughnessTexture()]]) if (t) { fs.writeFileSync(`${T}/mat_${s}_${q}.webp`, t.getImage()); bytes += t.getImage().length; } info[id] = 'mat'; continue; }
  fs.writeFileSync(`${M}/${id}.glb`, buf); n++; bytes += buf.length; info[id] = [buf.length >> 10, a.dims || a.size || a.bounds || a.dimensions, a.triangles || a.tris];
}
console.log(JSON.stringify(info)); console.log(n, 'models', bytes >> 20, 'MB'); console.log(JSON.stringify(Object.values(lib)[0]).slice(600, 1600));
