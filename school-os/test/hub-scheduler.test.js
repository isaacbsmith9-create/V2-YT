'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tempApp } = require('./helpers');
const { buildPayload, SCHEMA } = require('../src/hub');

function okFetch(log) {
  return async (url, init) => {
    log.push({ url, init });
    return { ok: true, status: 200 };
  };
}

function seed(app) {
  const cls = app.domain.createClass({ name: 'Calc', targetGrade: 90 });
  app.domain.createCategory({ classId: cls.id, name: 'Tests', weight: 100 });
  app.domain.createAssignment({ classId: cls.id, title: 'Worksheet', dueDate: '2026-12-27', importance: 4, estimatedMinutes: 45 });
  app.domain.createAssessment({ classId: cls.id, title: 'Unit 4 test', kind: 'test', date: '2027-01-02' });
  return cls;
}

test('payload follows the documented contract with all required sections', () => {
  const app = tempApp();
  seed(app);
  const p = buildPayload(app.store.state, 'morning', app.store.now(), {});
  assert.equal(p.schema, SCHEMA);
  assert.equal(p.reportType, 'morning');
  assert.equal(p.scheduledFor, '6:00 AM ET');
  assert.equal(p.reportId, 'morning-2026-12-27');
  for (const k of ['academicStatus', 'assignmentSummary', 'upcomingDeadlines', 'gradeChanges', 'priorityTasks', 'workloadEstimate', 'recommendedActions', 'alerts', 'dataFreshness', 'syncStatus', 'todaySchedule']) {
    assert.ok(k in p, `missing ${k}`);
  }
  assert.equal(p.todaySchedule.dueToday.length, 1);
  assert.equal(p.dataFreshness.staleSinceLastSync, true, 'changes exist that Hub has not received');
  assert.ok(p.dataFreshness.unavailable.some((u) => /grades/.test(u)), 'missing grades are reported as unavailable');
});

test('report types carry their own sections', () => {
  const app = tempApp();
  seed(app);
  const now = app.store.now();
  assert.ok('eveningStudyPriorities' in buildPayload(app.store.state, 'afternoon', now, {}));
  assert.ok('completedToday' in buildPayload(app.store.state, 'closing', now, {}));
  assert.ok(!('todaySchedule' in buildPayload(app.store.state, 'midday', now, {})));
});

test('without HUB_ENDPOINT nothing is claimed as delivered', async () => {
  const app = tempApp({ config: { endpoint: null, token: null } });
  seed(app);
  app.clockDate.value = new Date('2026-12-27T06:10:00-05:00');
  await app.scheduler.tick(app.store.now());
  const entry = app.store.state.syncs[0];
  assert.equal(entry.status, 'not_configured');
  assert.equal(app.store.state.hub.lastSuccessAt, null);
});

test('successful delivery sends the idempotency key and records success', async () => {
  const log = [];
  const app = tempApp({ config: { endpoint: 'https://hub.example/api/school', token: 'tok' }, fetchImpl: okFetch(log) });
  seed(app);
  const entry = await require('../src/hub').sendReport(app.store, app.scheduler.config, 'midday', { fetchImpl: okFetch(log) });
  assert.equal(entry.status, 'success');
  assert.equal(log[0].init.headers['idempotency-key'], 'midday-2026-12-27');
  assert.equal(log[0].init.headers.authorization, 'Bearer tok');
  assert.ok(app.store.state.hub.lastSuccessAt);
  assert.ok(app.store.state.hub.lastSuccessByType.midday);
});

test('server errors are retried, then recover', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return calls < 3 ? { ok: false, status: 503 } : { ok: true, status: 200 };
  };
  const app = tempApp({ config: { endpoint: 'https://hub.example/x', token: null }, fetchImpl, retryDelaysMs: [0, 0] });
  seed(app);
  const entry = await require('../src/hub').sendReport(app.store, app.scheduler.config, 'morning', { fetchImpl, retryDelaysMs: [0, 0] });
  assert.equal(entry.status, 'success');
  assert.equal(entry.attempts, 3);
});

test('client rejections (4xx) are not retried', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: false, status: 401 };
  };
  const app = tempApp({ config: { endpoint: 'https://hub.example/x', token: null } });
  seed(app);
  const entry = await require('../src/hub').sendReport(app.store, app.scheduler.config, 'morning', { fetchImpl, retryDelaysMs: [0, 0] });
  assert.equal(entry.status, 'rejected');
  assert.equal(calls, 1);
  assert.equal(entry.nextRetryAt, null);
});

test('failed delivery is queued and retried by the scheduler, then succeeds', async () => {
  let fail = true;
  const fetchImpl = async () => (fail ? { ok: false, status: 500 } : { ok: true, status: 200 });
  const app = tempApp({ config: { endpoint: 'https://hub.example/x', token: null }, fetchImpl, retryDelaysMs: [0] });
  seed(app);
  // Tick at 12:05 ET sends midday, which fails after its in-run retry
  app.clockDate.value = new Date('2026-12-27T12:05:00-05:00');
  await app.scheduler.tick(app.store.now());
  const failed = app.store.state.syncs.find((s) => s.reportType === 'midday');
  assert.equal(failed.status, 'failed');
  assert.ok(failed.nextRetryAt);

  // Before the retry time: no new attempt
  fail = false;
  app.clockDate.value = new Date('2026-12-27T12:08:00-05:00');
  await app.scheduler.tick(app.store.now());
  assert.equal(app.store.state.syncs.filter((s) => s.reportType === 'midday').length, 1);

  // After the retry time: retried and succeeds
  app.clockDate.value = new Date('2026-12-27T12:20:00-05:00');
  await app.scheduler.tick(app.store.now());
  const midday = app.store.state.syncs.filter((s) => s.reportType === 'midday');
  assert.equal(midday.length, 2);
  assert.equal(midday[1].status, 'success');
  assert.equal(midday[1].retryOf, failed.id);
  assert.equal(midday[1].reportId, 'midday-2026-12-27', 'retry keeps the same idempotency key');
});

test('scheduler sends each of the four reports once per day at its New York time', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body).reportType);
    return { ok: true, status: 200 };
  };
  const app = tempApp({ config: { endpoint: 'https://hub.example/x', token: null }, fetchImpl });
  seed(app);
  const at = (t) => new Date(`2026-12-27T${t}-05:00`);
  await app.scheduler.tick(at('05:59'));
  assert.deepEqual(sent, []);
  await app.scheduler.tick(at('06:00'));
  await app.scheduler.tick(at('06:30'));
  await app.scheduler.tick(at('12:00'));
  await app.scheduler.tick(at('16:01'));
  await app.scheduler.tick(at('22:00'));
  await app.scheduler.tick(at('23:00'));
  assert.deepEqual(sent, ['morning', 'midday', 'afternoon', 'closing']);
});

test('a slot missed by more than the late window is recorded as missed, not sent late', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body).reportType);
    return { ok: true, status: 200 };
  };
  const app = tempApp({ config: { endpoint: 'https://hub.example/x', token: null }, fetchImpl, lateWindowMin: 120 });
  seed(app);
  // Server starts at 15:00 ET: morning (6:00) and midday (12:00) are more than 120 minutes late.
  await app.scheduler.tick(new Date('2026-12-27T15:00:00-05:00'));
  assert.equal(app.store.state.runs['2026-12-27:morning'].status, 'missed');
  assert.equal(app.store.state.runs['2026-12-27:midday'].status, 'missed');
  assert.deepEqual(sent, [], 'afternoon is not due until 16:00');
  await app.scheduler.tick(new Date('2026-12-27T16:10:00-05:00'));
  assert.deepEqual(sent, ['afternoon'], 'afternoon is sent 10 minutes late, within the window');
});

test('nextRuns reports the next New York time for each slot', () => {
  const app = tempApp({ start: new Date('2026-12-27T15:00:00-05:00') });
  const next = app.scheduler.nextRuns(app.store.now());
  const byType = Object.fromEntries(next.map((n) => [n.type, n.at]));
  // 15:00 ET on Dec 27: morning (6 AM) has passed, so tomorrow; afternoon (4 PM) and closing (10 PM) are still today.
  assert.equal(byType.morning, '2026-12-28T11:00:00.000Z');
  assert.equal(byType.midday, '2026-12-28T17:00:00.000Z');
  assert.equal(byType.afternoon, '2026-12-27T21:00:00.000Z');
  assert.equal(byType.closing, '2026-12-28T03:00:00.000Z');
});
