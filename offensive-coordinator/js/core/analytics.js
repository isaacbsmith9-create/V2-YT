// Offensive analytics. Computes metrics ONLY from runs the user has entered.
// Nothing here is simulated, and simulated play results are never stored as statistics.
import { store } from './store.js';

// Sum entered runs for each play id. Returns { [playId]: metrics }.
export function offensiveEfficiency(playIds = null) {
  const runs = store.all('analyticsRuns').filter((r) => r.playId && (!playIds || playIds.includes(r.playId)));
  const acc = {};
  for (const r of runs) {
    const a = (acc[r.playId] ||= { possessions: 0, points: 0, fga: 0, fgm: 0, fg3a: 0, fg3m: 0, tov: 0, ast: 0, runs: 0 });
    a.runs += 1;
    for (const k of ['possessions', 'points', 'fga', 'fgm', 'fg3a', 'fg3m', 'tov', 'ast']) a[k] += Number(r[k] || 0);
  }
  const out = {};
  for (const [id, a] of Object.entries(acc)) out[id] = derive(a);
  return out;
}

// Group runs by an arbitrary key (e.g. system, lineup).
export function groupedEfficiency(keyFn) {
  const runs = store.all('analyticsRuns');
  const acc = {};
  for (const r of runs) {
    const k = keyFn(r);
    if (!k) continue;
    const a = (acc[k] ||= { possessions: 0, points: 0, fga: 0, fgm: 0, fg3a: 0, fg3m: 0, tov: 0, ast: 0, runs: 0 });
    a.runs += 1;
    for (const f of ['possessions', 'points', 'fga', 'fgm', 'fg3a', 'fg3m', 'tov', 'ast']) a[f] += Number(r[f] || 0);
  }
  return Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, derive(a)]));
}

export function derive(a) {
  const safe = (n, d) => (d > 0 ? n / d : null);
  return {
    ...a,
    ppp: safe(a.points, a.possessions),
    efg: safe(a.fgm + 0.5 * a.fg3m, a.fga),
    tovPct: safe(a.tov, a.possessions),
    threeRate: safe(a.fg3a, a.fga),
    astPct: safe(a.ast, a.fgm),
    fgPct: safe(a.fgm, a.fga),
  };
}

export const fmtPct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
export const fmtNum = (v, d = 2) => (v == null ? '—' : v.toFixed(d));
