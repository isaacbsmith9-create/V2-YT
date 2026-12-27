'use strict';
// Persistent store: one JSON document, written atomically (temp file + fsync + rename),
// with timestamped backups and an append-only change history.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function emptyState(at) {
  return {
    schemaVersion: 1,
    createdAt: at.toISOString(),
    classes: [],
    categories: [],
    assignments: [],
    grades: [],
    assessments: [],
    documents: [],
    history: [],
    syncs: [],
    hub: { lastSuccessAt: null, lastAttemptAt: null, lastSuccessByType: {} },
    runs: {},
    lastChangeAt: null,
  };
}

class Store {
  constructor({ dataDir, clock = () => new Date(), backupIntervalMs = 60 * 60 * 1000, backupKeep = 72 } = {}) {
    if (!dataDir) throw new Error('dataDir is required');
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'school-os.json');
    this.backupDir = path.join(dataDir, 'backups');
    this.uploadDir = path.join(dataDir, 'uploads');
    this.clock = clock;
    this.backupIntervalMs = backupIntervalMs;
    this.backupKeep = backupKeep;
    this.lastBackupAt = null;
    this.lastSavedAt = null;
    this.state = null;
  }

  now() {
    return this.clock();
  }

  init() {
    for (const d of [this.dataDir, this.backupDir, this.uploadDir]) fs.mkdirSync(d, { recursive: true });
    if (!fs.existsSync(this.file)) {
      this.state = emptyState(this.now());
      this.save({ backup: false });
      return this;
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      // Refuse to start rather than overwrite data we cannot read.
      throw new Error(
        `School OS database is unreadable at ${this.file} (${err.message}). ` +
          `Nothing was overwritten. Restore a copy from ${this.backupDir}.`
      );
    }
    this.state = Object.assign(emptyState(this.now()), parsed);
    return this;
  }

  save({ backup = true } = {}) {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    const fd = fs.openSync(tmp, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
    this.lastSavedAt = this.now().toISOString();
    if (backup) this.maybeBackup();
  }

  maybeBackup(force = false) {
    const t = this.now().getTime();
    if (!force && this.lastBackupAt !== null && t - this.lastBackupAt < this.backupIntervalMs) return null;
    if (!fs.existsSync(this.file)) return null;
    const stamp = new Date(t).toISOString().replace(/[:.]/g, '-');
    const dest = path.join(this.backupDir, `school-os-${stamp}.json`);
    fs.copyFileSync(this.file, dest);
    this.lastBackupAt = t;
    this.prune();
    return dest;
  }

  listBackups() {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs
      .readdirSync(this.backupDir)
      .filter((f) => f.startsWith('school-os-') && f.endsWith('.json'))
      .sort()
      .reverse();
  }

  prune() {
    const files = this.listBackups().reverse(); // oldest first
    const extra = files.length - this.backupKeep;
    for (const f of files.slice(0, Math.max(0, extra))) fs.unlinkSync(path.join(this.backupDir, f));
  }

  record(entity, entityId, action, summary, details = null) {
    const at = this.now().toISOString();
    this.state.history.push({ id: crypto.randomUUID(), at, entity, entityId, action, summary, details });
    this.state.lastChangeAt = at;
  }
}

module.exports = { Store, emptyState };
