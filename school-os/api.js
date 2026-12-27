'use strict';
// HTTP API routes. Handlers return data or resp(status, body); errors are HttpError (see src/domain.js).

const path = require('path');
const I = require('./src/intelligence');
const hub = require('./src/hub');
const { classGrade } = require('./src/grades');
const { HttpError } = require('./src/domain');

const RESP = Symbol('resp');
const FILE = Symbol('file');
const resp = (status, body) => ({ [RESP]: true, status, body });
const fileResp = (file) => ({ [FILE]: true, file });

function makeRouter() {
  const routes = [];
  const add = (method) => (pattern, handler) => {
    const keys = [];
    const src = pattern.replace(/:([A-Za-z]+)/g, (_, k) => {
      keys.push(k);
      return '([^/]+)';
    });
    routes.push({ method, re: new RegExp(`^${src}$`), keys, handler });
  };
  return { routes, get: add('GET'), post: add('POST'), patch: add('PATCH'), delete: add('DELETE') };
}

function safeHost(endpoint) {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'invalid URL';
  }
}

function createApi({ store, domain, scheduler, config, fetchImpl, retryDelaysMs, startedAt }) {
  const r = makeRouter();
  const st = () => store.state;
  const today = () => domain.today();
  const now = () => store.now();

  function hubStatus() {
    const h = st().hub;
    return {
      configured: Boolean(config.endpoint),
      endpointHost: config.endpoint ? safeHost(config.endpoint) : null,
      tokenSet: Boolean(config.token),
      contract: hub.SCHEMA,
      lastSuccessAt: h.lastSuccessAt,
      lastAttemptAt: h.lastAttemptAt,
      lastSuccessByType: h.lastSuccessByType,
      recentSyncs: st().syncs.slice(-8).reverse(),
      dueRetries: hub.dueRetries(st(), now(), today()).length,
      schedule: scheduler.nextRuns(now()),
      todayRuns: scheduler.todayRuns(now()),
    };
  }

  function status() {
    const s = st();
    const count = (arr, fn = () => true) => arr.filter(fn).length;
    const activeIds = new Set(s.classes.filter((c) => !c.archived).map((c) => c.id));
    return {
      service: 'school-os',
      version: '1.0.0',
      time: now().toISOString(),
      timezone: 'America/New_York',
      startedAt,
      database: {
        file: store.file,
        lastSavedAt: store.lastSavedAt,
        lastChangeAt: s.lastChangeAt,
        records: {
          classes: count(s.classes, (c) => !c.archived),
          assignments: count(s.assignments, (a) => activeIds.has(a.classId)),
          grades: s.grades.length,
          assessments: s.assessments.length,
          documents: count(s.documents, (d) => !d.deleted),
          historyEntries: s.history.length,
        },
      },
      backups: {
        count: store.listBackups().length,
        lastBackupAt: store.lastBackupAt ? new Date(store.lastBackupAt).toISOString() : null,
        dir: store.backupDir,
      },
      scheduler: { running: Boolean(scheduler.timer), busy: scheduler.busy },
      hub: hubStatus(),
      health: 'ok',
    };
  }

  r.get('/api/status', () => status());
  r.get('/api/dashboard', () => I.dashboard(st(), today(), now()));

  // Classes
  r.get('/api/classes', (c) =>
    domain
      .listClasses({ includeArchived: c.query.get('includeArchived') === '1' })
      .map((cls) => ({ ...cls, grade: classGrade(st(), cls.id) }))
  );
  r.post('/api/classes', (c) => resp(201, domain.createClass(c.json())));
  r.patch('/api/classes/:id', (c) => domain.updateClass(c.params.id, c.json()));
  r.get('/api/classes/:id/grade', (c) => {
    domain.byId('classes', c.params.id, 'Class');
    return classGrade(st(), c.params.id);
  });
  r.post('/api/classes/:id/what-if', (c) => domain.whatIf(c.params.id, c.json()));

  // Categories
  r.get('/api/categories', (c) => domain.listCategories(c.query.get('classId') || null));
  r.post('/api/categories', (c) => resp(201, domain.createCategory(c.json())));
  r.patch('/api/categories/:id', (c) => domain.updateCategory(c.params.id, c.json()));
  r.delete('/api/categories/:id', (c) => domain.deleteCategory(c.params.id));

  // Assignments
  r.get('/api/assignments', (c) => {
    const q = c.query;
    const sort = q.get('sort') || 'due';
    let list = domain.listAssignments({
      classId: q.get('classId') || null,
      status: q.get('status') || null,
      q: q.get('q') || null,
      includeDone: q.get('includeDone') !== '0',
    });
    if (sort === 'priority') {
      const order = new Map(I.prioritize(st(), today()).map((p, i) => [p.id, i]));
      const rank = (id) => (order.has(id) ? order.get(id) : 1e9);
      list = list.sort((a, b) => rank(a.id) - rank(b.id));
    }
    return list;
  });
  r.post('/api/assignments', (c) => resp(201, domain.createAssignment(c.json())));
  r.get('/api/assignments/:id', (c) => domain.assignmentView(c.params.id));
  r.patch('/api/assignments/:id', (c) => domain.updateAssignment(c.params.id, c.json()));
  r.post('/api/assignments/:id/status', (c) => domain.setStatus(c.params.id, c.json().status));
  r.delete('/api/assignments/:id', (c) => domain.deleteAssignment(c.params.id));

  // Grades
  r.get('/api/grades', (c) => domain.listGrades({ classId: c.query.get('classId') || null }));
  r.post('/api/grades', (c) => resp(201, domain.createGrade(c.json())));
  r.patch('/api/grades/:id', (c) => domain.updateGrade(c.params.id, c.json()));
  r.delete('/api/grades/:id', (c) => domain.deleteGrade(c.params.id));

  // Assessments
  r.get('/api/assessments', (c) =>
    domain.listAssessments({ classId: c.query.get('classId') || null, upcomingOnly: c.query.get('upcoming') === '1' })
  );
  r.post('/api/assessments', (c) => resp(201, domain.createAssessment(c.json())));
  r.patch('/api/assessments/:id', (c) => domain.updateAssessment(c.params.id, c.json()));
  r.delete('/api/assessments/:id', (c) => domain.deleteAssessment(c.params.id));

  // Intelligence
  r.get('/api/priorities', () => I.prioritize(st(), today()));
  r.get('/api/analytics', () => I.analytics(st(), today()));
  r.get('/api/history', (c) => {
    const n = Math.min(500, Number(c.query.get('limit')) || 100);
    return st().history.slice(-n).reverse();
  });

  // Documents
  r.get('/api/documents', (c) =>
    domain.listDocuments({ classId: c.query.get('classId') || null, assignmentId: c.query.get('assignmentId') || null })
  );
  r.post('/api/documents', (c) => {
    const q = c.query;
    const out = domain.addDocument({
      originalName: q.get('name'),
      buffer: c.raw,
      classId: q.get('classId') || null,
      assignmentId: q.get('assignmentId') || null,
      category: q.get('category') || null,
    });
    return resp(out.duplicate ? 200 : 201, out);
  });
  r.get('/api/documents/:id/file', (c) => fileResp(domain.documentFile(c.params.id)));
  r.delete('/api/documents/:id', (c) => domain.deleteDocument(c.params.id));

  // Hub
  r.get('/api/hub/status', () => hubStatus());
  r.get('/api/hub/payload', (c) => {
    const type = c.query.get('type') || 'morning';
    hub.slotFor(type);
    return hub.buildPayload(st(), type, now(), { syncState: { configured: Boolean(config.endpoint) } });
  });
  r.post('/api/hub/sync', async (c) => {
    const type = c.json().reportType;
    if (!hub.SLOTS.some((s) => s.type === type)) throw new HttpError(400, 'reportType must be morning, midday, afternoon or closing');
    return hub.sendReport(store, config, type, { fetchImpl, retryDelaysMs });
  });
  r.get('/api/hub/history', () => st().syncs.slice(-100).reverse());

  // Operations
  r.post('/api/backup', () => {
    const dest = store.maybeBackup(true);
    return { backup: dest ? path.basename(dest) : null };
  });

  async function handle(method, url, raw) {
    let found = null;
    let methodMismatch = false;
    for (const route of r.routes) {
      const m = route.re.exec(url.pathname);
      if (!m) continue;
      if (route.method !== method) {
        methodMismatch = true;
        continue;
      }
      found = { route, m };
      break;
    }
    if (!found) {
      throw methodMismatch ? new HttpError(405, 'Method not allowed') : new HttpError(404, 'No such API route');
    }
    const { route, m } = found;
    const params = {};
    route.keys.forEach((k, i) => {
      params[k] = decodeURIComponent(m[i + 1]);
    });
    const body = raw || Buffer.alloc(0);
    const ctx = {
      params,
      query: url.searchParams,
      raw: body,
      json() {
        if (!body.length) return {};
        let v;
        try {
          v = JSON.parse(body.toString('utf8'));
        } catch {
          throw new HttpError(400, 'Request body must be valid JSON');
        }
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Request body must be a JSON object');
        return v;
      },
    };
    const out = await route.handler(ctx);
    if (out && out[FILE]) return { file: out.file };
    if (out && out[RESP]) return { status: out.status, body: out.body };
    return { status: 200, body: out };
  }

  return { handle, status };
}

module.exports = { createApi };
