import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from '../game/store';
import type { Structure } from '../game/store';
import { CABIN, DOCK, POIS, STATION, floorLevel, getHeight, poiBuildings, poiSolids, roomWalls } from '../game/world';
import { cabinProgress, ghostSpot } from '../game/actions';
import { mulberry } from '../game/rng';
import { env, mergeParts, wind } from './assets';
import { L, surfaceMaterial } from './gfx/surfaces';
import { ROCKS_MID, ROCKS, stumpGeo } from './gfx/plants';
import { P } from '../game/player';

type V3 = [number, number, number];
type Part = Parameters<typeof mergeParts>[0][number];
type Piece = { geo: THREE.BufferGeometry; mat: THREE.Material };

const std = (p: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, ...p });
const M = {
  wood: surfaceMaterial(std(), { layer: L.wood, scale: 0.9, tint: true, moss: 0.22 }),
  stone: surfaceMaterial(std(), { layer: L.rock, scale: 0.55, tint: true, moss: 0.35 }),
  cloth: surfaceMaterial(std({ side: THREE.DoubleSide }), { layer: L.cloth, scale: 1.6, tint: true }),
  metal: surfaceMaterial(std({ metalness: 0.75, roughness: 0.62 }), { layer: L.rock, scale: 1.4, tint: true, strength: 0.35 }),
};
/** The same materials after decades in the rain: moss in every joint and grey, lifted grain. */
const AGED: typeof M = {
  wood: surfaceMaterial(std(), { layer: L.wood, scale: 0.8, tint: true, moss: 0.72, strength: 1.5 }),
  stone: surfaceMaterial(std(), { layer: L.rock, scale: 0.5, tint: true, moss: 0.8 }),
  cloth: surfaceMaterial(std({ side: THREE.DoubleSide }), { layer: L.cloth, scale: 1.3, tint: true, moss: 0.35 }),
  metal: surfaceMaterial(std({ metalness: 0.3, roughness: 0.9 }), { layer: L.dirt, scale: 1.1, tint: true, moss: 0.3, strength: 0.6 }),
};
const stumpMat = surfaceMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), { layer: L.bark, scale: 1, uv: true, moss: 0.8, layerAttr: true });

/** Collects primitive parts by material and merges them into at most four meshes. */
class Kit {
  constructor(private mats = M) {}
  parts: Record<keyof typeof M, Part[]> = { wood: [], stone: [], cloth: [], metal: [] };
  r = mulberry(17);
  shade(c: number, v = 0.16) { return new THREE.Color(c).multiplyScalar(1 - v / 2 + this.r() * v).getHex(); }
  box(m: keyof typeof M, size: V3, pos: V3, color: number, rot: V3 = [0, 0, 0]) { this.parts[m].push({ geo: new THREE.BoxGeometry(...size), color: this.shade(color), pos, rot }); return this; }
  ball(m: keyof typeof M, scale: V3, pos: V3, color: number, rot: V3 = [0, 0, 0]) { this.parts[m].push({ geo: new THREE.SphereGeometry(1, 12, 9), color: this.shade(color), pos, rot, scale }); return this; }
  rock(scale: V3, pos: V3, color = 0x7d7a72) { const g = ROCKS_MID().clone(); this.parts.stone.push({ geo: g, color: this.shade(color, 0.25), pos, rot: [0, this.r() * 6, 0], scale }); return this; }
  /** A round pole between two points, with pale cut ends. */
  pole(a: V3, b: V3, r0: number, r1: number, color: number, ends = false, m: keyof typeof M = 'wood') {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const pos: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: V3 = [e.x, e.y, e.z];
    this.parts[m].push({ geo: new THREE.CylinderGeometry(r1, r0, len, r0 > 0.08 ? 10 : 6, 1, ends), color: this.shade(color), pos, rot });
    if (ends) this.parts[m].push({ geo: new THREE.CylinderGeometry(r1 * 0.985, r0 * 0.985, len + 0.006, 10, 1), color: this.shade(0xb8935f), pos, rot });
    return this;
  }
  build(): Piece[] { return (Object.keys(this.parts) as (keyof typeof M)[]).filter((k) => this.parts[k].length).map((k) => ({ geo: mergeParts(this.parts[k]), mat: this.mats[k] })); }
}

const BARK = 0x7a5c41, PALE = 0xa98558, OLD = 0x6f6456, CORD = 0xbfa36e;

/** Log or plank house on the shared wall layout. `built` runs 0-1 as materials arrive. */
function house(w: number, d: number, style: 'log' | 'old' | 'station', built = 1): Piece[] {
  const k = new Kit(style === 'log' ? M : AGED), logs = style !== 'station', bark = style === 'old' ? OLD : 0x8a6a48, step = 0.27, full = 9, eave = 2.42;
  const layers = Math.max(1, Math.round(Math.min(1, built / 0.75) * full));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) k.rock([0.42, 0.75, 0.42], [(sx * w) / 2, -0.35, (sz * d) / 2]);
  for (const b of roomWalls(w, d)) {
    const alongX = b.hw > b.hd, half = Math.max(b.hw, b.hd), side = !alongX;
    if (logs) for (let i = -2; i < layers; i++) {
      const y = 0.14 + i * step, over = alongX && b.z > 0 ? 0 : 0.28;
      // side walls carry a window opening
      const spans = side && y > 1.1 && y < 1.75 ? [[-half - over, -0.45], [0.45, half + over]] : [[-half - over, half + over]];
      for (const [s0, s1] of spans) {
        const off = i % 2 ? 0.02 : 0;
        if (alongX) k.pole([b.x + s0, y, b.z + off], [b.x + s1, y, b.z + off], 0.15, 0.145, bark, true);
        else k.pole([b.x + off, y, b.z + s0], [b.x + off, y, b.z + s1], 0.15, 0.145, bark, true);
      }
    } else {
      const n = Math.round((half * 2) / 0.25);
      for (let i = 0; i < n; i++) {
        const t = -half + ((i + 0.5) * half * 2) / n, win = side && Math.abs(t) < 0.8;
        for (const [y0, y1] of win ? [[-0.5, 1.05], [1.85, 2.6]] : [[-0.5, 2.6]]) {
          const size: V3 = alongX ? [0.245, y1 - y0, 0.09] : [0.09, y1 - y0, 0.245];
          k.box('wood', size, alongX ? [b.x + t, (y0 + y1) / 2, b.z] : [b.x, (y0 + y1) / 2, b.z + t], 0x7d8a72);
        }
      }
    }
  }
  if (built > 0.7) {
    // Door lintel, frame, gables
    const top = logs ? eave : 2.6, slope = logs ? 0.56 : 0.32, ridge = top + (w / 2) * slope;
    for (const s of [-1, 1]) k.box('wood', [0.14, 2.1, 0.34], [s * 0.66, 1.0, d / 2], PALE);
    for (let i = 0; i < 2; i++) if (logs) k.pole([-0.85, 2.03 + i * step, d / 2], [0.85, 2.03 + i * step, d / 2], 0.15, 0.145, bark, true); else k.box('wood', [1.5, 0.28, 0.1], [0, 2.2 + i * 0.27, d / 2], 0x7d8a72);
    for (const s of [-1, 1]) for (let y = top + 0.1; y < ridge - 0.12; y += step) {
      const half = (ridge - y) / slope;
      if (logs) k.pole([-half, y, (s * d) / 2], [half, y, (s * d) / 2], 0.15, 0.145, bark, true); else k.box('wood', [half * 2, step, 0.09], [0, y, (s * d) / 2], 0x74816a);
    }
    for (const z of [-d / 2 - 0.35, 0, d / 2 + 0.35]) k.pole([0, ridge - 0.12, z - 0.02], [0, ridge - 0.12, z + 0.02], 0.1, 0.1, bark);
    k.pole([0, ridge - 0.14, -d / 2 - 0.5], [0, ridge - 0.14, d / 2 + 0.5], 0.11, 0.1, bark, true);
    const rows = 9, run = w / 2 + 0.5, done = Math.ceil(rows * Math.min(1, (built - 0.7) / 0.28)), ang = Math.atan(slope);
    for (const s of [-1, 1]) for (let r = 0; r < done; r++) {
      const x = run - ((r + 0.5) * run) / rows, y = ridge - x * slope + 0.08 + (r % 2) * 0.012, len = d + 1.1;
      const cols = logs ? 9 : 1;
      for (let c = 0; c < cols; c++) k.box(logs ? 'wood' : 'metal', [(run / rows) * 1.3 * Math.sqrt(1 + slope * slope), 0.05, len / cols - 0.01], [s * x, y + (logs ? k.r() * 0.02 : 0), -len / 2 + ((c + 0.5) * len) / cols], logs ? (style === 'old' ? 0x5a5348 : 0x7b6a52) : 0x4d5a4a, [0, 0, -s * ang - s * 0.05]);
    }
    k.box(logs ? 'wood' : 'metal', [0.5, 0.06, d + 1.15], [0, ridge + 0.1, 0], logs ? 0x5a4d3c : 0x465243);
  }
  if (built >= 1) {
    const n = Math.round(d / 0.28);
    for (let i = 0; i < n; i++) k.box('wood', [w - 0.1, 0.06, d / n - 0.012], [0, -0.03, -d / 2 + ((i + 0.5) * d) / n], style === 'log' ? 0xa08258 : 0x7d6a54);
    k.box('wood', [1.5, 0.16, 0.5], [0, -0.12, d / 2 + 0.42], OLD).box('wood', [1.5, 0.3, 0.45], [0, -0.35, d / 2 + 0.85], OLD);
    // an open door, swung inward against the wall
    k.box('wood', [0.06, 1.95, 1.1], [-0.62, 0.98, d / 2 - 0.68], style === 'station' ? 0x5c6a55 : 0x80623f);
    k.ball('metal', [0.03, 0.03, 0.05], [-0.56, 0.98, d / 2 - 1.12], 0x9a958a);
    if (style !== 'station') {
      bunk(k, -2, -1.2);
      // table, stool, lamp, shelf
      k.box('wood', [1.3, 0.05, 0.7], [1.75, 0.76, -1.85], PALE); for (const [x, z] of [[1.2, -2.1], [2.3, -2.1], [1.2, -1.6], [2.3, -1.6]]) k.box('wood', [0.07, 0.75, 0.07], [x, 0.37, z], PALE);
      k.pole([1.7, 0, -1.1], [1.7, 0.42, -1.1], 0.19, 0.19, BARK, true);
      k.pole([2.1, 0.79, -1.9], [2.1, 0.87, -1.9], 0.04, 0.045, 0x8d9296, false, 'metal');
      k.box('cloth', [0.3, 0.008, 0.22], [1.5, 0.79, -1.8], 0xe3dcc6, [0, 0.3, 0]);
      k.box('wood', [0.28, 0.04, 1.3], [w / 2 - 0.3, 1.9, 1.2], PALE);
      for (let i = 0; i < 4; i++) k.pole([w / 2 - 0.3, 1.92, 0.8 + i * 0.25], [w / 2 - 0.3, 2.06, 0.8 + i * 0.25], 0.045, 0.045, [0x8f4a38, 0xa9acb0, 0x54624a, 0xa9acb0][i], false, 'metal');
      // stone chimney outside the east wall
      for (let y = -0.4, i = 0; y < 5.2; y += 0.34, i++) for (let j = 0; j < 4; j++) k.rock([0.34, 0.3, 0.34], [w / 2 + 0.42 + (j % 2 ? 0.2 : -0.14), y, -0.9 + (j < 2 ? 0.24 : -0.24) * (y > 2.2 ? 0.8 : 1.5) + (i % 2) * 0.05], 0x77736b);
    } else {
      bunk(k, -2.9, -1.3);
      // radio desk against the back wall at (2.4, -2.1)
      k.box('wood', [1.9, 0.05, 0.75], [2.4, 0.76, -2.2], 0x8a7558); for (const [x, z] of [[1.5, -2.5], [3.3, -2.5], [1.5, -1.9], [3.3, -1.9]]) k.box('wood', [0.06, 0.75, 0.06], [x, 0.37, z], 0x6b5a44);
      k.box('metal', [0.62, 0.3, 0.34], [2.4, 0.94, -2.3], 0x59635a).box('metal', [0.2, 0.1, 0.01], [2.25, 0.99, -2.125], 0xd6cfa6);
      for (let i = 0; i < 3; i++) k.pole([2.45 + i * 0.09, 0.92, -2.13], [2.45 + i * 0.09, 0.92, -2.1], 0.028, 0.028, 0x1f211f, false, 'metal');
      k.ball('metal', [0.035, 0.06, 0.03], [2.85, 0.84, -2.05], 0x22241f);
      k.box('wood', [0.45, 0.05, 0.45], [2.4, 0.45, -1.35], 0x6b5a44).box('wood', [0.45, 0.5, 0.05], [2.4, 0.75, -1.12], 0x6b5a44); for (const [x, z] of [[2.2, -1.5], [2.6, -1.5], [2.2, -1.15], [2.6, -1.15]]) k.box('wood', [0.04, 0.45, 0.04], [x, 0.22, z], 0x6b5a44);
      k.box('cloth', [1.5, 0.9, 0.02], [0.2, 1.6, -d / 2 + 0.16], 0xb9b48e).box('cloth', [0.5, 0.4, 0.025], [0.05, 1.65, -d / 2 + 0.17], 0x7b9a9e);
      k.box('metal', [0.5, 1.5, 0.5], [-0.9, 0.75, -2.2], 0x5f6a5a);
      // mast and guy lines
      k.pole([w / 2 + 1.1, -0.5, -1.6], [w / 2 + 1.1, 8.5, -1.6], 0.06, 0.04, 0x8d9296, false, 'metal');
      for (const y of [6.2, 7.2, 8.2]) k.pole([w / 2 + 0.5, y, -1.6], [w / 2 + 1.7, y, -1.6], 0.015, 0.015, 0x8d9296, false, 'metal');
      for (const [x, z] of [[3.4, 1.4], [3.4, -4.6], [-1.2, -1.6]]) k.pole([w / 2 + 1.1, 7.6, -1.6], [w / 2 + 1.1 + x, -0.4, z], 0.008, 0.008, 0x777b7d, false, 'metal');
    }
  }
  return k.build();
}
function bunk(k: Kit, x: number, z: number) {
  k.box('wood', [1, 0.08, 2], [x, 0.4, z], PALE).box('cloth', [0.92, 0.14, 1.9], [x, 0.5, z], 0x8c8268).box('cloth', [0.95, 0.06, 1.25], [x, 0.59, z + 0.3], 0x6b3f34).ball('cloth', [0.32, 0.08, 0.2], [x, 0.62, z - 0.72], 0xcfc7b0);
  for (const sx of [-0.46, 0.46]) for (const sz of [-0.95, 0.95]) k.box('wood', [0.09, 0.75, 0.09], [x + sx, 0.37, z + sz], BARK);
}

function campModel(kind: Structure['kind'], n = 0): Piece[] {
  const k = new Kit();
  if (kind === 'fire') {
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; k.rock([0.17 + k.r() * 0.05, 0.17, 0.15 + k.r() * 0.05], [Math.cos(a) * 0.58, 0.06, Math.sin(a) * 0.58], 0x6d6a64); }
    k.ball('stone', [0.5, 0.035, 0.5], [0, 0.02, 0], 0x1d1a18);
    if (n) for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3; k.pole([Math.cos(a) * 0.4, 0.03, Math.sin(a) * 0.4], [Math.cos(a + 2.9) * 0.1, 0.36, Math.sin(a + 2.9) * 0.1], 0.05, 0.04, i % 2 ? 0x3a2a20 : 0x5c4431, true); }
  } else if (kind === 'leanto') {
    for (const s of [-1, 1]) k.pole([s * 1.25, -0.2, 0.75], [s * 1.22, 1.62, 0.7], 0.06, 0.05, BARK);
    k.pole([-1.5, 1.55, 0.7], [1.5, 1.58, 0.7], 0.055, 0.045, BARK, true);
    for (let i = 0; i < 13; i++) { const x = -1.3 + i * 0.217; k.pole([x + k.r() * 0.05, 1.68 + k.r() * 0.12, 0.85], [x, -0.05, -1.55], 0.035, 0.045, BARK); }
    for (let i = 0; i < 130; i++) { const t = k.r(), x = -1.35 + k.r() * 2.7; k.box('cloth', [0.1 + k.r() * 0.16, 0.012, 0.34 + k.r() * 0.3], [x, 0.03 + t * 1.68 + 0.05 + k.r() * 0.05, -1.5 + t * 2.3], k.r() < 0.55 ? 0x47552f : 0x6b5334, [-0.63 + (k.r() - 0.5) * 0.3, (k.r() - 0.5) * 0.9, (k.r() - 0.5) * 0.4]); }
    for (let i = 0; i < 60; i++) k.box('cloth', [0.05, 0.015, 0.45], [-1 + k.r() * 2, 0.05 + k.r() * 0.05, -0.95 + k.r() * 1.3], k.r() < 0.5 ? 0x5a6236 : 0x8a7442, [0, k.r() * 6, 0]);
  } else if (kind === 'snare') {
    k.pole([-0.35, -0.1, 0], [-0.3, 0.75, 0], 0.022, 0.014, BARK).pole([-0.3, 0.74, 0], [0.05, 0.62, 0], 0.012, 0.007, BARK).pole([0.05, 0.62, 0], [0.05, 0.32, 0], 0.005, 0.005, CORD, false, 'cloth');
    k.parts.cloth.push({ geo: new THREE.TorusGeometry(0.11, 0.006, 5, 18), color: CORD, pos: [0.05, 0.21, 0] });
    for (const x of [-0.14, 0.24]) k.pole([x, -0.05, 0], [x, 0.34, 0], 0.014, 0.01, BARK);
  } else if (kind === 'cache') {
    for (const x of [-0.55, 0.55]) for (const z of [-0.35, 0.35]) k.pole([x, -0.2, z], [x * 0.96, 1.5, z * 0.96], 0.05, 0.04, BARK);
    for (let i = 0; i < 9; i++) k.pole([-0.64 + i * 0.16, 0.72, -0.46], [-0.64 + i * 0.16, 0.72, 0.46], 0.03, 0.028, BARK);
    for (let y = 0; y < 3; y++) for (const z of [-0.4, 0.4]) k.pole([-0.66, 0.83 + y * 0.1, z], [0.66, 0.83 + y * 0.1, z], 0.03, 0.027, BARK);
    for (let i = 0; i < 8; i++) k.box('wood', [0.19, 0.025, 1.15], [-0.66 + i * 0.19, 1.5 + (i % 2) * 0.02, 0], 0x6a5740, [0.16, 0, 0]);
    k.ball('cloth', [0.22, 0.15, 0.2], [-0.25, 0.88, 0], 0x8a7b58).ball('cloth', [0.18, 0.13, 0.16], [0.22, 0.86, 0.05], 0x6d6a4a);
  } else if (kind === 'rack') {
    for (const s of [-1, 1]) { k.pole([s * 0.9, -0.1, -0.45], [s * 0.85, 1.5, 0.06], 0.035, 0.028, BARK); k.pole([s * 0.9, -0.1, 0.45], [s * 0.85, 1.5, -0.06], 0.035, 0.028, BARK); }
    k.pole([-1.05, 1.4, 0], [1.05, 1.42, 0], 0.03, 0.026, BARK).pole([-1, 0.95, -0.2], [1, 0.95, -0.2], 0.022, 0.02, BARK).pole([-1, 0.95, 0.2], [1, 0.95, 0.2], 0.022, 0.02, BARK);
    for (let i = 0; i < n * 3; i++) { const row = i % 3; k.box('cloth', [0.07, 0.3, 0.018], [-0.75 + (i / 17) * 1.5, (row ? 0.95 : 1.4) - 0.16, row === 1 ? -0.2 : row === 2 ? 0.2 : 0], 0x7d3228, [0, k.r() * 0.6, (k.r() - 0.5) * 0.2]); }
  } else if (kind === 'bench') {
    for (const x of [-0.75, 0.75]) for (const z of [-0.28, 0.28]) k.pole([x * 1.08, -0.1, z * 1.2], [x, 0.78, z], 0.06, 0.05, BARK);
    for (let i = 0; i < 3; i++) k.box('wood', [1.9, 0.09, 0.25], [0, 0.82, -0.26 + i * 0.26], PALE);
    k.pole([-0.8, 0.25, 0], [0.8, 0.25, 0], 0.04, 0.035, BARK);
    k.pole([0.45, 0.87, -0.25], [0.45, 0.99, -0.25], 0.16, 0.15, BARK, true);
    k.box('metal', [0.26, 0.025, 0.05], [-0.4, 0.88, 0.05], 0x8d9296, [0, 0.5, 0]).box('wood', [0.13, 0.03, 0.035], [-0.58, 0.885, 0.15], 0x5c4431, [0, 0.5, 0]);
    for (let i = 0; i < 12; i++) k.box('cloth', [0.05, 0.004, 0.02], [-0.5 + k.r() * 1.2, 0.87, -0.3 + k.r() * 0.55], 0xd2b27c, [0, k.r() * 6, 0]);
  } else if (kind === 'chest') {
    for (let i = 0; i < 3; i++) for (const z of [-0.3, 0.3]) k.box('wood', [1.1, 0.165, 0.035], [0, 0.11 + i * 0.17, z], PALE);
    for (const x of [-0.54, 0.54]) k.box('wood', [0.035, 0.5, 0.6], [x, 0.28, 0], PALE);
    for (let i = 0; i < 4; i++) k.box('wood', [1.18, 0.04, 0.165], [0, 0.56, -0.255 + i * 0.17], 0x9a7748);
    for (const x of [-0.38, 0.38]) k.box('wood', [0.09, 0.03, 0.66], [x, 0.595, 0], BARK).box('wood', [0.07, 0.48, 0.03], [x, 0.27, 0.33], BARK);
    for (const s of [-1, 1]) k.parts.cloth.push({ geo: new THREE.TorusGeometry(0.1, 0.014, 6, 12, Math.PI), color: CORD, pos: [s * 0.56, 0.32, 0], rot: [Math.PI, Math.PI / 2, 0] });
  } else if (kind === 'cabin') return house(CABIN.w, CABIN.d, 'log', n / 10);
  return k.build();
}
const cache = new Map<string, Piece[]>();
function model(kind: Structure['kind'], n = 0) {
  const key = `${kind}:${n}`;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = campModel(kind, n)));
  return p;
}
/** Also seen in the lake. */
const mirrored = (m: THREE.Object3D | null) => { m?.layers.enable(1); };
function Pieces({ list }: { list: Piece[] }) {
  return <>{list.map((p, i) => <mesh key={i} geometry={p.geo} material={p.mat} castShadow receiveShadow ref={mirrored} />)}</>;
}

// ----- Fire and smoke -----
const BILLBOARD = `varying vec2 vU; varying float vS; uniform vec2 uSize;
  void main() { vU = uv; vec4 o = modelMatrix[3]; vS = fract(o.x * 0.37 + o.z * 0.71);
    vec3 r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    vec3 w = o.xyz + r * position.x * uSize.x + vec3(0.0, (position.y + 0.5) * uSize.y, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`;
const NOISE = `float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p) { return n2(p) * 0.55 + n2(p * 2.1 + 3.0) * 0.3 + n2(p * 4.3) * 0.15; }`;
const flameMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: wind.uTime, uWind: wind.uWind, uSize: { value: new THREE.Vector2(0.95, 1.25) } }, vertexShader: BILLBOARD,
  fragmentShader: `varying vec2 vU; varying float vS; uniform float uTime, uWind; ${NOISE}
    void main() { vec2 p = vU; float t = uTime * 1.5 + vS * 40.0;
      p.x += (fb(vec2(p.x * 2.5 + vS * 9.0, p.y * 2.0 - t * 1.3)) - 0.5) * 0.55 * p.y + uWind * 0.28 * p.y * p.y;
      float x = abs(p.x - 0.5) * 2.0, body = (1.0 - p.y) * (0.72 - x * 1.25) + fb(vec2(p.x * 5.0, p.y * 3.0 - t * 2.2)) * 0.5 - 0.3 - p.y * 0.12;
      body *= smoothstep(0.0, 0.07, vU.y) * smoothstep(1.0, 0.7, vU.y) * smoothstep(1.0, 0.75, abs(vU.x - 0.5) * 2.0);
      float a = smoothstep(0.02, 0.2, body); vec3 c = mix(vec3(0.95, 0.2, 0.02), vec3(1.0, 0.62, 0.16), smoothstep(0.08, 0.28, body)); c = mix(c, vec3(1.0, 0.92, 0.62), smoothstep(0.26, 0.5, body));
      // rising sparks
      vec2 g = vec2(vU.x * 9.0, vU.y * 6.0 - t * 1.6); float id = h(floor(g)); vec2 q = fract(g) - vec2(0.3 + 0.4 * id, 0.5);
      float sp = step(0.93, id) * smoothstep(0.09, 0.02, length(q)) * smoothstep(1.0, 0.4, vU.y) * smoothstep(0.5, 0.2, abs(vU.x - 0.5));
      gl_FragColor = vec4(pow(c, vec3(2.2)) * a * (2.0 + 9.0 * smoothstep(0.1, 0.5, body)) + vec3(9.0, 2.6, 0.3) * sp, 1.0); }`,
});
const smokeMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false,
  uniforms: { uTime: wind.uTime, uWind: wind.uWind, uHorizon: env.uHorizon, uSize: { value: new THREE.Vector2(3.4, 9) } }, vertexShader: BILLBOARD,
  fragmentShader: `varying vec2 vU; varying float vS; uniform float uTime, uWind; uniform vec3 uHorizon; ${NOISE}
    void main() { vec2 p = vU; p.x -= uWind * 0.35 * p.y * p.y + (n2(vec2(p.y * 2.0 - uTime * 0.25, vS * 20.0)) - 0.5) * 0.3 * p.y;
      float w = 0.05 + p.y * 0.3, d = fb(vec2(p.x * 5.0, p.y * 5.5 - uTime * 0.55) + vS * 30.0);
      float a = smoothstep(1.0, 0.0, abs(p.x - 0.5) / w) * smoothstep(0.3, 0.75, d) * smoothstep(0.05, 0.16, p.y) * pow(1.0 - p.y, 1.4);
      gl_FragColor = vec4(uHorizon * 0.75 + vec3(0.5, 0.17, 0.04) * exp(-p.y * 9.0), a * 0.5);
    }`,
});
const quad = new THREE.PlaneGeometry(1, 1);

function Camp({ s }: { s: Structure }) {
  const y = useMemo(() => (s.kind === 'cabin' ? floorLevel(s.x, s.z, s.rot, CABIN.w, CABIN.d) : Math.max(getHeight(s.x, s.z), floorAt(s.x, s.z))), [s.kind, s.x, s.z, s.rot]);
  const n = s.kind === 'fire' ? (s.lit || (s.fuel ?? 0) > 0 ? 1 : 0) : s.kind === 'rack' ? s.rack?.length ?? 0 : s.kind === 'cabin' ? (s.need ? Math.min(9, Math.floor(cabinProgress(s) * 10)) : 10) : 0;
  return (
    <group position={[s.x, y, s.z]} rotation={[0, s.rot, 0]}>
      <Pieces list={model(s.kind, n)} />
      {s.kind === 'fire' && s.lit && (
        <>
          <mesh position={[0, 0.06, 0]} geometry={quad} material={flameMat} renderOrder={4} frustumCulled={false} />
          <mesh position={[0, 0.5, 0]} geometry={quad} material={smokeMat} renderOrder={5} frustumCulled={false} />
        </>
      )}
    </group>
  );
}
function floorAt(x: number, z: number) {
  for (const s of useGame.getState().structures) if (s.kind === 'cabin' && !s.need && Math.hypot(s.x - x, s.z - z) < 3.2) return floorLevel(s.x, s.z, s.rot, CABIN.w, CABIN.d);
  for (const b of poiBuildings()) if (Math.hypot(b.x - x, b.z - z) < 3.4) return b.y;
  return -1e9;
}

// ----- Points of interest -----
function tentCloth(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(4.2, 3.2, 26, 20).rotateX(-Math.PI / 2), p = g.attributes.position as THREE.BufferAttribute, r = mulberry(12);
  const c = new Float32Array(p.count * 3), a = new THREE.Color('#c86a35'), b = new THREE.Color('#d8cfb8'), t = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    // one pole still stands; the rest has slumped over the gear beneath it
    const peak = 1.15 * Math.max(0, 1 - Math.hypot(x - 1.1, z * 1.1) / 1.9), lump = 0.34 * Math.max(0, 1 - Math.hypot(x + 0.9, z - 0.4) / 0.9) + 0.25 * Math.max(0, 1 - Math.hypot(x + 0.3, z + 0.9) / 0.7);
    p.setY(i, 0.05 + Math.pow(peak, 1.15) + lump + Math.sin(x * 7 + z * 5) * 0.025 + Math.sin(z * 11 - x * 3) * 0.02 + r() * 0.012);
    t.copy(Math.abs(z) < 0.35 ? b : a).multiplyScalar(0.75 + r() * 0.2); t.toArray(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); g.computeVertexNormals();
  return g;
}

function poiPieces(): { pos: V3; rot: number; list: Piece[] }[] {
  const out: { pos: V3; rot: number; list: Piece[] }[] = [];
  const [cabin, station] = poiBuildings();
  out.push({ pos: [cabin.x, cabin.y, cabin.z], rot: cabin.rot, list: house(CABIN.w, CABIN.d, 'old') });
  out.push({ pos: [station.x, station.y, station.z], rot: station.rot, list: house(STATION.w, STATION.d, 'station') });
  for (const p of POIS) {
    const k = new Kit(AGED), y = getHeight(p.x, p.z), stones = poiSolids().filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 20);
    if (p.kind === 'cave') {
      const geos = stones.map((o) => {
        const g = ROCKS[(stones.indexOf(o) % 2) * 2]().clone().toNonIndexed(), m = new THREE.Matrix4().compose(new THREE.Vector3(o.x - p.x, o.y, o.z - p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.x * 5), new THREE.Vector3(o.s, o.s * 1.25, o.s));
        g.applyMatrix4(m);
        const pa = g.attributes.position, c = new Float32Array(pa.count * 3);
        // rock facing the chamber never sees the sky: shade it into darkness
        for (let i = 0; i < pa.count; i++) { const d = Math.hypot(pa.getX(i), (pa.getY(i) - 1.2) * 1.1, pa.getZ(i)), l = 0.05 + 0.4 * THREE.MathUtils.smoothstep(d, 2.6, 5); c[i * 3] = l; c[i * 3 + 1] = l * 0.98; c[i * 3 + 2] = l * 0.92; }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        return { geo: g, mat: AGED.stone };
      });
      out.push({ pos: [p.x, y, p.z], rot: 0, list: geos });
      k.ball('stone', [3.1, 0.05, 3.1], [0, 0.01, 0], 0x15130f);
    } else if (p.kind === 'logging') {
      for (const o of stones) if (o.kind === 'stump') out.push({ pos: [o.x, getHeight(o.x, o.z), o.z], rot: o.x, list: [{ geo: stumpGeo().clone().scale(o.s, 1, o.s), mat: stumpMat }] });
      for (const [lx, ly] of [[-0.9, 0.3], [-0.3, 0.3], [0.3, 0.3], [0.9, 0.3], [-0.6, 0.82], [0, 0.82], [0.6, 0.82], [-0.3, 1.33], [0.3, 1.33]]) k.pole([-2.8 + k.r() * 0.3, ly, -5 + lx], [2.7 + k.r() * 0.3, ly, -5 + lx], 0.3, 0.27, 0x6f5843, true);
      // steam-era winch on skids
      for (const z of [-0.6, 0.6]) k.pole([-1.3, 0.14, z], [1.3, 0.14, z], 0.14, 0.13, 0x5a4a3a, true);
      k.pole([0, 0.75, -0.5], [0, 0.75, 0.5], 0.3, 0.3, 0x7a4f36, false, 'metal'); for (const z of [-0.52, 0.52]) k.pole([0, 0.75, z - 0.03], [0, 0.75, z + 0.03], 0.5, 0.5, 0x6d4431, false, 'metal');
      for (const z of [-0.66, 0.66]) k.box('metal', [0.16, 0.9, 0.08], [0, 0.55, z], 0x5d4a40).box('metal', [1.1, 0.08, 0.08], [0, 0.3, z], 0x5d4a40);
      k.box('metal', [0.6, 0.7, 0.8], [-0.95, 0.65, 0], 0x6a5346).pole([-0.95, 1, 0], [-0.95, 1.9, 0], 0.09, 0.08, 0x4d4540, false, 'metal');
      for (let i = 0; i < 4; i++) k.parts.cloth.push({ geo: new THREE.TorusGeometry(0.31, 0.018, 5, 20), color: 0x6a655c, pos: [0, 0.75, -0.3 + i * 0.17] });
      k.box('metal', [1.5, 0.2, 0.012], [2.4, 0.5, -2.9], 0x8a6a54, [0.3, 0.2, 0.25]);
    } else if (p.kind === 'wreck') {
      out.push({ pos: [p.x, y, p.z], rot: 0.9, list: [{ geo: tentCloth(), mat: M.cloth }] });
      k.pole([1.1, 0, 0.1], [1.1, 1.22, 0], 0.015, 0.015, 0xb9bcbf, false, 'metal');
      const pack = (x: number, z: number, c: number, r: number) => k.ball('cloth', [0.24, 0.34, 0.19], [x, 0.22, z], c, [1.2, r, 0.2]).ball('cloth', [0.17, 0.15, 0.1], [x + Math.sin(r) * 0.14, 0.3, z + Math.cos(r) * 0.14], c, [1.2, r, 0]).ball('cloth', [0.2, 0.1, 0.17], [x - Math.sin(r) * 0.3, 0.24, z - Math.cos(r) * 0.3], 0x3a3d38, [1.2, r, 0]);
      pack(3, 1.5, 0x3c5a48, 0.6); pack(-2.9, 2, 0x34486a, 2.4); pack(2.2, -2.9, 0x8a3b2c, 4);
      k.pole([-2.4, 0.13, -1.8], [-1.8, 0.13, -2.1], 0.13, 0.13, 0xc9b23e, false, 'cloth').box('cloth', [1.9, 0.03, 0.6], [3.4, 0.05, -0.9], 0xc7a43a, [0, 0.7, 0]);
      k.box('metal', [0.5, 0.28, 0.34], [-3.2, 0.15, 0.1], 0x5a6a72, [0, 0.4, 0]); k.pole([0.6, 0.05, 3.2], [0.72, 0.08, 3.1], 0.05, 0.05, 0xa9acb0, false, 'metal');
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28; k.rock([0.14, 0.12, 0.14], [-0.4 + Math.cos(a) * 0.45, 0.05, 4.4 + Math.sin(a) * 0.45]); }
      k.ball('stone', [0.38, 0.03, 0.38], [-0.4, 0.02, 4.4], 0x1f1c19);
    } else if (p.kind === 'cairn') {
      for (let i = 0; i < 26; i++) { const t = i / 26, r = 0.62 * (1 - t), a = i * 2.4; k.rock([0.3 - t * 0.12, 0.18, 0.26 - t * 0.1], [Math.cos(a) * r, 0.08 + t * 1.35, Math.sin(a) * r], 0x85827a); }
      k.box('metal', [0.26, 0.12, 0.17], [0.62, 0.07, 0.45], 0x8a8f7a, [0, 0.5, 0]);
    } else if (p.kind === 'spring') {
      for (const o of stones) k.rock([o.s, o.s, o.s], [o.x - p.x, o.y, o.z - p.z], 0x6f7264);
    } else if (p.kind === 'dock') {
      const n = Math.round((DOCK.x1 - DOCK.x0) / 0.3);
      for (let i = 0; i < n; i++) if (i % 17 !== 11) k.box('wood', [0.27, 0.06, DOCK.hw * 2 - k.r() * 0.18], [DOCK.x0 + 0.15 + i * 0.3 - p.x, DOCK.y - 0.03 + k.r() * 0.015, (k.r() - 0.5) * 0.1], 0x8a7f6f, [0, (k.r() - 0.5) * 0.03, 0]);
      for (const z of [-1, 1]) { k.box('wood', [DOCK.x1 - DOCK.x0, 0.16, 0.12], [(DOCK.x0 + DOCK.x1) / 2 - p.x, DOCK.y - 0.14, z], 0x5f5548); for (let x = DOCK.x0 + 3; x <= DOCK.x1; x += 4.5) k.pole([x - p.x, -4, z * 1.34], [x - p.x, DOCK.y + 0.55, z * 1.34], 0.1, 0.09, 0x5a4f42, true); }
      for (let i = 0; i < 4; i++) k.parts.cloth.push({ geo: new THREE.TorusGeometry(0.2 - i * 0.02, 0.02, 6, 18), color: CORD, pos: [3.6, DOCK.y + 0.03 + i * 0.03, 0.8], rot: [Math.PI / 2, 0, 0] });
      out.push({ pos: [p.x, 0, p.z], rot: 0, list: k.build() });
      continue;
    } else continue;
    out.push({ pos: [p.x, y, p.z], rot: p.kind === 'wreck' ? 0.9 : 0, list: k.build() });
  }
  return out;
}

function Pois() {
  const list = useMemo(poiPieces, []);
  const spring = POIS.find((p) => p.kind === 'spring')!;
  const groups = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => { const e = env.uEye.value; list.forEach((p, i) => { const g = groups.current[i]; if (g) g.visible = Math.hypot(p.pos[0] - e.x, p.pos[2] - e.z) < 330; }); });
  return (
    <group>
      {list.map((p, i) => <group key={i} ref={(g) => { groups.current[i] = g; }} position={p.pos} rotation={[0, p.rot, 0]}><Pieces list={p.list} /></group>)}
      <mesh position={[spring.x, getHeight(spring.x, spring.z) + 0.07, spring.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[2.4, 28]} /><meshStandardMaterial color="#1f3f40" roughness={0.06} metalness={0.15} transparent opacity={0.86} />
      </mesh>
    </group>
  );
}

// ----- Arrows in flight, line and bobber -----
export function Structures() {
  const list = useGame((s) => s.structures);
  return <group>{list.map((s) => <Camp key={s.id} s={s} />)}<Pois /></group>;
}

const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false, color: '#8fb07c' });
export function BuildGhost() {
  const plan = useGame((s) => s.buildPlan);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g || !plan) return;
    const spot = ghostSpot();
    g.position.set(spot.x, Math.max(getHeight(spot.x, spot.z), floorAt(spot.x, spot.z)) + 0.02, spot.z);
    g.rotation.y = P.yaw;
    ghostMat.color.set(spot.ok ? '#8fb07c' : '#c4604f');
  });
  useEffect(() => { ghostMat.color.set('#8fb07c'); }, [plan]);
  if (!plan) return null;
  return <group ref={ref}>{model(plan, plan === 'cabin' ? 10 : plan === 'fire' ? 1 : 0).map((p, i) => <mesh key={i} geometry={p.geo} material={ghostMat} />)}</group>;
}
