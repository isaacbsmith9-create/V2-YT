// Per-frame world simulation. Runs from the render loop but writes to the store at a throttled rate.
import { AUTOSAVE_SEC, GAME_HOUR_REAL_SEC, INTERACT_RANGE, WATER_Y } from './constants';
import { P, updatePlayer } from './player';
import type { PlayerEvents } from './player';
import { useGame, pushMessage, addJournal } from './store';
import type { Structure, Carcass, Drop } from './store';
import type { EnvSample } from './survival';
import { baseAmbient, stepVitals, warningsFor } from './survival';
import type { Vitals } from './survival';
import { WEATHER, pickNextWeather, weatherDuration } from './weather';
import { updateAnimals, spawnAnimals, SPECIES } from './wildlife';
import type { AnimalEvent, Track } from './wildlife';
import { audio } from './audio';
import { chunkOf, getChunk, getHeight, regionAt, felledTrees, nearWater, discoverPoi, POIS, onDock, buildingAt, poiBuildings, toWorld, riverDistance, LAKE, FALLS } from './world';
import type { Pickup, Tree } from './world';
import { rng01 } from './rng';
import {
  discoverNearby, fireWarmthAt, invCount, invRemove, invWeight, saveTo, shelteredAt, timeStr, skillLvl, addXp, spoilTick, strikeAnimal, slay,
  dropAt, fireAction, nearestTrack, falling, cabinProgress, BUSH_REGROW_H, itemLabel,
} from './actions';
import { stepProjectiles } from './projectiles';
import { currentTip, TIPS } from './tips';
import { ITEMS } from './items';

export interface Target {
  kind: 'pickup' | 'tree' | 'carcass' | 'structure' | 'water' | 'spring' | 'drop' | 'track' | 'bed' | 'radio';
  label: string;
  pickup?: Pickup;
  tree?: Tree;
  carcass?: Carcass;
  structure?: Structure;
  drop?: Drop;
  track?: Track;
}

export const lightning = { t: 0, strength: 0 };
export const sim = {
  target: null as Target | null,
  lastSaveSec: 0,
};

let uiAcc = 0;
let interactAcc = 0;
let discoverAcc = 0;
let exploreAcc = 0;
let slowAcc = 0;
let lastFlags: Record<string, boolean> = {};

export function sampleEnvAt(hour: number, x: number, z: number, kind: keyof typeof WEATHER, rain: number, wind: number): EnvSample {
  const sheltered = shelteredAt(x, z);
  const indoors = !!buildingAt(x, z);
  const fireHeat = fireWarmthAt(x, z);
  const warmth = fireHeat + (indoors ? 5 : sheltered ? 1.5 : 0);
  const s = useGame.getState();
  const eq = s.equip;
  const items = ['head', 'body', 'legs', 'feet', 'outer'] as const;
  let insulation = 0;
  for (const slot of items) {
    const id = eq[slot];
    if (id) insulation += ITEMS[id]?.insulation ?? 0;
  }
  const outerW = eq.outer ? ITEMS[eq.outer]?.waterproof ?? 0 : 0;
  const feetW = eq.feet ? ITEMS[eq.feet]?.waterproof ?? 0 : 0;
  const waterproof = Math.min(1, Math.max(outerW, feetW * 0.5));
  const altitude = Math.max(0, getHeight(x, z) - 40);
  const ambient = baseAmbient(hour) + WEATHER[kind].temp - altitude * 0.006;
  return {
    ambient,
    warmth,
    rain: sheltered ? rain * 0.08 : rain,
    wind: indoors ? 0 : sheltered ? wind * 0.3 : wind,
    insulation,
    waterproof,
    sheltered,
    alone: true,
    night: hour < 6 || hour >= 19,
    fireNear: fireHeat > 0.5,
  };
}

export function findTarget(): Target | null {
  const s = useGame.getState();
  const yaw = P.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const inFront = (x: number, z: number, cone: number) => {
    const dx = x - P.x, dz = z - P.z;
    const d = Math.hypot(dx, dz) || 1;
    return (dx * fx + dz * fz) / d >= cone;
  };
  // Carcasses
  for (const c of s.carcasses) {
    if (Math.hypot(c.x - P.x, c.z - P.z) < 2.4 && inFront(c.x, c.z, 0.2)) return { kind: 'carcass', label: `Butcher ${SPECIES[c.sp as keyof typeof SPECIES].name.toLowerCase()} (E)`, carcass: c };
  }
  // Loose items on the ground
  {
    let best: Drop | null = null, bd = INTERACT_RANGE;
    for (const d of s.drops) {
      const r = Math.hypot(d.x - P.x, d.z - P.z);
      if (r < bd && (r < 0.9 || inFront(d.x, d.z, 0.5))) { bd = r; best = d; }
    }
    if (best) return { kind: 'drop', label: `Pick up ${best.qty > 1 ? `${best.qty}× ` : ''}${itemLabel(best.item).toLowerCase()} (E)`, drop: best };
  }
  // Ranger station radio, on the desk at the back wall
  for (const b of poiBuildings()) {
    if (b.w < 7) continue;
    const [rx, rz] = toWorld(b, 2.4, -2.1);
    if (Math.hypot(rx - P.x, rz - P.z) < 2.2 && inFront(rx, rz, 0.3)) return { kind: 'radio', label: invCount('battery') && invCount('fuse') ? 'Repair and use the radio (E)' : 'Examine the radio (E)' };
  }
  // Structures
  // Whatever the player is most squarely facing wins; distance only breaks near-ties.
  let st: Structure | null = null, score = -1e9;
  for (const x of s.structures) {
    if (x.kind === 'cabin') continue;
    const dx = x.x - P.x, dz = x.z - P.z, r = Math.hypot(dx, dz);
    if (r > 2.8) continue;
    const facing = r < 0.5 ? 1 : (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / r;
    if (facing > 0.3 && facing - r * 0.12 > score) { score = facing - r * 0.12; st = x; }
  }
  st ??= s.structures.find((x) => x.kind === 'cabin' && !!x.need && Math.hypot(x.x - P.x, x.z - P.z) < 5.2) ?? null;
  if (st) {
    let label = '';
    if (st.kind === 'fire') label = { light: 'Light fire (E)', cook: 'Cook and boil (E)', feed: 'Add firewood (E)', warm: 'Check fire (E)' }[fireAction(st)];
    if (st.kind === 'leanto') label = 'Rest in shelter (E)';
    if (st.kind === 'cache') label = 'Open storage cache (E)';
    if (st.kind === 'chest') label = 'Open chest (E)';
    if (st.kind === 'bench') label = 'Use workbench (E)';
    if (st.kind === 'rack') label = st.rack?.some((r) => r.prog >= 1) ? 'Take dried meat (E)' : st.rack?.length ? 'Check drying rack (E)' : 'Hang meat to dry (E)';
    if (st.kind === 'snare') label = 'Check snare (E)';
    if (st.kind === 'cabin') label = `Build cabin — ${Math.round(cabinProgress(st) * 100)}% (E)`;
    return { kind: 'structure', label, structure: st };
  }
  // A bunk in any finished cabin
  const inside = buildingAt(P.x, P.z);
  if (inside && inside.w < 7) {
    const [bx, bz] = toWorld(inside, -2, -1.2);
    if (Math.hypot(bx - P.x, bz - P.z) < 1.9 && inFront(bx, bz, 0.2)) return { kind: 'bed', label: 'Sleep in the bunk (E)' };
  }
  // Trees for hatchet
  if (s.held === 'hatchet') {
    const [cx, cz] = chunkOf(P.x, P.z);
    let best: Tree | null = null, bd = 3.0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      for (const t of getChunk(cx + dx, cz + dz).trees) {
        if (felledTrees.has(t.id)) continue;
        const d = Math.hypot(t.x - P.x, t.z - P.z) - t.r;
        if (d < bd && inFront(t.x, t.z, 0.75)) { bd = d; best = t; }
      }
    }
    if (best) return { kind: 'tree', label: 'Chop tree (Click or Enter)', tree: best };
  }
  // Pickups
  {
    const [cx, cz] = chunkOf(P.x, P.z);
    let best: Pickup | null = null, bd = INTERACT_RANGE;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      for (const p of getChunk(cx + dx, cz + dz).pickups) {
        const g = s.gathered[p.id];
        if (g !== undefined) {
          const isBush = p.type === 'blueberry_bush';
          if (!(isBush && s.day * 24 + s.hour - g >= BUSH_REGROW_H)) continue;
        }
        const d = Math.hypot(p.x - P.x, p.z - P.z);
        if (d < bd && inFront(p.x, p.z, 0.55)) { bd = d; best = p; }
      }
    }
    if (best) {
      const name = best.type === 'blueberry_bush' ? 'blueberries' : itemLabel(best.type).toLowerCase();
      return { kind: 'pickup', label: `Gather ${name} (E)`, pickup: best };
    }
  }
  const track = nearestTrack(1.8);
  if (track) return { kind: 'track', label: 'Study tracks (E)', track };
  // Hidden spring: clean drinking water
  const spring = POIS.find((p) => p.kind === 'spring');
  if (spring && Math.hypot(spring.x - P.x, spring.z - P.z) < 6) return { kind: 'spring', label: invCount('bottle_empty') ? 'Fill bottle from the clean spring (E)' : 'Drink from the clean spring (E)' };
  // Water and fishing spot
  if (s.held === 'fishing_rod' && (nearWater(P.x, P.z, 2.6) || onDock(P.x, P.z))) {
    const ax = P.x - Math.sin(P.yaw) * 2.2, az = P.z - Math.cos(P.yaw) * 2.2;
    if (getHeight(ax, az) < WATER_Y - 0.2) {
      if (s.fishing.state === 'idle') return { kind: 'water', label: 'Cast the line (E)' };
      if (s.fishing.state === 'wait') return { kind: 'water', label: 'Reel in (E)' };
      return { kind: 'water', label: 'Set the hook — reel in now! (E)' };
    }
  }
  if (nearWater(P.x, P.z, 2.0)) {
    const ax = P.x - Math.sin(P.yaw) * 1.6, az = P.z - Math.cos(P.yaw) * 1.6;
    if (getHeight(ax, az) < WATER_Y - 0.15) {
      return { kind: 'water', label: invCount('bottle_empty') ? 'Fill bottle — untreated (E)' : 'Drink from the water — risky (E)' };
    }
  }
  return null;
}

function sumCarry(): number {
  return invWeight(useGame.getState().inv);
}

function applyVitals(dt: number, events: PlayerEvents) {
  const s = useGame.getState();
  const hourDelta = dt / GAME_HOUR_REAL_SEC;
  const env = sampleEnvAt(s.hour, P.x, P.z, s.weather.kind, s.weather.rain, s.weather.wind + s.weather.gust);
  const act = { moving: P.moving, sprint: P.sprint, carryKg: sumCarry(), sleeping: false };
  let v: Vitals = stepVitals(s.vitals, env, act, hourDelta);
  // Stamina is a real-time reserve
  const staminaRegen = P.sprint ? -22 : P.moving > 0.05 ? 7 : 16;
  const stressMul = v.stress > 70 ? 0.5 : 1;
  v.stamina = Math.max(0, Math.min(100, v.stamina + (staminaRegen * (P.sprint ? 1 : stressMul)) * dt));
  if (P.sprint && v.stamina <= 0) v.stamina = 0;
  if (events.slip) {
    if (Math.random() < 0.45) {
      v.bleeding = Math.min(3, v.bleeding + 1);
      pushMessage('You slip on loose rock and tear your skin!', 'bad');
    } else {
      v.sprain = Math.max(v.sprain, 1.2);
      pushMessage('You twist your ankle. Walk carefully.', 'bad');
    }
    v.health = Math.max(0, v.health - 4);
  }
  if (events.swim) {
    v.wetness = Math.min(100, v.wetness + 18);
    if (Math.random() < 0.18) {
      const carried = s.inv.filter((x) => x.qty > 0 && ITEMS[x.id]?.cat !== 'clue' && x.id !== 'bottle_empty');
      if (carried.length) {
        const pick = carried[Math.floor(rng01() * carried.length)];
        invRemove(pick.id, 1);
        pushMessage(`The current takes a ${ITEMS[pick.id].name.toLowerCase()} downstream!`, 'bad');
      }
    }
    pushMessage('The current is strong here. Keep your footing.', 'warn');
  }
  // Danger messages on transitions
  const flags: Record<string, boolean> = {
    cold: v.core < 35.5, starving: v.fullness < 12, thirsty: v.hydration < 15, sick: v.illness > 45, bleed: v.bleeding > 0, exhausted: v.energy < 12,
  };
  const msgs: Record<string, string> = {
    cold: 'You are shivering. Get warm or find shelter.',
    starving: 'Your stomach is empty. You need food.',
    thirsty: 'Your mouth is dry. Water is a priority.',
    sick: 'Fever and cramps. Rest and use yarrow if you have it.',
    exhausted: 'You can barely keep moving.',
  };
  for (const k of Object.keys(flags)) {
    if (flags[k] && !lastFlags[k] && msgs[k]) pushMessage(msgs[k], 'warn');
  }
  lastFlags = flags;
  useGame.setState({ vitals: v, env });
  if (v.health <= 0 && !s.dead) {
    const cause = v.bleeding > 0 ? 'Blood loss' : v.core < 34.5 ? 'Hypothermia' : v.hydration < 5 ? 'Dehydration' : v.fullness < 5 ? 'Starvation' : v.illness > 60 ? 'Illness' : 'Exhaustion';
    useGame.setState({ dead: true, deathCause: cause, screen: 'dead' });
  }
}

/** Sleep or rest: fast-forwards time while applying the survival model in minute steps. */
export function startRest(): boolean {
  const s = useGame.getState();
  if (s.sleeping || s.screen !== 'playing') return false;
  if (s.env.fireNear === false && !s.env.sheltered && s.env.rain > 0.3) {
    pushMessage('Rain is soaking you. Sleep in a shelter if you can.', 'warn');
  }
  const h = s.hour;
  const night = h >= 19 || h < 5.5;
  const hours = night ? (h < 6 ? 6.5 - h : 24 - h + 6.5) : 2;
  P.drawing = false;
  useGame.setState({ sleeping: true });
  pushMessage(night ? 'You settle in to sleep until dawn.' : 'You rest for a couple of hours.', 'info');
  const session = s.seed + s.playSec; // a load or new game during the fade cancels the rest
  window.setTimeout(() => {
    const n = useGame.getState();
    if (n.sleeping && n.inGame && Math.abs(n.seed + n.playSec - session) < 5) fastForward(hours);
  }, 1400);
  return true;
}

/** Burn fuel in every lit fire for a span of game hours. Returns how many went out. */
function burnFires(hours: number, rain: number): number {
  const s = useGame.getState();
  if (!s.structures.some((x) => x.kind === 'fire' && x.lit)) return 0;
  let out = 0;
  const structures = s.structures.map((x) => {
    if (x.kind !== 'fire' || !x.lit) return x;
    const fuel = (x.fuel ?? 0) - hours * (rain > 0.3 && !shelteredAt(x.x, x.z) ? 2.2 : 1);
    if (fuel > 0) return { ...x, fuel };
    out += 1;
    return { ...x, lit: false, fuel: 0 };
  });
  useGame.setState({ structures });
  return out;
}

export function fastForward(hours: number) {
  const steps = Math.max(1, Math.round(hours * 60));
  const s = useGame.getState();
  let v = s.vitals;
  let hour = s.hour, day = s.day, kind = s.weather.kind, rain = s.weather.rain, wind = s.weather.wind, timer = s.weather.timer;
  let woke = '';
  for (let i = 0; i < steps; i++) {
    hour += 1 / 60;
    if (hour >= 24) { hour -= 24; day += 1; }
    timer -= GAME_HOUR_REAL_SEC / 60;
    if (timer <= 0) {
      kind = pickNextWeather(kind, Math.floor(rng01() * 1e9));
      timer = weatherDuration(Math.floor(rng01() * 1e9));
    }
    rain += (WEATHER[kind].rain - rain) * 0.05;
    wind += (WEATHER[kind].wind - wind) * 0.05;
    if (i % 10 === 9) burnFires(10 / 60, rain);
    const env = sampleEnvAt(hour, P.x, P.z, kind, rain, wind);
    const before = v;
    v = stepVitals(v, env, { moving: 0, sprint: false, carryKg: 0, sleeping: true }, 1 / 60);
    // The body wakes you before sleep becomes fatal. Each reason fires once, on the way down.
    if (v.core < 34.6 && before.core >= 34.6) woke = 'You wake shivering. Get warm before you sleep again.';
    else if (v.hydration < 8 && before.hydration >= 8) woke = 'Thirst wakes you. You need water.';
    else if (v.fullness < 4 && before.fullness >= 4) woke = 'Hunger pains wake you.';
    else if (v.health < 25 && before.health >= 25) woke = 'Something is badly wrong. You force yourself awake.';
    if (woke || v.health <= 0) break;
  }
  const slept = (day - s.day) * 24 + hour - s.hour;
  spoilTick(slept);
  useGame.setState((x) => ({
    hour, day, vitals: { ...v, stamina: 100 }, sleeping: false,
    weather: { ...x.weather, kind, rain, wind, timer, cloud: WEATHER[kind].cloud, fog: WEATHER[kind].fog },
  }));
  if (v.health <= 0) { useGame.setState({ dead: true, deathCause: 'Exposure during rest', screen: 'dead' }); return; }
  pushMessage(woke || `You wake. It is ${timeStr(hour)} on day ${day}.`, woke ? 'bad' : 'good');
  if (hours > 4 && !woke) {
    addJournal(`Day ${day}`, rain > 0.3 ? 'Rain on the roof all night. I slept anyway.' : v.core < 36 ? 'A cold night. I need a better fire, or better walls.' : 'Slept through. The valley was quiet when I woke.', 'survival');
    audio.play('chord');
  }
}

function updateWeather(dt: number) {
  const s = useGame.getState();
  const w = { ...s.weather };
  w.timer -= dt;
  if (w.timer <= 0) {
    w.kind = pickNextWeather(w.kind, Math.floor(rng01() * 1e9));
    w.timer = weatherDuration(Math.floor(rng01() * 1e9));
    const p = WEATHER[w.kind];
    if (p.lightning) pushMessage('A storm is rolling in. Shelter before dark.', 'warn');
    else if (w.kind === 'rain' || w.kind === 'heavyRain') pushMessage('Rain begins to fall.', 'info');
  }
  const target = WEATHER[w.kind];
  const k = Math.min(1, dt * 0.15);
  w.cloud += (target.cloud - w.cloud) * k;
  w.rain += (target.rain - w.rain) * k;
  w.wind += (target.wind - w.wind) * k;
  w.fog += (target.fog - w.fog) * k;
  w.gust = Math.sin(s.playSec * 0.37) * 0.08 + Math.sin(s.playSec * 0.91) * 0.05;
  if (target.lightning && rng01() < dt * 0.05) {
    lightning.t = 1;
    lightning.strength = 0.6 + rng01() * 0.4;
    window.setTimeout(() => audio.play('thunder'), 600 + rng01() * 2400);
  }
  useGame.setState({ weather: w });
}

let stalkWarned = -999;
function animalEvents(events: AnimalEvent[]) {
  for (const e of events) {
    if (e.kind === 'bledout') { if (e.animal) slay(e.animal); }
    else if (e.kind === 'howl') audio.play('howl', e.x, e.z);
    else if (e.kind === 'stalk') {
      const now = useGame.getState().playSec;
      audio.play('howl', e.x, e.z);
      if (now - stalkWarned > 25 || now < stalkWarned) { stalkWarned = now; pushMessage('Wolves are circling. Get to a fire, or raise a spear.', 'bad'); }
    } else if (e.kind === 'flee') {
      if (e.sp === 'deer' || e.sp === 'elk') audio.play('snort', e.x, e.z);
      else audio.play('rustle', e.x, e.z);
    } else if (e.kind === 'alarm') {
      audio.play('rustle', e.x, e.z);
    } else if (e.kind === 'charge') {
      audio.play('growl', e.x, e.z);
      pushMessage('A bear is charging!', 'bad');
    } else if (e.kind === 'bite') {
      const s = useGame.getState();
      const dmg = e.dmg ?? 10;
      audio.play('impact', e.x, e.z);
      useGame.setState({
        vitals: {
          ...s.vitals,
          health: Math.max(0, s.vitals.health - dmg),
          bleeding: Math.min(3, s.vitals.bleeding + 0.7),
          stress: Math.min(100, s.vitals.stress + 10),
        },
      });
      pushMessage(e.sp === 'wolf' ? 'A wolf bites you!' : 'A bear mauls you!', 'bad');
      if (useGame.getState().vitals.health <= 0) {
        useGame.setState({ dead: true, deathCause: e.sp === 'wolf' ? 'Wolf attack' : 'Bear attack', screen: 'dead' });
      }
    }
  }
}

function discoverAndExplore(dt: number) {
  discoverAcc += dt;
  if (discoverAcc > 0.5) {
    discoverAcc = 0;
    const s = useGame.getState();
    const poi = discoverPoi(P.x, P.z);
    if (poi && !s.discovered.includes(poi.id)) discoverNearby(P.x, P.z);
  }
  exploreAcc += dt;
  if (exploreAcc > 0.5) {
    exploreAcc = 0;
    const s = useGame.getState();
    const cx = Math.floor(P.x / 30), cz = Math.floor(P.z / 30);
    const r = 1 + Math.floor(skillLvl('navigation') / 4);
    const cells = new Set(s.explored);
    let added = 0;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const key = `${cx + dx},${cz + dz}`;
      if (!cells.has(key)) { cells.add(key); added += 1; }
    }
    if (added) {
      useGame.setState({ explored: Array.from(cells) });
      if (Math.floor(cells.size / 30) > Math.floor((cells.size - added) / 30)) addXp('navigation', 1);
    }
  }
}

function fishingTick(dt: number) {
  const s = useGame.getState();
  const f = s.fishing;
  if (f.state === 'idle') return;
  if (P.moving > 0.3 || s.held !== 'fishing_rod') {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    if (s.held !== 'fishing_rod') pushMessage('You reel in the line.', 'info');
    return;
  }
  const t = f.t - dt;
  if (f.state === 'wait' && t <= 0) {
    useGame.setState({ fishing: { state: 'bite', t: 2.4, bait: f.bait, lengthT: 0 } });
    pushMessage('Bite! Press E to set the hook!', 'good');
    audio.play('splash', P.x, P.z);
    return;
  }
  if (f.state === 'bite' && t <= 0) {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    pushMessage('The fish let go.', 'warn');
    return;
  }
  useGame.setState({ fishing: { ...f, t } });
}

function autosaveTick(dt: number) {
  const s = useGame.getState();
  if (s.screen !== 'playing' || s.dead) return;
  sim.lastSaveSec += dt;
  if (sim.lastSaveSec >= AUTOSAVE_SEC) {
    sim.lastSaveSec = 0;
    void saveTo('auto', 'Autosave');
  }
}

/** Main entry, called every frame from the render loop. */
export function tick(dt: number, playing: boolean) {
  const clampedDt = Math.min(dt, 0.05);
  const s0 = useGame.getState();
  if (!s0.inGame) return;
  const evs = updatePlayer(clampedDt, playing && s0.screen === 'playing' && !s0.sleeping);
  if (evs.footstep) audio.play(P.depth > 0.1 ? 'wade' : buildingAt(P.x, P.z) || onDock(P.x, P.z) ? 'boards' : 'footstep');
  if (evs.splash) audio.play('splash', P.x, P.z);
  if (!playing || s0.screen !== 'playing' || s0.dead) {
    // Keep visuals alive while menus are open, but time and survival are paused.
    uiAcc += clampedDt;
    if (uiAcc > 0.25) { uiAcc = 0; useGame.setState({ pos: { x: P.x, z: P.z, yaw: P.yaw, region: regionAt(P.x, P.z), chunk: chunkOf(P.x, P.z) } }); }
    return;
  }

  // Time and world
  const state = useGame.getState();
  let hour = state.hour + clampedDt / GAME_HOUR_REAL_SEC;
  let day = state.day;
  if (hour >= 24) { hour -= 24; day += 1; addJournal(`Day ${day}`, 'Another night passes in the trees. Checking stores and water.', 'survival'); }
  useGame.setState({ hour, day, playSec: state.playSec + clampedDt });
  updateWeather(clampedDt);
  applyVitals(clampedDt, evs);
  fishingTick(clampedDt);

  // Flashlight battery
  const st2 = useGame.getState();
  if (st2.flashlight) {
    const b = st2.flashBattery - clampedDt / GAME_HOUR_REAL_SEC;
    if (b <= 0) { useGame.setState({ flashlight: false, flashBattery: 0 }); pushMessage('The flashlight battery dies.', 'warn'); }
    else useGame.setState({ flashBattery: b });
  }

  // Fires burn down, food ages, racks dry. Once a second is plenty.
  slowAcc += clampedDt;
  if (slowAcc > 1) {
    if (burnFires(slowAcc / GAME_HOUR_REAL_SEC, useGame.getState().weather.rain)) pushMessage('A fire has burned out.', 'warn');
    spoilTick(slowAcc / GAME_HOUR_REAL_SEC);
    slowAcc = 0;
    const now = useGame.getState();
    const done = TIPS.filter((t) => !now.tipsDone.includes(t.id) && t.done(now) && t.id !== 'bleed').map((t) => t.id);
    if (now.vitals.bleeding <= 0 && !now.tipsDone.includes('bleed')) done.push('bleed');
    const tip = now.settings.tips ? currentTip(now)?.text ?? null : null;
    if (done.length || tip !== now.tip) useGame.setState({ tipsDone: done.length ? [...now.tipsDone, ...done] : now.tipsDone, tip });
  }

  // Arrows and spears in flight
  for (const h of stepProjectiles(clampedDt)) {
    const { p } = h;
    if (h.kind === 'animal') {
      strikeAnimal(h.animal, p.power, true);
      if (p.item === 'spear' || rng01() < 0.5) dropAt(p.item, 1, p.x, p.z);
    } else if (h.water) audio.play('splash', p.x, p.z);
    else { audio.play('thunk', p.x, p.z); if (p.item === 'spear' || rng01() < 0.8) dropAt(p.item, 1, p.x, p.z); }
  }
  for (let i = falling.length - 1; i >= 0; i--) { falling[i].t += clampedDt; if (falling[i].t > 6) falling.splice(i, 1); }

  // Animals
  const fireList = useGame.getState().structures.filter((x) => x.kind === 'fire' && x.lit).map((x) => ({ x: x.x, z: x.z }));
  spawnAnimals(P.x, P.z, hour, clampedDt);
  const events = updateAnimals({
    px: P.x, pz: P.z, noise: P.noise, night: hour < 6 || hour >= 19, hour,
    fires: fireList, playerArmed: useGame.getState().held === 'spear', trackingLevel: skillLvl('tracking'),
    dt: clampedDt,
  });
  animalEvents(events);

  discoverAndExplore(clampedDt);
  autosaveTick(clampedDt);

  // Interaction target
  interactAcc += clampedDt;
  if (interactAcc > 0.1) {
    interactAcc = 0;
    sim.target = findTarget();
    const label = sim.target?.label ?? null;
    if (label !== useGame.getState().prompt) useGame.setState({ prompt: label });
  }

  // UI sync at 4 Hz
  uiAcc += clampedDt;
  if (uiAcc > 0.25) {
    uiAcc = 0;
    const s = useGame.getState();
    const warnings = warningsFor(s.vitals, s.env);
    useGame.setState({
      warnings,
      ambient: s.env.ambient,
      pos: { x: P.x, z: P.z, yaw: P.yaw, region: regionAt(P.x, P.z), chunk: chunkOf(P.x, P.z) },
      stats: { ...s.stats, distance: s.stats.distance + P.distance },
    });
    P.distance = 0;
    // Ambience beds
    const fireD = Math.min(99, ...s.structures.filter((f) => f.kind === 'fire' && f.lit).map((f) => Math.hypot(f.x - P.x, f.z - P.z)));
    const waterD = Math.min(riverDistance(P.x, P.z) - 4, Math.abs(Math.hypot(P.x - LAKE.x, P.z - LAKE.z) - LAKE.r) + 6);
    const inDoors = shelteredAt(P.x, P.z);
    audio.setEnvironment({ wind: (s.weather.wind + s.weather.gust) * (inDoors ? 0.4 : 1), rain: s.weather.rain, roof: inDoors, fire: Math.max(0, 1 - fireD / 12), water: Math.max(0, 1 - Math.max(0, waterD) / 45, 1.9 * (1 - Math.hypot(P.x - FALLS.x, P.z - FALLS.z) / 90)), night: s.hour < 5.5 || s.hour > 20 });
    audio.setListener(P.x, P.y, P.z, P.yaw);
    const calm = 1 - s.weather.rain;
    const near = () => [P.x + (rng01() - 0.5) * 70, P.z + (rng01() - 0.5) * 70] as const;
    if (s.hour > 5 && s.hour < 19.5 && rng01() < (s.hour < 9 ? 0.16 : 0.06) * calm) audio.play('bird', ...near());
    if ((s.hour > 21 || s.hour < 4.5) && rng01() < 0.012 * calm) audio.play('owl', ...near());
  }
}

