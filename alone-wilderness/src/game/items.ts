// Item, recipe, structure and skill definitions. All gameplay numbers live here or in survival.ts.

export type Category = 'material' | 'food' | 'medicine' | 'tool' | 'clothing' | 'container' | 'clue' | 'misc';
export type Slotname = 'head' | 'body' | 'legs' | 'feet' | 'outer';

export interface FoodProps {
  fullness: number;     // calories expressed as fullness points
  hydration: number;
  spoil: number;        // freshness lost per game hour
  illness: number;      // chance (0-1) of causing illness when eaten
  cooked?: boolean;
  poison?: number;      // illness intensity if eaten (poisonous mushrooms)
}
export interface ItemDef {
  id: string;
  name: string;
  cat: Category;
  kg: number;
  stack: number;
  desc: string;
  food?: FoodProps;
  equip?: Slotname;
  insulation?: number;
  waterproof?: number;
  bleedStop?: number;    // levels of bleeding stopped when applied
  illnessCure?: number;  // points of illness removed
  tool?: { power: number; kind: 'blade' | 'axe' | 'spear' | 'rod' | 'striker' | 'sleep' };
  durability?: number;
  fresh?: boolean;       // carries a freshness meter
}

const F = (fullness: number, hydration: number, spoil: number, illness: number, cooked = false, poison = 0): FoodProps =>
  ({ fullness, hydration, spoil, illness, cooked, poison });

export const ITEMS: Record<string, ItemDef> = {};
function def(d: ItemDef) { ITEMS[d.id] = d; }

// Materials
def({ id: 'stick', name: 'Dry Stick', cat: 'material', kg: 0.1, stack: 50, desc: 'Fallen dead branch. Kindling and shelter frames.' });
def({ id: 'stone', name: 'River Stone', cat: 'material', kg: 0.4, stack: 20, desc: 'Fist-sized stone. Can be knapped or used for fire rings.' });
def({ id: 'flint', name: 'Flint Nodule', cat: 'material', kg: 0.05, stack: 20, desc: 'Sharp-edged flint. Strikes sparks against steel or a knife edge.' });
def({ id: 'fiber', name: 'Plant Fiber', cat: 'material', kg: 0.01, stack: 40, desc: 'Stripped reed and nettle fiber. Twists into cordage.' });
def({ id: 'cordage', name: 'Cordage', cat: 'material', kg: 0.05, stack: 40, desc: 'Twisted plant cordage. Lashes frames and rigs.' });
def({ id: 'pinecone', name: 'Pinecone', cat: 'material', kg: 0.05, stack: 30, desc: 'Resinous cone. Holds a spark well as tinder.' });
def({ id: 'dry_grass', name: 'Dry Grass', cat: 'material', kg: 0.03, stack: 40, desc: 'Sun-bleached grass. Burns fast.' });
def({ id: 'tinder', name: 'Tinder Bundle', cat: 'material', kg: 0.03, stack: 40, desc: 'Shredded bark and dry grass, ready to catch a spark.' });
def({ id: 'firewood', name: 'Firewood', cat: 'material', kg: 1.2, stack: 10, desc: 'Split dry wood. Burns for about an hour and a half.' });
def({ id: 'hook', name: 'Fish Hook', cat: 'material', kg: 0.01, stack: 20, desc: 'Bent from a can lid. Sharp enough to hold a fish.' });
def({ id: 'tin_can', name: 'Tin Can', cat: 'material', kg: 0.1, stack: 10, desc: 'Rusted food can. Cut, bent and boiled into tools.' });
def({ id: 'cloth', name: 'Cloth Strip', cat: 'material', kg: 0.05, stack: 10, desc: 'Clean fabric strip. Can be torn into bandages.' });
def({ id: 'tent_cloth', name: 'Tent Fabric', cat: 'material', kg: 0.4, stack: 5, desc: 'Ripped nylon tent fly from the wreck.' });
def({ id: 'rope', name: 'Nylon Rope', cat: 'material', kg: 0.2, stack: 10, desc: 'Ten metres of good rope. Worth more than gold out here.' });
def({ id: 'matches', name: 'Waterproof Matches', cat: 'material', kg: 0.01, stack: 30, desc: 'Strike anywhere. Less reliable when damp.' });
def({ id: 'grub', name: 'Rotten-log Grub', cat: 'material', kg: 0.01, stack: 20, desc: 'Fat larva. Excellent bait for fish.' });
def({ id: 'hide', name: 'Animal Hide', cat: 'material', kg: 1.0, stack: 5, desc: 'Cured hide. Useful for warmth and repairs.', fresh: false });

// Food and water
def({ id: 'blueberry', name: 'Wild Blueberries', cat: 'food', kg: 0.05, stack: 30, desc: 'Sweet and quick. Spoils within a day.', fresh: true, food: F(6, 3, 6, 0) });
def({ id: 'chanterelle', name: 'Golden Chanterelle', cat: 'food', kg: 0.05, stack: 20, desc: 'Fruity scent, ridged cap. Must be identified before eating.', fresh: true, food: F(9, 1, 5, 0.05) });
def({ id: 'amanita', name: 'White Cap Mushroom', cat: 'food', kg: 0.05, stack: 20, desc: 'Pale cap and white gills. Looks like an edible mushroom. It is not.', fresh: true, food: F(3, 0, 5, 1, false, 70) });
def({ id: 'venison_raw', name: 'Raw Venison', cat: 'food', kg: 0.8, stack: 6, desc: 'Fresh deer meat. Cook it before it spoils.', fresh: true, food: F(30, 4, 7, 0.25) });
def({ id: 'venison', name: 'Cooked Venison', cat: 'food', kg: 0.6, stack: 6, desc: 'Seared and safe. Keeps a good while.', fresh: true, food: F(44, 2, 2, 0, true) });
def({ id: 'rabbit_raw', name: 'Raw Rabbit', cat: 'food', kg: 0.4, stack: 6, desc: 'Small, lean, and risky raw.', fresh: true, food: F(13, 2, 7, 0.2) });
def({ id: 'rabbit', name: 'Cooked Rabbit', cat: 'food', kg: 0.3, stack: 6, desc: 'Lean roasted rabbit.', fresh: true, food: F(20, 2, 2, 0, true) });
def({ id: 'grouse_raw', name: 'Raw Grouse', cat: 'food', kg: 0.3, stack: 6, desc: 'Ground bird. Cook it first.', fresh: true, food: F(11, 2, 7, 0.15) });
def({ id: 'grouse', name: 'Cooked Grouse', cat: 'food', kg: 0.25, stack: 6, desc: 'Crisp skin, tender meat.', fresh: true, food: F(17, 2, 2, 0, true) });
def({ id: 'trout_raw', name: 'Raw Trout', cat: 'food', kg: 0.35, stack: 6, desc: 'Silver and firm. Parasites are common raw.', fresh: true, food: F(14, 3, 8, 0.12) });
def({ id: 'trout', name: 'Cooked Trout', cat: 'food', kg: 0.3, stack: 6, desc: 'Flaky and safe.', fresh: true, food: F(22, 3, 2, 0, true) });
def({ id: 'perch_raw', name: 'Raw Perch', cat: 'food', kg: 0.2, stack: 6, desc: 'Small lake perch.', fresh: true, food: F(9, 2, 8, 0.1) });
def({ id: 'perch', name: 'Cooked Perch', cat: 'food', kg: 0.18, stack: 6, desc: 'Sweet and light.', fresh: true, food: F(15, 2, 2, 0, true) });
def({ id: 'pike_raw', name: 'Raw Pike', cat: 'food', kg: 0.9, stack: 2, desc: 'A big lake pike. A full meal for several hours.', fresh: true, food: F(30, 3, 8, 0.12) });
def({ id: 'pike', name: 'Cooked Pike', cat: 'food', kg: 0.7, stack: 2, desc: 'Firm white fillet.', fresh: true, food: F(40, 3, 2, 0, true) });
def({ id: 'trail_mix', name: 'Trail Mix', cat: 'food', kg: 0.15, stack: 6, desc: 'Nuts, raisins and chocolate. Dense calories.', food: F(34, -2, 0, 0) });
def({ id: 'energy_bar', name: 'Energy Bar', cat: 'food', kg: 0.1, stack: 6, desc: 'Packaged bar. Expires never, tastes like cardboard.', food: F(28, -1, 0, 0) });
def({ id: 'hard_biscuit', name: 'Hard Biscuit', cat: 'food', kg: 0.12, stack: 6, desc: 'Rationed emergency biscuit.', food: F(20, -3, 0, 0) });

// Water containers
def({ id: 'bottle_empty', name: 'Steel Bottle (empty)', cat: 'container', kg: 0.2, stack: 1, desc: 'Dented steel bottle with a screw cap.' });
def({ id: 'bottle_full', name: 'Untreated Water', cat: 'container', kg: 0.8, stack: 1, desc: 'Cloudy water. Boil it or risk a stomach illness.', food: F(0, 35, 0, 0.3) });
def({ id: 'bottle_clean', name: 'Boiled Water', cat: 'container', kg: 0.8, stack: 1, desc: 'Boiled and cooled. Safe to drink.', food: F(0, 35, 0, 0) });
def({ id: 'cookpot', name: 'Cookpot', cat: 'container', kg: 0.5, stack: 1, desc: 'Improvised pot. Cooking in it cuts the risk from raw meat.' });

// Medicine
def({ id: 'bandage', name: 'Bandage', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Stops bleeding. Also wraps sprains.', bleedStop: 1 });
def({ id: 'yarrow', name: 'Yarrow', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Bitter herb. Eases fever and stomach trouble when chewed or brewed.', illnessCure: 30 });
def({ id: 'plantain', name: 'Plantain Leaves', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Crushed leaves pressed onto cuts slow bleeding.', bleedStop: 0.5 });

// Tools and equipment
def({ id: 'knife', name: 'Knife', cat: 'tool', kg: 0.2, stack: 1, desc: 'Fixed-blade knife. Needed for butchering and crafting.', durability: 90, tool: { power: 12, kind: 'blade' } });
def({ id: 'hatchet', name: 'Hatchet', cat: 'tool', kg: 1.1, stack: 1, desc: 'Chops trees for firewood and timber.', durability: 120, tool: { power: 1, kind: 'axe' } });
def({ id: 'spear', name: 'Sharpened Spear', cat: 'tool', kg: 1.4, stack: 1, desc: 'A hardwood spear. Lunge at game from close range.', durability: 70, tool: { power: 34, kind: 'spear' } });
def({ id: 'fishing_rod', name: 'Fishing Rod', cat: 'tool', kg: 0.3, stack: 1, desc: 'Improvised line and hook. Cast from the shore with E.', durability: 60, tool: { power: 0, kind: 'rod' } });
def({ id: 'striker', name: 'Flint and Steel', cat: 'tool', kg: 0.05, stack: 1, desc: 'Sparks fire with skill. Needs tinder and kindling.', durability: 200, tool: { power: 0, kind: 'striker' } });
def({ id: 'compass', name: 'Compass', cat: 'tool', kg: 0.05, stack: 1, desc: 'Shows heading. Helps reading terrain and landmarks.' });
def({ id: 'flashlight', name: 'Flashlight', cat: 'tool', kg: 0.2, stack: 1, desc: 'Press F to toggle. Batteries last a few hours.' });
def({ id: 'battery', name: 'Battery', cat: 'material', kg: 0.03, stack: 4, desc: 'Fresh battery for the flashlight.' });

// Clothing
def({ id: 'cap', name: 'Hiking Cap', cat: 'clothing', kg: 0.1, stack: 1, desc: 'Sun and drizzle cap.', equip: 'head', insulation: 0.1, waterproof: 0 });
def({ id: 'synthetic_shirt', name: 'Synthetic Shirt', cat: 'clothing', kg: 0.3, stack: 1, desc: 'Quick-dry base layer.', equip: 'body', insulation: 0.3, waterproof: 0 });
def({ id: 'wool_sweater', name: 'Wool Sweater', cat: 'clothing', kg: 0.7, stack: 1, desc: 'Keeps warmth even when damp.', equip: 'body', insulation: 0.75, waterproof: 0.1 });
def({ id: 'hiking_pants', name: 'Hiking Pants', cat: 'clothing', kg: 0.5, stack: 1, desc: 'Durable trousers.', equip: 'legs', insulation: 0.25, waterproof: 0.1 });
def({ id: 'hiking_boots', name: 'Hiking Boots', cat: 'clothing', kg: 1.0, stack: 1, desc: 'Leather boots with good grip.', equip: 'feet', insulation: 0.2, waterproof: 0.6 });
def({ id: 'light_jacket', name: 'Light Jacket', cat: 'clothing', kg: 0.6, stack: 1, desc: 'Water-resistant shell.', equip: 'outer', insulation: 0.35, waterproof: 0.5 });
def({ id: 'rain_poncho', name: 'Rain Poncho', cat: 'clothing', kg: 0.3, stack: 1, desc: 'Full waterproof poncho.', equip: 'outer', insulation: 0.1, waterproof: 1 });

// Clues and story
def({ id: 'torn_map', name: 'Torn Trail Map', cat: 'clue', kg: 0.02, stack: 1, desc: 'Half a trail map with a route circled and the words “meet at the lake, DON’T go north”.' });
def({ id: 'expedition_roster', name: 'Expedition Roster', cat: 'clue', kg: 0.02, stack: 1, desc: 'Six names. One has been crossed out in pencil.' });
def({ id: 'expedition_note', name: 'Cairn Note', cat: 'clue', kg: 0.02, stack: 1, desc: 'Signed with your own initials. Dated three days after the accident.' });
def({ id: 'ranger_notes_1', name: 'Cabin Weather Log', cat: 'clue', kg: 0.02, stack: 1, desc: 'Daily temperatures and a note: “The creek floods in spring. Fish the bend.”' });
def({ id: 'ranger_notes_2', name: 'Ranger Field Notes', cat: 'clue', kg: 0.03, stack: 1, desc: 'Plant and mushroom sketches. Amanita cap is smooth and white, with a cup at the base.' });

export interface Recipe {
  id: string;
  name: string;
  out: [string, number];
  needs: [string, number][];
  tool?: string;         // tool needed in the backpack
  skill?: string;
  minSkill?: number;
  category: 'basic' | 'tools' | 'camp' | 'medicine';
}

export const RECIPES: Recipe[] = [
  { id: 'cordage', name: 'Twist cordage', out: ['cordage', 1], needs: [['fiber', 3]], category: 'basic' },
  { id: 'tinder', name: 'Make tinder bundle', out: ['tinder', 1], needs: [['dry_grass', 2], ['pinecone', 1]], category: 'basic' },
  { id: 'stone_knife', name: 'Knapped stone knife', out: ['knife', 1], needs: [['stone', 1], ['stick', 1], ['cordage', 1]], category: 'tools' },
  { id: 'hook', name: 'Bend fish hook', out: ['hook', 1], needs: [['tin_can', 1]], tool: 'knife', category: 'tools' },
  { id: 'striker', name: 'Flint striker', out: ['striker', 1], needs: [['flint', 1]], tool: 'knife', category: 'tools' },
  { id: 'hatchet', name: 'Stone hatchet', out: ['hatchet', 1], needs: [['stone', 2], ['stick', 1], ['cordage', 2]], category: 'tools' },
  { id: 'spear', name: 'Hardwood spear', out: ['spear', 1], needs: [['stick', 2], ['stone', 1], ['cordage', 1]], tool: 'knife', skill: 'woodworking', minSkill: 0, category: 'tools' },
  { id: 'fishing_rod', name: 'Fishing rod', out: ['fishing_rod', 1], needs: [['stick', 1], ['cordage', 2], ['hook', 1]], tool: 'knife', category: 'tools' },
  { id: 'cookpot', name: 'Cookpot', out: ['cookpot', 1], needs: [['tin_can', 2], ['cordage', 1]], tool: 'knife', category: 'tools' },
  { id: 'cloth', name: 'Tear tent fabric to strips', out: ['cloth', 3], needs: [['tent_cloth', 1]], tool: 'knife', category: 'medicine' },
  { id: 'bandage', name: 'Roll bandages', out: ['bandage', 2], needs: [['cloth', 1]], tool: 'knife', category: 'medicine' },
];

export interface StructureDef {
  id: 'fire' | 'leanto' | 'cache' | 'snare';
  name: string;
  needs: [string, number][];
  tool?: string;
  desc: string;
  radius: number;
}

export const STRUCTURES: StructureDef[] = [
  { id: 'fire', name: 'Stone Fire Ring', needs: [['stone', 6]], desc: 'Contains a fire. Warmth, cooking and boiling water. Rain puts it out unless sheltered.', radius: 1.4 },
  { id: 'leanto', name: 'Lean-to Shelter', needs: [['stick', 8], ['cordage', 3]], tool: 'hatchet', desc: 'A roofed shelter that keeps rain off and lets you rest.', radius: 2.2 },
  { id: 'cache', name: 'Storage Cache', needs: [['stick', 6], ['cordage', 2]], tool: 'hatchet', desc: 'Woven cache for 8 items. Keeps food out of the rain.', radius: 0.9 },
  { id: 'snare', name: 'Rabbit Snare', needs: [['cordage', 2], ['stick', 2]], desc: 'Spring snare set on a trail. Checks for game later.', radius: 0.6 },
];

export const CACHE_SLOTS = 8;

export type SkillId = 'fishing' | 'firecraft' | 'hunting' | 'tracking' | 'navigation' | 'woodworking' | 'knowledge';
export const SKILLS: { id: SkillId; name: string; desc: string }[] = [
  { id: 'fishing', name: 'Fishing', desc: 'Faster bites and better catches at the water.' },
  { id: 'firecraft', name: 'Firecraft', desc: 'Higher chance to light fires in damp or windy conditions.' },
  { id: 'hunting', name: 'Hunting', desc: 'Stronger spear lunges and more meat per animal.' },
  { id: 'tracking', name: 'Tracking', desc: 'Read animal tracks on the ground and follow them.' },
  { id: 'navigation', name: 'Navigation', desc: 'Reveals more of the map as you walk.' },
  { id: 'woodworking', name: 'Woodworking', desc: 'Tools last longer and chopping goes faster.' },
  { id: 'knowledge', name: 'Field Knowledge', desc: 'Identify plants and mushrooms safely.' },
];

export function skillLevel(xp: number): number {
  return Math.min(10, Math.floor(Math.sqrt(xp / 4)));
}

export const STARTING_INVENTORY: [string, number][] = [
  ['bottle_full', 1], ['trail_mix', 2], ['energy_bar', 2], ['hard_biscuit', 2],
  ['bandage', 3], ['matches', 12], ['compass', 1], ['flashlight', 1], ['battery', 1],
  ['knife', 1], ['cordage', 2],
];
export const STARTING_EQUIPMENT: Partial<Record<Slotname, string>> = {
  head: 'cap', body: 'synthetic_shirt', legs: 'hiking_pants', feet: 'hiking_boots', outer: 'light_jacket',
};

export function itemName(id: string, identified = true): string {
  const d = ITEMS[id];
  if (!d) return id;
  if (!identified && (id === 'chanterelle' || id === 'amanita')) return 'Unidentified Mushroom';
  return d.name;
}
