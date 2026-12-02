/**
 * EV Charging Cost — zero-dependency static server with /healthz.
 * Designed for OpenClaw Portals; PORT/PUBLIC_URL are injected by the portal.
 */

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8794);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const LIB_DIR = path.join(__dirname, 'lib');
const STARTED = Date.now();
const VERSION = '1.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function resolveWithin(root, relative) {
  const target = path.resolve(root, `.${path.posix.normalize(`/${relative}`)}`);
  return target === root || target.startsWith(root + path.sep) ? target : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }

  if (pathname === '/healthz' || pathname === '/api/health') {
    return send(
      res,
      200,
      JSON.stringify({
        ok: true,
        app: 'ev-charging-cost',
        version: VERSION,
        uptimeSec: Math.round((Date.now() - STARTED) / 1000),
      }),
      MIME['.json']
    );
  }

  let target;
  if (pathname === '/lib' || pathname.startsWith('/lib/')) {
    target = resolveWithin(LIB_DIR, pathname.slice('/lib'.length) || '/');
  } else {
    const relative = pathname === '/' ? '/index.html' : pathname;
    target = resolveWithin(PUBLIC_DIR, relative);
  }

  if (!target) return send(res, 403, 'Forbidden');

  try {
    const data = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    return send(res, 200, data, MIME[ext] || 'application/octet-stream');
  } catch {
    return send(res, 404, 'Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ev-charging-cost listening on http://${HOST}:${PORT}`);
  if (process.env.PUBLIC_URL) console.log(`public: ${process.env.PUBLIC_URL}`);
});
