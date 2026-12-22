import type { ReactNode } from 'react';
import { Link } from './Link';

export type RouteId = 'today' | 'plan' | 'track' | 'insights' | 'more';
export const ROUTES: { id: RouteId; label: string; glyph: string }[] = [
  { id: 'today', label: 'Today', glyph: '◉' },
  { id: 'plan', label: 'Plan', glyph: '▤' },
  { id: 'track', label: 'Track', glyph: '∿' },
  { id: 'insights', label: 'Insights', glyph: '▥' },
  { id: 'more', label: 'More', glyph: '⋯' },
];

export function Shell({ current, children }: { current: RouteId; children: ReactNode }) {
  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Primary">
        <div className="sidebar-brand">Hub 2.0</div>
        {ROUTES.map((r) => (
          <Link key={r.id} to={`/${r.id}`} className="side-link" aria-current={current === r.id ? 'page' : undefined}>
            <span aria-hidden>{r.glyph}</span>{r.label}
          </Link>
        ))}
      </aside>
      <main className="main">{children}</main>
      <nav className="tabbar" aria-label="Primary">
        {ROUTES.map((r) => (
          <Link key={r.id} to={`/${r.id}`} className="tab" aria-current={current === r.id ? 'page' : undefined}>
            <span className="tab-glyph" aria-hidden style={{ fontSize: 18, lineHeight: '20px', textAlign: 'center' }}>{r.glyph}</span>
            {r.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
