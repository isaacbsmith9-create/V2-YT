// Central formula engine. Every metric returns a Metric with its value,
// the provenance label, and data completeness. Missing inputs lower
// confidence and are re-weighted; they never silently score as zero.
import type { DailyLog, HubState, Habit, HabitLog, LifeCategory, Task, TrainingSession } from './types';
import { LIFE_CATEGORIES } from './types';
import { addDays, daysBetween } from './dates';

export interface Metric {
  value: number | null;       // null = not enough data to compute
  confidence: number;         // 0..1 share of inputs present
  label: 'measured' | 'manual' | 'calculated' | 'estimated';
  missing: string[];          // names of absent inputs
}

const none = (missing: string[], label: Metric['label'] = 'calculated'): Metric =>
  ({ value: null, confidence: 0, label, missing });

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));

/**
 * Readiness (0-100), manually logged.
 * Components, each 0-100, equal weight:
 *   energy   (1..5 -> 0..100)
 *   soreness (5 = worst -> inverted)
 *   fatigue  (5 = worst -> inverted)
 *   sleep    (hours / target, capped at 100)
 */
export function readiness(log: DailyLog | undefined, sleepTarget: number): Metric {
  if (!log) return none(['energy', 'soreness', 'fatigue', 'sleep'], 'manual');
  const parts: number[] = [];
  const missing: string[] = [];
  if (log.energy != null) parts.push(((clamp(log.energy, 1, 5) - 1) / 4) * 100); else missing.push('energy');
  if (log.soreness != null) parts.push(((5 - clamp(log.soreness, 1, 5)) / 4) * 100); else missing.push('soreness');
  if (log.fatigue != null) parts.push(((5 - clamp(log.fatigue, 1, 5)) / 4) * 100); else missing.push('fatigue');
  if (log.sleepHours != null && sleepTarget > 0) parts.push(clamp((log.sleepHours / sleepTarget) * 100)); else missing.push('sleep');
  if (parts.length === 0) return none(missing, 'manual');
  const value = parts.reduce((a, b) => a + b, 0) / parts.length;
  return { value: Math.round(value), confidence: parts.length / 4, label: 'manual', missing };
}

/** Hydration as percent of target (uncapped ratio * 100, shown capped by UI). */
export function hydrationPercent(log: DailyLog | undefined, targetMl: number): Metric {
  if (!log || log.hydrationMl == null || targetMl <= 0) return none(['hydration'], 'manual');
  return { value: Math.round((log.hydrationMl / targetMl) * 100), confidence: 1, label: 'manual', missing: [] };
}

/** Training load = sum of minutes x RPE over a window ending on `endKey` (inclusive). */
export function trainingLoad(sessions: TrainingSession[], endKey: string, days = 7): Metric {
  if (sessions.length === 0) return none(['sessions']);
  const startKey = addDays(endKey, -(days - 1));
  const load = sessions
    .filter((s) => s.date >= startKey && s.date <= endKey)
    .reduce((sum, s) => sum + s.minutes * s.rpe, 0);
  return { value: Math.round(load), confidence: 1, label: 'calculated', missing: [] };
}

/** Percent change of training load versus the previous equal window. */
export function trainingLoadChange(sessions: TrainingSession[], endKey: string, days = 7): number | null {
  const current = trainingLoad(sessions, endKey, days).value ?? 0;
  const prior = trainingLoad(sessions, addDays(endKey, -days), days).value ?? 0;
  if (prior === 0) return current === 0 ? 0 : null;
  return Math.round(((current - prior) / prior) * 100);
}

/** Does a habit apply on this date? */
export function habitApplies(habit: Habit, dateKeyValue: string): boolean {
  if (dateKeyValue < habit.createdAt) return false;
  if (habit.frequency === 'weekdays') {
    const dow = new Date(dateKeyValue + 'T00:00:00').getDay();
    return dow >= 1 && dow <= 5;
  }
  return true;
}

/**
 * Daily execution (0-100) for one day: completed tasks due that day plus
 * completed applicable habits, over all of them. Null when nothing was scheduled.
 */
export function dailyExecution(tasks: Task[], habits: Habit[], habitLogs: HabitLog[], dateKeyValue: string): Metric {
  const dueTasks = tasks.filter((t) => t.due === dateKeyValue);
  const doneTasks = dueTasks.filter((t) => t.done).length;
  const applicable = habits.filter((h) => habitApplies(h, dateKeyValue));
  const doneSet = new Set(habitLogs.filter((l) => l.date === dateKeyValue).map((l) => l.habitId));
  const doneHabits = applicable.filter((h) => doneSet.has(h.id)).length;
  const total = dueTasks.length + applicable.length;
  if (total === 0) return none(['tasks', 'habits']);
  const missing = [...(dueTasks.length ? [] : ['tasks']), ...(applicable.length ? [] : ['habits'])];
  return {
    value: Math.round(((doneTasks + doneHabits) / total) * 100),
    confidence: missing.length ? 0.5 : 1,
    label: 'calculated',
    missing,
  };
}

/** Habit consistency (0-100) over the last `days` applicable days ending at endKey. */
export function habitConsistency(habit: Habit, habitLogs: HabitLog[], endKey: string, days = 28): Metric {
  const startKey = addDays(endKey, -(days - 1));
  const from = habit.createdAt > startKey ? habit.createdAt : startKey;
  const logged = new Set(habitLogs.filter((l) => l.habitId === habit.id).map((l) => l.date));
  let eligible = 0;
  let hit = 0;
  for (let i = daysBetween(from, endKey); i >= 0; i--) {
    const k = addDays(endKey, -i);
    if (!habitApplies(habit, k)) continue;
    eligible++;
    if (logged.has(k)) hit++;
  }
  if (eligible === 0) return none(['days'], 'calculated');
  return { value: Math.round((hit / eligible) * 100), confidence: 1, label: 'calculated', missing: [] };
}

/** Current streak: consecutive applicable days done, ending today or yesterday. */
export function habitStreak(habit: Habit, habitLogs: HabitLog[], todayKey: string): number {
  const logged = new Set(habitLogs.filter((l) => l.habitId === habit.id).map((l) => l.date));
  let streak = 0;
  let k = todayKey;
  // An unfinished today does not break the streak.
  if (habitApplies(habit, k) && !logged.has(k)) k = addDays(k, -1);
  for (let guard = 0; guard < 3650; guard++) {
    if (k < habit.createdAt) break;
    if (habitApplies(habit, k)) {
      if (!logged.has(k)) break;
      streak++;
    }
    k = addDays(k, -1);
  }
  return streak;
}

/**
 * Life balance (0-100). For each category, share of the last 7 days that had
 * any activity. Categories with zero records in the window are EXCLUDED, so
 * untracked areas never drag the score down.
 */
export interface BalanceResult { overall: Metric; byCategory: Partial<Record<LifeCategory, number>>; attention: LifeCategory[] }

export function lifeBalance(state: HubState, endKey: string, days = 7): BalanceResult {
  const startKey = addDays(endKey, -(days - 1));
  const activeDays: Record<LifeCategory, Set<string>> = Object.fromEntries(
    LIFE_CATEGORIES.map((c) => [c, new Set<string>()]),
  ) as Record<LifeCategory, Set<string>>;
  const inWindow = (k: string) => k >= startKey && k <= endKey;
  const mark = (c: LifeCategory, k: string) => { if (inWindow(k)) activeDays[c].add(k); };

  for (const t of state.tasks) if (t.done && t.doneOn) mark(t.category, t.doneOn);
  for (const e of state.events) mark(e.category, e.date);
  for (const s of state.sessions) mark('basketball', s.date);
  for (const d of state.dailyLogs) {
    const any = [d.sleepHours, d.energy, d.soreness, d.fatigue, d.hydrationMl, d.proteinG].some((v) => v != null);
    if (any) { mark('physical', d.date); mark('recovery', d.date); }
  }
  for (const l of state.habitLogs) {
    const h = state.habits.find((x) => x.id === l.habitId);
    if (h) mark(h.group.toLowerCase().includes('study') ? 'academics' : 'personal', l.date);
  }

  const byCategory: Partial<Record<LifeCategory, number>> = {};
  for (const c of LIFE_CATEGORIES) {
    if (activeDays[c].size === 0) continue; // untracked: not scored
    byCategory[c] = Math.round((activeDays[c].size / days) * 100);
  }
  const scored = Object.values(byCategory) as number[];
  const overall: Metric = scored.length === 0
    ? none(['any tracked category'], 'calculated')
    : {
        value: Math.round(scored.reduce((a, b) => a + b, 0) / scored.length),
        confidence: scored.length / LIFE_CATEGORIES.length,
        label: 'calculated',
        missing: LIFE_CATEGORIES.filter((c) => byCategory[c] == null),
      };
  const attention = (Object.keys(byCategory) as LifeCategory[])
    .filter((c) => (byCategory[c] ?? 100) < 50)
    .sort((a, b) => (byCategory[a] ?? 0) - (byCategory[b] ?? 0));
  return { overall, byCategory, attention };
}
