import { create } from 'zustand';
import { WORLD_SEED, START_HOUR } from './constants';
import { DEFAULT_VITALS, EnvSample, Vitals } from './survival';
import { SkillId, Slotname, StructureDef } from './items';
import { WeatherKind } from './weather';
import { Region } from './world';

export type Screen = 'menu' | 'intro' | 'playing' | 'paused' | 'inventory' | 'crafting' | 'map' | 'journal' | 'condition' | 'settings' | 'load' | 'credits' | 'dead' | 'ending';

export interface Slot { id: string; qty: number; fresh?: number }
export type Equipment = Partial<Record<Slotname, string>>;
export interface Structure {
  id: number;
  kind: StructureDef['id'];
  x: number; z: number; rot: number;
  lit?: boolean;        // fire only
  fuel?: number;        // game hours of burning fuel (fire)
  cache?: (Slot | null)[];
  set?: boolean;        // snare set
  readyAt?: number;     // game-time hour when snare may have caught something
  built: number;
  need?: Record<string, number>; // cabin: materials still to be delivered
  rack?: { id: string; prog: number }[]; // drying rack contents
}
/** An item lying on the ground: overflow, discards, felled timber, spent arrows. */
export interface Drop { id: number; item: string; qty: number; x: number; z: number; fresh?: number }
export interface Carcass { id: number; sp: string; x: number; z: number; t: number; meat: string; meatQty: number; hide: number; }
export interface Marker { id: number; x: number; z: number; label: string }
export interface JournalEntry { id: number; day: number; hour: number; title: string; text: string; cat: 'discovery' | 'survival' | 'clue' | 'note' | 'story' }

/** 0 Low, 1 Medium, 2 High, 3 Ultra. */
export type Level = 0 | 1 | 2 | 3;
export type GfxKey = 'shadows' | 'view' | 'vegetation' | 'effects' | 'water';
export interface Settings {
  master: number; ambience: number; sfx: number;
  sensitivity: number; fov: number; quality: Level; showFps: boolean; invertY: boolean; tips: boolean; adaptive: boolean;
  /** Individual graphics choices that differ from the preset. */
  gfx: Partial<Record<GfxKey, Level>>;
  /** Share of the screen's resolution the world is drawn at. */
  scale: number;
  /** How strongly the camera moves with the body, 0 to 1. */
  motion: number;
}
/** The level in force for one part of the picture: the player's own choice, otherwise the preset. */
export function gfx(s: Settings, k: GfxKey): Level { return s.gfx?.[k] ?? s.quality; }
export const DEFAULT_SETTINGS: Settings = {
  master: 0.8, ambience: 0.6, sfx: 0.8, sensitivity: 1, fov: 72, quality: 1, showFps: false, invertY: false, tips: true, adaptive: true, gfx: {}, scale: 1, motion: 1,
};

export interface WeatherState { kind: WeatherKind; cloud: number; rain: number; wind: number; fog: number; timer: number; gust: number }
export interface Msg { id: number; text: string; t: number; tone: 'info' | 'warn' | 'good' | 'bad' }

export interface FishingState { state: 'idle' | 'wait' | 'bite'; t: number; bait: boolean; lengthT: number; x?: number; z?: number }

export interface GameState {
  screen: Screen;
  inGame: boolean;
  seed: number;
  day: number;
  hour: number;
  playSec: number;
  weather: WeatherState;
  vitals: Vitals;
  env: EnvSample;
  ambient: number;
  warnings: string[];
  inv: Slot[];
  equip: Equipment;
  held: string | null;
  skills: Record<SkillId, number>;
  structures: Structure[];
  nextId: number;
  felled: Record<string, number>;
  gathered: Record<string, number>;   // pickup id -> game hour when taken
  identified: string[];
  discovered: string[];
  explored: string[];                 // 30 m map cells "cx,cz"
  markers: Marker[];
  journal: JournalEntry[];
  clues: string[];
  carcasses: Carcass[];
  drops: Drop[];
  tipsDone: string[];
  tip: string | null;
  rescued: boolean;
  buildPlan: StructureDef['id'] | null;
  fishing: FishingState;
  flashlight: boolean;
  flashBattery: number;              // game hours of light left
  prompt: string | null;
  msgs: Msg[];
  pos: { x: number; z: number; yaw: number; region: Region; chunk: [number, number] };
  sleeping: boolean;
  dead: boolean;
  deathCause: string;
  lastAutosave: number;
  saveNote: string;
  settings: Settings;
  fps: number;
  stats: { kills: number; catches: number; crafts: number; distance: number };
  introSeen: boolean;
  durability: Record<string, number>;
  openCache: number | null;
}

export const INITIAL: Omit<GameState, 'screen' | 'settings'> & { settings: Settings } = {
  inGame: false,
  seed: WORLD_SEED,
  day: 1,
  hour: START_HOUR,
  playSec: 0,
  weather: { kind: 'clear', cloud: 0.12, rain: 0, wind: 0.15, fog: 0, timer: 200, gust: 0 },
  vitals: { ...DEFAULT_VITALS },
  env: { ambient: 12, warmth: 0, rain: 0, wind: 0.15, insulation: 1, waterproof: 0.3, sheltered: false, alone: true, night: false, fireNear: false },
  ambient: 12,
  warnings: [],
  inv: [],
  equip: {},
  held: 'knife',
  skills: { fishing: 0, firecraft: 0, hunting: 0, tracking: 0, navigation: 0, woodworking: 0, knowledge: 0 },
  structures: [],
  nextId: 1,
  felled: {},
  gathered: {},
  identified: [],
  discovered: [],
  explored: [],
  markers: [],
  journal: [],
  clues: [],
  carcasses: [],
  drops: [],
  tipsDone: [],
  tip: null,
  rescued: false,
  buildPlan: null,
  fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 },
  flashlight: false,
  flashBattery: 0,
  prompt: null,
  msgs: [],
  pos: { x: 0, z: 0, yaw: 0, region: 'evergreen', chunk: [0, 0] },
  sleeping: false,
  dead: false,
  deathCause: '',
  lastAutosave: 0,
  saveNote: '',
  settings: { ...DEFAULT_SETTINGS },
  fps: 0,
  stats: { kills: 0, catches: 0, crafts: 0, distance: 0 },
  introSeen: false,
  durability: {},
  openCache: null,
};

let msgSeq = 1;
let jSeq = 1;
export const useGame = create<GameState>()(() => ({ ...INITIAL, screen: 'menu' as Screen }));

export function pushMessage(text: string, tone: Msg['tone'] = 'info') {
  const s = useGame.getState();
  const last = s.msgs[s.msgs.length - 1];
  if (last && last.text === text && performance.now() - last.t < 1500) return; // no stutter on key mashing
  const msgs = [...s.msgs, { id: msgSeq++, text, t: performance.now(), tone }].slice(-6);
  useGame.setState({ msgs });
}

export function addJournal(title: string, text: string, cat: JournalEntry['cat']) {
  const s = useGame.getState();
  const entry: JournalEntry = { id: jSeq++, day: s.day, hour: s.hour, title, text, cat };
  useGame.setState({ journal: [...s.journal, entry] });
}

export function setScreen(screen: Screen) {
  useGame.setState({ screen });
}

export function journalSeqFromSave(maxId: number) { jSeq = Math.max(jSeq, maxId + 1); }
