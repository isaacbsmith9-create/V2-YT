import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame, setScreen, pushMessage } from '../game/store';
import { ITEMS, RECIPES, STRUCTURES, SKILLS, skillLevel, itemName, SkillId, Slotname } from '../game/items';
import { Button, Panel, Bar } from './common';
import {
  invWeight, craft, startBuild, eat, drink, equipItem, unequip, setHeld, identify, applyMedicine, placeMarker, addNote,
  fillBottle, packLimits, storeStack, retrieveStack, discardSlot, stationNear,
} from '../game/actions';
import { WATER_Y } from '../game/constants';
import { REGION_NAMES, POIS, TRAILS, LAKE, RIVER, getHeight, regionAt } from '../game/world';
import { WEATHER } from '../game/weather';
import { timeStr } from '../game/actions';

const CAT_LABEL: Record<string, string> = { all: 'All', food: 'Food', medicine: 'Medicine', tool: 'Tools', material: 'Materials', clothing: 'Clothing', container: 'Water', clue: 'Clues' };

function closeTo(screen: 'playing') { setScreen(screen); }

export function Inventory() {
  const inv = useGame((s) => s.inv);
  const equip = useGame((s) => s.equip);
  const held = useGame((s) => s.held);
  const openCache = useGame((s) => s.openCache);
  const structures = useGame((s) => s.structures);
  const identified = useGame((s) => s.identified);
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState<number | null>(null);
  const cache = openCache !== null ? structures.find((x) => x.id === openCache) : undefined;
  const weight = invWeight(inv);
  const max = packLimits(inv);
  const visible = inv.map((slot, i) => ({ slot, i })).filter(({ slot }) => filter === 'all' || ITEMS[slot.id]?.cat === filter);

  const selected = sel !== null ? inv[sel] : undefined;
  const def = selected ? ITEMS[selected.id] : undefined;

  return (
    <Panel title="Backpack" wide onClose={() => closeTo('playing')}>
      <div className="inv-layout">
        <div className="inv-main">
          <div className="tabs">
            {Object.keys(CAT_LABEL).map((k) => (
              <button key={k} className={`tab ${filter === k ? 'tab-on' : ''}`} onClick={() => setFilter(k)} type="button">{CAT_LABEL[k]}</button>
            ))}
          </div>
          <div className="weight">
            <Bar label="Load" value={(weight / max.kg) * 100} tone={weight > max.kg * 0.8 ? 'bad' : 'neutral'} />
            <span className="sub">{weight.toFixed(1)} / {max.kg} kg · {inv.length}/{max.slots} slots</span>
          </div>
          <div className="slot-grid">
            {Array.from({ length: max.slots }, (_, n) => {
              const entry = visible.find((v) => v.i === n);
              const slot = inv[n];
              if (!entry || !slot) return <div key={n} className="slot slot-empty" />;
              const d = ITEMS[slot.id];
              const ident = identified.includes(slot.id) || !(slot.id === 'chanterelle' || slot.id === 'amanita');
              return (
                <button key={n} className={`slot ${sel === n ? 'slot-sel' : ''} ${held === slot.id ? 'slot-held' : ''}`} onClick={() => setSel(n)} onDoubleClick={() => { if (cache) { storeStack(cache.id, n); setSel(null); } }} type="button">
                  <span className="slot-name">{itemName(slot.id, ident)}</span>
                  <span className="slot-qty">×{slot.qty}</span>
                  {d?.food && slot.fresh !== undefined && <span className={`slot-fresh ${slot.fresh < 40 ? 'bad' : ''}`}>{Math.round(slot.fresh)}%</span>}
                </button>
              );
            })}
          </div>
          {cache && (
            <div className="cache">
              <h3>{cache.kind === 'chest' ? 'Plank chest' : 'Storage cache'}</h3>
              <div className="cache-grid">
                {Array.from({ length: cache.cache?.length ?? 0 }, (_, i) => {
                  const it = cache.cache?.[i];
                  return (
                    <button key={i} className="slot" onClick={() => it && retrieveStack(cache.id, i)} type="button" disabled={!it}>
                      {it ? <><span className="slot-name">{ITEMS[it.id]?.name ?? it.id}</span><span className="slot-qty">×{it.qty}</span></> : <span className="sub">empty</span>}
                    </button>
                  );
                })}
              </div>
              <p className="sub">Double-click a backpack stack to store it, or select it and press Store. Click a stored stack to take it back.</p>
            </div>
          )}
        </div>
        <aside className="inv-side">
          <h3>Worn</h3>
          {(['head', 'body', 'outer', 'legs', 'feet'] as Slotname[]).map((sl) => (
            <div key={sl} className="equip-row">
              <span className="sub">{sl}</span>
              <span>{equip[sl] ? ITEMS[equip[sl]!].name : '—'}</span>
              {equip[sl] && <Button variant="ghost" onClick={() => unequip(sl)}>Remove</Button>}
            </div>
          ))}
          <h3>Selected</h3>
          {selected && def ? (
            <div className="detail">
              <strong>{itemName(selected.id, identified.includes(selected.id) || !(selected.id === 'chanterelle' || selected.id === 'amanita'))}</strong>
              <p>{def.desc}</p>
              <p className="sub">{def.kg} kg each · {def.cat}</p>
              <div className="btn-row">
                {def.food && !(selected.id === 'amanita' && identified.includes('amanita')) && <Button variant="primary" onClick={() => eat(selected.id)}>Eat</Button>}
                {cache && <Button variant="primary" onClick={() => { storeStack(cache.id, sel!); setSel(null); }}>Store</Button>}
                {selected.id === 'bottle_full' && <Button onClick={() => drink('bottle_full')}>Drink (risky)</Button>}
                {selected.id === 'bottle_clean' && <Button onClick={() => drink('bottle_clean')}>Drink</Button>}
                {selected.id === 'bottle_empty' && <Button onClick={() => fillBottle(true)} title="Fill from a lake or stream at the shore">Fill at shore</Button>}
                {def.cat === 'medicine' && <Button variant="primary" onClick={() => applyMedicine(selected.id)}>Use</Button>}
                {def.equip && <Button onClick={() => equipItem(selected.id)}>Wear</Button>}
                {def.tool && selected.id !== 'striker' && <Button onClick={() => setHeld(selected.id)}>Hold</Button>}
                {(selected.id === 'chanterelle' || selected.id === 'amanita') && !identified.includes(selected.id) && skillLevel(useGame.getState().skills.knowledge) >= 2 && (
                  <Button onClick={() => identify(selected.id)}>Identify</Button>
                )}
                {def.cat === 'clue' && <Button onClick={() => pushMessage(def.desc, 'info')}>Read</Button>}
                <Button variant="danger" onClick={() => { discardSlot(sel!); setSel(null); }}>Drop</Button>
              </div>
            </div>
          ) : <p className="sub">Select an item to see details.</p>}
          <p className="sub">Quick keys: G eat · T drink · B treat wounds · Q change tool</p>
        </aside>
      </div>
    </Panel>
  );
}

export function Crafting() {
  const inv = useGame((s) => s.inv);
  const skills = useGame((s) => s.skills);
  const [tab, setTab] = useState<'basic' | 'tools' | 'medicine' | 'bench' | 'camp'>(() => (stationNear('bench') ? 'bench' : 'basic'));
  const list = RECIPES.filter((r) => r.category === tab);
  const have = (id: string) => inv.filter((s) => s.id === id).reduce((a, s) => a + s.qty, 0);
  return (
    <Panel title="Crafting" wide onClose={() => closeTo('playing')}>
      <div className="tabs">
        {(['basic', 'tools', 'medicine', 'bench', 'camp'] as const).map((t) => (
          <button key={t} className={`tab ${tab === t ? 'tab-on' : ''}`} onClick={() => setTab(t)} type="button">{t === 'bench' ? 'Workbench' : t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>
      {tab !== 'camp' ? (
        <div className="recipe-list">
          {list.map((r) => {
            const ok = r.needs.every(([id, q]) => have(id) >= q) && (!r.tool || have(r.tool) > 0) && stationNear(r.station) && (!r.skill || skillLevel(skills[r.skill as SkillId]) >= (r.minSkill ?? 0));
            return (
              <div key={r.id} className={`recipe ${ok ? '' : 'recipe-locked'}`}>
                <div>
                  <strong>{r.name}</strong>
                  <div className="sub">Makes {r.out[1]}× {ITEMS[r.out[0]].name}</div>
                  <div className="needs">
                    {r.needs.map(([id, q]) => <span key={id} className={have(id) >= q ? 'ok' : 'missing'}>{q}× {ITEMS[id].name} ({have(id)})</span>)}
                    {r.station && <span className={stationNear(r.station) ? 'ok' : 'missing'}>{r.station === 'fire' ? 'Beside a lit fire' : 'Beside a workbench'}</span>}
                    {r.tool && <span className={have(r.tool) > 0 ? 'ok' : 'missing'}>Tool: {ITEMS[r.tool].name}</span>}
                  </div>
                </div>
                <Button variant={ok ? 'primary' : 'default'} disabled={!ok} onClick={() => craft(r)}>Craft</Button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="recipe-list">
          {STRUCTURES.map((st) => {
            const ok = st.needs.every(([id, q]) => have(id) >= q) && (!st.tool || have(st.tool) > 0);
            return (
              <div key={st.id} className={`recipe ${ok ? '' : 'recipe-locked'}`}>
                <div>
                  <strong>{st.name}</strong> <span className="sub">{st.tier}</span>
                  <div className="sub">{st.desc}</div>
                  <div className="needs">
                    {st.needs.map(([id, q]) => <span key={id} className={have(id) >= q ? 'ok' : 'missing'}>{q}× {ITEMS[id].name} ({have(id)})</span>)}
                    {st.build && <span className="sub">Then to finish: {st.build.map(([id, q]) => `${q}× ${ITEMS[id].name}`).join(', ')}</span>}
                    {st.tool && <span className={have(st.tool) > 0 ? 'ok' : 'missing'}>Tool: {ITEMS[st.tool].name}</span>}
                  </div>
                </div>
                <Button variant={ok ? 'primary' : 'default'} disabled={!ok} onClick={() => startBuild(st)}>Place</Button>
              </div>
            );
          })}
          <p className="sub">Choose a structure, then left-click or press Enter where it should stand. Dry, sheltered ground away from the shore makes the best camp.</p>
        </div>
      )}
    </Panel>
  );
}

export function Condition() {
  const v = useGame((s) => s.vitals);
  const env = useGame((s) => s.env);
  const wk = useGame((s) => s.weather.kind);
  const skills = useGame((s) => s.skills);
  const stats = useGame((s) => s.stats);
  const rows = [
    { label: 'Health', value: v.health, tone: 'bad' as const, why: v.bleeding > 0 ? 'Bleeding is draining you. Bandage the wound.' : v.health < 60 ? 'Recover by eating, drinking, staying warm and resting.' : 'Stable.' },
    { label: 'Hydration', value: v.hydration, tone: 'good' as const, why: v.hydration < 30 ? 'Find water soon, and boil it before drinking.' : 'Hydrated enough for now.' },
    { label: 'Fullness', value: v.fullness, tone: 'warm' as const, why: v.fullness < 30 ? 'Hunger is costing energy and warmth.' : 'Fed.' },
    { label: 'Energy', value: v.energy, tone: 'neutral' as const, why: v.energy < 30 ? 'Fatigue slows you. Rest in shelter.' : 'Rested enough.' },
    { label: 'Stress', value: v.stress, tone: 'bad' as const, why: v.stress > 60 ? 'Isolation and fear narrow your vision. Fire, food and rest help.' : 'Holding together.' },
    { label: 'Stamina', value: v.stamina, tone: 'neutral' as const, why: 'Sprint drains stamina. It returns while walking or standing.' },
  ];
  return (
    <Panel title="Condition" wide onClose={() => closeTo('playing')}>
      <div className="cond-grid">
        <div>
          {rows.map((r) => (
            <div key={r.label} className="cond-row">
              <Bar label={r.label} value={r.value} tone={r.tone} warn={r.value < 25 && r.label !== 'Stress'} />
              <p className="sub">{r.why}</p>
            </div>
          ))}
        </div>
        <div>
          <h3>Body</h3>
          <p>Core temperature: <strong>{v.core.toFixed(1)}°C</strong> {v.core < 35.5 ? '— hypothermia risk' : ''}</p>
          <p>Wetness: <strong>{Math.round(v.wetness)}%</strong></p>
          <p>Bleeding: <strong>{v.bleeding > 0 ? `level ${v.bleeding.toFixed(1)}` : 'none'}</strong></p>
          <p>Sprained ankle: <strong>{v.sprain > 0 ? `${(v.sprain * 50 / 60).toFixed(0)} min left` : 'no'}</strong></p>
          <p>Illness: <strong>{Math.round(v.illness)}%</strong></p>
          <h3>Surroundings</h3>
          <p>Weather: <strong>{WEATHER[wk].label}</strong></p>
          <p>Air temperature: <strong>{env.ambient.toFixed(1)}°C</strong></p>
          <p>Insulation: <strong>{(env.insulation * (1 - v.wetness / 140)).toFixed(2)}</strong> · Waterproof {Math.round(env.waterproof * 100)}%</p>
          <p>Fire warmth: <strong>{env.warmth > 0.5 ? `+${env.warmth.toFixed(1)}°C` : 'none'}</strong> · Shelter: <strong>{env.sheltered ? 'yes' : 'no'}</strong></p>
          <h3>Skills</h3>
          {SKILLS.map((sk) => <p key={sk.id}><strong>{sk.name}</strong> {skillLevel(skills[sk.id])}/10 <span className="sub">— {sk.desc}</span></p>)}
          <h3>Expedition record</h3>
          <p className="sub">Animals taken {stats.kills} · Fish caught {stats.catches} · Things made {stats.crafts} · Walked {(stats.distance / 1000).toFixed(1)} km</p>
        </div>
      </div>
    </Panel>
  );
}

export function Journal() {
  const journal = useGame((s) => s.journal);
  const discovered = useGame((s) => s.discovered);
  const clues = useGame((s) => s.clues);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const shown = journal.filter((j) => filter === 'all' || j.cat === filter).slice().reverse();
  return (
    <Panel title="Field Journal" wide onClose={() => closeTo('playing')}>
      <div className="journal">
        <div className="journal-list">
          <div className="tabs">
            {['all', 'discovery', 'clue', 'survival', 'story', 'note'].map((c) => (
              <button key={c} className={`tab ${filter === c ? 'tab-on' : ''}`} onClick={() => setFilter(c)} type="button">{c}</button>
            ))}
          </div>
          {shown.map((j) => (
            <article key={j.id} className={`entry entry-${j.cat}`}>
              <div className="sub">Day {j.day} · {timeStr(j.hour)} · {j.cat}</div>
              <h4>{j.title}</h4>
              <p>{j.text}</p>
            </article>
          ))}
          {!shown.length && <p className="sub">Nothing recorded yet.</p>}
        </div>
        <aside className="journal-side">
          <h3>Write a note</h3>
          <input className="field" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea className="field" rows={5} placeholder="What did you notice, learn, or decide?" value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="primary" disabled={!text.trim()} onClick={() => { addNote(title.trim() || 'Note', text.trim()); setTitle(''); setText(''); }}>Save note</Button>
          <h3>Places found ({discovered.length}/{POIS.length})</h3>
          <ul className="plain">{POIS.map((p) => <li key={p.id} className={discovered.includes(p.id) ? 'found' : 'sub'}>{discovered.includes(p.id) ? p.name : '???'}</li>)}</ul>
          <h3>Story clues ({clues.length})</h3>
          <ul className="plain">{clues.map((c) => <li key={c}>{ITEMS[c]?.name ?? c}</li>)}</ul>
        </aside>
      </div>
    </Panel>
  );
}

const MAP_CELL = 8; // metres per pixel in the base raster
const MAP_SIZE = 2000 / MAP_CELL;
let baseMap: HTMLCanvasElement | null = null;
function buildBaseMap() {
  if (baseMap) return baseMap;
  const c = document.createElement('canvas');
  c.width = MAP_SIZE; c.height = MAP_SIZE;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(MAP_SIZE, MAP_SIZE);
  const colors: Record<string, [number, number, number]> = {
    evergreen: [58, 84, 52], lake: [60, 96, 104], riverlands: [78, 96, 74], highlands: [120, 116, 104],
    forgotten: [86, 92, 64], deep: [40, 66, 44],
  };
  for (let j = 0; j < MAP_SIZE; j++) for (let i = 0; i < MAP_SIZE; i++) {
    const x = -1000 + i * MAP_CELL + MAP_CELL / 2, z = -1000 + j * MAP_CELL + MAP_CELL / 2;
    const h = getHeight(x, z);
    const r = regionAt(x, z);
    let [R, G, B] = colors[r];
    if (h < WATER_Y - 0.1) { R = 44; G = 76; B = 84; }
    // Light from the north-west picks out ridges and valleys
    const relief = (h - getHeight(x + 9, z + 9)) * 0.09;
    const shade = 1.25 + Math.max(-0.4, Math.min(0.4, relief)) + Math.max(-0.1, Math.min(0.25, h / 160));
    const k = (j * MAP_SIZE + i) * 4;
    img.data[k] = R * shade; img.data[k + 1] = G * shade; img.data[k + 2] = B * shade; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  baseMap = c;
  return c;
}

export function MapPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const explored = useGame((s) => s.explored);
  const discovered = useGame((s) => s.discovered);
  const markers = useGame((s) => s.markers);
  const structures = useGame((s) => s.structures);
  const pos = useGame((s) => s.pos);
  const [hover, setHover] = useState<string>('');
  const [zoom, setZoom] = useState(2.5);
  const SIZE = 620, span = 2000 / zoom, edge = 1000 - span / 2;
  const mx = Math.max(-edge, Math.min(edge, pos.x)) - span / 2, mz = Math.max(-edge, Math.min(edge, pos.z)) - span / 2;
  const toPx = (x: number, z: number) => [((x - mx) / span) * SIZE, ((z - mz) / span) * SIZE];
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.imageSmoothingEnabled = true;
    const src = (v: number) => ((v + 1000) / 2000) * MAP_SIZE;
    ctx.drawImage(buildBaseMap(), src(mx), src(mz), MAP_SIZE / zoom, MAP_SIZE / zoom, 0, 0, SIZE, SIZE);
    // Ground you have not walked stays under a veil, built separately so it never cuts into the map itself
    const veil = document.createElement('canvas'); veil.width = veil.height = SIZE;
    const vx = veil.getContext('2d')!;
    vx.fillStyle = 'rgba(24,27,24,0.8)';
    vx.fillRect(0, 0, SIZE, SIZE);
    vx.globalCompositeOperation = 'destination-out';
    for (const key of explored) {
      const [cx, cz] = key.split(',').map(Number);
      const [px, py] = toPx(cx * 30, cz * 30);
      const s = (30 / span) * SIZE;
      vx.fillRect(px - 0.5, py - 0.5, s + 1, s + 1);
    }
    ctx.filter = `blur(${2 * zoom}px)`; ctx.drawImage(veil, 0, 0); ctx.filter = 'none';
    // The blur thins out at the border; paper over it
    ctx.strokeStyle = 'rgba(24,27,24,0.9)'; ctx.lineWidth = 4 * zoom; ctx.strokeRect(0, 0, SIZE, SIZE);
    // lake and river outlines
    ctx.strokeStyle = 'rgba(200,220,220,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const [lx, lz] = toPx(LAKE.x, LAKE.z);
    ctx.arc(lx, lz, (LAKE.r / span) * SIZE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    RIVER.forEach(([x, z], i) => { const [px, py] = toPx(x, z); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.strokeStyle = 'rgba(160,200,210,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    // Trails show once walked
    const seen = new Set(explored);
    ctx.strokeStyle = 'rgba(214,190,146,0.65)'; ctx.lineWidth = 1.4; ctx.setLineDash([3, 3]);
    for (const t of TRAILS) for (let i = 0; i < t.length - 1; i++) {
      const [a, b] = [t[i], t[i + 1]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15);
      for (let k = 0; k < n; k++) {
        const x0 = a[0] + ((b[0] - a[0]) * k) / n, z0 = a[1] + ((b[1] - a[1]) * k) / n, x1 = a[0] + ((b[0] - a[0]) * (k + 1)) / n, z1 = a[1] + ((b[1] - a[1]) * (k + 1)) / n;
        if (!seen.has(`${Math.floor(x0 / 30)},${Math.floor(z0 / 30)}`)) continue;
        ctx.beginPath(); ctx.moveTo(...(toPx(x0, z0) as [number, number])); ctx.lineTo(...(toPx(x1, z1) as [number, number])); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    // POIs
    ctx.font = '12px system-ui';
    for (const p of POIS) {
      const [px, py] = toPx(p.x, p.z);
      // Only the dock is marked on the scrap of map you start with.
      const known = discovered.includes(p.id);
      if ((!known && p.id !== 'dock') || px < 0 || py < 0 || px > SIZE || py > SIZE) continue;
      ctx.fillStyle = known ? '#e9e4d6' : 'rgba(233,228,214,0.45)';
      ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
      const wide = ctx.measureText(p.name).width;
      ctx.fillText(p.name, px + 12 + wide > SIZE ? px - 8 - wide : px + 8, py + 4);
    }
    for (const st of structures) {
      const [px, py] = toPx(st.x, st.z);
      ctx.fillStyle = st.kind === 'fire' ? '#ff9a4a' : '#c9b99e';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }
    for (const m of markers) {
      const [px, py] = toPx(m.x, m.z);
      ctx.fillStyle = '#d98c5a';
      ctx.beginPath(); ctx.moveTo(px, py - 8); ctx.lineTo(px + 6, py); ctx.lineTo(px, py + 3); ctx.lineTo(px - 6, py); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e9e4d6'; ctx.fillText(m.label, px + 8, py - 4);
    }
    // player
    const [ppx, ppy] = toPx(pos.x, pos.z);
    ctx.save();
    ctx.translate(ppx, ppy);
    ctx.rotate(-pos.yaw);
    ctx.fillStyle = '#f2efe6';
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }, [explored, discovered, markers, structures, pos.x, pos.z, pos.yaw, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * span + mx;
    const z = ((e.clientY - rect.top) / rect.height) * span + mz;
    const label = `Marker ${markers.length + 1}`;
    placeMarker(label, x, z);
  };
  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * span + mx;
    const z = ((e.clientY - rect.top) / rect.height) * span + mz;
    setHover(explored.includes(`${Math.floor(x / 30)},${Math.floor(z / 30)}`) ? REGION_NAMES[regionAt(x, z)] : 'Unexplored');
  };
  return (
    <Panel title="Map" wide onClose={() => closeTo('playing')}
      footer={<span className="sub">Click to drop a marker, or press N in the world to mark where you stand. Explored ground is revealed as you walk. {hover}</span>}>
      <div className="map-wrap">
        <canvas ref={canvasRef} width={SIZE} height={SIZE} className="map" onClick={onClick} onMouseMove={onMove} onWheel={(e) => setZoom((z) => Math.max(1, Math.min(6, z * (e.deltaY < 0 ? 1.2 : 1 / 1.2))))} />
        <div className="map-legend">
          <div className="btn-row"><Button onClick={() => setZoom((z) => Math.min(6, z * 1.4))}>Zoom in</Button><Button onClick={() => setZoom((z) => Math.max(1, z / 1.4))}>Zoom out</Button></div>
          <p><span className="dot dot-poi" /> Discovered place</p>
          <p><span className="dot dot-camp" /> Camp structure</p>
          <p><span className="dot dot-marker" /> Your marker</p>
          <p className="sub">You are {Math.abs(Math.round(pos.x))} m {pos.x >= 0 ? 'east' : 'west'} and {Math.abs(Math.round(pos.z))} m {pos.z >= 0 ? 'south' : 'north'} of where you fell.</p>
          <p className="sub">Region: {REGION_NAMES[pos.region]}</p>
          <p className="sub">Tip: the lake sits east; the highlands rise north. The river runs from the ridge down to the water.</p>
        </div>
      </div>
    </Panel>
  );
}
