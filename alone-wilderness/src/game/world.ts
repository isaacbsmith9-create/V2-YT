import { CHUNK_RES, CHUNK_SIZE, WATER_Y, WORLD_SEED } from './constants';
import { clamp, fbm, hash2, lerp, mulberry, smoothstep } from './rng';

export type Region = 'evergreen' | 'lake' | 'riverlands' | 'highlands' | 'forgotten' | 'deep';
export const REGION_NAMES: Record<Region, string> = {
  evergreen: 'Evergreen Forest',
  lake: 'Great Lake',
  riverlands: 'Riverlands',
  highlands: 'Highlands',
  forgotten: 'Forgotten Territory',
  deep: 'Deep Wilderness',
};

export const LAKE = { x: 190, z: -60, r: 118 };
export const RIVER: [number, number][] = [
  [-70, -330], [-118, -262], [-62, -196], [-12, -134], [34, -92], [70, -66], [112, -56],
];
const RIVER_HALF_W = 7;
const RIVER_ZONE = 95;

export type PoiKind = 'cabin' | 'station' | 'logging' | 'dock' | 'cave' | 'wreck' | 'cairn' | 'spring';
export interface Poi {
  id: string;
  name: string;
  kind: PoiKind;
  x: number;
  z: number;
  radius: number;
  loot: string[];          // item ids scattered around the point
  note?: string;           // journal text when discovered
}

export const POIS: Poi[] = [
  { id: 'wreck', name: 'Expedition Wreck', kind: 'wreck', x: 40, z: 150, radius: 26,
    loot: ['torn_map', 'tent_cloth', 'rope', 'bandage', 'expedition_roster'],
    note: 'The group’s camp was torn apart. A torn tent, split gear bags, and a shredded trail map. Someone dragged the tent uphill.' },
  { id: 'dock', name: 'Old Fishing Dock', kind: 'dock', x: 86, z: -52, radius: 14,
    loot: ['hook', 'tin_can'], note: 'Weathered planks reach into the lake. A hook is still tied to the rail with cord.' },
  { id: 'cabin', name: 'Forgotten Cabin', kind: 'cabin', x: -460, z: 40, radius: 16,
    loot: ['wool_sweater', 'cookpot', 'matches', 'ranger_notes_1'],
    note: 'A cabin with a stone chimney and a broken shutter. Someone wrote a weather log on the wall in charcoal.' },
  { id: 'station', name: 'Ranger Station', kind: 'station', x: -560, z: -170, radius: 20,
    loot: ['ranger_notes_2', 'rain_poncho', 'tin_can', 'matches'],
    note: 'A ranger station with a radio dish that no longer points anywhere. A bulletin board lists a missing-persons sign-in sheet.' },
  { id: 'logging', name: 'Logging Camp', kind: 'logging', x: -130, z: 380, radius: 30,
    loot: ['rope', 'tin_can', 'firewood', 'firewood'], note: 'Stacked stumps and a rusted winch. Old saw teeth lie in the moss.' },
  { id: 'cave', name: 'Limestone Cave', kind: 'cave', x: 300, z: -250, radius: 12,
    loot: ['flint', 'flint', 'stone'], note: 'A dry cave mouth breathes cold air. Someone scratched an arrow pointing deeper in.' },
  { id: 'cairn', name: 'Summit Cairn', kind: 'cairn', x: -200, z: -520, radius: 10,
    loot: ['expedition_note'], note: 'A hand-built cairn with a tin box. Inside: a note in a familiar handwriting, dated three days after the accident.' },
  { id: 'spring', name: 'Hidden Spring', kind: 'spring', x: 520, z: 420, radius: 9,
    loot: ['blueberry', 'blueberry'], note: 'A clear spring feeds a mossy basin. The water tastes of stone and snow.' },
];

export function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function riverDistance(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const d = distToSeg(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

export function regionAt(x: number, z: number): Region {
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 30) return 'lake';
  if (riverDistance(x, z) < RIVER_ZONE) return 'riverlands';
  if (z < -380) return 'highlands';
  if (x < -380) return 'forgotten';
  if (Math.hypot(x, z) > 700 || x > 520 || z > 520) return 'deep';
  return 'evergreen';
}

const S = WORLD_SEED;

export function getHeight(x: number, z: number): number {
  let h = 8 + fbm(x * 0.0035, z * 0.0035, S, 4) * 26 + fbm(x * 0.012, z * 0.012, S + 5, 4) * 6 +
    fbm(x * 0.07, z * 0.07, S + 9, 3) * 0.9;
  const hi = smoothstep(-330, -520, z);
  h += hi * (38 + fbm(x * 0.006, z * 0.006, S + 3, 4) * 22);
  const fx = smoothstep(-340, -420, x);
  h = lerp(h, h * 0.7 + 2, fx);
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  const lf = smoothstep(LAKE.r + 22, LAKE.r - 14, dl);
  if (lf > 0) {
    const basin = -4 - Math.max(0, LAKE.r - dl) * 0.09;
    h = lerp(h, basin, lf);
  }
  const rd = riverDistance(x, z);
  const rf = smoothstep(RIVER_HALF_W + 16, RIVER_HALF_W * 0.5, rd);
  if (rf > 0) h = lerp(h, -1.4, rf);
  return h;
}

export function meadowAt(x: number, z: number): number {
  return smoothstep(0.18, 0.42, fbm(x * 0.018 + 40, z * 0.018 - 20, S + 21, 3));
}
export function rockyAt(x: number, z: number): number {
  return smoothstep(0.32, 0.55, fbm(x * 0.03, z * 0.03, S + 33, 3));
}

export type TreeKind = 0 | 1 | 2 | 3 | 4; // 0 spruce, 1 fir, 2 pine, 3 broadleaf, 4 snag
export interface Tree { id: string; x: number; y: number; z: number; kind: TreeKind; s: number; rot: number; r: number }
export interface Rock { x: number; y: number; z: number; s: number; rot: number; r: number; tint: number }
export interface Tuft { x: number; y: number; z: number; s: number; rot: number; kind: 0 | 1 | 2 }
export interface Pickup { id: string; type: string; x: number; y: number; z: number }
export interface Chunk {
  key: string; cx: number; cz: number; heights: Float32Array;
  trees: Tree[]; rocks: Rock[]; tufts: Tuft[]; pickups: Pickup[];
}

const cache = new Map<string, Chunk>();
const CACHE_MAX = 420;

function pickFromTable(r: number, table: [string, number][]): string | null {
  let acc = 0;
  for (const [id, w] of table) {
    acc += w;
    if (r < acc) return id;
  }
  return null;
}

const PICK_TABLES: Record<Region, { meadow: [string, number][]; rock: [string, number][]; forest: [string, number][] }> = {
  evergreen: {
    meadow: [['dry_grass', 0.3], ['yarrow', 0.14], ['blueberry_bush', 0.16], ['plantain', 0.1]],
    rock: [['stone', 0.5], ['flint', 0.08], ['stick', 0.2]],
    forest: [['stick', 0.3], ['pinecone', 0.2], ['fiber', 0.08], ['chanterelle', 0.08], ['amanita', 0.03], ['plantain', 0.05], ['firewood', 0.05], ['stone', 0.08]],
  },
  lake: {
    meadow: [['fiber', 0.35], ['stone', 0.2], ['plantain', 0.1], ['flint', 0.06]],
    rock: [['stone', 0.6], ['flint', 0.2]],
    forest: [['fiber', 0.3], ['stick', 0.25], ['stone', 0.2]],
  },
  riverlands: {
    meadow: [['fiber', 0.3], ['dry_grass', 0.15], ['stone', 0.2], ['flint', 0.15]],
    rock: [['flint', 0.3], ['stone', 0.4], ['stick', 0.1]],
    forest: [['stick', 0.3], ['fiber', 0.2], ['flint', 0.12], ['stone', 0.18]],
  },
  highlands: {
    meadow: [['yarrow', 0.25], ['dry_grass', 0.25], ['stone', 0.2]],
    rock: [['stone', 0.5], ['flint', 0.25], ['stick', 0.05]],
    forest: [['stick', 0.35], ['stone', 0.3], ['pinecone', 0.15]],
  },
  forgotten: {
    meadow: [['dry_grass', 0.2], ['tin_can', 0.1], ['plantain', 0.1]],
    rock: [['stone', 0.5], ['tin_can', 0.1]],
    forest: [['stick', 0.3], ['pinecone', 0.2], ['firewood', 0.12], ['tin_can', 0.06], ['cloth', 0.03], ['matches', 0.02], ['rope', 0.03]],
  },
  deep: {
    meadow: [['blueberry_bush', 0.2], ['chanterelle', 0.12], ['dry_grass', 0.15]],
    rock: [['stone', 0.6], ['flint', 0.1]],
    forest: [['stick', 0.35], ['firewood', 0.12], ['chanterelle', 0.1], ['amanita', 0.05], ['pinecone', 0.15], ['blueberry_bush', 0.05]],
  },
};

function buildChunk(cx: number, cz: number): Chunk {
  const key = `${cx}:${cz}`;
  const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;
  const step = CHUNK_SIZE / (CHUNK_RES - 1);
  const heights = new Float32Array(CHUNK_RES * CHUNK_RES);
  for (let j = 0; j < CHUNK_RES; j++) {
    for (let i = 0; i < CHUNK_RES; i++) {
      heights[j * CHUNK_RES + i] = getHeight(ox + i * step, oz + j * step);
    }
  }
  const rnd = mulberry(hash2(cx, cz, WORLD_SEED + 77) * 4294967295);
  const trees: Tree[] = [];
  const rocks: Rock[] = [];
  const tufts: Tuft[] = [];
  const pickups: Pickup[] = [];

  const slopeAt = (x: number, z: number) => {
    const e = 1.5;
    const dx = (getHeight(x + e, z) - getHeight(x - e, z)) / (2 * e);
    const dz = (getHeight(x, z + e) - getHeight(x, z - e)) / (2 * e);
    return Math.hypot(dx, dz);
  };

  // Trees
  for (let a = 0; a < 110; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = getHeight(x, z);
    if (h < WATER_Y + 0.7) continue;
    const slope = slopeAt(x, z);
    if (slope > 0.9) continue;
    const region = regionAt(x, z);
    const meadow = meadowAt(x, z);
    const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
    const rd = riverDistance(x, z);
    const roll = rnd();
    let kind: TreeKind | null = null;
    let chance = 0;
    switch (region) {
      case 'evergreen':
        chance = (1 - meadow * 0.9) * 0.8;
        kind = roll < 0.55 ? 0 : roll < 0.8 ? 1 : roll < 0.92 ? 2 : 3;
        break;
      case 'deep':
        chance = 0.9 * (1 - meadow * 0.7);
        kind = roll < 0.6 ? 0 : roll < 0.9 ? 1 : 4;
        break;
      case 'highlands':
        if (h > 52) break;
        chance = 0.45;
        kind = roll < 0.5 ? 2 : roll < 0.7 ? 4 : 0;
        break;
      case 'forgotten':
        chance = 0.6;
        kind = roll < 0.4 ? 2 : roll < 0.7 ? 0 : 4;
        break;
      case 'riverlands':
        if (rd < 10) break;
        chance = 0.5;
        kind = roll < 0.5 ? 3 : roll < 0.8 ? 0 : 2;
        break;
      case 'lake':
        if (dl < LAKE.r + 1) break;
        chance = 0.45;
        kind = roll < 0.45 ? 3 : roll < 0.75 ? 2 : 0;
        break;
    }
    if (kind === null || rnd() > chance) continue;
    const s = kind === 4 ? 0.7 + rnd() * 0.4 : kind === 2 ? 1.0 + rnd() * 0.6 : 0.85 + rnd() * 0.75;
    trees.push({ id: `${key}:t${a}`, x, y: h, z, kind, s, rot: rnd() * Math.PI * 2, r: 0.22 * s + 0.08 });
  }

  // Rocks
  for (let a = 0; a < 26; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = getHeight(x, z);
    const rocky = rockyAt(x, z);
    const slope = slopeAt(x, z);
    const p = Math.max(rocky * 0.5, slope > 0.45 ? 0.5 : 0) + (h > 55 ? 0.3 : 0);
    if (rnd() > p * 0.6 || h < WATER_Y - 0.5) continue;
    const s = 0.5 + rnd() * rnd() * 2.6;
    rocks.push({ x, y: h - 0.1 * s, z, s, rot: rnd() * Math.PI * 2, r: 0.55 * s, tint: rnd() });
  }

  // Ground cover
  for (let a = 0; a < 170; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = getHeight(x, z);
    if (h < WATER_Y + 0.2) continue;
    if (slopeAt(x, z) > 0.8) continue;
    const meadow = meadowAt(x, z);
    const roll = rnd();
    tufts.push({ x, y: h, z, s: 0.6 + rnd() * 0.8, rot: rnd() * Math.PI * 2, kind: roll < 0.6 ? 0 : roll < 0.85 ? 1 : 2 });
    if (meadow < 0.3 && roll > 0.9) tufts[tufts.length - 1].kind = 1;
  }

  // Foraging and survey pickups
  for (let a = 0; a < 16; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = getHeight(x, z);
    if (h < WATER_Y + 0.3 || slopeAt(x, z) > 0.7) continue;
    const region = regionAt(x, z);
    const meadow = meadowAt(x, z);
    const rocky = rockyAt(x, z);
    const table = PICK_TABLES[region];
    const nearWater = Math.abs(h - WATER_Y) < 1.6 || riverDistance(x, z) < 12 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 8;
    let type: string | null = null;
    const r = rnd();
    if (nearWater && (region === 'lake' || region === 'riverlands') && rnd() < 0.5) {
      type = pickFromTable(r, table.rock);
    } else if (meadow > 0.55 && rnd() < 0.6) {
      type = pickFromTable(rnd(), table.meadow);
    } else if (rocky > 0.5 && rnd() < 0.5) {
      type = pickFromTable(r, table.rock);
    } else {
      type = pickFromTable(rnd(), table.forest);
    }
    if (!type) continue;
    if (type === 'chanterelle' && rnd() < 0.5) continue; // mushrooms are rarer
    pickups.push({ id: `${key}:${a}`, type, x, y: h, z });
  }

  // Points of interest loot within this chunk
  for (const poi of POIS) {
    if (Math.floor(poi.x / CHUNK_SIZE) !== cx || Math.floor(poi.z / CHUNK_SIZE) !== cz) continue;
    poi.loot.forEach((type, i) => {
      const ang = (i / poi.loot.length) * Math.PI * 2 + 0.6;
      const rr = poi.radius * 0.45;
      const x = poi.x + Math.cos(ang) * rr, z = poi.z + Math.sin(ang) * rr;
      pickups.push({ id: `poi:${poi.id}:${i}`, type, x, y: getHeight(x, z), z });
    });
  }

  return { key, cx, cz, heights, trees, rocks, tufts, pickups };
}

export function getChunk(cx: number, cz: number): Chunk {
  const key = `${cx}:${cz}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = buildChunk(cx, cz);
  cache.set(key, c);
  if (cache.size > CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return c;
}

export function chunkOf(x: number, z: number): [number, number] {
  return [Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)];
}

export const felledTrees = new Set<string>();

export interface Circle { x: number; z: number; r: number }

/** Solid circles (trees, rocks, POI buildings) near a point, for player collision. */
export function collidersNear(x: number, z: number): Circle[] {
  const out: Circle[] = [];
  const [cx, cz] = chunkOf(x, z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = getChunk(cx + dx, cz + dz);
    for (const t of c.trees) if (!felledTrees.has(t.id) && Math.abs(t.x - x) < 3 && Math.abs(t.z - z) < 3) out.push({ x: t.x, z: t.z, r: t.r });
    for (const r of c.rocks) if (Math.abs(r.x - x) < 4 && Math.abs(r.z - z) < 4) out.push({ x: r.x, z: r.z, r: r.r * 0.9 });
  }
  for (const p of POIS) {
    if (p.kind === 'cabin' || p.kind === 'station') {
      if (Math.abs(p.x - x) < 10 && Math.abs(p.z - z) < 10) out.push({ x: p.x, z: p.z, r: 4.2 });
    }
  }
  return out;
}

export function groundHeight(x: number, z: number): number {
  return getHeight(x, z);
}

/** True when shallow or deep water is within reach of the point. */
export function nearWater(x: number, z: number, reach = 2.2): boolean {
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    if (getHeight(x + Math.cos(ang) * reach, z + Math.sin(ang) * reach) < WATER_Y - 0.15) return true;
  }
  return false;
}

export function waterDepthAt(x: number, z: number): number {
  return WATER_Y - getHeight(x, z);
}

export function discoverPoi(x: number, z: number): Poi | null {
  for (const p of POIS) {
    if (Math.hypot(p.x - x, p.z - z) < 30) return p;
  }
  return null;
}

export function shoreFacingLake(x: number, z: number): boolean {
  return Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 12;
}
