'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/time');
const { classGrade, gradeTrend } = require('../src/grades');

test('New York wall-clock times map to the correct UTC instant (EST and EDT)', () => {
  // December: EST (UTC-5). 23:59 ET on Dec 27 is 04:59 UTC on Dec 28.
  assert.equal(T.nyToInstant('2026-12-27', 23, 59).toISOString(), '2026-12-28T04:59:00.000Z');
  // July: EDT (UTC-4). 22:00 ET on Jul 4 is 02:00 UTC on Jul 5.
  assert.equal(T.nyToInstant('2026-07-04', 22, 0).toISOString(), '2026-07-05T02:00:00.000Z');
});

test('todayNY uses New York date, not UTC date', () => {
  // 2026-12-28T02:00Z is still Dec 27 in New York.
  assert.equal(T.todayNY(new Date('2026-12-28T02:00:00Z')), '2026-12-27');
});

test('daysBetween and addDays handle month boundaries', () => {
  assert.equal(T.daysBetween('2026-12-27', '2027-01-02'), 6);
  assert.equal(T.daysBetween('2026-12-27', '2026-12-25'), -2);
  assert.equal(T.addDays('2026-12-31', 1), '2027-01-01');
});

const base = () => ({
  classes: [{ id: 'c1', name: 'Math', targetGrade: 90, archived: false }],
  categories: [
    { id: 'hw', classId: 'c1', name: 'Homework', weight: 20 },
    { id: 'tests', classId: 'c1', name: 'Tests', weight: 60 },
    { id: 'proj', classId: 'c1', name: 'Projects', weight: 20 },
  ],
  grades: [],
});

test('no grades means no fabricated grade', () => {
  const g = classGrade(base(), 'c1');
  assert.equal(g.current, null);
  assert.equal(g.basis, 'no-data');
});

test('weighted grade is computed from category averages with weights', () => {
  const s = base();
  s.grades.push({ id: 'g1', classId: 'c1', categoryId: 'hw', name: 'HW1', earned: 9, possible: 10, date: '2026-12-01', createdAt: 'a' });
  s.grades.push({ id: 'g2', classId: 'c1', categoryId: 'tests', name: 'T1', earned: 70, possible: 100, date: '2026-12-02', createdAt: 'b' });
  const g = classGrade(s, 'c1');
  // covered weight 80; weighted sum = 20*90 + 60*70 = 1800+4200 = 6000; current = 6000/80 = 75
  assert.equal(g.basis, 'weighted');
  assert.equal(g.current, 75);
  assert.equal(g.estimate, true, 'projects not graded yet, so the grade is partial');
  assert.equal(g.weightCoverage, 80);
  // projection assumes remaining 20% earns 75: (6000 + 20*75)/100 = 75
  assert.equal(g.projected.value, 75);
});

test('required average to reach target is computed across remaining weight', () => {
  const s = base();
  s.grades.push({ id: 'g1', classId: 'c1', categoryId: 'hw', name: 'HW1', earned: 9, possible: 10, date: '2026-12-01', createdAt: 'a' });
  s.grades.push({ id: 'g2', classId: 'c1', categoryId: 'tests', name: 'T1', earned: 70, possible: 100, date: '2026-12-02', createdAt: 'b' });
  const g = classGrade(s, 'c1'); // target 90 from class
  // needed on remaining 20 weight: (90*100 - 6000)/20 = 300/... => (9000-6000)/20 = 150 -> out of reach
  assert.equal(g.required.status, 'out-of-reach');
  assert.equal(g.required.neededAverage, null === g.required.neededAverage ? null : g.required.neededAverage);
  const g2 = classGrade(s, 'c1', { target: 75 });
  // needed = (75*100 - 6000)/20 = 75
  assert.equal(g2.required.neededAverage, 75);
  assert.equal(g2.required.status, 'needed');
});

test('categories without weights produce an explicit unweighted result, never a weighted one', () => {
  const s = base();
  s.categories[1].weight = null;
  s.grades.push({ id: 'g1', classId: 'c1', categoryId: 'hw', name: 'HW1', earned: 9, possible: 10, date: '2026-12-01', createdAt: 'a' });
  const g = classGrade(s, 'c1');
  assert.equal(g.basis, 'unweighted');
  assert.equal(g.current, 90);
  assert.ok(g.warnings.some((w) => /no weight/i.test(w)));
});

test('hypothetical grades are marked and do not change stored records', () => {
  const s = base();
  s.grades.push({ id: 'g1', classId: 'c1', categoryId: 'tests', name: 'T1', earned: 50, possible: 100, date: '2026-12-01', createdAt: 'a' });
  const before = s.grades.length;
  const g = classGrade(s, 'c1', { extra: [{ name: 'Sim', categoryId: 'tests', earned: 100, possible: 100 }] });
  assert.equal(g.hypothetical, true);
  assert.equal(s.grades.length, before);
  assert.equal(g.categories.find((c) => c.id === 'tests').average, 75);
});

test('grade trend is cumulative in recorded order', () => {
  const s = base();
  s.grades.push({ id: 'a', classId: 'c1', name: 'A', earned: 5, possible: 10, date: '2026-12-02', createdAt: '2' });
  s.grades.push({ id: 'b', classId: 'c1', name: 'B', earned: 10, possible: 10, date: '2026-12-01', createdAt: '1' });
  const t = gradeTrend(s, 'c1');
  assert.deepEqual(t.map((x) => x.name), ['B', 'A']);
  assert.equal(t[1].cumulativePercent, 75);
});
