import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { WEATHER } from '../game/weather';
import { lightning } from '../game/sim';
import { P } from '../game/player';
import { cloudTexture } from './assets';
import { radiusFor } from './Terrain';
import { clamp, mulberry } from '../game/rng';

const tmpV = new THREE.Vector3();
const DAY_FOG = new THREE.Color('#b8c8cc');
const DUSK_FOG = new THREE.Color('#c9aa8c');
const NIGHT_FOG = new THREE.Color('#1a2430');
const RAIN_FOG = new THREE.Color('#aab2b2');
const SUN_WARM = new THREE.Color('#ffd7a0');
const SUN_WHITE = new THREE.Color('#fff4e2');
const MOON = new THREE.Color('#9fb6d8');

export function Atmosphere() {
  const { scene, gl } = useThree();
  const skyRef = useRef<THREE.Mesh>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const clouds = useRef<THREE.Mesh>(null);
  const stars = useRef<THREE.Points>(null);
  const rain = useRef<THREE.InstancedMesh>(null);
  const cloudTex = cloudTexture();
  const quality = useGame((s) => s.settings.quality);
  const fogRef = useRef<THREE.Fog | null>(null);

  useMemo(() => {
    gl.shadowMap.enabled = quality > 0;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    const f = new THREE.Fog(DAY_FOG.getHex(), 60, 300);
    scene.fog = f;
    fogRef.current = f;
  }, [gl, scene, quality]);

  const starGeo = useMemo(() => {
    const r = mulberry(2024);
    const pos = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.95 + 0.05) * 0.99;
      const rad = 700;
      pos[i * 3] = rad * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = rad * Math.cos(ph);
      pos[i * 3 + 2] = rad * Math.sin(ph) * Math.sin(th);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  const rainCount = 1400;
  const rainState = useMemo(() => {
    const r = mulberry(99);
    return Array.from({ length: rainCount }, () => ({ x: (r() - 0.5) * 36, y: r() * 16, z: (r() - 0.5) * 36, v: 14 + r() * 6 }));
  }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((_, dt) => {
    const s = useGame.getState();
    const hour = s.hour;
    const w = s.weather;
    const target = WEATHER[w.kind];
    const elev = Math.sin(((hour - 6) / 12) * Math.PI); // -1..1, 0 at 6:00 and 18:00
    const dayness = clamp(elev * 1.6 + 0.15, 0, 1);
    const dusk = clamp(1 - Math.abs(elev) * 2.5, 0, 1) * (hour > 12 ? 1 : 1);
    const sunY = elev > 0 ? Math.max(0.22, elev) : elev * 0.8 - 0.05;
    const sunDir = new THREE.Vector3(Math.cos(((hour - 6) / 12) * Math.PI) * 0.8, sunY, 0.5).normalize();
    const lightning_t = lightning.t;
    lightning.t = Math.max(0, lightning.t - dt * 2.4);

    // Sky
    const sky = skyRef.current as unknown as { material: THREE.ShaderMaterial } | null;
    if (sky?.material?.uniforms) {
      const u = sky.material.uniforms;
      u.sunPosition.value.copy(sunDir.clone().multiplyScalar(400000));
      u.turbidity.value = 2 + w.cloud * 9 + w.fog * 6;
      u.rayleigh.value = clamp(2.2 - w.cloud * 1.6 - w.rain * 0.8, 0.2, 3);
      u.mieCoefficient.value = 0.005 + w.fog * 0.05 + w.cloud * 0.01;
    }

    // Sun light
    const l = sun.current;
    if (l) {
      const sunI = clamp(elev * 1.25, 0, 1) * 3.4 * (1 - w.cloud * 0.55) * (1 - target.dark * 0.4);
      l.intensity = sunI + (elev <= 0 ? 0.5 : 0);
      l.color.copy(SUN_WHITE).lerp(SUN_WARM, clamp(dusk * 1.2, 0, 1)).lerp(MOON, elev < 0 ? 0.7 : 0);
      l.position.set(P.x + sunDir.x * 120, Math.max(30, sunDir.y * 120 + 60), P.z + sunDir.z * 120);
      l.target.position.set(P.x, 0, P.z);
      l.target.updateMatrixWorld();
    }
    if (hemi.current) {
      hemi.current.intensity = 0.75 + dayness * 0.8 + lightning_t * 1.4;
      hemi.current.color.set(elev > 0 ? '#c7dbe6' : '#5b7096');
      hemi.current.groundColor.set('#3b3326');
    }

    // Fog follows time and weather
    const fog = fogRef.current;
    if (fog) {
      const base = new THREE.Color().copy(NIGHT_FOG).lerp(DAY_FOG, dayness).lerp(DUSK_FOG, dusk * 0.45);
      base.lerp(new THREE.Color('#2b3a4c'), 0.35 * (1 - dayness));
      base.lerp(RAIN_FOG, w.rain * 0.45 + w.cloud * 0.1);
      base.lerp(new THREE.Color('#d9dde0'), w.fog * 0.75);
      base.lerp(new THREE.Color('#e7eef3'), lightning_t * 0.3);
      fog.color.copy(base);
      const far = (quality === 2 ? 340 : quality === 1 ? 300 : 240) * (1 - w.fog * 0.65) * (1 - w.rain * 0.12);
      fog.far = far;
      fog.near = 30 * (1 - w.fog * 0.7);
    }
    scene.background = null;

    // Clouds
    const cm = clouds.current;
    if (cm) {
      const m = cm.material as THREE.MeshBasicMaterial;
      m.opacity = clamp(0.2 + w.cloud * 0.7, 0, 0.95);
      m.color.copy(new THREE.Color('#ffffff').lerp(new THREE.Color('#5d6468'), w.cloud * 0.6 * (1 - dayness * 0.3)));
      cloudTex.offset.x += dt * 0.004 * (1 + w.wind * 3);
      cloudTex.offset.y += dt * 0.002;
      cm.position.set(P.x, 140, P.z);
    }

    // Stars
    const st = stars.current;
    if (st) {
      const m = st.material as THREE.PointsMaterial;
      m.opacity = clamp((1 - dayness) * (1 - w.cloud) * 1.2, 0, 0.95);
      st.position.set(P.x, 0, P.z);
      st.rotation.y += dt * 0.004;
    }

    // Rain
    const rm = rain.current;
    if (rm) {
      const count = Math.floor(w.rain * rainCount);
      rm.visible = count > 0;
      rm.count = Math.max(1, count);
      const wx = w.wind * 4;
      for (let i = 0; i < count; i++) {
        const d = rainState[i];
        d.y -= d.v * dt;
        if (d.y < -0.5) { d.y += 16; d.x = (Math.random() - 0.5) * 36; d.z = (Math.random() - 0.5) * 36; }
        dummy.position.set(P.x + d.x + d.y * wx * 0.1, P.y - 1.5 + d.y, P.z + d.z);
        dummy.rotation.set(0, 0, -wx * 0.04);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rm.setMatrixAt(i, dummy.matrix);
      }
      rm.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <Sky ref={skyRef as never} distance={450000} sunPosition={[0, 1, 0]} inclination={0} azimuth={0.25} turbidity={2.5} rayleigh={1.6} mieCoefficient={0.006} mieDirectionalG={0.8} />
      <ambientLight intensity={0.08} />
      <hemisphereLight ref={hemi} args={['#c7dbe6', '#3b3326', 0.8]} />
      <directionalLight
        ref={sun}
        castShadow={quality > 0}
        intensity={2}
        shadow-mapSize={[quality === 2 ? 2048 : 1024, quality === 2 ? 2048 : 1024]}
        shadow-camera-left={-55} shadow-camera-right={55}
        shadow-camera-top={55} shadow-camera-bottom={-55}
        shadow-camera-near={5} shadow-camera-far={320}
        shadow-bias={-0.0006} shadow-normalBias={0.04}
      />
      <mesh ref={clouds} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1} frustumCulled={false}>
        <planeGeometry args={[2400, 2400]} />
        <meshBasicMaterial map={cloudTex} transparent depthWrite={false} fog={false} opacity={0.3} />
      </mesh>
      <points ref={stars} geometry={starGeo}>
        <pointsMaterial color="#e8eefc" size={2.2} sizeAttenuation={false} transparent depthWrite={false} opacity={0} fog={false} />
      </points>
      <instancedMesh ref={rain} args={[undefined, undefined, rainCount]} visible={false} frustumCulled={false}>
        <boxGeometry args={[0.012, 0.6, 0.012]} />
        <meshBasicMaterial color="#c6d3da" transparent opacity={0.4} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}
