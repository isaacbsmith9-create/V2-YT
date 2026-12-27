'use strict';
// Domain layer: validation, CRUD, and history for every academic entity.
// Every write goes through commit(), which records a history entry and saves atomically.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const T = require('./time');
const { classGrade } = require('./grades');

class HttpError extends Error {
  constructor(status, message, fields = null) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
const bad = (message, fields) => new HttpError(400, message, fields);
const notFound = (what) => new HttpError(404, `${what} not found`);
const uid = () => crypto.randomUUID();

const STATUSES = ['notStarted', 'inProgress', 'completed', 'submitted'];
const DONE = new Set(['completed', 'submitted']);
const KINDS = ['test', 'quiz', 'exam', 'project'];
const MAX_DOC_BYTES = 25 * 1024 * 1024;
const DOC_TYPES = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const ASSIGNMENT_FIELDS = [
  'classId', 'title', 'description', 'teacherInstructions', 'assignedDate', 'dueDate',
  'estimatedMinutes', 'difficulty', 'importance', 'categoryId', 'pointsPossible', 'notes', 'dependsOn', 'status',
];
const GRADE_FIELDS = ['classId', 'name', 'earned', 'possible', 'categoryId', 'assignmentId', 'date'];

function str(v, name, { max = 200, required = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${name} must be text`, { [name]: 'invalid' });
  const t = v.trim();
  if (!t) {
    if (required) throw bad(`${name} is required`, { [name]: 'required' });
    return null;
  }
  if (t.length > max) throw bad(`${name} is too long (max ${max} characters)`, { [name]: 'too long' });
  return t;
}

function num(v, name, { min = -Infinity, max = Infinity, required = false, integer = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`, { [name]: 'required' });
    return null;
  }
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw bad(`${name} is out of range or not a valid number`, { [name]: 'invalid' });
  }
  return n;
}

function dateStr(v, name, { required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`, { [name]: 'required' });
    return null;
  }
  if (!T.isDate(v)) throw bad(`${name} must be a date (YYYY-MM-DD)`, { [name]: 'invalid' });
  return v;
}

function oneOf(v, name, allowed, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  if (!allowed.includes(v)) throw bad(`${name} must be one of: ${allowed.join(', ')}`, { [name]: 'invalid' });
  return v;
}

function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj && Object.prototype.hasOwnProperty.call(obj, k)) o[k] = obj[k];
  return o;
}

function diffKeys(before, after) {
  return Object.keys(after).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

const sum = (arr, k) => arr.reduce((s, x) => s + (Number(x[k]) || 0), 0);

// Overdue is derived, never stored: an open item whose due date has passed.
function effectiveStatus(a, today) {
  if (DONE.has(a.status)) return a.status;
  if (a.dueDate && a.dueDate < today) return 'overdue';
  return a.status;
}

function cmpDue(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
}

class Domain {
  constructor(store) {
    this.store = store;
  }

  get s() {
    return this.store.state;
  }

  now() {
    return this.store.now().toISOString();
  }

  today() {
    return T.todayNY(this.store.now());
  }

  byId(coll, id, label) {
    const rec = this.s[coll].find((x) => x.id === id);
    if (!rec) throw notFound(label);
    return rec;
  }

  activeClass(id) {
    const c = this.s.classes.find((x) => x.id === id && !x.archived);
    if (!c) throw bad('Choose an active class', { classId: 'invalid' });
    return c;
  }

  className(id) {
    const c = this.s.classes.find((x) => x.id === id);
    return c ? c.name : 'Unknown class';
  }

  inClass(coll, id, classId, label) {
    const rec = this.s[coll].find((x) => x.id === id);
    if (!rec) throw bad(`${label} not found`, { [label.toLowerCase()]: 'invalid' });
    if (rec.classId !== classId) throw bad(`${label} belongs to a different class`, { [label.toLowerCase()]: 'invalid' });
    return rec.id;
  }

  commit(entity, id, action, summary, details) {
    this.store.record(entity, id, action, summary, details);
    this.store.save();
  }

  // ---------- Classes ----------
  listClasses({ includeArchived = false } = {}) {
    return this.s.classes.filter((c) => includeArchived || !c.archived);
  }

  classFields(input, selfId) {
    const name = str(input.name, 'name', { max: 80, required: true });
    if (this.s.classes.some((c) => !c.archived && c.id !== selfId && c.name.toLowerCase() === name.toLowerCase())) {
      throw bad(`A class named "${name}" already exists`, { name: 'duplicate' });
    }
    return {
      name,
      teacher: str(input.teacher, 'teacher', { max: 120 }),
      period: str(input.period, 'period', { max: 40 }),
      targetGrade: num(input.targetGrade, 'targetGrade', { min: 0, max: 100 }),
    };
  }

  createClass(body) {
    const data = this.classFields(body);
    const ts = this.now();
    const rec = { id: uid(), ...data, archived: false, createdAt: ts, updatedAt: ts };
    this.s.classes.push(rec);
    this.commit('class', rec.id, 'created', `Added class "${rec.name}"`);
    return rec;
  }

  updateClass(id, body) {
    const rec = this.byId('classes', id, 'Class');
    const data = this.classFields({ ...rec, ...pick(body, ['name', 'teacher', 'period', 'targetGrade']) }, id);
    const archived = body.archived === undefined ? rec.archived : Boolean(body.archived);
    const changes = diffKeys(rec, { ...data, archived });
    if (!changes.length) return rec;
    Object.assign(rec, data, { archived, updatedAt: this.now() });
    this.commit('class', id, 'updated', `Updated class "${rec.name}": ${changes.join(', ')}`, { changes });
    return rec;
  }

  // ---------- Categories ----------
  listCategories(classId = null) {
    const archived = new Set(this.s.classes.filter((c) => c.archived).map((c) => c.id));
    return this.s.categories.filter((c) => !archived.has(c.classId) && (!classId || c.classId === classId));
  }

  weightWarnings(classId) {
    const cats = this.s.categories.filter((c) => c.classId === classId);
    if (!cats.length) return [];
    if (cats.some((c) => c.weight == null)) return ['Some categories have no weight, so the class grade is unweighted.'];
    const total = sum(cats, 'weight');
    return Math.abs(total - 100) > 0.001 ? [`Category weights add up to ${total}%, not 100%.`] : [];
  }

  categoryFields(input, classId, selfId) {
    const name = str(input.name, 'name', { max: 80, required: true });
    if (this.s.categories.some((c) => c.classId === classId && c.id !== selfId && c.name.toLowerCase() === name.toLowerCase())) {
      throw bad('That category already exists in this class', { name: 'duplicate' });
    }
    return { name, weight: num(input.weight, 'weight', { min: 0, max: 100 }) };
  }

  createCategory(body) {
    const cls = this.activeClass(body.classId);
    const data = this.categoryFields(body, cls.id, null);
    const ts = this.now();
    const rec = { id: uid(), classId: cls.id, ...data, createdAt: ts, updatedAt: ts };
    this.s.categories.push(rec);
    this.commit('category', rec.id, 'created', `Added category "${rec.name}" to ${cls.name}`);
    return { record: rec, warnings: this.weightWarnings(cls.id) };
  }

  updateCategory(id, body) {
    const rec = this.byId('categories', id, 'Category');
    const data = this.categoryFields({ ...rec, ...pick(body, ['name', 'weight']) }, rec.classId, id);
    const changes = diffKeys(rec, data);
    if (changes.length) {
      Object.assign(rec, data, { updatedAt: this.now() });
      this.commit('category', id, 'updated', `Updated category "${rec.name}": ${changes.join(', ')}`, { changes });
    }
    return { record: rec, warnings: this.weightWarnings(rec.classId) };
  }

  deleteCategory(id) {
    const rec = this.byId('categories', id, 'Category');
    const uses =
      this.s.assignments.filter((a) => a.categoryId === id).length + this.s.grades.filter((g) => g.categoryId === id).length;
    if (uses) throw bad(`This category is used by ${uses} item(s). Move them to another category first.`);
    this.s.categories = this.s.categories.filter((c) => c.id !== id);
    this.commit('category', id, 'deleted', `Deleted category "${rec.name}"`, { snapshot: rec });
    return { ok: true, warnings: this.weightWarnings(rec.classId) };
  }

  // ---------- Assignments ----------
  assignmentFields(input, selfId) {
    const cls = this.activeClass(input.classId);
    const title = str(input.title, 'title', { max: 200, required: true });
    const categoryId = input.categoryId ? this.inClass('categories', input.categoryId, cls.id, 'Category') : null;
    const dependsOn = [...new Set(Array.isArray(input.dependsOn) ? input.dependsOn : [])];
    for (const dep of dependsOn) {
      if (dep === selfId) throw bad('An assignment cannot depend on itself', { dependsOn: 'invalid' });
      if (!this.s.assignments.some((a) => a.id === dep)) {
        throw bad('A dependency refers to an assignment that does not exist', { dependsOn: 'invalid' });
      }
    }
    const assignedDate = dateStr(input.assignedDate, 'assignedDate');
    const dueDate = dateStr(input.dueDate, 'dueDate');
    if (assignedDate && dueDate && dueDate < assignedDate) {
      throw bad('Due date is before the assigned date', { dueDate: 'invalid' });
    }
    return {
      classId: cls.id,
      title,
      description: str(input.description, 'description', { max: 5000 }),
      teacherInstructions: str(input.teacherInstructions, 'teacherInstructions', { max: 5000 }),
      assignedDate,
      dueDate,
      estimatedMinutes: num(input.estimatedMinutes, 'estimatedMinutes', { min: 0, max: 2000, integer: true }),
      difficulty: num(input.difficulty, 'difficulty', { min: 1, max: 5, integer: true }) ?? 3,
      importance: num(input.importance, 'importance', { min: 1, max: 5, integer: true }) ?? 3,
      categoryId,
      pointsPossible: num(input.pointsPossible, 'pointsPossible', { min: 0, max: 100000 }),
      notes: str(input.notes, 'notes', { max: 5000 }),
      dependsOn,
      status: oneOf(input.status, 'status', STATUSES, 'notStarted'),
    };
  }

  createAssignment(body) {
    const data = this.assignmentFields(body, null);
    const ts = this.now();
    const rec = {
      id: uid(),
      ...data,
      completedAt: DONE.has(data.status) ? ts : null,
      documentIds: [],
      createdAt: ts,
      updatedAt: ts,
    };
    this.s.assignments.push(rec);
    this.commit('assignment', rec.id, 'created', `Added assignment "${rec.title}" (${this.className(rec.classId)})`);
    return rec;
  }

  updateAssignment(id, body) {
    const rec = this.byId('assignments', id, 'Assignment');
    const data = this.assignmentFields({ ...rec, ...pick(body, ASSIGNMENT_FIELDS) }, id);
    const changes = diffKeys(rec, data);
    if (!changes.length) return rec;
    const ts = this.now();
    const prevStatus = rec.status;
    Object.assign(rec, data, { updatedAt: ts });
    if (changes.includes('status')) {
      rec.completedAt = DONE.has(rec.status) ? (DONE.has(prevStatus) ? rec.completedAt : ts) : null;
    }
    this.commit('assignment', id, 'updated', `Updated "${rec.title}": ${changes.join(', ')}`, { changes });
    return rec;
  }

  // Completion is only recorded when the user explicitly sets it.
  setStatus(id, status) {
    const rec = this.byId('assignments', id, 'Assignment');
    const next = oneOf(status, 'status', STATUSES, null);
    if (!next) throw bad('status is required', { status: 'required' });
    if (next === rec.status) return rec;
    const from = rec.status;
    const ts = this.now();
    rec.completedAt = DONE.has(next) ? (DONE.has(from) ? rec.completedAt : ts) : null;
    rec.status = next;
    rec.updatedAt = ts;
    this.commit('assignment', id, 'status', `"${rec.title}": ${from} → ${next}`, { from, to: next });
    return rec;
  }

  listAssignments({ classId = null, status = null, q = null, includeDone = true } = {}) {
    const archived = new Set(this.s.classes.filter((c) => c.archived).map((c) => c.id));
    const today = this.today();
    const needle = q ? q.toLowerCase() : null;
    return this.s.assignments
      .filter((a) => !archived.has(a.classId))
      .filter((a) => !classId || a.classId === classId)
      .map((a) => ({ ...a, effectiveStatus: effectiveStatus(a, today), className: this.className(a.classId) }))
      .filter((a) => !status || a.effectiveStatus === status)
      .filter((a) => includeDone || !DONE.has(a.status))
      .filter((a) => !needle || a.title.toLowerCase().includes(needle) || (a.description || '').toLowerCase().includes(needle))
      .sort((x, y) => cmpDue(x.dueDate, y.dueDate) || x.title.localeCompare(y.title));
  }

  assignmentView(id) {
    const a = this.byId('assignments', id, 'Assignment');
    return {
      ...a,
      effectiveStatus: effectiveStatus(a, this.today()),
      className: this.className(a.classId),
      documents: this.s.documents.filter((d) => !d.deleted && d.assignmentId === id).map(({ storedName, ...rest }) => rest),
      assessments: this.s.assessments.filter((x) => x.assignmentId === id),
      grades: this.s.grades.filter((g) => g.assignmentId === id),
    };
  }

  deleteAssignment(id) {
    const rec = this.byId('assignments', id, 'Assignment');
    this.s.assignments = this.s.assignments.filter((a) => a.id !== id);
    for (const a of this.s.assignments) a.dependsOn = (a.dependsOn || []).filter((d) => d !== id);
    for (const g of this.s.grades) if (g.assignmentId === id) g.assignmentId = null;
    for (const x of this.s.assessments) if (x.assignmentId === id) x.assignmentId = null;
    for (const d of this.s.documents) if (d.assignmentId === id) d.assignmentId = null;
    this.commit('assignment', id, 'deleted', `Deleted assignment "${rec.title}"`, { snapshot: rec });
    return { ok: true };
  }

  // ---------- Assessments (tests, quizzes, exams, projects) ----------
  assessmentFields(input) {
    const cls = this.activeClass(input.classId);
    const assignmentId = input.assignmentId ? this.inClass('assignments', input.assignmentId, cls.id, 'Assignment') : null;
    return {
      classId: cls.id,
      title: str(input.title, 'title', { max: 200, required: true }),
      kind: oneOf(input.kind, 'kind', KINDS, 'test'),
      date: dateStr(input.date, 'date', { required: true }),
      notes: str(input.notes, 'notes', { max: 2000 }),
      assignmentId,
    };
  }

  createAssessment(body) {
    const data = this.assessmentFields(body);
    const ts = this.now();
    const rec = { id: uid(), ...data, createdAt: ts, updatedAt: ts };
    this.s.assessments.push(rec);
    this.commit('assessment', rec.id, 'created', `Added ${rec.kind} "${rec.title}" on ${rec.date}`);
    return rec;
  }

  updateAssessment(id, body) {
    const rec = this.byId('assessments', id, 'Assessment');
    const data = this.assessmentFields({ ...rec, ...pick(body, ['classId', 'title', 'kind', 'date', 'notes', 'assignmentId']) });
    const changes = diffKeys(rec, data);
    if (!changes.length) return rec;
    Object.assign(rec, data, { updatedAt: this.now() });
    this.commit('assessment', id, 'updated', `Updated ${rec.kind} "${rec.title}": ${changes.join(', ')}`, { changes });
    return rec;
  }

  listAssessments({ classId = null, upcomingOnly = false } = {}) {
    const today = this.today();
    return this.s.assessments
      .filter((x) => (!classId || x.classId === classId) && (!upcomingOnly || x.date >= today))
      .map((x) => ({ ...x, className: this.className(x.classId) }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  deleteAssessment(id) {
    const rec = this.byId('assessments', id, 'Assessment');
    this.s.assessments = this.s.assessments.filter((x) => x.id !== id);
    this.commit('assessment', id, 'deleted', `Deleted ${rec.kind} "${rec.title}"`, { snapshot: rec });
    return { ok: true };
  }

  // ---------- Grades (actual recorded values only) ----------
  gradeFields(input) {
    const cls = this.activeClass(input.classId);
    const earned = num(input.earned, 'earned', { min: 0, max: 100000, required: true });
    const possible = num(input.possible, 'possible', { min: 0.01, max: 100000, required: true });
    const categoryId = input.categoryId ? this.inClass('categories', input.categoryId, cls.id, 'Category') : null;
    const assignmentId = input.assignmentId ? this.inClass('assignments', input.assignmentId, cls.id, 'Assignment') : null;
    return {
      classId: cls.id,
      name: str(input.name, 'name', { max: 120, required: true }),
      earned,
      possible,
      categoryId,
      assignmentId,
      date: dateStr(input.date, 'date') ?? this.today(),
    };
  }

  listGrades({ classId = null } = {}) {
    return this.s.grades
      .filter((g) => !classId || g.classId === classId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }

  createGrade(body) {
    const data = this.gradeFields(body);
    const ts = this.now();
    const rec = { id: uid(), ...data, source: 'manual', createdAt: ts, updatedAt: ts };
    this.s.grades.push(rec);
    this.commit('grade', rec.id, 'created', `Recorded ${rec.name} in ${this.className(rec.classId)}: ${rec.earned}/${rec.possible}`);
    return { record: rec, warnings: rec.earned > rec.possible ? ['Earned points exceed possible points (extra credit).'] : [] };
  }

  // Corrections keep a before/after record in history.
  updateGrade(id, body) {
    const rec = this.byId('grades', id, 'Grade');
    const data = this.gradeFields({ ...rec, ...pick(body, GRADE_FIELDS) });
    const changes = diffKeys(rec, data);
    if (!changes.length) return { record: rec, warnings: [] };
    const before = pick(rec, changes);
    Object.assign(rec, data, { updatedAt: this.now() });
    this.commit('grade', id, 'corrected', `Corrected ${rec.name}: ${changes.join(', ')}`, {
      changes,
      before,
      after: pick(rec, changes),
    });
    return { record: rec, warnings: rec.earned > rec.possible ? ['Earned points exceed possible points (extra credit).'] : [] };
  }

  deleteGrade(id) {
    const rec = this.byId('grades', id, 'Grade');
    this.s.grades = this.s.grades.filter((g) => g.id !== id);
    this.commit('grade', id, 'deleted', `Deleted grade "${rec.name}"`, { snapshot: rec });
    return { ok: true };
  }

  // Hypothetical scenario: nothing is saved.
  whatIf(classId, body) {
    const cls = this.byId('classes', classId, 'Class');
    const items = Array.isArray(body.hypothetical) ? body.hypothetical : [];
    if (items.length > 50) throw bad('Too many hypothetical items (max 50)');
    const extra = items.map((it, i) =>
      this.gradeFields({
        classId: cls.id,
        name: str(it.name, 'name', { max: 120 }) || `Hypothetical ${i + 1}`,
        earned: it.earned,
        possible: it.possible,
        categoryId: it.categoryId,
        date: null,
      })
    );
    const target = body.target === undefined || body.target === '' ? undefined : num(body.target, 'target', { min: 0, max: 100 });
    return classGrade(this.s, cls.id, { extra, target });
  }

  // ---------- Documents (file center) ----------
  addDocument({ originalName, buffer, classId = null, assignmentId = null, category = null }) {
    if (!originalName) throw bad('File name is required', { name: 'required' });
    if (!buffer || !buffer.length) throw bad('The uploaded file is empty');
    if (buffer.length > MAX_DOC_BYTES) throw new HttpError(413, 'File is larger than the 25 MB limit');
    const base = path.basename(String(originalName)).slice(0, 200);
    const ext = path.extname(base).slice(1).toLowerCase();
    const mime = DOC_TYPES[ext];
    if (!mime) throw bad(`File type ".${ext || '?'}" is not supported. Allowed: ${Object.keys(DOC_TYPES).join(', ')}`);

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const dup = this.s.documents.find((d) => !d.deleted && d.sha256 === sha256);
    if (dup) return { record: dup, duplicate: true };

    const asg = assignmentId ? this.byId('assignments', assignmentId, 'Assignment') : null;
    const cid = classId || (asg ? asg.classId : null);
    if (cid) this.activeClass(cid);
    if (asg && cid && asg.classId !== cid) throw bad('That assignment belongs to a different class', { assignmentId: 'invalid' });

    const id = uid();
    const storedName = `${id}-${base.replace(/[^A-Za-z0-9._-]+/g, '_')}`;
    fs.writeFileSync(path.join(this.store.uploadDir, storedName), buffer);
    const rec = {
      id,
      name: base,
      mime,
      size: buffer.length,
      sha256,
      storedName,
      classId: cid,
      assignmentId: asg ? asg.id : null,
      category: str(category, 'category', { max: 60 }) || 'Uncategorized',
      uploadedAt: this.now(),
      deleted: false,
    };
    this.s.documents.push(rec);
    if (asg) asg.documentIds = [...(asg.documentIds || []), id];
    this.commit('document', id, 'uploaded', `Uploaded ${base}${cid ? ` to ${this.className(cid)}` : ''}`, {
      sha256,
      size: buffer.length,
    });
    return { record: rec, duplicate: false };
  }

  listDocuments({ classId = null, assignmentId = null } = {}) {
    return this.s.documents
      .filter((d) => !d.deleted && (!classId || d.classId === classId) && (!assignmentId || d.assignmentId === assignmentId))
      .map(({ storedName, ...rest }) => rest)
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  documentFile(id) {
    const rec = this.s.documents.find((d) => d.id === id && !d.deleted);
    if (!rec) throw notFound('Document');
    return { path: path.join(this.store.uploadDir, rec.storedName), mime: rec.mime, name: rec.name };
  }

  // Soft delete: the file stays on disk and the record stays in history.
  deleteDocument(id) {
    const rec = this.s.documents.find((d) => d.id === id && !d.deleted);
    if (!rec) throw notFound('Document');
    rec.deleted = true;
    rec.deletedAt = this.now();
    for (const a of this.s.assignments) a.documentIds = (a.documentIds || []).filter((x) => x !== id);
    this.commit('document', id, 'deleted', `Removed ${rec.name} from the file center (file kept on disk)`);
    return { ok: true };
  }
}

module.exports = {
  Domain,
  HttpError,
  STATUSES,
  DONE,
  KINDS,
  MAX_DOC_BYTES,
  DOC_TYPES,
  effectiveStatus,
  cmpDue,
};
