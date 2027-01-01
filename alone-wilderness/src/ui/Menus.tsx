import { useEffect, useState } from 'react';
import { useGame, setScreen, addJournal, DEFAULT_SETTINGS } from '../game/store';
import { gfx } from '../game/store';
import type { GfxKey, Level, Settings } from '../game/store';
import { lockPointer } from '../game/pointer';
import { listSaves, deleteSave, SlotInfo } from '../game/save';
import { SAVE_KEYS, startNewGame, saveTo, loadFrom, timeStr } from '../game/actions';
import { Button, Panel, useEscape } from './common';
import { audio } from '../game/audio';
import { P } from '../game/player';
import { useGame as store } from '../game/store';
import { REGION_NAMES } from '../game/world';

const SETTINGS_KEY = 'aw-settings-v1';

/** A sensible first preset for this machine, read from the name of its graphics chip. */
function suggestedQuality(): Level {
  try {
    const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return 0;
    const info = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).toLowerCase(); gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/swiftshader|llvmpipe|software|basic render/.test(name)) return 0;
    if (/nvidia|geforce|rtx|gtx|radeon (rx|pro)|apple m\d|arc/.test(name)) return 2;
    return 1;
  } catch { return 1; }
}
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, quality: suggestedQuality() };
    const old = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...old, quality: Math.max(0, Math.min(3, Math.round(Number(old.quality ?? 1)) || 0)) as Level, gfx: { ...(old.gfx ?? {}) } };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function applySettings(next: Settings) {
  useGame.setState({ settings: next });
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* storage may be blocked */ }
  audio.setVolumes({ master: next.master, ambience: next.ambience, sfx: next.sfx });
}

function fmtDate(t: number) {
  return t ? new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

const LEVELS = ['Low', 'Medium', 'High', 'Ultra'] as const;
const GFX_ROWS: [GfxKey, string, readonly string[]][] = [
  ['shadows', 'Shadows', ['Off', 'Medium', 'High', 'Ultra']], ['view', 'View distance', ['Near', 'Medium', 'Far', 'Ultra']], ['vegetation', 'Vegetation', ['Sparse', 'Medium', 'Dense', 'Ultra']],
  ['effects', 'Effects', ['Off', 'Basic', 'High', 'Ultra']], ['water', 'Water reflections', ['Sky only', 'Medium', 'High', 'Ultra']],
];

export function SettingsView({ onBack }: { onBack: () => void }) {
  const s = useGame((x) => x.settings);
  useEscape(onBack);
  const set = (p: Partial<Settings>) => applySettings({ ...s, ...p });
  return (
    <Panel title="Settings" onClose={onBack}>
      <div className="settings">
        <label>Master volume <input type="range" min={0} max={1} step={0.05} value={s.master} onChange={(e) => set({ master: +e.target.value })} /></label>
        <label>Ambience <input type="range" min={0} max={1} step={0.05} value={s.ambience} onChange={(e) => set({ ambience: +e.target.value })} /></label>
        <label>Effects <input type="range" min={0} max={1} step={0.05} value={s.sfx} onChange={(e) => set({ sfx: +e.target.value })} /></label>
        <label>Look sensitivity <input type="range" min={0.3} max={2.5} step={0.05} value={s.sensitivity} onChange={(e) => set({ sensitivity: +e.target.value })} /></label>
        <label>Field of view <input type="range" min={55} max={90} step={1} value={s.fov} onChange={(e) => set({ fov: +e.target.value })} /> <span className="sub">{s.fov}°</span></label>
        <div className="radio-row">
          <span className="gfx-name">Graphics</span>
          {LEVELS.map((name, q) => (
            <button key={name} className={`tab ${s.quality === q ? 'tab-on' : ''}`} onClick={() => set({ quality: q as Level, gfx: {} })} type="button">{name}</button>
          ))}
        </div>
        <details className="gfx-more">
          <summary>Adjust individually{Object.keys(s.gfx).length ? ' (customised)' : ''}</summary>
          {GFX_ROWS.map(([key, name, labels]) => (
            <div className="radio-row" key={key}>
              <span className="gfx-name">{name}</span>
              {labels.map((l, q) => <button key={l} className={`tab ${gfx(s, key) === q ? 'tab-on' : ''}`} onClick={() => set({ gfx: { ...s.gfx, [key]: q as Level } })} type="button">{l}</button>)}
            </div>
          ))}
          <label>Resolution <input type="range" min={0.5} max={1} step={0.05} value={s.scale} onChange={(e) => set({ scale: +e.target.value })} /> <span className="sub">{Math.round(s.scale * 100)}%</span></label>
        </details>
        <label>Head movement <input type="range" min={0} max={1} step={0.1} value={s.motion} onChange={(e) => set({ motion: +e.target.value })} /> <span className="sub">{s.motion === 0 ? 'Off' : `${Math.round(s.motion * 100)}%`}</span></label>
        <label className="check"><input type="checkbox" checked={s.invertY} onChange={(e) => set({ invertY: e.target.checked })} /> Invert up and down</label>
        <label className="check"><input type="checkbox" checked={s.tips} onChange={(e) => set({ tips: e.target.checked })} /> Show first-day guidance</label>
        <label className="check"><input type="checkbox" checked={s.adaptive} onChange={(e) => set({ adaptive: e.target.checked })} /> Lower resolution automatically when the frame rate drops</label>
        <label className="check"><input type="checkbox" checked={s.showFps} onChange={(e) => set({ showFps: e.target.checked })} /> Show FPS counter</label>
        <p className="sub">A preset sets everything at once. Changing one rebuilds part of the forest, so the picture may pause for a moment.</p>
      </div>
    </Panel>
  );
}

const KEYS: [string, string][] = [['W A S D', 'Walk'], ['Arrow keys', 'Look around. Tap to nudge, hold to turn faster'], ['Enter', 'Strike, chop, build. Hold to draw the bow'], ['V', 'Throw the spear, or cancel building'], ['E', 'Use what you are looking at'], ['Q', 'Change what you hold'], ['Shift', 'Run'], ['Z or Ctrl', 'Crouch'], ['Space', 'Jump'], ['I  C  M  J  H', 'Pack, Craft, Map, Journal, Health'], ['G  T  B', 'Eat, drink, bandage'], ['R  F  N', 'Rest, flashlight, map marker'], ['Esc', 'Pause or close']];
export function Controls({ onBack }: { onBack: () => void }) {
  useEscape(onBack);
  return (
    <Panel title="Controls" onClose={onBack}>
      <dl className="keys">{KEYS.map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl>
      <p className="sub">No mouse needed. With a mouse or trackpad, click the scene to look by moving it; left-click is Enter and right-click is V. In menus, the arrow keys move between buttons and scroll, and Enter presses.</p>
    </Panel>
  );
}

export function Credits({ onBack }: { onBack: () => void }) {
  useEscape(onBack);
  return (
    <Panel title="Credits" onClose={onBack}>
      <div className="credits">
        <p><strong>ALONE — THE WILDERNESS</strong></p>
        <p>An original first-person survival game set in a fictional Pacific Northwest wilderness.</p>
        <p>Built with React, Three.js, React Three Fiber, Zustand and Vite. Every sound is synthesized in the browser; every tree, rock and animal is generated procedurally.</p>
        <p>Inspired by the survival philosophy of stories like Hatchet. All characters, places and events are original.</p>
      </div>
    </Panel>
  );
}

export function MainMenu() {
  const [view, setView] = useState<'home' | 'load' | 'settings' | 'controls' | 'credits'>('home');
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { void listSaves(SAVE_KEYS).then(setSlots).catch(() => setSlots([])); }, [view]);
  const hasSave = slots.some((s) => s.ok);

  const [sure, setSure] = useState(false);
  useEscape(view === 'load' ? () => setView('home') : null);
  const newGame = () => {
    if (!sure && slots.some((s) => s.key === 'auto' && s.ok)) { setSure(true); setMsg('A new game replaces the autosave. Games saved in slots are kept. Choose again to start over.'); return; }
    startNewGame();
  };
  const continueGame = async () => {
    const newest = slots.filter((s) => s.ok).sort((a, b) => b.savedAt - a.savedAt)[0];
    if (!newest) { setMsg('There is nothing to continue. Start a new game.'); return; }
    const r = await loadFrom(newest.key);
    if (!r.ok) setMsg(r.error ?? 'Could not load.');
  };
  const loadSlot = async (key: string) => {
    const r = await loadFrom(key);
    if (!r.ok) setMsg(r.error ?? 'Could not load this save.');
  };

  if (view === 'settings') return <div className="menu-wrap"><SettingsView onBack={() => setView('home')} /></div>;
  if (view === 'controls') return <div className="menu-wrap"><Controls onBack={() => setView('home')} /></div>;
  if (view === 'credits') return <div className="menu-wrap"><Credits onBack={() => setView('home')} /></div>;
  return (
    <div className="menu-wrap">
      <div className="menu">
        <div className="title">
          <div className="title-sub">ALONE</div>
          <div className="title-main">THE WILDERNESS</div>
          <div className="title-line" />
        </div>
        {view === 'home' && (
          <nav className="menu-nav">
            <Button variant="primary" onClick={continueGame} disabled={!hasSave}>Continue</Button>
            <Button onClick={newGame}>{sure ? 'Start Over' : 'New Game'}</Button>
            <Button onClick={() => setView('load')}>Load Game</Button>
            <Button onClick={() => setView('settings')}>Settings</Button>
            <Button onClick={() => setView('controls')}>Controls</Button>
            <Button variant="ghost" onClick={() => setView('credits')}>Credits</Button>
          </nav>
        )}
        {view === 'load' && (
          <div className="slot-list">
            {slots.map((s) => (
              <div key={s.key} className="save-row">
                <div>
                  <strong>{s.key === 'auto' ? 'Autosave' : s.key.replace('slot', 'Slot ')}</strong>
                  <div className="sub">{s.ok ? `${s.label} · ${fmtDate(s.savedAt)}` : s.error ?? 'Empty'}</div>
                </div>
                <div className="btn-row">
                  <Button variant="primary" disabled={!s.ok} onClick={() => loadSlot(s.key)}>Load</Button>
                  {s.key !== 'auto' && s.ok && <Button variant="danger" onClick={async () => { await deleteSave(s.key); setSlots(await listSaves(SAVE_KEYS)); }}>Delete</Button>}
                </div>
              </div>
            ))}
            <Button variant="ghost" onClick={() => setView('home')}>Back</Button>
          </div>
        )}
        {msg && <p className="menu-msg">{msg}</p>}
        <p className="menu-foot">Plays with a keyboard alone or with a mouse or trackpad. Saves live in this browser's storage.</p>
      </div>
    </div>
  );
}

export function Intro() {
  const [line, setLine] = useState(0);
  const lines = [
    'The ridge gave way just before dawn.',
    'Six of you went up the valley. By noon there was nobody in sight.',
    'Your arm is cut. You have a pack, a bottle of water, a compass, and a day or two of food.',
    'The lake is where you agreed to meet. Start there, and keep your head.',
  ];
  useEffect(() => {
    const id = window.setInterval(() => {
      P.yaw -= 0.012;
    }, 16);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (line >= lines.length) return;
    const t = window.setTimeout(() => setLine((l) => l + 1), 4200);
    return () => window.clearTimeout(t);
  }, [line]); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = () => {
    audio.start();
    audio.setVolumes(useGame.getState().settings);
    setScreen('playing');
    lockPointer();
  };
  return (
    <div className="intro">
      <div className="intro-text">
        {lines.slice(0, line + 1).map((l, i) => <p key={i} className={i === line ? 'intro-now' : 'intro-past'}>{l}</p>)}
      </div>
      <div className="intro-actions">
        <Button variant="ghost" onClick={() => { audio.start(); setLine(lines.length); }}>Skip</Button>
        {line >= lines.length && <Button variant="primary" onClick={begin}>Begin</Button>}
      </div>
    </div>
  );
}

export function PauseMenu() {
  const [view, setView] = useState<'main' | 'save' | 'load' | 'settings' | 'controls'>('main');
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (view === 'save' || view === 'load') void listSaves(SAVE_KEYS).then(setSlots); }, [view]);
  useEscape(view === 'save' || view === 'load' ? () => setView('main') : null);
  if (view === 'settings') return <div className="pause-wrap"><SettingsView onBack={() => setView('main')} /></div>;
  if (view === 'controls') return <div className="pause-wrap"><Controls onBack={() => setView('main')} /></div>;
  const resume = () => {
    setScreen('playing');
    lockPointer();
  };
  return (
    <div className="pause-wrap">
      <div className="pause">
        <h2>Paused</h2>
        {view === 'main' && (
          <nav className="menu-nav">
            <Button variant="primary" onClick={resume}>Resume</Button>
            <Button onClick={() => setView('save')}>Save Game</Button>
            <Button onClick={() => setView('load')}>Load Game</Button>
            <Button onClick={() => setView('settings')}>Settings</Button>
            <Button onClick={() => setView('controls')}>Controls</Button>
            <Button variant="danger" onClick={() => { audio.hush(); useGame.setState({ inGame: false, screen: 'menu' }); }}>Quit to Menu</Button>
          </nav>
        )}
        {(view === 'save' || view === 'load') && (
          <div className="slot-list">
            {SAVE_KEYS.filter((k) => view === 'load' || k !== 'auto').map((k) => {
              const s = slots.find((x) => x.key === k);
              return (
                <div key={k} className="save-row">
                  <div>
                    <strong>{k === 'auto' ? 'Autosave' : k.replace('slot', 'Slot ')}</strong>
                    <div className="sub">{s?.ok ? `${s.label} · ${fmtDate(s.savedAt)}` : s?.error ?? 'Empty'}</div>
                  </div>
                  {view === 'save' ? (
                    <Button variant="primary" onClick={async () => { const ok = await saveTo(k); setMsg(ok ? `Saved to ${k.replace('slot', 'slot ')}.` : 'Save failed.'); setSlots(await listSaves(SAVE_KEYS)); }}>Save here</Button>
                  ) : (
                    <Button disabled={!s?.ok} onClick={async () => { const r = await loadFrom(k); if (!r.ok) setMsg(r.error ?? 'Could not load.'); }}>Load</Button>
                  )}
                </div>
              );
            })}
            <Button variant="ghost" onClick={() => setView('main')}>Back</Button>
          </div>
        )}
        {msg && <p className="menu-msg">{msg}</p>}
      </div>
    </div>
  );
}

const ADVICE: Record<string, string> = {
  'Blood loss': 'A bandage or crushed plantain stops bleeding. Press B the moment you are cut.',
  Hypothermia: 'Wet clothes lose heat fast. Shelter first, then fire, and dry out before you sleep.',
  Dehydration: 'The lake and river never run dry. Boil what you drink.',
  Starvation: 'Snares and a fishing line work while you do something else.',
  Illness: 'Boil water, cook meat, and carry yarrow.',
  'Wolf attack': 'Wolves keep away from fire and from a raised spear. Be at camp by dark.',
  'Bear attack': 'Give bears room. They charge when surprised up close.',
  'Exposure during rest': 'Sleep dry, sheltered, and beside a fire with enough wood to last.',
};

export function DeathScreen() {
  const cause = useGame((s) => s.deathCause);
  const day = useGame((s) => s.day);
  const hour = useGame((s) => s.hour);
  const stats = useGame((s) => s.stats);
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  useEffect(() => { void listSaves(SAVE_KEYS).then(setSlots); }, []);
  const [msg, setMsg] = useState('');
  const latest = slots.filter((s) => s.ok).sort((a, b) => b.savedAt - a.savedAt)[0];
  return (
    <div className="death">
      <div className="death-card">
        <h1>You did not make it.</h1>
        <p>Cause: <strong>{cause || 'Unknown'}</strong></p>
        <p className="sub">Day {day} · {timeStr(hour)} · {REGION_NAMES[store.getState().pos.region]}</p>
        <p className="sub">Animals taken {stats.kills} · Fish caught {stats.catches} · Things made {stats.crafts}</p>
        <p>{ADVICE[cause] ?? 'Keep water, warmth and food ahead of you, in that order.'}</p>
        {msg && <p className="menu-msg">{msg}</p>}
        <div className="btn-row">
          <Button variant="primary" disabled={!latest} onClick={async () => { const r = await loadFrom(latest.key); if (!r.ok) setMsg(r.error ?? 'Could not load.'); }}>Load last save</Button>
          <Button onClick={() => startNewGame()}>New Game</Button>
          <Button variant="ghost" onClick={() => useGame.setState({ inGame: false, screen: 'menu', dead: false })}>Main Menu</Button>
        </div>
      </div>
    </div>
  );
}

/** Shown after the radio call. Leaving is a choice, and so is staying. */
export function Ending() {
  const day = useGame((s) => s.day);
  const stats = useGame((s) => s.stats);
  const discovered = useGame((s) => s.discovered.length);
  const clues = useGame((s) => s.clues.length);
  const [gone, setGone] = useState(false);
  const stay = () => {
    useGame.setState({ rescued: true, screen: 'playing' });
    addJournal('Not yet', 'I told them I was all right. I told them where to send the letters. Then I switched the radio off and walked back out into the trees.', 'story');
    lockPointer();
  };
  return (
    <div className="death ending">
      <div className="death-card">
        {!gone ? (
          <>
            <h1>A voice, through static</h1>
            <p>“Say again? … Say your name again?”</p>
            <p>All five of them made it down. They left you notes at the dock, in the cave, at the cairn. They have called this channel every evening since.</p>
            <p>A helicopter can be on the clearing by morning. If you want it.</p>
            <div className="btn-row">
              <Button variant="primary" onClick={() => setGone(true)}>Ask them to come</Button>
              <Button onClick={stay}>Stay a while longer</Button>
            </div>
          </>
        ) : (
          <>
            <h1>Found</h1>
            <p>You hear it before you see it. You put the fire out properly, the way you learned to, and you do not look back until the lake is small.</p>
            <p className="sub">{day} {day === 1 ? 'day' : 'days'} alone · {discovered} places found · {clues} clues · {stats.kills} animals taken · {stats.catches} fish caught · {(stats.distance / 1000).toFixed(1)} km walked</p>
            <div className="btn-row">
              <Button variant="primary" onClick={() => useGame.setState({ inGame: false, screen: 'menu' })}>Main Menu</Button>
              <Button variant="ghost" onClick={stay}>Go back to the valley</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
