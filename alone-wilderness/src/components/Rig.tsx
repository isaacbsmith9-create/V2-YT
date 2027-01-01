import { useEffect, useMemo, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { tick } from '../game/sim';
import { P } from '../game/player';
import { wind } from './assets';
import { ITEMS } from '../game/items';

const metal = new THREE.MeshStandardMaterial({ color: '#9aa0a4', roughness: 0.35, metalness: 0.7 });
const wood = new THREE.MeshStandardMaterial({ color: '#7a5a3a', roughness: 0.8 });
const sleeve = new THREE.MeshStandardMaterial({ color: '#4d5a44', roughness: 0.9 });
const skin = new THREE.MeshStandardMaterial({ color: '#c49a7a', roughness: 0.8 });
const fiber = new THREE.MeshBasicMaterial({ color: '#d8d2bd' });

/** The first-person arm and held item. */
function HeldModel() {
  const held = useGame((s) => s.held);
  const group = useRef<THREE.Group>(null);
  useFrame((st) => {
    const g = group.current;
    if (!g) return;
    const t = st.clock.elapsedTime;
    const bob = P.moving * 0.012 * Math.sin(t * 9);
    const sprint = P.sprint ? 0.08 : 0;
    g.position.set(0.24, -0.24 + bob - sprint, -0.42);
    g.rotation.set(-0.08 - sprint, -0.1, 0.05 + Math.sin(t * 9) * P.moving * 0.01);
  });
  return (
    <group ref={group} position={[0.24, -0.24, -0.42]} scale={[0.8, 0.8, 0.8]}>
      <mesh position={[0.1, -0.1, 0.24]} rotation={[-0.35, 0, 0]} material={sleeve}><boxGeometry args={[0.095, 0.095, 0.36]} /></mesh>
      <mesh position={[-0.01, -0.05, -0.04]} material={skin}><boxGeometry args={[0.075, 0.075, 0.09]} /></mesh>
      {held === 'knife' && (
        <group position={[-0.02, -0.02, -0.2]}>
          <mesh material={metal} position={[0, 0.01, -0.1]}><boxGeometry args={[0.028, 0.02, 0.14]} /></mesh>
          <mesh material={wood} position={[0, 0.01, 0.0]}><boxGeometry args={[0.035, 0.035, 0.1]} /></mesh>
        </group>
      )}
      {held === 'hatchet' && (
        <group position={[-0.02, 0.0, -0.3]} rotation={[0.2, 0, 0]}>
          <mesh material={wood}><cylinderGeometry args={[0.018, 0.02, 0.6, 6]} /></mesh>
          <mesh material={metal} position={[0, 0.25, -0.05]}><boxGeometry args={[0.08, 0.14, 0.03]} /></mesh>
        </group>
      )}
      {held === 'spear' && (
        <group position={[-0.02, 0.02, -0.7]} rotation={[0.05, 0, 0]}>
          <mesh material={wood}><cylinderGeometry args={[0.016, 0.018, 1.9, 6]} /></mesh>
          <mesh material={metal} position={[0, 0, -1.0]}><coneGeometry args={[0.03, 0.18, 6]} /></mesh>
        </group>
      )}
      {held === 'fishing_rod' && (
        <group position={[-0.02, 0.05, -0.4]} rotation={[0.3, 0.1, 0.2]}>
          <mesh material={wood}><cylinderGeometry args={[0.01, 0.018, 1.4, 5]} /></mesh>
          <mesh material={fiber} position={[0, -0.5, -0.9]}><boxGeometry args={[0.004, 1.1, 0.004]} /></mesh>
        </group>
      )}
      {held === 'striker' && (
        <mesh position={[-0.02, -0.01, -0.22]} material={metal}><boxGeometry args={[0.07, 0.03, 0.05]} /></mesh>
      )}
    </group>
  );
}

export function Rig() {
  const { camera, scene } = useThree();
  const fpsAcc = useRef({ n: 0, t: 0 });
  const spot = useMemo(() => new THREE.SpotLight('#fff0d4', 0, 45, 0.5, 0.6, 1.4), []);
  const spotTarget = useMemo(() => new THREE.Object3D(), []);
  const portalTarget = useRef<THREE.Group>(new THREE.Group());

  useEffect(() => {
    if (!scene.children.includes(camera)) scene.add(camera);
    camera.add(portalTarget.current);
    camera.add(spot);
    camera.add(spotTarget);
    spot.target = spotTarget;
    spotTarget.position.set(0, 0, -6);
    spot.position.set(0.1, 0, 0);
    return () => { camera.remove(portalTarget.current); camera.remove(spot); camera.remove(spotTarget); };
  }, [camera, scene, spot, spotTarget]);

  useFrame((_, dt) => {
    const s = useGame.getState();
    const clamped = Math.min(dt, 0.05);
    tick(clamped, true);
    camera.position.set(P.x, P.y, P.z);
    camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
    const fov = s.settings.fov + (P.sprint ? 2.5 : 0);
    const cam = camera as THREE.PerspectiveCamera;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    wind.uTime.value += clamped;
    wind.uWind.value = clamp01(s.weather.wind + s.weather.gust);
    spot.intensity = s.flashlight ? 22 : 0;
    // FPS counter
    fpsAcc.current.n += 1;
    fpsAcc.current.t += dt;
    if (fpsAcc.current.t > 0.5) {
      useGame.setState({ fps: Math.round(fpsAcc.current.n / fpsAcc.current.t) });
      fpsAcc.current = { n: 0, t: 0 };
    }
  });

  return (
    <>
      {createPortal(<HeldModel />, camera)}
    </>
  );
}

function clamp01(v: number) { return Math.max(0, Math.min(1, v)); }
