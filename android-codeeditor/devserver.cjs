#!/usr/bin/env node
/*
 * Code Studio development server: serves web/ (or a staged www dir) the same way the
 * app's LocalServer.java does, including the /__io stdin long-poll used for interactive
 * input() / scanf() / read in the program runner worker.
 *
 *   node android-codeeditor/devserver.cjs [port] [root]
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +(process.argv[2] || process.env.PORT || 8095);
const ROOT = path.resolve(process.argv[3] || path.join(__dirname, 'web'));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.wasm': 'application/wasm', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8',
  '.whl': 'application/octet-stream', '.tar': 'application/x-tar', '.data': 'application/octet-stream',
};
const EOF = Symbol('eof');
const channels = new Map(); // ch -> {queue:[], waiters:[]}
function chan(id) { let c = channels.get(id); if (!c) { c = { queue: [], waiters: [], t: Date.now() }; channels.set(id, c); } c.t = Date.now(); return c; }
function deliver(c) {
  while (c.waiters.length && c.queue.length) {
    const w = c.waiters.shift(), v = c.queue.shift();
    clearTimeout(w.timer);
    if (v === EOF) { w.res.writeHead(410, { 'Cache-Control': 'no-store' }); w.res.end(); c.queue.unshift(EOF); }
    else { w.res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); w.res.end(v); }
  }
}
setInterval(() => { const now = Date.now(); for (const [k, c] of channels) if (!c.waiters.length && now - c.t > 600000) channels.delete(k); }, 60000).unref();

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/__io/')) {
    const op = u.pathname.slice(6), id = u.searchParams.get('ch') || '';
    if (op === 'ping') { res.writeHead(200, { 'Cache-Control': 'no-store' }); return res.end('ok'); }
    if (!id) { res.writeHead(400); return res.end(); }
    if (op === 'send') {
      const c = chan(id);
      if (u.searchParams.get('eof') === '1') c.queue.push(EOF); else c.queue.push(u.searchParams.get('data') || '');
      deliver(c); res.writeHead(204); return res.end();
    }
    if (op === 'wait') {
      const c = chan(id);
      const w = { res, timer: setTimeout(() => { const i = c.waiters.indexOf(w); if (i >= 0) c.waiters.splice(i, 1); res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); }, 25000) };
      c.waiters.push(w); req.on('close', () => { const i = c.waiters.indexOf(w); if (i >= 0) { c.waiters.splice(i, 1); clearTimeout(w.timer); } });
      return deliver(c);
    }
    if (op === 'close') { const c = channels.get(id); if (c) { c.queue.push(EOF); deliver(c); channels.delete(id); } res.writeHead(204); return res.end(); }
    res.writeHead(404); return res.end();
  }
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const h = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size };
    h['Cache-Control'] = p.startsWith('/vendor/') ? 'max-age=86400' : 'no-cache';
    res.writeHead(200, h);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, '0.0.0.0', () => console.log('Code Studio dev server on http://0.0.0.0:' + PORT + ' serving ' + ROOT));
