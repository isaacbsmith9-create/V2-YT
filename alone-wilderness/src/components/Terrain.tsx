import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHUNK_RES, CHUNK_SIZE, WORLD_HALF } from '../game/constants';
import { gfx, useGame } from '../game/store';
import { chunkOf, fallsSpace, getChunk, getHeight, LAKE, meadowAt, riverDistance, rockyAt, trailDistance } from '../game/world';
import type { Chunk } from '../game/world';
import { clamp, fbm, lerp, smoothstep, vnoise } from '../game/rng';
import { attachEnv, env } from './gfx/env';
import { bakeSurfaces, terrainMaterial } from './gfx/surfaces';
import { VIEW_RADIUS } from './gfx/quality';

/** How much of each region's character applies at a point, blended across borders. */
export function landAt(x: number, z: number) {
  const wob = (vnoise(x * 0.018, z * 0.018, 77) - 0.5) * 70, X = x + wob, Z = z - wob;
  const lake = smoothstep(LAKE.r + 45, LAKE.r + 12, Math.hypot(X - LAKE.x, Z - LAKE.z)), river = smoothstep(95, 40, riverDistance(X, Z));
  const hi = smoothstep(-345, -430, Z), old = smoothstep(-345, -420, X) * (1 - hi), deep = Math.max(smoothstep(660, 740, Math.hypot(X, Z)), smoothstep(490, 550, X), smoothstep(490, 550, Z)) * (1 - hi) * (1 - old);
  return { lake, river, hi, old, deep };
}

export function chunkGeometry(c: Chunk): THREE.BufferGeometry {
  const n = CHUNK_RES, step = CHUNK_SIZE / (n - 1);
  const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), trail = new Float32Array(n * n), mat = new Float32Array(n * n * 4);
  const idx: number[] = [], ox = c.cx * CHUNK_SIZE, oz = c.cz * CHUNK_SIZE;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = ox + i * step, z = oz + j * step, h = c.heights[k];
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    // Normals from the height field itself, so chunk borders match exactly.
    const at = (di: number, dj: number) => (i + di >= 0 && i + di < n && j + dj >= 0 && j + dj < n ? c.heights[(j + dj) * n + i + di] : getHeight(x + di * step, z + dj * step));
    const nx = at(-1, 0) - at(1, 0), nz = at(0, -1) - at(0, 1), l = Math.hypot(nx, 2 * step, nz);
    nor[k * 3] = nx / l; nor[k * 3 + 1] = (2 * step) / l; nor[k * 3 + 2] = nz / l;
    trail[k] = Math.min(8, trailDistance(x, z));
    const R = landAt(x, z), meadow = meadowAt(x, z), rocky = rockyAt(x, z), v = vnoise(x * 0.045, z * 0.045, 9), v2 = vnoise(x * 0.17, z * 0.17, 19);
    const [fa, fc] = fallsSpace(x, z), gorge = smoothstep(-14, 4, fa) * smoothstep(60, 30, Math.abs(fc)) * smoothstep(80, 40, fa);
    const bank = smoothstep(2.4, 0.7, h), wet = Math.max(R.lake, R.river) * bank;
    mat[k * 4] = clamp(lerp(0.28, 0.66, Math.max(R.deep, R.old * 0.85)) + R.river * 0.18 - R.hi * 0.2 + meadow * 0.42 + (v - 0.5) * 0.9 - bank * 0.8 + gorge * 0.3, 0, 1);
    mat[k * 4 + 1] = clamp(wet * (0.45 + R.river * 0.5 + (v2 - 0.5) * 1.1) + R.hi * (0.18 + (v - 0.5) * 0.8) + rocky * 0.3 + gorge * 0.3, 0, 1);
    mat[k * 4 + 2] = clamp(rocky * (0.3 + R.hi * 0.5) + R.hi * smoothstep(50, 70, h) * 0.35 + gorge * 0.35, 0, 1);
    mat[k * 4 + 3] = clamp(wet * (0.95 - R.river * 0.25), 0, 1);
    // broad colour: sun-bleached meadows, cool heights, dark old forest
    const shade = 0.84 + v2 * 0.3; let r = shade, g = shade, b = shade;
    r *= lerp(1, 1.34, meadow * (1 - bank)); g *= lerp(1, 1.2, meadow * (1 - bank)); b *= lerp(1, 0.86, meadow * (1 - bank));
    const dk = 1 - Math.max(R.deep, R.old) * 0.2; r *= dk * lerp(1, 0.96, R.hi); g *= dk; b *= dk * lerp(1, 1.06, R.hi);
    col[k * 3] = r; col[k * 3 + 1] = g; col[k * 3 + 2] = b;
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1; idx.push(a, cc, b, b, cc, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aTrail', new THREE.BufferAttribute(trail, 1)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4)); g.setIndex(idx);
  return g;
}

export const radiusFor = (level: number) => VIEW_RADIUS[level];

/** Shared streaming state: which chunk window is loaded, and a counter that ticks when it settles. */
export const stream = { cx: 1e9, cz: 1e9, q: -1, version: 0, busy: true, /** tests: finish every queue at once instead of spreading it over frames */ rush: false };

/** Streams terrain chunks around the eye, nearest first, a few milliseconds per frame. */
export function Terrain() {
  const gl = useThree((s) => s.gl);
  const group = useRef<THREE.Group>(null);
  const meshes = useMemo(() => new Map<string, THREE.Mesh>(), []);
  const queue = useRef<[number, number][]>([]);
  const size = useGame((s) => (s.settings.quality === 0 ? 512 : 1024));
  useMemo(() => bakeSurfaces(gl, size), [gl, size]);
  useEffect(() => () => { for (const m of meshes.values()) m.geometry.dispose(); meshes.clear(); stream.cx = 1e9; }, [meshes]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const q = gfx(useGame.getState().settings, 'view'), R = radiusFor(q);
    const [cx, cz] = chunkOf(env.uEye.value.x, env.uEye.value.z);
    if (cx !== stream.cx || cz !== stream.cz || q !== stream.q) {
      stream.cx = cx; stream.cz = cz; stream.q = q; stream.busy = true;
      for (const [k, m] of meshes) {
        const [x, z] = k.split(':').map(Number);
        // one chunk of slack, so pacing along a border does not rebuild anything
        if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) > R + 1) { g.remove(m); m.geometry.dispose(); meshes.delete(k); }
      }
      queue.current = [];
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) if (!meshes.has(`${cx + dx}:${cz + dz}`)) queue.current.push([cx + dx, cz + dz]);
      queue.current.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
    }
    if (!stream.busy) return;
    const t0 = performance.now(), budget = stream.rush ? 1e5 : meshes.size < 9 ? 500 : Math.max(5, Math.min(0.3, dt) * 200);
    while (queue.current.length && performance.now() - t0 < budget) {
      const [x, z] = queue.current.shift()!;
      const m = new THREE.Mesh(chunkGeometry(getChunk(x, z)), terrainMaterial());
      m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false; m.layers.enable(1);
      meshes.set(`${x}:${z}`, m); g.add(m);
    }
    if (!queue.current.length) {
      stream.busy = false; stream.version++;
      loaded.value.set((cx + 0.5) * CHUNK_SIZE, (cz + 0.5) * CHUNK_SIZE, (R + 0.5) * CHUNK_SIZE);
    }
  });
  return <><group ref={group} /><FarLand /></>;
}

/** Centre and half-width of the finely drawn window; the far land is cut away inside it. */
const loaded = { value: new THREE.Vector3(0, 0, 0) };

/** Sharp crests with smoother flanks: each finer layer of ridges grows only where the last one stands high. */
function ridged(x: number, z: number, seed: number, octaves: number): number {
  let v = 0, a = 0.5, n = 0, w = 1; for (let i = 0; i < octaves; i++) { let r = 1 - Math.abs(vnoise(x, z, seed + i * 13) * 2 - 1); r *= r * w; v += r * a; n += a; w = Math.min(1, r * 1.9); a *= 0.52; x = x * 2.07 + 3.1; z = z * 2.07 + 1.7; } return v / n;
}
/** Mountains standing round the valley. */
function farHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  let h = d < WORLD_HALF * 1.5 ? getHeight(x, z) : 16 + fbm(x * 0.0035, z * 0.0035, 1187, 3) * 26;
  const a = Math.atan2(x, -z), up = smoothstep(1050, 3600, d);
  if (up > 0) {
    const side = 0.62 + 0.38 * Math.cos(a * 1.0 - 0.25) + 0.22 * Math.sin(a * 3.0 + 1), r = ridged(x * 0.00042 + 3, z * 0.00042, 61, 7);
    h += up * Math.pow(r, 1.25) * (1050 + 1350 * side) + smoothstep(900, 2000, d) * 30;
  }
  return h;
}

/** Everything past the streamed window: forested hills as one soft mass, then peaks. Built once. */
function FarLand() {
  const mesh = useMemo(() => {
    const pos: number[] = [], kind: number[] = [], idx: number[] = [], radii: number[] = [];
    for (let r = 20; r < 1150; r += 27) radii.push(r);
    for (let r = 1180; r < 9200; r *= 1.042) radii.push(r);
    const S = 400;
    radii.forEach((r, j) => {
      for (let i = 0; i < S; i++) {
        const a = ((i + (j % 2) * 0.5) / S) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, h = farHeight(x, z);
        const wet = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 14 || riverDistance(x, z) < 18;
        const wood = wet ? 0 : (1 - meadowAt(x, z) * 0.8) * (1 - smoothstep(r < 1200 ? 52 : 420, r < 1200 ? 66 : 620, h));
        pos.push(x, h + (wet ? -1 : wood * (9 + vnoise(x * 0.06, z * 0.06, 5) * 7)) - 1.5, z); kind.push(wood);
      }
    });
    for (let j = 0; j < radii.length - 1; j++) for (let i = 0; i < S; i++) {
      const a = j * S + i, b = j * S + ((i + 1) % S), c = a + S, d = b + S;
      if (j % 2) idx.push(a, d, c, a, b, d); else idx.push(a, b, c, b, d, c);
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aWood', new THREE.Float32BufferAttribute(kind, 1)); g.setIndex(idx);
    g = mergeVertices(g); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    m.onBeforeCompile = (sh) => {
      attachEnv(sh as never); sh.uniforms.uLoaded = loaded;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n varying vec3 vW, vWN; varying float vWood; attribute float aWood;').replace('#include <project_vertex>', '#include <project_vertex>\n vW = position; vWN = normal; vWood = aWood;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n varying vec3 vW, vWN; varying float vWood; uniform vec3 uLoaded; float far1, far2; vec2 bumpN = vec2(0.0);')
        .replace('#include <color_fragment>', `
          vec2 q = abs(vW.xz - uLoaded.xy); if (max(q.x, q.y) < uLoaded.z - 3.0) discard;
          float eye = length(vViewPosition), fine = smoothstep(1400.0, 300.0, eye);
          vec4 a = texture2D(uNoise, vW.xz * 0.0031), b = texture2D(uNoise, vW.xz * 0.019 + vW.y * 0.004), c = texture2D(uNoise, vW.xz * 0.075 + vW.y * 0.02); far1 = a.r; far2 = b.g;
          // crags and gullies finer than the mesh, as slopes of the same noise the colours use
          vec2 bp = vW.xz * 0.0021 + vW.y * 0.0007; float e0 = 0.012; vec2 g1 = vec2(texture2D(uNoise, bp + vec2(e0, 0.0)).r - texture2D(uNoise, bp - vec2(e0, 0.0)).r, texture2D(uNoise, bp + vec2(0.0, e0)).r - texture2D(uNoise, bp - vec2(0.0, e0)).r);
          vec2 bq = vW.xz * 0.009 + vW.y * 0.004; vec2 g2 = vec2(texture2D(uNoise, bq + vec2(e0, 0.0)).g - texture2D(uNoise, bq - vec2(e0, 0.0)).g, texture2D(uNoise, bq + vec2(0.0, e0)).g - texture2D(uNoise, bq - vec2(0.0, e0)).g);
          float crag = smoothstep(120.0, 420.0, vW.y); bumpN = -(g1 * 3.2 + g2 * 2.2 * smoothstep(5000.0, 1500.0, eye)) * crag; vec3 bn = normalize(normalize(vWN) + vec3(bumpN.x, 0.0, bumpN.y));
          float steep = 1.0 - normalize(vWN).y, steepB = 1.0 - bn.y, wood = clamp(vWood * 1.5 - steep * 1.6 + (b.r - 0.5) * 0.9, 0.0, 1.0);
          vec3 trees = mix(vec3(0.012, 0.021, 0.009), vec3(0.034, 0.046, 0.019), b.b * 0.6 + a.g * 0.5) * (0.55 + 0.95 * mix(0.5, c.r, fine));
          vec3 rock = mix(vec3(0.085, 0.084, 0.08), vec3(0.19, 0.185, 0.175), b.g * 0.6 + a.b * 0.5), grass = vec3(0.07, 0.07, 0.03) * (0.7 + b.r * 0.6);
          vec3 ground = mix(grass, rock, smoothstep(0.1, 0.32, steepB + (b.a - 0.5) * 0.25 + smoothstep(300.0, 700.0, vW.y) * 0.3));
          diffuseColor.rgb = mix(ground, trees, smoothstep(0.3, 0.6, wood));
          float snow = smoothstep(620.0, 980.0, vW.y + (a.r - 0.5) * 460.0 + (b.r - 0.5) * 200.0) * smoothstep(0.42, 0.24, steepB + (b.g - 0.5) * 0.16); diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.75, crag), vec3(0.58, 0.63, 0.7), snow);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * normalize(vWN + vec3(bumpN.x, 0.0, bumpN.y) + vec3(far1 - 0.5, 0.0, far2 - 0.5) * 0.35 + vec3(c.r - 0.5, 0.0, c.g - 0.5) * 1.3 * vWood * fine));');
    };
    m.customProgramCacheKey = () => 'farland';
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.layers.enable(1); return o;
  }, []);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}
