import { useMemo } from 'react';
import * as THREE from 'three';
import { useGame } from '../game/store';
import { getChunk, Tree, Rock, Tuft, Pickup, felledTrees } from '../game/world';
import { chunkWindow, radiusFor, useChunkKey } from './Terrain';
import { InstancedSet, Inst } from './InstancedSet';
import { geo, mat } from './assets';

const TREE_H = [9, 7.5, 8.5, 6, 7];
const TREE_GEO = [geo.spruce, geo.fir, geo.pine, geo.broadleaf, geo.snag];

const pickupGeo = {
  stick: () => new THREE.CylinderGeometry(0.018, 0.018, 0.7, 5).rotateZ(Math.PI / 2).translate(0, 0.02, 0),
  stone: () => new THREE.DodecahedronGeometry(0.16, 0).scale(1, 0.6, 1).translate(0, 0.05, 0),
  flint: () => new THREE.TetrahedronGeometry(0.12, 0).translate(0, 0.05, 0),
  cone: () => new THREE.SphereGeometry(0.07, 6, 5).scale(1, 1.5, 1).translate(0, 0.07, 0),
  log: () => new THREE.CylinderGeometry(0.11, 0.11, 0.9, 7).rotateZ(Math.PI / 2).translate(0, 0.11, 0),
  can: () => new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8).translate(0, 0.06, 0),
  paper: () => new THREE.BoxGeometry(0.18, 0.01, 0.25).translate(0, 0.01, 0),
  cloth: () => new THREE.BoxGeometry(0.3, 0.02, 0.3).translate(0, 0.02, 0),
  bush: () => new THREE.IcosahedronGeometry(0.35, 1).scale(1, 0.7, 1).translate(0, 0.2, 0),
  mushroom: () => new THREE.SphereGeometry(0.08, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.12, 0),
  herb: () => new THREE.IcosahedronGeometry(0.16, 0).scale(1.4, 0.6, 1.4).translate(0, 0.05, 0),
  misc: () => new THREE.BoxGeometry(0.12, 0.08, 0.12).translate(0, 0.04, 0),
};

const pickupMat = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02 });

const VIS: Record<string, [keyof typeof pickupGeo, number]> = {
  stick: ['stick', 0x6e5434], stone: ['stone', 0x7c786f], flint: ['flint', 0x3b3a3c], pinecone: ['cone', 0x6b4a2c],
  dry_grass: ['herb', 0xb89a4e], fiber: ['herb', 0xa6b06e], firewood: ['log', 0x5d4228], tin_can: ['can', 0x9a9c9f],
  cloth: ['cloth', 0xc9b99e], tent_cloth: ['cloth', 0xd2763a], rope: ['misc', 0xb8955a], matches: ['misc', 0xb53a2c],
  grub: ['misc', 0xe7dcc0], blueberry_bush: ['bush', 0x2d3f66], chanterelle: ['mushroom', 0xe0a243], amanita: ['mushroom', 0xf1efe6],
  plantain: ['herb', 0x5f8c4a], yarrow: ['herb', 0x8c9a5b], hook: ['misc', 0xb6bcc4], torn_map: ['paper', 0xd8ccae],
  expedition_roster: ['paper', 0xe3dcc6], expedition_note: ['paper', 0xe9e2cc], ranger_notes_1: ['paper', 0xe8e0c8], ranger_notes_2: ['paper', 0xe8e0c8],
  wool_sweater: ['cloth', 0x2f3f5a], rain_poncho: ['cloth', 0xd58a2c], cookpot: ['can', 0x3f3f3f], bandage: ['cloth', 0xf0efe9],
  blueberry: ['misc', 0x3c3f7a], battery: ['misc', 0x202020], flashlight: ['misc', 0x303030], firewood_bundle: ['log', 0x5d4228],
  expedition_note_x: ['paper', 0xe9e2cc],
};

export function visualOf(type: string): [keyof typeof pickupGeo, number] {
  return VIS[type] ?? ['misc', 0x8a8a7a];
}

export function pickupAvailable(p: Pickup, gathered: Record<string, number>, hourNow: number): boolean {
  const g = gathered[p.id];
  if (g === undefined) return true;
  return p.type === 'blueberry_bush' && hourNow - g >= 24;
}

export function Vegetation() {
  const key = useChunkKey();
  const [cx, cz, q] = key.split(',').map(Number);
  const felledKey = useGame((s) => Object.keys(s.felled).length);
  const gatheredKey = useGame((s) => Object.keys(s.gathered).length);
  const hourDay = useGame((s) => Math.floor(s.day * 24 + s.hour));
  const treesTick = `${key}:${felledKey}`;

  const data = useMemo(() => {
    const chunks = chunkWindow(cx, cz, radiusFor(q)).map((c) => getChunk(c.cx, c.cz));
    const trees: Tree[][] = [[], [], [], [], []];
    const rocks: Rock[] = [];
    const tufts: Tuft[][] = [[], [], []];
    const pickups: Pickup[] = [];
    for (const c of chunks) {
      for (const t of c.trees) if (!felledTrees.has(t.id)) trees[t.kind].push(t);
      rocks.push(...c.rocks);
      for (const t of c.tufts) tufts[t.kind].push(t);
      pickups.push(...c.pickups);
    }
    return { trees, rocks, tufts, pickups };
  }, [key, treesTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const gathered = useGame.getState().gathered;
  const pickupGroups = useMemo(() => {
    const groups: Record<string, Inst[]> = {};
    for (const p of data.pickups) {
      if (!pickupAvailable(p, gathered, hourDay)) continue;
      const [vis, color] = visualOf(p.type);
      (groups[vis] ??= []).push({ x: p.x, y: p.y, z: p.z, sx: 1, sy: 1, sz: 1, rot: ((p.x * 13.1 + p.z * 7.7) % 6.28), color });
    }
    return groups;
  }, [data, gatheredKey, hourDay]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickupGeos = useMemo(() => {
    const out: Record<string, THREE.BufferGeometry> = {};
    for (const k of Object.keys(pickupGeo)) out[k] = (pickupGeo as Record<string, () => THREE.BufferGeometry>)[k]();
    return out;
  }, []);
  const pMat = useMemo(pickupMat, []);

  const treeItems = data.trees.map((list, kind) => list.map((t): Inst => ({
    x: t.x, y: t.y - 0.05, z: t.z, sx: t.s, sy: t.s * TREE_H[kind], sz: t.s, rot: t.rot,
  })));
  const rockItems: Inst[] = data.rocks.map((r) => ({
    x: r.x, y: r.y, z: r.z, sx: r.s, sy: r.s * 0.8, sz: r.s, rot: r.rot, color: new THREE.Color().setHSL(0, 0, 0.62 + r.tint * 0.2).getHex(),
  }));
  const tuftItems = data.tufts.map((list, kind) => list.map((t): Inst => ({
    x: t.x, y: t.y - 0.05, z: t.z, sx: t.s, sy: t.s * (kind === 2 ? 0.8 : 1), sz: t.s, rot: t.rot,
    color: kind === 0 ? new THREE.Color().setHSL(0.24 + (t.x % 7) * 0.003, 0.35, 0.3 + (t.z % 5) * 0.02).getHex() : undefined,
  })));

  return (
    <group>
      {treeItems.map((items, kind) => (
        <InstancedSet key={`t${kind}-${items.length}-${treesTick}`} geo={TREE_GEO[kind]()} material={mat.tree()} items={items} />
      ))}
      <InstancedSet key={`rocks-${rockItems.length}-${treesTick}`} geo={geo.rock()} material={mat.rock()} items={rockItems} />
      <InstancedSet key={`grass-${tuftItems[0].length}-${treesTick}`} geo={geo.tuft()} material={mat.grass()} items={tuftItems[0]} cast={false} />
      <InstancedSet key={`fern-${tuftItems[1].length}-${treesTick}`} geo={geo.tuft()} material={mat.fern()} items={tuftItems[1]} cast={false} />
      <InstancedSet key={`shrub-${tuftItems[2].length}-${treesTick}`} geo={geo.shrub()} material={mat.shrub()} items={tuftItems[2]} />
      {Object.entries(pickupGroups).map(([k, items]) => (
        <InstancedSet key={`pk-${k}-${items.length}`} geo={pickupGeos[k]} material={pMat} items={items} cast={false} />
      ))}
    </group>
  );
}
