import { useEffect, useState } from 'react';
import { useGame, setScreen, Settings, DEFAULT_SETTINGS, INITIAL } from '../game/store';
import { listSaves, deleteSave, SlotInfo } from '../game/save';
import { SAVE_KEYS, startNewGame, saveTo, loadFrom, timeStr } from '../game/actions';
import { Button, Panel } from './common';
import { audio } from '../game/audio';
import { P, resetPlayer } from '../game/player';
import { useGame as store } from '../game/store';
import { startRest } from '../game/sim';
import { SAVE_SLOTS } from '../game/constants';
import { REGION_NAMES } from '../game/world';

const SETTINGS_KEY = 'aw-settings-v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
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

export function SettingsView({ onBack }: { onBack: () => void }) {
  const s = useGame((x) => x.settings);
  const set = (p: Partial<Settings>) => applySettings({ ...s, ...p });
  return (
    <Panel title="Settings" onClose={onBack}>
      <div className="settings">
        <label>Master volume <input type="range" min={0} max={1} step={0.05} value={s.master} onChange={(e) => set({ master: +e.target.value })} /></label>
        <label>Ambience <input type="range" min={0} max={1} step={0.05} value={s.ambience} onChange={(e) => set({ ambience: +e.target.value })} /></label>
        <label>Effects <input type="range" min={0} max={1} step={0.05} value={s.sfx} onChange={(e) => set({ sfx: +e.target.value })} /></label>
        <label>Mouse sensitivity <input type="range" min={0.3} max={2.5} step={0.05} value={s.sensitivity} onChange={(e) => set({ sensitivity: +e.target.value })} /></label>
        <label>Field of view <input type="range" min={55} max={90} step={1} value={s.fov} onChange={(e) => set({ fov: +e.target.value })} /> <span className="sub">{s.fov}°</span></label>
        <div className="radio-row">
          <span>Graphics</span>
          {([0, 1, 2] as const).map((q) => (
            <button key={q} className={`tab ${s.quality === q ? 'tab-on' : ''}`} onClick={() => set({ quality: q })} type="button">
              {q === 0 ? 'Performance' : q === 1 ? 'Balanced' : 'High'}
            </button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={s.invertY} onChange={(e) => set({ invertY: e.target.checked })} /> Invert mouse Y</label>
        <label className="check"><input type="checkbox" checked={s.showFps} onChange={(e) => set({ showFps: e.target.checked })} /> Show FPS counter</label>
        <p className="sub">Quality changes draw distance, shadows and anti-aliasing. Volume applies immediately.</p>
      </div>
    </Panel>
  );
}

export function Credits({ onBack }: { onBack: () => void }) {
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
  const [view, setView] = useState<'home' | 'load' | 'settings' | 'credits'>('home');
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { void listSaves(SAVE_KEYS).then(setSlots).catch(() => setSlots([])); }, [view]);
  const hasSave = slots.some((s) => s.ok);

  const newGame = () => { startNewGame(); };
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
            <Button onClick={newGame}>New Game</Button>
            <Button onClick={() => setView('load')}>Load Game</Button>
            <Button onClick={() => setView('settings')}>Settings</Button>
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
        <p className="menu-foot">Click to capture the mouse in game. Esc pauses. Saves live in this browser's storage.</p>
      </div>
    </div>
  );
}

export function Intro() {
  const [line, setLine] = useState(0);
  const lines = [
    'The ridge gave way just before dawn.',
    'Six of you went up the valley. By noon there was nobody in sight.',
    'You have a pack, a bottle of water, a compass, and a few days of food.',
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
    setTimeout(() => document.querySelector<HTMLCanvasElement>('.scene canvas')?.requestPointerLock(), 0);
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
  const [view, setView] = useState<'main' | 'save' | 'load' | 'settings'>('main');
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (view === 'save' || view === 'load') void listSaves(SAVE_KEYS).then(setSlots); }, [view]);
  if (view === 'settings') return <div className="pause-wrap"><SettingsView onBack={() => setView('main')} /></div>;
  const resume = () => {
    setScreen('playing');
    setTimeout(() => document.querySelector<HTMLCanvasElement>('.scene canvas')?.requestPointerLock(), 0);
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
            <Button variant="danger" onClick={() => { useGame.setState({ inGame: false, screen: 'menu' }); }}>Main Menu</Button>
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
                    <Button variant="primary" onClick={async () => { const ok = await saveTo(k); setMsg(ok ? `Saved to ${k}.` : 'Save failed.'); setSlots(await listSaves(SAVE_KEYS)); }}>Save here</Button>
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

export function DeathScreen() {
  const cause = useGame((s) => s.deathCause);
  const day = useGame((s) => s.day);
  const hour = useGame((s) => s.hour);
  const stats = useGame((s) => s.stats);
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  useEffect(() => { void listSaves(SAVE_KEYS).then(setSlots); }, []);
  const auto = slots.find((s) => s.key === 'auto' && s.ok);
  return (
    <div className="death">
      <div className="death-card">
        <h1>You did not make it.</h1>
        <p>Cause: <strong>{cause || 'Unknown'}</strong></p>
        <p className="sub">Day {day} · {timeStr(hour)} · {REGION_NAMES[store.getState().pos.region]}</p>
        <p className="sub">Kills {stats.kills} · Catches {stats.catches} · Crafts {stats.crafts}</p>
        <div className="btn-row">
          <Button variant="primary" disabled={!auto} onClick={async () => { const r = await loadFrom('auto'); if (!r.ok) alert(r.error); }}>Load autosave</Button>
          <Button onClick={() => startNewGame()}>New Game</Button>
          <Button variant="ghost" onClick={() => useGame.setState({ inGame: false, screen: 'menu', dead: false })}>Main Menu</Button>
        </div>
      </div>
    </div>
  );
}

export function ResetHelper() {
  void resetPlayer; void startRest; void SAVE_SLOTS; void INITIAL;
  return null;
}
