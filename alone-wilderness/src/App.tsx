import { useEffect } from 'react';
import { useGame, setScreen, addJournal, pushMessage } from './game/store';
import { GameScene } from './components/GameScene';
import { HUD } from './ui/HUD';
import { Inventory, Crafting, Condition, Journal, MapPanel } from './ui/Panels';
import { MainMenu, PauseMenu, Intro, DeathScreen, loadSettings, applySettings } from './ui/Menus';
import { P, keys, onMouseMove } from './game/player';
import { sim, startRest } from './game/sim';
import {
  cancelBuild, castLine, reelFishing, gatherPickup, gatherBush, butcher, feedFire, ignite, fillBottle, drink, placeMarker, cycleHeld, eat, invCount, invRemove, invAdd,
} from './game/actions';
import { skillLevel } from './game/items';
import { POIS, getHeight } from './game/world';
import { WATER_Y } from './game/constants';
import { audio } from './game/audio';
import * as A from './game/actions';
import * as W from './game/world';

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

function eatBest() {
  const s = useGame.getState();
  const options = s.inv
    .filter((x) => {
      const d = x.id;
      if (d.endsWith('_raw') || d === 'amanita' || d === 'chanterelle' || d === 'bottle_full' || d === 'bottle_clean' || d === 'bottle_empty') return false;
      return true;
    })
  const PREFERRED = ['venison', 'trout', 'pike', 'rabbit', 'grouse', 'perch', 'trail_mix', 'energy_bar', 'hard_biscuit', 'blueberry'];
  const pick = PREFERRED.map((id) => options.find((o) => o.id === id)).find(Boolean);
  if (!pick) { pushMessage('Nothing good to eat right now.', 'warn'); return; }
  eat(pick.id);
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
    case 'structure': {
      const st = t.structure!;
      if (st.kind === 'fire') { if (st.lit) feedFire(st); else ignite(st); }
      else if (st.kind === 'leanto') startRest();
      else if (st.kind === 'cache') {
        useGame.setState({ openCache: st.id });
        setScreen('inventory');
        document.exitPointerLock();
      } else if (st.kind === 'snare') {
        const now = s.day * 24 + s.hour;
        if (st.set && (st.readyAt ?? 0) <= now) {
          const caught = Math.random() < 0.6;
          useGame.setState({
            structures: s.structures.map((x) => (x.id === st.id ? { ...x, readyAt: now + 3 + Math.random() * 3 } : x)),
          });
          if (caught) {
            invAdd('rabbit_raw', 1);
            pushMessage('The snare has a rabbit! Cook it before it spoils.', 'good');
          } else pushMessage('The snare is empty.', 'info');
        } else pushMessage('Nothing in the snare yet.', 'info');
      }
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
      useGame.setState((x) => ({ vitals: { ...x.vitals, hydration: Math.min(100, x.vitals.hydration + 35) } }));
      pushMessage('Cold, clear spring water. Nothing in it but stone and snow.', 'good');
      break;
    }
    default: break;
  }
}

export default function App() {
  const screen = useGame((s) => s.screen);
  const inGame = useGame((s) => s.inGame);

  useEffect(() => {
    (window as unknown as { __aw: unknown }).__aw = { game: useGame, P, sim, actions: A, world: W };
    applySettings(loadSettings());
    const down = (e: KeyboardEvent) => {
      const s = useGame.getState();
      if (!s.inGame) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      keys[e.code] = true;
      if (e.repeat) return;
      if (s.screen !== 'playing') {
        if (e.code === 'Escape') {
          if (s.screen === 'paused') { setScreen('playing'); }
          else if (['inventory', 'crafting', 'map', 'journal', 'condition'].includes(s.screen)) {
            useGame.setState({ openCache: null });
            setScreen('playing');
          }
        }
        return;
      }
      switch (e.code) {
        case 'Space': P.jump = true; break;
        case 'KeyE': interact(); break;
        case 'KeyR': startRest(); break;
        case 'KeyF': toggleFlashlight(); break;
        case 'KeyQ': cycleHeld(); break;
        case 'KeyG': eatBest(); break;
        case 'KeyN': placeMarker(`Marker ${s.markers.length + 1}`); break;
        case 'KeyI': setScreen('inventory'); document.exitPointerLock(); break;
        case 'KeyC': setScreen('crafting'); document.exitPointerLock(); break;
        case 'KeyM': setScreen('map'); document.exitPointerLock(); break;
        case 'KeyJ': setScreen('journal'); document.exitPointerLock(); break;
        case 'KeyH': setScreen('condition'); document.exitPointerLock(); break;
        case 'Backspace': if (s.buildPlan) cancelBuild(); break;
        case 'Escape':
          if (s.buildPlan) { cancelBuild(); break; }
          setScreen('paused');
          document.exitPointerLock();
          break;
        default: break;
      }
    };
    const up = (e: KeyboardEvent) => { keys[e.code] = false; };
    const mm = (e: MouseEvent) => onMouseMove(e);
    const lockChange = () => {
      const s = useGame.getState();
      if (!document.pointerLockElement && s.screen === 'playing') {
        // Browser released the mouse without a menu: offer the pause screen.
        setScreen('paused');
      }
    };
    const blur = () => { for (const k of Object.keys(keys)) keys[k] = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('mousemove', mm);
    document.addEventListener('pointerlockchange', lockChange);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('mousemove', mm);
      document.removeEventListener('pointerlockchange', lockChange);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const inPanel = ['inventory', 'crafting', 'map', 'journal', 'condition'].includes(screen);
  const showHud = inGame && (screen === 'playing' || screen === 'intro');
  return (
    <div className="app">
      {inGame && <GameScene />}
      {inGame && screen === 'playing' && !showPointerHint() && null}
      {showHud && screen === 'playing' && <HUD />}
      {screen === 'playing' && <PointerHint />}
      {!inGame && <MainMenu />}
      {screen === 'intro' && <Intro />}
      {screen === 'paused' && <PauseMenu />}
      {screen === 'dead' && <DeathScreen />}
      {screen === 'inventory' && <Inventory />}
      {screen === 'crafting' && <Crafting />}
      {screen === 'condition' && <Condition />}
      {screen === 'journal' && <Journal />}
      {screen === 'map' && <MapPanel />}
      {inPanel && <div className="panel-shade" />}
    </div>
  );
}

function showPointerHint() { return !!document.pointerLockElement; }

function PointerHint() {
  const hintVisible = typeof document !== 'undefined' && !document.pointerLockElement;
  if (!hintVisible) return null;
  return <div className="capture-hint">Click to capture the mouse · Esc to pause</div>;
}
