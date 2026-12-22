import { useHub } from '../data/store';
import { dateKey, addDays, parseKey } from '../domain/dates';
import { readiness, hydrationPercent, trainingLoad, dailyExecution, habitConsistency, lifeBalance } from '../domain/formulas';
import { CATEGORY_LABEL, LIFE_CATEGORIES } from '../domain/types';
import type { HubState } from '../domain/types';
import { Section, LineChart, BarChart, ProgressBar, Empty } from '../components/ui';
import { Segments } from '../components/Segments';

const lbl = (k: string) => parseKey(k).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
const days = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, -(n - 1 - i)));

export function Insights({ sub }: { sub: string }) {
  const tab = sub === 'training' ? 'training' : sub === 'productivity' ? 'productivity' : sub === 'balance' ? 'balance' : 'physical';
  return (
    <div className="stack" style={{ gap: 20 }}>
      <header>
        <h1 className="page-title">Insights</h1>
        <div className="page-sub">Each chart answers one question. Gaps mean nothing was logged.</div>
      </header>
      <Segments base="/insights" active={tab} options={[
        { id: 'physical', label: 'Physical' }, { id: 'training', label: 'Training' },
        { id: 'productivity', label: 'Productivity' }, { id: 'balance', label: 'Life balance' },
      ]} />
      {tab === 'physical' && <Physical />}
      {tab === 'training' && <Training />}
      {tab === 'productivity' && <Productivity />}
      {tab === 'balance' && <Balance />}
    </div>
  );
}

function Physical() {
  const s = useHub();
  const end = dateKey();
  const window14 = days(end, 14);
  const readyVals = window14.map((d) => readiness(s.dailyLogs.find((x) => x.date === d), s.settings.sleepTargetHours).value);
  const sleepVals = window14.map((d) => s.dailyLogs.find((x) => x.date === d)?.sleepHours ?? null);
  const waterVals = window14.map((d) => s.dailyLogs.find((x) => x.date === d)?.hydrationMl ?? null);
  const hydPct = window14.map((d) => hydrationPercent(s.dailyLogs.find((x) => x.date === d), s.settings.hydrationTargetMl).value);
  return (
    <>
      <Section title="Readiness · 14 days">
        <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Is my readiness trending up or down?</p>
          <LineChart values={readyVals} labels={window14.map(lbl)} max={100} /></div>
      </Section>
      <div className="grid-2">
        <Section title="Sleep · 14 days">
          <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Am I hitting {s.settings.sleepTargetHours}h?</p>
            <LineChart values={sleepVals} labels={window14.map(lbl)} max={Math.max(10, s.settings.sleepTargetHours)} unit="h" /></div>
        </Section>
        <Section title="Hydration vs target">
          <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Did I reach {s.settings.hydrationTargetMl} ml?</p>
            <BarChart values={waterVals} labels={window14.map(lbl)} max={Math.max(s.settings.hydrationTargetMl, ...waterVals.map((v) => v ?? 0))} refLine={s.settings.hydrationTargetMl} />
            <div className="small muted" style={{ marginTop: 6 }}>{hydPct.filter((v) => v != null && v >= 100).length} of 14 days at target</div></div>
        </Section>
      </div>
    </>
  );
}

function Training() {
  const s = useHub();
  const end = dateKey();
  const weeks = Array.from({ length: 6 }, (_, i) => addDays(end, -7 * (5 - i)));
  const loads = weeks.map((w) => trainingLoad(s.sessions, w, 7).value);
  const readyVals = days(end, 14).map((d) => readiness(s.dailyLogs.find((x) => x.date === d), s.settings.sleepTargetHours).value);
  const sorenessVals = days(end, 14).map((d) => s.dailyLogs.find((x) => x.date === d)?.soreness ?? null);
  const minsByType = Object.entries(s.sessions.reduce<Record<string, number>>((acc, x) => { acc[x.type] = (acc[x.type] ?? 0) + x.minutes; return acc; }, {}));
  const total = minsByType.reduce((a, [, v]) => a + v, 0);
  return (
    <>
      <div className="grid-2">
        <Section title="Weekly load · 6 weeks">
          <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Is my load rising faster than I recover?</p>
            <BarChart values={loads} labels={weeks.map(lbl)} /></div>
        </Section>
        <Section title="Session mix">
          <div className="card">
            <p className="small muted" style={{ margin: '0 0 8px' }}>Where do my training minutes go?</p>
            {total === 0 ? <Empty>No sessions logged.</Empty> : minsByType.sort((a, b) => b[1] - a[1]).map(([t, m]) => (
              <div key={t} style={{ marginBottom: 10 }}>
                <div className="row-between small"><span style={{ color: 'var(--text)', textTransform: 'capitalize' }}>{t}</span><span className="mono muted">{m} min · {Math.round((m / total) * 100)}%</span></div>
                <ProgressBar value={(m / total) * 100} />
              </div>
            ))}
          </div>
        </Section>
      </div>
      <Section title="Load vs recovery · 14 days">
        <div className="card">
          <p className="small muted" style={{ margin: '0 0 8px' }}>Does recovery drop on heavy days? Readiness (line) against soreness (bars, 1–5 scaled ×20).</p>
          <BarChart values={sorenessVals.map((v) => (v == null ? null : v * 20))} labels={days(end, 14).map(lbl)} max={100} color="rgba(233,185,73,.55)" />
          <div style={{ marginTop: -170, position: 'relative', pointerEvents: 'none' }}>
            <LineChart values={readyVals} labels={days(end, 14).map(lbl)} max={100} height={160} />
          </div>
          <div className="legend" style={{ marginTop: 14 }}><span><i style={{ background: 'var(--accent)' }} />Readiness</span><span><i style={{ background: 'rgba(233,185,73,.55)' }} />Soreness</span></div>
        </div>
      </Section>
    </>
  );
}

function Productivity() {
  const s = useHub();
  const end = dateKey();
  const w14 = days(end, 14);
  const execVals = w14.map((d) => dailyExecution(s.tasks, s.habits, s.habitLogs, d).value);
  const doneByWeek = Array.from({ length: 4 }, (_, i) => {
    const start = addDays(end, -7 * (4 - i) + 1); const stop = addDays(end, -7 * (3 - i));
    const due = s.tasks.filter((t) => t.due && t.due >= start && t.due <= stop);
    return due.length === 0 ? null : Math.round((due.filter((t) => t.done).length / due.length) * 100);
  });
  const habitRows = s.habits.map((h) => ({ h, c: habitConsistency(h, s.habitLogs, end, 28) }));
  const projects = [...new Set(s.tasks.map((t) => CATEGORY_LABEL[t.category]))];
  return (
    <>
      <Section title="Daily execution · 14 days">
        <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Am I closing what I scheduled each day?</p>
          <LineChart values={execVals} labels={w14.map(lbl)} max={100} unit="%" /></div>
      </Section>
      <div className="grid-2">
        <Section title="Weekly task completion">
          <div className="card"><p className="small muted" style={{ margin: '0 0 8px' }}>Are tasks due each week getting finished?</p>
            <BarChart values={doneByWeek} labels={['-3w', '-2w', '-1w', 'this']} max={100} /></div>
        </Section>
        <Section title="Habit consistency · 28 days">
          <div className="card">
            <p className="small muted" style={{ margin: '0 0 8px' }}>Which habits do I actually keep?</p>
            {habitRows.length === 0 ? <Empty>No habits yet.</Empty> : habitRows.map(({ h, c }) => (
              <div key={h.id} style={{ marginBottom: 10 }}>
                <div className="row-between small"><span style={{ color: 'var(--text)' }}>{h.name}</span><span className="mono muted">{c.value ?? '—'}{c.value != null ? '%' : ''}</span></div>
                <ProgressBar value={c.value ?? 0} />
              </div>
            ))}
          </div>
        </Section>
      </div>
      <div className="small muted">Task categories in use: {projects.join(', ') || 'none yet'}. Project and goal completion arrive with the Projects module.</div>
    </>
  );
}

function Balance() {
  const s: HubState = useHub();
  const end = dateKey();
  const b = lifeBalance(s, end, 7);
  const prev = lifeBalance(s, addDays(end, -7), 7);
  return (
    <div className="grid-split">
      <Section title="Balance · last 7 days">
        <div className="card stack">
          <p className="small muted" style={{ margin: 0 }}>Share of the last 7 days with activity in each area. Areas with no records are left out, not scored zero.</p>
          {LIFE_CATEGORIES.map((c) => {
            const v = b.byCategory[c];
            const pv = prev.byCategory[c];
            return (
              <div key={c}>
                <div className="row-between small">
                  <span style={{ color: v == null ? 'var(--text-3)' : 'var(--text)' }}>{CATEGORY_LABEL[c]}</span>
                  <span className="mono muted">{v == null ? 'not tracked' : `${v}%${pv != null ? ` · prior ${pv}%` : ''}`}</span>
                </div>
                {v != null && <ProgressBar value={v} ok={v >= 70} />}
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Overall & attention">
        <div className="card stack">
          <div className="mono" style={{ fontSize: 34, color: 'var(--text)' }}>{b.overall.value ?? '—'}<span className="small muted">{b.overall.value != null ? ' / 100' : ' no data'}</span></div>
          <div className="small muted">Confidence {Math.round(b.overall.confidence * 100)}% · {LIFE_CATEGORIES.some((c) => b.byCategory[c] == null) ? `not tracked: ${LIFE_CATEGORIES.filter((c) => b.byCategory[c] == null).map((c) => CATEGORY_LABEL[c]).join(', ')}` : 'all areas tracked'}</div>
          <div className="eyebrow" style={{ marginTop: 8 }}>Needs attention</div>
          {b.attention.length === 0 ? <div className="small muted">Nothing below 50% this week.</div> : (
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text)' }}>{b.attention.map((c) => <li key={c}>{CATEGORY_LABEL[c]} · {b.byCategory[c]}%</li>)}</ul>
          )}
        </div>
      </Section>
    </div>
  );
}
