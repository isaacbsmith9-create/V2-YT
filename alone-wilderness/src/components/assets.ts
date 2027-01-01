// Shared procedural geometry, textures and materials. Nothing here loads external files.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry } from '../game/rng';

export const wind = { uTime: { value: 0 }, uWind: { value: 0.3 } };
/** Shared look-and-feel uniforms written once per frame by Atmosphere. */
export const env = {
  uHorizon: { value: new THREE.Color('#b9cdd6') }, uZenith: { value: new THREE.Color('#4d83b8') },
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.4) }, uSunColor: { value: new THREE.Color('#fff1d8') },
  uMoonDir: { value: new THREE.Vector3(-0.5, 0.6, -0.4) },
  uCloud: { value: 0.2 }, uCloudLit: { value: new THREE.Color('#ffffff') }, uCloudDark: { value: new THREE.Color('#9fb0bb') },
  uStars: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uFlash: { value: 0 },
  uEye: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector2(30, 260) },
};

/** Adds wind sway to a material: vertices move more the higher they are. */
export function windify(mat: THREE.Material, amp: number): THREE.Material {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uTime;
    shader.uniforms.uWind = wind.uWind;
    shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hgt = max(position.y, 0.0);
      float sway = sin(uTime * 1.7 + ip.x * 0.37 + ip.z * 0.21) * (0.35 + uWind) + sin(uTime * 3.1 + ip.z * 0.9) * 0.15 * uWind;
      transformed.x += sway * hgt * ${amp.toFixed(4)};
      transformed.z += sway * hgt * ${(amp * 0.6).toFixed(4)};`,
    );
  };
  mat.customProgramCacheKey = () => `wind-${amp}`;
  return mat;
}

/** Merge primitive parts into one geometry with per-vertex colour. */
export function mergeParts(parts: { geo: THREE.BufferGeometry; color: number; pos?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] }[]): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.pos ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    const c = new THREE.Color(p.color);
    const cols = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < cols.length; i += 3) { cols[i] = c.r; cols[i + 1] = c.g; cols[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    list.push(g);
  }
  return mergeGeometries(list, false)!;
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ----- Foliage atlas: conifer spray, leaf cluster, pine tuft and bark share one texture and one material -----
const A = 512;
function needles(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, needle: number, r: () => number, hue: number) {
  const steps = Math.floor(len / 2.4);
  for (let i = 0; i < steps; i++) {
    const t = i / steps, px = x + Math.cos(ang) * len * t, py = y + Math.sin(ang) * len * t;
    for (const side of [-1, 1]) {
      const a = ang + side * (0.75 + r() * 0.5), l = needle * (1 - t * 0.55) * (0.75 + r() * 0.5);
      ctx.strokeStyle = `hsl(${hue + r() * 20}, ${15 + r() * 11}%, ${23 + r() * 17 + t * 9}%)`;
      ctx.lineWidth = 1.6 + r() * 1.3;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); ctx.stroke();
    }
  }
}
export const foliageTexture = once(() => {
  const t = canvasTexture(A * 2, A * 2, (ctx) => {
    const r = mulberry(4242);
    ctx.lineCap = 'round';
    // Transparent texels still carry green so mipmaps do not grow dark halos.
    ctx.fillStyle = 'rgba(52,70,44,0.004)'; ctx.fillRect(0, 0, A * 2, A * 2);
    // Top-left: conifer spray, base at left edge, tip at right
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, A, A); ctx.clip();
    ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, A / 2); ctx.lineTo(A * 0.93, A / 2); ctx.stroke();
    for (let i = 0; i < 26; i++) {
      const t2 = 0.04 + (i / 26) * 0.9, side = i % 2 ? 1 : -1;
      const len = (1 - Math.pow(t2, 1.5)) * A * 0.44 * (0.8 + r() * 0.3) + 22;
      needles(ctx, A * t2, A / 2, side * (0.95 - t2 * 0.35 + r() * 0.2), len, 19, r, 78);
    }
    needles(ctx, 0, A / 2, 0, A * 0.97, 22, r, 80);
    ctx.restore();
    // Top-right: broadleaf cluster
    ctx.save(); ctx.beginPath(); ctx.rect(A, 0, A, A); ctx.clip();
    for (let i = 0; i < 230; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * A * 0.42, x = A * 1.5 + Math.cos(a) * d, y = A / 2 + Math.sin(a) * d, sz = 17 + r() * 17;
      ctx.save(); ctx.translate(x, y); ctx.rotate(r() * 6.28);
      const l = 25 + r() * 24 - (d / A) * 8;
      ctx.fillStyle = `hsl(${62 + r() * 22}, ${25 + r() * 13}%, ${l}%)`;
      ctx.beginPath(); ctx.moveTo(-sz, 0); ctx.quadraticCurveTo(0, -sz * 0.72, sz, 0); ctx.quadraticCurveTo(0, sz * 0.72, -sz, 0); ctx.fill();
      ctx.strokeStyle = `hsla(74, 30%, ${l + 13}%, 0.7)`; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-sz, 0); ctx.lineTo(sz, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // Bottom-left: bark
    ctx.save(); ctx.beginPath(); ctx.rect(0, A, A, A); ctx.clip();
    ctx.fillStyle = '#6a5646'; ctx.fillRect(0, A, A, A);
    for (let i = 0; i < 520; i++) {
      const x = r() * A, y = A + r() * A, h = 30 + r() * 110, l = 18 + r() * 28;
      ctx.strokeStyle = `hsla(${22 + r() * 14}, ${14 + r() * 14}%, ${l}%, 0.75)`; ctx.lineWidth = 2 + r() * 7;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + (r() - 0.5) * 20, y + h / 2, x + (r() - 0.5) * 14, y + h); ctx.stroke();
    }
    ctx.restore();
    // Bottom-right: pine tuft
    ctx.save(); ctx.beginPath(); ctx.rect(A, A, A, A); ctx.clip();
    for (let k = 0; k < 15; k++) {
      const cx = A * 1.5 + (r() - 0.5) * A * 0.62, cy = A * 1.5 + (r() - 0.5) * A * 0.56;
      for (let i = 0; i < 70; i++) {
        const a = r() * 6.28, l = A * (0.07 + r() * 0.11);
        ctx.strokeStyle = `hsl(${70 + r() * 18}, ${17 + r() * 11}%, ${25 + r() * 21}%)`; ctx.lineWidth = 1.8 + r() * 1.6;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l * 0.8); ctx.stroke();
      }
    }
    ctx.restore();
  });
  t.anisotropy = 4;
  return t;
});

/** Curved fern frond, base at the bottom centre. */
export const fernTexture = once(() => canvasTexture(128, 256, (ctx) => {
  const r = mulberry(29);
  ctx.lineCap = 'round';
  ctx.fillStyle = 'rgba(70,96,48,0.004)'; ctx.fillRect(0, 0, 128, 256);
  ctx.strokeStyle = '#5b6b35'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(64, 256); ctx.lineTo(64, 8); ctx.stroke();
  for (let i = 0; i < 46; i++) {
    const t = i / 46, y = 246 - t * 236, len = Math.sin(Math.min(1, t * 1.5 + 0.25) * Math.PI * 0.62) * 58 * (1 - t * 0.72);
    for (const s of [-1, 1]) {
      ctx.fillStyle = `hsl(${74 + r() * 14}, ${27 + r() * 10}%, ${27 + r() * 15}%)`;
      ctx.beginPath(); ctx.moveTo(64, y - 3.5); ctx.quadraticCurveTo(64 + s * len * 0.6, y - 9, 64 + s * len, y - 10); ctx.quadraticCurveTo(64 + s * len * 0.5, y + 3, 64, y + 3.5); ctx.fill();
    }
  }
}));

/** Tiling noise used for ground, rock and wood detail. R: blotches, G: grain, B: needle litter. */
export const detailTexture = once(() => {
  const N = 512, r = mulberry(907);
  const grid = (c: number) => { const g = new Float32Array(c * c); for (let i = 0; i < g.length; i++) g[i] = r(); return g; };
  const layers = [8, 16, 32, 64, 128].map((c) => ({ c, g: grid(c) }));
  const sample = (l: { c: number; g: Float32Array }, u: number, v: number) => {
    const x = u * l.c, y = v * l.c, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) => l.g[((j + l.c) % l.c) * l.c + ((i + l.c) % l.c)];
    return (at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy;
  };
  const litter = document.createElement('canvas'); litter.width = litter.height = N;
  const lc = litter.getContext('2d')!;
  lc.fillStyle = '#6a6a6a'; lc.fillRect(0, 0, N, N); lc.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = r() * N, y = r() * N, a = r() * 6.28, l = 4 + r() * 11, g = Math.floor(50 + r() * 190);
    lc.strokeStyle = `rgb(${g},${g},${g})`; lc.lineWidth = 0.8 + r() * 1.6;
    for (const ox of [0, x < 12 ? N : x > N - 12 ? -N : 0]) for (const oy of [0, y < 12 ? N : y > N - 12 ? -N : 0]) {
      lc.beginPath(); lc.moveTo(x + ox, y + oy); lc.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); lc.stroke();
    }
  }
  const ld = lc.getImageData(0, 0, N, N).data;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    data[i] = 255 * (sample(layers[0], u, v) * 0.45 + sample(layers[1], u, v) * 0.3 + sample(layers[2], u, v) * 0.25);
    data[i + 1] = 255 * (sample(layers[3], u, v) * 0.45 + sample(layers[4], u, v) * 0.35 + r() * 0.2);
    data[i + 2] = ld[i]; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
});

/** Ripple normal map for water surfaces (generated from a height field). */
export const waterNormalTexture = once(() => {
  const N = 128;
  const h = new Float32Array(N * N);
  const r = mulberry(77);
  const bumps = Array.from({ length: 40 }, () => ({ x: r() * N, y: r() * N, a: 0.4 + r() * 0.6, s: 6 + r() * 12 }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const b of bumps) {
      const dx = Math.min(Math.abs(x - b.x), N - Math.abs(x - b.x));
      const dy = Math.min(Math.abs(y - b.y), N - Math.abs(y - b.y));
      v += Math.exp(-(dx * dx + dy * dy) / (b.s * b.s)) * b.a;
    }
    h[y * N + x] = v;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const hl = h[y * N + ((x - 1 + N) % N)], hr = h[y * N + ((x + 1) % N)];
    const hd = h[((y - 1 + N) % N) * N + x], hu = h[((y + 1) % N) * N + x];
    const nx = (hl - hr) * 2.2, ny = (hd - hu) * 2.2, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255;
    data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
});

export function once<T>(fn: () => T): () => T {
  let v: T | undefined;
  return () => (v === undefined ? (v = fn()) : v);
}

// ----- Tree and plant geometry -----
type V3 = [number, number, number];
/** Small quad/strip builder writing position, normal, uv and colour. */
class Mesher {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = [];
  vert(p: V3, n: V3, uv: [number, number], c: V3) { this.p.push(...p); this.n.push(...n); this.u.push(...uv); this.c.push(...c); }
  quad(a: V3, b: V3, c: V3, d: V3, na: V3, nb: V3, uv: [number, number, number, number], ca: V3, cb: V3) {
    // a,b = base edge; c,d = far edge (c beyond b, d beyond a)
    const [u0, v0, u1, v1] = uv;
    const A1 = () => this.vert(a, na, [u0, v0], ca), B1 = () => this.vert(b, na, [u0, v1], ca);
    const C1 = () => this.vert(c, nb, [u1, v1], cb), D1 = () => this.vert(d, nb, [u1, v0], cb);
    A1(); B1(); C1(); A1(); C1(); D1();
  }
  tube(pts0: V3[], radii0: number[], sides: number, shade = 1) {
    // Split long runs so the bark keeps its scale; alternate segments mirror the texture.
    const pts: V3[] = [], radii: number[] = [];
    for (let i = 0; i < pts0.length - 1; i++) {
      const a = pts0[i], b = pts0[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2.1));
      for (let k = 0; k < n; k++) { const t = k / n; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); radii.push(radii0[i] + (radii0[i + 1] - radii0[i]) * t); }
    }
    pts.push(pts0[pts0.length - 1]); radii.push(radii0[radii0.length - 1]);
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < sides; k++) {
      const ring = (j: number, kk: number): [V3, V3] => {
        const a = (kk / sides) * Math.PI * 2, n: V3 = [Math.cos(a), 0.1, Math.sin(a)];
        return [[pts[j][0] + n[0] * radii[j], pts[j][1], pts[j][2] + n[2] * radii[j]], n];
      };
      const [a, na] = ring(i, k), [b, nb] = ring(i, k + 1), [c, nc] = ring(i + 1, k + 1), [d, nd] = ring(i + 1, k);
      const u0 = (k / sides) * 0.5, u1 = ((k + 1) / sides) * 0.5, v0 = i % 2 ? 0.49 : 0.01, v1 = i % 2 ? 0.01 : 0.49, col: V3 = [shade, shade, shade];
      for (const [p, n, uv] of [[a, na, [u0, v0]], [d, nd, [u0, v1]], [c, nc, [u1, v1]], [a, na, [u0, v0]], [c, nc, [u1, v1]], [b, nb, [u1, v0]]] as [V3, V3, [number, number]][]) this.vert(p, n, uv, col);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
const nrm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const UV_SPRAY: [number, number, number, number] = [0.004, 0.504, 0.496, 0.996];
const UV_LEAF: [number, number, number, number] = [0.504, 0.504, 0.996, 0.996];
const UV_PINE: [number, number, number, number] = [0.504, 0.004, 0.996, 0.496];

/** A branch spray folded along its spine so it reads from every angle. */
function spray(m: Mesher, o: V3, yaw: number, len: number, wid: number, droop: number, tone: number, tint: V3) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw), sx = Math.cos(yaw), sz = -Math.sin(yaw);
  const tip: V3 = [o[0] + dx * len * Math.cos(droop), o[1] - Math.sin(droop) * len, o[2] + dz * len * Math.cos(droop)];
  const up: V3 = nrm([dx * 0.45, 0.85, dz * 0.45]), out: V3 = nrm([dx * 0.8, 0.55, dz * 0.8]);
  const ca: V3 = [tint[0] * tone * 0.5, tint[1] * tone * 0.5, tint[2] * tone * 0.5], cb: V3 = [tint[0] * tone, tint[1] * tone, tint[2] * tone];
  const [u0, v0, u1, v1] = UV_SPRAY, vm = (v0 + v1) / 2, fold = wid * 0.42;
  for (const s of [-1, 1]) {
    const e0: V3 = [o[0] + sx * wid * 0.5 * s, o[1] - fold, o[2] + sz * wid * 0.5 * s], e1: V3 = [tip[0] + sx * wid * 0.5 * s, tip[1] - fold, tip[2] + sz * wid * 0.5 * s];
    m.quad(o, e0, e1, tip, up, out, [u0, vm, u1, s < 0 ? v0 : v1], ca, cb);
  }
}
function card(m: Mesher, c: V3, size: number, yaw: number, tilt: number, n: V3, uv: [number, number, number, number], col: V3) {
  const rx: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)], uy: V3 = [Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)];
  const pt = (a: number, b: number): V3 => [c[0] + (rx[0] * a + uy[0] * b) * size, c[1] + (rx[1] * a + uy[1] * b) * size, c[2] + (rx[2] * a + uy[2] * b) * size];
  const lo: V3 = [col[0] * 0.68, col[1] * 0.68, col[2] * 0.68];
  m.quad(pt(-0.5, -0.5), pt(0.5, -0.5), pt(0.5, 0.5), pt(-0.5, 0.5), n, n, uv, lo, col);
}
function conifer(seed: number, h: number, spread: number, r0: number, levels: number, per: number, start: number, tint: V3) {
  const r = mulberry(seed), m = new Mesher();
  m.tube([[0, -0.4, 0], [0.03, h * 0.3, 0], [0, h * 0.65, 0.03], [0, h * 0.98, 0]], [r0 * 1.25, r0 * 0.85, r0 * 0.45, 0.02], 7);
  for (let i = 0; i < levels; i++) {
    const t = i / (levels - 1), y = h * (start + (1 - start) * t * 0.985);
    const len = spread * Math.pow(1 - t, 0.82) * (0.82 + r() * 0.3) + 0.3, n = Math.max(4, Math.round(per * (1 - t * 0.45)));
    for (let k = 0; k < n; k++) spray(m, [0, y + (r() - 0.5) * 0.35, 0], (k / n) * 6.283 + i * 2.4 + r() * 0.5, len * (0.8 + r() * 0.35), len * 0.6, 0.5 - t * 0.75 + (r() - 0.5) * 0.25, 0.72 + t * 0.4 + r() * 0.16, tint);
  }
  return m.build();
}

export const geo = {
  spruce: once(() => conifer(11, 17, 2.9, 0.3, 27, 9, 0.19, [0.92, 0.98, 0.95])),
  fir: once(() => conifer(23, 13, 2.35, 0.24, 22, 9, 0.16, [1.02, 1.05, 0.93])),
  pine: once(() => {
    const r = mulberry(31), m = new Mesher(), h = 18;
    m.tube([[0, -0.4, 0], [0.12, h * 0.35, 0.05], [-0.05, h * 0.7, 0], [0.1, h * 0.96, 0]], [0.36, 0.26, 0.17, 0.04], 7, 1.12);
    for (let i = 0; i < 17; i++) {
      const t = i / 16, y = h * (0.5 + t * 0.47), a = i * 2.4, L = (2.6 - t * 1.7) * (0.8 + r() * 0.4);
      const e: V3 = [Math.sin(a) * L, y + 0.5, Math.cos(a) * L];
      m.tube([[0, y, 0], [e[0] * 0.6, y + 0.1, e[2] * 0.6], e], [0.07, 0.05, 0.02], 3, 0.9);
      for (let k = 0; k < 8; k++) { const f = 0.5 + k * 0.08; card(m, [e[0] * f + (r() - 0.5) * 0.9, y + 0.2 + r() * 0.6, e[2] * f + (r() - 0.5) * 0.9], 1.0 + r() * 0.55, a + k * 1.3, 0.9 - r() * 0.9, nrm([e[0] * 0.3, 1, e[2] * 0.3]), UV_PINE, [0.78 + r() * 0.16, 0.83 + r() * 0.13, 0.72]); }
    }
    for (let k = 0; k < 3; k++) card(m, [0.1, h * 0.985, 0], 1.5, k * 1.05, 0.2, [0, 1, 0], UV_PINE, [1.1, 1.15, 0.95]);
    return m.build();
  }),
  broadleaf: once(() => {
    const r = mulberry(47), m = new Mesher(), h = 9.5;
    m.tube([[0, -0.3, 0], [0.1, h * 0.3, 0], [0, h * 0.62, 0.1]], [0.24, 0.17, 0.09], 7, 1.25);
    for (let i = 0; i < 6; i++) { const a = i * 1.1, y = h * (0.28 + i * 0.055); m.tube([[0.05, y, 0], [Math.sin(a) * 1.2, y + 1.3, Math.cos(a) * 1.2], [Math.sin(a) * 1.9, y + 2.6, Math.cos(a) * 1.9]], [0.1, 0.06, 0.02], 4, 1.1); }
    for (let i = 0; i < 78; i++) {
      const a = r() * 6.283, el = Math.asin(r() * 1.7 - 0.7), rad = 0.55 + r() * 0.45;
      const n: V3 = [Math.cos(el) * Math.sin(a), Math.sin(el), Math.cos(el) * Math.cos(a)];
      const c: V3 = [n[0] * 2.5 * rad, h * 0.66 + n[1] * 3 * rad, n[2] * 2.5 * rad], t = 0.68 + rad * 0.3 + n[1] * 0.18;
      card(m, c, 1.5 + r() * 0.7, r() * 6.28, (r() - 0.5) * 1.6, nrm([n[0], n[1] + 0.5, n[2]]), UV_LEAF, [t, t, t * 0.85]);
    }
    return m.build();
  }),
  snag: once(() => {
    const r = mulberry(53), m = new Mesher();
    m.tube([[0, -0.3, 0], [0.15, 3, 0], [0.05, 6, 0.15], [0.3, 8.6, 0.2]], [0.3, 0.22, 0.14, 0.03], 7, 1.7);
    for (let i = 0; i < 10; i++) { const a = r() * 6.28, y = 2.6 + i * 0.52, L = 1.5 - i * 0.1; m.tube([[0.1, y, 0.05], [Math.sin(a) * L * 0.6, y + 0.25, Math.cos(a) * L * 0.6], [Math.sin(a) * L, y + 0.15, Math.cos(a) * L]], [0.06, 0.035, 0.01], 3, 1.6); }
    return m.build();
  }),
  stump: once(() => {
    const m = new Mesher();
    m.tube([[0, -0.3, 0], [0, 0.45, 0]], [1.25, 1], 9);
    for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283, b = ((k + 1) / 9) * 6.283; for (const q of [[0, 0.45, 0], [Math.cos(b), 0.45, Math.sin(b)], [Math.cos(a), 0.45, Math.sin(a)]] as V3[]) m.vert(q, [0, 1, 0], [0.2 + q[0] * 0.05, 0.2 + q[2] * 0.05], [1.9, 1.7, 1.3]); }
    return m.build();
  }),
  rock: once(() => {
    const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position as THREE.BufferAttribute, r = mulberry(5);
    const bumps = Array.from({ length: 11 }, () => ({ d: nrm([r() - 0.5, r() - 0.5, r() - 0.5]), k: 0.7 + r() * 0.25 }));
    for (let i = 0; i < p.count; i++) {
      const v = nrm([p.getX(i), p.getY(i), p.getZ(i)]);
      // Slice the sphere by random planes: broad facets with worn edges.
      let k = 1;
      for (const b of bumps) { const d = v[0] * b.d[0] + v[1] * b.d[1] + v[2] * b.d[2]; if (d > 0.01) k = Math.min(k, b.k / d); }
      k *= 0.97 + 0.05 * Math.sin(v[0] * 9 + v[1] * 7) * Math.sin(v[2] * 8);
      p.setXYZ(i, v[0] * k, v[1] * k * 0.72, v[2] * k);
    }
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const welded = mergeVertices(g, 1e-3); welded.computeVertexNormals();
    return welded;
  }),
  fern: once(() => {
    const r = mulberry(71), m = new Mesher();
    for (let f = 0; f < 8; f++) {
      const a = (f / 8) * 6.283 + r() * 0.5, L = 0.62 + r() * 0.25, w = 0.15, dx = Math.sin(a), dz = Math.cos(a), sx = dz * w, sz = -dx * w;
      const at = (t: number): V3 => [dx * L * t, 0.02 + Math.sin(t * 2.1) * 0.42, dz * L * t];
      for (let i = 0; i < 3; i++) {
        const t0 = i / 3, t1 = (i + 1) / 3, p = at(t0), q = at(t1), b0 = 0.55 + t0 * 0.5, b1 = 0.55 + t1 * 0.5;
        m.quad([p[0] - sx, p[1], p[2] - sz], [p[0] + sx, p[1], p[2] + sz], [q[0] + sx, q[1], q[2] + sz], [q[0] - sx, q[1], q[2] - sz], nrm([dx * 0.3, 1, dz * 0.3]), nrm([dx * 0.5, 1, dz * 0.5]), [t0, 0, t1, 1], [b0, b0, b0], [b1, b1, b1]);
      }
    }
    const g = m.build(), u = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getY(i), u.getX(i)); // frond runs up the texture
    return g;
  }),
  shrub: once(() => {
    const r = mulberry(83), m = new Mesher();
    for (let i = 0; i < 16; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 0.5, y = 0.25 + r() * 0.5 * (1 - d), t = 0.5 + y * 0.6;
      card(m, [Math.sin(a) * d, y, Math.cos(a) * d], 0.62 + r() * 0.25, r() * 6.28, (r() - 0.3) * 1.3, nrm([Math.sin(a) * d * 1.5, 1, Math.cos(a) * d * 1.5]), UV_LEAF, [t * 0.72, t * 0.82, t * 0.6]);
    }
    return m.build();
  }),
  /** A clump of curved grass blades; `tall` versions stand in meadows. */
  blades: once(() => {
    const r = mulberry(97), m = new Mesher();
    for (let b = 0; b < 11; b++) {
      const a = r() * 6.28, ox = (r() - 0.5) * 0.52, oz = (r() - 0.5) * 0.52, h = 0.14 + r() * 0.22, lean = 0.04 + r() * 0.16, w = 0.0045 + r() * 0.0045;
      const dx = Math.sin(a), dz = Math.cos(a), sx = dz * w, sz = -dx * w, n: V3 = nrm([dx * 0.25, 1, dz * 0.25]);
      const p: V3 = [ox, 0, oz], q: V3 = [ox + dx * lean * 0.35, h * 0.6, oz + dz * lean * 0.35], t: V3 = [ox + dx * lean, h, oz + dz * lean];
      const k = 0.75 + r() * 0.45, c0: V3 = [0.4 * k, 0.4 * k, 0.4 * k], c1: V3 = [0.8 * k, 0.8 * k, 0.78 * k], c2: V3 = [1.12 * k, 1.05 * k, 0.9 * k];
      m.quad([p[0] - sx, 0, p[2] - sz], [p[0] + sx, 0, p[2] + sz], [q[0] + sx * 0.8, q[1], q[2] + sz * 0.8], [q[0] - sx * 0.8, q[1], q[2] - sz * 0.8], n, n, [0, 0, 1, 1], c0, c1);
      m.vert([q[0] - sx * 0.8, q[1], q[2] - sz * 0.8], n, [0, 0], c1); m.vert([q[0] + sx * 0.8, q[1], q[2] + sz * 0.8], n, [1, 0], c1); m.vert(t, n, [0.5, 1], c2);
    }
    return m.build();
  }),
};
export const TREE_GEO = [geo.spruce, geo.fir, geo.pine, geo.broadleaf, geo.snag];
/** Width and height of each species, for impostor cards. */
export const TREE_BOX: [number, number][] = [[7.6, 17.6], [6.2, 13.6], [7.2, 19.4], [7.2, 10.8], [3.6, 9]];

/** Shared GLSL: world-space surface detail, bump, rain wetness. */
export function detailify(m: THREE.MeshStandardMaterial, kind: 'ground' | 'rock' | 'wood') {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: detailTexture() };
    sh.uniforms.uWet = env.uWet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN;${kind === 'ground' ? ' attribute float aTrail; varying float vTrail;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp0 = vec4(transformed, 1.0); vec3 wn0 = objectNormal;
        #ifdef USE_INSTANCING
          wp0 = instanceMatrix * wp0; wn0 = mat3(instanceMatrix) * wn0;
        #endif
        vW = (modelMatrix * wp0).xyz; vWN = normalize(mat3(modelMatrix) * wn0);${kind === 'ground' ? ' vTrail = aTrail;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec3 vWN; uniform sampler2D uDetail; uniform float uWet; ${kind === 'ground' ? 'varying float vTrail;' : ''}
        vec3 dBump(vec3 sp, vec3 n, float h) {
          vec3 sx = dFdx(sp), sy = dFdy(sp), r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          return normalize(abs(det) * n - g);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dist = length(vViewPosition), nearK = 1.0 - smoothstep(14.0, 45.0, dist);
        ${kind === 'ground' ? `
        vec3 d1 = texture2D(uDetail, vW.xz * 0.42).rgb, d2 = texture2D(uDetail, vW.xz * 0.061).rgb, d3 = texture2D(uDetail, vW.xz * 0.0083).rgb;
        float lit = mix(0.5, d1.b, nearK);
        vec3 soil = vec3(0.155, 0.108, 0.066);
        float path = 1.0 - smoothstep(0.55, 1.75, vTrail + (d2.r - 0.5) * 2.2 + (d1.r - 0.5) * 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 0.95, 0.72), smoothstep(0.5, 0.75, d2.r) * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, soil * 1.5, path * 0.85);
        diffuseColor.rgb *= (0.62 + lit * 0.5 + d1.g * 0.28) * (0.78 + d2.r * 0.26 + d3.r * 0.26);
        float h0 = d1.b * 0.7 + d1.g * 0.3;
        vec2 hx = texture2D(uDetail, vW.xz * 0.42 + vec2(0.0035, 0.0)).bg, hz = texture2D(uDetail, vW.xz * 0.42 + vec2(0.0, 0.0035)).bg;
        vec2 slope = vec2(dot(hx, vec2(0.7, 0.3)) - h0, dot(hz, vec2(0.7, 0.3)) - h0) * 1.5 * nearK;` : `
        vec3 an = abs(vWN); an /= (an.x + an.y + an.z);
        vec3 tri = texture2D(uDetail, vW.zy * ${kind === 'rock' ? '0.35' : '0.9'}).rgb * an.x + texture2D(uDetail, vW.xz * ${kind === 'rock' ? '0.35' : '0.9'}).rgb * an.y + texture2D(uDetail, vW.xy * ${kind === 'rock' ? '0.35' : '0.9'}).rgb * an.z;
        diffuseColor.rgb *= 0.55 + tri.r * 0.5 + tri.g * 0.42;
        ${kind === 'rock' ? 'float moss = smoothstep(0.45, 0.85, vWN.y + (tri.r - 0.5) * 0.9); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.125, 0.04) * (0.6 + tri.g), moss * 0.7);' : ''}
        float bumpH = (tri.g * 0.016 + tri.r * 0.02) * nearK;`}
        diffuseColor.rgb *= 1.0 - uWet * 0.34;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.5, uWet * 0.7);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n ${kind === 'ground' ? 'normal = normalize(mat3(viewMatrix) * (normalize(vWN) - vec3(slope.x, 0.0, slope.y)));' : 'if (nearK > 0.01) normal = dBump(-vViewPosition, normal, bumpH);'}`);
  };
  m.customProgramCacheKey = () => `detail-${kind}`;
  return m;
}

/** Leaves let light through: keep the back of a card as bright as the front. */
function leafy(m: THREE.MeshStandardMaterial, amp: number) {
  windify(m, amp);
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, gl) => {
    base.call(m, sh, gl);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal *= faceDirection;')
      // Leaves right against the eye dissolve instead of filling the screen; trunks stay solid.
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        #ifdef USE_MAP
          float nearLeaf = smoothstep(0.7, 2.0, length(vViewPosition));
          if (nearLeaf < 1.0 && (vMapUv.x > 0.5 || vMapUv.y > 0.5) && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.99, 78.23))) * 43758.5) > nearLeaf) discard;
        #endif`);
  };
  m.customProgramCacheKey = () => `leafy-${amp}`;
  return m;
}

export const mat = {
  tree: once(() => leafy(new THREE.MeshStandardMaterial({ map: foliageTexture(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.88 }), 0.0042)),
  shrub: once(() => leafy(new THREE.MeshStandardMaterial({ map: foliageTexture(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 }), 0.03)),
  fern: once(() => leafy(new THREE.MeshStandardMaterial({ map: fernTexture(), vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.85 }), 0.05)),
  rock: once(() => detailify(new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.94 }), 'rock')),
  terrain: once(() => detailify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 'ground')),
  /** Near grass: shrinks away at the edge of the ring so nothing pops. */
  grass: once(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
    leafy(m, 0.12);
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (sh, gl) => {
      base.call(m, sh, gl);
      sh.uniforms.uEye = env.uEye; sh.uniforms.uRing = grassRing;
      sh.vertexShader = 'uniform vec3 uEye; uniform float uRing;\n' + sh.vertexShader.replace('#include <project_vertex>', 'transformed *= 1.0 - smoothstep(uRing * 0.7, uRing, distance(ip.xz, uEye.xz));\n#include <project_vertex>');
    };
    m.customProgramCacheKey = () => 'grass-ring';
    return m;
  }),
};
export const grassRing = { value: 26 };
