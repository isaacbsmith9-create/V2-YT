'use strict';
// Intelligence engine: explainable priorities, alerts, dashboard and analytics.
// Every score comes with the reasons that produced it. Nothing here invents data.

const T = require('./time');
const { DONE, effectiveStatus, cmpDue } = require('./domain');
const { classGrade, gradeTrend, r2 } = require('./grades');

function activeClassIds(state) {
  return new Set(state.classes.filter((c) => !c.archived).map((c) => c.id));
}

function openAssignments(state) {
  const active = activeClassIds(state);
  return state.assignments.filter((a) => active.has(a.classId) && !DONE.has(a.status));
}

function classNames(state) {
  return new Map(state.classes.map((c) => [c.id, c.name]));
}

function dependentCounts(open) {
  const m = new Map();
  for (const y of open) for (const d of y.dependsOn || []) m.set(d, (m.get(d) || 0) + 1);
  return m;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function scoreAssignment(a, { today, dependents, className }) {
  const reasons = [];
  const components = {};
  const dd = a.dueDate ? T.daysBetween(today, a.dueDate) : null;
  const near = dd !== null && dd <= 3;

  // Deadline proximity. Overdue work is at the top of this scale.
  if (dd === null) components.deadline = 4;
  else if (dd < 0) components.deadline = 35;
  else if (dd === 0) components.deadline = 32;
  else if (dd === 1) components.deadline = 26;
  else if (dd <= 3) components.deadline = 20;
  else if (dd <= 7) components.deadline = 12;
  else if (dd <= 14) components.deadline = 6;
  else components.deadline = 2;

  if (dd === null) reasons.push('No due date set');
  else if (dd < 0) reasons.push(`Overdue by ${plural(-dd, 'day')}`);
  else if (dd === 0) reasons.push('Due today');
  else if (dd <= 3) reasons.push(`Due in ${plural(dd, 'day')}`);

  // Academic importance (1-5) matters even when the deadline is far away.
  const imp = a.importance ?? 3;
  components.importance = imp * 4;
  if (imp >= 4) reasons.push(`High academic importance (${imp}/5)`);

  const diff = a.difficulty ?? 3;
  components.difficulty = (diff - 1) * 2.5;
  if (diff >= 4) reasons.push(`Difficult (${diff}/5)`);

  const est = a.estimatedMinutes;
  components.effort = est == null ? 0 : Math.min(near ? 10 : 5, Math.round(est / (near ? 20 : 30)));
  if (est != null && est >= 90) reasons.push(`Large effort (about ${est} min)`);

  components.dependents = Math.min(8, dependents * 4);
  if (dependents > 0) reasons.push(`Other open work depends on it (${plural(dependents, 'item')})`);

  components.started = a.status === 'inProgress' ? 3 : 0;
  if (a.status === 'inProgress') reasons.push('Already in progress');

  const raw = Object.values(components).reduce((s, v) => s + v, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const level = score >= 60 ? 'high' : score >= 40 ? 'medium' : 'low';
  if (!reasons.length) reasons.push('Open assignment');

  return {
    id: a.id,
    title: a.title,
    classId: a.classId,
    className,
    dueDate: a.dueDate ?? null,
    daysUntil: dd,
    status: effectiveStatus(a, today),
    estimatedMinutes: est ?? null,
    score,
    level,
    reasons,
    components,
  };
}

function prioritize(state, today) {
  const open = openAssignments(state);
  const names = classNames(state);
  const deps = dependentCounts(open);
  return open
    .map((a) => scoreAssignment(a, { today, dependents: deps.get(a.id) || 0, className: names.get(a.classId) || 'Unknown class' }))
    .sort((x, y) => y.score - x.score || cmpDue(x.dueDate, y.dueDate) || x.title.localeCompare(y.title));
}

function joinList(items, n = 3) {
  if (items.length <= n) return items.join(', ');
  return `${items.slice(0, n).join(', ')} and ${items.length - n} more`;
}

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

function buildAlerts(state, today) {
  const alerts = [];
  const open = openAssignments(state);
  const names = classNames(state);
  const active = activeClassIds(state);

  const overdue = open.filter((a) => a.dueDate && a.dueDate < today);
  if (overdue.length) {
    alerts.push({
      code: 'overdue',
      severity: overdue.some((a) => a.importance >= 4) ? 'critical' : 'warning',
      message: `${plural(overdue.length, 'overdue assignment')}: ${joinList(overdue.map((a) => a.title))}`,
      refs: overdue.map((a) => a.id),
    });
  }

  const soon = open.filter((a) => a.dueDate && a.dueDate >= today && T.daysBetween(today, a.dueDate) <= 2);
  const unstarted = soon.filter((a) => a.status === 'notStarted');
  if (unstarted.length) {
    alerts.push({
      code: 'due-soon-unstarted',
      severity: unstarted.some((a) => a.importance >= 4) ? 'critical' : 'warning',
      message: `${plural(unstarted.length, 'assignment')} due within 48 hours not started: ${joinList(unstarted.map((a) => a.title))}`,
      refs: unstarted.map((a) => a.id),
    });
  }

  const minutes = soon.reduce((s, a) => s + (a.estimatedMinutes || 0), 0);
  if (minutes >= 180) {
    alerts.push({
      code: 'workload-spike',
      severity: 'warning',
      message: `About ${minutes} estimated minutes of work due within 48 hours`,
      refs: soon.map((a) => a.id),
    });
  }

  const noEstimate = open.filter((a) => a.estimatedMinutes == null).length;
  if (noEstimate) {
    alerts.push({
      code: 'missing-estimates',
      severity: 'info',
      message: `${plural(noEstimate, 'open assignment')} have no time estimate, so workload totals are incomplete`,
      refs: [],
    });
  }

  const noDue = open.filter((a) => !a.dueDate).length;
  if (noDue) {
    alerts.push({ code: 'missing-due-dates', severity: 'info', message: `${plural(noDue, 'open assignment')} have no due date`, refs: [] });
  }

  for (const x of state.assessments) {
    if (!active.has(x.classId) || x.date < today) continue;
    const days = T.daysBetween(today, x.date);
    if (days > 3) continue;
    alerts.push({
      code: 'upcoming-assessment',
      severity: days <= 1 ? 'warning' : 'info',
      message: `${x.kind} "${x.title}" (${names.get(x.classId)}) ${days === 0 ? 'today' : `in ${plural(days, 'day')}`}`,
      refs: [x.id],
    });
  }

  for (const c of state.classes) {
    if (c.archived) continue;
    const gs = state.grades
      .filter((g) => g.classId === c.id && g.possible > 0)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    if (gs.length >= 6) {
      const avg = (arr) => arr.reduce((s, g) => s + (g.earned / g.possible) * 100, 0) / arr.length;
      const recent = avg(gs.slice(-3));
      const before = avg(gs.slice(-6, -3));
      if (before - recent >= 10) {
        alerts.push({
          code: 'declining-grades',
          severity: 'warning',
          message: `${c.name}: last 3 graded items averaged ${r2(recent)}%, down from ${r2(before)}% (recorded decline)`,
          refs: [c.id],
        });
      }
    }
    if (gs.length) {
      const g = classGrade(state, c.id);
      if (g.basis === 'unweighted') {
        alerts.push({
          code: 'unweighted-grade',
          severity: 'info',
          message: `${c.name}: category weights are missing, so the grade shown is an unweighted points percentage`,
          refs: [c.id],
        });
      }
    }
  }

  return alerts
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
    .slice(0, 8);
}

function dashboard(state, today, now) {
  const open = openAssignments(state);
  const priorities = prioritize(state, today);
  const names = classNames(state);
  const active = activeClassIds(state);
  const in7 = T.addDays(today, 7);
  const in14 = T.addDays(today, 14);

  const classes = state.classes
    .filter((c) => !c.archived)
    .map((c) => {
      const g = classGrade(state, c.id);
      return {
        id: c.id,
        name: c.name,
        teacher: c.teacher,
        period: c.period,
        targetGrade: c.targetGrade,
        grade: {
          current: g.current,
          basis: g.basis,
          estimate: g.estimate,
          weightCoverage: g.weightCoverage,
          warnings: g.warnings,
        },
      };
    });

  const deadlines = open
    .filter((a) => a.dueDate && a.dueDate <= in7)
    .sort((a, b) => cmpDue(a.dueDate, b.dueDate) || a.title.localeCompare(b.title))
    .map((a) => ({
      id: a.id,
      title: a.title,
      className: names.get(a.classId),
      dueDate: a.dueDate,
      daysUntil: T.daysBetween(today, a.dueDate),
      status: effectiveStatus(a, today),
    }));

  const upcomingAssessments = state.assessments
    .filter((x) => active.has(x.classId) && x.date >= today && x.date <= in14)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({
      id: x.id,
      title: x.title,
      kind: x.kind,
      className: names.get(x.classId),
      date: x.date,
      daysUntil: T.daysBetween(today, x.date),
    }));

  return {
    generatedAt: now.toISOString(),
    today,
    timezone: T.TZ,
    counts: {
      open: open.length,
      overdue: open.filter((a) => a.dueDate && a.dueDate < today).length,
      dueToday: open.filter((a) => a.dueDate === today).length,
      dueNext7: open.filter((a) => a.dueDate && a.dueDate >= today && a.dueDate <= in7).length,
      classes: classes.length,
    },
    classes,
    priorities: priorities.slice(0, 5),
    deadlines: deadlines.slice(0, 8),
    upcomingAssessments: upcomingAssessments.slice(0, 8),
    alerts: buildAlerts(state, today),
    recentChanges: state.history.slice(-10).reverse(),
    latestSuccessfulSync: state.hub.lastSuccessAt,
  };
}

function weekStart(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return T.addDays(ds, -((dow + 6) % 7));
}

function analytics(state, today) {
  const active = activeClassIds(state);
  const items = state.assignments.filter((a) => active.has(a.classId));
  const done = items.filter((a) => DONE.has(a.status));
  const open = items.filter((a) => !DONE.has(a.status));
  const overdue = open.filter((a) => a.dueDate && a.dueDate < today).length;
  const withDue = done.filter((a) => a.dueDate && a.completedAt);
  const onTime = withDue.filter((a) => new Date(a.completedAt) <= T.nyToInstant(a.dueDate, 23, 59)).length;

  const thisMonday = weekStart(today);
  const weekly = [];
  for (let i = 7; i >= 0; i--) weekly.push({ weekOf: T.addDays(thisMonday, -7 * i), completed: 0 });
  for (const a of done) {
    if (!a.completedAt) continue;
    const w = weekly.find((x) => x.weekOf === weekStart(T.todayNY(new Date(a.completedAt))));
    if (w) w.completed++;
  }

  const gradeTrends = state.classes
    .filter((c) => !c.archived)
    .map((c) => ({ classId: c.id, className: c.name, trend: gradeTrend(state, c.id) }))
    .filter((c) => c.trend.length);

  return {
    today,
    totals: { assignments: items.length, completed: done.length, open: open.length, overdue },
    completionRate: items.length ? r2((done.length / items.length) * 100) : null,
    onTimeRate: withDue.length ? r2((onTime / withDue.length) * 100) : null,
    onTimeSample: withDue.length,
    weekly,
    gradeTrends,
    studyTime: { available: false, note: 'Study sessions are not tracked yet (planned for Phase 5).' },
  };
}

module.exports = {
  activeClassIds,
  openAssignments,
  scoreAssignment,
  prioritize,
  buildAlerts,
  dashboard,
  analytics,
  weekStart,
};
