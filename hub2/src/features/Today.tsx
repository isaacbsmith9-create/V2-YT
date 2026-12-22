import { useMemo } from 'react';
import { useHub, toggleTask, toggleHabit, addHydration } from '../data/store';
import { useClock } from '../domain/useClock';
import { dateKey, addDays, minutesOf } from '../domain/dates';
import { readiness, hydrationPercent, trainingLoad, trainingLoadChange, dailyExecution, habitStreak, habitApplies, lifeBalance } from '../domain/formulas';
import { findConflicts, largestFreeBlock } from '../domain/schedule';
import type { HubState, Task } from '../domain/types';
import { CATEGORY_LABEL } from '../domain/types';
import { MetricCard, Section, ProgressBar, Check, Empty } from '../components/ui';
import { Link } from '../components/Link';

function greeting(h: number) {
  if (h < 5) return 'Late night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Rule-based insight from actual data. Returns one line, or a prompt to log data. */
function dailyInsight(state: HubState, today: string, nowMinutes: number): string {
  const overdue = state.tasks.filter((t) => !t.done && t.due && t.due < today).sort((a, b) => (a.due! < b.due! ? -1 : 1));
  if (overdue.length > 0) return `${overdue.length} overdue task${overdue.length > 1 ? 's' : ''}. Oldest: "${overdue[0].title}". Clear it first.`;
  const r = readiness(state.dailyLogs.find((d) => d.date === today), state.settings.sleepTargetHours);
  if (r.value != null && r.value < 50) return `Readiness is ${r.value}. Keep training light today and prioritise sleep tonight.`;
  const h = hydrationPercent(state.dailyLogs.find((d) => d.date === today), state.settings.hydrationTargetMl);
  if (h.value != null && h.value < 50 && nowMinutes > 14 * 60) return `Hydration is at ${h.value}% of target past 2 PM. Log water now.`;
  const at = state.habits.find((hb) => habitApplies(hb, today) && habitStreak(hb, state.habitLogs, addDays(today, -1)) >= 3 && !state.habitLogs.some((l) => l.habitId === hb.id && l.date === today));
  if (at) return `Your ${habitStreak(at, state.habitLogs, addDays(today, -1))}-day streak on "${at.name}" is still open today.`;
  if (r.value == null && h.value == null) return 'Log today’s readiness and hydration to unlock your daily insight.';
  return 'No risks flagged. Work the top priority first.';
}

export function Today() {
  const state = useHub();
  const now = useClock();
  const today = dateKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const yesterdayStr = addDays(today, -1);

  const todayLog = state.dailyLogs.find((d) => d.date === today);
  const ready = readiness(todayLog, state.settings.sleepTargetHours);
  const hydr = hydrationPercent(todayLog, state.settings.hydrationTargetMl);
  const load = trainingLoad(state.sessions, today, 7);
  const loadChg = trainingLoadChange(state.sessions, today, 7);
  const exec = dailyExecution(state.tasks, state.habits, state.habitLogs, today);
  const balance = lifeBalance(state, today, 7);
  const balancePrev = lifeBalance(state, yesterdayStr, 7);
  const balanceChg = balance.overall.value != null && balancePrev.overall.value
    ? Math.round(((balance.overall.value - balancePrev.overall.value) / balancePrev.overall.value) * 100)
    : null;

  const focus: Task[] = useMemo(() => state.tasks
    .filter((t) => !t.done && t.due != null && t.due <= today)
    .sort((a, b) => a.priority - b.priority || (a.due! < b.due! ? -1 : 1))
    .slice(0, 3), [state.tasks, today]);
  const overdueCount = state.tasks.filter((t) => !t.done && t.due && t.due < today).length;
  const dueToday = state.tasks.filter((t) => t.due === today);

  const events = state.events.filter((e) => e.date === today).sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  const current = events.find((e) => minutesOf(e.start) <= nowMin && nowMin < minutesOf(e.end));
  const next = events.find((e) => minutesOf(e.start) > nowMin);
  const conflicts = findConflicts(events);
  const free = largestFreeBlock(events);
  const untilNext = next ? minutesOf(next.start) - nowMin : null;

  const nextBasketball = state.events
    .filter((e) => e.category === 'basketball' && (e.date > today || (e.date === today && minutesOf(e.start) > nowMin)))
    .sort((a, b) => (a.date + a.start < b.date + b.start ? -1 : 1))[0];

  const lastSleep = [...state.dailyLogs].filter((d) => d.sleepHours != null).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const sessionsToday = state.sessions.filter((s) => s.date === today);

  const habitsToday = state.habits.filter((h) => habitApplies(h, today));
  const groups = Array.from(new Set(habitsToday.map((h) => h.group)));
  const habitsDone = habitsToday.filter((h) => state.habitLogs.some((l) => l.habitId === h.id && l.date === today)).length;

  const status = exec.value == null ? 'Nothing scheduled yet' : exec.value >= 100 ? 'Everything done' : `${exec.value}% of today complete`;

  return (
    <div className="stack" style={{ gap: 28 }}>
      <header className="row-between" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="eyebrow">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</div>
          <h1 className="page-title" style={{ marginTop: 4 }}>{greeting(now.getHours())}</h1>
          <div className="page-sub">{status}</div>
        </div>
        <div className="mono" style={{ fontSize: 22, color: 'var(--text)' }} aria-live="off">
          {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </div>
      </header>

      <div className="grid-4">
        <MetricCard label="Readiness" value={ready.value} confidence={ready.confidence} source="manual" emptyHint="Log today’s physical check-in" to="/track/physical" />
        <MetricCard label="Life Balance" value={balance.overall.value} confidence={balance.overall.confidence} source="calculated"
          trendPct={balanceChg} comparison="vs prior 7d" emptyHint="Track any area to see balance" to="/insights/balance" />
        <MetricCard label="Training Load" value={load.value} unit=" AU" confidence={load.confidence} source="calculated"
          trendPct={loadChg} comparison="vs prior 7d" emptyHint="Log a session to start" to="/insights/training" />
        <MetricCard label="Daily Execution" value={exec.value} unit="%" confidence={exec.confidence} source="calculated" emptyHint="Add tasks or habits for today" to="/insights/productivity" />
      </div>

      <div className="grid-split">
        <Section title="Today’s focus" action={<Link to="/plan/tasks" className="link-btn">All tasks</Link>}>
          <div className="card">
            {focus.length === 0 ? (
              <Empty>No open priorities due today. <Link to="/plan/tasks" style={{ color: 'var(--accent)' }}>Add one</Link>.</Empty>
            ) : (
              <div className="list">
                {focus.map((t, i) => (
                  <div className="item" key={t.id}>
                    <span className="mono muted small" style={{ width: 16 }}>{i + 1}</span>
                    <Check checked={t.done} label={`Complete ${t.title}`} onChange={() => toggleTask(t.id, today)} />
                    <div className="item-main">
                      <div className="item-title">{t.title}</div>
                      <div className="item-meta">{CATEGORY_LABEL[t.category]}{t.due && t.due < today ? <span style={{ color: 'var(--danger)' }}> · overdue since {t.due}</span> : ''}</div>
                    </div>
                    <span className={`prio p${t.priority}`}>P{t.priority}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
              <span className="small muted">{dueToday.length} due today{overdueCount ? ` · ${overdueCount} overdue` : ''}</span>
            </div>
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>AI insight</div>
            <div className="insight"><span className="insight-dot" aria-hidden /><p style={{ margin: 0, color: 'var(--text)' }}>{dailyInsight(state, today, nowMin)}</p></div>
          </div>
        </Section>

        <Section title="Schedule" action={<Link to="/plan/calendar" className="link-btn">Open planner</Link>}>
          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <span className="small">
                {current ? <>Now: <strong style={{ color: 'var(--text)' }}>{current.title}</strong></>
                  : next ? <>Next: <strong style={{ color: 'var(--text)' }}>{next.title}</strong> at {next.start}</>
                  : <span className="muted">Nothing else scheduled</span>}
              </span>
              {untilNext != null && <span className="mono small muted">in {Math.floor(untilNext / 60)}h {untilNext % 60}m</span>}
            </div>
            {events.length === 0 ? <Empty>No events today. Free block: {Math.floor(free.minutes / 60)}h {free.minutes % 60}m from {free.from}.</Empty> : (
              <div className="list">
                {events.map((e) => {
                  const past = minutesOf(e.end) <= nowMin;
                  return (
                    <div className="item" key={e.id} style={{ opacity: past ? 0.5 : 1 }}>
                      <span className="mono small" style={{ width: 96, color: 'var(--text-2)' }}>{e.start}–{e.end}</span>
                      <div className="item-main"><div className="item-title">{e.title}</div><div className="item-meta">{CATEGORY_LABEL[e.category]}</div></div>
                    </div>
                  );
                })}
              </div>
            )}
            {conflicts.length > 0 && <div className="alert" style={{ marginTop: 10 }}>{conflicts.length} conflict{conflicts.length > 1 ? 's' : ''}: {conflicts[0][0].title} overlaps {conflicts[0][1].title}.</div>}
            {events.length > 0 && <div className="small muted" style={{ marginTop: 10 }}>Largest free block: {Math.floor(free.minutes / 60)}h {free.minutes % 60}m from {free.from}</div>}
          </div>
        </Section>
      </div>

      <Section title="Physical">
        <div className="grid-4">
          <MetricCard label="Sleep" value={lastSleep ? lastSleep.sleepHours : null} unit=" h" confidence={lastSleep ? 1 : 0} source="manual"
            comparison={lastSleep && lastSleep.date !== today ? `last logged ${lastSleep.date}` : undefined} emptyHint="Log last night" to="/track/physical" />
          <MetricCard label="Hydration" value={hydr.value} unit="%" confidence={hydr.confidence} source="manual" emptyHint="Log water intake" to="/track/physical" />
          <MetricCard label="Energy" value={todayLog?.energy ?? null} unit="/5" confidence={todayLog?.energy != null ? 1 : 0} source="manual" emptyHint="Log energy" to="/track/physical" />
          <div className="card metric">
            <div className="row-between"><span className="metric-label">Next basketball</span><span className="badge manual">planned</span></div>
            {nextBasketball
              ? <><div className="item-title" style={{ fontSize: 16 }}>{nextBasketball.title}</div><div className="small muted">{nextBasketball.date === today ? 'Today' : nextBasketball.date} · {nextBasketball.start}–{nextBasketball.end}</div></>
              : <div className="small muted">None scheduled. <Link to="/plan/calendar" style={{ color: 'var(--accent)' }}>Add a session</Link></div>}
            <div className="small muted">{sessionsToday.length ? `${sessionsToday.length} logged today` : ''}</div>
          </div>
        </div>
      </Section>

      <Section title="Daily execution" action={<span className="small mono muted">{habitsDone}/{habitsToday.length} habits</span>}>
        <div className="card">
          <ProgressBar value={exec.value ?? 0} ok={exec.value === 100} />
          <div className="small muted" style={{ marginTop: 8 }}>{dueToday.filter((t) => t.done).length}/{dueToday.length} tasks · {habitsDone}/{habitsToday.length} habits</div>
          {habitsToday.length === 0 ? (
            <Empty>No habits yet. <Link to="/track/habits" style={{ color: 'var(--accent)' }}>Create your first habit</Link>.</Empty>
          ) : (
            <div className="stack" style={{ marginTop: 14, gap: 14 }}>
              {groups.map((g) => {
                const items = habitsToday.filter((h) => h.group === g);
                return (
                  <div key={g}>
                    <div className="eyebrow" style={{ marginBottom: 4 }}>{g}</div>
                    <div className="swiper">
                      <div className="swipe-card card" style={{ padding: '4px 14px' }}>
                        {items.map((h) => {
                          const done = state.habitLogs.some((l) => l.habitId === h.id && l.date === today);
                          return (
                            <div className="habit" key={h.id}>
                              <Check checked={done} label={`Mark ${h.name}`} onChange={() => toggleHabit(h.id, today)} />
                              <span className={`habit-name ${done ? 'done' : ''}`}>{h.name}</span>
                              <span className="mono small muted">{habitStreak(h, state.habitLogs, today)}d</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="row" style={{ marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
            <button className="btn" onClick={() => addHydration(today, 500)}>+500 ml water</button>
            <Link to="/track/sessions" className="btn">Log session</Link>
            <Link to="/plan/tasks" className="btn">Add task</Link>
          </div>
        </div>
      </Section>
    </div>
  );
}
