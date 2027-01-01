import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeParts, windify } from './assets';
import { animals, SPECIES, Species, tracks } from '../game/wildlife';
import { useGame, Carcass } from '../game/store';
import { getHeight } from '../game/world';
import { skillLevel } from '../game/items';
import { mulberry } from '../game/rng';

type P3 = [number, number, number];

function animalGeometry(sp: Species): THREE.BufferGeometry {
  const d = SPECIES[sp];
  const [L, H, W] = d.body;
  const c = d.color;
  const dark = new THREE.Color(c).multiplyScalar(0.62).getHex();
  const light = new THREE.Color(c).lerp(new THREE.Color('#e8e2d0'), 0.5).getHex();
  const parts: { geo: THREE.BufferGeometry; color: number; pos?: P3; rot?: P3; scale?: P3 }[] = [];
  const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
  const sph = (r: number) => new THREE.SphereGeometry(r, 8, 6);
  const cyl = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 6);
  switch (sp) {
    case 'deer':
    case 'elk': {
      const big = sp === 'elk' ? 1.1 : 1;
      parts.push({ geo: box(W, H * 0.45, L * 0.75), color: c, pos: [0, H * 0.62, 0] });
      parts.push({ geo: box(W * 0.9, H * 0.5, L * 0.3), color: c, pos: [0, H * 0.7, L * 0.38] });
      parts.push({ geo: box(W * 0.3, H * 0.5, 0.18 * big), color: c, pos: [0, H * 0.98, L * 0.52], rot: [-0.45, 0, 0] });
      parts.push({ geo: box(0.24 * big, 0.26 * big, 0.36 * big), color: dark, pos: [0, H * 1.1, L * 0.6] });
      parts.push({ geo: box(0.1, 0.12, 0.12), color: light, pos: [0, H * 0.72, -L * 0.5] });
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push({ geo: box(0.1 * big, H * 0.62, 0.1 * big), color: dark, pos: [x * W * 0.32, H * 0.31, z * L * 0.3] });
      if (sp === 'elk') for (const s of [-1, 1]) parts.push({ geo: box(0.05, 0.5, 0.05), color: 0x5b4a3a, pos: [s * 0.1, H * 1.4, L * 0.58], rot: [0, 0, s * 0.5] });
      break;
    }
    case 'bear':
      parts.push({ geo: sph(1), color: c, pos: [0, H * 0.58, 0], scale: [W * 0.9, H * 0.55, L * 0.5] });
      parts.push({ geo: sph(0.3), color: dark, pos: [0, H * 0.85, L * 0.46], scale: [0.9, 0.9, 1.0] });
      for (const s of [-1, 1]) parts.push({ geo: sph(0.1), color: dark, pos: [s * 0.18, H * 1.0, L * 0.4] });
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push({ geo: cyl(0.15, H * 0.42), color: dark, pos: [x * W * 0.4, H * 0.21, z * L * 0.3] });
      break;
    case 'wolf':
      parts.push({ geo: box(W * 0.75, H * 0.42, L * 0.7), color: c, pos: [0, H * 0.62, 0] });
      parts.push({ geo: box(W * 0.6, H * 0.35, L * 0.3), color: c, pos: [0, H * 0.7, L * 0.38] });
      parts.push({ geo: box(W * 0.5, H * 0.35, L * 0.25), color: dark, pos: [0, H * 0.88, L * 0.56] });
      parts.push({ geo: box(W * 0.4, H * 0.3, 0.45 * L * 0.5), color: dark, pos: [0, H * 0.83, L * 0.75] });
      for (const s of [-1, 1]) parts.push({ geo: box(0.08, 0.16, 0.08), color: dark, pos: [s * 0.12, H * 1.12, L * 0.42] });
      parts.push({ geo: cyl(0.06, L * 0.7), color: c, pos: [0, H * 0.7, -L * 0.6], rot: [0.6, 0, 0] });
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push({ geo: box(0.1, H * 0.62, 0.1), color: dark, pos: [x * W * 0.3, H * 0.31, z * L * 0.3] });
      break;
    case 'rabbit':
      parts.push({ geo: sph(1), color: c, pos: [0, H * 0.55, 0], scale: [W, H * 0.6, L * 0.6] });
      parts.push({ geo: sph(0.55), color: c, pos: [0, H * 0.9, L * 0.42], scale: [W, H * 0.9, L * 0.4] });
      for (const s of [-1, 1]) parts.push({ geo: box(0.06, H * 0.9, 0.05), color: c, pos: [s * W * 0.25, H * 1.25, L * 0.4], rot: [0, 0, s * 0.15] });
      parts.push({ geo: sph(0.12), color: light, pos: [0, H * 0.45, -L * 0.6] });
      break;
    case 'grouse':
      parts.push({ geo: sph(1), color: c, pos: [0, H * 0.6, 0], scale: [W, H * 0.55, L * 0.7] });
      parts.push({ geo: sph(0.5), color: dark, pos: [0, H * 1.0, L * 0.45] });
      parts.push({ geo: box(0.12, 0.02, 0.2), color: dark, pos: [0, H * 0.7, -L * 0.6], rot: [-0.3, 0, 0] });
      break;
  }
  return mergeParts(parts);
}

const animalGeos = new Map<Species, THREE.BufferGeometry>();
function geoFor(sp: Species) {
  let g = animalGeos.get(sp);
  if (!g) { g = animalGeometry(sp); animalGeos.set(sp, g); }
  return g;
}

const SLOTS = 72;

export function Creatures() {
  const groups = useRef<(THREE.Mesh | null)[]>([]);
  const trackRef = useRef<THREE.InstancedMesh>(null);
  const mats = useMemo(() => {
    const m: Partial<Record<Species, THREE.Material>> = {};
    for (const k of Object.keys(SPECIES) as Species[]) {
      m[k] = windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), k === 'grouse' ? 0.02 : 0.005);
    }
    return m as Record<Species, THREE.Material>;
  }, []);
  const trackMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#2a2218', transparent: true, opacity: 0.55, depthWrite: false }), []);
  const trackGeo = useMemo(() => {
    const g = new THREE.CircleGeometry(0.18, 7);
    g.rotateX(-Math.PI / 2);
    g.scale(1, 1, 1.4);
    return g;
  }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const trackRand = useMemo(() => mulberry(3), []);

  useFrame((st, dt) => {
    const s = useGame.getState();
    const playing = s.screen === 'playing';
    for (let i = 0; i < SLOTS; i++) {
      const m = groups.current[i];
      if (!m) continue;
      const a = animals[i];
      if (!a || a.state === 'dead' && a.timer <= 0) { m.visible = false; continue; }
      if (m.userData.sp !== a.sp) { m.geometry = geoFor(a.sp); m.material = mats[a.sp]; m.userData.sp = a.sp; }
      m.visible = true;
      const bob = a.state === 'walk' || a.state === 'flee' || a.state === 'charge' || a.state === 'stalk' ? Math.abs(Math.sin(a.bob)) * 0.08 : 0;
      m.position.set(a.x, a.y + (a.sp === 'grouse' ? a.flyY : 0) + bob, a.z);
      m.rotation.set(a.state === 'dead' ? Math.PI / 2 : 0, a.hd, 0);
      m.scale.setScalar(a.state === 'dead' ? 1 : 1);
    }
    // Tracks
    const tm = trackRef.current;
    if (tm) {
      const visible = skillLevel(s.skills.tracking) >= 1 && playing;
      for (let i = 0; i < 260; i++) {
        const t = tracks[i];
        if (t && visible) {
          dummy.position.set(t.x, getHeight(t.x, t.z) + 0.03, t.z);
          dummy.rotation.set(0, t.hd, 0);
          const alpha = Math.min(1, t.life / 30);
          dummy.scale.setScalar(0.9 * alpha + 0.1);
        } else {
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0.0001);
        }
        dummy.updateMatrix();
        tm.setMatrixAt(i, dummy.matrix);
      }
      tm.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {Array.from({ length: SLOTS }, (_, i) => (
        <mesh key={i} ref={(el) => { groups.current[i] = el; }} visible={false} castShadow>
          <primitive object={geoFor('deer')} attach="geometry" />
          <primitive object={mats.deer} attach="material" />
        </mesh>
      ))}
      <instancedMesh ref={trackRef} args={[trackGeo, trackMat, 260]} frustumCulled={false} />
      <Carcasses />
    </group>
  );
}

function Carcasses() {
  const list = useGame((s) => s.carcasses);
  return (
    <group>
      {list.map((c: Carcass) => (
        <mesh key={c.id} position={[c.x, getHeight(c.x, c.z) + 0.25, c.z]} rotation={[0, 0.4, Math.PI / 2]} castShadow>
          <primitive object={geoFor(c.sp as Species)} attach="geometry" />
          <meshStandardMaterial vertexColors roughness={0.9} color={'#ffffff'} />
        </mesh>
      ))}
    </group>
  );
}
