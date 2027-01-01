// Shared procedural geometry, textures and materials. Nothing here loads external files.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry } from '../game/rng';

export const wind = { uTime: { value: 0 }, uWind: { value: 0.3 } };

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

/** Grass blades on transparent background. */
export const grassTexture = once(() => canvasTexture(128, 128, (ctx) => {
  const r = mulberry(11);
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 60; i++) {
    const x = 6 + r() * 116;
    const h = 50 + r() * 74;
    const lean = (r() - 0.5) * 34;
    const g = 120 + Math.floor(r() * 90);
    ctx.strokeStyle = `rgba(${60 + Math.floor(r() * 50)},${g},${40 + Math.floor(r() * 30)},${0.85 + r() * 0.15})`;
    ctx.lineWidth = 2 + r() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h);
    ctx.stroke();
  }
}));

/** Fern fronds. */
export const fernTexture = once(() => canvasTexture(128, 128, (ctx) => {
  const r = mulberry(29);
  ctx.clearRect(0, 0, 128, 128);
  for (let f = 0; f < 7; f++) {
    const ang = -Math.PI / 2 + (f - 3) * 0.35 + (r() - 0.5) * 0.2;
    const len = 60 + r() * 30;
    const bx = 64, by = 124;
    ctx.strokeStyle = `rgba(52,96,50,0.95)`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    const ex = bx + Math.cos(ang) * len, ey = by + Math.sin(ang) * len;
    ctx.quadraticCurveTo(bx + Math.cos(ang) * len * 0.5, by + Math.sin(ang) * len * 0.5 - 8, ex, ey);
    ctx.stroke();
    for (let l = 1; l < 9; l++) {
      const t = l / 9;
      const px = bx + Math.cos(ang) * len * t, py = by + Math.sin(ang) * len * t;
      const lf = (1 - t) * 16 + 4;
      ctx.strokeStyle = `rgba(70,120,62,0.9)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(ang + 1.2) * lf, py + Math.sin(ang + 1.2) * lf);
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(ang - 1.2) * lf, py + Math.sin(ang - 1.2) * lf);
      ctx.stroke();
    }
  }
}));

/** Soft cumulus texture for the cloud layer. */
export const cloudTexture = once(() => canvasTexture(256, 256, (ctx) => {
  const img = ctx.createImageData(256, 256);
  const r = mulberry(53);
  const blobs = Array.from({ length: 16 }, () => ({ x: r() * 256, y: r() * 256, s: 30 + r() * 50 }));
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    let a = 0;
    for (const b of blobs) {
      const d = Math.hypot(x - b.x, y - b.y) / b.s;
      a = Math.max(a, Math.max(0, 1 - d * d));
    }
    const i = (y * 256 + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.min(255, a * 255);
  }
  ctx.putImageData(img, 0, 0);
}));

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

export const geo = {
  spruce: once(() => mergeParts([
    { geo: new THREE.CylinderGeometry(0.05, 0.08, 0.5, 6), color: 0x5a4634, pos: [0, 0.25, 0] },
    { geo: new THREE.ConeGeometry(0.6, 0.75, 7), color: 0x2c4a2e, pos: [0, 0.6, 0] },
    { geo: new THREE.ConeGeometry(0.46, 0.7, 7), color: 0x2f5032, pos: [0, 0.9, 0] },
    { geo: new THREE.ConeGeometry(0.3, 0.6, 7), color: 0x34583a, pos: [0, 1.2, 0] },
  ])),
  fir: once(() => mergeParts([
    { geo: new THREE.CylinderGeometry(0.04, 0.06, 0.4, 6), color: 0x5e4a36, pos: [0, 0.2, 0] },
    { geo: new THREE.ConeGeometry(0.4, 0.95, 6), color: 0x365a38, pos: [0, 0.55, 0] },
    { geo: new THREE.ConeGeometry(0.27, 0.7, 6), color: 0x3d6440, pos: [0, 0.92, 0] },
  ])),
  pine: once(() => mergeParts([
    { geo: new THREE.CylinderGeometry(0.05, 0.08, 1.2, 6), color: 0x6c4e33, pos: [0, 0.6, 0] },
    { geo: new THREE.IcosahedronGeometry(0.3, 1), color: 0x4d6b3a, pos: [0, 1.25, 0], scale: [1, 0.6, 1] },
    { geo: new THREE.IcosahedronGeometry(0.22, 1), color: 0x557542, pos: [0.18, 1.05, 0.08], scale: [1, 0.6, 1] },
    { geo: new THREE.IcosahedronGeometry(0.22, 1), color: 0x557542, pos: [-0.14, 0.95, -0.1], scale: [1, 0.6, 1] },
  ])),
  broadleaf: once(() => mergeParts([
    { geo: new THREE.CylinderGeometry(0.06, 0.1, 0.9, 6), color: 0x6d5a45, pos: [0, 0.45, 0] },
    { geo: new THREE.IcosahedronGeometry(0.5, 1), color: 0x6f8f3e, pos: [0, 1.1, 0], scale: [1, 0.9, 1] },
    { geo: new THREE.IcosahedronGeometry(0.36, 1), color: 0x7a9a45, pos: [0.25, 0.8, 0.1] },
  ])),
  snag: once(() => mergeParts([
    { geo: new THREE.CylinderGeometry(0.03, 0.08, 1.6, 6), color: 0x8c8274, pos: [0, 0.8, 0] },
    { geo: new THREE.CylinderGeometry(0.02, 0.03, 0.5, 5), color: 0x8c8274, pos: [0.1, 1.2, 0], rot: [0, 0, -0.8] },
    { geo: new THREE.CylinderGeometry(0.02, 0.03, 0.4, 5), color: 0x8c8274, pos: [-0.08, 0.9, 0.05], rot: [0, 0, 0.7] },
  ])),
  rock: once(() => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position as THREE.BufferAttribute;
    const r = mulberry(5);
    const map = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      let k = map.get(key);
      if (k === undefined) { k = 0.85 + r() * 0.3; map.set(key, k); }
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  }),
  tuft: once(() => {
    const a = new THREE.PlaneGeometry(0.9, 0.7); a.translate(0, 0.35, 0);
    const b = a.clone(); b.rotateY(Math.PI / 2);
    return mergeGeometries([a, b], false)!;
  }),
  shrub: once(() => mergeParts([
    { geo: new THREE.IcosahedronGeometry(0.6, 1), color: 0x2f4a2a, pos: [0, 0.35, 0], scale: [1, 0.75, 1] },
    { geo: new THREE.IcosahedronGeometry(0.4, 1), color: 0x365a31, pos: [0.3, 0.25, 0.2], scale: [1, 0.7, 1] },
  ])),
};

export const mat = {
  tree: once(() => windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }), 0.012)),
  rock: once(() => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, flatShading: true })),
  grass: once(() => windify(new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.45, transparent: false, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff }), 0.06)),
  fern: once(() => windify(new THREE.MeshStandardMaterial({ map: fernTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff }), 0.04)),
  shrub: once(() => windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 0.01)),
  pickup: once(() => new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.85, metalness: 0.05 })),
  terrain: once(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 })),
};
