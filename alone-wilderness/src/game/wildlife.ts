// Wildlife simulation: herd behaviour, detection, predators, tracks. Runs outside React for speed.
import { WATER_Y } from './constants';
import { collidersNear, getHeight, regionAt } from './world';
import type { Region } from './world';
import { mulberry } from './rng';

export type Species = 'deer' | 'elk' | 'rabbit' | 'bear' | 'wolf' | 'grouse';

export interface SpeciesDef {
  name: string;
  hp: number;
  walk: number;
  run: number;
  detect: number;         // base detection distance (m)
  predator: boolean;
  meat: string;
  meatQty: number;
  hide: number;
  color: number;
  body: [number, number, number]; // length, height, width (metres)
  regions: Region[];
  herd: [number, number];
  maxCount: number;
  active: 'day' | 'night' | 'any';
  dmg: number;
}

export const SPECIES: Record<Species, SpeciesDef> = {
  deer: { name: 'White-tailed Deer', hp: 40, walk: 1.2, run: 6.8, detect: 26, predator: false, meat: 'venison_raw', meatQty: 4, hide: 1, color: 0x8a6a4a, body: [1.3, 0.9, 0.4], regions: ['evergreen', 'deep', 'lake', 'riverlands'], herd: [2, 4], maxCount: 12, active: 'any', dmg: 0 },
  elk: { name: 'Elk', hp: 95, walk: 1.0, run: 7.6, detect: 32, predator: false, meat: 'venison_raw', meatQty: 7, hide: 2, color: 0x6b4f37, body: [1.9, 1.5, 0.7], regions: ['highlands', 'deep'], herd: [2, 4], maxCount: 6, active: 'day', dmg: 0 },
  rabbit: { name: 'Snowshoe Hare', hp: 6, walk: 1.0, run: 6.0, detect: 14, predator: false, meat: 'rabbit_raw', meatQty: 1, hide: 0, color: 0x86694a, body: [0.45, 0.3, 0.25], regions: ['evergreen', 'lake', 'riverlands', 'forgotten'], herd: [1, 2], maxCount: 12, active: 'any', dmg: 0 },
  bear: { name: 'Black Bear', hp: 190, walk: 0.9, run: 6.5, detect: 18, predator: true, meat: 'venison_raw', meatQty: 6, hide: 2, color: 0x2a231d, body: [1.6, 1.1, 0.8], regions: ['evergreen', 'deep', 'forgotten'], herd: [1, 1], maxCount: 3, active: 'any', dmg: 20 },
  wolf: { name: 'Grey Wolf', hp: 48, walk: 1.5, run: 8.2, detect: 30, predator: true, meat: 'venison_raw', meatQty: 3, hide: 1, color: 0x7d7a74, body: [1.2, 0.75, 0.35], regions: ['deep', 'highlands', 'forgotten'], herd: [3, 3], maxCount: 6, active: 'night', dmg: 12 },
  grouse: { name: 'Spruce Grouse', hp: 3, walk: 0.7, run: 5.5, detect: 12, predator: false, meat: 'grouse_raw', meatQty: 1, hide: 0, color: 0x4a3b2c, body: [0.3, 0.2, 0.2], regions: ['evergreen', 'riverlands'], herd: [1, 2], maxCount: 8, active: 'day', dmg: 0 },
};

export type AState = 'idle' | 'graze' | 'walk' | 'alert' | 'flee' | 'stalk' | 'charge' | 'rest' | 'fly' | 'dead';

export interface Animal {
  id: number;
  sp: Species;
  x: number; z: number; y: number;
  hd: number;
  state: AState;
  timer: number;
  tx: number; tz: number;
  hp: number;
  cd: number;
  pack: number;
  provoked: number;
  bob: number;
  trackT: number;
  flyY: number;
  bleed: number;   // health lost per second from an arrow or spear wound
  calm: number;    // predator cool-off after biting
}

export interface Track { id: number; x: number; z: number; sp: Species; life: number; hd: number; blood: boolean; read?: boolean }
export const TRACK_LIFE = 420;

export const animals: Animal[] = [];
export const tracks: Track[] = [];
export const MAX_TRACKS = 260;
let seq = 1;
let spawnTimer = 0;
let rng = mulberry(9001);

export interface AnimalCtx {
  px: number; pz: number; noise: number; night: boolean; hour: number;
  fires: { x: number; z: number }[]; playerArmed: boolean; trackingLevel: number; dt: number;
}
export interface AnimalEvent { kind: 'flee' | 'bite' | 'charge' | 'alarm' | 'stalk' | 'howl' | 'bledout'; animal?: Animal; sp: Species; dmg?: number; x: number; z: number }

export function speciesActive(sp: Species, hour: number): boolean {
  const def = SPECIES[sp];
  if (def.active === 'any') return true;
  const day = hour >= 6 && hour < 19;
  return def.active === 'day' ? day : !day;
}

function randDir(): number { return rng() * Math.PI * 2; }

function spawnGroup(px: number, pz: number, sp: Species) {
  const def = SPECIES[sp];
  const ang = rng() * Math.PI * 2;
  const dist = 55 + rng() * 60;
  const cx = px + Math.cos(ang) * dist, cz = pz + Math.sin(ang) * dist;
  const region = regionAt(cx, cz);
  if (!def.regions.includes(region)) return;
  const h = getHeight(cx, cz);
  if (h < WATER_Y + 0.6) return;
  const count = def.herd[0] + Math.floor(rng() * (def.herd[1] - def.herd[0] + 1));
  const pack = sp === 'wolf' ? seq : 0;
  for (let i = 0; i < count; i++) {
    const x = cx + (rng() - 0.5) * 6, z = cz + (rng() - 0.5) * 6;
    animals.push({
      id: seq++, sp, x, z, y: getHeight(x, z), hd: randDir(),
      state: sp === 'wolf' ? 'rest' : 'graze', timer: 2 + rng() * 6,
      tx: x, tz: z, hp: def.hp, cd: 0, pack, provoked: 0, bob: rng() * 6, trackT: 0, flyY: 0, bleed: 0, calm: 0,
    });
  }
}

export function pickSpeciesFor(region: Region, hour: number): Species | null {
  const options: Species[] = (['deer', 'elk', 'rabbit', 'bear', 'wolf', 'grouse'] as Species[])
    .filter((s) => SPECIES[s].regions.includes(region) && speciesActive(s, hour));
  if (!options.length) return null;
  return options[Math.floor(rng() * options.length)];
}

export function spawnAnimals(px: number, pz: number, hour: number, dt: number) {
  spawnTimer -= dt;
  // despawn far animals
  for (let i = animals.length - 1; i >= 0; i--) {
    const a = animals[i];
    if (Math.hypot(a.x - px, a.z - pz) > 180 || a.state === 'dead' && a.timer < 0) animals.splice(i, 1);
  }
  if (spawnTimer > 0 || animals.length > 60) return;
  spawnTimer = 0.6;
  const ang = rng() * Math.PI * 2;
  const dist = 60 + rng() * 55;
  const region = regionAt(px + Math.cos(ang) * dist, pz + Math.sin(ang) * dist);
  const sp = pickSpeciesFor(region, hour);
  if (!sp) return;
  const existing = animals.filter((a) => a.sp === sp).length;
  if (existing >= SPECIES[sp].maxCount) return;
  spawnGroup(px, pz, sp);
}

function moveToward(a: Animal, tx: number, tz: number, speed: number, dt: number) {
  const dx = tx - a.x, dz = tz - a.z;
  const d = Math.hypot(dx, dz) || 1;
  const desired = Math.atan2(dx, dz);
  let diff = desired - a.hd;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  a.hd += diff * Math.min(1, dt * 4);
  const step = Math.min(d, speed * dt);
  const nx = a.x + Math.sin(a.hd) * step;
  const nz = a.z + Math.cos(a.hd) * step;
  if (getHeight(nx, nz) < WATER_Y + 0.2) {
    // turn away from water
    a.tx = a.x - Math.sin(a.hd) * 10; a.tz = a.z - Math.cos(a.hd) * 10;
    a.hd += 1.6;
    return;
  }
  a.x = nx; a.z = nz;
}

export function updateAnimals(ctx: AnimalCtx): AnimalEvent[] {
  const events: AnimalEvent[] = [];
  const dt = ctx.dt;
  for (const a of animals) {
    const def = SPECIES[a.sp];
    if (a.state === 'dead') { a.timer -= dt; continue; }
    a.cd = Math.max(0, a.cd - dt);
    a.provoked = Math.max(0, a.provoked - dt);
    a.calm = Math.max(0, a.calm - dt);
    if (a.bleed > 0) {
      a.hp -= a.bleed * dt;
      if (a.hp <= 0) { events.push({ kind: 'bledout', sp: a.sp, x: a.x, z: a.z, animal: a }); continue; }
    }
    const dx = ctx.px - a.x, dz = ctx.pz - a.z;
    const d = Math.hypot(dx, dz);
    const playerByFire = ctx.fires.some((f) => Math.hypot(f.x - ctx.px, f.z - ctx.pz) < 6);
    const fireNear = ctx.fires.some((f) => Math.hypot(f.x - a.x, f.z - a.z) < 9);

    if (a.state === 'fly') {
      a.flyY += dt * 6;
      a.timer -= dt;
      a.y = getHeight(a.x, a.z) + a.flyY;
      a.x += Math.sin(a.hd) * 4 * dt;
      a.z += Math.cos(a.hd) * 4 * dt;
      if (a.timer < 0) a.state = 'dead', a.timer = -1;
      continue;
    }

    // Prey: detection and fleeing
    if (!def.predator) {
      const nightFactor = ctx.night ? 0.7 : 1;
      const noiseFactor = 0.35 + ctx.noise * 0.9;
      const detectR = def.detect * noiseFactor * nightFactor;
      if (a.state !== 'flee' && a.state !== 'alert' && d < detectR) {
        a.state = 'alert';
        a.timer = a.sp === 'grouse' ? 0.2 : 0.8 + rng() * 1.2; // a moment of stillness: the hunter's window
        events.push({ kind: 'alarm', sp: a.sp, x: a.x, z: a.z });
      }
      if (a.state === 'alert') {
        a.timer -= dt;
        if (a.sp === 'grouse') {
          a.state = 'fly'; a.timer = 9; a.hd = Math.atan2(a.x - ctx.px, a.z - ctx.pz);
          events.push({ kind: 'flee', sp: a.sp, x: a.x, z: a.z });
          continue;
        }
        if (a.timer <= 0) {
          a.state = 'flee';
          a.timer = 10 + rng() * 6;
          const away = Math.atan2(a.x - ctx.px, a.z - ctx.pz);
          a.tx = a.x + Math.sin(away) * 60;
          a.tz = a.z + Math.cos(away) * 60;
          events.push({ kind: 'flee', sp: a.sp, x: a.x, z: a.z });
        }
        continue;
      }
      if (a.state === 'flee') {
        a.timer -= dt;
        moveToward(a, a.tx, a.tz, def.run, dt);
        if (a.timer <= 0 || d > 80) a.state = 'idle', a.timer = 4 + rng() * 6;
      }
    } else if (def.predator) {
      if (a.sp === 'wolf') {
        const huntHour = ctx.night || a.provoked > 0;
        if (a.calm > 0) {
          // Having bitten, a wolf backs off and circles before trying again.
          const away = Math.atan2(a.x - ctx.px, a.z - ctx.pz) + 0.9;
          if (d < 22) moveToward(a, a.x + Math.sin(away) * 12, a.z + Math.cos(away) * 12, def.run * 0.55, dt);
          a.state = 'walk'; a.timer = 2; a.tx = a.x; a.tz = a.z;
        } else if (huntHour && !fireNear && !playerByFire && d < 42 && (!ctx.playerArmed || a.provoked > 0)) {
          if (a.state !== 'charge' && a.state !== 'stalk') {
            a.state = 'stalk';
            events.push({ kind: 'stalk', sp: a.sp, x: a.x, z: a.z });
          }
          if (d < 9) {
            a.state = 'charge';
            a.timer = 2.5;
          }
        } else if (ctx.playerArmed && d < 4.5) {
          a.state = 'flee'; a.timer = 6; const away = Math.atan2(a.x - ctx.px, a.z - ctx.pz);
          a.tx = a.x + Math.sin(away) * 40; a.tz = a.z + Math.cos(away) * 40;
        } else if (!huntHour && a.state !== 'flee' && a.state !== 'rest') {
          a.state = 'rest'; a.timer = 20;
        } else if (fireNear && a.state !== 'flee') {
          a.state = 'flee'; a.timer = 8; const away = Math.atan2(a.x - ctx.px, a.z - ctx.pz);
          a.tx = a.x + Math.sin(away) * 40; a.tz = a.z + Math.cos(away) * 40;
        }
        if (a.state === 'stalk') moveToward(a, ctx.px, ctx.pz, def.walk * 1.3, dt);
        if (a.state === 'charge') {
          a.timer -= dt;
          moveToward(a, ctx.px, ctx.pz, def.run, dt);
          if (d < 1.8 && a.cd <= 0) {
            a.cd = 1.4; a.calm = 5 + rng() * 4;
            events.push({ kind: 'bite', sp: a.sp, dmg: def.dmg + rng() * 4, x: a.x, z: a.z });
          }
          if (a.timer <= 0) a.state = 'stalk';
        }
        if (a.state === 'flee') {
          a.timer -= dt;
          moveToward(a, a.tx, a.tz, def.run * 0.8, dt);
          if (a.timer <= 0) a.state = 'rest', a.timer = 10;
        }
        if (a.state === 'rest') {
          a.timer -= dt;
          if (a.timer <= 0 && huntHour) { a.state = 'idle'; a.timer = 1; }
          if (huntHour && d < 150 && rng() < dt * 0.012) events.push({ kind: 'howl', sp: a.sp, x: a.x, z: a.z });
        }
      } else {
        // bear: defensive when provoked or surprised at close range; otherwise roams
        if (a.state !== 'charge' && (a.provoked > 0 || (d < 5 && a.calm <= 0 && rng() < 0.35 * dt))) {
          a.state = 'charge'; a.timer = 6; a.provoked = 0;
          events.push({ kind: 'charge', sp: a.sp, x: a.x, z: a.z });
        }
        if (a.state === 'charge') {
          a.timer -= dt;
          moveToward(a, ctx.px, ctx.pz, def.run, dt);
          if (d < 2.2 && a.cd <= 0) {
            a.cd = 2.0; a.calm = 14; a.state = 'idle'; a.timer = 0;
            events.push({ kind: 'bite', sp: a.sp, dmg: def.dmg, x: a.x, z: a.z });
          }
          if (a.state === 'charge' && (a.timer <= 0 || d > 30)) a.state = 'idle', a.timer = 6;
        } else if (d < 14) {
          // back away from the player when close but not charged
          const away = Math.atan2(a.x - ctx.px, a.z - ctx.pz);
          moveToward(a, a.x + Math.sin(away) * 20, a.z + Math.cos(away) * 20, def.walk * 1.5, dt);
        }
      }
    }

    // Idle roaming
    if (a.state === 'idle' || a.state === 'graze' || a.state === 'walk') {
      a.timer -= dt;
      if (a.timer <= 0) {
        const r = rng();
        if (!def.predator && r < 0.45) {
          a.state = 'graze'; a.timer = 5 + rng() * 10;
        } else {
          a.state = 'walk';
          const ang = randDir();
          const len = 6 + rng() * 14;
          a.tx = a.x + Math.cos(ang) * len; a.tz = a.z + Math.sin(ang) * len;
          a.timer = 8;
        }
      }
      if (a.state === 'walk') {
        moveToward(a, a.tx, a.tz, def.walk, dt);
        if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.8 || a.timer <= 0) { a.state = 'idle'; a.timer = 3 + rng() * 5; }
      }
    }
    if (a.state === 'rest' && a.sp !== 'wolf') a.state = 'idle';

    // Walk around trunks and boulders instead of through them (only where anyone could see)
    if (d < 70 && a.state !== 'rest' && a.state !== 'graze') {
      const pad = Math.min(0.4, def.body[2] * 0.5);
      for (const c of collidersNear(a.x, a.z)) {
        const ox = a.x - c.x, oz = a.z - c.z, od = Math.hypot(ox, oz), min = c.r + pad;
        if (od < min && od > 1e-4) { a.x = c.x + (ox / od) * min; a.z = c.z + (oz / od) * min; }
      }
    }
    // Tracks when moving
    a.y = getHeight(a.x, a.z);
    a.bob += dt * (a.state === 'walk' || a.state === 'flee' || a.state === 'charge' || a.state === 'stalk' ? 9 : 0);
    a.trackT -= dt;
    if (a.trackT <= 0 && (a.state === 'walk' || a.state === 'flee' || a.state === 'stalk')) {
      a.trackT = a.bleed > 0 ? 0.7 : 2.2;
      if (d < 70) {
        tracks.push({ id: seq++, x: a.x, z: a.z, sp: a.sp, life: TRACK_LIFE, hd: a.hd, blood: a.bleed > 0 });
        if (tracks.length > MAX_TRACKS) tracks.shift();
      }
    }
  }
  for (let i = tracks.length - 1; i >= 0; i--) {
    tracks[i].life -= dt;
    if (tracks[i].life <= 0) tracks.splice(i, 1);
  }
  return events;
}

export function animalInFront(px: number, pz: number, yaw: number, range: number, cone: number) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let best: Animal | null = null;
  let bestD = range;
  for (const a of animals) {
    if (a.state === 'dead') continue;
    const dx = a.x - px, dz = a.z - pz;
    const d = Math.hypot(dx, dz);
    if (d > range) continue;
    const dot = (dx * fx + dz * fz) / (d || 1);
    if (dot < Math.cos(cone)) continue;
    if (d < bestD) { bestD = d; best = a; }
  }
  return best;
}

/** A sudden nearby sound (a missed arrow landing) puts prey to flight. */
export function alertNear(x: number, z: number, r: number) {
  for (const a of animals) {
    if (SPECIES[a.sp].predator || a.state === 'dead' || a.state === 'flee' || a.state === 'fly') continue;
    if (Math.hypot(a.x - x, a.z - z) < r) { a.state = 'alert'; a.timer = 0.3; }
  }
}

export function killAnimal(a: Animal) {
  a.state = 'dead';
  a.timer = 1.5;
}

export function resetAnimals() {
  animals.length = 0;
  tracks.length = 0;
  rng = mulberry(Math.floor(Math.random() * 100000) + 1);
}

