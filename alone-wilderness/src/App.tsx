import { frameStats } from './components/gfx/quality';
import { stream } from './components/Terrain';
import { useEffect, useState } from 'react';
import { useGame, setScreen, pushMessage } from './game/store';
import type { Screen } from './game/store';
import { GameScene } from './components/GameScene';
import { HUD } from './ui/HUD';
import { Inventory, Crafting, Condition, Journal, MapPanel } from './ui/Panels';
import { MainMenu, PauseMenu, Intro, DeathScreen, Ending, loadSettings, applySettings } from './ui/Menus';
import { P, canLook, keys, look, onMouseMove } from './game/player';
import { lockPointer, watchPointer } from './game/pointer';
import { carryOver } from './game/host';
import { moveFocus, primary, primaryUp, secondary, setMode, useMode } from './game/input';
import { sim, startRest, tick, fastForward, lightning } from './game/sim';
import * as A from './game/actions';
import * as W from './game/world';
import * as Wild from './game/wildlife';
import { projectiles } from './game/projectiles';
import { RECIPES, STRUCTURES } from './game/items';
import { audio } from './game/audio';

const { cancelBuild, castLine, reelFishing, gatherPickup, gatherBush, butcher, fillBottle, drink, placeMarker, cycleHeld, eat, invCount, invRemove } = A;

function toggleFlashlight() {
  const s = useGame.getState();
  if (!s.flashlight) {
    if (invCount('flashlight') < 1) { pushMessage('You have no flashlight.', 'warn'); return; }
    if (s.flashBattery <= 0) {
      if (invCount('battery') < 1) { pushMessage('The flashlight is dead and you have no spare battery.', 'warn'); return; }
      invRemove('battery', 1);
      useGame.setState({ flashBattery: 3 });
    }
    useGame.setState({ flashlight: true });
  } else useGame.setState({ flashlight: false });
}

/** Quick-eat: the perishable food closest to spoiling first, then packaged rations. */
function eatBest() {
  const order = ['stew', 'venison', 'trout', 'pike', 'rabbit', 'grouse', 'perch', 'blueberry', 'hazelnut', 'jerky', 'trail_mix', 'energy_bar', 'hard_biscuit'];
  const pick = order.find((id) => useGame.getState().inv.some((x) => x.id === id && (x.fresh ?? 100) >= 30));
  if (!pick) { pushMessage('Nothing good to eat right now.', 'warn'); return; }
  eat(pick);
}

function interact() {
  const s = useGame.getState();
  const t = sim.target;
  if (!t) return;
  switch (t.kind) {
    case 'pickup': {
      const p = t.pickup!;
      if (p.type === 'blueberry_bush') gatherBush(p); else gatherPickup(p);
      break;
    }
    case 'carcass': butcher(t.carcass!.id); break;
    case 'drop': A.takeDrop(t.drop!.id); break;
    case 'track': A.readTrack(t.track!); break;
    case 'bed': startRest(); break;
    case 'radio': A.operateRadio(); break;
    case 'structure': {
      // The target may be a few frames old; act on the live structure.
      const st = s.structures.find((x) => x.id === t.structure!.id);
      if (!st) break;
      if (st.kind === 'fire') A.tendFire(st);
      else if (st.kind === 'leanto') startRest();
      else if (st.kind === 'rack') A.tendRack(st);
      else if (st.kind === 'cabin') A.deliverToSite(st);
      else if (st.kind === 'bench') openPanel('crafting');
      else if (st.cache) { useGame.setState({ openCache: st.id }); openPanel('inventory'); }
      else if (st.kind === 'snare') A.checkSnare(st);
      break;
    }
    case 'water': {
      if (s.held === 'fishing_rod') {
        if (s.fishing.state === 'idle') castLine();
        else if (s.fishing.state === 'wait') reelFishing('fish');
        else reelFishing('bite');
        break;
      }
      if (invCount('bottle_empty') > 0) fillBottle(true);
      else drink('stream');
      break;
    }
    case 'spring': {
      if (invCount('bottle_empty')) { fillBottle(false); break; }
      audio.play('drink');
      useGame.setState((x) => ({ vitals: { ...x.vitals, hydration: Math.min(100, x.vitals.hydration + 35) } }));
      pushMessage('Cold, clear spring water. Nothing in it but stone and snow.', 'good');
      break;
    }
    default: break;
  }
}

const PANELS: Partial<Record<string, Screen>> = { KeyI: 'inventory', Tab: 'inventory', KeyC: 'crafting', KeyM: 'map', KeyJ: 'journal', KeyH: 'condition' };
const PANEL_SCREENS: Screen[] = ['inventory', 'crafting', 'map', 'journal', 'condition'];
function openPanel(screen: Screen) {
  setScreen(screen); // set first so losing the pointer lock is not read as a pause
  P.drawing = false;
  for (const k of Object.keys(keys)) keys[k] = false;
  document.exitPointerLock?.();
}
function closePanel() {
  useGame.setState({ openCache: null, screen: 'playing' });
  lockPointer();
}

export default function App() {
  const screen = useGame((s) => s.screen);
  const inGame = useGame((s) => s.inGame);
  const mode = useMode();

  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __aw: unknown }).__aw = { game: useGame, P, sim, actions: A, world: W, wild: Wild, projectiles, RECIPES, STRUCTURES, tick, fastForward, audio, interact, stream, frameStats, lightning };
    }
    applySettings(loadSettings());
    carryOver();
    const unwatch = watchPointer();
    const down = (e: KeyboardEvent) => {
      const s = useGame.getState();
      if (s.screen !== 'playing' && moveFocus(e.code)) { e.preventDefault(); return; }
      if (!s.inGame) return;
      const el = e.target as HTMLElement;
      if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'text')) {
        if (e.code === 'Escape') el.blur();
        return; // typing in the journal is not playing the game
      }
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter'].includes(e.code) && s.screen === 'playing') e.preventDefault();
      if (PANEL_SCREENS.includes(s.screen)) {
        if (e.repeat) return;
        if (e.code === 'Escape' || PANELS[e.code] === s.screen) { e.preventDefault(); closePanel(); }
        else if (PANELS[e.code]) { e.preventDefault(); useGame.setState({ openCache: null }); openPanel(PANELS[e.code]!); }
        return;
      }
      if (s.screen === 'paused') { if (e.code === 'Escape' && !e.repeat) { setScreen('playing'); lockPointer(); } return; }
      if (s.screen !== 'playing' || s.sleeping) return;
      keys[e.code] = true;
      if (e.code.startsWith('Arrow')) setMode('keys');
      if (e.repeat) return;
      const panel = PANELS[e.code];
      if (panel) { openPanel(panel); return; }
      switch (e.code) {
        case 'Space': P.jump = true; break;
        case 'KeyE': interact(); break;
        case 'Enter': case 'NumpadEnter': primary(); break;
        case 'KeyV': secondary(); break;
        case 'KeyR': startRest(); break;
        case 'KeyF': toggleFlashlight(); break;
        case 'KeyQ': P.drawing = false; cycleHeld(); break;
        case 'KeyG': eatBest(); break;
        case 'KeyT': A.quickDrink(); break;
        case 'KeyB': A.quickTreat(); break;
        case 'KeyN': placeMarker(`Marker ${s.markers.length + 1}`); break;
        case 'Backspace': if (s.buildPlan) cancelBuild(); break;
        case 'Escape':
          if (s.buildPlan) { cancelBuild(); break; }
          openPanel('paused');
          break;
        default: break;
      }
    };
    const up = (e: KeyboardEvent) => { keys[e.code] = false; if (e.code === 'Enter' || e.code === 'NumpadEnter') primaryUp(); };
    const kind = () => setMode('mouse');
    const mm = (e: MouseEvent) => onMouseMove(e);
    const lockChange = () => {
      const s = useGame.getState();
      if (!canLook() && s.screen === 'playing') {
        // Browser released the mouse without a menu: offer the pause screen.
        P.drawing = false;
        setScreen('paused');
      }
    };
    // Browsers only allow sound after a gesture; any click or key will do.
    const wake = () => { audio.start(); audio.setVolumes(useGame.getState().settings); };
    const mouseUp = (e: MouseEvent) => { if (e.button === 0 && P.drawing) A.releaseDraw(); };
    const blur = () => { P.drawing = false; for (const k of Object.keys(keys)) keys[k] = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('mousemove', mm);
    document.addEventListener('pointerlockchange', lockChange);
    window.addEventListener('blur', blur);
    window.addEventListener('pointerdown', kind, true);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    window.addEventListener('mouseup', mouseUp);
    return () => {
      unwatch();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('mousemove', mm);
      document.removeEventListener('pointerlockchange', lockChange);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointerdown', kind, true);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('mouseup', mouseUp);
    };
  }, []);

  return (
    <div className={`app mode-${mode}`}>
      <GameScene />
      {inGame && screen === 'playing' && <HUD />}
      {screen === 'playing' && mode === 'mouse' && <PointerHint />}
      {!inGame && <MainMenu />}
      {screen === 'intro' && <Intro />}
      {screen === 'paused' && <PauseMenu />}
      {screen === 'dead' && <DeathScreen />}
      {screen === 'inventory' && <Inventory />}
      {screen === 'crafting' && <Crafting />}
      {screen === 'condition' && <Condition />}
      {screen === 'journal' && <Journal />}
      {screen === 'map' && <MapPanel />}
      {screen === 'ending' && <Ending />}
    </div>
  );
}

function PointerHint() {
  const [locked, setLocked] = useState(!!document.pointerLockElement), [free, setFree] = useState(look.free);
  useEffect(() => {
    const on = () => { setLocked(!!document.pointerLockElement); setFree(look.free); };
    document.addEventListener('pointerlockchange', on);
    return () => document.removeEventListener('pointerlockchange', on);
  }, []);
  const [tip, setTip] = useState(true);
  useEffect(() => { if (!free) return; const t = setTimeout(() => setTip(false), 9000); return () => clearTimeout(t); }, [free]);
  if (!locked && free) return tip ? <div className="capture-hint">Move the mouse to look · hold it near an edge to keep turning</div> : null;
  return locked ? null : <div className="capture-hint">Click to look with a mouse or trackpad · or use the arrow keys · Esc to pause</div>;
}
