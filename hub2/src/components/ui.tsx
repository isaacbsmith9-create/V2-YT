import type { ReactNode } from 'react';
import { Link } from './Link';

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export type Source = 'measured' | 'manual' | 'calculated' | 'estimated';

export function MetricCard(props: {
  label: string;
  value: number | null;
  unit?: string;
  confidence: number;
  source: Source;
  trendPct?: number | null;      // change vs previous period, percent
  comparison?: string;           // e.g. "vs last 7 days"
  to?: string;                   // detail route
  emptyHint?: string;
}) {
  const { label, value, unit = '', confidence, source, trendPct, comparison, to, emptyHint } = props;
  const trendClass = trendPct == null ? 'flat' : trendPct > 0 ? 'up' : trendPct < 0 ? 'down' : 'flat';
  const body = (
    <>
      <div className="row-between">
        <span className="metric-label">{label}</span>
        <span className={`badge ${source}`}>{source}</span>
      </div>
      {value == null ? (
        <div className="metric-value" style={{ color: 'var(--text-3)' }}>—</div>
      ) : (
        <div className="metric-value">{value}<small>{unit}</small></div>
      )}
      <div className="row-between small">
        {value == null
          ? <span className="muted">{emptyHint ?? 'Not enough data yet'}</span>
          : <span className={`trend ${trendClass}`}>{trendPct == null ? '' : `${trendPct > 0 ? '▲' : trendPct < 0 ? '▼' : '●'} ${Math.abs(trendPct)}%`} <span className="muted">{comparison}</span></span>}
        {value != null && confidence < 1 && <span className="muted">{Math.round(confidence * 100)}% data</span>}
      </div>
    </>
  );
  return to
    ? <Link to={to} className="card metric" aria-label={`${label} details`}>{body}</Link>
    : <div className="card metric">{body}</div>;
}

export function ProgressBar({ value, ok = false }: { value: number; ok?: boolean }) {
  const pct = Math.max(0, Math.min(100, value));
  return <div className={`bar ${ok ? 'ok' : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${pct}%` }} /></div>;
}

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

export function Check({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className="check" onClick={onChange}>
      {checked && <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-6.5" /></svg>}
    </button>
  );
}

/** Responsive SVG line chart. Null points are skipped (no data, not zero). */
export function LineChart({ values, labels, max, height = 160, unit = '' }: {
  values: (number | null)[]; labels: string[]; max?: number; height?: number; unit?: string;
}) {
  const W = 600; const H = height; const pad = { l: 28, r: 8, t: 10, b: 22 };
  const top = max ?? Math.max(100, ...values.map((v) => v ?? 0));
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, values.length - 1);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  let d = ''; let pen = false;
  values.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  const hasData = values.some((v) => v != null);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="line chart">
      {[0, 0.5, 1].map((g) => (
        <g key={g}>
          <line x1={pad.l} x2={W - pad.r} y1={y(top * g)} y2={y(top * g)} stroke="rgba(255,255,255,.06)" />
          <text x={2} y={y(top * g) + 3}>{Math.round(top * g)}{unit}</text>
        </g>
      ))}
      {hasData && <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />}
      {values.map((v, i) => v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill="var(--accent)" />)}
      {labels.map((l, i) => (i % Math.ceil(labels.length / 6) === 0 ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{l}</text> : null))}
      {!hasData && <text x={W / 2} y={H / 2} textAnchor="middle">no data logged in this period</text>}
    </svg>
  );
}

/** Responsive SVG bar chart. Null bars render as empty slots. */
export function BarChart({ values, labels, max, height = 160, color = 'var(--accent)', refLine }: {
  values: (number | null)[]; labels: string[]; max?: number; height?: number; color?: string; refLine?: number;
}) {
  const W = 600; const H = height; const pad = { l: 28, r: 8, t: 10, b: 22 };
  const top = max ?? Math.max(1, ...values.map((v) => v ?? 0));
  const slot = (W - pad.l - pad.r) / Math.max(1, values.length);
  const y = (v: number) => pad.t + (1 - Math.min(v, top) / top) * (H - pad.t - pad.b);
  const hasData = values.some((v) => v != null && v > 0);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="bar chart">
      {refLine != null && <line x1={pad.l} x2={W - pad.r} y1={y(refLine)} y2={y(refLine)} stroke="var(--warn)" strokeDasharray="4 4" />}
      {values.map((v, i) => v == null || v <= 0 ? null : (
        <rect key={i} x={pad.l + i * slot + slot * 0.2} width={slot * 0.6} y={y(v)} height={H - pad.b - y(v)} rx={3} fill={color} />
      ))}
      {labels.map((l, i) => (i % Math.ceil(labels.length / 7) === 0 ? <text key={i} x={pad.l + i * slot + slot / 2} y={H - 6} textAnchor="middle">{l}</text> : null))}
      {!hasData && <text x={W / 2} y={H / 2} textAnchor="middle">no data logged in this period</text>}
    </svg>
  );
}
