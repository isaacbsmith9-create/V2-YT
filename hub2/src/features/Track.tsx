import { useState } from 'react';
import { useHub, upsertDailyLog, addHydration, addSession, deleteSession, addHabit, deleteHabit, toggleHabit } from '../data/store';
import { dateKey, addDays } from '../domain/dates';
import { habitApplies, habitConsistency, habitStreak, trainingLoad } from '../domain/formulas';
import { CATEGORY_LABEL } from '../domain/types';
import type { SessionType, HabitFrequency } from '../domain/types';
import { Check, Empty, Section, ProgressBar } from '../components/ui';
import { Segments } from '../components/Segments';

export function Track({ sub }: { sub: string }) {
  const tab = sub === 'sessions' ? 'sessions' : sub === 'habits' ? 'habits' : 'physical';
  return (
    <div className="stack" style={{ gap: 20 }}>
      <header>
        <h1 className="page-title">Track</h1>
        <div className="page-sub">Physical inputs, training sessions and habits</div>
      </header>
      <Segments base="/track" active={tab} options={[{ id: 'physical', label: 'Physical' }, { id: 'sessions', label: 'Sessions' }, { id: 'habits', label: 'Habits' }]} />
      {tab === 'physical' && <Physical />}
      {tab === 'sessions' && <Sessions />}
      {tab === 'habits' && <Habits />}
    </div>
  );
}

function numOrNull(s: string): number | null {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const scale = (v: number | null | undefined) => (v == null ? '' : String(v));

function Physical() {
  const state = useHub();
  const date = dateKey();
  const existing = state.dailyLogs.find((d) => d.date === date);
  const [sleep, setSleep] = useState(scale(existing?.sleepHours));
  const [energy, setEnergy] = useState(scale(existing?.energy));
  const [soreness, setSoreness] = useState(scale(existing?.soreness));
  const [fatigue, setFatigue] = useState(scale(existing?.fatigue));
  const [protein, setProtein] = useState(scale(existing?.proteinG));
  const [saved, setSaved] = useState(false);
  const target = state.settings.hydrationTargetMl;
  const water = existing?.hydrationMl ?? 0;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    upsertDailyLog(date, {
      sleepHours: numOrNull(sleep), energy: numOrNull(energy), soreness: numOrNull(soreness),
      fatigue: numOrNull(fatigue), proteinG: numOrNull(protein),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  return (
    <div className="grid-split">
      <Section title={`Check-in · ${date}`}>
        <form className="card stack" onSubmit={save}>
          <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label htmlFor="p-sleep">Sleep (hours)</label><input id="p-sleep" className="input" inputMode="decimal" value={sleep} onChange={(e) => setSleep(e.target.value)} placeholder="8" /></div>
            <div className="field"><label htmlFor="p-protein">Protein (g)</label><input id="p-protein" className="input" inputMode="numeric" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="150" /></div>
            <div className="field"><label htmlFor="p-energy">Energy (1–5)</label><input id="p-energy" className="input" inputMode="numeric" value={energy} onChange={(e) => setEnergy(e.target.value)} placeholder="4" /></div>
            <div className="field"><label htmlFor="p-sore">Soreness (1–5)</label><input id="p-sore" className="input" inputMode="numeric" value={soreness} onChange={(e) => setSoreness(e.target.value)} placeholder="2" /></div>
            <div className="field"><label htmlFor="p-fat">Fatigue (1–5)</label><input id="p-fat" className="input" inputMode="numeric" value={fatigue} onChange={(e) => setFatigue(e.target.value)} placeholder="2" /></div>
          </div>
          <div className="row-between">
            <span className="small muted">Manually logged. Blank fields are excluded, not counted as zero.</span>
            <button className="btn primary" type="submit">{saved ? 'Saved ✓' : 'Save check-in'}</button>
          </div>
        </form>
      </Section>

      <Section title="Hydration">
        <div className="card stack">
          <div className="row-between"><span className="mono" style={{ fontSize: 24, color: 'var(--text)' }}>{water}<span className="small muted"> / {target} ml</span></span><span className="mono small">{Math.min(100, Math.round((water / target) * 100))}%</span></div>
          <ProgressBar value={(water / target) * 100} ok={water >= target} />
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {[250, 500, 750].map((ml) => <button key={ml} className="btn" onClick={() => addHydration(date, ml)}>+{ml} ml</button>)}
            <button className="btn ghost" onClick={() => upsertDailyLog(date, { hydrationMl: 0 })}>Reset</button>
          </div>
        </div>
      </Section>
    </div>
  );
}

function Sessions() {
  const state = useHub();
  const date = dateKey();
  const [sDate, setSDate] = useState(date);
  const [type, setType] = useState<SessionType>('shooting');
  const [minutes, setMinutes] = useState('60');
  const [rpe, setRpe] = useState('6');
  const [err, setErr] = useState<string | null>(null);
  const recent = [...state.sessions].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 14);
  const load7 = trainingLoad(state.sessions, date, 7);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const m = Number(minutes); const r = Number(rpe);
    if (!(m > 0)) return setErr('Minutes must be greater than zero.');
    if (!(r >= 1 && r <= 10)) return setErr('RPE must be between 1 and 10.');
    addSession({ date: sDate, type, minutes: m, rpe: r });
    setErr(null);
  };

  return (
    <div className="grid-split">
      <Section title="Log session">
        <form className="card stack" onSubmit={submit}>
          <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label htmlFor="s-date">Date</label><input id="s-date" className="input" type="date" value={sDate} onChange={(e) => setSDate(e.target.value)} /></div>
            <div className="field"><label htmlFor="s-type">Type</label>
              <select id="s-type" className="select" value={type} onChange={(e) => setType(e.target.value as SessionType)}>
                <option value="shooting">Shooting</option><option value="skill">Skill / ball handling</option><option value="strength">Strength</option>
                <option value="conditioning">Conditioning</option><option value="game">Game</option>
              </select>
            </div>
            <div className="field"><label htmlFor="s-min">Minutes</label><input id="s-min" className="input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
            <div className="field"><label htmlFor="s-rpe">Effort (RPE 1–10)</label><input id="s-rpe" className="input" inputMode="numeric" value={rpe} onChange={(e) => setRpe(e.target.value)} /></div>
          </div>
          {err && <div className="alert">{err}</div>}
          <button className="btn primary" type="submit">Save session</button>
        </form>
      </Section>
      <Section title="Last 7 days">
        <div className="card">
          <div className="mono" style={{ fontSize: 24, color: 'var(--text)' }}>{load7.value ?? 0}<span className="small muted"> load (min × RPE)</span></div>
          <div className="small muted" style={{ marginBottom: 12 }}>{state.sessions.filter((s) => s.date > addDays(date, -7)).length} sessions</div>
          {recent.length === 0 ? <Empty>No sessions logged yet.</Empty> : (
            <div className="list">
              {recent.map((s) => (
                <div className="item" key={s.id}>
                  <div className="item-main"><div className="item-title">{CATEGORY_LABEL.basketball} · {s.type}</div><div className="item-meta">{s.date} · {s.minutes} min · RPE {s.rpe}</div></div>
                  <button className="btn danger" onClick={() => deleteSession(s.id)} aria-label="Delete session">✕</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}

function Habits() {
  const state = useHub();
  const date = dateKey();
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Training');
  const [freq, setFreq] = useState<HabitFrequency>('daily');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    addHabit({ name, group, frequency: freq }, date);
    setName('');
  };

  return (
    <>
      <form className="card form-grid wide" onSubmit={submit} aria-label="Add habit">
        <div className="field"><label htmlFor="h-name">Habit</label><input id="h-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="500 made shots" /></div>
        <div className="field"><label htmlFor="h-group">Group</label><input id="h-group" className="input" value={group} onChange={(e) => setGroup(e.target.value)} list="groups" /><datalist id="groups"><option>Morning</option><option>Training</option><option>Recovery</option><option>Study</option><option>Evening</option></datalist></div>
        <div className="field"><label htmlFor="h-freq">Frequency</label>
          <select id="h-freq" className="select" value={freq} onChange={(e) => setFreq(e.target.value as HabitFrequency)}>
            <option value="daily">Daily</option><option value="weekdays">Weekdays</option>
          </select>
        </div>
        <button className="btn primary" type="submit">Add habit</button>
      </form>

      <Section title={`Today · ${state.habits.filter((h) => habitApplies(h, date)).length} habits`}>
        {state.habits.length === 0 ? <Empty>No habits yet.</Empty> : (
          <div className="grid-2">
            {state.habits.map((h) => {
              const done = state.habitLogs.some((l) => l.habitId === h.id && l.date === date);
              const applies = habitApplies(h, date);
              const cons = habitConsistency(h, state.habitLogs, date, 28);
              return (
                <div className="card" key={h.id}>
                  <div className="habit" style={{ borderBottom: 'none', padding: 0 }}>
                    <Check checked={done} label={`Mark ${h.name}`} onChange={() => toggleHabit(h.id, date)} />
                    <div className="item-main">
                      <div className="item-title">{h.name}</div>
                      <div className="item-meta">{h.group} · {h.frequency === 'daily' ? 'daily' : 'weekdays'}{!applies ? ' · not scheduled today' : ''}</div>
                    </div>
                    <button className="btn danger" onClick={() => deleteHabit(h.id)} aria-label={`Delete ${h.name}`}>✕</button>
                  </div>
                  <div className="row-between small" style={{ marginTop: 14 }}>
                    <span className="muted">Streak <span className="mono" style={{ color: 'var(--text)' }}>{habitStreak(h, state.habitLogs, date)}d</span></span>
                    <span className="muted">28-day <span className="mono" style={{ color: 'var(--text)' }}>{cons.value ?? '—'}{cons.value != null ? '%' : ''}</span></span>
                  </div>
                  <div style={{ marginTop: 8 }}><ProgressBar value={cons.value ?? 0} /></div>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </>
  );
}
