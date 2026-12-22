import { useHub, updateSettings, resetAll } from '../data/store';
import { Section } from '../components/ui';

const MODULES: { name: string; status: 'built' | 'planned'; note: string }[] = [
  { name: 'Director headquarters (6 Directors)', status: 'planned', note: 'Phase 5. Needs the intelligence layer and permissions model.' },
  { name: 'Second Brain', status: 'planned', note: 'Phase 6. Notes, search and linking.' },
  { name: 'Personal AI assistant', status: 'planned', note: 'Phase 5. Not started; no AI calls are made from Hub 2.0 yet.' },
  { name: 'Command inbox', status: 'planned', note: 'Phase 5. Capture and routing of incoming items.' },
  { name: 'Projects & goals', status: 'planned', note: 'Phase 3 follow-up. Tasks exist; projects and goal hierarchy do not yet.' },
  { name: 'Routines', status: 'planned', note: 'Phase 3 follow-up. Habit groups cover basic routines for now.' },
  { name: '365 annual system, Decision Studio, utilities', status: 'planned', note: 'Phase 6.' },
  { name: 'Athlete OS, Macro Lens, Recovery Lens, Student Lens', status: 'planned', note: 'Integrations need their APIs or exports. Not in this repository.' },
];

export function More() {
  const s = useHub();
  return (
    <div className="stack" style={{ gap: 20 }}>
      <header>
        <h1 className="page-title">More</h1>
        <div className="page-sub">Settings, and modules that are not built yet</div>
      </header>

      <Section title="Settings">
        <div className="card form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="set-water">Hydration target (ml)</label>
            <input id="set-water" className="input" inputMode="numeric" defaultValue={s.settings.hydrationTargetMl}
              onBlur={(e) => { const n = Number(e.target.value); if (n > 0) updateSettings({ hydrationTargetMl: n }); }} /></div>
          <div className="field"><label htmlFor="set-sleep">Sleep target (hours)</label>
            <input id="set-sleep" className="input" inputMode="decimal" defaultValue={s.settings.sleepTargetHours}
              onBlur={(e) => { const n = Number(e.target.value); if (n > 0 && n <= 24) updateSettings({ sleepTargetHours: n }); }} /></div>
        </div>
      </Section>

      <Section title="Modules">
        <div className="card list">
          {MODULES.map((m) => (
            <div className="item" key={m.name}>
              <div className="item-main"><div className="item-title">{m.name}</div><div className="item-meta">{m.note}</div></div>
              <span className="badge">{m.status === 'built' ? 'built' : 'not built'}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Data">
        <div className="card row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="small muted">All data is stored on this device only (localStorage). Clearing site data erases it.</div>
          <button className="btn danger" onClick={() => { if (window.confirm('Erase all Hub 2.0 data on this device?')) resetAll(); }}>Erase all data</button>
        </div>
      </Section>
    </div>
  );
}
