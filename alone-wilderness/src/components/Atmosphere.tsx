import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { WEATHER } from '../game/weather';
import { lightning } from '../game/sim';
import { P } from '../game/player';
import { buildingAt } from '../game/world';
import { env, wind } from './assets';
import { view } from './view';
import { clamp, mulberry, smoothstep } from '../game/rng';

// Display-space palette: [zenith, horizon]. Fog takes the horizon colour so land dissolves into sky.
const c = (h: string) => new THREE.Color(h);
const DAY = [c('#4a7fb4'), c('#b7cbd3')], DUSK = [c('#40547c'), c('#dfa679')], NIGHT = [c('#0a1122'), c('#1a2636')];
const GREY = [c('#7f8c93'), c('#a7b1b4')], FOG = c('#cdd5d7'), BLACK = c('#05080d');
const SUN_LOW = c('#ffb066'), SUN_HIGH = c('#fff2dc'), MOON = c('#93aede');

export const SKY_GLSL = /* glsl */ `
  uniform vec3 uHorizon, uZenith, uSunDir, uSunColor, uMoonDir, uCloudLit, uCloudDark;
  uniform float uCloud, uStars, uTime, uFlash;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  vec3 skyBase(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.85, h), 0.55));
    float s = max(dot(d, uSunDir), 0.0);
    return col + uSunColor * (pow(s, 6.0) * 0.16 + pow(s, 48.0) * 0.22) * (1.0 - uCloud * 0.75);
  }`;

export function Atmosphere() {
  const { scene, gl } = useThree();
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dome = useRef<THREE.Mesh>(null);
  const rain = useRef<THREE.InstancedMesh>(null);
  const lamps = [useRef<THREE.PointLight>(null), useRef<THREE.PointLight>(null)];
  const quality = useGame((s) => s.settings.quality);
  const fog = useMemo(() => new THREE.Fog('#b7cbd3', 30, 260), []);
  useEffect(() => { scene.fog = fog; gl.toneMapping = THREE.AgXToneMapping; gl.toneMappingExposure = 1.42; }, [scene, gl, fog]);

  const skyMat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    uniforms: { ...env, uTime: wind.uTime },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: /* glsl */ `varying vec3 vD; ${SKY_GLSL}
      void main() {
        vec3 d = normalize(vD);
        vec3 col = skyBase(d);
        float up = smoothstep(0.02, 0.22, d.y);
        // stars and moon
        if (uStars > 0.01) {
          vec3 q = floor(d * 190.0); float st = fract(sin(dot(q, vec3(12.99, 78.23, 37.72))) * 43758.5453);
          vec3 f = fract(d * 190.0) - 0.5;
          col += vec3(0.85, 0.9, 1.0) * step(0.994, st) * smoothstep(0.42, 0.0, length(f)) * uStars * up * (0.5 + 0.5 * sin(uTime * 2.0 + st * 900.0) * 0.4 + 0.3);
          float m = dot(d, uMoonDir);
          col += vec3(0.85, 0.88, 0.95) * smoothstep(0.99978, 0.99986, m) * uStars + vec3(0.25, 0.32, 0.45) * pow(max(m, 0.0), 220.0) * uStars * 0.5;
        }
        col += uSunColor * smoothstep(0.99945, 0.9998, dot(d, uSunDir)) * (1.0 - uCloud) * 1.6;
        if (d.y > 0.01) {
          vec2 uv = d.xz / (d.y + 0.14) * 1.25 + uTime * vec2(0.006, 0.0025);
          float n = fb(uv), n2 = fb(uv * 1.0 + uSunDir.xz * 0.16);
          float cover = smoothstep(0.72 - uCloud * 0.6, 0.94 - uCloud * 0.42, n + 0.08);
          float shade = clamp(0.5 + (n - n2) * 3.2, 0.0, 1.0);
          vec3 cc = mix(uCloudDark, uCloudLit, shade);
          col = mix(col, cc, cover * up * 0.94);
        }
        col = mix(col, vec3(0.86, 0.9, 1.0), uFlash * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }), []);

  const MAXR = 1600;
  const drops = useMemo(() => { const r = mulberry(99); return Array.from({ length: MAXR }, () => ({ x: (r() - 0.5) * 30, y: r() * 14, z: (r() - 0.5) * 30, v: 15 + r() * 6 })); }, []);
  const t = useMemo(() => ({ z: new THREE.Color(), h: new THREE.Color(), dir: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) }), []);

  useFrame((_, dt) => {
    const s = useGame.getState();
    const menu = !s.inGame;
    const hour = menu ? view.hour : s.hour;
    const w = menu ? view.weather : s.weather;
    const ang = ((hour - 6) / 12) * Math.PI, elev = Math.sin(ang);
    const day = smoothstep(-0.16, 0.34, elev), low = clamp(1 - Math.abs(elev - 0.03) * 3.1, 0, 1) * (1 - w.cloud * 0.8);
    const grey = clamp((w.cloud - 0.35) * 1.3, 0, 1);
    const dark = menu ? 0 : WEATHER[s.weather.kind].dark;

    for (const [k, out] of [[0, t.z], [1, t.h]] as const) {
      out.copy(NIGHT[k]).lerp(GREY[k].clone().lerp(DAY[k], 1 - grey), day).lerp(DUSK[k], low * 0.85);
      out.lerp(BLACK, dark * 0.42 * (0.35 + day * 0.65));
      out.lerp(FOG.clone().multiplyScalar(0.12 + day * 0.88), w.fog * (k ? 0.85 : 0.6));
    }
    env.uZenith.value.copy(t.z); env.uHorizon.value.copy(t.h);
    lightning.t = Math.max(0, lightning.t - dt * 2.4);
    const flash = lightning.t * lightning.strength;
    env.uFlash.value = flash;
    env.uCloud.value = clamp(w.cloud, 0.05, 1);
    env.uCloudLit.value.copy(t.h).lerp(c('#ffffff'), 0.7 * day * (1 - grey * 0.75)).lerp(SUN_LOW, low * 0.35);
    env.uCloudDark.value.copy(t.z).lerp(t.h, 0.55).multiplyScalar(1 - grey * 0.2);
    env.uStars.value = (1 - smoothstep(-0.25, 0.02, elev)) * (1 - clamp(w.cloud * 1.3, 0, 1)) * (1 - w.fog);
    env.uSunDir.value.set(Math.cos(ang) * 0.85, elev * 0.95, 0.42).normalize();
    env.uMoonDir.value.set(-Math.cos(ang) * 0.7, Math.max(0.3, -elev * 0.8), 0.5).normalize();
    env.uSunColor.value.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(0.05, 0.5, elev)).multiplyScalar(smoothstep(-0.12, 0.05, elev));
    env.uRain.value = w.rain;
    env.uWet.value += (clamp(w.rain * 2, 0, 1) - env.uWet.value) * Math.min(1, dt * (w.rain > 0.05 ? 0.12 : 0.03));
    const ex = menu ? view.x : P.x, ey = menu ? view.y : P.y, ez = menu ? view.z : P.z;
    env.uEye.value.set(ex, ey, ez);

    const l = sun.current;
    if (l) {
      const up = elev > 0.02;
      const dir = t.dir.copy(up ? env.uSunDir.value : env.uMoonDir.value);
      dir.y = Math.max(dir.y, 0.2); dir.normalize();
      const sunI = smoothstep(0, 0.45, elev) * 4.2 + smoothstep(-0.02, 0.1, elev) * 1.1;
      l.intensity = (up ? sunI * (1 - grey * 0.72) * (1 - dark * 0.4) * (1 - w.fog * 0.6) : 0.8 * smoothstep(0, -0.3, elev) * (1 - grey * 0.6)) + flash * 3;
      l.color.copy(up ? SUN_LOW : MOON); if (up) l.color.lerp(SUN_HIGH, smoothstep(0.05, 0.5, elev));
      // Move the shadow window in whole steps so edges do not crawl as the player walks.
      const gx = Math.round(ex / 3) * 3, gz = Math.round(ez / 3) * 3;
      l.target.position.set(gx, ey - 1.6, gz); l.target.updateMatrixWorld();
      l.position.copy(l.target.position).addScaledVector(dir, 130);
    }
    if (hemi.current) {
      hemi.current.intensity = 0.8 + day * 0.85 + flash * 1.5;
      hemi.current.color.copy(t.h).lerp(t.z, 0.35).lerp(c('#ffffff'), 0.28 * day);
      hemi.current.groundColor.set('#40382a').multiplyScalar(0.3 + day * 0.9);
      if (day < 0.3) hemi.current.color.lerp(c('#7f9ac4'), 0.75 * (1 - day / 0.3));
    }
    fog.color.copy(t.h).lerp(c('#dfe7f2'), flash * 0.4);
    const far = (quality === 2 ? 320 : quality === 1 ? 262 : 196) * (1 - w.fog * 0.72) * (1 - w.rain * 0.28);
    fog.far = far; fog.near = (18 + day * 20) * (1 - w.fog * 0.85);
    env.uFog.value.set(fog.near, far);
    dome.current?.position.set(ex, ey, ez);

    // Warm light from the two nearest fires. A fixed number of lamps avoids recompiling every shader when one is lit.
    const lit = s.structures.filter((f) => f.kind === 'fire' && f.lit).map((f) => ({ f, d: Math.hypot(f.x - ex, f.z - ez) })).sort((a, b) => a.d - b.d);
    lamps.forEach((r, i) => {
      const lamp = r.current; if (!lamp) return;
      const f = lit[i];
      if (!f || f.d > 90) { lamp.intensity = 0; return; }
      const tt = wind.uTime.value, flick = 0.86 + Math.sin(tt * 11 + i) * 0.07 + Math.sin(tt * 23.7) * 0.05 + Math.sin(tt * 5.1) * 0.04;
      lamp.intensity = 46 * flick; lamp.position.set(f.f.x + Math.sin(tt * 9) * 0.03, view.groundY(f.f.x, f.f.z) + 0.75, f.f.z);
    });

    const rm = rain.current;
    if (rm) {
      const count = buildingAt(ex, ez) ? 0 : Math.floor(w.rain * MAXR * (quality === 0 ? 0.5 : 1));
      rm.visible = count > 0; rm.count = Math.max(1, count);
      const slant = w.wind * 0.3;
      t.q.setFromEuler(t.e.set(0, 0, slant));
      for (let i = 0; i < count; i++) {
        const d = drops[i];
        d.y -= d.v * dt;
        if (d.y < -2.5) { d.y += 14; d.x = (Math.random() - 0.5) * 30; d.z = (Math.random() - 0.5) * 30; }
        rm.setMatrixAt(i, t.m.compose(t.p.set(ex + d.x - d.y * slant, ey + d.y, ez + d.z), t.q, t.s));
      }
      rm.instanceMatrix.needsUpdate = true;
    }
  });

  const size = quality === 2 ? 2048 : 1024, ext = quality === 2 ? 48 : 38;
  return (
    <group>
      <mesh ref={dome} material={skyMat} renderOrder={-10} frustumCulled={false}><sphereGeometry args={[10, 32, 20]} /></mesh>
      <hemisphereLight ref={hemi} args={['#c7dbe6', '#3b3326', 1]} />
      <directionalLight key={size} ref={sun} castShadow={quality > 0} shadow-mapSize={[size, size]}
        shadow-camera-left={-ext} shadow-camera-right={ext} shadow-camera-top={ext} shadow-camera-bottom={-ext}
        shadow-camera-near={10} shadow-camera-far={260} shadow-bias={-0.0012} shadow-normalBias={0.11} />
      {lamps.map((r, i) => <pointLight key={i} ref={r} color="#ff9040" distance={22} decay={2} intensity={0} />)}
      <instancedMesh ref={rain} args={[undefined, undefined, MAXR]} visible={false} frustumCulled={false}>
        <boxGeometry args={[0.008, 0.55, 0.008]} />
        <meshBasicMaterial color="#c6d3da" transparent opacity={0.32} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}
