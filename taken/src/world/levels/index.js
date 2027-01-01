import { Level } from '../level.js';
import { station } from './station.js';
import { house, apartment, cabin } from './homes.js';
import { warehouse, office, hotel, diner, hospital, railcar } from './work.js';
import { city } from './city.js';
export const LEVELS = { city, station, house, apartment, cabin, warehouse, office, hotel, diner, hospital, railcar };
export async function loadLevel(eng, name, { time = 'night', variant = '', gi = true, ...o } = {}) {
  const L = new Level(eng, name + variant); L.opts = { time, variant, ...o }; LEVELS[name](L, { time, variant, ...o });
  await L.finish({ gi: L.indoor && gi ? `${name}${variant ? '_' + variant : ''}_${time}` : null, sky: L.skyName, skyPower: L.T?.skyPower ?? 1 }); await L.after?.(); return L;
}
