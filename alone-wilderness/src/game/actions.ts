// Gameplay actions: everything the player can do. UI and input call into here.
import { BACKPACK_MAX_KG, BACKPACK_SLOTS } from './constants';
import { ITEMS, STRUCTURES, StructureDef, SkillId, Slotname, skillLevel, STARTING_INVENTORY, STARTING_EQUIPMENT, CACHE_SLOTS, Recipe } from './items';
import { addJournal, INITIAL, pushMessage, Slot, Structure, useGame, Equipment, journalSeqFromSave } from './store';
import { DEFAULT_VITALS, Vitals } from './survival';
import { SPECIES, animalInFront, killAnimal, resetAnimals, Animal } from './wildlife';
import { audio } from './audio';
import { collidersNear, discoverPoi, getHeight, LAKE, regionAt, Tree, felledTrees, chunkOf } from './world';
import { WATER_Y } from './constants';
import { P, resetPlayer } from './player';
import { readSave, writeSave, SAVE_FORMAT } from './save';
import { rng01 } from './rng';
import type { Pickup } from './world';

export function timeStr(hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ----- Inventory -----
export function invCount(id: string): number {
  return useGame.getState().inv.reduce((a, s) => (s.id === id ? a + s.qty : a), 0);
}
export function invWeight(inv: Slot[]): number {
  return inv.reduce((a, s) => a + (ITEMS[s.id]?.kg ?? 0) * s.qty, 0);
}
export function invAdd(id: string, qty = 1, fresh?: number): number {
  const def = ITEMS[id];
  if (!def) return 0;
  const s = useGame.getState();
  const inv = s.inv.map((x) => ({ ...x }));
  let left = qty;
  let weight = invWeight(inv);
  for (const slot of inv) {
    if (left <= 0) break;
    if (slot.id === id && slot.qty < def.stack) {
      const room = def.stack - slot.qty;
      const n = Math.min(room, left, Math.floor((BACKPACK_MAX_KG - weight) / def.kg));
      if (n > 0) { slot.qty += n; left -= n; weight += n * def.kg; }
    }
  }
  while (left > 0 && inv.length < BACKPACK_SLOTS) {
    const n = Math.min(def.stack, left, Math.floor((BACKPACK_MAX_KG - weight) / def.kg));
    if (n <= 0) break;
    inv.push({ id, qty: n, fresh: def.fresh || def.food ? (fresh ?? 100) : undefined });
    left -= n; weight += n * def.kg;
  }
  const added = qty - left;
  if (added > 0) useGame.setState({ inv });
  if (left > 0) pushMessage(inv.length >= BACKPACK_SLOTS ? 'Your pack is full.' : 'That is too heavy to carry.', 'warn');
  return added;
}
export function invRemove(id: string, qty = 1): boolean {
  const s = useGame.getState();
  if (invCount(id) < qty) return false;
  let left = qty;
  const inv: Slot[] = [];
  for (const slot of s.inv) {
    if (slot.id === id && left > 0) {
      const n = Math.min(slot.qty, left);
      left -= n;
      if (slot.qty - n > 0) inv.push({ ...slot, qty: slot.qty - n });
    } else inv.push({ ...slot });
  }
  useGame.setState({ inv });
  return true;
}
export function hasAll(needs: [string, number][]): boolean {
  return needs.every(([id, q]) => invCount(id) >= q);
}
function consumeAll(needs: [string, number][]) {
  for (const [id, q] of needs) invRemove(id, q);
}
function hasTool(tool?: string): boolean {
  return !tool || invCount(tool) > 0 || useGame.getState().equip[tool as Slotname] === tool;
}

export function addXp(skill: SkillId, amount: number) {
  const s = useGame.getState();
  const before = skillLevel(s.skills[skill]);
  const skills = { ...s.skills, [skill]: s.skills[skill] + amount };
  useGame.setState({ skills });
  const after = skillLevel(skills[skill]);
  if (after > before) pushMessage(`Skill up: ${skill[0].toUpperCase()}${skill.slice(1)} ${after}`, 'good');
}
export const skillLvl = (id: SkillId) => skillLevel(useGame.getState().skills[id]);

// ----- Equipment -----
export function equipItem(id: string) {
  const def = ITEMS[id];
  if (!def?.equip) return;
  const s = useGame.getState();
  const slot = def.equip;
  const old = s.equip[slot];
  if (invCount(id) < 1) return;
  invRemove(id, 1);
  if (old) invAdd(old, 1);
  useGame.setState({ equip: { ...s.equip, [slot]: id } as Equipment });
  pushMessage(`Wearing ${def.name}.`, 'info');
}
export function unequip(slot: Slotname) {
  const s = useGame.getState();
  const id = s.equip[slot];
  if (!id) return;
  invAdd(id, 1);
  const equip = { ...s.equip };
  delete equip[slot];
  useGame.setState({ equip });
}

export function setHeld(id: string | null) {
  useGame.setState({ held: id });
  if (id) pushMessage(`Holding ${ITEMS[id]?.name ?? id}.`, 'info');
}
export function cycleHeld() {
  const s = useGame.getState();
  const tools = ['knife', 'hatchet', 'spear', 'fishing_rod', 'striker'].filter((t) => invCount(t) > 0);
  const order: (string | null)[] = [null, ...tools];
  const idx = order.indexOf(s.held);
  setHeld(order[(idx + 1) % order.length]);
}

// ----- Crafting -----
export function craft(r: Recipe): boolean {
  if (!hasAll(r.needs)) { pushMessage('You lack materials for that.', 'warn'); return false; }
  if (!hasTool(r.tool)) { pushMessage(`You need a ${ITEMS[r.tool!]?.name ?? r.tool}.`, 'warn'); return false; }
  if (r.skill && skillLvl(r.skill as SkillId) < (r.minSkill ?? 0)) { pushMessage('You lack the skill for that.', 'warn'); return false; }
  consumeAll(r.needs);
  invAdd(r.out[0], r.out[1]);
  addXp('woodworking', 1);
  useGame.setState((s) => ({ stats: { ...s.stats, crafts: s.stats.crafts + 1 } }));
  pushMessage(`Crafted ${ITEMS[r.out[0]].name}.`, 'good');
  return true;
}

export function startBuild(def: StructureDef): boolean {
  if (!hasAll(def.needs)) { pushMessage('You lack materials for that.', 'warn'); return false; }
  if (def.tool && !hasTool(def.tool)) { pushMessage(`You need a ${ITEMS[def.tool].name} to build this.`, 'warn'); return false; }
  useGame.setState({ buildPlan: def.id, screen: 'playing' });
  pushMessage(`Place the ${def.name}. Left-click to build, right-click to cancel.`, 'info');
  return true;
}
export function cancelBuild() {
  useGame.setState({ buildPlan: null });
}

/** Where a planned structure would be placed: 2.6 m ahead of the player, snapped to ground. */
export function ghostSpot(): { x: number; z: number; ok: boolean; reason: string } {
  const x = P.x - Math.sin(P.yaw) * 2.6;
  const z = P.z - Math.cos(P.yaw) * 2.6;
  const h = getHeight(x, z);
  const s = useGame.getState();
  let ok = true, reason = 'Good site';
  if (h < WATER_Y + 0.3) { ok = false; reason = 'Too close to water'; }
  if (regionAt(x, z) === 'lake' && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) { ok = false; reason = 'On the lake'; }
  for (const st of s.structures) {
    if (Math.hypot(st.x - x, st.z - z) < 3.2) { ok = false; reason = 'Too close to another camp item'; break; }
  }
  for (const c of collidersNear(x, z)) {
    if (Math.hypot(c.x - x, c.z - z) < c.r + 1.2) { ok = false; reason = 'Blocked by trees or rocks'; break; }
  }
  return { x, z, ok, reason };
}

export function placeStructure(): boolean {
  const s = useGame.getState();
  const kind = s.buildPlan;
  if (!kind) return false;
  const def = STRUCTURES.find((d) => d.id === kind)!;
  const spot = ghostSpot();
  if (!spot.ok) { pushMessage(spot.reason + '.', 'warn'); return false; }
  if (!hasAll(def.needs)) { pushMessage('You lack materials now.', 'warn'); cancelBuild(); return false; }
  consumeAll(def.needs);
  const st: Structure = {
    id: s.nextId, kind, x: spot.x, z: spot.z, rot: P.yaw, built: s.day * 24 + s.hour,
  };
  if (kind === 'cache') st.cache = Array.from({ length: CACHE_SLOTS }, () => null);
  if (kind === 'snare') { st.set = true; st.readyAt = s.day * 24 + s.hour + 2 + rng01() * 4; }
  if (kind === 'fire') { st.lit = false; st.fuel = 0; }
  useGame.setState({ structures: [...s.structures, st], nextId: s.nextId + 1, buildPlan: null });
  addXp('woodworking', 2);
  useGame.setState((x) => ({ stats: { ...x.stats, crafts: x.stats.crafts + 1 } }));
  pushMessage(`Built a ${def.name}.`, 'good');
  if (kind === 'fire') addJournal('Fire ring built', 'A safe ring of stones now marks a camp. Light it with tinder and kindling.', 'survival');
  return true;
}

export function nearestStructure(range: number, kinds?: string[]): Structure | null {
  let best: Structure | null = null, bestD = range;
  for (const st of useGame.getState().structures) {
    if (kinds && !kinds.includes(st.kind)) continue;
    const d = Math.hypot(st.x - P.x, st.z - P.z);
    if (d < bestD) { bestD = d; best = st; }
  }
  return best;
}

export function fireWarmthAt(x: number, z: number): number {
  let w = 0;
  for (const st of useGame.getState().structures) {
    if (st.kind !== 'fire' || !st.lit) continue;
    const d = Math.hypot(st.x - x, st.z - z);
    if (d < 6) w = Math.max(w, 7 * (1 - d / 6));
  }
  return w;
}
export function shelteredAt(x: number, z: number): boolean {
  return useGame.getState().structures.some((s) => s.kind === 'leanto' && Math.hypot(s.x - x, s.z - z) < 2.6);
}

export function ignite(st: Structure) {
  if (st.lit) return;
  const s = useGame.getState();
  const tinder = ['tinder', 'pinecone', 'dry_grass'].find((t) => invCount(t) > 0);
  if (!tinder) { pushMessage('You need tinder to catch a spark.', 'warn'); return; }
  if (invCount('stick') < 2) { pushMessage('You need two dry sticks for kindling.', 'warn'); return; }
  const matchesOk = invCount('matches') > 0;
  const striker = invCount('striker') > 0;
  if (!matchesOk && !striker) { pushMessage('You need matches or flint and steel.', 'warn'); return; }
  const lvl = skillLvl('firecraft');
  const base = matchesOk ? 0.78 : 0.38;
  const rain = s.env.rain > 0.3 && !s.env.sheltered && !nearShelterOf(st) ? 0.3 : 0;
  let chance = base + lvl * 0.05 - (s.vitals.wetness / 100) * 0.35 - s.env.wind * 0.15 - rain;
  chance = Math.max(0.05, Math.min(0.97, chance));
  invRemove(tinder, 1);
  invRemove('stick', 2);
  if (matchesOk && !striker) invRemove('matches', 1);
  if (rng01() < chance) {
    const structs = s.structures.map((x) => (x.id === st.id ? { ...x, lit: true, fuel: Math.max(x.fuel ?? 0, 0.5) } : x));
    useGame.setState({ structures: structs });
    addXp('firecraft', 5);
    pushMessage('The fire catches. Warmth spreads across the stones.', 'good');
    audio.play('fire', st.x, st.z);
    addJournal('First fire', 'Fire lit at camp. The sound of crackling makes the silence bearable.', 'survival');
  } else {
    addXp('firecraft', 1);
    pushMessage('The spark dies in the tinder. Try again.', 'warn');
  }
}
function nearShelterOf(st: Structure) {
  return useGame.getState().structures.some((s) => s.kind === 'leanto' && Math.hypot(s.x - st.x, s.z - st.z) < 3);
}

export function feedFire(st: Structure) {
  if (!st.lit) return;
  if (invCount('firewood') > 0) {
    invRemove('firewood', 1);
    useGame.setState((s) => ({ structures: s.structures.map((x) => (x.id === st.id ? { ...x, fuel: Math.min(8, (x.fuel ?? 0) + 1.5) } : x)) }));
    pushMessage('You add firewood to the fire.', 'info');
    return;
  }
  cookNearby(st);
}

export function cookNearby(st: Structure) {
  const s = useGame.getState();
  if (!st.lit) return;
  let cooked = 0;
  for (const slot of s.inv) {
    const cookedId = slot.id.endsWith('_raw') ? slot.id.replace(/_raw$/, '') : null;
    if (cookedId && ITEMS[cookedId]) {
      const n = slot.qty;
      invRemove(slot.id, n);
      invAdd(cookedId, n);
      cooked += n;
    }
  }
  if (invCount('bottle_full') > 0) {
    invRemove('bottle_full', 1);
    invAdd('bottle_clean', 1);
    cooked += 1;
    pushMessage('You boil the water. It is safe to drink now.', 'good');
  }
  if (cooked > 0) {
    addXp('firecraft', 1);
    pushMessage('Food cooks on the coals.', 'good');
    useGame.setState((x) => ({ stats: x.stats }));
  } else pushMessage('Nothing to cook here.', 'info');
}

// ----- Eating and medicine -----
export function eat(id: string) {
  const def = ITEMS[id];
  if (!def?.food) return;
  const s = useGame.getState();
  if (invCount(id) < 1) return;
  const slot = s.inv.find((x) => x.id === id);
  const fresh = slot?.fresh ?? 100;
  invRemove(id, 1);
  let v: Vitals = { ...s.vitals };
  const f = def.food;
  if (id === 'amanita') {
    if (s.identified.includes(id)) { pushMessage('You will not eat a mushroom you know is poison.', 'warn'); invAdd(id, 1); return; }
    v.illness = Math.min(100, v.illness + 70);
    v.stress = Math.min(100, v.stress + 12);
    pushMessage('That was a mistake. Nausea hits hard and fast.', 'bad');
    addJournal('Poisoned', 'I ate a white-capped mushroom by mistake. Knowing the identifying marks matters more than hunger.', 'survival');
  }
  v.fullness = Math.min(100, v.fullness + f.fullness);
  v.hydration = Math.min(100, v.hydration + f.hydration);
  const spoiled = fresh < 30;
  const risk = (f.illness + (spoiled ? 0.3 : 0)) * (f.cooked ? 0 : 1);
  if (id !== 'amanita' && Math.random() < risk) {
    v.illness = Math.min(100, v.illness + 28);
    pushMessage(spoiled ? 'The spoiled food turns your stomach.' : 'Raw food upsets your stomach.', 'bad');
  } else if (id !== 'amanita') {
    pushMessage(`You eat the ${def.name.toLowerCase()}. ${f.cooked ? 'Good and warm.' : ''}`.trim(), 'good');
  }
  useGame.setState({ vitals: v });
}

export function drink(id: 'bottle_full' | 'bottle_clean' | 'stream') {
  const s = useGame.getState();
  let v: Vitals = { ...s.vitals };
  if (id === 'stream') {
    v.hydration = Math.min(100, v.hydration + 22);
    if (Math.random() < 0.25) { v.illness = Math.min(100, v.illness + 26); pushMessage('Untreated stream water. Your stomach cramps later.', 'bad'); }
    else pushMessage('You drink from the stream.', 'info');
    useGame.setState({ vitals: v });
    return;
  }
  if (invCount(id) < 1) return;
  invRemove(id, 1);
  invAdd('bottle_empty', 1);
  v.hydration = Math.min(100, v.hydration + 35);
  if (id === 'bottle_full' && Math.random() < 0.3) {
    v.illness = Math.min(100, v.illness + 24);
    pushMessage('Untreated water. Your gut will not thank you.', 'bad');
  } else pushMessage('That water is refreshing.', 'good');
  useGame.setState({ vitals: v });
}

export function fillBottle(dirty: boolean) {
  if (invCount('bottle_empty') < 1) return;
  invRemove('bottle_empty', 1);
  invAdd(dirty ? 'bottle_full' : 'bottle_clean', 1);
  pushMessage(dirty ? 'You fill the bottle from the lake. Boil it before drinking.' : 'You fill the bottle from the spring.', dirty ? 'warn' : 'good');
}

export function applyMedicine(id: string) {
  const def = ITEMS[id];
  if (!def || invCount(id) < 1) return;
  const s = useGame.getState();
  let v: Vitals = { ...s.vitals };
  let used = false;
  if (def.bleedStop) {
    if (v.bleeding > 0 || v.sprain > 0 || id === 'bandage') {
      v.bleeding = Math.max(0, v.bleeding - def.bleedStop);
      if (id === 'bandage' && v.sprain > 0) v.sprain = Math.max(0, v.sprain - 0.5);
      used = true;
      pushMessage(v.bleeding > 0 ? 'Bleeding slowed.' : 'Bleeding stopped.', 'good');
    } else pushMessage('You have no wound that needs it.', 'info');
  }
  if (def.illnessCure) {
    v.illness = Math.max(0, v.illness - def.illnessCure);
    used = true;
    pushMessage('The herb eases the fever and cramps.', 'good');
  }
  if (used) { invRemove(id, 1); useGame.setState({ vitals: v }); }
}

export function identify(id: string) {
  const s = useGame.getState();
  if (!s.identified.includes(id)) useGame.setState({ identified: [...s.identified, id] });
}

// ----- Gathering -----
const PICK_MAP: Record<string, { item: string; qty: [number, number] }> = {
  blueberry_bush: { item: 'blueberry', qty: [1, 3] },
  chanterelle: { item: 'chanterelle', qty: [1, 2] },
  amanita: { item: 'amanita', qty: [1, 1] },
  plantain: { item: 'plantain', qty: [1, 2] },
  yarrow: { item: 'yarrow', qty: [1, 2] },
  fiber: { item: 'fiber', qty: [2, 4] },
  dry_grass: { item: 'dry_grass', qty: [2, 4] },
  pinecone: { item: 'pinecone', qty: [1, 2] },
  stick: { item: 'stick', qty: [1, 3] },
  stone: { item: 'stone', qty: [1, 1] },
  flint: { item: 'flint', qty: [1, 1] },
};
export function pickupLabel(type: string): string {
  const m = PICK_MAP[type];
  return ITEMS[m ? m.item : type]?.name ?? type.replace(/_/g, ' ');
}

export function gatherPickup(p: Pickup) {
  const s = useGame.getState();
  const mapped = PICK_MAP[p.type];
  const item = mapped ? mapped.item : p.type;
  const qty = mapped ? mapped.qty[0] + Math.floor(rng01() * (mapped.qty[1] - mapped.qty[0] + 1)) : 1;
  if (!ITEMS[item]) return;
  const isMushroom = item === 'chanterelle' || item === 'amanita';
  if (isMushroom && skillLvl('knowledge') < 1) pushMessage('You are unsure what this mushroom is.', 'warn');
  const added = invAdd(item, qty);
  if (added <= 0) return;
  const gathered = { ...s.gathered, [p.id]: s.day * 24 + s.hour };
  useGame.setState({ gathered });
  const isBush = p.type === 'blueberry_bush';
  if (isBush) pushMessage(`Picked ${added} wild blueberries.`, 'good');
  else pushMessage(`Picked up ${ITEMS[item].name}.`, 'info');
  if (isMushroom && skillLvl('knowledge') >= 1) {
    if (item === 'chanterelle' || skillLvl('knowledge') >= 3) identify(item);
  }
  if (['yarrow', 'plantain'].includes(item)) addXp('knowledge', 1);
  if (item === 'firewood') addXp('woodworking', 1);
  if (ITEMS[item].cat === 'clue') {
    if (!s.clues.includes(item)) {
      useGame.setState((x) => ({ clues: [...x.clues, item] }));
      addJournal(ITEMS[item].name, ITEMS[item].desc, 'clue');
      pushMessage('This might explain what happened to the group.', 'good');
    }
  }
}

export function gatherBush(p: Pickup) {
  if (useGame.getState().gathered[p.id] !== undefined) return;
  gatherPickup(p);
}

export function treeChop(tree: Tree): boolean {
  const s = useGame.getState();
  const tool = s.held === 'hatchet' && invCount('hatchet') > 0;
  if (!tool) return false;
  const progress = chopProgress.get(tree.id) ?? 0;
  const need = Math.max(2, 5 - skillLvl('woodworking'));
  audio.play('chop', tree.x, tree.z);
  if (progress + 1 >= need) {
    chopProgress.delete(tree.id);
    felledTrees.add(tree.id);
    useGame.setState((x) => ({ felled: { ...x.felled, [tree.id]: 1 } }));
    invAdd('firewood', tree.kind === 3 ? 3 : 2);
    addXp('woodworking', 4);
    pushMessage('Timber! The tree comes down.', 'good');
    damageHeld(2);
    return true;
  }
  chopProgress.set(tree.id, progress + 1);
  damageHeld(1);
  return true;
}
const chopProgress = new Map<string, number>();

function damageHeld(n: number) {
  const s = useGame.getState();
  if (!s.held) return;
  const def = ITEMS[s.held];
  if (!def?.durability) return;
  const wl = 1 + skillLvl('woodworking') * 0.1;
  const dur = (s.durability[s.held] ?? def.durability) - n / wl;
  if (dur <= 0) {
    invRemove(s.held, 1);
    pushMessage(`Your ${def.name.toLowerCase()} broke.`, 'bad');
    useGame.setState({ held: null });
    return;
  }
  useGame.setState({ durability: { ...s.durability, [s.held]: dur } });
}

export function meleeAttack(): boolean {
  const s = useGame.getState();
  const held = s.held;
  if (!held || invCount(held) < 1) return false;
  if (held !== 'spear' && held !== 'knife') return false;
  const range = held === 'spear' ? 2.6 : 1.6;
  const a = animalInFront(P.x, P.z, P.yaw, range, 0.6);
  if (!a) return false;
  strikeAnimal(a, held === 'spear' ? 34 : 12);
  return true;
}

export function strikeAnimal(a: Animal, basePower: number) {
  const def = SPECIES[a.sp];
  const sneak = a.state === 'idle' || a.state === 'graze' || a.state === 'walk' ? 1.5 : 1;
  const dmg = basePower * (1 + skillLvl('hunting') * 0.08) * sneak;
  a.hp -= dmg;
  damageHeld(1);
  audio.play('impact', a.x, a.z);
  if (a.sp === 'bear') a.provoked = 12;
  if (a.hp <= 0) {
    killAnimal(a);
    useGame.setState((s) => ({
      carcasses: [...s.carcasses, { id: s.nextId, sp: a.sp, x: a.x, z: a.z, t: s.day * 24 + s.hour, meat: def.meat, meatQty: def.meatQty, hide: def.hide }],
      nextId: s.nextId + 1,
      stats: { ...s.stats, kills: s.stats.kills + 1 },
    }));
    addXp('hunting', 6);
    pushMessage(`${def.name} down. Butcher it before the meat spoils.`, 'good');
    useGame.setState((s) => ({ vitals: { ...s.vitals, stress: Math.max(0, s.vitals.stress - 4) } }));
  } else {
    a.state = def.predator ? 'charge' : 'flee';
    a.timer = 8;
    pushMessage(def.predator ? 'You hit it. It comes for you!' : 'You hit the animal. It bolts.', 'warn');
    if (def.predator) a.provoked = 10;
  }
}

export function butcher(id: number) {
  const s = useGame.getState();
  const c = s.carcasses.find((x) => x.id === id);
  if (!c) return;
  if (!(s.held === 'knife' || invCount('knife') > 0)) { pushMessage('You need a knife to butcher.', 'warn'); return; }
  const mult = 1 + skillLvl('hunting') * 0.05;
  const qty = Math.max(1, Math.round(c.meatQty * mult));
  invAdd(c.meat, qty, 100);
  if (c.hide > 0) invAdd('hide', c.hide);
  useGame.setState((x) => ({ carcasses: x.carcasses.filter((k) => k.id !== id) }));
  addXp('hunting', 3);
  pushMessage(`You butcher the carcass: ${qty} meat${c.hide ? ' and a hide' : ''}.`, 'good');
  useGame.setState((x) => ({ vitals: { ...x.vitals, stress: Math.max(0, x.vitals.stress - 3) } }));
  audio.play('impact', c.x, c.z);
}

// ----- Fishing -----
export function castLine(): boolean {
  const s = useGame.getState();
  if (s.held !== 'fishing_rod' || invCount('fishing_rod') < 1) { pushMessage('Hold a fishing rod to fish.', 'warn'); return false; }
  const bait = invCount('grub') > 0;
  if (bait) invRemove('grub', 1);
  const lvl = skillLvl('fishing');
  const wait = (5 + rng01() * 10) * (bait ? 0.75 : 1) * (1 - lvl * 0.04);
  useGame.setState({ fishing: { state: 'wait', t: Math.max(3, wait), bait, lengthT: 0 } });
  audio.play('cast', P.x, P.z);
  pushMessage(bait ? 'You cast the line with bait.' : 'You cast the line. Wait for a bite.', 'info');
  return true;
}

export function reelFishing(kind: 'fish' | 'bite') {
  const s = useGame.getState();
  if (s.fishing.state === 'idle') return;
  if (s.fishing.state === 'wait') {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    pushMessage('You reel in, nothing on the line.', 'info');
    audio.play('reel', P.x, P.z);
    return;
  }
  // bite
  if (kind === 'bite') {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    const region = regionAt(P.x, P.z);
    const hour = s.hour;
    const fishRoll = rng01();
    let fish = 'perch_raw';
    if (region === 'lake' || region === 'riverlands') {
      if (fishRoll < 0.4) fish = 'perch_raw';
      else if (fishRoll < 0.8) fish = 'trout_raw';
      else fish = 'pike_raw';
    }
    if (region === 'riverlands' && fishRoll < 0.6) fish = 'trout_raw';
    if (hour < 6 || hour > 19) fish = fishRoll < 0.5 ? 'perch_raw' : fish;
    const ok = rng01() < 0.75 + skillLvl('fishing') * 0.02;
    if (ok) {
      invAdd(fish, 1, 100);
      addXp('fishing', 5);
      useGame.setState((x) => ({ stats: { ...x.stats, catches: x.stats.catches + 1 } }));
      pushMessage(`Caught a ${ITEMS[fish].name.replace(' (raw)', '').replace('Raw ', '')}!`, 'good');
      addJournal('Caught a fish', `A ${ITEMS[fish].name.toLowerCase()} from ${region === 'lake' ? 'the Great Lake' : 'the river'}. Fishing keeps the camp fed.`, 'survival');
    } else {
      pushMessage('The fish got away. The hook came back empty.', 'warn');
      addXp('fishing', 1);
    }
    audio.play('splash', P.x, P.z);
    return;
  }
  useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
  pushMessage('The fish let go.', 'warn');
}

// ----- Interaction helpers used by sim -----
export function discoverNearby(x: number, z: number): boolean {
  const poi = discoverPoi(x, z);
  if (!poi) return false;
  const s = useGame.getState();
  if (s.discovered.includes(poi.id)) return false;
  useGame.setState({ discovered: [...s.discovered, poi.id] });
  addJournal(poi.name, poi.note ?? '', 'discovery');
  pushMessage(`Discovered: ${poi.name}`, 'good');
  addXp('navigation', 3);
  return true;
}

export function placeMarker(label: string, x = P.x, z = P.z) {
  const s = useGame.getState();
  useGame.setState({ markers: [...s.markers, { id: s.nextId, x, z, label }], nextId: s.nextId + 1 });
  pushMessage(`Marker placed: ${label}`, 'info');
}

export function addNote(title: string, text: string) {
  addJournal(title, text, 'note');
}

// ----- Sleeping -----
export function fastForward(hours: number, sim: (dtH: number) => void) {
  const steps = Math.max(1, Math.round(hours * 60));
  for (let i = 0; i < steps; i++) sim(1 / 60);
}

// ----- Save / load -----
export const SAVE_KEYS = ['auto', 'slot1', 'slot2', 'slot3'];

export function snapshot(): Record<string, unknown> {
  const s = useGame.getState();
  return {
    seed: s.seed, day: s.day, hour: s.hour, playSec: s.playSec,
    weather: s.weather, vitals: s.vitals, inv: s.inv, equip: s.equip, held: s.held,
    skills: s.skills, structures: s.structures, nextId: s.nextId, felled: Object.keys(s.felled),
    gathered: s.gathered, identified: s.identified, discovered: s.discovered, explored: s.explored,
    markers: s.markers, journal: s.journal, clues: s.clues, carcasses: s.carcasses,
    flashlight: s.flashlight, flashBattery: s.flashBattery, stats: s.stats, introSeen: s.introSeen,
    durability: s.durability,
    pos: { x: P.x, y: P.y, z: P.z, yaw: P.yaw, pitch: P.pitch },
    savedAt: Date.now(), format: SAVE_FORMAT,
  };
}

export async function saveTo(key: string, label?: string) {
  const s = useGame.getState();
  const text = label ?? `Day ${s.day}, ${timeStr(s.hour)} — ${REGION_LABEL(P.x, P.z)}`;
  try {
    await writeSave(key, text, snapshot());
    useGame.setState({ lastAutosave: performance.now(), saveNote: `Saved to ${key === 'auto' ? 'autosave' : key}` });
    if (key !== 'auto') pushMessage('Game saved.', 'good');
    return true;
  } catch (e) {
    pushMessage(`Save failed: ${(e as Error).message}`, 'bad');
    return false;
  }
}
function REGION_LABEL(x: number, z: number) {
  const names: Record<string, string> = { evergreen: 'Evergreen Forest', lake: 'Great Lake', riverlands: 'Riverlands', highlands: 'Highlands', forgotten: 'Forgotten Territory', deep: 'Deep Wilderness' };
  return names[regionAt(x, z)];
}

export function restoreFrom(snap: Record<string, unknown>): boolean {
  try {
    const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
    const arr = <T,>(v: unknown, d: T[]): T[] => (Array.isArray(v) ? (v as T[]) : d);
    const obj = <T,>(v: unknown, d: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : d);
    const pos = obj(snap.pos, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 } as Record<string, number>);
    const inv = arr<Slot>(snap.inv, []).filter((x) => x && ITEMS[x.id]);
    const vitals = { ...DEFAULT_VITALS, ...obj<Partial<Vitals>>(snap.vitals, {}) };
    resetAnimals();
    felledTrees.clear();
    for (const k of arr<string>(snap.felled, [])) felledTrees.add(k);
    useGame.setState({
      ...INITIAL,
      settings: useGame.getState().settings,
      durability: obj<Record<string, number>>(snap.durability, {}),
      openCache: null,
      screen: 'playing',
      inGame: true,
      seed: n(snap.seed, INITIAL.seed),
      day: n(snap.day, 1),
      hour: n(snap.hour, 7.5),
      playSec: n(snap.playSec, 0),
      weather: { ...INITIAL.weather, ...obj(snap.weather, {}) } as typeof INITIAL.weather,
      vitals,
      inv,
      equip: obj<Equipment>(snap.equip, {}),
      held: typeof snap.held === 'string' ? snap.held : null,
      skills: { ...INITIAL.skills, ...obj<Record<SkillId, number>>(snap.skills, {} as Record<SkillId, number>) },
      structures: arr<Structure>(snap.structures, []),
      nextId: n(snap.nextId, 1000),
      felled: Object.fromEntries(arr<string>(snap.felled, []).map((k) => [k, 1])),
      gathered: obj<Record<string, number>>(snap.gathered, {}),
      identified: arr<string>(snap.identified, []),
      discovered: arr<string>(snap.discovered, []),
      explored: arr<string>(snap.explored, []),
      markers: arr(snap.markers, []),
      journal: arr(snap.journal, []),
      clues: arr<string>(snap.clues, []),
      carcasses: arr(snap.carcasses, []),
      flashlight: !!snap.flashlight,
      flashBattery: n(snap.flashBattery, 0),
      stats: { ...INITIAL.stats, ...obj(snap.stats, {}) },
      introSeen: true,
      dead: false,
      deathCause: '',
      buildPlan: null,
      fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 },
      prompt: null,
      msgs: [],
    } as never);
    const id = useGame.getState().journal.reduce((m, j) => Math.max(m, j.id), 0);
    journalSeqFromSave(id);
    resetPlayer(n(pos.x, 0), n(pos.z, 0), n(pos.yaw, 0));
    P.y = n(pos.y, P.y);
    P.pitch = n(pos.pitch, 0);
    return true;
  } catch {
    return false;
  }
}

export async function loadFrom(key: string): Promise<{ ok: boolean; error?: string }> {
  const r = await readSave(key);
  if (!r.ok) return { ok: false, error: r.error };
  const good = restoreFrom(r.snapshot);
  if (!good) return { ok: false, error: 'The save contents were incomplete.' };
  return { ok: true };
}

// ----- New game and flow -----
export function startNewGame() {
  resetAnimals();
  felledTrees.clear();
  chopProgress.clear();
  const inv: Slot[] = [];
  for (const [id, qty] of STARTING_INVENTORY) {
    const def = ITEMS[id];
    inv.push({ id, qty: Math.min(qty, def.stack), fresh: def.food ? 100 : undefined });
  }
  const spawn = { x: -18, z: -10 };
  resetPlayer(spawn.x, spawn.z, 0.5);
  useGame.setState({
    ...INITIAL,
    settings: useGame.getState().settings,
    screen: 'intro',
    inGame: true,
    inv,
    equip: { ...STARTING_EQUIPMENT },
    held: 'knife',
    introSeen: false,
    dead: false,
    structures: [],
    nextId: 1,
    journal: [],
    msgs: [],
    pos: { x: spawn.x, z: spawn.z, yaw: 0.5, region: 'evergreen', chunk: chunkOf(spawn.x, spawn.z) },
  } as never);
  journalSeqFromSave(0);
  addJournal('Day 1 — The slide', 'The ridge gave way under the traverse. The rope snapped, and when the dust settled the group was gone. I have my pack, a bottle, and the compass. The others are somewhere up or down this valley. The plan was to meet at the lake. I will start there.', 'story');
  addJournal('Survival first', 'Water, warmth, shelter, then food. In that order, no matter how the day is going.', 'survival');
}

