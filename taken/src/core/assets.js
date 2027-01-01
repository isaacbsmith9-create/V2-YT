// Asset loading: characters, animation library, GLB models, textures, audio buffers. Everything is cached.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
export const BASE = new URL('../../assets/', import.meta.url).href;
const cache = new Map(), once = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch(e => { cache.delete(k); throw e; })); return cache.get(k); };
const TL = new THREE.TextureLoader(); let aniso = 8;
export const setAniso = n => aniso = n;
export const progress = { done: 0, total: 0, cb: null };
const track = async p => { progress.total++; try { return await p; } finally { progress.done++; progress.cb?.(progress.done, progress.total); } };

async function unz(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`);
  let b = new Uint8Array(await r.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return b.buffer;
}
function parse(buf) { const n = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))); return { h, base: 8 + n, buf }; }
const TY = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, f4: Float32Array };
const slice = (p, a) => { const T = TY[a[2]], o = p.base + a[0]; return o % T.BYTES_PER_ELEMENT ? new T(p.buf.slice(o, o + a[1] * T.BYTES_PER_ELEMENT)) : new T(p.buf, o, a[1]); };

let pend = 0; const waits = [];
/** Resolves once every requested texture has arrived (or failed). */
export const texReady = () => pend ? new Promise(r => waits.push(r)) : Promise.resolve();
export const tex = (name, { srgb = true, repeat = false, flip = false } = {}) => {
  const k = `t:${name}:${srgb}:${repeat}:${flip}`; if (cache.has(k)) return cache.get(k);
  pend++; const fin = () => { if (!--pend) { for (const f of waits.splice(0)) f(); } }; const t = TL.load(BASE + 'tex/' + name, fin, undefined, () => { console.warn('texture missing', name); fin(); });
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = flip; t.anisotropy = aniso; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; cache.set(k, t); return t;
};
export const glb = name => once('g:' + name, () => track(new Promise((ok, no) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.load(BASE + 'models/' + name + '.glb', ok, undefined, no); })));
export const hdr = name => once('h:' + name, () => track(new HDRLoader().loadAsync(BASE + 'hdri/' + name + '.hdr')));
export const chr = name => once('c:' + name, () => track((async () => {
  const p = parse(await unz(BASE + `chr/${name}.chr`)), h = p.h;
  h.parts = h.parts.map(s => {
    const q = slice(p, s.pos), n = slice(p, s.nrm), P = new Float32Array(s.n * 3), N = new Float32Array(s.n * 3);
    for (let i = 0; i < s.n * 3; i++) { P[i] = s.lo[i % 3] + q[i] / 65535 * s.sz; N[i] = n[i] / 127; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    const uv = new Float32Array(slice(p, s.uv)); for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]; g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(slice(p, s.j), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(slice(p, s.w), 4, true)); g.setIndex(new THREE.BufferAttribute(slice(p, s.idx), 1));
    const names = Object.keys(s.morph);
    if (names.length) { g.morphTargetsRelative = true; g.morphAttributes.position = []; g.morphAttributes.normal = [];
      for (const m of names) { const [k, d, mx, dn] = s.morph[m], K = slice(p, k), D = slice(p, d), DN = slice(p, dn), A = new Float32Array(s.n * 3), B = new Float32Array(s.n * 3);
        K.forEach((v, i) => { for (let c = 0; c < 3; c++) { A[v * 3 + c] = D[i * 3 + c] / 32767 * mx; B[v * 3 + c] = DN[i * 3 + c] / 127; } });
        g.morphAttributes.position.push(new THREE.BufferAttribute(A, 3)); g.morphAttributes.normal.push(new THREE.BufferAttribute(B, 3)); } }
    g.computeBoundingSphere(); return { kind: s.kind, mat: s.mat, morphs: names, geometry: g };
  }); return h; })()));
export const anims = () => once('anims', () => track((async () => { const p = parse(await unz(BASE + 'chr/anims.bin')); const c = {}; for (const [k, a] of Object.entries(p.h.clips)) c[k] = { ...a, name: k, dur: (a.f - 1) / p.h.fps, q: slice(p, [...a.q, 'i2']), h: slice(p, [...a.h, 'f4']) }; return { fps: p.h.fps, bones: p.h.bones, clips: c }; })()));
