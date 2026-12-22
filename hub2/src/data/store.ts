// Local-first repository. State lives in localStorage (device-only for now).
// All writes go through these actions so the store stays the single source of truth.
import { useSyncExternalStore } from 'react';
import type { HubState, Task, CalendarEvent, Habit, HabitLog, DailyLog, TrainingSession, LifeCategory, Priority, SessionType, HabitFrequency } from '../domain/types';
import { dateKey } from '../domain/dates';

const KEY = 'hub2.state.v1';

const empty = (): HubState => ({
  version: 1, tasks: [], events: [], habits: [], habitLogs: [], dailyLogs: [], sessions: [],
  settings: { hydrationTargetMl: 3000, sleepTargetHours: 8 },
});

function load(): HubState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as Partial<HubState>;
    return { ...empty(), ...parsed, settings: { ...empty().settings, ...(parsed.settings ?? {}) } };
  } catch {
    // Corrupt or unavailable storage: start clean rather than crash. The bad value is left in place.
    return empty();
  }
}

let state: HubState = load();
const listeners = new Set<() => void>();

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
}

function commit(next: HubState) {
  state = next;
  persist();
  listeners.forEach((l) => l());
}

const newId = () =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); }
export function getState(): HubState { return state; }
export function useHub(): HubState { return useSyncExternalStore(subscribe, getState, getState); }

// ---- Tasks ----
export function addTask(input: { title: string; due: string | null; priority: Priority; category: LifeCategory }) {
  const title = input.title.trim();
  if (!title) return;
  const t: Task = { id: newId(), title, due: input.due, priority: input.priority, category: input.category, done: false, doneOn: null, createdAt: new Date().toISOString() };
  commit({ ...state, tasks: [...state.tasks, t] });
}
export function toggleTask(id: string, today = dateKey()) {
  commit({
    ...state,
    tasks: state.tasks.map((t) => (t.id === id ? { ...t, done: !t.done, doneOn: !t.done ? today : null } : t)),
  });
}
export function deleteTask(id: string) { commit({ ...state, tasks: state.tasks.filter((t) => t.id !== id) }); }

// ---- Calendar ----
export function addEvent(input: { title: string; date: string; start: string; end: string; category: LifeCategory }) {
  const title = input.title.trim();
  if (!title || input.end <= input.start) return false;
  const e: CalendarEvent = { id: newId(), ...input, title };
  commit({ ...state, events: [...state.events, e] });
  return true;
}
export function deleteEvent(id: string) { commit({ ...state, events: state.events.filter((e) => e.id !== id) }); }

// ---- Habits ----
export function addHabit(input: { name: string; group: string; frequency: HabitFrequency }, today = dateKey()) {
  const name = input.name.trim();
  if (!name) return;
  const h: Habit = { id: newId(), name, group: input.group.trim() || 'General', frequency: input.frequency, createdAt: today };
  commit({ ...state, habits: [...state.habits, h] });
}
export function deleteHabit(id: string) {
  commit({ ...state, habits: state.habits.filter((h) => h.id !== id), habitLogs: state.habitLogs.filter((l) => l.habitId !== id) });
}
export function toggleHabit(habitId: string, date: string) {
  const exists = state.habitLogs.some((l) => l.habitId === habitId && l.date === date);
  const habitLogs: HabitLog[] = exists
    ? state.habitLogs.filter((l) => !(l.habitId === habitId && l.date === date))
    : [...state.habitLogs, { habitId, date }];
  commit({ ...state, habitLogs });
}

// ---- Daily physical log (one record per day, merged on update) ----
export function upsertDailyLog(date: string, patch: Partial<Omit<DailyLog, 'date'>>) {
  const current = state.dailyLogs.find((d) => d.date === date) ?? {
    date, sleepHours: null, energy: null, soreness: null, fatigue: null, hydrationMl: null, proteinG: null,
  };
  const merged: DailyLog = { ...current, ...patch, date };
  commit({ ...state, dailyLogs: [...state.dailyLogs.filter((d) => d.date !== date), merged] });
}
export function addHydration(date: string, ml: number) {
  const current = state.dailyLogs.find((d) => d.date === date)?.hydrationMl ?? 0;
  upsertDailyLog(date, { hydrationMl: current + ml });
}

// ---- Training sessions ----
export function addSession(input: { date: string; type: SessionType; minutes: number; rpe: number }) {
  if (input.minutes <= 0) return;
  const s: TrainingSession = { id: newId(), ...input, rpe: Math.min(10, Math.max(1, input.rpe)) };
  commit({ ...state, sessions: [...state.sessions, s] });
}
export function deleteSession(id: string) { commit({ ...state, sessions: state.sessions.filter((s) => s.id !== id) }); }

export function updateSettings(patch: Partial<HubState['settings']>) {
  commit({ ...state, settings: { ...state.settings, ...patch } });
}
export function resetAll() { commit(empty()); }
