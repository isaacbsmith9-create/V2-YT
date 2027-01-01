import { useEffect } from 'react';
import type { ReactNode } from 'react';

/** Esc steps back out of a sub-screen instead of reaching the game underneath. */
export function useEscape(back: (() => void) | null) {
  useEffect(() => {
    if (!back) return;
    const on = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.stopPropagation(); e.preventDefault(); back(); } };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [back]);
}

export function Bar({ label, value, max = 100, tone = 'neutral', warn = false }: { label: string; value: number; max?: number; tone?: 'neutral' | 'good' | 'cold' | 'warm' | 'bad'; warn?: boolean }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`bar bar-${tone} ${warn ? 'bar-warn' : ''}`}>
      <span className="bar-label">{label}</span>
      <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      <span className="bar-num">{Math.round(value)}</span>
    </div>
  );
}

export function Button({ onClick, children, disabled, variant = 'default', title }: { onClick?: () => void; children: ReactNode; disabled?: boolean; variant?: 'default' | 'primary' | 'ghost' | 'danger'; title?: string }) {
  return (
    <button className={`btn btn-${variant}`} onClick={onClick} disabled={disabled} title={title} type="button">{children}</button>
  );
}

export function Panel({ title, children, onClose, wide = false, footer }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean; footer?: ReactNode }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.stopPropagation()}>
      <div className={`panel ${wide ? 'panel-wide' : ''}`}>
        <div className="panel-head">
          <h2>{title}</h2>
          {onClose && <button className="btn btn-ghost" onClick={onClose} type="button">Close (Esc)</button>}
        </div>
        <div className="panel-body">{children}</div>
        {footer && <div className="panel-foot">{footer}</div>}
      </div>
    </div>
  );
}
