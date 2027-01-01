// First-day guidance: one short, context-aware line at a time. Each tip retires once the player has done the thing.
import type { GameState } from './store';

export interface Tip { id: string; text: string; when: (s: GameState) => boolean; done: (s: GameState) => boolean }
const has = (s: GameState, id: string) => s.inv.some((x) => x.id === id);

export const TIPS: Tip[] = [
  { id: 'bleed', text: 'Your arm is bleeding. Press B to bandage it.', when: (s) => s.vitals.bleeding > 0.2, done: (s) => s.vitals.bleeding <= 0 },
  { id: 'move', text: 'Trails link the lake, the old camp and the cabins. Shift to sprint, Ctrl to crouch. M opens the map.', when: () => true, done: (s) => s.stats.distance > 60 },
  { id: 'gather', text: 'Look at things on the ground and press E. Sticks, stones, pinecones and plant fiber matter most.', when: () => true, done: (s) => Object.keys(s.gathered).length >= 6 },
  { id: 'fire', text: 'Six stones make a fire ring: C for crafting, then Camp. It needs tinder and two sticks to light.', when: () => true, done: (s) => s.structures.some((x) => x.kind === 'fire') },
  { id: 'light', text: 'Stand at the fire ring and press E to light it. Pinecones and dry grass work as tinder.', when: (s) => s.structures.some((x) => x.kind === 'fire'), done: (s) => s.journal.some((j) => j.title === 'First fire') },
  { id: 'water', text: 'The lake is east. Fill an empty bottle at the shore, then boil it at a lit fire.', when: (s) => s.vitals.hydration < 70 || has(s, 'bottle_empty'), done: (s) => has(s, 'bottle_clean') },
  { id: 'hatchet', text: 'A stone hatchet needs 2 stones, a stick and 2 cordage. Hold it with Q and click a tree, or press Enter, to fell it.', when: () => true, done: (s) => Object.keys(s.felled).length > 0 },
  { id: 'shelter', text: 'Nights drop near freezing. A lean-to (8 sticks, 3 cordage) beside a fire will carry you through. R to rest.', when: (s) => s.hour > 13 || s.day > 1, done: (s) => s.structures.some((x) => x.kind === 'leanto' || x.kind === 'cabin') },
  { id: 'hunt', text: 'Deer hear footsteps. Crouch, use a bow (3 sticks, 3 cordage) and shoot before they look up.', when: (s) => s.day > 1, done: (s) => s.stats.kills > 0 || s.stats.catches > 1 },
  { id: 'bench', text: 'Logs build a workbench: planks, hide clothing, a pack frame, and in time a cabin.', when: (s) => s.day > 1, done: (s) => s.structures.some((x) => x.kind === 'bench') },
];

export function currentTip(s: GameState): Tip | null {
  for (const t of TIPS) if (!s.tipsDone.includes(t.id) && t.when(s) && !t.done(s)) return t;
  return null;
}
