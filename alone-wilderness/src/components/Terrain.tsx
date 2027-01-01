import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHUNK_RES, CHUNK_SIZE, WATER_Y } from '../game/constants';
import { useGame } from '../game/store';
import { chunkOf, getChunk, getHeight, LAKE, meadowAt, RIVER, rockyAt, trailDistance } from '../game/world';
import type { Chunk } from '../game/world';
import { vnoise, clamp, smoothstep } from '../game/rng';
import { env, mat, waterNormalTexture, wind } from './assets';
import { SKY_GLSL } from './Atmosphere';

const C = {
  grass: new THREE.Color('#4d5f2e'),
  meadow: new THREE.Color('#7c7f3e'),
  floor: new THREE.Color('#57452f'),
  rock: new THREE.Color('#77736a'),
  alpine: new THREE.Color('#9a9d94'),
  sand: new THREE.Color('#94835f'),
  bed: new THREE.Color('#5a5446'),
};

export function chunkGeometry(c: Chunk): THREE.BufferGeometry {
  const n = CHUNK_RES;
  const step = CHUNK_SIZE / (n - 1);
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const trail = new Float32Array(n * n);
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
      trail[k] = Math.min(8, trailDistance(x, z));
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
  g.setAttribute('aTrail', new THREE.BufferAttribute(trail, 1));
  g.setIndex(idx);
  // Normals from the height field itself, so chunk borders match exactly.
  const nor = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = c.cx * CHUNK_SIZE + i * step, z = c.cz * CHUNK_SIZE + j * step;
    const at = (di: number, dj: number) => (i + di >= 0 && i + di < n && j + dj >= 0 && j + dj < n ? c.heights[(j + dj) * n + i + di] : getHeight(x + di * step, z + dj * step));
    const nx = at(-1, 0) - at(1, 0), nz = at(0, -1) - at(0, 1), l = Math.hypot(nx, 2 * step, nz);
    nor[k * 3] = nx / l; nor[k * 3 + 1] = (2 * step) / l; nor[k * 3 + 2] = nz / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.translate(c.cx * CHUNK_SIZE, 0, c.cz * CHUNK_SIZE);
  return g;
}

export function radiusFor(q: number) { return q === 0 ? 3 : q === 1 ? 4 : 5; }

/** Shared streaming state: which chunk window is loaded, and a counter that ticks when it settles. */
export const stream = { cx: 1e9, cz: 1e9, q: -1, version: 0, busy: true };

/** Streams terrain chunks around the eye, nearest first, a few milliseconds per frame. */
export function Terrain() {
  const group = useRef<THREE.Group>(null);
  const meshes = useMemo(() => new Map<string, THREE.Mesh>(), []);
  const queue = useRef<[number, number][]>([]);
  useEffect(() => () => { for (const m of meshes.values()) m.geometry.dispose(); meshes.clear(); stream.cx = 1e9; }, [meshes]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const q = useGame.getState().settings.quality, R = radiusFor(q);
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
    const t0 = performance.now(), budget = meshes.size < 9 ? 400 : 5;
    while (queue.current.length && performance.now() - t0 < budget) {
      const [x, z] = queue.current.shift()!;
      const m = new THREE.Mesh(chunkGeometry(getChunk(x, z)), mat.terrain());
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      meshes.set(`${x}:${z}`, m); g.add(m);
    }
    if (!queue.current.length) { stream.busy = false; stream.version++; }
  });
  return <group ref={group} />;
}

/** One sheet of water over the lake and river. A baked map gives it depth, current and shoreline. */
const WX = -160, WZ = -370, WW = 490, WD = 450;
export function Water() {
  const [geo, material] = useMemo(() => {
    const N = 320, data = new Float32Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = WX + ((i + 0.5) / N) * WW, z = WZ + ((j + 0.5) / N) * WD, k = (j * N + i) * 4;
      let best = 1e9, fx = 0, fz = 0;
      for (let s = 0; s < RIVER.length - 1; s++) {
        const [ax, az] = RIVER[s], [bx, bz] = RIVER[s + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < best) { best = d; fx = dx / l; fz = dz / l; }
      }
      const inLake = smoothstep(LAKE.r + 10, LAKE.r - 20, Math.hypot(x - LAKE.x, z - LAKE.z));
      const near = best < 24 || inLake > 0;
      data[k] = near ? WATER_Y - getHeight(x, z) : -2;
      const flow = (1 - inLake) * smoothstep(24, 6, best);
      data[k + 1] = fx * flow; data[k + 2] = fz * flow; data[k + 3] = inLake;
    }
    const map = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
    map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
    const nm = waterNormalTexture();
    nm.minFilter = THREE.LinearMipmapLinearFilter; nm.magFilter = THREE.LinearFilter; nm.generateMipmaps = true; nm.needsUpdate = true;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { ...env, uTime: wind.uTime, uWind: wind.uWind, uMap: { value: map }, uN: { value: nm }, uRect: { value: new THREE.Vector4(WX, WZ, WW, WD) } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `varying vec3 vW; uniform sampler2D uMap, uN; uniform vec4 uRect; uniform vec3 uEye; uniform vec2 uFog; uniform float uWind, uRain;
        ${SKY_GLSL}
        vec2 rip(vec2 p) { return texture2D(uN, p).xy * 2.0 - 1.0; }
        void main() {
          vec4 m = texture2D(uMap, (vW.xz - uRect.xy) / uRect.zw);
          float depth = m.r; if (depth < 0.0) discard;
          vec2 flow = m.gb; float cur = length(flow), t = uTime;
          vec3 v = uEye - vW; float dist = length(v); v /= dist;
          // two flow phases cross-fade so the current never visibly resets
          float p0 = fract(t * 0.35), p1 = fract(t * 0.35 + 0.5), k = abs(p0 * 2.0 - 1.0);
          vec2 fr = mix(rip(vW.xz * 0.16 - flow * p0 * 0.9), rip(vW.xz * 0.16 + 0.37 - flow * p1 * 0.9), k);
          vec2 lr = rip(vW.xz * 0.045 + t * vec2(0.011, 0.006)) * 0.6 + rip(vW.xz * 0.19 - t * vec2(0.017, 0.023)) * 0.4;
          float calm = mix(0.06 + uWind * 0.28, 0.5, cur) + uRain * 0.22;
          if (uRain > 0.02) lr += (vec2(h21(floor(vW.xz * 5.0) + floor(t * 7.0)), h21(floor(vW.xz * 5.0) - floor(t * 7.0))) - 0.5) * uRain * 1.2 * smoothstep(30.0, 5.0, dist);
          vec2 nn = mix(lr, fr, cur) * calm / (1.0 + dist * 0.012);
          vec3 n = normalize(vec3(nn.x, 1.0, nn.y));
          float fres = 0.025 + 0.975 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
          vec3 r = reflect(-v, n); r.y = abs(r.y);
          vec3 refl = skyBase(r);
          // the dark band of the far treeline, broken up by the ripples
          float shore = smoothstep(0.13, 0.03, r.y + (vn(r.xz * 42.0) - 0.5) * 0.07) * m.a;
          refl = mix(refl, uHorizon * vec3(0.3, 0.37, 0.31), shore * 0.62);
          float lum = dot(uHorizon, vec3(0.33)) * 1.25 + 0.015;
          vec3 deep = vec3(0.016, 0.062, 0.066) * lum * 1.8, shallow = vec3(0.16, 0.19, 0.12) * lum;
          vec3 body = mix(shallow, deep, 1.0 - exp(-depth * 0.75));
          vec3 col = mix(body, refl, clamp(fres, 0.0, 1.0));
          col += uSunColor * pow(max(dot(r, uSunDir), 0.0), 420.0) * 2.2 * (1.0 - uCloud);
          float foam = smoothstep(0.62, 0.85, vn(vW.xz * 2.4 - flow * t * 3.2) * 0.6 + vn(vW.xz * 6.0 - flow * t * 4.0) * 0.5) * cur;
          float edge = smoothstep(0.22, 0.02, depth) * (0.35 + 0.65 * vn(vW.xz * 3.0 + t * 0.5));
          col = mix(col, uHorizon * 1.05, clamp(foam * 0.6 + edge * 0.35, 0.0, 0.8));
          col = mix(col, uHorizon, smoothstep(uFog.x, uFog.y, dist));
          float a = mix(smoothstep(0.0, 0.18, depth) * (0.62 + 0.38 * smoothstep(0.1, 2.2, depth)), 1.0, clamp(fres * 1.4, 0.0, 1.0) * smoothstep(0.0, 0.1, depth));
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    const g = new THREE.PlaneGeometry(WW, WD).rotateX(-Math.PI / 2).translate(WX + WW / 2, WATER_Y, WZ + WD / 2);
    return [g, m] as const;
  }, []);
  return <mesh geometry={geo} material={material} renderOrder={2} />;
}
