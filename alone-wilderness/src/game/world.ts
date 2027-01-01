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
    note: 'This was the group’s camp. A collapsed tent, split gear bags, half a trail map. No blood. They left in a hurry, but they left on foot.' },
  { id: 'dock', name: 'Old Fishing Dock', kind: 'dock', x: 86, z: -52, radius: 14,
    loot: ['hook', 'tin_can', 'lake_note'], note: 'Weathered planks reach into the lake. A hook is still tied to the rail with cord.' },
  { id: 'cabin', name: 'Forgotten Cabin', kind: 'cabin', x: -460, z: 40, radius: 16,
    loot: ['wool_sweater', 'cookpot', 'matches', 'ranger_notes_1'],
    note: 'A cabin with a stone chimney and a broken shutter. Someone wrote a weather log on the wall in charcoal.' },
  { id: 'station', name: 'Ranger Station', kind: 'station', x: -560, z: -170, radius: 20,
    loot: ['ranger_notes_2', 'rain_poncho', 'tin_can', 'matches'],
    note: 'A ranger station, shut for the season. The two-way radio on the desk is intact, but its battery is dead and the fuse holder is empty. With a battery and a fuse it might still reach someone.' },
  { id: 'logging', name: 'Logging Camp', kind: 'logging', x: -130, z: 380, radius: 30,
    loot: ['rope', 'tin_can', 'fuse', 'firewood'], note: 'Stacked stumps and a rusted winch. Old saw teeth lie in the moss.' },
  { id: 'cave', name: 'Limestone Cave', kind: 'cave', x: 300, z: -250, radius: 12,
    loot: ['flint', 'flint', 'cave_note'], note: 'A dry cave mouth breathes cold air. Someone scratched an arrow pointing deeper in.' },
  { id: 'cairn', name: 'Summit Cairn', kind: 'cairn', x: -200, z: -520, radius: 10,
    loot: ['expedition_note'], note: 'A hand-built cairn with a tin box. Inside: a note in handwriting you know, dated three days after the slide.' },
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

/** Walking trails between the start, the lake and the main landmarks. */
export const TRAILS: [number, number][][] = [
  [[-18, -10], [20, -22], [52, -30], [74, -48]],
  [[-18, -10], [0, 50], [28, 100], [40, 140]],
  [[28, 100], [-40, 200], [-90, 300], [-126, 368]],
  [[-18, -10], [-110, 20], [-230, 5], [-350, 40], [-452, 48]],
  [[-460, 48], [-520, -60], [-552, -158]],
  [[-556, -166], [-430, -330], [-300, -440], [-206, -512]],
];
export function trailDistance(x: number, z: number): number {
  let best = 1e9;
  for (const t of TRAILS) for (let i = 0; i < t.length - 1; i++) {
    const a = t[i], b = t[i + 1];
    if (x < Math.min(a[0], b[0]) - 12 || x > Math.max(a[0], b[0]) + 12 || z < Math.min(a[1], b[1]) - 12 || z > Math.max(a[1], b[1]) + 12) continue;
    // a slow sideways wander keeps trails from looking ruler-straight
    const wob = Math.sin(x * 0.07 + z * 0.05) * 2.2;
    best = Math.min(best, distToSeg(x + wob, z - wob, a[0], a[1], b[0], b[1]));
  }
  return best;
}

/** Levelled ground under landmarks so buildings do not sink into or float over slopes. */
const PAD_R: Partial<Record<PoiKind, number>> = { cabin: 8, station: 9, wreck: 7, logging: 12, spring: 6, cave: 5 };
let pads: { x: number; z: number; r: number; h: number }[] | null = null;

/** The land as first laid out. Plants, rocks and pickups are placed against this, so saves keep pointing at the same trees. */
function baseHeight(x: number, z: number): number {
  let h = rawHeight(x, z);
  if (!pads) pads = POIS.filter((p) => PAD_R[p.kind]).map((p) => ({ x: p.x, z: p.z, r: PAD_R[p.kind]!, h: rawHeight(p.x, p.z) }));
  for (const p of pads) {
    const dx = x - p.x, dz = z - p.z, out = p.r * 2.2;
    if (dx > out || dx < -out || dz > out || dz < -out) continue;
    h = lerp(h, p.h, smoothstep(out, p.r, Math.hypot(dx, dz)));
  }
  return h;
}

/** The stream that feeds the river comes over a cliff at its head. */
export const FALLS = { x: RIVER[0][0], z: RIVER[0][1], dx: (RIVER[0][0] - RIVER[1][0]) / 83.2, dz: (RIVER[0][1] - RIVER[1][1]) / 83.2, lip: 11, h: 10 };
/** Distance along (upstream positive) and across the falls. */
export function fallsSpace(x: number, z: number): [number, number] {
  const px = x - FALLS.x, pz = z - FALLS.z;
  return [px * FALLS.dx + pz * FALLS.dz, px * -FALLS.dz + pz * FALLS.dx];
}

/** Crags, cliff bands and ravines laid over the base land, kept clear of trails, landmarks, water and the start. */
function relief(x: number, z: number): number {
  let out = 0;
  const [a, c] = fallsSpace(x, z);
  if (a > -6 && a < 110 && Math.abs(c) < 80) {
    const face = smoothstep(7 + Math.sin(c * 0.4) * 1.5 + Math.abs(c) * 0.06, 12.5 + Math.sin(c * 0.4) * 1.5 + Math.abs(c) * 0.06, a);
    out += FALLS.h * face * smoothstep(74, 24, Math.abs(c)) * smoothstep(105, 40, a) - 1.3 * smoothstep(3.4, 1.2, Math.abs(c + Math.sin(a * 0.11) * 2.2 * smoothstep(12, 30, a))) * smoothstep(8, 13, a) * smoothstep(70, 45, a);
  }
  const hi = smoothstep(-350, -470, z), far = Math.max(smoothstep(620, 760, Math.hypot(x, z)), smoothstep(450, 540, x), smoothstep(450, 540, z)) * (1 - hi);
  const wild = smoothstep(70, 150, Math.hypot(x + 18, z + 10));
  if (wild <= 0) return out;
  let clear = smoothstep(3, 11.5, trailDistance(x, z));
  if (clear > 0) for (const p of POIS) { const dx = x - p.x, dz = z - p.z; if (Math.abs(dx) < 46 && Math.abs(dz) < 46) clear *= smoothstep(20, 46, Math.hypot(dx, dz)); }
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z), rd = dl > LAKE.r + 230 || dl < LAKE.r ? riverDistance(x, z) : 1e9;
  clear *= wild * smoothstep(LAKE.r + 60, LAKE.r + 120, dl) * smoothstep(40, 90, Math.min(rd, riverDistance(x, z)));
  if (clear <= 0) return out;
  const band = fbm(x * 0.014, z * 0.014, S + 61, 3), step = smoothstep(0.06, 0.125, band) + smoothstep(0.24, 0.3, band) * 0.8;
  const ridge = Math.pow(clamp(1 - Math.abs(fbm(x * 0.0085, z * 0.0085, S + 67, 3)) * 2.4, 0, 1), 2.2);
  const gully = Math.pow(clamp(1 - Math.abs(fbm(x * 0.01, z * 0.01, S + 71, 3)) * 5, 0, 1), 1.6);
  return out + clear * (step * (3.1 + hi * 5.2 + far * 3.4) + ridge * (hi * 17 + far * 7) - gully * (1.2 + far * 5 + hi * 3));
}

export function getHeight(x: number, z: number): number {
  const b = baseHeight(x, z), r = relief(x, z);
  return r === 0 ? b : b > 0 ? Math.max(b + r, Math.min(b, 1.2)) : b + r;
}

function rawHeight(x: number, z: number): number {
  let h = 8 + fbm(x * 0.0035, z * 0.0035, S, 4) * 26 + fbm(x * 0.012, z * 0.012, S + 5, 4) * 6 +
    fbm(x * 0.07, z * 0.07, S + 9, 3) * 0.9;
  const hi = smoothstep(-330, -520, z);
  h += hi * (38 + fbm(x * 0.006, z * 0.006, S + 3, 4) * 22);
  const fx = smoothstep(-340, -420, x);
  h = lerp(h, h * 0.7 + 2, fx);
  // Dry land never dips below the water table, so there are no waterless 'ponds'.
  if (h < 4) h = 1.2 + 2.8 * Math.exp((h - 4) / 2.8);
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  // Land eases down to beaches and floodplain instead of dropping in off a cliff.
  const shore = Math.max(smoothstep(LAKE.r + 90, LAKE.r + 14, dl), dl < LAKE.r ? 0 : smoothstep(RIVER_HALF_W + 62, RIVER_HALF_W + 10, riverDistance(x, z)) * 0.92);
  if (shore > 0) h = lerp(h, 0.9 + h * 0.1, shore);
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
const TREE_R = [0.3, 0.24, 0.3, 0.22, 0.24]; // trunk radius at unit scale
export interface Tree { id: string; x: number; y: number; z: number; kind: TreeKind; s: number; rot: number; r: number }
export interface Rock { x: number; y: number; z: number; s: number; rot: number; r: number; tint: number }
/** A fallen trunk. `age` runs from freshly down to sunken and mossed over. */
export interface Log { x: number; y: number; z: number; rot: number; len: number; r: number; tilt: number; kind: 0 | 1; age: number }
export interface Tuft { x: number; y: number; z: number; s: number; rot: number; kind: 0 | 1 | 2 }
export interface Pickup { id: string; type: string; x: number; y: number; z: number }
export interface Chunk {
  key: string; cx: number; cz: number; heights: Float32Array;
  trees: Tree[]; rocks: Rock[]; tufts: Tuft[]; pickups: Pickup[]; logs: Log[];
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
    meadow: [['dry_grass', 0.3], ['yarrow', 0.14], ['blueberry_bush', 0.16], ['plantain', 0.1], ['fiber', 0.2]],
    rock: [['stone', 0.5], ['flint', 0.08], ['stick', 0.2]],
    forest: [['stick', 0.28], ['pinecone', 0.14], ['fiber', 0.13], ['chanterelle', 0.08], ['amanita', 0.03], ['plantain', 0.04], ['firewood', 0.05], ['stone', 0.12], ['hazelnut', 0.06], ['grub', 0.05]],
  },
  lake: {
    meadow: [['fiber', 0.35], ['stone', 0.2], ['plantain', 0.1], ['flint', 0.06]],
    rock: [['stone', 0.6], ['flint', 0.2]],
    forest: [['fiber', 0.28], ['stick', 0.25], ['stone', 0.18], ['grub', 0.12], ['hazelnut', 0.06]],
  },
  riverlands: {
    meadow: [['fiber', 0.3], ['dry_grass', 0.15], ['stone', 0.2], ['flint', 0.15]],
    rock: [['flint', 0.3], ['stone', 0.4], ['stick', 0.1]],
    forest: [['stick', 0.3], ['fiber', 0.2], ['flint', 0.1], ['stone', 0.15], ['grub', 0.08], ['hazelnut', 0.08]],
  },
  highlands: {
    meadow: [['yarrow', 0.25], ['dry_grass', 0.25], ['stone', 0.2]],
    rock: [['stone', 0.5], ['flint', 0.25], ['stick', 0.05]],
    forest: [['stick', 0.35], ['stone', 0.3], ['pinecone', 0.15]],
  },
  forgotten: {
    meadow: [['dry_grass', 0.2], ['tin_can', 0.1], ['plantain', 0.1]],
    rock: [['stone', 0.5], ['tin_can', 0.1]],
    forest: [['stick', 0.3], ['pinecone', 0.2], ['firewood', 0.12], ['tin_can', 0.06], ['cloth', 0.03], ['matches', 0.02], ['rope', 0.03], ['battery', 0.01], ['grub', 0.05]],
  },
  deep: {
    meadow: [['blueberry_bush', 0.2], ['chanterelle', 0.12], ['dry_grass', 0.15]],
    rock: [['stone', 0.6], ['flint', 0.1]],
    forest: [['stick', 0.35], ['firewood', 0.12], ['chanterelle', 0.1], ['amanita', 0.05], ['pinecone', 0.1], ['blueberry_bush', 0.05], ['hazelnut', 0.08]],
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
    const dx = (baseHeight(x + e, z) - baseHeight(x - e, z)) / (2 * e);
    const dz = (baseHeight(x, z + e) - baseHeight(x, z - e)) / (2 * e);
    return Math.hypot(dx, dz);
  };
  /** Steepness of the finished ground; only used to thin what has already been placed. */
  const steep = (x: number, z: number) => Math.hypot(getHeight(x + 1.2, z) - getHeight(x - 1.2, z), getHeight(x, z + 1.2) - getHeight(x, z - 1.2)) / 2.4;
  const inStream = (x: number, z: number, w: number) => { const [a, c] = fallsSpace(x, z); return a > 4 && a < 75 && Math.abs(c) < w; };

  // Trees
  for (let a = 0; a < 150; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = baseHeight(x, z);
    if (h < WATER_Y + 0.7) continue;
    const slope = slopeAt(x, z);
    if (slope > 0.9) continue;
    const region = regionAt(x, z);
    const meadow = meadowAt(x, z);
    const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
    const rd = riverDistance(x, z);
    if (trailDistance(x, z) < 2.6 || POIS.some((p) => Math.hypot(p.x - x, p.z - z) < (PAD_R[p.kind] ?? 4) + 1.5)) continue;
    if (Math.hypot(x + 18, z + 10) < 7) continue; // clearing at the start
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
    chance *= 1 - 0.93 * smoothstep(44, 58, h); // treeline
    if (kind === null || rnd() > chance) continue;
    const s = kind === 4 ? 0.7 + rnd() * 0.4 : kind === 2 ? 1.0 + rnd() * 0.6 : 0.85 + rnd() * 0.75;
    const rot = rnd() * Math.PI * 2;
    if (steep(x, z) > 1.05 || inStream(x, z, 5)) continue;
    trees.push({ id: `${key}:t${a}`, x, y: getHeight(x, z), z, kind, s, rot, r: TREE_R[kind] * s + 0.04 });
  }

  // Rocks
  for (let a = 0; a < 26; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = baseHeight(x, z);
    const rocky = rockyAt(x, z);
    const slope = slopeAt(x, z);
    const p = Math.max(rocky * 0.5, slope > 0.45 ? 0.5 : 0) + (h > 55 ? 0.3 : 0);
    if (rnd() > p * 0.6 || h < WATER_Y - 0.5 || trailDistance(x, z) < 2.2) continue;
    if (POIS.some((q) => Math.hypot(q.x - x, q.z - z) < (PAD_R[q.kind] ?? 3))) continue;
    const s = 0.5 + rnd() * rnd() * 2.6;
    rocks.push({ x, y: getHeight(x, z) - 0.1 * s, z, s, rot: rnd() * Math.PI * 2, r: 0.55 * s, tint: rnd() });
  }

  // Ground cover
  for (let a = 0; a < 200; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = baseHeight(x, z);
    if (h < WATER_Y + 0.2) continue;
    if (slopeAt(x, z) > 0.8) continue;
    if (trailDistance(x, z) < 1.3) continue;
    const meadow = meadowAt(x, z);
    const roll = rnd();
    tufts.push({ x, y: getHeight(x, z), z, s: 0.6 + rnd() * 0.8, rot: rnd() * Math.PI * 2, kind: meadow > 0.5 ? (roll < 0.6 ? 0 : roll < 0.75 ? 1 : 2) : roll < 0.12 ? 0 : roll < 0.8 ? 1 : 2 });
  }

  // Foraging and survey pickups
  for (let a = 0; a < 22; a++) {
    const x = ox + rnd() * CHUNK_SIZE, z = oz + rnd() * CHUNK_SIZE;
    const h = baseHeight(x, z);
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
    pickups.push({ id: `${key}:${a}`, type, x, y: getHeight(x, z), z });
  }

  // Fallen timber, from its own dice so nothing above shifts
  const logs: Log[] = [], lr = mulberry(hash2(cx, cz, WORLD_SEED + 401) * 4294967295);
  const tries = { evergreen: 9, deep: 20, forgotten: 14, riverlands: 9, highlands: 6, lake: 6 }[regionAt(ox + CHUNK_SIZE / 2, oz + CHUNK_SIZE / 2)];
  for (let a = 0; a < tries; a++) {
    const x = ox + lr() * CHUNK_SIZE, z = oz + lr() * CHUNK_SIZE, rot = lr() * Math.PI * 2, big = lr() < 0.35, len = big ? 7 + lr() * 8 : 2.5 + lr() * 5, r = big ? 0.36 + lr() * 0.26 : 0.13 + lr() * 0.16, kind = lr() < 0.5 ? 0 : 1, age = lr();
    const dx = Math.sin(rot), dz = Math.cos(rot), L = len * 0.42, h0 = getHeight(x - dx * L, z - dz * L), h1 = getHeight(x + dx * L, z + dz * L), hm = getHeight(x, z), mid = (h0 + h1) / 2;
    if (Math.min(h0, h1, hm) < WATER_Y + 0.25 || Math.abs(h1 - h0) > len * 0.35 || hm - mid > r * 0.9 || mid - hm > r * 1.6 || Math.hypot(x + 18, z + 10) < 16 || inStream(x, z, 9)) continue;
    let ok = true;
    for (let k = -1; k <= 1 && ok; k += 0.5) { const px = x + dx * len * 0.5 * k, pz = z + dz * len * 0.5 * k; if (trailDistance(px, pz) < 2.4 || POIS.some((p) => Math.hypot(p.x - px, p.z - pz) < Math.max(PAD_R[p.kind] ?? 6, p.kind === 'dock' ? 34 : 0) + 4)) ok = false; }
    for (const t of trees) if (ok && distToSeg(t.x, t.z, x - dx * len * 0.5, z - dz * len * 0.5, x + dx * len * 0.5, z + dz * len * 0.5) < t.r + r + 0.15) ok = false;
    if (!ok) continue;
    logs.push({ x, y: Math.max(mid, hm) + r * (0.62 - age * 0.3), z, rot, len, r, tilt: Math.atan2(h1 - h0, L * 2), kind: kind as 0 | 1, age });
  }

  // Points of interest loot within this chunk
  for (const poi of POIS) {
    if (Math.floor(poi.x / CHUNK_SIZE) !== cx || Math.floor(poi.z / CHUNK_SIZE) !== cz) continue;
    poi.loot.forEach((type, i) => {
      const [x, z] = lootSpot(poi, i);
      pickups.push({ id: `poi:${poi.id}:${i}`, type, x, y: groundHeight(x, z), z });
    });
  }

  return { key, cx, cz, heights, trees, rocks, tufts, pickups, logs };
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

/** Loot sits where someone would have left it: on the floor indoors, along the planks, inside the cave. */
function lootSpot(poi: Poi, i: number): [number, number] {
  const n = poi.loot.length;
  if (poi.kind === 'dock') return [80 + i * 4.2, DOCK.z + (i % 2 ? 0.8 : -0.8)];
  if (poi.kind === 'cabin' || poi.kind === 'station') {
    const w = poi.kind === 'cabin' ? CABIN.w : STATION.w;
    return toWorld({ x: poi.x, z: poi.z, rot: POI_ROT[poi.kind]! }, -w / 2 + 1.5 + (i * (w - 2.6)) / Math.max(1, n - 1), i % 2 ? 0.9 : -0.6);
  }
  const ang = (i / n) * Math.PI * 2 + 0.6, rr = poi.kind === 'cave' ? 1.5 : poi.kind === 'cairn' ? 1.3 : poi.radius * 0.28;
  return [poi.x + Math.cos(ang) * rr, poi.z + Math.sin(ang) * rr];
}

// ----- Large fixed objects at points of interest: drawn by Props, solid here -----
export interface Solid { x: number; z: number; y: number; s: number; r: number; kind: 'stone' | 'stump' | 'block' }
function buildSolids(): Solid[] {
  const out: Solid[] = [];
  const at = (id: string) => POIS.find((p) => p.id === id)!;
  const cave = { ...at('cave'), rot: 1.1 };
  const stone = (lx: number, y: number, lz: number, s: number) => { const [x, z] = toWorld(cave, lx, lz); out.push({ x, z, y, s, r: y < 1.8 ? s * 0.82 : 0, kind: 'stone' }); };
  for (let i = 0; i < 8; i++) { const a = 0.95 + (i / 7) * (Math.PI * 2 - 1.9); stone(Math.sin(a) * 4, 0.7, Math.cos(a) * 4, 1.85 + (i % 3) * 0.2); }
  for (let i = 0; i < 6; i++) { const a = 0.75 + (i / 5) * (Math.PI * 2 - 1.5); stone(Math.sin(a) * 3.1, 3.1, Math.cos(a) * 3.1, 2 + (i % 2) * 0.3); }
  stone(0, 4.4, -0.3, 3); stone(0, 3.9, 2.9, 1.9);
  for (const [a, d, s] of [[1.6, 7, 2.9], [2.5, 7.4, 3.3], [3.4, 7.6, 3], [4.3, 7.2, 3.2], [5, 7, 2.3]]) stone(Math.sin(a) * d, 0.9, Math.cos(a) * d, s);
  const log = at('logging');
  for (let i = 0; i < 12; i++) { const a = i * 2.4, r = 7 + (i % 4) * 3; out.push({ x: log.x + Math.cos(a) * r, z: log.z + Math.sin(a) * r, y: 0, s: 0.42 + (i % 3) * 0.09, r: 0.5, kind: 'stump' }); }
  out.push({ x: log.x, z: log.z, y: 0, s: 1, r: 1, kind: 'block' });
  for (const dx of [-1.8, 0, 1.8]) out.push({ x: log.x + dx, z: log.z - 5, y: 0, s: 1, r: 1, kind: 'block' });
  const spring = at('spring');
  for (let i = 0; i < 9; i++) { const a = (i / 11) * 6.283; out.push({ x: spring.x + Math.cos(a) * 2.5, z: spring.z + Math.sin(a) * 2.5, y: 0.1, s: 0.45 + (i % 3) * 0.16, r: 0.5, kind: 'stone' }); }
  const cairn = at('cairn');
  out.push({ x: cairn.x, z: cairn.z, y: 0, s: 1, r: 0.6, kind: 'block' });
  return out;
}
let solids: Solid[] | null = null;
export function poiSolids(): Solid[] { return (solids ??= buildSolids()); }

export interface Stone { x: number; z: number; y: number; s: number; rot: number }
/** Boulders in and along the river: thick below the falls and in the rapids, scattered elsewhere, and along parts of the lake shore. */
let stones: Stone[] | null = null;
export function riverStones(): Stone[] {
  if (stones) return stones;
  const r = mulberry(640), out: Stone[] = [];
  const add = (x: number, z: number, s: number) => { if (Math.hypot(x - 76, z + 52) < 30 || Math.hypot(x - 58, z + 48) < 16) return; out.push({ x, z, y: Math.max(Math.min(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([u, v]) => meshHeight(x + u * s, z + v * s))), -1.6) + s * 0.12, s, rot: r() * 6.28 }); };
  for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = 5 + r() * 12; add(FALLS.x + FALLS.dx * 5 + Math.cos(a) * d, FALLS.z + FALLS.dz * 5 + Math.sin(a) * d, 0.35 + r() * r() * 1.9); }
  let run = 0;
  for (let s = 0; s < RIVER.length - 1; s++) {
    const [ax, az] = RIVER[s], [bx, bz] = RIVER[s + 1], l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 1.5);
    for (let i = 0; i < n; i++) { const t = r(), along = run + t * l, rapid = Math.max(smoothstep(24, 8, Math.abs(along - 62)), smoothstep(22, 6, Math.abs(along - 205))), off = (r() - 0.5) * (rapid > 0.3 ? 15 : 22); if (rapid < 0.3 && Math.abs(off) < 6 && r() < 0.85) continue; if (r() > 0.35 + rapid) continue; add(ax + (bx - ax) * t + (-(bz - az) / l) * off, az + (bz - az) * t + ((bx - ax) / l) * off, 0.22 + r() * r() * (0.9 + rapid)); }
    run += l;
  }
  for (let i = 0; i < 260; i++) { const a = r() * 6.283, cl = Math.sin(a * 5 + 1) * 0.5 + Math.sin(a * 11) * 0.5; if (cl < 0.1) continue; const d = LAKE.r + 2 + r() * 13; add(LAKE.x + Math.cos(a) * d, LAKE.z + Math.sin(a) * d, 0.25 + r() * r() * 2.1 * cl); }
  return (stones = out);
}

export const felledTrees = new Set<string>();

export interface Circle { x: number; z: number; r: number }

/** Trunks up to this radius are stepped over; thicker ones have to be walked round. */
const STEP_LOG = 0.3;
/** Top of a fallen trunk low enough to step onto, or -1e9. */
function logTop(x: number, z: number): number {
  let y = -1e9;
  const [cx, cz] = chunkOf(x, z);
  for (const l of getChunk(cx, cz).logs) {
    if (l.r > STEP_LOG || Math.abs(l.x - x) > 5 || Math.abs(l.z - z) > 5) continue;
    const sx = Math.sin(l.rot), sz = Math.cos(l.rot), t = (x - l.x) * sx + (z - l.z) * sz, d = Math.abs((x - l.x) * sz - (z - l.z) * sx);
    if (Math.abs(t) < l.len / 2 && d < l.r) y = Math.max(y, l.y + Math.tan(l.tilt) * t + Math.sqrt(l.r * l.r - d * d) * 0.9);
  }
  return y;
}

/** Solid circles (trees, rocks, POI buildings) near a point, for player collision. */
export function collidersNear(x: number, z: number): Circle[] {
  const out: Circle[] = [];
  const [cx, cz] = chunkOf(x, z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = getChunk(cx + dx, cz + dz);
    for (const t of c.trees) if (!felledTrees.has(t.id) && Math.abs(t.x - x) < 3 && Math.abs(t.z - z) < 3) out.push({ x: t.x, z: t.z, r: t.r });
    for (const r of c.rocks) if (Math.abs(r.x - x) < 4 && Math.abs(r.z - z) < 4) out.push({ x: r.x, z: r.z, r: r.r * 0.9 });
    for (const l of c.logs) if (l.r > STEP_LOG && Math.abs(l.x - x) < 9 && Math.abs(l.z - z) < 9) {
      const sx = Math.sin(l.rot), sz = Math.cos(l.rot), t = clamp((x - l.x) * sx + (z - l.z) * sz, -l.len / 2, l.len / 2);
      out.push({ x: l.x + sx * t, z: l.z + sz * t, r: l.r * 0.85 });
    }
  }
  for (const o of riverStones()) if (o.s > 0.5 && Math.abs(o.x - x) < 4 && Math.abs(o.z - z) < 4) out.push({ x: o.x, z: o.z, r: o.s * 0.62 });
  for (const o of poiSolids()) if (o.r && Math.abs(o.x - x) < 5 && Math.abs(o.z - z) < 5) out.push({ x: o.x, z: o.z, r: o.r });
  return out;
}

// ----- Buildings: oriented wall boxes and walkable floors -----
export interface Box { x: number; z: number; hw: number; hd: number }
export interface Building { x: number; z: number; rot: number; w: number; d: number; y: number; walls: Box[] }

const DOOR = 1.3;
/** Four walls with a doorway in the +z side, in local coordinates. */
export function roomWalls(w: number, d: number): Box[] {
  const t = 0.14, side = (w - DOOR) / 4;
  return [
    { x: 0, z: -d / 2, hw: w / 2, hd: t },
    { x: -w / 2, z: 0, hw: t, hd: d / 2 },
    { x: w / 2, z: 0, hw: t, hd: d / 2 },
    { x: -(DOOR / 2 + side), z: d / 2, hw: side, hd: t },
    { x: DOOR / 2 + side, z: d / 2, hw: side, hd: t },
  ];
}
/** Floor level for a building: just above the highest ground it covers. */
export function floorLevel(x: number, z: number, rot: number, w: number, d: number): number {
  let y = -1e9;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const [wx, wz] = toWorld({ x, z, rot }, (i * w) / 2, (j * d) / 2);
    y = Math.max(y, getHeight(wx, wz));
  }
  return y + 0.08;
}
export function toWorld(o: { x: number; z: number; rot: number }, lx: number, lz: number): [number, number] {
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  return [o.x + lx * c + lz * s, o.z - lx * s + lz * c];
}
export function toLocal(o: { x: number; z: number; rot: number }, wx: number, wz: number): [number, number] {
  const c = Math.cos(o.rot), s = Math.sin(o.rot), dx = wx - o.x, dz = wz - o.z;
  return [dx * c - dz * s, dx * s + dz * c];
}
export const CABIN = { w: 6, d: 5 };
export const STATION = { w: 8, d: 5.4 };
export function makeBuilding(x: number, z: number, rot: number, w: number, d: number): Building {
  return { x, z, rot, w, d, y: floorLevel(x, z, rot, w, d), walls: roomWalls(w, d) };
}
export const POI_ROT: Partial<Record<PoiKind, number>> = { cabin: 0.4, station: -0.3 };
let poiB: Building[] | null = null;
export function poiBuildings(): Building[] {
  if (!poiB) poiB = POIS.filter((p) => p.kind === 'cabin' || p.kind === 'station').map((p) => {
    const dim = p.kind === 'cabin' ? CABIN : STATION;
    return makeBuilding(p.x, p.z, POI_ROT[p.kind]!, dim.w, dim.d);
  });
  return poiB;
}
/** Cabins the player has finished; kept in sync by the store. */
export const builtCabins: Building[] = [];

/** Push a circle out of any building walls. */
export function resolveWalls(x: number, z: number, r: number): [number, number] {
  for (const list of [poiBuildings(), builtCabins]) for (const b of list) {
    if (Math.abs(b.x - x) > 9 || Math.abs(b.z - z) > 9) continue;
    let [lx, lz] = toLocal(b, x, z), hit = false;
    for (const w of b.walls) {
      const cx = clamp(lx, w.x - w.hw, w.x + w.hw), cz = clamp(lz, w.z - w.hd, w.z + w.hd);
      const dx = lx - cx, dz = lz - cz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      hit = true;
      if (d > 1e-5) { lx = cx + (dx / d) * r; lz = cz + (dz / d) * r; }
      else if (w.hw > w.hd) lz = w.z + Math.sign(lz - w.z || 1) * (w.hd + r);
      else lx = w.x + Math.sign(lx - w.x || 1) * (w.hw + r);
    }
    if (hit) [x, z] = toWorld(b, lx, lz);
  }
  return [x, z];
}
export function buildingAt(x: number, z: number): Building | null {
  for (const list of [poiBuildings(), builtCabins]) for (const b of list) {
    const [lx, lz] = toLocal(b, x, z);
    if (Math.abs(lx) < b.w / 2 && Math.abs(lz) < b.d / 2) return b;
  }
  return null;
}

/** The old fishing dock runs east from the shore out over the lake. */
export const DOCK = { x0: 60, x1: 92, z: -52, hw: 1.3, y: 0.62 };
export function onDock(x: number, z: number) { return x > DOCK.x0 && x < DOCK.x1 && Math.abs(z - DOCK.z) < DOCK.hw; }

/** What the player stands on: terrain, dock planks or a building floor. */
export function groundHeight(x: number, z: number): number {
  const h = getHeight(x, z);
  if (onDock(x, z)) return Math.max(h, DOCK.y);
  const b = buildingAt(x, z);
  return b ? Math.max(h, b.y) : h;
}
/** Ground for walking: also counts small fallen trunks as something to step up onto. */
export function walkHeight(x: number, z: number): number { const g = groundHeight(x, z); return buildingAt(x, z) ? g : Math.max(g, logTop(x, z)); }

/** Height of the rendered terrain triangle at a point (slightly smoother than getHeight). */
export function meshHeight(x: number, z: number): number {
  const [cx, cz] = chunkOf(x, z), c = getChunk(cx, cz), step = CHUNK_SIZE / (CHUNK_RES - 1);
  const u = (x - cx * CHUNK_SIZE) / step, v = (z - cz * CHUNK_SIZE) / step;
  const i = Math.min(CHUNK_RES - 2, Math.floor(u)), j = Math.min(CHUNK_RES - 2, Math.floor(v)), fx = u - i, fz = v - j;
  const k = j * CHUNK_RES + i, a = c.heights[k], b = c.heights[k + 1], d = c.heights[k + CHUNK_RES], e = c.heights[k + CHUNK_RES + 1];
  return fx + fz < 1 ? a + (b - a) * fx + (d - a) * fz : e + (d - e) * (1 - fx) + (b - e) * (1 - fz);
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
    if (Math.hypot(p.x - x, p.z - z) < (p.kind === 'cave' || p.kind === 'spring' ? 18 : 30)) return p;
  }
  return null;
}

export function shoreFacingLake(x: number, z: number): boolean {
  return Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 12;
}
