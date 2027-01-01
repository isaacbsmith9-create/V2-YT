import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { gfx, useGame } from '../game/store';
import { WEATHER } from '../game/weather';
import { lightning } from '../game/sim';
import { P } from '../game/player';
import { buildingAt, getChunk, chunkOf, getHeight, felledTrees } from '../game/world';
import { attachEnv, env, SKY_GLSL, wind } from './gfx/env';
import { view } from './view';
import { clamp, smoothstep } from '../game/rng';

// Linear radiance by height of the sun: [elevation, horizon, zenith, glow, sun colour, sun strength]
type Row = [number, number[], number[], number[], number[], number];
const SKY: Row[] = [
  [-0.34, [0.0075, 0.0105, 0.0175], [0.0028, 0.0046, 0.0098], [0, 0, 0], [1, 0.3, 0.1], 0],
  [-0.17, [0.011, 0.015, 0.028], [0.0032, 0.006, 0.015], [0.028, 0.012, 0.008], [1, 0.3, 0.1], 0],
  [-0.04, [0.085, 0.085, 0.115], [0.018, 0.033, 0.078], [0.36, 0.135, 0.055], [1, 0.34, 0.1], 0],
  [0.04, [0.2, 0.18, 0.2], [0.04, 0.072, 0.155], [0.6, 0.27, 0.095], [1, 0.42, 0.14], 2.4],
  [0.16, [0.38, 0.38, 0.4], [0.07, 0.14, 0.3], [0.42, 0.22, 0.09], [1, 0.63, 0.34], 6.5],
  [0.4, [0.5, 0.6, 0.69], [0.09, 0.195, 0.44], [0.1, 0.07, 0.03], [1, 0.84, 0.66], 9.5],
  [1.0, [0.52, 0.66, 0.8], [0.075, 0.185, 0.47], [0, 0, 0], [1, 0.94, 0.85], 11],
];
function rowAt(e: number, out: number[]) {
  let i = 0; while (i < SKY.length - 2 && e > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], t = clamp((e - a[0]) / (b[0] - a[0]), 0, 1);
  for (let k = 0; k < 4; k++) for (let c = 0; c < 3; c++) out[k * 3 + c] = (a[k + 1] as number[])[c] * (1 - t) + (b[k + 1] as number[])[c] * t;
  out[12] = a[5] * (1 - t) + b[5] * t;
}

/** What the camera pass needs to know about the light: set here, read by Post. */
export const light = { exposure: 1, strength: 1, dir: new THREE.Vector3(0, 1, 0), color: new THREE.Color(), cover: 0, near: null as THREE.DirectionalLight | null, far: null as THREE.DirectionalLight | null };

const SHADOW_SIZE = [0, 1024, 2048, 2048], SHADOW_FAR_SIZE = [0, 1024, 1024, 2048], EXT = [0, 26, 30, 36], EXT_FAR = [0, 84, 120, 150];

/** Trees overhead around the eye, 0 open sky to 1 closed canopy. */
function coverAt(x: number, z: number): number {
  let c = 0; const [cx, cz] = chunkOf(x, z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const t of getChunk(cx + dx, cz + dz).trees) {
    const d = Math.hypot(t.x - x, t.z - z); if (d < 13 && t.kind !== 4 && !felledTrees.has(t.id)) c += (1 - d / 13) * 0.2 * t.s;
  }
  return Math.min(1, c);
}

export function Atmosphere() {
  const { scene, camera } = useThree();
  const sun = useRef<THREE.DirectionalLight>(null), sunFar = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dome = useRef<THREE.Mesh>(null);
  const lamps = [useRef<THREE.PointLight>(null), useRef<THREE.PointLight>(null)];
  const shadows = useGame((s) => gfx(s.settings, 'shadows'));
  const frame = useRef({ n: 0, x: 1e9, z: 1e9, lit: 0, cover: 0, coverT: 0, ground: 0, wet: -1 });
  // The built-in fog only switches the shared air model on for every material; its own numbers are unused.
  useEffect(() => { scene.fog = new THREE.Fog('#000000', 1, 2); }, [scene]);

  const skyMat = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false, uniforms: {},
      vertexShader: 'varying vec3 vD; void main() { vD = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(vD, 1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: /* glsl */ `varying vec3 vD; ${SKY_GLSL}
        float cl(vec2 p) { vec4 a = texture2D(uNoise, p * 0.11), b = texture2D(uNoise, p * 0.43 + 0.3); return a.r * 0.62 + a.b * 0.16 + b.g * 0.22; }
        void main() {
          vec3 d = normalize(vD); vec3 col = skyBase(vec3(d.x, max(d.y, 0.0), d.z)); float up = smoothstep(-0.01, 0.16, d.y), clear = 1.0;
          if (d.y > -0.02) {
            float y = max(d.y, 0.0) + 0.11; vec2 uv = d.xz / y * 1.5 + uWindDir * uTime * 0.0045;
            float n = cl(uv), lo = 0.67 - uCloud * 0.5, cover = smoothstep(lo, lo + 0.2, n);
            // light from the sun side of each cloud; thick middles go grey
            float toSun = cl(uv + normalize(uSunDir.xz + 1e-4) * 0.24 + uSunDir.y * 0.05), thick = smoothstep(lo, lo + 0.42, n);
            float shade = clamp(0.62 + (n - toSun) * 3.4 - thick * 0.5 * (0.4 + uCloud), 0.0, 1.0);
            float mu = max(dot(d, uSunDir), 0.0);
            vec3 cc = mix(uCloudDark, uCloudLit, shade) + uSunColor * pow(mu, 9.0) * (1.0 - thick * 0.85) * 0.11;
            cc += vec3(0.7, 0.78, 1.0) * uFlash * (0.5 + n) * 1.6;
            // high thin streaks
            float ci = smoothstep(0.5, 0.85, texture2D(uNoise, uv * vec2(0.035, 0.11) + 0.6).b) * 0.3 * (1.0 - uCloud);
            clear = (1.0 - cover * up) * (1.0 - ci); col = mix(col, uCloudLit * 0.85, ci * up); col = mix(col, cc, cover * up * 0.96);
          }
          if (uStars > 0.01) {
            vec3 q = d * 210.0, c = floor(q), f = fract(q) - 0.5; float st = fract(sin(dot(c, vec3(12.99, 78.23, 37.72))) * 43758.5453);
            float mag = pow(fract(st * 517.3), 5.0); float tw = 0.8 + 0.2 * sin(uTime * 3.0 + st * 900.0);
            col += mix(vec3(1.0, 0.86, 0.7), vec3(0.75, 0.86, 1.0), fract(st * 91.0)) * step(0.985, st) * smoothstep(0.4, 0.0, length(f)) * (0.006 + 0.12 * mag) * tw * uStars * smoothstep(0.0, 0.3, d.y) * clear;
            float band = exp(-pow(dot(d, normalize(vec3(0.5, 0.45, -0.74))) * 4.0, 2.0)); col += vec3(0.0035, 0.004, 0.0055) * band * (0.4 + texture2D(uNoise, d.xz * 1.3).r) * uStars * up * clear;
          }
          float m = dot(d, uMoonDir), disc = smoothstep(0.99975, 0.99984, m), night = smoothstep(0.12, -0.05, uSunDir.y);
          if (m > 0.9) { vec3 mr = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))); vec2 mp = vec2(dot(d, mr), d.y - uMoonDir.y) * 26.0; float mare = 0.62 + 0.5 * texture2D(uNoise, mp * 0.5 + 0.2).r;
            col += (vec3(0.95, 0.96, 1.0) * 1.1 * mare * disc * clear + vec3(0.02, 0.028, 0.045) * pow(max(m, 0.0), 260.0) * (0.35 + clear)) * night * (1.0 - uCloud * 0.55); }
          col += uSunColor * smoothstep(0.99985, 0.99994, dot(d, uSunDir)) * 9.0 * clear * clear;
          // the far air thickens towards the horizon, as it does over the land
          float low = exp(-max(d.y, 0.0) * 22.0); col = mix(col, fogIn(d), low * clamp(0.3 + uFogD * 60.0, 0.0, 1.0));
          col = mix(col, fogIn(d), (1.0 - exp(-uFogD * 190.0 / (0.25 + max(d.y, 0.0) * 1.6))) * smoothstep(0.004, 0.02, uFogD));
          gl_FragColor = vec4(min(col, vec3(60.0)), 1.0);
        }`,
    });
    attachEnv(m as never);
    return m;
  }, []);

  const t = useMemo(() => ({ row: new Array<number>(13).fill(0), m: new THREE.Matrix4(), v: new THREE.Vector3(), r: new THREE.Vector3(), u: new THREE.Vector3(), grey: new THREE.Color(), lum: 0 }), []);

  useFrame((_, dt) => {
    const s = useGame.getState(), menu = !s.inGame, F = frame.current;
    const hour = menu ? view.hour : s.hour, w = menu ? view.weather : s.weather;
    const ang = ((hour - 6) / 12) * Math.PI, elev = Math.sin(ang);
    const dark = menu ? 0 : WEATHER[s.weather.kind].dark;
    const grey = smoothstep(0.3, 0.95, w.cloud), day = smoothstep(-0.16, 0.2, elev);
    const ex = menu ? view.x : P.x, ey = menu ? view.y : P.y, ez = menu ? view.z : P.z;
    env.uEye.value.set(ex, ey, ez);

    const r = t.row; rowAt(elev, r);
    const sunK = Math.pow(1 - grey, 1.5) * (1 - w.fog * 0.72) + 0.02 * (1 - dark);
    const H = env.uHorizon.value.setRGB(r[0], r[1], r[2]), Z = env.uZenith.value.setRGB(r[3], r[4], r[5]), G = env.uGlow.value.setRGB(r[6], r[7], r[8]);
    // Overcast: colour drains out of the sky and the whole dome evens out, darker as the cloud thickens
    const storm = 1 - dark * 0.98;
    const lumH = (H.r * 0.3 + H.g * 0.5 + H.b * 0.2 + G.r * 0.2) * (0.92 - grey * 0.16) * Math.max(0.2, storm), lumZ = lumH * (0.72 - dark * 0.25);
    H.lerp(t.grey.setRGB(lumH * 0.94, lumH, lumH * 1.06), grey * 0.92); Z.lerp(t.grey.setRGB(lumZ * 0.92, lumZ, lumZ * 1.08), grey * 0.95); G.multiplyScalar(1 - grey * 0.86);
    if (w.fog > 0.02) { const fl = (H.r + H.g + H.b) / 3; H.lerp(t.grey.setRGB(fl * 0.97, fl, fl * 1.03), w.fog * 0.7); Z.lerp(H, w.fog * 0.6); }

    lightning.t = Math.max(0, lightning.t - dt * 1.9);
    const lt = 1 - lightning.t, flash = lightning.t > 0 ? lightning.strength * (Math.exp(-lt * 14) + 0.7 * Math.exp(-Math.pow((lt - 0.22) * 16, 2)) + 0.35 * Math.exp(-Math.pow((lt - 0.42) * 12, 2))) : 0;
    env.uFlash.value = flash * (0.35 + 0.65 * day);
    env.uCloud.value = clamp(w.cloud, 0.06, 1);
    env.uSunColor.value.setRGB(r[9], r[10], r[11]).multiplyScalar(r[12] * sunK);
    env.uCloudLit.value.copy(H).multiplyScalar(1.15 - grey * 0.25).add(t.grey.setRGB(r[9], r[10], r[11]).multiplyScalar(r[12] * 0.085 * (1 - grey * 0.9)));
    env.uCloudDark.value.copy(Z).lerp(H, 0.55).multiplyScalar(0.72 - dark * 0.35);
    env.uStars.value = (1 - smoothstep(-0.22, -0.02, elev)) * (1 - clamp(w.cloud * 1.1 - 0.1, 0, 1)) * (1 - w.fog);
    env.uSunDir.value.set(Math.cos(ang) * 0.85, elev * 0.95, 0.42).normalize();
    env.uMoonDir.value.set(-Math.cos(ang) * 0.7, Math.max(0.3, -elev * 0.8), 0.5).normalize();
    env.uRain.value = w.rain; env.uCloudShadow.value = smoothstep(0.12, 0.45, w.cloud) * (1 - grey) * 0.85 + 0.25 * (1 - grey) * smoothstep(0.02, 0.12, w.cloud);

    // Ground soaks in well under a minute of heavy rain and takes several to dry; puddles lag behind both.
    if (F.wet < 0 || menu) { env.uWet.value = clamp(w.rain * 1.6, 0, 1); env.uPuddle.value = env.uWet.value * 0.8; F.wet = 1; }
    env.uWet.value += (clamp(w.rain * 2.2, 0, 1) - env.uWet.value) * Math.min(1, dt * (w.rain > 0.05 ? 0.07 + w.rain * 0.12 : 0.012));
    env.uPuddle.value += (smoothstep(0.35, 1, env.uWet.value) - env.uPuddle.value) * Math.min(1, dt * (w.rain > 0.05 ? 0.045 : 0.008));

    // Air: a thin permanent haze, valley fog, rain curtains, and mist that pools before the sun is high
    const morning = smoothstep(4.2, 5.6, hour) * (1 - smoothstep(7.4, 9.6, hour)), evening = smoothstep(18.2, 20, hour) * 0.4;
    const mist = (morning + evening) * (1 - w.wind * 0.8) * (1 - w.rain);
    env.uFogD.value = 0.00035 + w.cloud * 0.0005 + Math.pow(w.fog, 1.35) * 0.036 + w.rain * w.rain * 0.0065 + mist * 0.0085;
    env.uFogK.value = 0.045 + mist * 0.05 - w.rain * 0.02; env.uMist.value = clamp(w.fog * 0.85 + mist * 0.9, 0, 0.92) * (1 - w.rain * 0.6);
    env.uHaze.value = 0.00015 + w.cloud * 0.00022 + w.rain * 0.0022;
    F.ground += (Math.max(0, getHeight(ex, ez)) - F.ground) * (Math.abs(getHeight(ex, ez) - F.ground) > 25 ? 1 : Math.min(1, dt * 0.5)); env.uFogY.value = F.ground + 1;

    // Eyes open up under the trees and indoors, and adjust slowly
    F.coverT -= dt; if (F.coverT <= 0) { F.coverT = 0.4; F.cover = buildingAt(ex, ez) ? 1.35 : coverAt(ex, ez); }
    light.cover += (F.cover - light.cover) * Math.min(1, dt * (Math.abs(F.cover - light.cover) > 0.9 ? 30 : 0.9));
    const open = 1 + light.cover * (0.55 + 1.5 * smoothstep(0.02, -0.15, elev));
    const key = THREE.MathUtils.lerp(2.7, 1.0, smoothstep(-0.2, 0.25, elev)) * (1 + grey * 0.25 * day) ;
    light.exposure += (key * open - light.exposure) * (Math.abs(key * open - light.exposure) > 1 ? 1 : Math.min(1, dt * 1.6));

    const l = sun.current, lf = sunFar.current;
    if (l && lf) {
      const up = elev > -0.01, dir = light.dir.copy(up ? env.uSunDir.value : env.uMoonDir.value);
      dir.y = Math.max(dir.y, 0.09); dir.normalize();
      const moonK = 0.34 * smoothstep(-0.02, -0.2, elev) * (1 - grey * 0.93) * (1 - w.fog * 0.6);
      l.intensity = (up ? r[12] * sunK : moonK) + flash * 2.2;
      if (up) l.color.setRGB(r[9], r[10], r[11]); else l.color.setRGB(0.56, 0.72, 1);
      if (flash > 0.05) l.color.lerp(t.grey.setRGB(0.75, 0.84, 1), Math.min(1, flash));
      light.strength = l.intensity; light.color.copy(l.color); light.near = shadows ? l : null; light.far = shadows ? lf : null;
      // Shadow windows move in whole texels so edges never crawl as the player walks
      F.n++;
      const fwd = camera.getWorldDirection(t.v), place = (L: THREE.DirectionalLight, ext: number, size: number, ahead: number) => {
        const cx = ex + fwd.x * ahead, cz = ez + fwd.z * ahead, step = ((ext * 2) / size) * 4;
        t.r.set(dir.z, 0, -dir.x).normalize(); t.u.crossVectors(dir, t.r).normalize();
        const a = Math.round((cx * t.r.x + (ey - 1.6) * t.r.y + cz * t.r.z) / step) * step, b = Math.round((cx * t.u.x + (ey - 1.6) * t.u.y + cz * t.u.z) / step) * step, c = cx * dir.x + (ey - 1.6) * dir.y + cz * dir.z;
        L.target.position.set(t.r.x * a + t.u.x * b + dir.x * c, t.u.y * b + dir.y * c, t.r.z * a + t.u.z * b + dir.z * c); L.target.updateMatrixWorld();
        L.position.copy(L.target.position).addScaledVector(dir, 180);
      };
      if (shadows) {
        place(l, EXT[shadows], SHADOW_SIZE[shadows], EXT[shadows] * 0.55);
        const moved = Math.hypot(ex - F.x, ez - F.z) > 3 || F.n % 6 === 0;
        lf.shadow.autoUpdate = false;
        if (moved || F.n < 4) { place(lf, EXT_FAR[shadows], SHADOW_FAR_SIZE[shadows], EXT_FAR[shadows] * 0.5); lf.shadow.needsUpdate = true; F.x = ex; F.z = ez; }
      }
    }
    if (hemi.current) {
      // Light from the sky itself, measured off the same colours the dome is painted with
      const h = hemi.current, sky = h.color.copy(Z).lerp(H, 0.45); sky.r += G.r * 0.055; sky.g += G.g * 0.07; sky.b += G.b * 0.09;
      h.intensity = Math.PI * 2.3 + (1 - day) * (3.5 + light.cover * 5);
      sky.r += flash * 0.25; sky.g += flash * 0.28; sky.b += flash * 0.34;
      h.groundColor.setRGB(0.05, 0.045, 0.03).multiplyScalar(0.02 + l!.intensity * 0.16 + sky.g * 1.3);
    }
    dome.current?.position.set(0, 0, 0);

    // Warm light from the two nearest fires. A fixed number of lamps avoids recompiling every shader when one is lit.
    const lit = s.structures.filter((f) => f.kind === 'fire' && f.lit).map((f) => ({ f, d: Math.hypot(f.x - ex, f.z - ez) })).sort((a, b) => a.d - b.d);
    lamps.forEach((ref, i) => {
      const lamp = ref.current; if (!lamp) return;
      const f = lit[i];
      if (!f || f.d > 90) { lamp.intensity = 0; return; }
      const tt = wind.uTime.value, flick = 0.84 + Math.sin(tt * 11 + i) * 0.07 + Math.sin(tt * 23.7) * 0.06 + Math.sin(tt * 5.1) * 0.06;
      lamp.intensity = 13 * flick; lamp.position.set(f.f.x + Math.sin(tt * 9) * 0.04, view.groundY(f.f.x, f.f.z) + 0.75 + Math.sin(tt * 13) * 0.03, f.f.z + Math.cos(tt * 7.3) * 0.04);
    });
  });

  useEffect(() => { for (const o of [sun.current, sunFar.current, hemi.current, dome.current, ...lamps.map((l) => l.current)]) o?.layers.enable(1); }); // also present in the water's mirror view
  const on = shadows > 0;
  return (
    <group>
      <mesh ref={dome} material={skyMat} renderOrder={-10} frustumCulled={false}><sphereGeometry args={[10, 32, 20]} /></mesh>
      <hemisphereLight ref={hemi} args={['#c7dbe6', '#3b3326', 1]} />
      <directionalLight key={`n${shadows}`} ref={sun} castShadow={on} shadow-mapSize={[SHADOW_SIZE[shadows] || 16, SHADOW_SIZE[shadows] || 16]} shadow-radius={shadows > 1 ? 1.6 : 1.2}
        shadow-camera-left={-EXT[shadows]} shadow-camera-right={EXT[shadows]} shadow-camera-top={EXT[shadows]} shadow-camera-bottom={-EXT[shadows]}
        shadow-camera-near={60} shadow-camera-far={320} shadow-bias={-0.0004} shadow-normalBias={0.035} />
      <directionalLight key={`f${shadows}`} ref={sunFar} intensity={0} castShadow={on} shadow-mapSize={[SHADOW_FAR_SIZE[shadows] || 16, SHADOW_FAR_SIZE[shadows] || 16]} shadow-radius={1}
        shadow-camera-left={-EXT_FAR[shadows]} shadow-camera-right={EXT_FAR[shadows]} shadow-camera-top={EXT_FAR[shadows]} shadow-camera-bottom={-EXT_FAR[shadows]}
        shadow-camera-near={10} shadow-camera-far={420} shadow-bias={-0.0009} shadow-normalBias={0.16} />
      {lamps.map((ref, i) => <pointLight key={i} ref={ref} color={[1, 0.36, 0.09]} distance={24} decay={1.7} intensity={0} />)}
    </group>
  );
}
