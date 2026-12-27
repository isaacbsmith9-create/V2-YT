'use strict';
// Hub integration. Four structured reports per day (America/New_York).
// Contract: school-os.hub-report.v1 (documented in README.md).
// Delivery is only reported as "success" after Hub answers 2xx.

const crypto = require('crypto');
const T = require('./time');
const I = require('./intelligence');
const { effectiveStatus } = require('./domain');

const SCHEMA = 'school-os.hub-report.v1';
const SLOTS = [
  { type: 'morning', hour: 6, time: '6:00 AM', label: 'Morning Academic Briefing' },
  { type: 'midday', hour: 12, time: '12:00 PM', label: 'Midday Academic Update' },
  { type: 'afternoon', hour: 16, time: '4:00 PM', label: 'Afternoon Academic Plan' },
  { type: 'closing', hour: 22, time: '10:00 PM', label: 'Daily Academic Closing Report' },
];
const RETRY_AFTER_MS = 10 * 60 * 1000;
const MAX_ATTEMPT_ENTRIES = 7;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (arr) => arr.reduce((s, x) => s + x, 0);

function slotFor(type) {
  const s = SLOTS.find((x) => x.type === type);
  if (!s) throw new Error(`Unknown report type "${type}"`);
  return s;
}

function brief(state, a, today) {
  const cls = state.classes.find((c) => c.id === a.classId);
  return { id: a.id, title: a.title, className: cls ? cls.name : 'Unknown class', dueDate: a.dueDate, status: effectiveStatus(a, today) };
}

function recommend(prios, alerts) {
  const out = [];
  for (const a of alerts.filter((x) => x.severity === 'critical')) out.push(`Resolve now: ${a.message}`);
  for (const p of prios.slice(0, 3)) out.push(`Work on "${p.title}" (${p.className}): ${p.reasons[0]}`);
  if (!prios.length) out.push('No open academic work is recorded. Add upcoming assignments so priorities stay current.');
  return out.slice(0, 6);
}

function buildPayload(state, reportType, now, { late = false, reportId = null, syncState = {} } = {}) {
  const slot = slotFor(reportType);
  const today = T.todayNY(now);
  const tomorrow = T.addDays(today, 1);
  const dash = I.dashboard(state, today, now);
  const active = I.activeClassIds(state);
  const open = I.openAssignments(state);
  const prios = I.prioritize(state, today);
  const names = new Map(state.classes.map((c) => [c.id, c.name]));

  const sinceIso =
    state.hub.lastSuccessByType[reportType] ||
    state.hub.lastSuccessAt ||
    new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const changed = state.history.filter(
    (h) => h.at > sinceIso && ['grade', 'assignment', 'assessment', 'class', 'category'].includes(h.entity)
  );

  const byStatus = { notStarted: 0, inProgress: 0, overdue: 0, completed: 0, submitted: 0 };
  for (const a of state.assignments) {
    if (!active.has(a.classId)) continue;
    const s = effectiveStatus(a, today);
    byStatus[s] = (byStatus[s] || 0) + 1;
  }

  const minutesWithin = (days) =>
    sum(
      open
        .filter((a) => a.dueDate && a.dueDate >= today && T.daysBetween(today, a.dueDate) <= days)
        .map((a) => a.estimatedMinutes || 0)
    );
  const unestimated = open.filter((a) => a.estimatedMinutes == null).length;
  const weekAgo = new Date(now.getTime() - 7 * 86400 * 1000).toISOString();

  const unavailable = [];
  if (!active.size) unavailable.push('classes: none recorded');
  if (!state.assignments.length) unavailable.push('assignments: none recorded');
  if (!state.grades.length) unavailable.push('grades: none recorded');
  if (unestimated) unavailable.push(`workloadEstimate: ${unestimated} open assignment(s) lack time estimates`);

  const lastOk = state.hub.lastSuccessAt;
  const payload = {
    schema: SCHEMA,
    source: 'school-os',
    reportType,
    label: slot.label,
    scheduledFor: `${slot.time} ET`,
    reportId: reportId || `${reportType}-${today}`,
    generatedAt: now.toISOString(),
    timezone: T.TZ,
    today,
    late,
    academicStatus: {
      classes: dash.classes.map((c) => ({
        classId: c.id,
        className: c.name,
        currentGrade: c.grade.current,
        basis: c.grade.basis,
        estimate: c.grade.estimate,
        targetGrade: c.targetGrade,
      })),
      openAssignments: dash.counts.open,
      overdue: dash.counts.overdue,
      dueToday: dash.counts.dueToday,
      dueNext7Days: dash.counts.dueNext7,
    },
    assignmentSummary: {
      byStatus,
      openCount: open.length,
      completedLast7Days: state.assignments.filter((a) => a.completedAt && a.completedAt >= weekAgo && active.has(a.classId)).length,
    },
    upcomingDeadlines: dash.deadlines,
    upcomingAssessments: dash.upcomingAssessments,
    gradeChanges: changed
      .filter((h) => h.entity === 'grade')
      .slice(-20)
      .map((h) => ({ at: h.at, action: h.action, summary: h.summary })),
    changesSinceLastReport: {
      since: sinceIso,
      count: changed.length,
      items: changed.slice(-20).map((h) => ({ at: h.at, entity: h.entity, action: h.action, summary: h.summary })),
    },
    priorityTasks: prios.slice(0, 5).map((p) => ({
      id: p.id,
      title: p.title,
      className: p.className,
      dueDate: p.dueDate,
      score: p.score,
      level: p.level,
      reasons: p.reasons,
      estimatedMinutes: p.estimatedMinutes,
    })),
    workloadEstimate: {
      openMinutesTotal: sum(open.map((a) => a.estimatedMinutes || 0)),
      next24HoursMinutes: minutesWithin(1),
      next7DaysMinutes: minutesWithin(7),
      unestimatedOpenCount: unestimated,
    },
    recommendedActions: recommend(prios, dash.alerts),
    alerts: dash.alerts,
    dataFreshness: {
      generatedAt: now.toISOString(),
      latestChangeAt: state.lastChangeAt,
      lastSuccessfulSyncAt: lastOk,
      staleSinceLastSync: Boolean(state.lastChangeAt && (!lastOk || state.lastChangeAt > lastOk)),
      unavailable,
    },
    syncStatus: {
      configured: Boolean(syncState.configured),
      lastSuccessfulSyncAt: lastOk,
      lastAttemptAt: state.hub.lastAttemptAt,
    },
  };

  if (reportType === 'morning') {
    payload.todaySchedule = {
      date: today,
      dueToday: open.filter((a) => a.dueDate === today).map((a) => brief(state, a, today)),
      assessmentsToday: state.assessments
        .filter((x) => x.date === today && active.has(x.classId))
        .map((x) => ({ title: x.title, kind: x.kind, className: names.get(x.classId) })),
    };
  }
  if (reportType === 'afternoon') {
    payload.eveningStudyPriorities = prios
      .filter((p) => p.daysUntil === null || p.daysUntil >= 0)
      .slice(0, 5)
      .map((p) => ({ id: p.id, title: p.title, className: p.className, estimatedMinutes: p.estimatedMinutes, reasons: p.reasons }));
  }
  if (reportType === 'closing') {
    payload.completedToday = state.assignments
      .filter((a) => a.completedAt && active.has(a.classId) && T.todayNY(new Date(a.completedAt)) === today)
      .map((a) => brief(state, a, today));
    payload.tomorrowPriorities = I.prioritize(state, tomorrow)
      .slice(0, 5)
      .map((p) => ({ id: p.id, title: p.title, className: p.className, score: p.score, reasons: p.reasons }));
  }
  return payload;
}

async function postOnce(fetchImpl, config, payload, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers = {
      'content-type': 'application/json',
      'idempotency-key': payload.reportId,
      'user-agent': 'school-os/1.0',
    };
    if (config.token) headers.authorization = `Bearer ${config.token}`;
    const res = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    if (res.ok) return { ok: true, status: res.status };
    const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
    return { ok: false, status: res.status, retryable, error: `Hub responded with HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      status: null,
      retryable: true,
      error: err && err.name === 'AbortError' ? `Timed out after ${timeoutMs} ms` : `Network error: ${err && err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

// Builds, delivers (with retries), and records one report. Returns the sync entry.
async function sendReport(store, config, reportType, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const retryDelaysMs = opts.retryDelaysMs || [2000, 8000, 30000];
  const timeoutMs = opts.timeoutMs || 15000;
  const state = store.state;
  const clock = store.now();
  const iso = clock.toISOString();
  state.hub.lastAttemptAt = iso;
  const reportId = opts.reportId || `${reportType}-${T.todayNY(clock)}`;

  const entry = {
    id: crypto.randomUUID(),
    reportId,
    reportType,
    startedAt: iso,
    finishedAt: null,
    status: 'pending',
    attempts: 0,
    httpStatus: null,
    error: null,
    nextRetryAt: null,
    retryOf: opts.retryOf || null,
    late: Boolean(opts.late),
  };
  state.syncs.push(entry);

  if (!config.endpoint) {
    entry.status = 'not_configured';
    entry.error = 'HUB_ENDPOINT is not set. The report was built and recorded but not delivered.';
    entry.finishedAt = iso;
    store.save();
    return entry;
  }

  const payload = buildPayload(state, reportType, clock, { late: entry.late, reportId, syncState: { configured: true } });
  const total = retryDelaysMs.length + 1;
  for (let attempt = 1; attempt <= total; attempt++) {
    entry.attempts = attempt;
    if (attempt > 1) await sleep(retryDelaysMs[attempt - 2]);
    const res = await postOnce(fetchImpl, config, payload, timeoutMs);
    entry.httpStatus = res.status;
    entry.error = res.ok ? null : res.error;
    if (res.ok) {
      const done = store.now().toISOString();
      entry.status = 'success';
      entry.finishedAt = done;
      state.hub.lastSuccessAt = done;
      state.hub.lastSuccessByType[reportType] = done;
      store.save();
      return entry;
    }
    if (!res.retryable) {
      entry.status = 'rejected';
      break;
    }
  }
  if (entry.status === 'pending') {
    entry.status = 'failed';
    entry.nextRetryAt = new Date(store.now().getTime() + RETRY_AFTER_MS).toISOString();
  }
  entry.finishedAt = store.now().toISOString();
  store.save();
  return entry;
}

// Failed reports for today that are due for another attempt.
function dueRetries(state, now, today) {
  const latest = new Map();
  const counts = new Map();
  for (const s of state.syncs) {
    latest.set(s.reportId, s);
    counts.set(s.reportId, (counts.get(s.reportId) || 0) + 1);
  }
  const out = [];
  for (const [rid, s] of latest) {
    if (s.status !== 'failed' || !s.nextRetryAt) continue;
    if (new Date(s.nextRetryAt) > now) continue;
    if (rid.slice(-10) !== today) continue;
    if (counts.get(rid) >= MAX_ATTEMPT_ENTRIES) continue;
    out.push({ reportType: s.reportType, reportId: rid, retryOf: s.id });
  }
  return out;
}

module.exports = { SCHEMA, SLOTS, buildPayload, sendReport, dueRetries, slotFor };
