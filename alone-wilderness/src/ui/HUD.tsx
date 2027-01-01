import { useEffect, useReducer } from 'react';
import { useGame } from '../game/store';
import { P } from '../game/player';
import { WEATHER } from '../game/weather';
import { REGION_NAMES } from '../game/world';
import { timeStr } from '../game/actions';
import { Bar } from './common';
import { ITEMS, STRUCTURES } from '../game/items';

function compassLabel(yaw: number) {
  const deg = ((-yaw * 180) / Math.PI + 360 * 10) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return { deg: Math.round(deg), dir: dirs[Math.round(deg / 45) % 8] };
}

/** The world changes every frame; the HUD only needs to look ten times a second. */
function useThrottledGame(ms: number) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const id = window.setInterval(bump, ms); return () => window.clearInterval(id); }, [ms]);
  return useGame.getState();
}

export function HUD() {
  const s = useThrottledGame(100);
  const v = s.vitals;
  const compass = compassLabel(s.pos.yaw);
  const w = WEATHER[s.weather.kind];
  const coldTone = v.core < 35.5 ? 'cold' : v.core > 38 ? 'warm' : 'good';
  const stress = v.stress > 60;
  const lowHp = v.health < 35;
  return (
    <div className="hud">
      <div className={`vignette ${stress ? 'vig-stress' : ''} ${lowHp ? 'vig-low' : ''}`} style={{ opacity: Math.max(0, (v.stress - 50) / 50) * 0.8 + (lowHp ? 0.35 : 0) }} />
      <div className="hud-top-left">
        {s.warnings.slice(0, 4).map((w2, i) => <div key={i} className="warning">⚠ {w2}</div>)}
      </div>
      <div className="hud-top-center">
        <div className="compass"><span className="compass-dir">{compass.dir}</span><span className="compass-deg">{compass.deg}°</span></div>
      </div>
      <div className="hud-top-right">
        <div className="clock">Day {s.day} · {timeStr(s.hour)}</div>
        <div className="sub">{w.label} · {s.ambient.toFixed(0)}°C</div>
        <div className="sub">{REGION_NAMES[s.pos.region]}</div>
      </div>
      <div className="hud-bottom-left">
        <div className="vitals">
          <Bar label="Health" value={v.health} tone="bad" warn={v.health < 35} />
          <Bar label="Water" value={v.hydration} tone="good" warn={v.hydration < 20} />
          <Bar label="Food" value={v.fullness} tone="warm" warn={v.fullness < 20} />
          <Bar label="Warmth" value={Math.max(0, Math.min(100, (v.core - 30) * 100 / 8))} tone={coldTone} warn={v.core < 35.5} />
          <Bar label="Energy" value={v.energy} tone="neutral" warn={v.energy < 20} />
          <Bar label="Stamina" value={v.stamina} tone="neutral" />
        </div>
      </div>
      <div className="hud-bottom-right">
        <div className="held">{s.held ? `${ITEMS[s.held]?.name ?? s.held}${s.held === 'bow' ? ` · ${s.inv.reduce((a, x) => a + (x.id === 'arrow' ? x.qty : 0), 0)} arrows` : ''}${ITEMS[s.held]?.durability ? ` · ${Math.round(((s.durability[s.held] ?? ITEMS[s.held].durability!) / ITEMS[s.held].durability!) * 100)}%` : ''}` : 'Hands empty'}</div>
        {s.flashlight && <div className="held">Flashlight on</div>}
      </div>
      {s.tip && !s.sleeping && <div className="tip">{s.tip}</div>}
      <div className="crosshair" style={P.drawing ? { transform: `translate(-50%, -50%) scale(${3.2 - P.draw * 2})` } : undefined} />
      {s.buildPlan
        ? <div className="prompt">{STRUCTURES.find((x) => x.id === s.buildPlan)?.name}: left-click or press Enter to build, right-click or press V to cancel</div>
        : s.prompt && <div className="prompt">{s.prompt}</div>}
      {s.fishing.state !== 'idle' && <div className="fish-state">{s.fishing.state === 'bite' ? 'The line jerks — press E' : 'Waiting for a bite…'}</div>}
      <div className="messages">
        {s.msgs.filter((m) => performance.now() - m.t < 7000).slice(-4).map((m) => <div key={m.id} className={`msg msg-${m.tone}`}>{m.text}</div>)}
      </div>
      {s.settings.showFps && <div className="fps">{s.fps} fps</div>}
      {s.sleeping && <div className="sleep-fade">Sleeping…</div>}
    </div>
  );
}
