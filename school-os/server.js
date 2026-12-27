'use strict';
// School OS server. Zero dependencies. Serves the UI from public/ and the API from /api.
//
// Environment:
//   PORT              default 8787
//   HOST              default 127.0.0.1 (non-local hosts require SCHOOL_OS_TOKEN)
//   SCHOOL_OS_DATA    data directory (default ./data)
//   SCHOOL_OS_TOKEN   if set, every /api request must send "Authorization: Bearer <token>"
//   HUB_ENDPOINT      Hub URL that receives the four daily reports (optional)
//   HUB_TOKEN         bearer token for HUB_ENDPOINT (optional)

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Store } = require('./src/store');
const { Domain, HttpError } = require('./src/domain');
const { Scheduler } = require('./src/scheduler');
const { createApi } = require('./api');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 26 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Request is too large (limit 26 MB)'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function streamFile(res, file) {
  res.writeHead(200, {
    'content-type': file.mime,
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(file.path)
    .on('error', () => res.destroy())
    .pipe(res);
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { error: 'Forbidden' });
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return sendJson(res, 404, { error: 'Not found' });
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(file).pipe(res);
}

function createApp({
  dataDir = process.env.SCHOOL_OS_DATA || path.join(__dirname, 'data'),
  token = process.env.SCHOOL_OS_TOKEN || null,
  config = { endpoint: process.env.HUB_ENDPOINT || null, token: process.env.HUB_TOKEN || null },
  clock,
  fetchImpl,
  retryDelaysMs,
  lateWindowMin,
} = {}) {
  const store = new Store({ dataDir, clock }).init();
  const domain = new Domain(store);
  const scheduler = new Scheduler({ store, config, fetchImpl, retryDelaysMs, lateWindowMin });
  const api = createApi({
    store,
    domain,
    scheduler,
    config,
    fetchImpl,
    retryDelaysMs,
    startedAt: new Date().toISOString(),
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        if (token && req.headers.authorization !== `Bearer ${token}`) {
          return sendJson(res, 401, { error: 'Access token required.' });
        }
        const raw = await readBody(req, MAX_BODY);
        const out = await api.handle(req.method, url, raw);
        if (out.file) return streamFile(res, out.file);
        return sendJson(res, out.status, out.body);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
      return serveStatic(res, url.pathname);
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: err.message, fields: err.fields || undefined });
      }
      console.error('[school-os] unexpected error:', err);
      return sendJson(res, 500, { error: 'Unexpected server error. See the server log.' });
    }
  });

  return { server, store, domain, scheduler, api };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '127.0.0.1';
  const token = process.env.SCHOOL_OS_TOKEN || null;
  if (!LOCAL_HOSTS.has(host) && !token) {
    console.error('Refusing to listen on a non-local host without SCHOOL_OS_TOKEN set.');
    process.exit(1);
  }
  const app = createApp();
  app.server.listen(port, host, () => {
    console.log(`School OS running at http://${host}:${port}`);
    if (!app.scheduler.config.endpoint) {
      console.log('Hub sync: HUB_ENDPOINT is not set. Reports are built and recorded but not delivered.');
    }
    app.scheduler.start();
  });
  const shutdown = () => {
    app.scheduler.stop();
    app.server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
