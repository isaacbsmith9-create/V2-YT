import { Link } from './Link';

/** Sub-navigation for a destination. Each option is a hash route. */
export function Segments({ base, options, active }: { base: string; options: { id: string; label: string }[]; active: string }) {
  return (
    <div className="segmented" role="tablist" aria-label="Sections">
      {options.map((o) => (
        <Link key={o.id} to={`${base}/${o.id}`} role="tab" aria-selected={active === o.id} className="seg-link"
          style={{ padding: '7px 12px', borderRadius: 6, fontSize: 13, color: active === o.id ? 'var(--text)' : 'var(--text-3)', background: active === o.id ? 'var(--surface)' : 'transparent', boxShadow: active === o.id ? 'inset 0 0 0 1px var(--border-strong)' : 'none' }}>
          {o.label}
        </Link>
      ))}
    </div>
  );
}
