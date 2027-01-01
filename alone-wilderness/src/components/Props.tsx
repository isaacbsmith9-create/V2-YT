import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame, Structure } from '../game/store';
import { getHeight, POIS, Poi, LAKE } from '../game/world';
import { ghostSpot } from '../game/actions';
import { mat } from './assets';
import { P } from '../game/player';
import { WATER_Y } from '../game/constants';

const stone = new THREE.MeshStandardMaterial({ color: '#6f6a62', roughness: 0.95, flatShading: true });
const wood = new THREE.MeshStandardMaterial({ color: '#6b4d31', roughness: 0.9 });
const darkWood = new THREE.MeshStandardMaterial({ color: '#4a3322', roughness: 0.9 });
const cloth = new THREE.MeshStandardMaterial({ color: '#8a9370', roughness: 0.95, side: THREE.DoubleSide });
const roofMat = new THREE.MeshStandardMaterial({ color: '#3d3a33', roughness: 0.9 });
const tarp = new THREE.MeshStandardMaterial({ color: '#b46a3a', roughness: 0.9, side: THREE.DoubleSide });
const flame = new THREE.MeshStandardMaterial({ color: '#ff8a2a', emissive: '#ff5a10', emissiveIntensity: 1.8, transparent: true, opacity: 0.9 });
const cord = new THREE.MeshStandardMaterial({ color: '#c9b99e', roughness: 0.9 });
const metal = new THREE.MeshStandardMaterial({ color: '#5b5f63', roughness: 0.5, metalness: 0.6 });

function Fire({ s }: { s: Structure }) {
  const flameRef = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame((st) => {
    const t = st.clock.elapsedTime;
    const f = 0.85 + Math.sin(t * 11 + s.id) * 0.08 + Math.sin(t * 23) * 0.05;
    if (flameRef.current) flameRef.current.scale.set(f, f * 1.2, f);
    if (light.current) light.current.intensity = s.lit ? 2.2 * f : 0;
  });
  const stones = useMemo(() => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    return [Math.cos(a) * 0.6, 0.08, Math.sin(a) * 0.6] as [number, number, number];
  }), []);
  return (
    <group position={[s.x, getHeight(s.x, s.z), s.z]}>
      {stones.map((p, i) => (
        <mesh key={i} position={p} material={stone} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.16, 0]} />
        </mesh>
      ))}
      <mesh position={[0, 0.08, 0]} rotation={[0, 0.5, Math.PI / 2]} material={darkWood} castShadow>
        <cylinderGeometry args={[0.05, 0.05, 0.7, 6]} />
      </mesh>
      <mesh position={[0, 0.1, 0]} rotation={[0, -0.6, Math.PI / 2]} material={darkWood} castShadow>
        <cylinderGeometry args={[0.05, 0.05, 0.7, 6]} />
      </mesh>
      {s.lit && (
        <>
          <mesh ref={flameRef} position={[0, 0.35, 0]} material={flame}>
            <coneGeometry args={[0.2, 0.55, 7]} />
          </mesh>
          <mesh position={[0, 0.2, 0]} material={flame} scale={[1.3, 0.8, 1.3]}>
            <sphereGeometry args={[0.18, 7, 5]} />
          </mesh>
        </>
      )}
      <pointLight ref={light} position={[0, 0.8, 0]} color="#ff9a4a" distance={11} decay={2} intensity={0} />
    </group>
  );
}

function LeanTo({ s }: { s: Structure }) {
  return (
    <group position={[s.x, getHeight(s.x, s.z), s.z]} rotation={[0, s.rot, 0]}>
      <mesh position={[0, 1.0, -1.0]} rotation={[0.6, 0, 0]} material={cloth} castShadow>
        <boxGeometry args={[2.4, 0.08, 2.4]} />
      </mesh>
      {[-1.1, 1.1].map((x) => (
        <mesh key={x} position={[x, 0.9, -1.9]} material={wood} castShadow>
          <cylinderGeometry args={[0.05, 0.06, 2, 6]} />
        </mesh>
      ))}
      <mesh position={[0, 0.6, -2.0]} material={darkWood} castShadow>
        <boxGeometry args={[2.3, 1.1, 0.1]} />
      </mesh>
      <mesh position={[0, 0.05, -1]} material={darkWood}>
        <boxGeometry args={[2.3, 0.05, 2.6]} />
      </mesh>
    </group>
  );
}

function Cache({ s }: { s: Structure }) {
  return (
    <group position={[s.x, getHeight(s.x, s.z), s.z]} rotation={[0, s.rot, 0]}>
      {[[-0.5, -0.3], [0.5, -0.3], [-0.5, 0.3], [0.5, 0.3]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.3, z]} material={wood} castShadow>
          <cylinderGeometry args={[0.05, 0.05, 0.6, 6]} />
        </mesh>
      ))}
      <mesh position={[0, 0.65, 0]} material={wood} castShadow>
        <boxGeometry args={[1.3, 0.5, 0.9]} />
      </mesh>
      <mesh position={[0, 0.92, 0]} material={darkWood} castShadow>
        <boxGeometry args={[1.4, 0.08, 1.0]} />
      </mesh>
    </group>
  );
}

function Snare({ s }: { s: Structure }) {
  return (
    <group position={[s.x, getHeight(s.x, s.z), s.z]}>
      <mesh position={[0, 0.25, 0]} material={wood} castShadow>
        <cylinderGeometry args={[0.03, 0.03, 0.5, 5]} />
      </mesh>
      <mesh position={[0, 0.45, 0]} rotation={[Math.PI / 2, 0, 0]} material={cord}>
        <torusGeometry args={[0.2, 0.012, 4, 10]} />
      </mesh>
    </group>
  );
}

function Pois() {
  return (
    <group>
      {POIS.map((p) => <PoiModel key={p.id} p={p} />)}
    </group>
  );
}

function PoiModel({ p }: { p: Poi }) {
  const y = getHeight(p.x, p.z);
  if (p.kind === 'cabin') {
    return (
      <group position={[p.x, y, p.z]} rotation={[0, 0.4, 0]}>
        <mesh position={[0, 1.6, 0]} castShadow receiveShadow material={wood}><boxGeometry args={[6, 3.2, 5]} /></mesh>
        <mesh position={[-1.9, 2.9, 0]} rotation={[0, 0, 0.55]} material={roofMat} castShadow><boxGeometry args={[3.6, 0.2, 5.6]} /></mesh>
        <mesh position={[1.9, 2.9, 0]} rotation={[0, 0, -0.55]} material={roofMat} castShadow><boxGeometry args={[3.6, 0.2, 5.6]} /></mesh>
        <mesh position={[2.0, 3.8, -1.2]} material={stone} castShadow><boxGeometry args={[0.8, 2.6, 0.8]} /></mesh>
        <mesh position={[0, 1.1, 2.52]} material={darkWood}><boxGeometry args={[0.9, 2.0, 0.1]} /></mesh>
        <mesh position={[-3.02, 1.8, 0]} material={darkWood}><boxGeometry args={[0.1, 0.8, 1.2]} /></mesh>
      </group>
    );
  }
  if (p.kind === 'station') {
    return (
      <group position={[p.x, y, p.z]} rotation={[0, -0.3, 0]}>
        <mesh position={[0, 1.6, 0]} castShadow material={new THREE.MeshStandardMaterial({ color: '#8b8b7a', roughness: 0.8 })}><boxGeometry args={[8, 3.2, 5]} /></mesh>
        <mesh position={[0, 3.6, 0]} castShadow material={roofMat}><boxGeometry args={[8.4, 0.3, 5.4]} /></mesh>
        <mesh position={[2.4, 6, 1.5]} material={metal}><cylinderGeometry args={[0.04, 0.05, 5, 6]} /></mesh>
        <mesh position={[-2.6, 4.5, -1.5]} rotation={[0.9, 0.4, 0]} material={metal}><sphereGeometry args={[1.2, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      </group>
    );
  }
  if (p.kind === 'logging') {
    return (
      <group position={[p.x, y, p.z]}>
        {Array.from({ length: 9 }, (_, i) => {
          const a = i * 2.3, r = 6 + (i % 3) * 3;
          return <mesh key={i} position={[Math.cos(a) * r, 0.25, Math.sin(a) * r]} material={wood} castShadow><cylinderGeometry args={[0.6, 0.7, 0.5, 8]} /></mesh>;
        })}
        <mesh position={[0, 0.7, 0]} material={metal} castShadow><boxGeometry args={[1.6, 1.2, 1.2]} /></mesh>
        <mesh position={[1.6, 2.2, 0]} rotation={[0, 0, 0.2]} material={metal}><cylinderGeometry args={[0.03, 0.03, 4, 5]} /></mesh>
      </group>
    );
  }
  if (p.kind === 'dock') {
    return (
      <group>
        {Array.from({ length: 7 }, (_, i) => (
          <mesh key={i} position={[p.x - 8 + i * 2.4 - 6, 0.55, p.z]} material={wood} castShadow receiveShadow>
            <boxGeometry args={[1.2, 0.12, 3]} />
          </mesh>
        ))}
        {[-8, 8].map((x) => <mesh key={x} position={[p.x + x - 4, 0.15, p.z]} material={darkWood}><cylinderGeometry args={[0.1, 0.12, 2, 6]} /></mesh>)}
      </group>
    );
  }
  if (p.kind === 'cave') {
    return (
      <group position={[p.x, y, p.z]} rotation={[0, 1.1, 0]}>
        {[-2, 2].map((x) => (
          <mesh key={x} position={[x, 1.6, 0]} material={stone} castShadow><dodecahedronGeometry args={[1.6, 0]} /></mesh>
        ))}
        <mesh position={[0, 2.6, 0]} material={stone} castShadow><dodecahedronGeometry args={[2.6, 0]} /></mesh>
        <mesh position={[0, 1.3, -1.6]} material={new THREE.MeshBasicMaterial({ color: '#05060a' })}><circleGeometry args={[1.2, 10]} /></mesh>
      </group>
    );
  }
  if (p.kind === 'wreck') {
    return (
      <group position={[p.x, y, p.z]} rotation={[0, 0.9, 0]}>
        <mesh position={[0, 0.9, 0]} rotation={[0.3, 0, 0]} material={tarp} castShadow><boxGeometry args={[3, 0.05, 2.2]} /></mesh>
        <mesh position={[-1.5, 0.7, 0.4]} rotation={[0, 0, 0.5]} material={tarp} castShadow><boxGeometry args={[2, 0.05, 2.2]} /></mesh>
        <mesh position={[2.0, 0.3, 1.2]} material={new THREE.MeshStandardMaterial({ color: '#3b4a3a' })} castShadow><boxGeometry args={[0.8, 0.6, 0.6]} /></mesh>
        <mesh position={[2.4, 0.3, -0.6]} material={new THREE.MeshStandardMaterial({ color: '#2c3b55' })} castShadow><boxGeometry args={[0.7, 0.6, 0.6]} /></mesh>
        <mesh position={[-1.0, 0.1, -2]} material={new THREE.MeshStandardMaterial({ color: '#d8c44a' })} castShadow><boxGeometry args={[1.8, 0.12, 0.7]} /></mesh>
      </group>
    );
  }
  if (p.kind === 'cairn') {
    return (
      <group position={[p.x, y, p.z]}>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} position={[0, 0.25 + i * 0.32, 0]} material={stone} castShadow>
            <dodecahedronGeometry args={[0.45 - i * 0.07, 0]} />
          </mesh>
        ))}
      </group>
    );
  }
  if (p.kind === 'spring') {
    return (
      <group position={[p.x, WATER_Y + 0.05, p.z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[3.2, 20]} />
          <meshPhysicalMaterial color="#5f9aa4" roughness={0.05} clearcoat={1} transparent opacity={0.9} />
        </mesh>
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return <mesh key={i} position={[Math.cos(a) * 3.4, 0.2, Math.sin(a) * 3.4]} material={stone}><dodecahedronGeometry args={[0.35, 0]} /></mesh>;
        })}
      </group>
    );
  }
  return null;
}

export function Structures() {
  const list = useGame((s) => s.structures);
  return (
    <group>
      {list.map((s) => {
        if (s.kind === 'fire') return <Fire key={s.id} s={s} />;
        if (s.kind === 'leanto') return <LeanTo key={s.id} s={s} />;
        if (s.kind === 'cache') return <Cache key={s.id} s={s} />;
        return <Snare key={s.id} s={s} />;
      })}
      <Pois />
    </group>
  );
}

export function BuildGhost() {
  const plan = useGame((s) => s.buildPlan);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m || !plan) return;
    const g = ghostSpot();
    m.position.set(g.x, getHeight(g.x, g.z) + 0.4, g.z);
    m.rotation.y = P.yaw;
    const mt = m.material as THREE.MeshBasicMaterial;
    mt.color.set(g.ok ? '#8fd18a' : '#d87a6a');
  });
  if (!plan) return null;
  return (
    <mesh ref={ref} material={new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false })}>
      <boxGeometry args={[2.4, 1.2, 2.4]} />
    </mesh>
  );
}

export function Lake() { return null; }
