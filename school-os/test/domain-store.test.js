'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tempApp } = require('./helpers');
const I = require('../src/intelligence');
const { createApp } = require('../server');

test('classes and assignments persist across restarts', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Chemistry', teacher: 'Ms. Lee', targetGrade: 92 });
  const a = app.domain.createAssignment({ classId: cls.id, title: 'Lab report', dueDate: '2026-12-30', importance: 5 });
  assert.ok(fs.existsSync(path.join(app.dataDir, 'school-os.json')));

  const again = createApp({ dataDir: app.dataDir, clock: () => new Date('2026-12-27T15:00:00Z') });
  const reloaded = again.domain.listAssignments();
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].id, a.id);
  assert.equal(reloaded[0].className, 'Chemistry');
  assert.equal(again.store.state.classes[0].targetGrade, 92);
});

test('validation rejects bad input with field-level errors', () => {
  const app = tempApp();
  assert.throws(() => app.domain.createClass({ name: '   ' }), (e) => e.status === 400 && e.fields.name === 'required');
  const cls = app.domain.createClass({ name: 'History' });
  assert.throws(() => app.domain.createClass({ name: 'history' }), (e) => e.fields.name === 'duplicate');
  assert.throws(
    () => app.domain.createAssignment({ classId: cls.id, title: 'X', dueDate: '2026-02-30' }),
    (e) => e.fields.dueDate === 'invalid'
  );
  assert.throws(
    () => app.domain.createAssignment({ classId: cls.id, title: 'X', assignedDate: '2026-12-10', dueDate: '2026-12-01' }),
    (e) => /before the assigned date/.test(e.message)
  );
  assert.throws(
    () => app.domain.createAssignment({ classId: cls.id, title: 'X', difficulty: 9 }),
    (e) => e.fields.difficulty === 'invalid'
  );
});

test('completion is only recorded when set explicitly; overdue is derived', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'English' });
  const a = app.domain.createAssignment({ classId: cls.id, title: 'Essay', dueDate: '2026-12-20' });
  assert.equal(a.status, 'notStarted');
  assert.equal(a.completedAt, null);
  const listed = app.domain.listAssignments();
  assert.equal(listed[0].effectiveStatus, 'overdue', 'past due and open is overdue');
  app.domain.setStatus(a.id, 'submitted');
  const done = app.domain.byId('assignments', a.id, 'Assignment');
  assert.equal(done.status, 'submitted');
  assert.ok(done.completedAt, 'completion timestamp recorded when explicitly set');
  const hist = app.store.state.history.filter((h) => h.entity === 'assignment' && h.action === 'status');
  assert.equal(hist.length, 1);
  assert.equal(hist[0].details.to, 'submitted');
});

test('grade corrections keep before and after values in history', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Bio' });
  const { record } = app.domain.createGrade({ classId: cls.id, name: 'Quiz', earned: 7, possible: 10 });
  app.domain.updateGrade(record.id, { earned: 8 });
  const h = app.store.state.history.find((x) => x.action === 'corrected');
  assert.deepEqual(h.details.before, { earned: 7 });
  assert.deepEqual(h.details.after, { earned: 8 });
});

test('deleting an assignment keeps a snapshot in history', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Art' });
  const a = app.domain.createAssignment({ classId: cls.id, title: 'Sketch' });
  app.domain.deleteAssignment(a.id);
  assert.equal(app.domain.listAssignments().length, 0);
  const h = app.store.state.history.find((x) => x.action === 'deleted');
  assert.equal(h.details.snapshot.title, 'Sketch');
});

test('documents are stored, deduplicated by hash, and soft-deleted', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Gov' });
  const buf = Buffer.from('%PDF-1.4 fake study guide');
  const first = app.domain.addDocument({ originalName: 'Study Guide.pdf', buffer: buf, classId: cls.id, category: 'Study guide' });
  assert.equal(first.duplicate, false);
  assert.ok(fs.existsSync(path.join(app.store.uploadDir, first.record.storedName)));
  const again = app.domain.addDocument({ originalName: 'copy.pdf', buffer: buf });
  assert.equal(again.duplicate, true);
  assert.equal(app.domain.listDocuments().length, 1);
  assert.throws(() => app.domain.addDocument({ originalName: 'x.exe', buffer: Buffer.from('a') }), (e) => e.status === 400);
  app.domain.deleteDocument(first.record.id);
  assert.equal(app.domain.listDocuments().length, 0);
  assert.ok(fs.existsSync(path.join(app.store.uploadDir, first.record.storedName)), 'file kept on disk');
});

test('a corrupt database is never overwritten', () => {
  const app = tempApp();
  fs.writeFileSync(path.join(app.dataDir, 'school-os.json'), '{not json');
  assert.throws(() => createApp({ dataDir: app.dataDir }), /unreadable.*Nothing was overwritten/s);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'school-os.json'), 'utf8'), '{not json');
});

test('backups are written and pruned', () => {
  const app = tempApp();
  app.store.backupKeep = 2;
  for (let i = 0; i < 4; i++) {
    app.clockDate.value = new Date(Date.UTC(2026, 11, 27, 15, i));
    app.domain.createClass({ name: `Class ${i}` });
    app.store.maybeBackup(true);
  }
  assert.equal(app.store.listBackups().length, 2);
});

test('priorities: importance and effort can outrank a closer, trivial deadline', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Physics' });
  const trivial = app.domain.createAssignment({ classId: cls.id, title: 'Read ch. 3', dueDate: '2026-12-28', importance: 1, difficulty: 1, estimatedMinutes: 10 });
  const big = app.domain.createAssignment({ classId: cls.id, title: 'Final project', dueDate: '2027-01-03', importance: 5, difficulty: 5, estimatedMinutes: 240 });
  const p = I.prioritize(app.store.state, '2026-12-27');
  assert.equal(p[0].id, big.id, 'high importance and effort outrank the closest trivial item');
  assert.equal(p[1].id, trivial.id);
  assert.ok(p[0].reasons.some((r) => /importance/.test(r)));
  assert.ok(p[0].reasons.some((r) => /effort/i.test(r)));
});

test('priorities: work that blocks other work gets a dependency reason', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Algebra' });
  const base = app.domain.createAssignment({ classId: cls.id, title: 'Unit test prep', dueDate: '2027-01-05', importance: 2 });
  app.domain.createAssignment({ classId: cls.id, title: 'Unit test', dueDate: '2027-01-06', importance: 2, dependsOn: [base.id] });
  const p = I.prioritize(app.store.state, '2026-12-27');
  const entry = p.find((x) => x.id === base.id);
  assert.ok(entry.reasons.some((r) => /depends on it/.test(r)));
});

test('alerts flag overdue work and missing weights without inventing data', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'World' });
  app.domain.createAssignment({ classId: cls.id, title: 'Map', dueDate: '2026-12-22', importance: 4 });
  app.domain.createCategory({ classId: cls.id, name: 'Tests', weight: 50 });
  app.domain.createGrade({ classId: cls.id, name: 'Q1', earned: 8, possible: 10 });
  const alerts = I.buildAlerts(app.store.state, '2026-12-27');
  const overdue = alerts.find((a) => a.code === 'overdue');
  assert.equal(overdue.severity, 'critical');
  assert.ok(alerts.find((a) => a.code === 'unweighted-grade'));
});

test('analytics report on-time rate from real completion dates only', () => {
  const app = tempApp();
  const cls = app.domain.createClass({ name: 'Music' });
  const a = app.domain.createAssignment({ classId: cls.id, title: 'Scales', dueDate: '2026-12-20' });
  app.domain.setStatus(a.id, 'completed');
  // completedAt is "now" (Dec 27), after the Dec 20 due date, so it is late
  const an = I.analytics(app.store.state, '2026-12-27');
  assert.equal(an.onTimeRate, 0);
  assert.equal(an.totals.completed, 1);
  assert.equal(an.studyTime.available, false);
});
