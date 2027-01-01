import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { gfx, useGame } from '../game/store';
import { buildingAt, DOCK, fallsSpace, onDock, getChunk, felledTrees, meadowAt, meshHeight, riverStones, rockyAt, trailDistance } from '../game/world';
import type { Pickup } from '../game/world';
import { falling } from '../game/actions';
import { CHUNK_SIZE } from '../game/constants';
import { hash2, clamp, mulberry, smoothstep, vnoise } from '../game/rng';
import { InstancedSet, Inst } from './InstancedSet';
import { landAt, stream } from './Terrain';
import { reflecting } from './Water';
import { light } from './Atmosphere';
import { canopyTarget, env } from './gfx/env';
import { bakeAtlas, leafDepth, leafMaterial } from './gfx/foliage';
import { bakeImpostors, IMP_CAP } from './gfx/impostor';
import { bladeGeo, COVER, LOGS, LOGS_FAR, ROCKS, ROCKS_FAR, stumpGeo, treeLook, VARIANTS } from './gfx/plants';
import type { CoverKind } from './gfx/plants';
import { L, surfaceMaterial } from './gfx/surfaces';
import { COVER_DENSITY, COVER_RANGE, TREE_MID, TREE_NEAR, VIEW_RADIUS } from './gfx/quality';

const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0), PV = new THREE.Vector3(), SV = new THREE.Vector3(), COL = new THREE.Color();

// ----- Instances drawn in two lists: those in view, then those that only matter for their shadows -----
class Set3 {
  mesh: THREE.InstancedMesh; n = 0; shown = 0; nearShadow = 0; cap: number; mats: Float32Array; cols: Float32Array;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, cast: boolean, depth?: THREE.Material) {
    const m = (this.mesh = new THREE.InstancedMesh(geo, mat, cap)); this.cap = cap; this.mats = m.instanceMatrix.array as Float32Array;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); this.cols = m.instanceColor.array as Float32Array;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; m.count = 0; if (depth) m.customDepthMaterial = depth;
    m.onBeforeShadow = (_r, _o, _c, sc) => { m.count = light.near && sc === light.near.shadow.camera ? this.nearShadow : this.n; }; m.onAfterShadow = () => { m.count = this.shown; };
  }
  begin() { this.n = 0; }
  put(src: Float32Array, i: number, col: Float32Array) { if (this.n >= this.cap) return; const k = this.n++; for (let a = 0, d = k * 16, s = i * 16; a < 16; a++) this.mats[d + a] = src[s + a]; this.cols[k * 3] = col[i * 3]; this.cols[k * 3 + 1] = col[i * 3 + 1]; this.cols[k * 3 + 2] = col[i * 3 + 2]; }
  end() {
    const m = this.mesh; m.count = this.shown; m.visible = this.n > 0;
    for (const [a, size] of [[m.instanceMatrix, 16], [m.instanceColor!, 3]] as const) { a.clearUpdateRanges(); if (this.n) { a.addUpdateRange(0, this.n * size); a.needsUpdate = true; } }
  }
  dispose() { this.mesh.dispose(); }
}

interface ChunkTrees { n: number; pos: Float32Array; mats: Float32Array; cols: Float32Array; v: Uint8Array; h: Float32Array; w: Float32Array; felled: number; top: number; low: number }
function buildTrees(cx: number, cz: number): ChunkTrees {
  const c = getChunk(cx, cz), list = c.trees.filter((t) => !felledTrees.has(t.id)), n = list.length, o: ChunkTrees = { n, pos: new Float32Array(n * 3), mats: new Float32Array(n * 16), cols: new Float32Array(n * 3), v: new Uint8Array(n), h: new Float32Array(n), w: new Float32Array(n), felled: c.trees.length - n, top: -1e9, low: 1e9 };
  list.forEach((t, i) => {
    const L = treeLook(t), V = VARIANTS[L.v], lean = (hash2(t.x * 7, t.z * 7, 12) - 0.5) * 0.05;
    M.compose(PV.set(t.x, t.y, t.z), Q.setFromEuler(E.set(lean, t.rot, lean * 0.7)), SV.set(L.sx, L.sy, L.sx)).toArray(o.mats, i * 16);
    o.pos.set([t.x, t.y, t.z], i * 3); o.cols.set(L.tint, i * 3); o.v[i] = L.v; o.h[i] = V.h * L.sy; o.w[i] = V.w * L.sx; o.top = Math.max(o.top, t.y + o.h[i]); o.low = Math.min(o.low, t.y);
  });
  return o;
}

const planes = new THREE.Frustum(), lastDir = new THREE.Vector3(), dirV = new THREE.Vector3();
/** Camera state shared by everything that sorts itself by distance and view. Recomputed when the view has really moved. */
const viewState = { tick: 0, x: 1e9, z: 1e9, fov: 0 };
function trackView(cam: THREE.PerspectiveCamera) {
  cam.updateMatrixWorld(); cam.getWorldDirection(dirV); const e = cam.matrixWorld.elements;
  if (Math.hypot(e[12] - viewState.x, e[14] - viewState.z) < 0.6 && dirV.dot(lastDir) > 0.9992 && Math.abs(cam.fov - viewState.fov) < 0.8) return;
  viewState.x = e[12]; viewState.z = e[14]; viewState.fov = cam.fov; lastDir.copy(dirV); viewState.tick++;
  planes.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}
function inView(x: number, y: number, z: number, r: number) { for (let i = 0; i < 4; i++) { const p = planes.planes[i], n = p.normal; if (n.x * x + n.y * y + n.z * z + p.constant < -r) return false; } return true; }
const boxV = new THREE.Box3();
const chunkInView = (cx: number, cz: number, lo: number, hi: number, pad = 8) => { boxV.min.set(cx * CHUNK_SIZE - pad, lo - 2, cz * CHUNK_SIZE - pad); boxV.max.set((cx + 1) * CHUNK_SIZE + pad, hi + 4, (cz + 1) * CHUNK_SIZE + pad); return planes.intersectsBox(boxV); };

const SHADOW_REACH = [0, 80, 115, 145];

/** The trees: full detail beside the player, simpler further out, cards beyond, and a cover map for the light below. */
function Forest() {
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const veg = useGame((s) => gfx(s.settings, 'vegetation')), shadows = useGame((s) => gfx(s.settings, 'shadows')), q = useGame((s) => s.settings.quality);
  const K = useMemo(() => {
    bakeAtlas(gl, q === 0 ? 1024 : 2048);
    const imp = bakeImpostors(gl, q > 0), lodN = { value: new THREE.Vector4() }, lodM = { value: new THREE.Vector4() };
    const matN = leafMaterial({ lod: lodN, alphaCover: q > 0 }), matM = leafMaterial({ lod: lodM, alphaCover: q > 0 });
    const near = VARIANTS.map((v) => new Set3(v.near(), matN, 260, true, leafDepth())), mid = VARIANTS.map((v) => new Set3(v.mid(), matM, 1400, true, leafDepth()));
    // cover map: each crown stamped from above
    const splat = new THREE.InstancedBufferGeometry(); splat.setIndex([0, 1, 2, 0, 2, 3]); splat.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); const sA = new THREE.InstancedBufferAttribute(new Float32Array(IMP_CAP * 4), 4), sB = new THREE.InstancedBufferAttribute(new Float32Array(IMP_CAP), 1); splat.setAttribute('aS', sA); splat.setAttribute('aC', sB); splat.instanceCount = 0;
    const sm = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquation: THREE.AddEquation, blendEquationAlpha: THREE.MaxEquation, uniforms: { uCanopyRect: env.uCanopyRect },
      vertexShader: 'attribute vec4 aS; attribute float aC; varying vec2 vQ; varying float vH, vC; uniform vec3 uCanopyRect; void main() { vQ = position.xy; vH = aS.w; vC = aC; gl_Position = vec4((aS.xz + position.xy * aS.y - uCanopyRect.xy) / uCanopyRect.z * 2.0, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vQ; varying float vH, vC; void main() { float d = dot(vQ, vQ); if (d > 1.0) discard; gl_FragColor = vec4(vec3((1.0 - d) * (1.0 - d) * vC), vH); }' });
    const sMesh = new THREE.Mesh(splat, sm); sMesh.frustumCulled = false; const sScene = new THREE.Scene(); sScene.add(sMesh);
    return { imp, lodN, lodM, matN, matM, near, mid, splat, sA, sB, sm, sScene, cam: new THREE.Camera() };
  }, [gl, q]);
  const chunks = useMemo(() => new Map<string, ChunkTrees>(), []);
  const seen = useRef({ tick: -1, v: -1, felled: -1, key: '', canopy: '' });
  useEffect(() => () => { K.imp.dispose(); [...K.near, ...K.mid].forEach((s) => s.dispose()); K.matN.dispose(); K.matM.dispose(); K.splat.dispose(); K.sm.dispose(); }, [K]);
  const farN = useRef({ far: 0, all: 0 });
  useMemo(() => { const m = K.imp.mesh; m.onBeforeRender = () => { K.imp.geo.instanceCount = reflecting.value ? farN.current.all : farN.current.far; if (reflecting.value) K.imp.fade.value.set(-2, -1); }; m.onAfterRender = () => { K.imp.fade.value.set(TREE_MID[veg] - 4, TREE_MID[veg]); }; }, [K, veg]);

  useFrame(() => {
    if (stream.cx > 1e8) return;
    trackView(camera);
    const s = seen.current, R = Math.min(VIEW_RADIUS[gfx(useGame.getState().settings, 'view')], 6), felled = felledTrees.size, key = `${stream.cx}:${stream.cz}:${R}:${veg}:${shadows}`;
    if (felled !== s.felled) for (const [k, c] of chunks) { const [x, z] = k.split(':').map(Number); if (getChunk(x, z).trees.filter((t) => felledTrees.has(t.id)).length !== c.felled) chunks.delete(k); }
    const dirty = key !== s.key || s.v !== stream.version || felled !== s.felled;
    if (!dirty && viewState.tick === s.tick) return;
    s.tick = viewState.tick;
    if (dirty && !stream.busy) { s.key = key; s.v = stream.version; s.felled = felled; for (const k of chunks.keys()) { const [x, z] = k.split(':').map(Number); if (Math.max(Math.abs(x - stream.cx), Math.abs(z - stream.cz)) > R + 1) chunks.delete(k); } }
    const ex = env.uEye.value.x, ez = env.uEye.value.z, n0 = TREE_NEAR[veg] - 2, n1 = TREE_NEAR[veg], m0 = TREE_MID[veg] - 4, m1 = TREE_MID[veg], SR = SHADOW_REACH[shadows];
    K.lodN.value.set(-2, -1, n0, n1); K.lodM.value.set(n0, n1, m0, m1); K.imp.fade.value.set(m0, m1);
    for (const t of [...K.near, ...K.mid]) t.begin();
    const P4 = K.imp.aPos.array as Float32Array, D2 = K.imp.aDim.array as Float32Array, T3 = K.imp.aTint.array as Float32Array; let far = 0;
    const later: [ChunkTrees, number, number][] = [], back: [ChunkTrees, number][] = [], extra: [ChunkTrees, number][] = []; let budget = stream.rush || stream.version < 2 ? 1e9 : 6;
    const card = (c: ChunkTrees, i: number) => { if (far >= IMP_CAP) return; const k = far++, x = c.pos[i * 3], z = c.pos[i * 3 + 2], h = hash2(x * 3, z * 3, 9); P4[k * 4] = x; P4[k * 4 + 1] = c.pos[i * 3 + 1] - 0.1; P4[k * 4 + 2] = z; P4[k * 4 + 3] = (c.v[i] + (h > 0.5 ? VARIANTS.length : 0) + 1) * ((h * 7) % 1 > 0.5 ? 1 : -1); D2[k * 2] = c.w[i]; D2[k * 2 + 1] = c.h[i]; T3[k * 3] = c.cols[i * 3]; T3[k * 3 + 1] = c.cols[i * 3 + 1]; T3[k * 3 + 2] = c.cols[i * 3 + 2]; };
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const cx = stream.cx + dx, cz = stream.cz + dz, k = `${cx}:${cz}`; let c = chunks.get(k);
      if (!c) { if (budget-- <= 0) { s.tick = -1; continue; } chunks.set(k, (c = buildTrees(cx, cz))); }
      const gap = Math.hypot(Math.max(cx * CHUNK_SIZE - ex, 0, ex - (cx + 1) * CHUNK_SIZE), Math.max(cz * CHUNK_SIZE - ez, 0, ez - (cz + 1) * CHUNK_SIZE)), vis = chunkInView(cx, cz, c.low, c.top);
      if (!vis && gap > Math.max(SR, n1)) continue;
      for (let i = 0; i < c.n; i++) {
        const x = c.pos[i * 3], y = c.pos[i * 3 + 1], z = c.pos[i * 3 + 2], d = Math.hypot(x - ex, z - ez), h = c.h[i], on = vis && inView(x, y + h * 0.5, z, h * 0.6);
        if (on) { if (d < n1) K.near[c.v[i]].put(c.mats, i, c.cols); if (d >= n0 && d < m1) K.mid[c.v[i]].put(c.mats, i, c.cols); if (d >= m0) card(c, i); else extra.push([c, i]); if (d >= m1 && d < SR) back.push([c, i]); }
        else if (d < n1) later.push([c, i, 0]); else if (d < SR) { if (d < 48) later.push([c, i, 1]); else back.push([c, i]); }
      }
    }
    for (const t of [...K.near, ...K.mid]) t.shown = t.n;
    if (shadows) { for (const [c, i, w] of later) (w ? K.mid : K.near)[c.v[i]].put(c.mats, i, c.cols); }
    for (const t of [...K.near, ...K.mid]) t.nearShadow = t.n;
    if (shadows) for (const [c, i] of back) K.mid[c.v[i]].put(c.mats, i, c.cols);
    for (const t of [...K.near, ...K.mid]) t.end();
    farN.current.far = far; for (const [c, i] of extra) card(c, i); farN.current.all = far;
    for (const [a, size] of [[K.imp.aPos, 4], [K.imp.aDim, 2], [K.imp.aTint, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, far) * size); a.needsUpdate = true; }

    // Cover map, redrawn only when the window or the forest itself changes
    const ck = `${key}:${chunks.size}:${felled}`;
    if (ck !== s.canopy && !stream.busy && budget > 0) {
      s.canopy = ck; const A = K.sA.array as Float32Array, B = K.sB.array as Float32Array; let n = 0;
      env.uCanopyRect.value.set((stream.cx + 0.5) * CHUNK_SIZE, (stream.cz + 0.5) * CHUNK_SIZE, Math.min(R * 2 + 1, 9) * CHUNK_SIZE);
      for (const c of chunks.values()) for (let i = 0; i < c.n && n < IMP_CAP; i++) { A[n * 4] = c.pos[i * 3]; A[n * 4 + 1] = c.w[i] * 0.62; A[n * 4 + 2] = c.pos[i * 3 + 2]; A[n * 4 + 3] = c.pos[i * 3 + 1] + c.h[i]; B[n++] = 0.72 * VARIANTS[c.v[i]].cover; }
      K.sA.needsUpdate = K.sB.needsUpdate = true; K.splat.instanceCount = n;
      const old = gl.getRenderTarget(), cc = gl.getClearColor(new THREE.Color()), ca = gl.getClearAlpha(), sh = gl.shadowMap.autoUpdate; gl.shadowMap.autoUpdate = false; gl.setRenderTarget(canopyTarget()); gl.setClearColor(0, 0); gl.clear(); const ac = gl.autoClear; gl.autoClear = false; gl.render(K.sScene, K.cam); gl.autoClear = ac; gl.setRenderTarget(old); gl.setClearColor(cc, ca); gl.shadowMap.autoUpdate = sh;
    }
  });
  return <group>{[...K.near, ...K.mid].map((s, i) => <primitive key={i} object={s.mesh} />)}<primitive object={K.imp.mesh} /></group>;
}

// ----- Undergrowth, rock and timber -----
type Kind = CoverKind | 'rock0' | 'rock1' | 'rock2' | 'log0' | 'log1' | 'stump';
/** reach in metres, distance for the simpler shape, how far it throws shadows, room for instances */
const KINDS: Record<Kind, [number, number, number, number]> = {
  fern: [68, 16, 22, 2200], fern2: [60, 14, 18, 2200], salal: [80, 15, 30, 1600], huckle: [80, 15, 30, 1200], sapling: [95, 999, 40, 900], sapling2: [95, 999, 40, 900], rosette: [30, 999, 0, 1600], debris: [26, 999, 0, 1400], deadwood: [44, 999, 14, 700],
  meadow: [95, 999, 0, 4200], sedge: [55, 999, 0, 2600], flower: [60, 999, 0, 1200], reed: [95, 999, 0, 1500], rock0: [170, 24, 60, 900], rock1: [170, 24, 60, 900], rock2: [170, 24, 60, 900], log0: [130, 30, 60, 400], log1: [130, 30, 60, 400], stump: [90, 999, 30, 120],
};
const KEYS = Object.keys(KINDS) as Kind[];
interface ChunkCover { lo: number; hi: number; sets: Partial<Record<Kind, { n: number; mats: number[] | Float32Array; cols: number[] | Float32Array; r: number[] }>> }

/** Everything growing and lying on a chunk's floor, planted from its own dice: ferns in the damp shade, flowers in the open, reeds by still water. */
function buildCover(cx: number, cz: number, density: number): ChunkCover {
  const c = getChunk(cx, cz), out: ChunkCover = { lo: 1e9, hi: -1e9, sets: {} }, r = mulberry(hash2(cx, cz, 5077) * 4294967295), ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE, st = useGame.getState().structures;
  const put = (k: Kind, x: number, y: number, z: number, rot: number, s: number | [number, number, number], tint: [number, number, number], align = 0, tilt = 0) => {
    const o = (out.sets[k] ??= { n: 0, mats: [], cols: [], r: [] }); Q.setFromAxisAngle(UP, rot); if (tilt) Q.multiply(Q2.setFromEuler(E.set(-tilt, 0, 0)));
    if (align) { const a = meshHeight(x - 0.7, z) - meshHeight(x + 0.7, z), b = meshHeight(x, z - 0.7) - meshHeight(x, z + 0.7); Q.premultiply(Q2.setFromUnitVectors(UP, PV.set(a * align, 1.4, b * align).normalize())); }
    const S = typeof s === 'number' ? [s, s, s] : s; M2.compose(PV.set(x, y, z), Q, SV.set(S[0], S[1], S[2])); for (const e of M2.elements) (o.mats as number[]).push(e); (o.cols as number[]).push(...tint); o.r.push(Math.max(...S) * (k.startsWith('log') ? 0.5 : 1.3)); o.n++; out.lo = Math.min(out.lo, y); out.hi = Math.max(out.hi, y + 3);
  };
  const clearOf = (x: number, z: number) => !buildingAt(x, z) && !st.some((s) => Math.hypot(s.x - x, s.z - z) < (s.kind === 'cabin' ? 4.6 : 1.5));
  const tone = (w: number, warm = 0): [number, number, number] => { const k = w * (0.78 + r() * 0.44); return [k * (1 + warm), k, k * (1 - warm * 0.5)]; };
  for (const t of c.tufts) {
    const a = r(), b = r(); if (!clearOf(t.x, t.z) || a > density) continue; const g = landAt(t.x, t.z), damp = vnoise(t.x * 0.05, t.z * 0.05, 44);
    if (t.kind === 1) { if (g.hi > 0.4 && b < 0.7) { if (b < 0.25) put('sedge', t.x, t.y, t.z, t.rot, t.s * 0.9, tone(1, 0.15)); continue; } put(b < 0.55 ? 'fern' : 'fern2', t.x, t.y, t.z, t.rot, t.s * (0.8 + damp * 0.7 + g.deep * 0.25), tone(0.95)); }
    else if (t.kind === 2) put(g.hi > 0.4 || b < 0.45 ? 'huckle' : 'salal', t.x, t.y, t.z, t.rot, t.s * (1 + g.old * 0.3), tone(0.95, g.hi * 0.25)); else put('sedge', t.x, t.y, t.z, t.rot, t.s, tone(1));
  }
  const N = Math.round(430 * density);
  for (let i = 0; i < N; i++) {
    const x = ox + r() * CHUNK_SIZE, z = oz + r() * CHUNK_SIZE, a = r(), b = r(), rot = r() * 6.283, h = meshHeight(x, z), trail = trailDistance(x, z); if (h < -0.35 || !clearOf(x, z)) continue;
    const g = landAt(x, z), meadow = meadowAt(x, z), damp = vnoise(x * 0.05, z * 0.05, 44), slope = Math.hypot(meshHeight(x + 1, z) - h, meshHeight(x, z + 1) - h), [fa, fc] = fallsSpace(x, z); if (fa > -12 && fa < 60 && Math.abs(fc) < 3.4) continue;
    if (h < 0.35) { if (g.lake > 0.3 && vnoise(x * 0.06, z * 0.06, 91) > 0.56 && Math.hypot(x - 76, z + 52) > 26) for (let k = 0; k < 5; k++) { const px = x + (r() - 0.5) * 3.6, pz = z + (r() - 0.5) * 3.6, y = meshHeight(px, pz); if (y > -0.5 && y < 0.4) put('reed', px, y, pz, r() * 6.28, 0.55 + r() * 0.6, tone(0.9, 0.16)); } continue; }
    if (trail < 1.5) { if (a < 0.3 && trail > 0.6) put('debris', x, h, z, rot, 0.5 + b * 0.4, tone(0.9), 1); continue; }
    if (slope > 1.1) continue;
    if (h < 1.3 && (g.lake > 0.3 || g.river > 0.5)) { if (a < 0.12) put('deadwood', x, h, z, rot, 0.8 + b, tone(1.5), 1); else if (a < 0.3 && g.river > 0.5) put('sedge', x, h, z, rot, 0.7 + b * 0.5, tone(0.95)); continue; }
    if (meadow > 0.45) { if (a < 0.62) put('meadow', x, h, z, rot, [0.9 + b * 0.5, (0.65 + b * 0.6) * (1 - g.hi * 0.3), 0.9 + b * 0.5], tone(0.95, 0.05), 0.5); else if (a < 0.72 && vnoise(x * 0.07, z * 0.07, 61) > 0.48) put('flower', x, h, z, rot, 0.6 + b * 0.5, tone(1), 0.5); else if (a < 0.8) put('sedge', x, h, z, rot, 0.8 + b * 0.6, tone(1), 0.5); else if (a < 0.83) put('sapling2', x, h - 0.05, z, rot, 0.45 + b * 0.7, tone(1)); continue; }
    const shade = 1 - meadow;
    if (a < 0.2) put('debris', x, h, z, rot, 0.8 + b * 0.6, tone(0.95), 1); else if (a < 0.2 + 0.2 * shade * (0.4 + damp)) put('rosette', x, h, z, rot, 0.8 + b * 0.7, tone(0.9), 1);
    else if (a < 0.445) put('deadwood', x, h, z, rot, 0.5 + b * 0.9, tone(0.8), 1); else if (a < 0.53) put('debris', x, h, z, rot, 0.7 + b * 0.8, tone(0.8), 1); else if (a < 0.53 + 0.14 * (0.3 + g.old * 0.8 + g.deep)) put(damp > 0.5 ? 'fern' : 'fern2', x, h, z, rot, 0.7 + b * 0.9, tone(0.88));
    else if (a > 0.82 && a < 0.82 + 0.075 * (1 + g.deep * 0.9 + g.old * 0.6) && vnoise(x * 0.045, z * 0.045, 71) > 0.47) put(b < 0.6 ? 'sapling' : 'sapling2', x, h - 0.05, z, rot, (0.35 + b * b * 1.5) * (1 - g.hi * 0.4), tone(0.95)); else if (a > 0.95 && g.river > 0.4) put('huckle', x, h, z, rot, 0.9 + b * 0.5, tone(1));
    else if (a > 0.9 && rockyAt(x, z) < 0.3) put(`rock${(i % 3) as 0 | 1 | 2}`, x, h - 0.05, z, rot, 0.12 + b * b * 0.5, tone(0.95));
  }
  c.rocks.forEach((k, i) => { const s = k.s; put(`rock${(i % 3) as 0 | 1 | 2}`, k.x, k.y + s * 0.08, k.z, k.rot, [s * (0.9 + r() * 0.2), s * (0.8 + r() * 0.5), s * (0.9 + r() * 0.2)], tone(0.95)); for (let j = 0; j < 3; j++) { const a = r() * 6.28, d = s * (0.8 + r() * 0.9), x = k.x + Math.cos(a) * d, z = k.z + Math.sin(a) * d; put(`rock${j as 0 | 1 | 2}`, x, meshHeight(x, z), z, r() * 6, s * (0.1 + r() * 0.2), tone(0.95)); } });
  riverStones().forEach((k, i) => { if (Math.floor(k.x / CHUNK_SIZE) === cx && Math.floor(k.z / CHUNK_SIZE) === cz) put(`rock${(i % 3) as 0 | 1 | 2}`, k.x, k.y, k.z, k.rot, [k.s, k.s * (0.7 + r() * 0.4), k.s], tone(0.92)); });
  for (const l of c.logs) if (!st.some((b) => Math.hypot(b.x - l.x, b.z - l.z) < (b.kind === 'cabin' ? 4 + l.len / 2 : 0.8 + l.r))) put(`log${l.kind}`, l.x, l.y, l.z, l.rot, [l.r, l.r * (1 - l.age * 0.18), l.len], tone(1.05 - l.age * 0.25), 0, l.tilt);
  for (const t of c.trees) if (felledTrees.has(t.id)) put('stump', t.x, t.y, t.z, t.rot, [t.r, 1, t.r], tone(1));
  for (const o of Object.values(out.sets)) { o!.mats = new Float32Array(o!.mats); o!.cols = new Float32Array(o!.cols); }
  return out;
}

const rockMat = () => surfaceMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), { layer: 4, scale: 0.32, moss: 0.62, strength: 1.1 });
const logMat = () => surfaceMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), { layer: 5, scale: 0.8, uv: true, moss: 0.8, layerAttr: true, strength: 1.3, perLength: true });
function Cover() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const veg = useGame((s) => gfx(s.settings, 'vegetation')), q = useGame((s) => s.settings.quality), shadows = useGame((s) => gfx(s.settings, 'shadows'));
  const structures = useGame((s) => s.structures);
  const K = useMemo(() => {
    const rock = rockMat(), log = logMat(), fades = new Map<number, { value: THREE.Vector4 }>(), mats: THREE.Material[] = [rock, log];
    const sets = Object.fromEntries(KEYS.map((k) => {
      const [reach, simple, sh, cap] = KINDS[k], hard = k.startsWith('rock') || k.startsWith('log') || k === 'stump'; let geos: (() => THREE.BufferGeometry)[], mat: THREE.Material;
      if (k.startsWith('rock')) { const i = +k[4]; geos = [ROCKS[i], ROCKS_FAR[i]]; mat = rock; } else if (k.startsWith('log')) { const i = +k[3]; geos = [LOGS[i], LOGS_FAR[i]]; mat = log; } else if (k === 'stump') { geos = [stumpGeo]; mat = surfaceMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), { layer: 5, scale: 1, uv: true, moss: 0.5, layerAttr: true, strength: 1.3 }); mats.push(mat); }
      else { geos = COVER[k as CoverKind]; const f = fades.get(reach) ?? { value: new THREE.Vector4() }; fades.set(reach, f); mat = leafMaterial({ lod: f, alphaCover: q > 0 }); mats.push(mat); }
      return [k, { reach, simple, sh, sets: geos.map((g, i) => new Set3(g(), mat, i || geos.length < 2 || !hard ? cap : 160, sh > 0, hard ? undefined : leafDepth())) }];
    })) as unknown as Record<Kind, { reach: number; simple: number; sh: number; sets: Set3[] }>;
    return { sets, mats, fades };
  }, [q]);
  useEffect(() => () => { for (const k of KEYS) K.sets[k].sets.forEach((s) => s.dispose()); K.mats.forEach((m) => m.dispose()); }, [K]);
  const chunks = useMemo(() => new Map<string, ChunkCover>(), []), seen = useRef({ tick: -1, key: '', felled: 0, n: -1 });
  useEffect(() => { chunks.clear(); seen.current.tick = -1; }, [chunks, veg]);
  useEffect(() => { // clear the ground where something was just built
    const s = seen.current; if (structures.length !== s.n) { const near = structures.slice(-2); for (const k of [...chunks.keys()]) { const [x, z] = k.split(':').map(Number); if (s.n < 0 || structures.length < s.n || near.some((b) => Math.abs(b.x - (x + 0.5) * CHUNK_SIZE) < 40 && Math.abs(b.z - (z + 0.5) * CHUNK_SIZE) < 40)) chunks.delete(k); } s.n = structures.length; s.tick = -1; }
  }, [structures, chunks]);
  useFrame(() => {
    if (stream.cx > 1e8) return; trackView(camera);
    const s = seen.current, felled = felledTrees.size, key = `${stream.cx}:${stream.cz}`;
    if (felled !== s.felled) { s.felled = felled; for (const k of [...chunks.keys()]) { const [x, z] = k.split(':').map(Number); if (Math.max(Math.abs(x - stream.cx), Math.abs(z - stream.cz)) < 2 || felled === 0) chunks.delete(k); } s.tick = -1; }
    if (viewState.tick === s.tick && key === s.key) return;
    const range = COVER_RANGE[veg], R = Math.min(3, Math.ceil((170 * range) / CHUNK_SIZE)), ex = env.uEye.value.x, ez = env.uEye.value.z; s.tick = viewState.tick;
    if (key !== s.key) { s.key = key; for (const k of [...chunks.keys()]) { const [x, z] = k.split(':').map(Number); if (Math.max(Math.abs(x - stream.cx), Math.abs(z - stream.cz)) > R + 1) chunks.delete(k); } }
    for (const [reach, f] of K.fades) f.value.set(-2, -1, reach * range * 0.72, reach * range);
    for (const k of KEYS) for (const t of K.sets[k].sets) t.begin();
    const later: [Kind, number, ChunkCover, number][] = []; let budget = stream.rush ? 1e9 : chunks.size < 9 ? 9 : 1;
    for (let ring = 0; ring <= R; ring++) for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue; const cx = stream.cx + dx, cz = stream.cz + dz, k = `${cx}:${cz}`; let c = chunks.get(k);
      if (!c) { if (budget-- <= 0) { s.tick = -1; continue; } chunks.set(k, (c = buildCover(cx, cz, COVER_DENSITY[veg]))); }
      const gap = Math.hypot(Math.max(cx * CHUNK_SIZE - ex, 0, ex - (cx + 1) * CHUNK_SIZE), Math.max(cz * CHUNK_SIZE - ez, 0, ez - (cz + 1) * CHUNK_SIZE)), vis = chunkInView(cx, cz, c.lo, c.hi);
      for (const kind in c.sets) {
        const o = c.sets[kind as Kind]!, T = K.sets[kind as Kind], reach = T.reach * range; if (gap > reach || (!vis && gap > T.sh)) continue; const mats = o.mats as Float32Array, cols = o.cols as Float32Array, two = T.sets.length > 1, simple = T.simple * (0.6 + range * 0.4);
        for (let i = 0; i < o.n; i++) { const x = mats[i * 16 + 12], y = mats[i * 16 + 13], z = mats[i * 16 + 14], d = Math.hypot(x - ex, z - ez), rr = o.r[i]; if (d > reach * (kind.startsWith('rock') ? Math.min(1, 0.22 + rr * 0.9) : 1)) continue; const w = two && d > simple ? 1 : 0; if (vis && inView(x, y + rr * 0.5, z, rr + 0.5)) T.sets[w].put(mats, i, cols); else if (shadows && d < T.sh) later.push([kind as Kind, w, c, i]); }
      }
    }
    for (const k of KEYS) for (const t of K.sets[k].sets) t.shown = t.n;
    for (const [k, w, c, i] of later) { const o = c.sets[k]!; K.sets[k].sets[w].put(o.mats as Float32Array, i, o.cols as Float32Array); }
    for (const k of KEYS) for (const t of K.sets[k].sets) { t.nearShadow = t.n; t.end(); }
  });
  return <group>{KEYS.flatMap((k) => K.sets[k].sets.map((s, i) => <primitive key={k + i} object={s.mesh} />))}</group>;
}

const grassRing = { value: 26 };
/** A square of grass clumps that wraps around the player: only the row just entered is recomputed, and only what is in view is drawn. */
function Grass() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const veg = useGame((s) => gfx(s.settings, 'vegetation')), q = useGame((s) => s.settings.quality);
  const N = [64, 116, 168, 212][veg], cell = [0.56, 0.44, 0.36, 0.33][veg];
  const K = useMemo(() => {
    const mat = leafMaterial({ alphaCover: q > 0, ring: grassRing });
    return { near: new Set3(bladeGeo(17, 3), mat, 3000, false), far: new Set3(bladeGeo(veg > 1 ? 10 : 7, 1, 1.5), mat, N * N, false), mat, slots: new Int32Array(N * N * 2).fill(1 << 30), mats: new Float32Array(N * N * 16), cols: new Float32Array(N * N * 3), size: new Float32Array(N * N) };
  }, [N, veg, q]);
  const seenV = useRef(-1), seenT = useRef(-1);
  useEffect(() => () => { for (const s of [K.near, K.far]) { s.mesh.geometry.dispose(); s.dispose(); } K.mat.dispose(); }, [K]);
  useFrame(() => {
    if (stream.cx > 1e8) return; trackView(camera);
    grassRing.value = (N * cell) / 2 - 0.5;
    const e = env.uEye.value, x0 = Math.floor(e.x / cell) - N / 2, z0 = Math.floor(e.z / cell) - N / 2, structures = useGame.getState().structures, v = structures.length + structures.filter((s) => s.kind === 'cabin' && !s.need).length * 1000, { slots, mats, cols, size } = K;
    if (v !== seenV.current) { slots.fill(1 << 30); seenV.current = v; }
    let changed = false;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      // which world cell does this slot represent now?
      const gx = x0 + ((((i - x0) % N) + N) % N), gz = z0 + ((((j - z0) % N) + N) % N), k = j * N + i;
      if (slots[k * 2] === gx && slots[k * 2 + 1] === gz) continue;
      slots[k * 2] = gx; slots[k * 2 + 1] = gz; changed = true;
      const r1 = hash2(gx, gz, 301), r2 = hash2(gx, gz, 302), r3 = hash2(gx, gz, 303), x = (gx + r1) * cell, z = (gz + r2) * cell, meadow = meadowAt(x, z), clump = vnoise(x * 0.16, z * 0.16, 7), want = clamp(meadow * 1.1 + smoothstep(0.5, 0.75, clump) * 0.5 + 0.04, 0, 0.98);
      size[k] = 0; if (r3 > want) continue;
      const h = meshHeight(x, z); if (r3 > want * (h < 1.3 ? clamp((h - 0.45) / 0.85, 0, 1) : 1) * (h > 54 ? 0.5 : 1) || trailDistance(x, z) < 1.1 + r1 * 0.9 || buildingAt(x, z) || structures.some((s) => Math.abs(s.x - x) < 5 && Math.hypot(s.x - x, s.z - z) < (s.kind === 'cabin' ? 3.4 : 0.9))) continue;
      const s = 0.75 + r2 * 0.5 + meadow * 0.45, dry = clamp(meadow * 0.55 + (vnoise(x * 0.08, z * 0.08, 19) - 0.5) * 0.7, 0, 1), w = 0.75 + r2 * 0.5; size[k] = s;
      M.compose(PV.set(x, h - 0.01, z), Q.setFromAxisAngle(UP, r1 * 6.28), SV.set(s, s * (0.62 + meadow * 0.95 + clump * 0.2), s)).toArray(mats, k * 16);
      cols[k * 3] = (0.058 + dry * 0.085) * w; cols[k * 3 + 1] = (0.078 + dry * 0.05) * w; cols[k * 3 + 2] = (0.022 + dry * 0.014) * w;
    }
    if (!changed && viewState.tick === seenT.current) return;
    seenT.current = viewState.tick; K.near.begin(); K.far.begin(); const R = grassRing.value, near2 = [25, 49, 81, 121][veg];
    for (let k = 0; k < N * N; k++) { if (!size[k]) continue; const x = mats[k * 16 + 12], y = mats[k * 16 + 13], z = mats[k * 16 + 14], d = (x - e.x) ** 2 + (z - e.z) ** 2; if (d < R * R && inView(x, y + 0.2, z, 0.7)) (d < near2 ? K.near : K.far).put(mats, k, cols); }
    for (const s of [K.near, K.far]) { s.shown = s.n; s.end(); }
  });
  return <><primitive object={K.near.mesh} /><primitive object={K.far.mesh} /></>;
}

/** Trees on their way down. */
function Falling() {
  const pool = useRef<(THREE.InstancedMesh | null)[]>([]), q = useGame((s) => s.settings.quality), mat = useMemo(() => leafMaterial({ alphaCover: q > 0 }), [q]);
  useFrame(() => {
    pool.current.forEach((m, i) => {
      if (!m) return;
      const f = falling[i]; m.visible = !!f; if (!f) return;
      const L = treeLook(f.tree); m.geometry = VARIANTS[L.v].near();
      const a = Math.min(1, f.t / 1.9), ang = a * a * 1.52 + (f.t > 1.9 ? Math.sin(Math.min(1, (f.t - 1.9) * 4) * Math.PI) * -0.03 : 0);
      // tip over about the horizontal axis square to the fall direction
      M.compose(PV.set(f.tree.x, f.tree.y + 0.3 - Math.max(0, f.t - 4) * 0.7, f.tree.z), Q.setFromAxisAngle(SV.set(Math.cos(f.dir), 0, -Math.sin(f.dir)), ang).multiply(Q2.setFromAxisAngle(UP, f.tree.rot)), SV.set(L.sx, L.sy, L.sx));
      m.setMatrixAt(0, M); m.setColorAt(0, COL.setRGB(...L.tint)); m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true;
    });
  });
  return <group>{[0, 1, 2].map((i) => <instancedMesh key={i} ref={(el) => { pool.current[i] = el; }} args={[VARIANTS[0].near(), mat, 1]} visible={false} castShadow receiveShadow frustumCulled={false} customDepthMaterial={leafDepth()} />)}</group>;
}
// ----- Things to pick up -----
const pg = {
  stick: () => new THREE.CylinderGeometry(0.014, 0.022, 0.8, 5).rotateZ(Math.PI / 2).translate(0, 0.03, 0),
  stone: () => new THREE.DodecahedronGeometry(0.15, 1).scale(1.1, 0.6, 1).translate(0, 0.05, 0),
  flint: () => new THREE.OctahedronGeometry(0.11, 0).scale(1.3, 0.6, 0.9).translate(0, 0.05, 0),
  cone: () => new THREE.SphereGeometry(0.06, 7, 6).scale(1, 1.6, 1).rotateZ(1.2).translate(0, 0.06, 0),
  log: () => new THREE.CylinderGeometry(0.11, 0.12, 1, 9).rotateZ(Math.PI / 2).translate(0, 0.11, 0),
  can: () => new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10).translate(0, 0.06, 0),
  paper: () => new THREE.BoxGeometry(0.2, 0.01, 0.27).translate(0, 0.03, 0),
  cloth: () => new THREE.BoxGeometry(0.36, 0.07, 0.28, 3, 1, 3).translate(0, 0.04, 0),
  bush: () => new THREE.IcosahedronGeometry(0.07, 1).translate(0, 0.5, 0),
  mushroom: () => new THREE.LatheGeometry([[0, 0.13], [0.05, 0.12], [0.075, 0.09], [0.02, 0.085], [0.022, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 9),
  herb: () => bladeGeo(22, 3, 1.9).scale(0.55, 0.95, 0.55),
  nut: () => new THREE.SphereGeometry(0.045, 7, 6).translate(0, 0.04, 0),
  misc: () => new THREE.BoxGeometry(0.14, 0.08, 0.1).translate(0, 0.04, 0),
};
const VIS: Record<string, [keyof typeof pg, number, number?]> = {
  stick: ['stick', 0x8a6b45], stone: ['stone', 0x9a958a], flint: ['flint', 0x45454c], pinecone: ['cone', 0x7d5634],
  dry_grass: ['herb', 0xc9a95a, 2], fiber: ['herb', 0x9fae5c, 2], firewood: ['log', 0x7a5a3a, 2], log: ['log', 0x6a4f36, 1], plank: ['misc', 0xb08a5a, 2], tin_can: ['can', 0xa9acb0],
  cloth: ['cloth', 0xc9b99e], tent_cloth: ['cloth', 0xd2763a], rope: ['misc', 0xc2a468, 2], matches: ['misc', 0xb53a2c], fuse: ['can', 0xd8d2b0],
  grub: ['nut', 0xefe4c8], hazelnut: ['nut', 0x9a6a3a, 4], chanterelle: ['mushroom', 0xe0a243, 3], amanita: ['mushroom', 0xf1efe6, 2],
  plantain: ['herb', 0x5f9a48, 2], yarrow: ['herb', 0xe2dfc6, 3], hook: ['misc', 0xb6bcc4], arrow: ['stick', 0xc8b080],
  spear: ['stick', 0x7a5a3a], wool_sweater: ['cloth', 0x3a4d70], rain_poncho: ['cloth', 0xd58a2c], hide: ['cloth', 0x8a6a4a], cookpot: ['can', 0x4f4f4f, 1], bandage: ['cloth', 0xf0efe9],
  blueberry_bush: ['bush', 0x46589a, 14], blueberry: ['nut', 0x46589a, 3], torn_map: ['paper', 0xd8ccae], expedition_roster: ['paper', 0xe3dcc6], expedition_note: ['paper', 0xe9e2cc],
  lake_note: ['paper', 0xe9e2cc], cave_note: ['paper', 0xe9e2cc], ranger_notes_1: ['paper', 0xe8e0c8], ranger_notes_2: ['paper', 0xe8e0c8],
};
const visualOf = (type: string) => VIS[type] ?? (type.endsWith('_raw') ? ['cloth', 0x8f3f38] as [keyof typeof pg, number] : ['misc', 0x8a8a7a] as [keyof typeof pg, number]);

function Pickups() {
  const [win, setWin] = useState('');
  useFrame(() => { const k = `${stream.cx}:${stream.cz}`; if (k !== win && stream.cx < 1e8) setWin(k); });
  const gathered = useGame((s) => s.gathered);
  const drops = useGame((s) => s.drops);
  const hourDay = useGame((s) => Math.floor(s.day * 24 + s.hour));
  const { groups, bushes } = useMemo(() => {
    const groups: Record<string, Inst[]> = {}, bushes: Inst[] = [];
    if (!win) return { groups, bushes };
    const [cx, cz] = win.split(':').map(Number);
    const add = (type: string, x: number, z: number, count = 1) => {
      const [vis, color, n = 1] = visualOf(type), y = Math.max(meshHeight(x, z), onDock(x, z) ? DOCK.y : -1e9, buildingAt(x, z)?.y ?? -1e9);
      const total = Math.min(10, count > 1 ? Math.max(n, count) : n);
      for (let i = 0; i < total; i++) {
        const spread = vis === 'bush' ? 0.42 : vis === 'log' ? 0.26 : 0.11, a = hash2(i, x * 7, 9) * 6.28, d = total > 1 ? Math.sqrt(hash2(i, z * 7, 8)) * spread : 0;
        const k = 0.85 + hash2(i, x + z, 7) * 0.35;
        (groups[vis] ??= []).push({ x: x + Math.cos(a) * d, y: y + (vis === 'bush' ? (hash2(i, 3, x) - 0.5) * 0.45 : vis === 'log' ? Math.floor(i / 3) * 0.2 : 0), z: z + Math.sin(a) * d, sx: k, sy: k, sz: k, rot: vis === 'log' ? x % 3 : hash2(i, x * 3, 2) * 6.28, color });
      }
      if (vis === 'bush') bushes.push({ x, y: y - 0.02, z, sx: 1, sy: 0.8, sz: 1, rot: x % 6, color: 0xe8ecd8 });
    };
    const ok = (p: Pickup) => gathered[p.id] === undefined || (p.type === 'blueberry_bush' && hourDay - gathered[p.id] >= 24);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const p of getChunk(cx + dx, cz + dz).pickups) {
      if (ok(p)) add(p.type, p.x, p.z);
      else if (p.type === 'blueberry_bush') bushes.push({ x: p.x, y: p.y - 0.02, z: p.z, sx: 1, sy: 0.8, sz: 1, rot: p.x % 6, color: 0xe8ecd8 });
    }
    for (const d of drops) add(d.item, d.x, d.z, d.qty);
    return { groups, bushes };
  }, [win, gathered, drops, hourDay]);
  const bushMat = useMemo(() => leafMaterial({ alphaCover: true }), []);
  const geos = useMemo(() => Object.fromEntries(Object.entries(pg).map(([k, f]) => [k, f()])), []);
  const mats = useMemo(() => {
    const mk = (layer: number, scale: number) => surfaceMaterial(new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide }), { layer, scale, tint: true, strength: 0.8, local: true });
    const wood = mk(L.wood, 3), rock = mk(L.rock, 2.4), cloth = mk(L.cloth, 2.5);
    return { stick: wood, log: wood, misc: wood, cone: wood, stone: rock, flint: rock, cloth, paper: cloth, herb: bushMat } as Record<string, THREE.Material>;
  }, [bushMat]);
  const plain = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), []);
  return (
    <group>
      {Object.entries(groups).map(([k, items]) => <InstancedSet key={`${k}-${items.length}`} geo={geos[k]} material={mats[k] ?? plain} items={items} />)}
      {bushes.length > 0 && <InstancedSet key={`bushes-${bushes.length}`} geo={COVER.huckle[0]()} material={bushMat} items={bushes} />}
    </group>
  );
}

export function Vegetation() {
  return <><Forest /><Cover /><Grass /><Falling /><Pickups /></>;
}
