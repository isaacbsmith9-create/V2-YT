import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CHUNK_RES, CHUNK_SIZE, WATER_Y } from '../game/constants';
import { useGame } from '../game/store';
import { getChunk, LAKE, meadowAt, RIVER, rockyAt } from '../game/world';
import type { Chunk } from '../game/world';
import { vnoise, clamp, smoothstep, lerp } from '../game/rng';
import { mat, waterNormalTexture } from './assets';

const C = {
  grass: new THREE.Color('#3f5c2d'),
  meadow: new THREE.Color('#7b8a3f'),
  floor: new THREE.Color('#4b3c2a'),
  rock: new THREE.Color('#6d6961'),
  alpine: new THREE.Color('#9a9d94'),
  sand: new THREE.Color('#8d7b5b'),
  bed: new THREE.Color('#5a5446'),
};

export function chunkGeometry(c: Chunk): THREE.BufferGeometry {
  const n = CHUNK_RES;
  const step = CHUNK_SIZE / (n - 1);
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const idx: number[] = [];
  const tmp = new THREE.Color();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = c.cx * CHUNK_SIZE + i * step;
      const z = c.cz * CHUNK_SIZE + j * step;
      const h = c.heights[k];
      pos[k * 3] = i * step;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = j * step;
      const hL = c.heights[j * n + Math.max(i - 1, 0)], hR = c.heights[j * n + Math.min(i + 1, n - 1)];
      const hD = c.heights[Math.max(j - 1, 0) * n + i], hU = c.heights[Math.min(j + 1, n - 1) * n + i];
      const dx = (hR - hL) / (2 * step), dz = (hU - hD) / (2 * step);
      const slope = Math.hypot(dx, dz);
      const meadow = meadowAt(x, z);
      const rocky = rockyAt(x, z);
      tmp.copy(C.grass).lerp(C.meadow, meadow);
      tmp.lerp(C.floor, clamp((1 - meadow) * 0.45 + vnoise(x * 0.05, z * 0.05, 3) * 0.3 - 0.1, 0, 0.7));
      const rockT = clamp(smoothstep(0.45, 0.8, slope) + rocky * 0.35, 0, 1);
      tmp.lerp(C.rock, rockT);
      tmp.lerp(C.alpine, smoothstep(46, 62, h));
      const sandT = 1 - smoothstep(0.3, 2.2, h);
      tmp.lerp(C.sand, clamp(sandT * 0.85, 0, 1));
      if (h < WATER_Y - 0.05) tmp.lerp(C.bed, clamp(smoothstep(-0.2, -1.5, h), 0, 1));
      const v = 0.92 + vnoise(x * 0.35, z * 0.35, 9) * 0.16;
      col[k * 3] = tmp.r * v;
      col[k * 3 + 1] = tmp.g * v;
      col[k * 3 + 2] = tmp.b * v;
    }
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
    idx.push(a, cc, b, b, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.translate(c.cx * CHUNK_SIZE, 0, c.cz * CHUNK_SIZE);
  return g;
}

function Chunk({ cx, cz }: { cx: number; cz: number }) {
  const geo = useMemo(() => chunkGeometry(getChunk(cx, cz)), [cx, cz]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} material={mat.terrain()} receiveShadow />;
}

export function chunkWindow(cx: number, cz: number, radius: number) {
  const out: { cx: number; cz: number }[] = [];
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) out.push({ cx: cx + dx, cz: cz + dz });
  return out;
}

export function useChunkKey(): string {
  return useGame((s) => `${s.pos.chunk[0]},${s.pos.chunk[1]},${s.settings.quality}`);
}
export function radiusFor(q: number) { return q === 0 ? 3 : q === 1 ? 4 : 5; }

export function Terrain() {
  const key = useChunkKey();
  const [cx, cz, q] = key.split(',').map(Number);
  const list = useMemo(() => chunkWindow(cx, cz, radiusFor(q)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group>
      {list.map((c) => <Chunk key={`${c.cx}:${c.cz}`} cx={c.cx} cz={c.cz} />)}
    </group>
  );
}

/** Lake and river water surfaces with shared animated ripples. */
export function Water() {
  const normal = waterNormalTexture();
  const material = useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#2e5d66'), roughness: 0.08, metalness: 0.0,
      clearcoat: 1, clearcoatRoughness: 0.04, transparent: true, opacity: 0.86,
      normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35),
    });
    normal.repeat.set(10, 10);
    return m;
  }, [normal]);
  const riverGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < RIVER.length - 1; i++) {
      const a = RIVER[i], b = RIVER[i + 1];
      for (let t = 0; t < 10; t++) pts.push(new THREE.Vector2(lerp(a[0], b[0], t / 10), lerp(a[1], b[1], t / 10)));
    }
    pts.push(new THREE.Vector2(RIVER[RIVER.length - 1][0], RIVER[RIVER.length - 1][1]));
    const pos: number[] = [], idx: number[] = [];
    const hw = 6.2;
    pts.forEach((p, i) => {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      const dir = next.clone().sub(prev).normalize();
      const nrm = new THREE.Vector2(-dir.y, dir.x);
      pos.push(p.x + nrm.x * hw, WATER_Y + 0.02, p.y + nrm.y * hw);
      pos.push(p.x - nrm.x * hw, WATER_Y + 0.02, p.y - nrm.y * hw);
      if (i < pts.length - 1) {
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, []);
  const lakeGeo = useMemo(() => {
    const g = new THREE.CircleGeometry(LAKE.r + 6, 72);
    g.rotateX(-Math.PI / 2);
    g.translate(LAKE.x, WATER_Y + 0.02, LAKE.z);
    return g;
  }, []);
  useEffect(() => () => { lakeGeo.dispose(); riverGeo.dispose(); }, [lakeGeo, riverGeo]);
  return (
    <group>
      <mesh geometry={lakeGeo} material={material} receiveShadow />
      <mesh geometry={riverGeo} material={material} receiveShadow />
    </group>
  );
}
