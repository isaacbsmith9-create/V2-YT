import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { buildingAt, DOCK, onDock, getChunk, felledTrees, meadowAt, meshHeight, trailDistance } from '../game/world';
import type { Tree, Pickup } from '../game/world';
import { falling } from '../game/actions';
import { hash2, clamp } from '../game/rng';
import { InstancedSet, Inst } from './InstancedSet';
import { radiusFor, stream } from './Terrain';
import { env, foliageTexture, geo, grassRing, mat, TREE_BOX, TREE_GEO } from './assets';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), PV = new THREE.Vector3(), SV = new THREE.Vector3(), COL = new THREE.Color();
const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rot: number, sx: number, sy = sx) =>
  m.setMatrixAt(i, M.compose(PV.set(x, y, z), Q.setFromAxisAngle(UP, rot), SV.set(sx, sy, sx)));

// ----- Distant trees: each species is photographed once at start-up and shown as crossed cards -----
function bakeImpostors(gl: THREE.WebGLRenderer) {
  const CW = 256, CH = 512;
  const rt = new THREE.WebGLRenderTarget(CW * 5, CH, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const scene = new THREE.Scene();
  const m = new THREE.MeshBasicMaterial({ map: foliageTexture(), vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(undefined, m);
  scene.add(mesh);
  const old = { rt: gl.getRenderTarget(), c: gl.getClearColor(new THREE.Color()), a: gl.getClearAlpha(), auto: gl.autoClear };
  gl.setRenderTarget(rt); gl.setClearColor('#33422a', 0); gl.clear(); gl.autoClear = false;
  TREE_GEO.forEach((g, k) => {
    const [w, h] = TREE_BOX[k];
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 60);
    cam.position.set(0, 0, 30); cam.updateMatrixWorld();
    mesh.geometry = g();
    rt.viewport.set(CW * k, 0, CW, CH); rt.scissor.set(CW * k, 0, CW, CH); rt.scissorTest = true;
    gl.setRenderTarget(rt);
    gl.render(scene, cam);
  });
  rt.viewport.set(0, 0, CW * 5, CH); rt.scissorTest = false;
  gl.setRenderTarget(old.rt); gl.setClearColor(old.c, old.a); gl.autoClear = old.auto;
  m.dispose();
  const material = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.95 });
  material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal *= faceDirection;'); };
  const geos = TREE_BOX.map(([w, h], k) => {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], u0 = k / 5 + 0.002, u1 = (k + 1) / 5 - 0.002;
    for (let q = 0; q < 2; q++) {
      const a = (q * Math.PI) / 2, dx = (Math.cos(a) * w) / 2, dz = (Math.sin(a) * w) / 2;
      for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        pos.push(dx * s, h * t, dz * s); uv.push(s < 0 ? u0 : u1, t);
        nor.push(Math.cos(a) * s * 0.55, 0.7, Math.sin(a) * s * 0.55);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  });
  return { material, geos, dispose: () => { rt.dispose(); material.dispose(); geos.forEach((g) => g.dispose()); } };
}

const treeTint = (t: Tree) => COL.setHSL(0.24 + (hash2(t.x * 10, t.z * 10, 5) - 0.5) * 0.06, 0.3, 0.56 + hash2(t.z * 10, t.x * 10, 6) * 0.22);

/** Detailed plants close by, cards beyond, both streamed by chunk. Managed directly for speed. */
function Forest() {
  const gl = useThree((s) => s.gl);
  const root = useRef<THREE.Group>(null);
  const near = useMemo(() => new Map<string, THREE.Group>(), []);
  const far = useMemo(() => {
    const b = bakeImpostors(gl);
    return { ...b, meshes: b.geos.map((g) => { const m = new THREE.InstancedMesh(g, b.material, 7000); m.frustumCulled = false; m.count = 0; m.receiveShadow = false; return m; }) };
  }, [gl]);
  const seen = useRef({ cx: 1e9, cz: 1e9, q: -1, v: -1, felled: -1 });

  const clearNear = (key: string) => {
    const g = near.get(key); if (!g) return;
    root.current?.remove(g); near.delete(key);
    g.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
  };
  useEffect(() => () => { for (const k of [...near.keys()]) clearNear(k); far.meshes.forEach((m) => m.dispose()); far.dispose(); }, [far, near]); // eslint-disable-line react-hooks/exhaustive-deps

  const buildNear = (cx: number, cz: number) => {
    const c = getChunk(cx, cz), g = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, n: number, fill: (m: THREE.InstancedMesh) => void, cast: boolean) => {
      if (!n) return;
      const m = new THREE.InstancedMesh(geometry, material, n);
      fill(m); m.castShadow = cast; m.receiveShadow = true; m.computeBoundingSphere();
      g.add(m);
    };
    for (let k = 0; k < 5; k++) {
      const list = c.trees.filter((t) => t.kind === k && !felledTrees.has(t.id));
      add(TREE_GEO[k](), mat.tree(), list.length, (m) => list.forEach((t, i) => { put(m, i, t.x, t.y, t.z, t.rot, t.s); m.setColorAt(i, treeTint(t)); }), true);
    }
    const stumps = c.trees.filter((t) => felledTrees.has(t.id));
    add(geo.stump(), mat.tree(), stumps.length, (m) => stumps.forEach((t, i) => put(m, i, t.x, t.y, t.z, t.rot, t.r, 1)), true);
    add(geo.rock(), mat.rock(), c.rocks.length, (m) => c.rocks.forEach((r, i) => { put(m, i, r.x, r.y, r.z, r.rot, r.s); m.setColorAt(i, COL.setHSL(0.1, 0.05, 0.55 + r.tint * 0.35)); }), true);
    for (const [kind, gg, mm] of [[1, geo.fern(), mat.fern()], [2, geo.shrub(), mat.shrub()]] as const) {
      const list = c.tufts.filter((t) => t.kind === kind && !buildingAt(t.x, t.z));
      add(gg, mm, list.length, (m) => list.forEach((t, i) => { put(m, i, t.x, t.y - 0.02, t.z, t.rot, t.s * 1.25); m.setColorAt(i, COL.setHSL(0.2 + hash2(t.x * 9, t.z * 9, 3) * 0.06, 0.3, 0.62 + hash2(t.z * 9, t.x * 9, 4) * 0.24)); }), kind === 2);
    }
    return g;
  };

  useFrame(() => {
    const r = root.current;
    if (!r || stream.cx > 1e8) return;
    const s = seen.current, q = stream.q, NR = q === 2 ? 2 : 1;
    const felled = felledTrees.size;
    const moved = s.cx !== stream.cx || s.cz !== stream.cz || s.q !== q;
    if (felled !== s.felled) { for (const k of [...near.keys()]) { const [x, z] = k.split(':').map(Number); const n = near.get(k)!; const now = getChunk(x, z).trees.filter((t) => felledTrees.has(t.id)).length; if (n.userData.felled !== now) clearNear(k); } }
    if (moved) for (const k of [...near.keys()]) { const [x, z] = k.split(':').map(Number); if (Math.max(Math.abs(x - stream.cx), Math.abs(z - stream.cz)) > NR) clearNear(k); }
    let built = 0;
    for (let d = 0; d <= NR && built < 2; d++) for (let dz = -d; dz <= d && built < 2; dz++) for (let dx = -d; dx <= d && built < 2; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
      const k = `${stream.cx + dx}:${stream.cz + dz}`;
      if (near.has(k)) continue;
      const g = buildNear(stream.cx + dx, stream.cz + dz);
      g.userData.felled = getChunk(stream.cx + dx, stream.cz + dz).trees.filter((t) => felledTrees.has(t.id)).length;
      near.set(k, g); r.add(g); built++;
    }
    // Refill the distant cards once the neighbourhood has settled.
    if (!built && !stream.busy && (moved || s.v !== stream.version || s.felled !== felled)) {
      const R = radiusFor(q), n = [0, 0, 0, 0, 0];
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) <= NR) continue;
        for (const t of getChunk(stream.cx + dx, stream.cz + dz).trees) {
          if (n[t.kind] >= 7000 || felledTrees.has(t.id)) continue;
          const m = far.meshes[t.kind], i = n[t.kind]++;
          put(m, i, t.x, t.y, t.z, t.rot, t.s); m.setColorAt(i, treeTint(t));
        }
      }
      far.meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
      seen.current = { cx: stream.cx, cz: stream.cz, q, v: stream.version, felled };
    }
  });
  return <group ref={root}>{far.meshes.map((m, i) => <primitive key={i} object={m} />)}</group>;
}

/** A square of grass clumps that wraps around the player: only the row just entered is ever recomputed. */
function Grass() {
  const quality = useGame((s) => s.settings.quality);
  const N = [60, 104, 136][quality], cell = [0.62, 0.5, 0.46][quality];
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(geo.blades(), mat.grass(), N * N);
    m.frustumCulled = false; m.receiveShadow = true;
    m.setColorAt(0, COL.set('#ffffff'));
    return m;
  }, [N]);
  const slots = useMemo(() => new Int32Array(N * N * 2).fill(1 << 30), [N]);
  const seenV = useRef(-1);
  useEffect(() => () => { mesh.dispose(); }, [mesh]);
  useFrame(() => {
    if (stream.cx > 1e8) return;
    grassRing.value = (N * cell) / 2 - 0.5;
    const e = env.uEye.value, x0 = Math.floor(e.x / cell) - N / 2, z0 = Math.floor(e.z / cell) - N / 2;
    const structures = useGame.getState().structures, v = structures.length + useGame.getState().structures.filter((s) => s.kind === 'cabin' && !s.need).length * 1000;
    if (v !== seenV.current) { slots.fill(1 << 30); seenV.current = v; }
    let changed = false;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      // which world cell does this slot represent now?
      const gx = x0 + ((((i - x0) % N) + N) % N), gz = z0 + ((((j - z0) % N) + N) % N), k = j * N + i;
      if (slots[k * 2] === gx && slots[k * 2 + 1] === gz) continue;
      slots[k * 2] = gx; slots[k * 2 + 1] = gz; changed = true;
      const r1 = hash2(gx, gz, 301), r2 = hash2(gx, gz, 302), r3 = hash2(gx, gz, 303);
      const x = (gx + r1) * cell, z = (gz + r2) * cell, h = meshHeight(x, z), meadow = meadowAt(x, z);
      const keep = clamp(0.3 + meadow * 0.75, 0, 0.97) * (h < 1.1 ? clamp((h - 0.35) / 0.75, 0, 1) : 1) * (h > 48 ? 0.35 : 1);
      const bare = r3 > keep || trailDistance(x, z) < 1 + r1 * 0.5 || !!buildingAt(x, z) || structures.some((s) => Math.abs(s.x - x) < 5 && Math.hypot(s.x - x, s.z - z) < (s.kind === 'cabin' ? 3.4 : 0.9));
      const s = bare ? 0 : 0.8 + r2 * 0.45 + meadow * 0.35;
      put(mesh, k, x, h - 0.01, z, r1 * 6.28, s, s * (0.75 + meadow * 0.85));
      mesh.setColorAt(k, COL.setHSL(0.185 + r1 * 0.05 - meadow * 0.03, 0.3, 0.27 + r2 * 0.09 + meadow * 0.05));
    }
    if (changed) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  });
  return <primitive object={mesh} />;
}

/** Trees on their way down. */
function Falling() {
  const pool = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    pool.current.forEach((m, i) => {
      if (!m) return;
      const f = falling[i];
      m.visible = !!f;
      if (!f) return;
      m.geometry = TREE_GEO[f.tree.kind]();
      const a = Math.min(1, f.t / 1.9), ang = a * a * 1.52 + (f.t > 1.9 ? Math.sin(Math.min(1, (f.t - 1.9) * 4) * Math.PI) * -0.03 : 0);
      m.position.set(f.tree.x, f.tree.y + 0.3 - Math.max(0, f.t - 4) * 0.7, f.tree.z);
      // tip over about the horizontal axis square to the fall direction
      m.quaternion.setFromAxisAngle(PV.set(Math.cos(f.dir), 0, -Math.sin(f.dir)), ang).multiply(Q.setFromAxisAngle(UP, f.tree.rot));
      m.scale.setScalar(f.tree.s);
    });
  });
  return <group>{[0, 1, 2].map((i) => <mesh key={i} ref={(el) => { pool.current[i] = el; }} visible={false} castShadow geometry={geo.fir()} material={mat.tree()} />)}</group>;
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
  herb: () => new THREE.ConeGeometry(0.1, 0.34, 6, 1, true).rotateX(Math.PI).translate(0, 0.17, 0),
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
      if (vis === 'bush') bushes.push({ x, y: y - 0.02, z, sx: 1.25, sy: 1.1, sz: 1.25, rot: x % 6, color: 0x9ab06a });
    };
    const ok = (p: Pickup) => gathered[p.id] === undefined || (p.type === 'blueberry_bush' && hourDay - gathered[p.id] >= 24);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const p of getChunk(cx + dx, cz + dz).pickups) {
      if (ok(p)) add(p.type, p.x, p.z);
      else if (p.type === 'blueberry_bush') bushes.push({ x: p.x, y: p.y - 0.02, z: p.z, sx: 1.25, sy: 1.1, sz: 1.25, rot: p.x % 6, color: 0x9ab06a });
    }
    for (const d of drops) add(d.item, d.x, d.z, d.qty);
    return { groups, bushes };
  }, [win, gathered, drops, hourDay]);
  const geos = useMemo(() => Object.fromEntries(Object.entries(pg).map(([k, f]) => [k, f()])), []);
  const m = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), []);
  return (
    <group>
      {Object.entries(groups).map(([k, items]) => <InstancedSet key={`${k}-${items.length}`} geo={geos[k]} material={m} items={items} />)}
      {bushes.length > 0 && <InstancedSet key={`bushes-${bushes.length}`} geo={geo.shrub()} material={mat.shrub()} items={bushes} />}
    </group>
  );
}

export function Vegetation() {
  return <><Forest /><Grass /><Falling /><Pickups /></>;
}
