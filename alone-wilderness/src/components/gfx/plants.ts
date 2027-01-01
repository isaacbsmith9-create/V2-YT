// Shapes of trees, undergrowth, rocks and timber. Every tree comes in two weights: one to stand beside, one for the middle distance.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry, hash2, vnoise } from '../../game/rng';
import type { Tree } from '../../game/world';
import { CELL, cellUv } from './foliage';
import { once } from './env';

type V3 = [number, number, number];
const nrm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mixV = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

class Mesher {
  p: number[] = []; n: number[] = []; u: number[] = []; m: number[] = []; i: number[] = [];
  v(p: V3, n: V3, u: number, v: number, kind: number, ao: number, flex: number) { this.p.push(...p); this.n.push(...n); this.u.push(u, v); this.m.push(kind, ao, flex); return this.p.length / 3 - 1; }
  /** Bark tube. `kind` 1 furrowed, 2 smooth. Radii may be lobed towards the roots. */
  tube(pts: V3[], rad: number[], sides: number, kind: number, ao = 1, lobes = 0, flex = 0) {
    let run = 0; const base = this.p.length / 3, wrap = Math.max(1, Math.round((rad[0] * 6.283) / 1.25));
    pts.forEach((c, j) => {
      const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)], d = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), s = nrm(Math.abs(d[1]) > 0.9 ? cross(d, [0, 0, 1]) : cross(d, [0, 1, 0])), t = cross(d, s);
      if (j) run += Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]) * (j === pts.length - 1 || j > 0 ? 1 : 0);
      for (let k = 0; k <= sides; k++) { const q = (k / sides) * 6.2832, lob = 1 + lobes * Math.pow(Math.max(0, 1 - j / 2.2), 1.5) * (0.5 + 0.5 * Math.sin(q * 5 + 1.3)) + lobes * 0.12 * Math.sin(q * 7 + j), n: V3 = add([s[0] * Math.cos(q), s[1] * Math.cos(q), s[2] * Math.cos(q)], t, Math.sin(q)); this.v(add(c, n, rad[j] * lob), n, (k / sides) * wrap, run / 1.25, kind, ao * (j === 0 ? 0.55 : 1), flex * (j / (pts.length - 1))); }
    });
    const w = sides + 1; for (let j = 0; j < pts.length - 1; j++) for (let k = 0; k < sides; k++) { const a = base + j * w + k, b = a + 1, c = a + w, d = c + 1; this.i.push(a, b, c, b, d, c); }
  }
  /** A leafy strip that follows a bending spine, folded along its middle. `crown` is the point foliage shades away from. */
  branch(o: V3, dir: V3, len: number, wid: number, sag: number, roll: number, cell: number, segs: number, ao: number, crown: V3, flex = 1, fold = 0.22) {
    const [u0, v0, u1, v1] = cellUv(cell), vm = (v0 + v1) / 2, d0 = nrm(dir), side0 = nrm(cross(d0, [0, 1, 0])), up0 = cross(side0, d0), cr = Math.cos(roll), sr = Math.sin(roll), side: V3 = add([side0[0] * cr, side0[1] * cr, side0[2] * cr], up0, sr), up = cross(side, d0), base = this.p.length / 3;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, c = add(add(o, d0, len * t), [0, 1, 0], -sag * len * t * t), out = nrm(add(c, crown, -1)), n = nrm(add(mixV(up, out, 0.55), [0, 1, 0], 0.25)), A = ao * (0.42 + 0.58 * Math.min(1, t * 1.5));
      const w = wid * 0.5, e1 = add(add(c, side, w), up, -wid * fold), e2 = add(add(c, side, -w), up, -wid * fold), u = u0 + (u1 - u0) * t, f = flex * (0.15 + t * t);
      this.v(e1, nrm(add(n, side, 0.35)), u, v0, 0, A, f); this.v(c, n, u, vm, 0, A * 0.92, f); this.v(e2, nrm(add(n, side, -0.35)), u, v1, 0, A, f);
    }
    for (let j = 0; j < segs; j++) for (let k = 0; k < 2; k++) { const a = base + j * 3 + k, b = a + 1, c = a + 3, d = c + 1; this.i.push(a, c, b, b, c, d); }
  }
  /** An upright or tilted card standing on its lower edge. */
  card(o: V3, yaw: number, tilt: number, w: number, h: number, cell: number, ao: number, flex: number, n: V3, turned = false) {
    const [u0, v0, u1, v1] = cellUv(cell), r: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)], u: V3 = [Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)], b = this.p.length / 3;
    const q: [number, number, number, number][] = turned ? [[-0.5, 0, u0, v0], [0.5, 0, u0, v1], [0.5, 1, u1, v1], [-0.5, 1, u1, v0]] : [[-0.5, 0, u0, v0], [0.5, 0, u1, v0], [0.5, 1, u1, v1], [-0.5, 1, u0, v1]];
    for (const [x, y, s, t] of q) this.v(add(add(o, r, x * w), u, y * h), n, s, t, 0, ao * (y ? 1 : 0.5), flex * y);
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(this.m, 3)); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

interface Conifer { seed: number; h: number; r0: number; spread: number; start: number; whorls: number; per: number; cell: number; bark: number; sag: [number, number]; lift: [number, number]; pow: number; wide: number; deadTo: number; gappy: number; roots?: number; lean?: number }
function conifer(o: Conifer, near: boolean): THREE.BufferGeometry {
  const r = mulberry(o.seed), m = new Mesher(), { h } = o, bend = (y: number): V3 => [Math.sin(y * 0.16 + o.seed) * 0.12 * (o.lean ?? 1) * (y / h), y, Math.cos(y * 0.13 + o.seed * 2) * 0.1 * (o.lean ?? 1) * (y / h)];
  const ys = near ? [-0.5, 0.15, 0.7, 1.8, h * 0.18, h * 0.36, h * 0.55, h * 0.74, h * 0.9, h] : [-0.5, 0.9, h * 0.4, h * 0.98], rad = ys.map((y) => { const t = Math.max(0, y) / h; return Math.max(0.012, o.r0 * (Math.pow(1 - t, 0.85) * 0.96 + 0.02) * (1 + 0.55 * Math.exp(-Math.max(0, y) * 1.9))); });
  m.tube(ys.map(bend), rad, near ? 12 : 5, o.bark, 1, near ? o.roots ?? 0.16 : 0, 0);
  const W = near ? o.whorls : Math.round(o.whorls * 0.52), P = near ? o.per : Math.max(3, Math.round(o.per * 0.72));
  for (let i = 0; i < W; i++) {
    const t = Math.pow(i / (W - 1), 0.92), y = h * (o.start + (1 - o.start) * t * 0.985), grow = Math.min(1, 0.55 + t * 3.2), len0 = o.spread * Math.pow(1 - t, o.pow) * grow + 0.22, n = Math.max(3, Math.round(P * (1 - t * 0.5)));
    for (let k = 0; k < n; k++) {
      if (r() < o.gappy * (1 - t)) continue;
      const a = (k / n) * 6.283 + i * 2.39 + (r() - 0.5) * 0.7, len = len0 * (0.68 + r() * 0.5), lift = o.lift[0] + (o.lift[1] - o.lift[0]) * t + (r() - 0.5) * 0.24, c = bend(y + (r() - 0.5) * (h / W) * 0.9), dir: V3 = [Math.sin(a) * Math.cos(lift), Math.sin(lift), Math.cos(a) * Math.cos(lift)], ao = 0.62 + 0.38 * Math.min(1, t * 1.25 + 0.1), sag = (o.sag[0] + (o.sag[1] - o.sag[0]) * t) * (0.7 + r() * 0.6), crown: V3 = [c[0], c[1] - len * 0.9, c[2]];
      const wid = Math.min(len * o.wide, 2.3) * (near ? 1 : 1.3) * (0.85 + r() * 0.3);
      m.branch(c, dir, len, wid, sag, (r() - 0.5) * 0.9, o.cell, near ? 4 : 2, ao, crown, 0.6 + t * 0.5);
      // a second, hanging layer gives each bough depth from below and from the side
      if (near && t < 0.9) m.branch(add(c, dir, len * 0.22), nrm(add(dir, [0, -0.16, 0])), len * 0.74, wid * 0.72, sag * 1.15, (k % 2 ? 1 : -1) * (0.9 + r() * 0.5), o.cell, 3, ao * 0.82, crown, 0.7);
    }
  }
  m.branch(bend(h * 0.945), [0.03, 1, 0.02], h * 0.07, h * 0.035, 0, 0, o.cell, 2, 1, bend(h * 0.8), 0.7, 0.05); m.branch(bend(h * 0.945), [0.02, 1, 0.03], h * 0.07, h * 0.035, 0, 1.57, o.cell, 2, 1, bend(h * 0.8), 0.7, 0.05);
  const D = near ? Math.round(o.deadTo * 3.4) : Math.round(o.deadTo * 0.8);
  for (let i = 0; i < D; i++) { const y = 1.5 + (i / D) * (h * o.start + 1), a = r() * 6.28, L = 0.7 + r() * 1.5, c = bend(y); m.branch(add(c, [Math.sin(a), 0, Math.cos(a)], rad[3] * 0.8 || 0.1), [Math.sin(a), -0.05 + r() * 0.2, Math.cos(a)], L, L * 0.62, 0.22 * r(), r() * 3, CELL.dead, near ? 2 : 1, 0.75, c, 0.2, 0.1); }
  return m.build();
}
interface Broad { seed: number; h: number; r0: number; fork: number; limbs: number; reach: number; cell: number; size: number; cards: number; crownY: number; bark: number }
function broadleaf(o: Broad, near: boolean) {
  const r = mulberry(o.seed), m = new Mesher(), tips: { p: V3; d: V3 }[] = [];
  const grow = (p: V3, d: V3, L: number, w: number, depth: number) => {
    const pts: V3[] = [p], rs = [w], n = depth === 0 ? 5 : 3; let q = p, dd = d; for (let i = 1; i <= n; i++) { dd = nrm([dd[0] + (r() - 0.5) * 0.28, dd[1] + 0.06, dd[2] + (r() - 0.5) * 0.28]); q = add(q, dd, L / n); pts.push(q); rs.push(w * (1 - (i / n) * 0.45)); }
    if (near || depth < 2) m.tube(pts, rs, near ? [10, 6, 4, 3][depth] : [5, 3, 3, 3][depth], o.bark, 0.9, depth === 0 && near ? 0.12 : 0, depth * 0.1);
    if (depth >= 2) { tips.push({ p: q, d: dd }, { p: pts[2], d: dd }); return; }
    const c = depth === 0 ? o.limbs : 3; for (let i = 0; i < c; i++) { const a = i * 2.4 + r() * 0.9, up = depth === 0 ? 0.55 + r() * 0.75 : 0.25 + r() * 0.6, from = depth === 0 ? pts[Math.min(n, 2 + Math.floor((i / c) * 4))] : pts[1 + (i % n)], out: V3 = nrm([Math.sin(a) + dd[0] * (depth ? 1 : 0), up, Math.cos(a) + dd[2] * (depth ? 1 : 0)]); grow(from, out, L * (depth === 0 ? o.reach : 0.62) * (0.75 + r() * 0.5), w * (depth === 0 ? 0.48 : 0.5), depth + 1); }
    if (depth === 1) tips.push({ p: q, d: dd });
  };
  grow([0, -0.4, 0], [0.03, 1, 0.02], o.h * o.fork, o.r0 * 1.15, 0);
  const cy = o.h * o.crownY, N = near ? o.cards : Math.round(o.cards * 0.34);
  for (let i = 0; i < N; i++) {
    const t = tips[i % tips.length], p = add(t.p, [(r() - 0.5) * 1.5, (r() - 0.35) * 1.3, (r() - 0.5) * 1.5]), a = r() * 6.28, out = nrm([p[0], (p[1] - cy) * 0.8 + 0.5, p[2]]), dir = nrm([t.d[0] * 0.6 + Math.sin(a), (r() - 0.35) * 0.9, t.d[2] * 0.6 + Math.cos(a)]), S = o.size * (0.75 + r() * 0.55) * (near ? 1 : 1.62), depthIn = Math.min(1, Math.hypot(p[0], (p[1] - cy) * 0.8, p[2]) / (o.h * 0.28));
    m.branch(add(p, dir, -S * 0.5), dir, S, S * 0.95, 0.12, (r() - 0.5) * 2.2, o.cell, near ? 2 : 1, 0.5 + 0.5 * depthIn, add([0, cy, 0], out, -0.3), 1, 0.12);
  }
  return m.build();
}
function snag(seed: number, h: number, r0: number, near: boolean) {
  const r = mulberry(seed), m = new Mesher(), pts: V3[] = [], rs: number[] = [], n = near ? 9 : 4;
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([Math.sin(t * 2 + seed) * 0.25 * t, -0.5 + (h + 0.5) * t, Math.cos(t * 2.4) * 0.2 * t]); rs.push(r0 * (1 + 0.5 * Math.exp(-t * h * 1.4)) * (1 - t * 0.55) * (i === n ? 0.35 : 1)); }
  m.tube(pts, rs, near ? 11 : 5, 2.4, 1, near ? 0.2 : 0);
  if (near) for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28, e = pts[n - 1], w = rs[n - 1]; m.tube([add(e, [Math.cos(a) * w * 0.6, 0, Math.sin(a) * w * 0.6]), add(e, [Math.cos(a) * w * 0.7, 0.4 + r() * 1.3, Math.sin(a) * w * 0.7])], [w * 0.4, 0.01], 3, 2.4, 0.9); }
  const B = near ? 20 : 8; for (let i = 0; i < B; i++) { const y = h * (0.22 + 0.72 * (i / B)), a = r() * 6.28, L = (0.5 + r() * 1.7) * (1.2 - y / h), up = -0.25 + r() * 0.6, d = nrm([Math.sin(a), up, Math.cos(a)]), c: V3 = [Math.sin((y / h) * 2 + seed) * 0.25 * (y / h), y, 0]; if (near) m.tube([c, add(c, d, L * 0.5), add(add(c, d, L), [0, -0.12 * L, 0])], [0.07, 0.045, 0.012], 4, 2.4, 0.9); m.branch(add(c, d, L * 0.35), d, L * 1.3, L * 0.8, 0.12, r() * 3, CELL.dead, 1, 0.9, c, 0.15, 0.1); }
  return m.build();
}

export interface Variant { near: () => THREE.BufferGeometry; mid: () => THREE.BufferGeometry; w: number; h: number; cover: number }
const V = (f: (n: boolean) => THREE.BufferGeometry, w: number, h: number, cover: number): Variant => ({ near: once(() => f(true)), mid: once(() => f(false)), w, h, cover });
const con = (o: Omit<Conifer, 'seed'> & { seed: number }, cover = 1) => V((n) => conifer(o, n), o.spread * 2.5, o.h * 1.03, cover);
const SP = CELL.spruce, HE = CELL.hemlock, CE = CELL.cedar, PI = CELL.pine;
/** Every distinct tree in the forest. */
export const VARIANTS: Variant[] = [
  /* 0 spruce  */ con({ seed: 11, h: 24, r0: 0.3, spread: 3.3, start: 0.2, whorls: 42, per: 7, cell: SP, bark: 2, sag: [0.34, 0.02], lift: [0.05, 0.55], pow: 0.72, wide: 0.47, deadTo: 7, gappy: 0.12 }),
  /* 1 spruce  */ con({ seed: 12, h: 20, r0: 0.27, spread: 3.0, start: 0.07, whorls: 39, per: 8, cell: SP, bark: 2, sag: [0.4, 0.05], lift: [0.0, 0.6], pow: 0.85, wide: 0.47, deadTo: 2, gappy: 0.06 }),
  /* 2 hemlock */ con({ seed: 13, h: 23, r0: 0.28, spread: 3.5, start: 0.16, whorls: 39, per: 7, cell: HE, bark: 1, sag: [0.5, 0.35], lift: [0.2, 0.5], pow: 0.68, wide: 0.52, deadTo: 6, gappy: 0.14 }),
  /* 3 cedar   */ con({ seed: 14, h: 22, r0: 0.34, spread: 3.3, start: 0.1, whorls: 39, per: 7, cell: CE, bark: 1, sag: [0.62, 0.3], lift: [0.3, 0.6], pow: 0.78, wide: 0.56, deadTo: 3, gappy: 0.08, roots: 0.34 }),
  /* 4 douglas */ con({ seed: 23, h: 27, r0: 0.25, spread: 3.6, start: 0.4, whorls: 31, per: 6, cell: HE, bark: 1, sag: [0.3, 0.0], lift: [-0.05, 0.6], pow: 0.55, wide: 0.5, deadTo: 13, gappy: 0.22 }),
  /* 5 true fir*/ con({ seed: 24, h: 17, r0: 0.22, spread: 2.4, start: 0.06, whorls: 39, per: 8, cell: SP, bark: 2, sag: [0.18, 0.0], lift: [0.0, 0.5], pow: 0.9, wide: 0.52, deadTo: 1, gappy: 0.04 }),
  /* 6 fir     */ con({ seed: 25, h: 21, r0: 0.24, spread: 3.0, start: 0.27, whorls: 34, per: 7, cell: HE, bark: 1, sag: [0.32, 0.05], lift: [0.05, 0.55], pow: 0.7, wide: 0.5, deadTo: 8, gappy: 0.16 }),
  /* 7 pine    */ con({ seed: 31, h: 21, r0: 0.3, spread: 3.3, start: 0.5, whorls: 15, per: 6, cell: PI, bark: 1, sag: [-0.05, -0.12], lift: [0.1, 0.8], pow: 0.5, wide: 0.72, deadTo: 7, gappy: 0.25, lean: 2.4 }, 0.7),
  /* 8 pine    */ con({ seed: 32, h: 16, r0: 0.28, spread: 3.4, start: 0.28, whorls: 15, per: 6, cell: PI, bark: 1, sag: [-0.02, -0.15], lift: [0.1, 0.75], pow: 0.55, wide: 0.72, deadTo: 3, gappy: 0.24, lean: 3.4 }, 0.7),
  /* 9 maple   */ V((n) => broadleaf({ seed: 47, h: 14, r0: 0.24, fork: 0.42, limbs: 6, reach: 0.72, cell: CELL.maple, size: 1.75, cards: 260, crownY: 0.58, bark: 2 }, n), 11.5, 14, 0.9),
  /* 10 alder  */ V((n) => broadleaf({ seed: 48, h: 15, r0: 0.2, fork: 0.6, limbs: 7, reach: 0.42, cell: CELL.alder, size: 1.5, cards: 300, crownY: 0.64, bark: 2 }, n), 9, 15.5, 0.8),
  /* 11 snag   */ V((n) => snag(53, 13, 0.27, n), 5, 15, 0.1),
  /* 12 snag   */ V((n) => snag(54, 6.5, 0.3, n), 4, 8.5, 0.1),
];

/** Appearance of a particular tree, derived from where it stands. Ids, positions and trunk sizes stay as the world defines them. */
export function treeLook(t: Tree): { v: number; sx: number; sy: number; tint: V3 } {
  const a = hash2(Math.round(t.x * 10), Math.round(t.z * 10), 5), b = hash2(Math.round(t.z * 10), Math.round(t.x * 10), 6), stand = vnoise(t.x * 0.017, t.z * 0.017, 88), old = Math.min(1, Math.max(0, (Math.hypot(t.x, t.z) - 380) / 300)), high = Math.min(1, Math.max(0, (t.y - 26) / 26));
  let v = 0;
  if (t.kind === 0) { const k = a * 0.55 + stand * 0.45; v = high > 0.7 ? (k < 0.5 ? 1 : 0) : k < 0.34 ? 3 : k < 0.52 ? 2 : k < 0.74 ? 0 : 1; }
  else if (t.kind === 1) v = a < 0.38 ? 4 : a < 0.7 ? 6 : 5;
  else if (t.kind === 2) v = a < 0.55 && high < 0.6 ? 7 : 8;
  else if (t.kind === 3) v = a * 0.5 + stand * 0.5 < 0.5 ? 9 : 10;
  else v = a < 0.55 ? 11 : 12;
  const sx = t.s * (0.94 + b * 0.16), sy = t.s * (0.86 + b * 0.3) * (1 + old * 0.22 * (t.kind === 4 ? 0 : 1)) * (1 - high * 0.34), w = 0.8 + b * 0.42, warm = (a - 0.5) * 0.22;
  return { v, sx, sy, tint: [w * (1 + warm), w, w * (1 - warm * 0.6 + high * 0.08)] };
}

// ----- Rock and timber -----
function boulder(seed: number, detail: number, flat: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position as THREE.BufferAttribute, r = mulberry(seed), cuts = Array.from({ length: 13 }, () => ({ d: nrm([r() - 0.5, (r() - 0.5) * 1.3, r() - 0.5]), k: 0.56 + r() * 0.36 }));
  for (let i = 0; i < p.count; i++) {
    const v = nrm([p.getX(i), p.getY(i), p.getZ(i)]); let k = 1.06; for (const b of cuts) { const d = v[0] * b.d[0] + v[1] * b.d[1] + v[2] * b.d[2]; if (d > 0.01) { const c = b.k / d, h = Math.max(0, 0.045 - Math.abs(k - c)) / 0.045; k = Math.min(k, c) - h * h * 0.008; } }
    k += (vnoise(v[0] * 4 + 9, v[1] * 4 + v[2] * 3 + 9, seed) - 0.5) * 0.1 - Math.pow(Math.max(0, 1 - Math.abs(vnoise(v[0] * 3.1 + 20, v[1] * 5 + v[2] * 3.3 + 20, seed + 4) * 2 - 1) * 7), 2) * 0.05 + (vnoise(v[0] * 11 + 30, v[1] * 11 + v[2] * 9 + 30, seed + 1) - 0.5) * 0.035; p.setXYZ(i, v[0] * k, v[1] * k * flat, v[2] * k);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal'); const w = mergeVertices(g, 1e-3); w.computeVertexNormals(); return w;
}
export const ROCKS = [once(() => boulder(5, 7, 0.72)), once(() => boulder(6, 7, 0.55)), once(() => boulder(8, 7, 0.95))], ROCKS_FAR = [once(() => boulder(5, 2, 0.72)), once(() => boulder(6, 2, 0.55)), once(() => boulder(8, 2, 0.95))];

/** A lighter boulder for hearths, chimneys and cairns. */
export const ROCKS_MID = once(() => boulder(5, 3, 0.72));

/** A fallen trunk of unit radius and length along z. uv1m runs round and along; aLayer picks bark, smooth weathered wood or broken ends. */
function trunk(seed: number, sides: number, bark: number) {
  const r = mulberry(seed), p: number[] = [], n: number[] = [], u: number[] = [], l: number[] = [], idx: number[] = [], rings = sides > 6 ? 12 : 4;
  const put = (v: V3, nn: V3, a: number, b: number, k: number) => { p.push(...v); n.push(...nn); u.push(a, b); l.push(k); return p.length / 3 - 1; };
  for (let j = 0; j <= rings; j++) { const t = j / rings, w = 1.06 - t * 0.28; for (let k = 0; k <= sides; k++) { const a = (k / sides) * 6.2832, b = 1 + (vnoise(Math.cos(a) * 1.5 + 5, t * 9 + Math.sin(a) * 1.5, seed) - 0.5) * 0.24; put([Math.cos(a) * w * b, Math.sin(a) * w * b + Math.sin(t * 5) * 0.06, t - 0.5], [Math.cos(a), Math.sin(a), 0], k / sides, t, bark); } }
  for (let j = 0; j < rings; j++) for (let k = 0; k < sides; k++) { const a = j * (sides + 1) + k, b = a + 1, c = a + sides + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  for (const [z, w, s] of [[-0.5, 1.06, -1], [0.5, 0.78, 1]] as const) { const c = put([0, 0, z + s * 0.004], [0, 0, s], 0.5, 0.5, 7), ring = Array.from({ length: sides + 1 }, (_, k) => { const a = (k / sides) * 6.2832; return put([Math.cos(a) * w, Math.sin(a) * w + (s > 0 ? Math.sin(5) * 0.06 : 0), z + s * r() * 0.02], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, s], 0.5 + Math.cos(a) * 0.1, 0.5 + Math.sin(a) * 0.02, 7); }); for (let k = 0; k < sides; k++) if (s < 0) idx.push(c, ring[k + 1], ring[k]); else idx.push(c, ring[k], ring[k + 1]); }
  // snapped branch stubs
  if (sides > 6) for (let i = 0; i < 9; i++) { const t = 0.15 + r() * 0.75, a = r() * 6.28, L = 1.3 + r() * 1.5, w = 0.12 + r() * 0.12, base = p.length / 3; for (let j = 0; j < 2; j++) for (let k = 0; k <= 5; k++) { const q = (k / 5) * 6.283, rr = (j ? 0.45 : 1) * w, d = j ? L : 0.7, tx = -Math.sin(a) * Math.cos(q) * rr, ty = Math.cos(a) * Math.cos(q) * rr; put([Math.cos(a) * d + tx, Math.sin(a) * d + ty, t - 0.5 + Math.sin(q) * rr * 0.045 + (j ? 0.012 : 0)], nrm([tx, ty, Math.sin(q) * w]), k / 5 * 0.3, j * 0.1, 6); } for (let k = 0; k < 5; k++) idx.push(base + k, base + k + 6, base + k + 1, base + k + 1, base + k + 6, base + k + 7); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv1m', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('aLayer', new THREE.Float32BufferAttribute(l, 1)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}
export const LOGS = [once(() => trunk(3, 14, 5)), once(() => trunk(4, 14, 6))], LOGS_FAR = [once(() => trunk(3, 6, 5)), once(() => trunk(4, 6, 6))];
/** What the saw leaves: a flared stump with a pale cut face. */
export const stumpGeo = once(() => {
  const p: number[] = [], n: number[] = [], u: number[] = [], l: number[] = [], idx: number[] = [], S = 18, put = (v: V3, nn: V3, a: number, b: number, k: number) => { p.push(...v); n.push(...nn); u.push(a, b); l.push(k); return p.length / 3 - 1; };
  [[-0.5, 1.9], [0, 1.5], [0.18, 1.15], [0.46, 1.0]].forEach(([y, w], j) => { for (let k = 0; k <= S; k++) { const a = (k / S) * 6.2832, b = w * (1 + 0.16 * Math.sin(a * 5) * (1 - j / 3.2)); put([Math.cos(a) * b, y, Math.sin(a) * b], nrm([Math.cos(a), 0.3 * (1 - j / 3), Math.sin(a)]), (k / S) * 2, y / 1.2, 5); } });
  for (let j = 0; j < 3; j++) for (let k = 0; k < S; k++) { const a = j * (S + 1) + k, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const c = put([0, 0.47, 0], [0, 1, 0], 0.5, 0.5, 7), ring = Array.from({ length: S + 1 }, (_, k) => { const a = (k / S) * 6.2832; return put([Math.cos(a) * (1 + 0.016 * Math.sin(a * 5)), 0.46, Math.sin(a)], [0, 1, 0], 0.5 + Math.cos(a) * 0.2, 0.5 + Math.sin(a) * 0.2, 7); }); for (let k = 0; k < S; k++) idx.push(c, ring[k + 1], ring[k]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv1m', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('aLayer', new THREE.Float32BufferAttribute(l, 1)); g.setIndex(idx); g.computeBoundingSphere(); return g;
});

// ----- Undergrowth -----
function fern(seed: number, fronds: number, segs: number) {
  const r = mulberry(seed), m = new Mesher(); for (let f = 0; f < fronds; f++) { const a = (f / fronds) * 6.283 + r() * 0.5, inner = f % 3 === 0, L = (inner ? 0.62 : 0.95) * (0.8 + r() * 0.4), lift = inner ? 1.15 : 0.72 + r() * 0.25; m.branch([Math.sin(a) * 0.03, 0.02, Math.cos(a) * 0.03], [Math.sin(a) * Math.cos(lift), Math.sin(lift), Math.cos(a) * Math.cos(lift)], L, L * 0.3, 0.62 + r() * 0.2, (r() - 0.5) * 0.5, CELL.fern, segs, 0.85, [0, -0.5, 0], 0.5, 0.1); } return m.build();
}
function bush(seed: number, n: number, cell: number, rad: number, h: number, size: number, segs: number) {
  const r = mulberry(seed), m = new Mesher(); for (let i = 0; i < n; i++) { const a = i * 2.4 + r() * 0.6, d = Math.sqrt((i + 0.5) / n) * rad, up = 0.35 + r() * 0.9, t = d / rad, y = h * (1 - t * t * 0.65) * (0.25 + r() * 0.55), S = size * (0.75 + r() * 0.5); m.branch([Math.sin(a) * d * 0.55, y * 0.55, Math.cos(a) * d * 0.55], nrm([Math.sin(a), up, Math.cos(a)]), S, S * 0.95, 0.25, (r() - 0.5) * 1.6, cell, segs, 0.45 + 0.55 * Math.min(1, t * 0.6 + y / h * 0.6), [0, -0.1, 0], 0.5, 0.12); } return m.build();
}
function cards(seed: number, n: number, cell: number, w: number, h: number, spread: number) {
  const r = mulberry(seed), m = new Mesher(); for (let i = 0; i < n; i++) { const a = (i / n) * 3.1416 + r() * 0.3; m.card([(r() - 0.5) * spread, -0.03, (r() - 0.5) * spread], a, (r() - 0.5) * 0.3, w * (0.85 + r() * 0.3), h * (0.85 + r() * 0.3), cell, 1, 1, nrm([(r() - 0.5) * 0.4, 1, (r() - 0.5) * 0.4])); } return m.build();
}
function flat(seed: number, n: number, cell: number, size: number, spread: number, y: number) {
  const r = mulberry(seed), m = new Mesher(); for (let i = 0; i < n; i++) m.card([(r() - 0.5) * spread, y + r() * y, (r() - 0.5) * spread], r() * 6.28, 1.42 + r() * 0.1, size * (0.8 + r() * 0.4), size * (0.8 + r() * 0.4), cell, 1, 0.05, [0, 1, 0]); return m.build();
}
export const COVER = {
  fern: [once(() => fern(71, 15, 4)), once(() => fern(71, 8, 2))], fern2: [once(() => fern(72, 10, 4)), once(() => fern(72, 6, 2))],
  salal: [once(() => bush(83, 26, CELL.salal, 0.75, 0.75, 0.62, 2)), once(() => bush(83, 10, CELL.salal, 0.75, 0.8, 0.95, 1))], huckle: [once(() => bush(84, 24, CELL.huckle, 0.7, 1.25, 0.72, 2)), once(() => bush(84, 9, CELL.huckle, 0.7, 1.25, 1.05, 1))],
  sapling: [once(() => conifer({ seed: 91, h: 2.6, r0: 0.028, spread: 0.85, start: 0.05, whorls: 14, per: 6, cell: HE, bark: 2, sag: [0.3, 0], lift: [0.1, 0.6], pow: 0.9, wide: 0.5, deadTo: 0, gappy: 0.05, roots: 0 }, false))], sapling2: [once(() => conifer({ seed: 92, h: 3.4, r0: 0.035, spread: 0.95, start: 0.03, whorls: 18, per: 6, cell: SP, bark: 2, sag: [0.25, 0], lift: [0.05, 0.5], pow: 0.9, wide: 0.47, deadTo: 0, gappy: 0.05, roots: 0 }, false))],
  rosette: [once(() => flat(95, 3, CELL.rosette, 0.55, 0.6, 0.05))], debris: [once(() => flat(96, 2, CELL.debris, 0.9, 0.5, 0.018))],
  deadwood: [once(() => { const r = mulberry(97), m = new Mesher(); for (let i = 0; i < 2; i++) { const a = r() * 6.28, L = 1 + r() * 1.3; const at = (t: number, off: number): V3 => [Math.sin(a) * L * t + Math.cos(a) * off, 0.035 + 0.07 * Math.sin(t * 3), Math.cos(a) * L * t - Math.sin(a) * off]; m.tube([at(0, 0), at(0.28, 0.07), at(0.52, -0.05), at(0.78, 0.06), at(1, -0.03)], [0.026, 0.022, 0.018, 0.012, 0.005], 5, 1, 0.75); m.branch([Math.sin(a) * L * 0.2, 0.1, Math.cos(a) * L * 0.2], [Math.sin(a), 0.1, Math.cos(a)], L, L * 0.7, 0.12, (r() - 0.5) * 0.8, CELL.dead, 2, 0.8, [0, -1, 0], 0.1, 0.1); } return m.build(); })],
  meadow: [once(() => cards(98, 4, CELL.meadow, 0.95, 0.85, 0.4))], sedge: [once(() => cards(99, 4, CELL.grass, 0.9, 0.6, 0.35))], flower: [once(() => cards(100, 3, CELL.flower, 0.8, 0.8, 0.35))], reed: [once(() => cards(101, 7, CELL.reed, 0.62, 1.5, 1.3))],
};
export type CoverKind = keyof typeof COVER;
/** A clump of separate bending blades for the ground around the player. */
export const bladeGeo = (N: number, seg: number, thick = 1) => {
  const r = mulberry(97), m = new Mesher();
  for (let b = 0; b < N; b++) { const a = r() * 6.28, o: V3 = [(r() - 0.5) * 0.5, -0.02, (r() - 0.5) * 0.5], h = 0.13 + r() * r() * 0.34, lean = h * (0.25 + r() * 0.75), w = (0.0035 + r() * 0.0045) * thick, d: V3 = [Math.sin(a), 0, Math.cos(a)], s: V3 = [d[2], 0, -d[0]], base = m.p.length / 3, sh = 0.75 + r() * 0.5;
    for (let j = 0; j <= seg; j++) { const t = j / seg, c: V3 = [o[0] + d[0] * lean * t * t, o[1] + h * (t - 0.25 * t * t), o[2] + d[2] * lean * t * t], n = nrm([d[0] * 0.5 * t, 1, d[2] * 0.5 * t]), W = w * (1 - t * t * 0.92); m.v(add(c, s, W), nrm(add(n, s, 0.35)), 0, t, 3, (0.35 + 0.65 * t) * sh, t * 0.7); m.v(add(c, s, -W), nrm(add(n, s, -0.35)), 1, t, 3, (0.35 + 0.65 * t) * sh, t * 0.7); }
    for (let j = 0; j < seg; j++) { const k = base + j * 2; m.i.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  return m.build();
};
