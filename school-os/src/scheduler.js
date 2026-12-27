'use strict';
// In-process scheduler. It checks the clock every interval and sends each due Hub report once per day.
// A slot that was missed by more than `lateWindowMin` is recorded as "missed" and not sent late.

const T = require('./time');
const { SLOTS, sendReport, dueRetries } = require('./hub');

const STALE_RUN_MS = 5 * 60 * 1000;
const KEEP_RUN_DAYS = 14;

class Scheduler {
  constructor({ store, config, fetchImpl, retryDelaysMs, lateWindowMin = 120, intervalMs = 30 * 1000, log = console } = {}) {
    this.store = store;
    this.config = config || { endpoint: null, token: null };
    this.fetchImpl = fetchImpl;
    this.retryDelaysMs = retryDelaysMs;
    this.lateWindowMin = lateWindowMin;
    this.intervalMs = intervalMs;
    this.log = log;
    this.timer = null;
    this.busy = false;
  }

  start() {
    if (this.timer) return null;
    this.timer = setInterval(() => {
      this.tick().catch((e) => this.log.error('[school-os] scheduler tick failed:', e.message));
    }, this.intervalMs);
    if (this.timer.unref) this.timer.unref();
    return this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = this.store.now()) {
    if (this.busy) return { skipped: true, actions: [] };
    this.busy = true;
    const actions = [];
    try {
      const today = T.todayNY(now);
      const p = T.parts(now);
      const nowMin = p.h * 60 + p.min;
      const runs = this.store.state.runs;

      for (const slot of SLOTS) {
        const key = `${today}:${slot.type}`;
        const run = runs[key];
        if (run) {
          if (run.status === 'running' && now - new Date(run.at) > STALE_RUN_MS) {
            runs[key] = { ...run, status: 'interrupted' };
            this.store.save();
          }
          continue;
        }
        const slotMin = slot.hour * 60;
        if (nowMin < slotMin) continue;
        const lateMin = nowMin - slotMin;
        if (lateMin > this.lateWindowMin) {
          runs[key] = { status: 'missed', at: now.toISOString(), lateMinutes: lateMin };
          this.store.save();
          actions.push({ type: slot.type, status: 'missed' });
          continue;
        }
        runs[key] = { status: 'running', at: now.toISOString() };
        this.store.save();
        const entry = await sendReport(this.store, this.config, slot.type, {
          late: lateMin > 0,
          fetchImpl: this.fetchImpl,
          retryDelaysMs: this.retryDelaysMs,
        });
        runs[key] = { status: entry.status, at: now.toISOString(), syncId: entry.id };
        this.store.save();
        actions.push({ type: slot.type, status: entry.status });
      }

      for (const r of dueRetries(this.store.state, now, today)) {
        const entry = await sendReport(this.store, this.config, r.reportType, {
          reportId: r.reportId,
          retryOf: r.retryOf,
          fetchImpl: this.fetchImpl,
          retryDelaysMs: this.retryDelaysMs,
        });
        actions.push({ type: r.reportType, status: entry.status, retry: true });
      }

      const cutoff = T.addDays(today, -KEEP_RUN_DAYS);
      for (const k of Object.keys(runs)) if (k.slice(0, 10) < cutoff) delete runs[k];
      return { actions };
    } finally {
      this.busy = false;
    }
  }

  nextRuns(now = this.store.now()) {
    const today = T.todayNY(now);
    const p = T.parts(now);
    const nowMin = p.h * 60 + p.min;
    return SLOTS.map((slot) => {
      const date = nowMin < slot.hour * 60 ? today : T.addDays(today, 1);
      return { type: slot.type, label: slot.label, at: T.nyToInstant(date, slot.hour, 0).toISOString() };
    });
  }

  todayRuns(now = this.store.now()) {
    const today = T.todayNY(now);
    const out = {};
    for (const slot of SLOTS) out[slot.type] = this.store.state.runs[`${today}:${slot.type}`] || null;
    return out;
  }
}

module.exports = { Scheduler };
