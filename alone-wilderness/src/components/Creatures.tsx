import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeParts, wind, env } from './assets';
import { L, surfaceMaterial } from './gfx/surfaces';
import { animals, MAX_TRACKS, SPECIES, TRACK_LIFE, tracks } from '../game/wildlife';
import type { Species } from '../game/wildlife';
import { projectiles } from '../game/projectiles';
import { useGame } from '../game/store';
import { getHeight, LAKE, meshHeight } from '../game/world';
import { WATER_Y } from '../game/constants';
import { hash2, mulberry } from '../game/rng';

type Ring = [z: number, y: number, hw: number, hh: number];

/** Skin a tube of ellipses along a spine in the y-z plane. Back darker, belly paler, a little mottling. */
function loft(rings: Ring[], base: number, belly: number, sides = 12, seed = 3): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], r = mulberry(seed);
  const a = new THREE.Color(base), b = new THREE.Color(belly), t = new THREE.Color();
  // resample with Catmull-Rom so silhouettes are smooth
  const pts: Ring[] = [];
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < 3; k++) {
    const u = k / 3, p = [rings[Math.max(0, i - 1)], rings[i], rings[i + 1], rings[Math.min(rings.length - 1, i + 2)]];
    pts.push([0, 1, 2, 3].map((c) => 0.5 * (2 * p[1][c] + (p[2][c] - p[0][c]) * u + (2 * p[0][c] - 5 * p[1][c] + 4 * p[2][c] - p[3][c]) * u * u + (3 * p[1][c] - p[0][c] - 3 * p[2][c] + p[3][c]) * u * u * u)) as Ring);
  }
  pts.push(rings[rings.length - 1]);
  pts.forEach((p, i) => {
    const q0 = pts[Math.max(0, i - 1)], q1 = pts[Math.min(pts.length - 1, i + 1)], dz = q1[0] - q0[0], dy = q1[1] - q0[1], l = Math.hypot(dz, dy) || 1;
    const uy = dz / l, uz = -dy / l; // ring "up", square to the spine
    for (let k = 0; k < sides; k++) {
      const an = (k / sides) * Math.PI * 2, s = Math.sin(an), c = Math.cos(an), hw = Math.max(0.001, p[2]), hh = Math.max(0.001, p[3]);
      pos.push(s * hw, p[1] + c * hh * uy, p[0] + c * hh * uz);
      t.copy(b).lerp(a, THREE.MathUtils.smoothstep(c, -0.75, -0.1)).multiplyScalar((0.9 + r() * 0.16) * (1 - Math.max(0, c) * 0.14)); col.push(t.r, t.g, t.b);
    }
  });
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const k1 = (k + 1) % sides, A = i * sides + k, B = i * sides + k1, C = A + sides, D = B + sides; idx.push(A, C, B, B, C, D); }
  for (const [e, flip] of [[0, false], [n - 1, true]] as const) { const c = pos.length / 3; pos.push(0, pts[e][1], pts[e][0]); col.push(a.r * 0.8, a.g * 0.8, a.b * 0.8); for (let k = 0; k < sides; k++) { const k1 = (k + 1) % sides; idx.push(c, ...(flip ? [e * sides + k1, e * sides + k] : [e * sides + k, e * sides + k1])); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}
const join = (...g: THREE.BufferGeometry[]) => mergeGeometries(g, false)!;
const sph = (r: number) => new THREE.SphereGeometry(r, 9, 7);

interface Rig { body: THREE.BufferGeometry; head: THREE.BufferGeometry; leg: THREE.BufferGeometry; neck: [number, number]; hips: [x: number, z: number, y: number, s: number][]; graze: number; legLen: number }

/** A leg hanging from the origin: muscle, joint, shin, foot. */
function leg(len: number, top: number, shin: number, foot: number, color: number, footColor: number, hock: number) {
  const g = loft([[0, -len * 1, foot, foot * 1.3], [0.004, -len * 0.95, foot, foot * 1.25], [-hock * 0.3, -len * 0.84, shin, shin], [-hock, -len * 0.5, shin * 1.2, shin * 1.35], [0, -len * 0.2, top * 0.8, top * 1.25], [0, len * 0.16, top * 0.5, top]], color, color, 8);
  const c = g.attributes.color as THREE.BufferAttribute, p = g.attributes.position, f = new THREE.Color(footColor);
  for (let i = 0; i < c.count; i++) if (p.getY(i) < -len * 0.91) c.setXYZ(i, f.r, f.g, f.b);
  return g;
}

function buildRig(sp: Species): Rig {
  const [L, H, W] = SPECIES[sp].body, c = SPECIES[sp].color;
  const mul = (x: number) => new THREE.Color(c).multiplyScalar(x).getHex(), mix = (to: string, t: number) => new THREE.Color(c).lerp(new THREE.Color(to), t).getHex();
  const pale = mix('#e8e0cc', 0.62), dark = mul(0.5);
  const eyes = (x: number, y: number, z: number, r: number) => [-1, 1].map((s) => ({ geo: sph(r), color: 0x0c0a08, pos: [s * x, y, z] as [number, number, number] }));
  const ears = (x: number, y: number, z: number, w: number, h: number, splay: number, color = c, back = -0.25) => [-1, 1].map((s) => ({ geo: new THREE.ConeGeometry(w, h, 7).translate(0, h / 2, 0), color, pos: [s * x, y, z] as [number, number, number], rot: [back, 0, -s * splay] as [number, number, number], scale: [1, 1, 0.45] as [number, number, number] }));
  const hoofed = (k: number, antlers: boolean): Rig => {
    const body = join(
      loft([[-0.52 * L, 0.84 * H, 0.03, 0.04], [-0.48 * L, 0.82 * H, W * 0.28, H * 0.13], [-0.32 * L, 0.79 * H, W * 0.44, H * 0.215], [-0.05 * L, 0.77 * H, W * 0.45, H * 0.215], [0.2 * L, 0.77 * H, W * 0.43, H * 0.235], [0.38 * L, 0.82 * H, W * 0.33, H * 0.2], [0.5 * L, 0.88 * H, W * 0.17, H * 0.12]], c, pale, 14),
      mergeParts([{ geo: new THREE.ConeGeometry(0.045 * k, 0.24 * k, 6), color: pale, pos: [0, 0.78 * H, -0.53 * L], rot: [Math.PI + 0.35, 0, 0], scale: [1, 1, 0.5] }]),
    );
    const neckC = antlers ? dark : c;
    const head = join(
      loft([[-0.06 * k, -0.08 * k, 0.09 * k, 0.17 * k], [0.07 * k, 0.14 * k, 0.07 * k, 0.115 * k], [0.16 * k, 0.36 * k, 0.055 * k, 0.085 * k], [0.24 * k, 0.48 * k, 0.05 * k, 0.07 * k]], neckC, antlers ? dark : pale, 10),
      loft([[0.13 * k, 0.5 * k, 0.03 * k, 0.04 * k], [0.19 * k, 0.51 * k, 0.065 * k, 0.075 * k], [0.29 * k, 0.485 * k, 0.062 * k, 0.068 * k], [0.42 * k, 0.435 * k, 0.038 * k, 0.042 * k], [0.51 * k, 0.41 * k, 0.032 * k, 0.034 * k], [0.54 * k, 0.4 * k, 0.014 * k, 0.018 * k]], c, pale, 10),
      mergeParts([
        ...eyes(0.056 * k, 0.505 * k, 0.285 * k, 0.014 * k), { geo: sph(0.022 * k), color: 0x14110e, pos: [0, 0.412 * k, 0.53 * k] }, ...ears(0.055 * k, 0.55 * k, 0.17 * k, 0.04 * k, 0.17 * k, 0.95),
        ...(antlers ? [-1, 1].flatMap((s) => [[0.05, 0.56, 0.2, 0.28, 0.5, -0.2, 0.34], [0.2, 0.84, 0.13, 0.38, 0.35, -0.35, 0.3], [0.1, 0.66, 0.22, 0.2, 0.2, 1, 0.16], [0.18, 0.8, 0.16, 0.2, 0.3, 0.9, 0.16], [0.27, 0.98, 0.1, 0.18, 0.1, 0.7, 0.16]].map(([x, y, z, h, sz, rx]) => ({ geo: new THREE.CylinderGeometry(0.006 * k, 0.014 * k, h * k, 5).translate(0, (h * k) / 2, 0), color: 0x8f7a58, pos: [s * x * k, y * k, z * k] as [number, number, number], rot: [rx, 0, -s * sz] as [number, number, number] }))) : []),
      ]),
    );
    const len = 0.68 * H;
    return { body, head, neck: [0.43 * L, 0.86 * H], leg: leg(len, W * 0.2, W * 0.055, W * 0.06, mix('#4a3522', 0.3), 0x1b1511, 0.02), legLen: len, graze: 2.05, hips: [[W * 0.25, 0.34 * L, len, 1], [-W * 0.25, 0.34 * L, len, 1], [W * 0.27, -0.37 * L, len, 1.22], [-W * 0.27, -0.37 * L, len, 1.22]] };
  };
  switch (sp) {
    case 'deer': return hoofed(0.86, false);
    case 'elk': return hoofed(1.4, true);
    case 'bear': {
      const muz = 0x7a5b3e;
      return {
        body: loft([[-0.55 * L, 0.72 * H, 0.05, 0.06], [-0.5 * L, 0.7 * H, W * 0.3, H * 0.22], [-0.3 * L, 0.7 * H, W * 0.47, H * 0.32], [0, 0.66 * H, W * 0.5, H * 0.33], [0.25 * L, 0.72 * H, W * 0.46, H * 0.32], [0.42 * L, 0.76 * H, W * 0.34, H * 0.25], [0.52 * L, 0.78 * H, W * 0.2, H * 0.16]], c, dark, 14),
        head: join(
          loft([[-0.12, -0.02, 0.2, 0.24], [0.08, 0.04, 0.19, 0.2], [0.2, 0.08, 0.17, 0.17], [0.32, 0.07, 0.14, 0.135], [0.38, 0.04, 0.085, 0.085]], c, c, 12),
          loft([[0.33, 0.03, 0.075, 0.075], [0.46, 0.005, 0.058, 0.056], [0.54, 0, 0.045, 0.045], [0.56, 0, 0.02, 0.02]], muz, muz, 10),
          mergeParts([...eyes(0.085, 0.1, 0.35, 0.014), { geo: sph(0.03), color: 0x0c0a08, pos: [0, 0.025, 0.555] }, { geo: sph(0.065), color: c, pos: [0.13, 0.23, 0.17], scale: [1, 1, 0.5] }, { geo: sph(0.065), color: c, pos: [-0.13, 0.23, 0.17], scale: [1, 1, 0.5] }]),
        ),
        neck: [0.46 * L, 0.8 * H], leg: leg(0.56 * H, 0.17, 0.095, 0.1, c, 0x15110e, 0.02), legLen: 0.56 * H, graze: 0.95,
        hips: [[W * 0.27, 0.32 * L, 0.56 * H, 1], [-W * 0.27, 0.32 * L, 0.56 * H, 1], [W * 0.28, -0.33 * L, 0.56 * H, 1.15], [-W * 0.28, -0.33 * L, 0.56 * H, 1.15]],
      };
    }
    case 'wolf': return {
      body: join(
        loft([[-0.48 * L, 0.82 * H, 0.03, 0.04], [-0.43 * L, 0.8 * H, W * 0.27, H * 0.13], [-0.25 * L, 0.79 * H, W * 0.33, H * 0.17], [0, 0.77 * H, W * 0.37, H * 0.2], [0.2 * L, 0.76 * H, W * 0.43, H * 0.25], [0.36 * L, 0.82 * H, W * 0.34, H * 0.21], [0.45 * L, 0.88 * H, W * 0.2, H * 0.13]], c, pale, 12),
        loft([[-0.45 * L, 0.84 * H, 0.03, 0.03], [-0.56 * L, 0.72 * H, 0.055, 0.055], [-0.64 * L, 0.52 * H, 0.06, 0.06], [-0.68 * L, 0.34 * H, 0.012, 0.012]], mul(0.8), c, 8),
      ),
      head: join(
        loft([[-0.1, -0.04, 0.11, 0.14], [0.06, 0.06, 0.1, 0.12], [0.16, 0.11, 0.088, 0.09], [0.26, 0.1, 0.068, 0.068], [0.33, 0.07, 0.038, 0.042], [0.43, 0.055, 0.027, 0.03], [0.455, 0.055, 0.012, 0.014]], c, pale, 11),
        mergeParts([...eyes(0.052, 0.13, 0.255, 0.011), { geo: sph(0.018), color: 0x0c0a08, pos: [0, 0.068, 0.45] }, ...ears(0.052, 0.17, 0.14, 0.036, 0.11, 0.2, dark, -0.05)]),
      ),
      neck: [0.42 * L, 0.9 * H], leg: leg(0.68 * H, 0.055, 0.021, 0.03, mix('#d8d0bc', 0.25), 0x3a3631, 0.03), legLen: 0.68 * H, graze: 0.75,
      hips: [[W * 0.23, 0.29 * L, 0.68 * H, 1], [-W * 0.23, 0.29 * L, 0.68 * H, 1], [W * 0.23, -0.36 * L, 0.68 * H, 1.2], [-W * 0.23, -0.36 * L, 0.68 * H, 1.2]],
    };
    case 'rabbit': return {
      body: join(loft([[-0.5 * L, 0.3 * H, 0.02, 0.03], [-0.42 * L, 0.38 * H, W * 0.3, H * 0.28], [-0.15 * L, 0.5 * H, W * 0.38, H * 0.4], [0.15 * L, 0.45 * H, W * 0.3, H * 0.32], [0.34 * L, 0.5 * H, W * 0.19, H * 0.2]], c, pale, 11), mergeParts([{ geo: sph(0.035), color: 0xf0ece0, pos: [0, 0.42 * H, -0.52 * L] }])),
      head: join(loft([[-0.03, -0.01, 0.03, 0.035], [0.03, 0.03, 0.045, 0.045], [0.08, 0.025, 0.036, 0.038], [0.115, 0.01, 0.015, 0.018]], c, pale, 9), mergeParts([...eyes(0.037, 0.04, 0.055, 0.009), ...ears(0.022, 0.055, 0.008, 0.026, 0.17, 0.14, mul(0.8), -0.22)])),
      neck: [0.36 * L, 0.62 * H], leg: leg(0.38 * H, 0.03, 0.013, 0.018, c, pale, 0.01), legLen: 0.38 * H, graze: 0.6,
      hips: [[0.04, 0.22 * L, 0.36 * H, 0.8], [-0.04, 0.22 * L, 0.36 * H, 0.8], [0.065, -0.24 * L, 0.38 * H, 1.5], [-0.065, -0.24 * L, 0.38 * H, 1.5]],
    };
    default: return {
      body: join(loft([[-0.5 * L, 0.75 * H, 0.02, 0.015], [-0.3 * L, 0.72 * H, W * 0.25, H * 0.24], [0, 0.72 * H, W * 0.38, H * 0.38], [0.25 * L, 0.82 * H, W * 0.28, H * 0.32], [0.38 * L, 0.95 * H, W * 0.15, H * 0.18]], c, 0x8a7a62, 10), mergeParts([{ geo: new THREE.CircleGeometry(0.1, 8, 0.5, 2.14), color: 0x2f251b, pos: [0, 0.74 * H, -0.42 * L], rot: [-1.9, 0, 0] }, { geo: new THREE.CircleGeometry(0.1, 8, 0.5, 2.14).rotateY(Math.PI), color: 0x2f251b, pos: [0, 0.74 * H, -0.42 * L], rot: [-1.9, 0, 0] }])),
      head: join(loft([[-0.01, -0.01, 0.022, 0.026], [0.012, 0.035, 0.02, 0.022], [0.03, 0.055, 0.021, 0.021], [0.048, 0.05, 0.012, 0.012]], mul(0.8), c, 8), mergeParts([...eyes(0.018, 0.06, 0.035, 0.005), { geo: new THREE.ConeGeometry(0.008, 0.025, 5), color: 0x1c1712, pos: [0, 0.048, 0.058], rot: [Math.PI / 2, 0, 0] }])),
      neck: [0.36 * L, 1.02 * H], leg: leg(0.45 * H, 0.016, 0.007, 0.012, c, 0x6b5a44, 0), legLen: 0.45 * H, graze: 1.5,
      hips: [[0.03, 0, 0.45 * H, 1], [-0.03, 0, 0.45 * H, 1]],
    };
  }
}

const KINDS = Object.keys(SPECIES) as Species[];
const CAP = 16;
interface Pose { neck: number; gait: number; x: number; z: number; phase: number; pitch: number; seen: number }
const O = new THREE.Object3D(), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), M3 = new THREE.Matrix4(), T = new THREE.Vector3(), C = new THREE.Color();

/** Hoof or paw prints, pressed flat. */
function printGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const disc = (x: number, z: number, sx: number, sz: number) => parts.push(new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2).scale(sx, 1, sz).translate(x, 0, z));
  for (const [ox, oz] of [[-0.11, -0.16], [0.11, 0.16]]) { disc(ox, oz - 0.02, 0.045, 0.045); for (const t of [-1, 0, 1]) disc(ox + t * 0.036, oz + 0.055 - Math.abs(t) * 0.014, 0.016, 0.024); }
  return mergeGeometries(parts, false)!;
}

export function Creatures() {
  const rigs = useMemo(() => {
    const fur = surfaceMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { layer: L.cloth, scale: 3.2, tint: true, strength: 1.1, local: true });
    return KINDS.map((sp) => {
      const r = buildRig(sp), mk = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, fur, n); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.setColorAt(0, C.set('#fff')); return m; };
      return { sp, r, body: mk(r.body, CAP), head: mk(r.head, CAP), legs: mk(r.leg, CAP * r.hips.length) };
    });
  }, []);
  const poses = useMemo(() => new Map<number, Pose>(), []);
  const printMat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), []);
  const printGeo = useMemo(printGeometry, []);
  const prints = useRef<THREE.InstancedMesh>(null);
  const birds = useRef<THREE.InstancedMesh>(null), wings = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const ringState = useMemo(() => [0, 1, 2, 3].map((i) => ({ t: 1 + i * 2.3, x: 0, z: 0 })), []);
  const birdGeo = useMemo(() => loft([[-0.3, 0.02, 0.05, 0.008], [-0.14, 0, 0.03, 0.025], [0.05, 0, 0.055, 0.05], [0.18, 0.02, 0.035, 0.035], [0.27, 0.015, 0.008, 0.008]], 0x1c1c1e, 0x26262a, 7), []);
  const wingGeo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.14, 0.3, 0.02, -0.13, 0, 0, 0.12, 0.3, 0.02, -0.13, 0.34, 0.03, 0.14, 0.34, 0.03, 0.14, 0.3, 0.02, -0.13, 0.66, 0, -0.1], 3)); g.computeVertexNormals(); return g; }, []);
  const arrows = useRef<(THREE.Group | null)[]>([]);
  const printT = useRef(0);
  useEffect(() => () => rigs.forEach((r) => { r.body.dispose(); r.head.dispose(); r.legs.dispose(); }), [rigs]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05), s = useGame.getState(), eye = env.uEye.value, time = wind.uTime.value;
    const count = KINDS.map(() => 0);
    const draw = (sp: Species, id: number, x: number, y: number, z: number, hd: number, neck: number, swing: number, phase: number, pitch: number, lie: number, crouch: number) => {
      const k = KINDS.indexOf(sp), e = rigs[k], i = count[k];
      if (i >= CAP) return;
      count[k]++;
      const size = 0.92 + hash2(id, 3, 7) * 0.16, r = e.r;
      const gait = Math.abs(Math.sin(phase)) * swing * r.legLen * 0.09;
      O.position.set(x, y + gait - crouch * r.legLen * 0.72 * size, z); O.rotation.set(-pitch, hd, lie * 1.5, 'YXZ'); O.scale.setScalar(size);
      if (lie) O.position.y = y + SPECIES[sp].body[2] * 0.34;
      O.updateMatrix(); M1.copy(O.matrix);
      if (lie) M1.multiply(M2.makeTranslation(0, -r.neck[1] * 0.75, 0));
      e.body.setMatrixAt(i, M1);
      const shade = 0.86 + hash2(id, 9, 2) * 0.28; C.setRGB(shade, shade, shade); e.body.setColorAt(i, C); e.head.setColorAt(i, C);
      e.head.setMatrixAt(i, M2.copy(M1).multiply(M3.makeTranslation(0, r.neck[1], r.neck[0])).multiply(M3.makeRotationX(neck)));
      const n = r.hips.length;
      r.hips.forEach(([hx, hz, hy, hs], l) => {
        // walk: diagonal pairs; run: fore and hind pairs gather and reach
        const ph = phase + (swing > 0.75 ? (l < 2 ? l * 0.35 : Math.PI + (l - 2) * 0.35) : l === 0 || l === 3 ? 0 : Math.PI);
        const a = lie ? 0.25 + l * 0.12 : crouch ? (l < 2 ? -1.35 : 1.3) * crouch : Math.sin(ph) * swing * 0.8;
        e.legs.setColorAt(i * n + l, C);
        e.legs.setMatrixAt(i * n + l, M2.copy(M1).multiply(M3.makeTranslation(hx, hy, hz)).multiply(M3.makeRotationX(a)).multiply(M3.makeScale(hs, 1, hs)));
      });
    };

    for (const a of animals) {
      if (a.state === 'dead') continue;
      let p = poses.get(a.id);
      if (!p) poses.set(a.id, (p = { neck: 0, gait: 0, x: a.x, z: a.z, phase: a.id, pitch: 0, seen: 0 }));
      p.seen = time;
      const moved = Math.hypot(a.x - p.x, a.z - p.z), speed = moved / Math.max(dt, 1e-3); p.x = a.x; p.z = a.z;
      const def = SPECIES[a.sp], rig = rigs[KINDS.indexOf(a.sp)].r;
      p.gait += (Math.min(1, speed / (def.run * 0.72)) * 0.75 + (speed > 0.15 ? 0.3 : 0) - p.gait) * Math.min(1, dt * 7);
      p.phase += (moved / (rig.legLen * (1.5 + p.gait * 1.6))) * Math.PI;
      const near = Math.hypot(a.x - eye.x, a.z - eye.z) < 60;
      const want = a.state === 'graze' ? rig.graze + Math.sin(time * 1.3 + a.id) * 0.06 : a.state === 'flee' ? 0.45 : a.state === 'stalk' ? 0.4 : a.state === 'charge' ? 0.25 : a.state === 'rest' ? 0.35 : a.state === 'alert' ? -0.12 : 0.1 + Math.sin(time * 0.5 + a.id * 2) * 0.08;
      p.neck += (want - p.neck) * Math.min(1, dt * (a.state === 'alert' ? 12 : 3));
      if (near) { const L = def.body[0] * 0.5, sx = Math.sin(a.hd) * L, sz = Math.cos(a.hd) * L, t = Math.atan2(meshHeight(a.x + sx, a.z + sz) - meshHeight(a.x - sx, a.z - sz), 2 * L); p.pitch += (t - p.pitch) * Math.min(1, dt * 6); }
      draw(a.sp, a.id, a.x, a.sp === 'grouse' && a.flyY > 0 ? a.y : near ? meshHeight(a.x, a.z) : a.y, a.z, a.hd, p.neck, Math.min(1, p.gait), p.phase, p.pitch, 0, a.state === 'rest' ? 1 : 0);
    }
    for (const c of s.carcasses) draw(c.sp as Species, c.id, c.x, meshHeight(c.x, c.z), c.z, c.id * 2.1, 0.5, 0, 0, 0, 1, 0);
    rigs.forEach((e, k) => { const n = count[k]; e.body.count = e.head.count = n; e.legs.count = n * e.r.hips.length; for (const m of [e.body, e.head, e.legs]) { m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } });
    if (poses.size > 120) for (const [id, p] of poses) if (time - p.seen > 5) poses.delete(id);

    // Tracks: pressed prints; blood stays red
    printT.current -= dt;
    const pm = prints.current;
    if (pm && printT.current <= 0) {
      printT.current = 0.25;
      let n = 0;
      for (const t of tracks) {
        if (n >= MAX_TRACKS || Math.hypot(t.x - eye.x, t.z - eye.z) > 30) continue;
        const k = { deer: 0.8, elk: 1.25, bear: 1.6, wolf: 0.95, rabbit: 0.5, grouse: 0.38 }[t.sp] * (0.55 + 0.45 * Math.min(1, t.life / (TRACK_LIFE * 0.4)));
        O.position.set(t.x, meshHeight(t.x, t.z) + 0.02, t.z); O.rotation.set(0, t.hd, 0); O.scale.set(k, 1, k); O.updateMatrix();
        pm.setMatrixAt(n, O.matrix); pm.setColorAt(n, C.set(t.blood ? '#5a0f0c' : t.read ? '#3a2f22' : '#17110b')); n++;
      }
      pm.count = n; pm.visible = n > 0; pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    }

    // Ravens over the valley by day, plus the wings of any flushed grouse
    const hour = s.inGame ? s.hour : 7, flying = hour > 5.5 && hour < 19.5 && s.weather.rain < 0.35;
    const bm = birds.current, wm = wings.current;
    if (bm && wm) {
      let n = 0, w = 0;
      const wing = (base: THREE.Matrix4, flap: number, scale: number) => { for (const sd of [1, -1]) wm.setMatrixAt(w++, M2.copy(base).multiply(M3.makeScale(sd * scale, scale, scale)).multiply(M3.makeRotationZ(flap))); };
      if (flying) for (let i = 0; i < 7; i++) {
        const flock = i < 4 ? 0 : 1, R = 30 + flock * 35 + hash2(i, 1, 5) * 12, v = 0.13 - flock * 0.04, a = time * v + i * 0.22 + flock * 3;
        const cx = Math.round(eye.x / 240) * 240 + 50, cz = Math.round(eye.z / 240) * 240 - 60;
        O.position.set(cx + Math.cos(a) * R, 34 + flock * 16 + getHeight(cx, cz) + Math.sin(time * 0.3 + i) * 3, cz + Math.sin(a) * R); O.rotation.set(0, -a, 0.28, 'YXZ'); O.scale.setScalar(1.15); O.updateMatrix();
        bm.setMatrixAt(n++, O.matrix);
        const beat = Math.sin(time * 0.4 + i * 1.7) > 0.1 ? Math.sin(time * 9 + i) * 0.6 : 0.12;
        wing(O.matrix, beat, 1);
      }
      for (const a of animals) if (a.state === 'fly' && w < 30) { O.position.set(a.x, a.y + 0.14, a.z); O.rotation.set(0, a.hd, 0); O.scale.setScalar(1); O.updateMatrix(); wing(O.matrix, Math.sin(time * 38) * 0.9, 0.48); }
      bm.count = n; wm.count = w; bm.visible = n > 0; wm.visible = w > 0; bm.instanceMatrix.needsUpdate = true; wm.instanceMatrix.needsUpdate = true;
    }

    // Rings where fish rise, more often at dawn and dusk
    ringState.forEach((r, i) => {
      const m = rings.current[i]; if (!m) return;
      r.t -= dt;
      if (r.t <= 0) { const a = Math.random() * 6.28, d = 8 + Math.random() * 30; r.x = eye.x + Math.cos(a) * d; r.z = eye.z + Math.sin(a) * d; r.t = 2.4 + Math.random() * (Math.abs(hour - 6.5) < 1.5 || Math.abs(hour - 19) < 1.5 ? 3 : 9); if (Math.hypot(r.x - LAKE.x, r.z - LAKE.z) > LAKE.r || getHeight(r.x, r.z) > WATER_Y - 0.7) r.x = 1e6; }
      const u = 1 - Math.min(1, r.t / 2.4); m.visible = r.t < 2.4 && r.x < 1e5 && s.weather.rain < 0.3;
      if (m.visible) { m.position.set(r.x, WATER_Y + 0.012, r.z); m.scale.setScalar(0.1 + u * 1.5); (m.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - u); (m.material as THREE.MeshBasicMaterial).color.copy(env.uHorizon.value); }
    });

    arrows.current.forEach((g, i) => {
      if (!g) return;
      const p = projectiles[i]; g.visible = !!p; if (!p) return;
      g.position.set(p.x, p.y, p.z); g.lookAt(T.set(p.x + p.vx, p.y + p.vy, p.z + p.vz)); g.scale.set(p.item === 'spear' ? 2.6 : 1, p.item === 'spear' ? 2.6 : 1, p.item === 'spear' ? 2.2 : 1);
    });
  });

  return (
    <group>
      {rigs.flatMap((r) => [<primitive key={`${r.sp}b`} object={r.body} />, <primitive key={`${r.sp}h`} object={r.head} />, <primitive key={`${r.sp}l`} object={r.legs} />])}
      <instancedMesh ref={prints} args={[printGeo, printMat, MAX_TRACKS]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={birds} args={[birdGeo, undefined, 8]} frustumCulled={false}><meshStandardMaterial vertexColors roughness={0.7} /></instancedMesh>
      <instancedMesh ref={wings} args={[wingGeo, undefined, 40]} frustumCulled={false}><meshStandardMaterial color="#1b1b1e" roughness={0.8} side={THREE.DoubleSide} /></instancedMesh>
      {ringState.map((_, i) => <mesh key={i} ref={(m) => { rings.current[i] = m; }} visible={false} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}><ringGeometry args={[0.82, 1, 32]} /><meshBasicMaterial transparent depthWrite={false} /></mesh>)}
      {[0, 1, 2, 3, 4, 5].map((i) => <group key={i} ref={(g) => { arrows.current[i] = g; }} visible={false}><mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.006, 0.006, 0.75, 5]} /><meshStandardMaterial color="#b3925f" /></mesh><mesh position={[0, 0, 0.4]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.014, 0.06, 5]} /><meshStandardMaterial color="#5a5a5e" /></mesh></group>)}
    </group>
  );
}
