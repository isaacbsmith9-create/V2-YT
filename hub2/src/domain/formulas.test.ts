import { describe, it, expect } from 'vitest';
import { readiness, hydrationPercent, trainingLoad, trainingLoadChange, habitConsistency, habitStreak, dailyExecution, lifeBalance } from './formulas';
import type { HubState, Habit } from './types';

const emptyState = (): HubState => ({
  version: 1, tasks: [], events: [], habits: [], habitLogs: [], dailyLogs: [], sessions: [],
  settings: { hydrationTargetMl: 3000, sleepTargetHours: 8 },
});

describe('readiness', () => {
  it('returns null with no log', () => {
    const m = readiness(undefined, 8);
    expect(m.value).toBeNull();
    expect(m.confidence).toBe(0);
  });
  it('scores a perfect day at 100', () => {
    const m = readiness({ date: '2026-01-01', sleepHours: 8, energy: 5, soreness: 1, fatigue: 1, hydrationMl: null, proteinG: null }, 8);
    expect(m.value).toBe(100);
    expect(m.confidence).toBe(1);
  });
  it('re-weights over present inputs instead of treating missing as zero', () => {
    const m = readiness({ date: '2026-01-01', sleepHours: null, energy: 5, soreness: null, fatigue: null, hydrationMl: null, proteinG: null }, 8);
    expect(m.value).toBe(100);
    expect(m.confidence).toBe(0.25);
    expect(m.missing).toEqual(['soreness', 'fatigue', 'sleep']);
  });
  it('inverts soreness and fatigue', () => {
    const m = readiness({ date: '2026-01-01', sleepHours: 8, energy: 1, soreness: 5, fatigue: 5, hydrationMl: null, proteinG: null }, 8);
    expect(m.value).toBe(25); // only sleep contributes 100 / 4 components averaged with zeros
  });
});

describe('hydration', () => {
  it('computes percent of target', () => {
    expect(hydrationPercent({ date: 'x', sleepHours: null, energy: null, soreness: null, fatigue: null, hydrationMl: 1500, proteinG: null }, 3000).value).toBe(50);
  });
});

describe('training load', () => {
  const sessions = [
    { id: '1', date: '2026-03-10', type: 'shooting' as const, minutes: 60, rpe: 6 },
    { id: '2', date: '2026-03-05', type: 'game' as const, minutes: 90, rpe: 8 },
    { id: '3', date: '2026-03-01', type: 'skill' as const, minutes: 60, rpe: 5 },
  ];
  it('sums minutes x RPE inside the window only', () => {
    expect(trainingLoad(sessions, '2026-03-10', 7).value).toBe(360 + 720);
  });
  it('reports change against the prior window', () => {
    // current window Mar 4-10 = 1080; prior window Feb 25 - Mar 3 = 300: +260%
    expect(trainingLoadChange(sessions, '2026-03-10', 7)).toBe(260);
  });
});

describe('habits', () => {
  const habit: Habit = { id: 'h', name: 'Shoot 100', group: 'Training', frequency: 'daily', createdAt: '2026-03-01' };
  it('counts a streak and does not break it on an open today', () => {
    const logs = [{ habitId: 'h', date: '2026-03-03' }, { habitId: 'h', date: '2026-03-04' }, { habitId: 'h', date: '2026-03-05' }];
    expect(habitStreak(habit, logs, '2026-03-06')).toBe(3);
  });
  it('breaks the streak after a missed day', () => {
    const logs = [{ habitId: 'h', date: '2026-03-03' }, { habitId: 'h', date: '2026-03-05' }];
    expect(habitStreak(habit, logs, '2026-03-05')).toBe(1);
  });
  it('computes consistency over applicable days', () => {
    const logs = [{ habitId: 'h', date: '2026-03-01' }, { habitId: 'h', date: '2026-03-02' }];
    // Mar 1..Mar 4 = 4 applicable days, 2 done
    expect(habitConsistency(habit, logs, '2026-03-04', 4).value).toBe(50);
  });
  it('excludes weekend days for weekday habits', () => {
    const wk: Habit = { ...habit, id: 'w', frequency: 'weekdays' };
    // 2026-03-07 is a Saturday; window Mar 6 (Fri) .. Mar 8 (Sun) has 1 applicable day
    expect(habitConsistency(wk, [{ habitId: 'w', date: '2026-03-06' }], '2026-03-08', 3).value).toBe(100);
  });
});

describe('daily execution', () => {
  it('is null when nothing is scheduled', () => {
    expect(dailyExecution([], [], [], '2026-03-10').value).toBeNull();
  });
  it('mixes tasks and habits', () => {
    const tasks = [
      { id: 't1', title: 'a', due: '2026-03-10', priority: 1 as const, category: 'productivity' as const, done: true, doneOn: '2026-03-10', createdAt: '' },
      { id: 't2', title: 'b', due: '2026-03-10', priority: 1 as const, category: 'productivity' as const, done: false, doneOn: null, createdAt: '' },
    ];
    const habits = [{ id: 'h', name: 'x', group: 'Morning', frequency: 'daily' as const, createdAt: '2026-03-01' }];
    expect(dailyExecution(tasks, habits, [{ habitId: 'h', date: '2026-03-10' }], '2026-03-10').value).toBe(67);
  });
});

describe('life balance', () => {
  it('excludes untracked categories from the average', () => {
    const s = emptyState();
    s.sessions = [{ id: '1', date: '2026-03-10', type: 'shooting', minutes: 60, rpe: 5 }];
    const r = lifeBalance(s, '2026-03-10', 7);
    expect(r.byCategory.basketball).toBe(14); // 1 of 7 days
    expect(r.byCategory.physical).toBeUndefined();
    expect(r.overall.value).toBe(14);
    expect(r.attention).toEqual(['basketball']);
  });
  it('returns null when nothing is tracked', () => {
    expect(lifeBalance(emptyState(), '2026-03-10').overall.value).toBeNull();
  });
});
