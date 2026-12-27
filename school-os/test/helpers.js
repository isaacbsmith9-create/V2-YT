'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');

// A fixed clock in America/New_York. 2026-12-27 10:00 ET = 15:00 UTC.
function nyDate(iso) {
  return new Date(iso);
}

function tempApp(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'school-os-test-'));
  const clockDate = { value: opts.start || nyDate('2026-12-27T15:00:00Z') };
  const app = createApp({
    dataDir,
    clock: () => new Date(clockDate.value.getTime()),
    token: null,
    config: opts.config || { endpoint: null, token: null },
    fetchImpl: opts.fetchImpl,
    retryDelaysMs: opts.retryDelaysMs || [0, 0],
    lateWindowMin: opts.lateWindowMin,
  });
  app.clockDate = clockDate;
  app.dataDir = dataDir;
  return app;
}

module.exports = { tempApp, nyDate };
