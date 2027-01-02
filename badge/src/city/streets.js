// Road surface, kerbs, sidewalks, markings, patches and ironwork.
import * as THREE from 'three';
import { GB, RNG } from '../geo.js';
import { V, H, SW, CURB, BLOCKS, OUT, SQUARE } from './layout.js';
import { groundMaterial, walkMaterial, paintMaterial, plain } from '../materials.js';
import { enhance } from '../engine.js';

const white = [.56, .56, .53, .6, 0, 0], yellow = [.62, .36, .035, .6, 0, 0];
/** horizontal quad helper: centre, half sizes, rotation */
export function flat(g, x, z, hx, hz, y = .004, a = 0, u = [0, 0, 1, 1]) { const c = Math.cos(a), s = Math.sin(a), P = (i, j) => [x + i * c + j * s, y, z - i * s + j * c]; g.quad(P(-hx, hz), P(hx, hz), P(hx, -hz), P(-hx, -hz), [0, 1, 0], [u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[3]]); }

export function buildStreets(city, tx) {
  const { scene, hideInRefl } = city, rng = RNG(77), add = (g, m, cast = false, recv = true) => { const o = g.mesh(m, cast, recv); scene.add(o); hideInRefl.push(o); return o; };
  // asphalt: tessellated coarsely so aerial perspective interpolates well
  const as = new GB(), N = 8, L = 420; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = -L + i * 2 * L / N, b = -L + j * 2 * L / N, d = 2 * L / N; as.quad([a, 0, b + d], [a + d, 0, b + d], [a + d, 0, b], [a, 0, b], [0, 1, 0], [a, -b - d, a + d, -b - d, a + d, -b, a, -b]); }
  add(as, city.mats.asphalt = groundMaterial(tx));

  // sidewalks with rounded corners, granite kerb
  const walk = new GB(), kerb = new GB(); walk.set(1, .995, .985); kerb.set(.78, .77, .76);
  for (const b of BLOCKS) {
    const ring = (o, R) => { const p = []; for (const [cx, cz, a0] of [[b.x1 - 4, b.z1 - 4, 0], [b.x0 + 4, b.z1 - 4, 90], [b.x0 + 4, b.z0 + 4, 180], [b.x1 - 4, b.z0 + 4, 270]]) for (let i = 0; i <= 7; i++) { const a = (a0 + i * 90 / 7) * Math.PI / 180; p.push([cx + Math.cos(a) * R, cz + Math.sin(a) * R]); } return p; };
    const A = ring(0, 4), B = ring(0, 3.84), n = A.length, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; let run = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [ax, az] = A[i], [bx, bz] = A[j], [cx2, cz2] = B[j], [dx, dz] = B[i], l = Math.hypot(bx - ax, bz - az), nx = (bz - az) / l, nz = -(bx - ax) / l;
      kerb.quad([bx, 0, bz], [ax, 0, az], [ax, CURB - .02, az], [bx, CURB - .02, bz], [nx, 0, nz], [run + l, 0, run, 0, run, CURB, run + l, CURB]);
      kerb.quad([bx, CURB - .02, bz], [ax, CURB - .02, az], [dx + (ax - dx) * .85, CURB, dz + (az - dz) * .85], [cx2 + (bx - cx2) * .85, CURB, cz2 + (bz - cz2) * .85], [nx * .7, .7, nz * .7], [run + l, 0, run, 0, run, .03, run + l, .03]);
      kerb.quad([cx2 + (bx - cx2) * .85, CURB, cz2 + (bz - cz2) * .85], [dx + (ax - dx) * .85, CURB, dz + (az - dz) * .85], [dx, CURB, dz], [cx2, CURB, cz2], [0, 1, 0], [run + l, 0, run, 0, run, .15, run + l, .15]); run += l;
      if (b !== SQUARE) walk.tri([cx, CURB, cz], [cx2, CURB, cz2], [dx, CURB, dz], [0, 1, 0], [cx, -cz, cx2, -cz2, dx, -dz]);
      else { const q = (x, z) => [Math.min(Math.max(x, b.x0 + 4.6), b.x1 - 4.6), Math.min(Math.max(z, b.z0 + 4.6), b.z1 - 4.6)], [ex, ez] = q(cx2, cz2), [fx, fz] = q(dx, dz); walk.quad([cx2, CURB, cz2], [dx, CURB, dz], [fx, CURB, fz], [ex, CURB, ez], [0, 1, 0], [cx2, -cz2, dx, -dz, fx, -fz, ex, -ez]); }
    }
  }
  const wm = city.mats.walk = walkMaterial(tx); add(walk, wm); add(kerb, walkMaterial(tx, 'granite', 1.8));

  // ---- markings
  const p = new GB(), dark = new GB(); const line = (x0, z0, x1, z1, w, c) => { p.col = c; const l = Math.hypot(x1 - x0, z1 - z0); flat(p, (x0 + x1) / 2, (z0 + z1) / 2, l / 2, w / 2, .004, -Math.atan2(z1 - z0, x1 - x0)); };
  const roads = [...V.map(v => ({ ns: 1, c: v.x, w: v.w, cross: H.map(h => [h.z, h.w]), a: OUT.z0, b: OUT.z1 })), ...H.map(h => ({ ns: 0, c: h.z, w: h.w, cross: V.map(v => [v.x, v.w]), a: OUT.x0, b: OUT.x1 }))];
  city.segs = [];
  for (const r of roads) {
    const P = (along, across) => r.ns ? [r.c + across, along] : [along, r.c + across], ln = (a0, c0, a1, c1, w, col) => { const a = P(a0, c0), b = P(a1, c1); line(a[0], a[1], b[0], b[1], w, col); }, big = r.w > 7; let s = r.a;
    const cuts = [...r.cross.map(([c, w]) => [c - w, c + w]), [r.b, r.b]];
    for (let k = 0; k < cuts.length; k++) {
      const e = cuts[k][0], first = k === 0, last = k === cuts.length - 1, a = s + (first ? 0 : 6.6), b = e - (last ? 0 : 6.6); city.segs.push({ ns: r.ns, c: r.c, w: r.w, a: s, b: e, first, last });
      ln(a, -.11, b, -.11, .11, yellow); ln(a, .11, b, .11, .11, yellow);
      if (big) for (let t = a + 1; t < b - 3; t += 9) for (const q of [-3.3, 3.3]) ln(t, q, t + 3, q, .11, white);
      const park = big ? 6.6 : 3.4; for (const q of [-1, 1]) { ln(a + 7, q * park, b - 7, q * park, .10, white); for (let t = a + 7; t < b - 6; t += 6.4) ln(t, q * park, t, q * (r.w - .5), .10, white); }
      // stop lines, crosswalks (drive on the right)
      const cw = (at, dir) => { const i0 = at + dir * 1.1, i1 = at + dir * 4.1; for (let q = -r.w + .6; q < r.w - .3; q += 1.15) ln(i0, q + .25, i1, q + .25, .52, white); const side = r.ns ? dir : -dir, x0 = side * .25, x1 = side * (park - .1); ln(at + dir * 5.4, x0, at + dir * 5.4, x1, .45, white); if (big) { arrow(P(at + dir * 11, side * 1.65), (r.ns ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2)), 1); arrow(P(at + dir * 11, side * 4.95), (r.ns ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2)), 0); } };
      if (!first) cw(s, 1); if (!last) cw(e, -1);
      // tyre-darkened lanes, utility cuts and sealed cracks
      for (const q of big ? [1.65, 4.95] : [1.7]) for (const sg of [-1, 1]) { dark.set(.011, .011, .011, .55); const a2 = P((a + b) / 2, sg * (q - .8)), b2 = P((a + b) / 2, sg * (q + .8)); for (const t of [a2, b2]) r.ns ? flat(dark, t[0], t[1], .26, (b - a) / 2, .0022) : flat(dark, t[0], t[1], (b - a) / 2, .26, .0022); }
      for (let i = 0; i < (b - a) / 15; i++) { const t = rng.r(a + 3, b - 3), q = rng.r(-r.w + 1.5, r.w - 1.5), hx = rng.r(.6, 1.9), hz = rng.r(.7, 3.6); dark.set(...(rng.chance(.7) ? [.012, .012, .0125] : [.05, .049, .046]), .8); const c = P(t, q); flat(dark, c[0], c[1], r.ns ? hx : hz, r.ns ? hz : hx, .0028); }
      for (let i = 0; i < (b - a) / 9; i++) { let t = rng.r(a, b), q = rng.r(-r.w + 1, r.w - 1), ang = rng.r(0, 6.3); dark.set(.006, .006, .006, .35); for (let j = 0; j < 9; j++) { const l = rng.r(.35, .8), t2 = t + Math.cos(ang) * l, q2 = q + Math.sin(ang) * l; if (Math.abs(q2) > r.w - .4) break; const A0 = P(t, q), B0 = P(t2, q2); const lx = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]); flat(dark, (A0[0] + B0[0]) / 2, (A0[1] + B0[1]) / 2, lx / 2 + .02, rng.r(.02, .045), .0031, -Math.atan2(B0[1] - A0[1], B0[0] - A0[0])); t = t2; q = q2; ang += rng.r(-.6, .6); } }
      s = cuts[k][1];
    }
  }
  function arrow(c, a, left) { // points away from the driver toward the junction
    p.col = white; const R = (x, z) => [c[0] + x * Math.cos(a) + z * Math.sin(a), .004, c[1] - x * Math.sin(a) + z * Math.cos(a)], n = [0, 1, 0], t = (A, B, C) => p.tri(R(...A), R(...B), R(...C), n, [0, 0, 1, 0, 0, 1]), q = (x0, z0, x1, z1) => p.quad(R(x0, z1), R(x1, z1), R(x1, z0), R(x0, z0), n, [0, 0, 1, 0, 1, 1, 0, 1]);
    q(-.07, -.6, .07, 1.6); t([-.32, -.6], [.32, -.6], [0, -1.7]); if (left) { q(-.55, .5, 0, .66); t([-.55, .18], [-.55, .98], [-1.15, .58]); } else { q(0, .5, .55, .66); t([.55, .98], [.55, .18], [1.15, .58]); }
  }
  const pm = city.mats.paint = paintMaterial(); add(dark, (() => { const m = paintMaterial(); m.opacity = .32; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m; })()).renderOrder = 1; add(p, pm).renderOrder = 2;

  // ---- manholes, drains, tactile pads
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const x = cv.getContext('2d'); x.fillStyle = '#26241f'; x.fillRect(0, 0, 512, 256); x.translate(128, 128); x.fillStyle = '#4a4741'; x.beginPath(); x.arc(0, 0, 126, 0, 7); x.fill(); x.fillStyle = '#2c2a26'; x.beginPath(); x.arc(0, 0, 112, 0, 7); x.fill(); x.fillStyle = '#58544c'; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) if (Math.hypot(i, j) < 6.2 && Math.hypot(i, j) > 2.6) x.fillRect(i * 16 - 5, j * 16 - 5, 10, 10); x.beginPath(); x.arc(0, 0, 36, 0, 7); x.fill(); x.fillStyle = '#1b1a17'; x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.fillText('WESTBRIDGE', 0, -4); x.fillText('SEWER', 0, 14); x.setTransform(1, 0, 0, 1, 256, 0); x.fillStyle = '#3d3b36'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#050505'; for (let i = 0; i < 9; i++) x.fillRect(18, 16 + i * 26, 220, 14);
  const ct = new THREE.CanvasTexture(cv); ct.colorSpace = THREE.SRGBColorSpace; ct.anisotropy = 8; ct.generateMipmaps = true; const im = enhance(new THREE.MeshStandardMaterial({ map: ct, roughness: .48, metalness: .55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -5 }), { key: 'iron', vc: true, frough: 'roughnessFactor=mix(roughnessFactor,.18,uWet);' }); const ir = new GB();
  const disc = (X, Z, r) => { const k = 20; for (let i = 0; i < k; i++) { const a = i / k * 6.2832, b = (i + 1) / k * 6.2832; ir.tri([X, .005, Z], [X + Math.cos(b) * r, .005, Z + Math.sin(b) * r], [X + Math.cos(a) * r, .005, Z + Math.sin(a) * r], [0, 1, 0], [.25, .5, .25 + Math.cos(b) * .245, .5 + Math.sin(b) * .49, .25 + Math.cos(a) * .245, .5 + Math.sin(a) * .49]); } };
  for (const s of city.segs) { const at = (t, q) => s.ns ? [s.c + q, t] : [t, s.c + q]; for (let t = s.a + rng.r(9, 20); t < s.b - 8; t += rng.r(22, 40)) disc(...at(t, rng.pick([-1, 1]) * (s.w > 7 ? rng.pick([1.65, 4.9]) : 1.7) + rng.r(-.3, .3)), .36); for (const e of [s.a + 8, s.b - 8]) for (const q of [-1, 1]) { const c = at(e, q * (s.w - .28)); flat(ir, c[0], c[1], s.ns ? .24 : .5, s.ns ? .5 : .24, .005, 0, [.5, 0, 1, 1]); } } add(ir, im);
  const tp = new GB(); tp.set(.50, .30, .05, .8); for (const b of BLOCKS) for (const [X, sx] of [[b.x0, 1], [b.x1, -1]]) for (const [Z, sz] of [[b.z0, 1], [b.z1, -1]]) { if (X < OUT.x0 + 1 || X > OUT.x1 - 1 || Z < OUT.z0 + 1 || Z > OUT.z1 - 1) continue; flat(tp, X + sx * .85, Z + sz * 4.6, .45, .8, CURB + .006); flat(tp, X + sx * 4.6, Z + sz * .85, .8, .45, CURB + .006); }
  const tm = plain('tactile', 0xffffff, .75); tm.polygonOffset = true; tm.polygonOffsetFactor = -2; tm.polygonOffsetUnits = -3; add(tp, tm);
}
