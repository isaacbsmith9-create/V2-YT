import { useMemo, useState } from 'react';
import { useHub, addTask, toggleTask, deleteTask, addEvent, deleteEvent } from '../data/store';
import { dateKey, addDays, minutesOf } from '../domain/dates';
import { findConflicts, largestFreeBlock } from '../domain/schedule';
import { LIFE_CATEGORIES, CATEGORY_LABEL } from '../domain/types';
import type { LifeCategory, Priority, Task } from '../domain/types';
import { Check, Empty, Section } from '../components/ui';
import { Segments } from '../components/Segments';

const today = () => dateKey();

export function Plan({ sub }: { sub: string }) {
  const tab = sub === 'tasks' ? 'tasks' : 'calendar';
  return (
    <div className="stack" style={{ gap: 20 }}>
      <header>
        <h1 className="page-title">Plan</h1>
        <div className="page-sub">Calendar, tasks and their conflicts</div>
      </header>
      <Segments base="/plan" active={tab} options={[{ id: 'calendar', label: 'Calendar' }, { id: 'tasks', label: 'Tasks' }]} />
      {tab === 'calendar' ? <Calendar /> : <Tasks />}
    </div>
  );
}

function Calendar() {
  const state = useHub();
  const [date, setDate] = useState(today());
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [cat, setCat] = useState<LifeCategory>('basketball');
  const [error, setError] = useState<string | null>(null);

  const events = state.events.filter((e) => e.date === date).sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  const conflicts = findConflicts(events);
  const free = largestFreeBlock(events);
  const upcoming = state.events.filter((e) => e.date > date && e.date <= addDays(date, 7)).length;

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) return setError('Add a title.');
    if (end <= start) return setError('End time must be after start time.');
    addEvent({ title, date, start, end, category: cat });
    setTitle(''); setError(null);
  };

  return (
    <>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row">
          <button className="btn" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
          <input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 170 }} aria-label="Day" />
          <button className="btn" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
          {date !== today() && <button className="btn ghost" onClick={() => setDate(today())}>Today</button>}
        </div>
        <span className="small muted">{upcoming} event{upcoming === 1 ? '' : 's'} in the next 7 days</span>
      </div>

      <div className="grid-split">
        <Section title={`Day · ${date}`}>
          <div className="card">
            {events.length === 0 ? <Empty>Nothing scheduled. Largest free block: {Math.floor(free.minutes / 60)}h {free.minutes % 60}m from {free.from}.</Empty> : (
              <div className="list">
                {events.map((e) => (
                  <div className="item" key={e.id}>
                    <span className="mono small" style={{ width: 104, color: 'var(--text-2)' }}>{e.start}–{e.end}</span>
                    <div className="item-main"><div className="item-title">{e.title}</div><div className="item-meta">{CATEGORY_LABEL[e.category]}</div></div>
                    <button className="btn danger" onClick={() => deleteEvent(e.id)} aria-label={`Delete ${e.title}`}>Delete</button>
                  </div>
                ))}
              </div>
            )}
            {conflicts.length > 0 && (
              <div className="alert" style={{ marginTop: 12 }}>
                Conflicts: {conflicts.map(([a, b]) => `${a.title} / ${b.title}`).join(', ')}
              </div>
            )}
          </div>
        </Section>

        <Section title="Add event">
          <form className="card stack" onSubmit={submit}>
            <div className="field"><label htmlFor="ev-title">Title</label><input id="ev-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Gym – shooting" /></div>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="field"><label htmlFor="ev-start">Start</label><input id="ev-start" className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div className="field"><label htmlFor="ev-end">End</label><input id="ev-end" className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
            </div>
            <div className="field"><label htmlFor="ev-cat">Category</label>
              <select id="ev-cat" className="select" value={cat} onChange={(e) => setCat(e.target.value as LifeCategory)}>
                {LIFE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </div>
            {error && <div className="alert">{error}</div>}
            <button className="btn primary" type="submit">Add to {date === today() ? 'today' : date}</button>
          </form>
        </Section>
      </div>
    </>
  );
}

function Tasks() {
  const state = useHub();
  const t = today();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState<Priority>(2);
  const [cat, setCat] = useState<LifeCategory>('productivity');
  const [showDone, setShowDone] = useState(false);

  const groups = useMemo(() => {
    const open = state.tasks.filter((x) => !x.done);
    const sortTasks = (a: Task, b: Task) => a.priority - b.priority || ((a.due ?? '9999') < (b.due ?? '9999') ? -1 : 1);
    return {
      overdue: open.filter((x) => x.due && x.due < t).sort(sortTasks),
      today: open.filter((x) => x.due === t).sort(sortTasks),
      upcoming: open.filter((x) => x.due && x.due > t).sort(sortTasks),
      someday: open.filter((x) => !x.due).sort(sortTasks),
      done: state.tasks.filter((x) => x.done).sort((a, b) => ((a.doneOn ?? '') < (b.doneOn ?? '') ? 1 : -1)),
    };
  }, [state.tasks, t]);

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) return;
    addTask({ title, due: due || null, priority, category: cat });
    setTitle(''); setDue('');
  };

  const Group = ({ label, items, tone }: { label: string; items: Task[]; tone?: string }) => (
    items.length === 0 ? null : (
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row-between" style={{ marginBottom: 4 }}>
          <span className="eyebrow" style={{ color: tone }}>{label}</span>
          <span className="small mono muted">{items.length}</span>
        </div>
        <div className="list">
          {items.map((x) => (
            <div className="item" key={x.id}>
              <Check checked={x.done} label={`Complete ${x.title}`} onChange={() => toggleTask(x.id, t)} />
              <div className="item-main">
                <div className={`item-title ${x.done ? 'done' : ''}`}>{x.title}</div>
                <div className="item-meta">{CATEGORY_LABEL[x.category]}{x.due ? ` · due ${x.due}` : ''}{x.doneOn ? ` · done ${x.doneOn}` : ''}</div>
              </div>
              <span className={`prio p${x.priority}`}>P{x.priority}</span>
              <button className="btn danger" onClick={() => deleteTask(x.id)} aria-label={`Delete ${x.title}`}>✕</button>
            </div>
          ))}
        </div>
      </div>
    )
  );

  const openCount = groups.overdue.length + groups.today.length + groups.upcoming.length + groups.someday.length;

  return (
    <>
      <form className="card form-grid wide" onSubmit={submit} aria-label="Add task">
        <div className="field"><label htmlFor="tk-title">Task</label><input id="tk-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Film review – pick-and-roll" /></div>
        <div className="field"><label htmlFor="tk-due">Due</label><input id="tk-due" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="field"><label htmlFor="tk-pri">Priority</label>
          <select id="tk-pri" className="select" value={priority} onChange={(e) => setPriority(Number(e.target.value) as Priority)}>
            <option value={1}>P1 · High</option><option value={2}>P2 · Normal</option><option value={3}>P3 · Low</option>
          </select>
        </div>
        <button className="btn primary" type="submit">Add task</button>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="tk-cat">Category</label>
          <select id="tk-cat" className="select" value={cat} onChange={(e) => setCat(e.target.value as LifeCategory)}>
            {LIFE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
      </form>

      <div className="row-between" style={{ marginTop: 18 }}>
        <span className="small muted">{openCount} open · {groups.done.length} completed</span>
        <button className="btn ghost" onClick={() => setShowDone((v) => !v)}>{showDone ? 'Hide completed' : 'Show completed'}</button>
      </div>
      <div style={{ marginTop: 10 }}>
        <Group label="Overdue" items={groups.overdue} tone="var(--danger)" />
        <Group label="Today" items={groups.today} />
        <Group label="Upcoming" items={groups.upcoming} />
        <Group label="No date" items={groups.someday} />
        {showDone && <Group label="Completed" items={groups.done} />}
        {openCount === 0 && !showDone && <Empty>No open tasks. Add one above.</Empty>}
      </div>
    </>
  );
}
