// Pure survival model. Rates are per GAME hour; callers convert real seconds to game hours.
import { clamp } from './rng';

export interface Vitals {
  health: number;     // 0-100
  bleeding: number;   // 0-3 levels
  fullness: number;   // 0-100 (hunger = 100 - fullness)
  hydration: number;  // 0-100
  core: number;       // body core temperature, 37 normal
  wetness: number;    // 0-100
  energy: number;     // 0-100 (fatigue = 100 - energy)
  stress: number;     // 0-100
  illness: number;    // 0-100 fever / stomach illness
  sprain: number;     // game hours remaining on a sprained ankle
  stamina: number;    // 0-100 (real-time sprint reserve)
}

export interface EnvSample {
  ambient: number;      // °C ambient air temperature
  warmth: number;       // °C added by fire and shelter
  rain: number;         // 0-1 effective rain wetting
  wind: number;         // 0-1
  insulation: number;   // sum of clothing insulation
  waterproof: number;   // 0-1
  sheltered: boolean;
  alone: boolean;
  night: boolean;
  fireNear: boolean;
}

export interface Activity {
  moving: number;   // 0-1 locomotion intensity
  sprint: boolean;
  carryKg: number;
  sleeping: boolean;
}

export const DEFAULT_VITALS: Vitals = {
  health: 100, bleeding: 0, fullness: 78, hydration: 84, core: 37, wetness: 0,
  energy: 92, stress: 8, illness: 0, sprain: 0, stamina: 100,
};

export function stepVitals(v: Vitals, env: EnvSample, act: Activity, dtH: number): Vitals {
  const n: Vitals = { ...v };
  const hungry = 100 - v.fullness;

  // Consumption
  const fullRate = 7 + act.moving * 10 + (act.sprint ? 8 : 0) + (act.sleeping ? -3 : 0) + (v.core < 35 ? 2 : 0);
  n.fullness = clamp(v.fullness - fullRate * dtH, 0, 100);
  const hydRate = 10 + act.moving * 6 + (act.sprint ? 8 : 0) + (env.ambient > 22 ? 6 : 0) + v.illness * 0.05 + (act.sleeping ? -5 : 0);
  n.hydration = clamp(v.hydration - hydRate * dtH, 0, 100);

  if (act.sleeping) n.energy = clamp(v.energy + 14 * dtH, 0, 100);
  else {
    const eRate = 4 + act.moving * 9 + (act.sprint ? 22 : 0) + act.carryKg * 0.4 + v.illness * 0.03 + (v.core < 35.5 ? 4 : 0);
    n.energy = clamp(v.energy - eRate * dtH + (act.moving < 0.05 ? 3 * dtH : 0), 0, 100);
  }

  // Wetness and drying
  if (env.rain > 0.01) n.wetness = clamp(v.wetness + env.rain * (1 - env.waterproof * 0.85) * 55 * dtH, 0, 100);
  else n.wetness = clamp(v.wetness - (8 + Math.max(0, env.warmth) * 2.5 + env.wind * 4) * dtH, 0, 100);

  // Core temperature: relax toward an equilibrium set by ambient, wind, clothing and wetness.
  const insulationEff = Math.max(0.25, env.insulation * (1 - (v.wetness / 100) * 0.55));
  const windChill = env.wind * 5 * (1 - Math.min(1, env.insulation * 0.5));
  const envEff = env.ambient + env.warmth - windChill + (env.sheltered ? 2 : 0);
  let coreEq = 37 + ((envEff - 20) * 0.12) / (0.35 + insulationEff);
  if (act.moving > 0.3) coreEq += act.moving * 0.45;
  if (act.sleeping) coreEq -= 0.2;
  if (n.fullness < 10) coreEq -= 0.8;
  if (v.illness > 40) coreEq += 0.4;
  coreEq = clamp(coreEq, 27, 39.5);
  n.core = clamp(v.core + (coreEq - v.core) * Math.min(1, 0.35 * dtH), 26, 42);

  // Injuries
  n.bleeding = clamp(v.bleeding - (v.bleeding > 0 ? 0.6 * dtH : 0), 0, 3);
  n.sprain = Math.max(0, v.sprain - dtH);
  if (v.illness > 0) {
    const cure = act.sleeping ? 1.2 : 0.35;
    n.illness = clamp(v.illness - cure * dtH + (v.fullness < 15 ? 0.5 * dtH : 0), 0, 100);
  }

  // Stress
  let stress = v.stress;
  if (env.alone && env.night && !env.fireNear) stress += 1.4 * dtH;
  if (n.core < 35.5) stress += 4 * dtH;
  if (n.fullness < 15) stress += 3 * dtH;
  if (v.bleeding > 0) stress += 3 * dtH;
  if (v.illness > 50) stress += 1.5 * dtH;
  if (env.rain > 0.5) stress += 1 * dtH;
  if (env.fireNear) stress -= 3 * dtH;
  if (act.sleeping && env.sheltered) stress -= 8 * dtH;
  if (act.sleeping && !env.sheltered) stress -= 2 * dtH;
  n.stress = clamp(stress, 0, 100);

  // Health changes
  let hp = v.health;
  const fine = n.fullness > 30 && n.hydration > 25 && n.core > 35.5 && v.bleeding === 0 && v.illness < 50;
  if (fine) hp += (act.sleeping ? 2 : 0.9) * dtH;
  if (n.fullness < 5) hp -= 4 * dtH;
  if (n.hydration < 5) hp -= 8 * dtH;
  if (n.core < 34.5) hp -= 6 * dtH;
  if (n.core < 32) hp -= 12 * dtH;
  if (v.illness > 60) hp -= 1.2 * dtH;
  hp -= v.bleeding * 6 * dtH;
  n.health = clamp(hp, 0, 100);

  n.stamina = clamp(v.stamina, 0, 100);
  return n;
}

export function warningsFor(v: Vitals, env: EnvSample): string[] {
  const w: string[] = [];
  if (v.bleeding > 0) w.push('Bleeding — apply a bandage now');
  if (v.core < 35.5) w.push('Hypothermia risk — find warmth or shelter');
  if (v.core < 34) w.push('Severe cold — core temperature is falling dangerously');
  if (v.hydration < 20) w.push('Dehydrated — drink water');
  if (v.fullness < 20) w.push('Starving — eat soon');
  if (v.sprain > 0) w.push('Sprained ankle — walking is slow');
  if (v.illness > 30) w.push('Fever and stomach illness — rest and use medicine');
  if (v.energy < 20) w.push('Exhausted — sleep or rest');
  if (v.stress > 75) w.push('Distress is building — tunnel vision and shaking');
  if (v.wetness > 60 && env.ambient < 12) w.push('Soaked through — dry out by a fire');
  return w;
}

export function baseAmbient(hour: number): number {
  // Smooth diurnal curve: ~3°C before dawn, ~16°C early afternoon.
  const t = (Math.cos(((hour - 15) / 24) * Math.PI * 2) + 1) / 2;
  return 3 + t * 13;
}
