import { useEffect, useMemo, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { pushMessage, useGame } from '../game/store';
import type { Level } from '../game/store';
import { applySettings } from '../ui/Menus';
import { tick } from '../game/sim';
import { P } from '../game/player';
import { invCount } from '../game/actions';
import { WATER_Y } from '../game/constants';
import { clamp } from '../game/rng';
import { mergeParts, wind } from './assets';
import { view } from './view';
import { renderScale } from './gfx/quality';
import { L, surfaceMaterial } from './gfx/surfaces';

type Part = Parameters<typeof mergeParts>[0][number];
const SKIN = 0x8c6a56, NAIL = 0xa98572, SLEEVE = 0x4b5742, CUFF = 0x39432f, WOOD = 0x8a6540, STEEL = 0x8f969b;

/** A fist closed round the local Y axis. The forearm is separate so it can always lead back to the shoulder. */
function fist(mirror = 1): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 4; i++) {
    const y = 0.033 - i * 0.021, r = [0.031, 0.033, 0.032, 0.028][i];
    parts.push({ geo: new THREE.TorusGeometry(r, 0.0112, 8, 14, 3.7), color: SKIN, pos: [0, y, 0], rot: [Math.PI / 2, 0, mirror > 0 ? 0.9 : Math.PI - 0.9 - 3.7] });
    const a = (mirror > 0 ? 0.9 + 3.7 : Math.PI - 0.9 - 3.7); parts.push({ geo: new THREE.SphereGeometry(0.0112, 8, 6), color: NAIL, pos: [Math.cos(a) * r, y, Math.sin(a) * r] });
  }
  parts.push({ geo: new THREE.SphereGeometry(1, 14, 10), color: SKIN, pos: [0.03 * mirror, -0.002, 0.026], scale: [0.026, 0.049, 0.04], rot: [0, 0.5 * mirror, 0] });
  parts.push({ geo: new THREE.CapsuleGeometry(0.0125, 0.045, 4, 8), color: SKIN, pos: [-0.004 * mirror, 0.05, 0.02], rot: [0.5, 0, 1.15 * mirror] });
  return mergeParts(parts);
}
/** Wrist, cuff and sleeve running along +Z from the grip. */
function forearm() {
  return mergeParts([
    { geo: new THREE.CapsuleGeometry(0.026, 0.07, 5, 12).rotateX(Math.PI / 2), color: SKIN, pos: [0, 0, 0.075], scale: [1.1, 0.85, 1] },
    { geo: new THREE.CylinderGeometry(0.045, 0.04, 0.035, 16).rotateX(Math.PI / 2), color: CUFF, pos: [0, 0, 0.125] },
    { geo: new THREE.CylinderGeometry(0.075, 0.041, 0.6, 16, 1, true).rotateX(Math.PI / 2), color: SLEEVE, pos: [0, 0, 0.43] },
  ]);
}
const Z = new THREE.Vector3(0, 0, 1);
/** Turn the hand round its tool so the palm meets the wrist, given the tool's resting rotation. */
function pose(r: [number, number, number], side: 1 | -1, away: [number, number, number] = [0.3, -0.5, 0.82]) {
  const d = new THREE.Vector3(away[0] * side, away[1], away[2]).normalize().applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)).invert());
  return { arm: new THREE.Quaternion().setFromUnitVectors(Z, d), turn: Math.atan2(d.x, d.z) - Math.atan2(0.03 * side, 0.026), at: new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(0.036) };
}
const cyl = (r0: number, r1: number, h: number, n = 9) => new THREE.CylinderGeometry(r1, r0, h, n);
function bladeGeo(len: number, w: number, t: number) { // single-edged knife blade along +Y
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, len * 0.72); s.quadraticCurveTo(-w / 2, len * 0.94, w / 2, len); s.lineTo(w / 2, 0);
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: t, bevelThickness: t * 0.8, bevelSegments: 1 });
}
function axeGeo() { // head with a flared bit towards -Z
  const s = new THREE.Shape(); s.moveTo(0.045, 0.03); s.lineTo(-0.02, 0.028); s.quadraticCurveTo(-0.07, 0.035, -0.105, 0.062); s.quadraticCurveTo(-0.122, 0, -0.1, -0.06); s.quadraticCurveTo(-0.06, -0.03, -0.02, -0.03); s.lineTo(0.045, -0.03);
  return new THREE.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.006, bevelSegments: 1 }).translate(0, 0, -0.007).rotateY(-Math.PI / 2);
}
const limb = (s: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, s * 0.24, -0.012), new THREE.Vector3(0, s * 0.46, 0.05), new THREE.Vector3(0, s * 0.62, 0.15)]), 16, 0.0125, 7);

const wrap = (color: number, y: number, n: number, r: number): Part[] => Array.from({ length: n }, (_, i) => ({ geo: new THREE.TorusGeometry(r, 0.004, 5, 12), color, pos: [0, y + i * 0.008, 0], rot: [Math.PI / 2, 0, 0] }));
const TOOLS: Record<string, { wood: Part[]; metal: Part[] }> = {
  knife: { wood: [{ geo: cyl(0.014, 0.0155, 0.115), color: 0x5a3d27, pos: [0, -0.005, 0], scale: [0.8, 1, 1.15] }], metal: [{ geo: bladeGeo(0.135, 0.027, 0.0022), color: STEEL, pos: [0, 0.062, 0], rot: [0, Math.PI / 2, 0] }, { geo: new THREE.BoxGeometry(0.02, 0.008, 0.042), color: 0x6c6f70, pos: [0, 0.056, 0] }] },
  hatchet: { wood: [{ geo: cyl(0.0175, 0.014, 0.46), color: WOOD, pos: [0, 0.1, 0], scale: [0.8, 1, 1.15] }, ...wrap(0xa98f5f, 0.27, 5, 0.019)], metal: [{ geo: axeGeo(), color: 0x777d80, pos: [0, 0.31, 0] }] },
  spear: { wood: [{ geo: cyl(0.014, 0.0125, 1.9), color: WOOD, pos: [0, 0.35, 0] }, ...wrap(0xa98f5f, 1.25, 7, 0.0145)], metal: [{ geo: new THREE.OctahedronGeometry(0.05, 0), color: 0x4c4f55, pos: [0, 1.37, 0], scale: [0.25, 1.9, 0.6] }] },
  fishing_rod: { wood: [{ geo: cyl(0.014, 0.0045, 1.75, 7), color: 0x9a7a4c, pos: [0, 0.72, 0] }, ...wrap(0xcfc3a0, 0.07, 6, 0.0135)], metal: [] },
  bow: { wood: [{ geo: limb(1), color: 0x7d5a36 }, { geo: limb(-1), color: 0x7d5a36 }, { geo: cyl(0.017, 0.017, 0.13), color: 0x4b3423 }], metal: [] },
  striker: { wood: [], metal: [{ geo: new THREE.BoxGeometry(0.018, 0.1, 0.012), color: 0x55595c, pos: [0, 0.045, 0] }] },
};
/** Resting grip per tool: position and rotation in camera space. */
const GRIP: Record<string, { p: [number, number, number]; r: [number, number, number] }> = {
  knife: { p: [0.2, -0.2, -0.42], r: [-0.95, 0.22, 0.12] }, hatchet: { p: [0.23, -0.25, -0.45], r: [-0.42, 0.12, 0.14] }, spear: { p: [0.25, -0.21, -0.34], r: [-1.42, 0.09, 0.02] },
  fishing_rod: { p: [0.2, -0.24, -0.42], r: [-0.8, 0.1, 0.1] }, striker: { p: [0.18, -0.2, -0.4], r: [-0.6, 0.3, 0.2] }, bow: { p: [-0.17, -0.13, -0.66], r: [0, 0.1, -0.34] },
};
const rodTip = new THREE.Vector3();

/** The held things move with the camera, so their grain is projected in their own space rather than the world's. */
function gripMaterial(m: THREE.MeshStandardMaterial, layer: number, scale: number, strength: number) { return surfaceMaterial(m, { layer, scale, tint: true, strength, local: true }); }
/** Skin that lets a little light through, and a woven sleeve, told apart by colour. */
function handMaterial() {
  return surfaceMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { layer: L.cloth, scale: 7, tint: true, strength: 0.7, local: true }, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('surfaceAO = S.ao;', `float skin = smoothstep(0.1, 0.25, vColor.r - vColor.b); { float pore = texture2D(uNoise, (vW.xy + vW.z) * 9.0).g, blotch = texture2D(uNoise, (vW.xy + vW.z) * 1.7).r; diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * (0.72 + blotch * 0.34) * mix(vec3(1.0), vec3(1.08, 0.94, 0.9), pore), skin); propN = mix(propN, vec3(pore - 0.5) * 0.22, skin); S.r = mix(S.r, 0.5 + pore * 0.2, skin); } surfaceAO = mix(S.ao, 1.0, skin);`);
  });
}

function Hand({ geo, arm, pose: p, mat }: { geo: THREE.BufferGeometry; arm: THREE.BufferGeometry; pose: ReturnType<typeof pose>; mat: THREE.Material }) {
  return <><mesh geometry={geo} material={mat} rotation={[0, p.turn, 0]} /><mesh geometry={arm} material={mat} position={p.at} quaternion={p.arm} /></>;
}

function Hands() {
  const held = useGame((s) => s.held);
  const g = useRef<THREE.Group>(null), right = useRef<THREE.Group>(null), arrow = useRef<THREE.Group>(null);
  const strings = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const swapT = useRef(1), shown = useRef<string | null>(null), lag = useRef({ yaw: 0, pitch: 0, x: 0, y: 0 });
  const sprintT = useRef(0);
  const res = useMemo(() => ({
    hand: fist(1), left: fist(-1), arm: forearm(),
    poses: Object.fromEntries(Object.entries(GRIP).map(([k, v]) => [k, pose(v.r, k === 'bow' ? -1 : 1)])), draw: pose(GRIP.bow.r, 1, [0.9, -0.5, 0.12]),
    tools: Object.fromEntries(Object.entries(TOOLS).map(([k, t]) => [k, { wood: t.wood.length ? mergeParts(t.wood) : null, metal: t.metal.length ? mergeParts(t.metal) : null }])),
    skin: handMaterial(), wood: gripMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), L.wood, 5, 0.5), metal: gripMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }), L.rock, 6, 0.25),
    cord: new THREE.MeshStandardMaterial({ color: '#d9cfb0', roughness: 0.9 }),
  }), []);
  useFrame((_, dt) => {
    const o = g.current; if (!o) return;
    if (shown.current !== held) { shown.current = held; swapT.current = 0; }
    swapT.current = Math.min(1, swapT.current + dt * 3.4);
    if (!held || !GRIP[held]) { o.visible = false; return; }
    const s = useGame.getState();
    o.visible = s.inGame && !s.dead && s.screen !== 'intro';
    const grip = GRIP[held], walk = motion.phase, m = motion.step * s.settings.motion, breath = Math.sin(wind.uTime.value * 1.5) * 0.003;
    const e = 1 - Math.pow(1 - swapT.current, 3);
    const px = grip.p[0] + Math.sin(walk * 0.5) * 0.013 * m, py = grip.p[1] - Math.abs(Math.cos(walk * 0.5)) * 0.018 * m + breath - (1 - e) * 0.35, pz = grip.p[2];
    o.position.set(px, py, pz); o.rotation.set(...grip.r);
    // tools trail the turn of the head and settle, as weight does
    const k = s.settings.motion, G = lag.current, dy = Math.atan2(Math.sin(P.yaw - G.yaw), Math.cos(P.yaw - G.yaw)), dp = P.pitch - G.pitch; G.yaw = P.yaw; G.pitch = P.pitch;
    G.x += (clamp(dy / Math.max(dt, 0.008), -4, 4) * 0.011 - G.x) * Math.min(1, dt * 9); G.y += (clamp(dp / Math.max(dt, 0.008), -4, 4) * 0.009 - G.y) * Math.min(1, dt * 9);
    o.position.x += G.x * k; o.position.y += -G.y * k - motion.dip * 0.5; o.rotation.y += G.x * 2.2 * k; o.rotation.z += motion.roll * 2; o.rotation.x -= G.y * 1.6 * k;
    sprintT.current += ((P.sprint && held !== 'bow' ? 1 : 0) - sprintT.current) * Math.min(1, dt * 7); o.rotation.x += sprintT.current * 0.25; o.position.y -= sprintT.current * 0.05;
    if (P.reach > 0) { const a = Math.sin((1 - P.reach) * Math.PI); o.position.y -= a * 0.16; o.position.z -= a * 0.07; o.rotation.x -= a * 0.45; }
    const t = 1 - P.swing; // 0 to 1 through the stroke
    if (P.swing > 0) {
      const wind1 = Math.min(1, t / 0.28), hit = clamp((t - 0.28) / 0.2, 0, 1), back = clamp((t - 0.48) / 0.52, 0, 1), stroke = hit * (1 - back * back * (3 - 2 * back)), lift = wind1 * (1 - hit);
      if (held === 'hatchet' || held === 'fishing_rod') { o.rotation.x += lift * 0.75 - stroke * 1.0; o.position.y += lift * 0.12 - stroke * 0.03; o.position.z -= stroke * 0.14; o.position.x -= stroke * 0.1; }
      else { o.position.z += lift * 0.08 - stroke * (held === 'spear' ? 0.5 : 0.26); o.position.x -= stroke * 0.09; o.position.y += stroke * 0.05; }
    }
    if (held === 'bow') {
      const d = P.draw, raise = P.drawing ? Math.min(1, d * 4) : 0;
      o.position.x += raise * 0.07; o.position.y += raise * 0.06; o.position.z -= raise * 0.1; o.rotation.z += raise * 0.16;
      const nock = 0.15 + d * 0.2;
      strings.forEach((r, i) => { const k = i ? -1 : 1, c = r.current; if (!c) return; const dy = -k * 0.62, dz = nock - 0.15, len = Math.hypot(dy, dz); c.position.set(0, k * 0.31, 0.15 + dz / 2); c.scale.set(1, len, 1); c.rotation.x = Math.atan2(dz, dy); });
      if (right.current) { right.current.visible = P.drawing; right.current.position.set(0.03, -0.045, nock + 0.03); }
      if (arrow.current) { arrow.current.visible = invCount('arrow') > 0 && (P.drawing || P.swing <= 0); arrow.current.position.set(0.012, 0.018, nock - 0.38); }
    }
    if (held === 'fishing_rod') { o.updateWorldMatrix(true, false); rodTip.set(0, 1.59, 0).applyMatrix4(o.matrixWorld); }
  });
  const tool = held ? res.tools[held] : null, bow = held === 'bow';
  return (
    <group ref={g} scale={0.9}>
      {held && res.poses[held] && <Hand geo={bow ? res.left : res.hand} arm={res.arm} pose={res.poses[held]} mat={res.skin} />}
      {tool?.wood && <mesh geometry={tool.wood} material={res.wood} />}
      {tool?.metal && <mesh geometry={tool.metal} material={res.metal} />}
      {bow && <>
        {strings.map((r, i) => <mesh key={i} ref={r} material={res.cord}><cylinderGeometry args={[0.0018, 0.0018, 1, 4]} /></mesh>)}
        <group ref={right} visible={false} scale={0.8}><Hand geo={res.hand} arm={res.arm} pose={res.draw} mat={res.skin} /></group>
        <group ref={arrow}><mesh rotation={[Math.PI / 2, 0, 0]} material={res.wood}><cylinderGeometry args={[0.0042, 0.0042, 0.76, 6]} /></mesh><mesh position={[0, 0, -0.4]} rotation={[-Math.PI / 2, 0, 0]} material={res.metal}><coneGeometry args={[0.011, 0.05, 5]} /></mesh>{[0, 2.1, 4.2].map((a) => <mesh key={a} position={[Math.sin(a) * 0.011, Math.cos(a) * 0.011, 0.31]} rotation={[0, 0, -a]} material={res.cord}><boxGeometry args={[0.001, 0.02, 0.08]} /></mesh>)}</group>
      </>}
    </group>
  );
}

/** The empty left hand, seen only while picking something up, drinking or working. */
function ReachHand() {
  const g = useRef<THREE.Group>(null), res = useMemo(() => ({ hand: fist(-1), arm: forearm(), pose: pose([-0.9, 0.2, 0.5], -1, [0.35, -0.55, 0.8]), mat: handMaterial() }), []);
  useFrame(() => {
    const o = g.current; if (!o) return; const s = useGame.getState(); o.visible = P.reach > 0 && s.inGame && !s.dead && s.screen === 'playing'; if (!o.visible) return;
    const t = 1 - P.reach, out = Math.sin(Math.min(1, t * 1.15) * Math.PI), e = out * out * (3 - 2 * out);
    o.position.set(-0.3 + e * 0.17, -0.52 + e * 0.27, -0.3 - e * 0.24); o.rotation.set(-0.9 - e * 0.35, 0.2, 0.5 - e * 0.3);
  });
  return <group ref={g} visible={false} scale={0.9}><Hand geo={res.hand} arm={res.arm} pose={res.pose} mat={res.mat} /></group>;
}

/** Line from rod tip to bobber, sagging until something pulls. */
function FishingLine() {
  const N = 14, bob = useRef<THREE.Group>(null);
  const line = useMemo(() => { const l = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)), new THREE.LineBasicMaterial({ color: '#dcd8c8', transparent: true, opacity: 0.6 })); l.frustumCulled = false; l.visible = false; return l; }, []);
  useFrame(() => {
    const { fishing: f, held } = useGame.getState(), on = held === 'fishing_rod' && f.state !== 'idle' && f.x !== undefined;
    line.visible = on; if (bob.current) bob.current.visible = on;
    if (!on || !bob.current) return;
    const t = wind.uTime.value, bite = f.state === 'bite', fly = clamp((1 - P.swing) * 1.6, 0, 1);
    const bx = THREE.MathUtils.lerp(rodTip.x, f.x!, fly), bz = THREE.MathUtils.lerp(rodTip.z, f.z!, fly), by = THREE.MathUtils.lerp(rodTip.y, WATER_Y, fly) + Math.sin(fly * Math.PI) * 1.2 + (bite ? -0.06 + Math.sin(t * 26) * 0.05 : Math.sin(t * 2) * 0.012) * fly;
    bob.current.position.set(bx, by, bz);
    const a = line.geometry.attributes.position as THREE.BufferAttribute, sag = bite ? 0.05 : 0.5;
    for (let i = 0; i < N; i++) { const u = i / (N - 1); a.setXYZ(i, rodTip.x + (bx - rodTip.x) * u, rodTip.y + (by + 0.04 - rodTip.y) * u - Math.sin(u * Math.PI) * sag, rodTip.z + (bz - rodTip.z) * u); }
    a.needsUpdate = true;
  });
  return <><primitive object={line} /><group ref={bob} visible={false}><mesh><sphereGeometry args={[0.045, 12, 9]} /><meshStandardMaterial color="#c0402c" roughness={0.4} /></mesh><mesh position={[0, 0.06, 0]}><cylinderGeometry args={[0.007, 0.012, 0.07, 6]} /><meshStandardMaterial color="#ece6d4" /></mesh></group></>;
}

/** Small involuntary movements of the head, shared with whatever the hands hold. */
const motion = { dip: 0, dipV: 0, roll: 0, step: 0, phase: 0 };

export function Rig() {
  const { camera, scene } = useThree();
  const acc = useRef({ n: 0, t: 0, good: 0, bad: 0 });
  const spot = useMemo(() => new THREE.SpotLight('#ffe9c8', 0, 60, 0.5, 0.75, 1.5), []);
  const spotTarget = useMemo(() => new THREE.Object3D(), []);
  const quality = useGame((s) => s.settings.quality), scale = useGame((s) => s.settings.scale);

  useEffect(() => {
    scene.add(camera); camera.add(spot, spotTarget); spot.layers.enable(1);
    spot.target = spotTarget; spotTarget.position.set(0, 0, -6); spot.position.set(0.15, -0.1, 0);
    return () => { camera.remove(spot, spotTarget); };
  }, [camera, scene, spot, spotTarget]);
  useEffect(() => { renderScale.value = 1; acc.current.good = 0; }, [quality, scale]);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05), a = acc.current, fall = P.vy, wasUp = !P.grounded;
    tick(d, true);
    P.reach = Math.max(0, P.reach - d * 1.9);
    const s = useGame.getState(), cam = camera as THREE.PerspectiveCamera;
    if (s.inGame) {
      const k = s.settings.motion, m = P.grounded ? P.moving : 0, sprint = P.sprint ? 1 : 0;
      // stride: the head dips once per step and sways once per pair, longer and deeper at a run
      motion.step += (m - motion.step) * Math.min(1, d * 7); motion.phase += Math.hypot(P.vx, P.vz) * d * (P.sprint ? 2.75 : 3.5);
      const w = motion.phase, amp = motion.step * k * (1 + sprint * 0.7);
      if (wasUp && P.grounded) motion.dipV += clamp(-fall, 0, 9) * 0.115 * k;
      motion.dipV += (-motion.dip * 190 - motion.dipV * 21) * d; motion.dip = clamp(motion.dip + motion.dipV * d, -0.04, 0.2);
      const side = P.vx * Math.cos(P.yaw) - P.vz * Math.sin(P.yaw); motion.roll += (-side * 0.0035 * k - motion.roll) * Math.min(1, d * 6);
      const sway = Math.sin(w * 0.5) * 0.017 * amp, t = wind.uTime.value, br = (1 + (1 - s.vitals.stamina / 100) * 2.2) * k;
      cam.position.set(P.x + Math.cos(P.yaw) * sway, P.y - Math.abs(Math.sin(w * 0.5)) * 0.03 * amp + 0.015 * amp - motion.dip + Math.sin(t * 1.5) * 0.0022 * br, P.z - Math.sin(P.yaw) * sway);
      cam.rotation.set(P.pitch + Math.sin(w) * 0.0016 * amp - motion.dip * 0.12 + Math.sin(t * 1.5 + 0.6) * 0.0009 * br, P.yaw, Math.sin(w * 0.5) * 0.0024 * amp + motion.roll, 'YXZ');
    } else {
      const t = wind.uTime.value;
      cam.position.set(view.x, view.y + Math.sin(t * 0.3) * 0.03, view.z); cam.rotation.set(view.pitch + Math.sin(t * 0.11) * 0.01, view.yaw + Math.sin(t * 0.05) * 0.07, 0, 'YXZ');
    }
    const fov = s.inGame ? s.settings.fov + (P.sprint ? 4 * s.settings.motion : 0) - P.draw * 14 : 55;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, d * 6); cam.updateProjectionMatrix(); }
    wind.uTime.value += d;
    wind.uWind.value = clamp(s.inGame ? s.weather.wind + s.weather.gust : view.weather.wind, 0, 1);
    spot.intensity = s.flashlight && s.inGame ? 42 : 0;

    a.n += 1; a.t += dt;
    if (a.t > 1) {
      const fps = a.n / a.t; a.n = 0; a.t = 0;
      if (s.settings.showFps) useGame.setState({ fps: Math.round(fps) });
      // Trade sharpness for smoothness when the machine cannot keep up, and take it back cautiously.
      if (s.settings.adaptive && document.visibilityState === 'visible') {
        if (fps < 44) {
          // Once sharpness alone is not enough, step the preset down and say so
          if (s.inGame && s.screen === 'playing' && renderScale.value <= 0.51 && fps < 30 && s.settings.quality > 0 && ++a.bad > 5) { a.bad = 0; const quality = (s.settings.quality - 1) as Level; applySettings({ ...s.settings, quality, gfx: {} }); pushMessage(`Graphics set to ${['Low', 'Medium', 'High'][quality]} to keep the game smooth. You can change this in Settings.`, 'info'); }
          renderScale.value = Math.max(0.5, renderScale.value - 0.1); a.good = 0;
        }
        else if (fps > 57) { a.bad = 0; if (++a.good > 8 && renderScale.value < 1) { renderScale.value = Math.min(1, renderScale.value + 0.05); a.good = 0; } } else a.good = 0;
      }
    }
  });
  return <>{createPortal(<><Hands /><ReachHand /></>, camera)}<FishingLine /></>;
}
