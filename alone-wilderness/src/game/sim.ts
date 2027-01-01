// Per-frame world simulation. Runs from the render loop but writes to the store at a throttled rate.
import { AUTOSAVE_SEC, GAME_HOUR_REAL_SEC, INTERACT_RANGE, WATER_Y } from './constants';
import { P, updatePlayer } from './player';
import type { PlayerEvents } from './player';
import { useGame, pushMessage, addJournal } from './store';
import type { Structure, Carcass } from './store';
import type { EnvSample } from './survival';
import { baseAmbient, stepVitals, warningsFor } from './survival';
import type { Vitals } from './survival';
import { WEATHER, pickNextWeather, weatherDuration } from './weather';
import { updateAnimals, spawnAnimals, SPECIES } from './wildlife';
import type { AnimalEvent } from './wildlife';
import { audio } from './audio';
import { chunkOf, getChunk, getHeight, regionAt, felledTrees, nearWater, discoverPoi, POIS } from './world';
import type { Pickup, Tree } from './world';
import { rng01 } from './rng';
import {
  discoverNearby, fireWarmthAt, invCount, invRemove, invWeight, saveTo, shelteredAt, timeStr, skillLvl, nearestStructure,
} from './actions';
import { ITEMS } from './items';

export interface Target {
  kind: 'pickup' | 'tree' | 'carcass' | 'structure' | 'water' | 'spring';
  label: string;
  pickup?: Pickup;
  tree?: Tree;
  carcass?: Carcass;
  structure?: Structure;
}

export const lightning = { t: 0, strength: 0 };
export const sim = {
  target: null as Target | null,
  lastSaveSec: 0,
  realClock: 0,
  restSteps: 0,
};

let uiAcc = 0;
let interactAcc = 0;
let discoverAcc = 0;
let exploreAcc = 0;
let lastFlags: Record<string, boolean> = {};

export function sampleEnvAt(hour: number, x: number, z: number, kind: keyof typeof WEATHER, rain: number, wind: number): EnvSample {
  const sheltered = shelteredAt(x, z);
  const warmth = fireWarmthAt(x, z) + (sheltered ? 1.5 : 0);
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
    wind: sheltered ? wind * 0.3 : wind,
    insulation,
    waterproof,
    sheltered,
    alone: true,
    night: hour < 6 || hour >= 19,
    fireNear: warmth > 0.5,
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
  // Structures
  const st = nearestStructure(2.8);
  if (st && inFront(st.x, st.z, 0.3)) {
    let label = '';
    if (st.kind === 'fire') label = st.lit ? (invCount('firewood') ? 'Add firewood to fire (E)' : 'Warm up at fire (E)') : 'Light fire (E)';
    if (st.kind === 'leanto') label = 'Rest in shelter (E)';
    if (st.kind === 'cache') label = 'Open storage cache (E)';
    if (st.kind === 'snare') label = st.set && (st.readyAt ?? 0) <= s.day * 24 + s.hour ? 'Check snare (E)' : 'Check snare (E)';
    return { kind: 'structure', label, structure: st };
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
    if (best) return { kind: 'tree', label: 'Chop tree (Left click)', tree: best };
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
          if (!(isBush && s.day * 24 + s.hour - g >= 24)) continue;
        }
        const d = Math.hypot(p.x - P.x, p.z - P.z);
        if (d < bd && inFront(p.x, p.z, 0.55)) { bd = d; best = p; }
      }
    }
    if (best) {
      const name = best.type.replace(/_/g, ' ');
      return { kind: 'pickup', label: `Gather ${name} (E)`, pickup: best };
    }
  }
  // Hidden spring: clean drinking water
  const spring = POIS.find((p) => p.kind === 'spring');
  if (spring && Math.hypot(spring.x - P.x, spring.z - P.z) < 6) return { kind: 'spring', label: 'Drink from the clean spring (E)' };
  // Water and fishing spot
  if (s.held === 'fishing_rod' && nearWater(P.x, P.z, 2.6)) {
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
      return { kind: 'water', label: invCount('bottle_empty') ? 'Fill bottle (E) — untreated' : 'Drink from the water (E) — risky' };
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
  const night = h >= 19 || h < 6;
  const hours = night ? (h < 6 ? 6.5 - h : 24 - h + 6.5) : 2;
  useGame.setState({ sleeping: true });
  pushMessage(night ? 'You settle in to sleep until dawn.' : 'You rest for a couple of hours.', 'info');
  window.setTimeout(() => fastForward(hours), 900);
  return true;
}

function fastForward(hours: number) {
  const steps = Math.max(1, Math.round(hours * 60));
  let s = useGame.getState();
  let v = s.vitals;
  let hour = s.hour, day = s.day, kind = s.weather.kind, rain = s.weather.rain, wind = s.weather.wind, timer = s.weather.timer;
  for (let i = 0; i < steps; i++) {
    hour += 1 / 60;
    if (hour >= 24) { hour -= 24; day += 1; }
    timer -= 1 / 60 * GAME_HOUR_REAL_SEC;
    if (timer <= 0) {
      kind = pickNextWeather(kind, Math.floor(rng01() * 1e9));
      timer = weatherDuration(Math.floor(rng01() * 1e9));
    }
    const target = WEATHER[kind];
    rain += (target.rain - rain) * 0.05;
    wind += (target.wind - wind) * 0.05;
    const env = sampleEnvAt(hour, P.x, P.z, kind, rain, wind);
    v = stepVitals(v, env, { moving: 0, sprint: false, carryKg: 0, sleeping: true }, 1 / 60);
    if (v.health <= 0) break;
  }
  const s2 = useGame.getState();
  useGame.setState({
    hour, day, vitals: { ...v, stamina: 100 }, sleeping: false,
    weather: { ...s2.weather, kind, rain, wind, timer, cloud: WEATHER[kind].cloud },
  });
  pushMessage(`You wake. It is ${timeStr(hour)} on day ${day}.`, 'good');
  if (v.health <= 0) useGame.setState({ dead: true, deathCause: 'Exposure during rest', screen: 'dead' });
  if (rng01() < 0.5) addJournal('Slept', 'Rest through the cold. The body heals only when it stops fighting the weather.', 'survival');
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

function animalEvents(events: AnimalEvent[]) {
  for (const e of events) {
    if (e.kind === 'flee') {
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
          bleeding: Math.min(3, s.vitals.bleeding + 1),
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
    let added = false;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const key = `${cx + dx},${cz + dz}`;
      if (!cells.has(key)) { cells.add(key); added = true; }
    }
    if (added) useGame.setState({ explored: Array.from(cells) });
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
  const evs = updatePlayer(clampedDt, playing && s0.screen === 'playing');
  if (evs.footstep) audio.play('footstep', P.x, P.z);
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

  // Fires burn down; rain puts them out when not sheltered
  const fires = st2.structures.filter((x) => x.kind === 'fire' && x.lit);
  if (fires.length) {
    const rainy = st2.weather.rain > 0.3;
    const structures = st2.structures.map((x) => {
      if (x.kind !== 'fire' || !x.lit) return x;
      const burn = (clampedDt / GAME_HOUR_REAL_SEC) * (rainy && !shelteredAt(x.x, x.z) ? 2.2 : 1);
      const fuel = (x.fuel ?? 0) - burn;
      if (fuel <= 0) {
        pushMessage('A fire has burned out.', 'warn');
        return { ...x, lit: false, fuel: 0 };
      }
      return { ...x, fuel };
    });
    useGame.setState({ structures });
  }

  // Animals
  const fireList = useGame.getState().structures.filter((x) => x.kind === 'fire' && x.lit).map((x) => ({ x: x.x, z: x.z }));
  spawnAnimals(P.x, P.z, hour, clampedDt);
  const events = updateAnimals({
    px: P.x, pz: P.z, noise: P.noise, night: hour < 6 || hour >= 19, hour,
    fires: fireList, playerArmed: useGame.getState().held === 'spear', trackingLevel: skillLvl('tracking'),
    dt: clampedDt, playerAttacking: false,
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
      msgs: s.msgs,
    });
    // Ambience beds
    audio.setEnvironment(s.weather.wind + s.weather.gust, s.weather.rain, fires.length ? 1 : 0, s.hour > 6 && s.hour < 19 ? 1 : 0.4);
    audio.setListener(P.x, P.y, P.z, P.yaw);
    if (s.hour > 5.5 && s.hour < 19 && rng01() < 0.012) audio.play('bird', P.x + (rng01() - 0.5) * 60, P.z + (rng01() - 0.5) * 60);
  }
}

