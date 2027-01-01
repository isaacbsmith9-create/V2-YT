// Decodes mesh2motion CC0 clips and re-expresses them as world-space deltas from each bone's rest pose,
// on a skeleton whose rest rotations are identity (the one build_characters.py writes). Output: anims.bin
// usage: node retarget_anims.mjs <anim_dir> <rest_dirs.json> <out.bin>   (needs @gltf-transform/core+extensions, meshoptimizer, three)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Quaternion, Vector3, Matrix4 } from 'three';
import fs from 'fs'; import zlib from 'zlib';
const [,, DIR, REST, OUT] = process.argv;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const rest = JSON.parse(fs.readFileSync(REST));           // {bones, parent, joints, hip}
const CLIPS = JSON.parse(fs.readFileSync(new URL('./clips.json', import.meta.url)));
const FPS = 30;
const RJ = i => new Vector3().fromArray(rest.joints, i * 3);
const BI = Object.fromEntries(rest.bones.map((b, i) => [b, i]));
// direction child used to align rest limb directions (A-pose target vs. source rest)
const CHILD = { clavicle: 'upperarm', upperarm: 'lowerarm', lowerarm: 'hand', hand: 'middle_01', thigh: 'calf', calf: 'foot', foot: 'ball',
  thumb_01: 'thumb_02', thumb_02: 'thumb_03', index_01: 'index_02', index_02: 'index_03', middle_01: 'middle_02', middle_02: 'middle_03', ring_01: 'ring_02', ring_02: 'ring_03', pinky_01: 'pinky_02', pinky_02: 'pinky_03' };
const LAST = { thumb_03: 'thumb_02', index_03: 'index_02', middle_03: 'middle_02', ring_03: 'ring_02', pinky_03: 'pinky_02' };
const chunks = []; let off = 0; const head = { fps: FPS, bones: rest.bones, clips: {} };
const put = ta => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength); while (off % 4) { chunks.push(Buffer.alloc(1)); off++; } const o = off; chunks.push(b); off += b.length; return [o, ta.length]; };
for (const [name, c] of Object.entries(CLIPS)) {
  const doc = await io.read(`${DIR}/${c.src}.glb`); const root = doc.getRoot();
  const nodes = root.listNodes(), by = Object.fromEntries(nodes.map(n => [n.getName(), n]));
  const par = new Map(); nodes.forEach(n => n.listChildren().forEach(k => par.set(k, n)));
  // rest pose = inverse bind matrices of the skin
  const skin = root.listSkins()[0], joints = skin.listJoints(), ibm = skin.getInverseBindMatrices().getArray();
  const restM = new Map(); joints.forEach((j, i) => restM.set(j.getName(), new Matrix4().fromArray(Array.from(ibm.slice(i * 16, i * 16 + 16))).invert()));
  const dec = m => { const p = new Vector3(), q = new Quaternion(), s = new Vector3(); m.decompose(p, q, s); return { p, q }; };
  const R0 = {}; for (const [k, m] of restM) R0[k] = dec(m);
  const an = root.listAnimations()[0]; const tr = {};
  let dur = 0;
  for (const ch of an.listChannels()) { const n = ch.getTargetNode().getName(), s = ch.getSampler(), t = s.getInput().getArray(); dur = Math.max(dur, t[t.length - 1]);
    const o = s.getOutput(), N = o.getCount(), el = []; for (let i = 0; i < N; i++) el.push(o.getElement(i, [])); (tr[n] ??= {})[ch.getTargetPath()] = { t, el, step: s.getInterpolation() === 'STEP' }; }
  const samp = (k, t, isQ) => { const T = k.t; let i = 0; while (i < T.length - 1 && T[i + 1] <= t) i++; const a = k.el[i], b = k.el[Math.min(i + 1, k.el.length - 1)]; const d = T[Math.min(i + 1, T.length - 1)] - T[i], f = d > 0 && !k.step ? Math.min(1, Math.max(0, (t - T[i]) / d)) : 0;
    if (isQ) return new Quaternion().fromArray(a).slerp(new Quaternion().fromArray(b), f); return new Vector3().fromArray(a).lerp(new Vector3().fromArray(b), f); };
  const t0 = c.from ?? 0, t1 = c.to ?? dur, F = Math.max(2, Math.round((t1 - t0) * FPS) + 1);
  const Q = new Int16Array(F * rest.bones.length * 4), H = new Float32Array(F * 3);
  // alignment of target rest limb direction to source rest limb direction
  const align = rest.bones.map((b, i) => {
    const m = b.match(/^(.*)_([lr])$/), base = m ? m[1] : b, side = m ? '_' + m[2] : '';
    let a, k; if (CHILD[base]) { a = b; k = CHILD[base] + side; } else if (LAST[base]) { a = LAST[base] + side; k = b; } else return new Quaternion();
    const dt = RJ(BI[k]).sub(RJ(BI[a])).normalize(), ds = R0[k].p.clone().sub(R0[a].p).normalize();
    return new Quaternion().setFromUnitVectors(dt, ds); });
  const hipS = R0.pelvis.p.y, scale = rest.hip / hipS, prev = [];
  for (let f = 0; f < F; f++) {
    const t = t0 + (t1 - t0) * f / (F - 1), G = new Map();
    const world = n => { if (G.has(n)) return G.get(n); const k = tr[n.getName()] || {}; const q = k.rotation ? samp(k.rotation, t, true) : new Quaternion().fromArray(n.getRotation()), p = k.translation ? samp(k.translation, t) : new Vector3().fromArray(n.getTranslation());
      const P = par.get(n); let r; if (P) { const w = world(P), s = new Vector3().fromArray(P.getScale()); r = { q: w.q.clone().multiply(q), p: p.multiply(s).applyQuaternion(w.q).add(w.p) }; } else r = { q, p }; G.set(n, r); return r; };
    const D = rest.bones.map((b, i) => { if (!by[b] || !R0[b]) return null; return world(by[b]).q.clone().multiply(R0[b].q.clone().invert()).multiply(align[i]); });
    rest.bones.forEach((b, i) => { let pi = rest.parent[i]; const g = D[i] ?? (pi >= 0 ? D[pi] : null) ?? new Quaternion(); D[i] = g; const q = pi >= 0 ? D[pi].clone().invert().multiply(g) : g.clone();
      if (prev[i] && prev[i].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); prev[i] = q.clone(); Q.set([q.x, q.y, q.z, q.w].map(v => Math.round(v * 32767)), (f * rest.bones.length + i) * 4); });
    const hp = world(by.pelvis).p.clone().sub(R0.pelvis.p).multiplyScalar(scale); if (c.inplace) { hp.x = 0; hp.z = 0; } H.set([hp.x, hp.y, hp.z], f * 3);
  }
  head.clips[name] = { f: F, loop: c.loop !== false, q: put(Q), h: put(H), speed: c.speed ?? 0 };
}
const hj = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - hj.length % 4) % 4, 32), n = Buffer.alloc(8); n.write('TKA1'); n.writeUInt32LE(hj.length + pad.length, 4);
const z = zlib.gzipSync(Buffer.concat([n, hj, pad, ...chunks]), { level: 9 }); fs.writeFileSync(OUT, z); console.log(Object.keys(head.clips).length, 'clips', z.length >> 10, 'KB');
