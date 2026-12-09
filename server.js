// Servidor do Banco Imobiliário de Países (modo online independente).
// Sem dependências: só precisa do Node.js 18 ou mais novo.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const INDEX = [path.join(__dirname, 'jogo.html'), path.join(__dirname, 'public', 'index.html')].find(f => fs.existsSync(f)) || path.join(__dirname, 'jogo.html');
const MAX_BODY = 300 * 1024, ROOM_TTL = 24 * 3600 * 1000;
const PATH_RE = /^rooms(\/[A-Za-z0-9_\-.~:@+]{1,200}){0,5}$/;

const store = new Map();      // caminho -> objeto do documento
const streams = new Map();    // cid -> { res, subs: Map(id -> {kind, path}), t }

const parent = p => p.slice(0, p.lastIndexOf('/'));
const idOf = p => p.slice(p.lastIndexOf('/') + 1);
const segs = p => p.split('/').length;
const snapDoc = p => ({ id: idOf(p), exists: store.has(p), data: store.has(p) ? store.get(p) : null });
const children = col => { const out = []; for (const k of store.keys()) if (parent(k) === col && segs(k) === segs(col) + 1) out.push(snapDoc(k)); return out; };
const send = (s, id, p) => { try { s.res.write('data: ' + JSON.stringify({ id, p }) + '\n\n'); } catch (e) { } };

function notify(p, type) {
  for (const s of streams.values()) for (const [id, sub] of s.subs) {
    if (sub.kind === 'doc' && sub.path === p) send(s, id, snapDoc(p));
    else if (sub.kind === 'col' && sub.path === parent(p) && segs(p) === segs(sub.path) + 1) send(s, id, { docs: children(sub.path), changes: [{ type, doc: snapDoc(p) }] });
  }
}
function body(req) {
  return new Promise((res, rej) => {
    let n = 0; const ch = [];
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { rej(new Error('big')); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { res(JSON.parse(Buffer.concat(ch).toString() || '{}')); } catch (e) { rej(e); } });
    req.on('error', rej);
  });
}
function op(o) {
  const p = o.path;
  if (o.op === 'unsub') { const s = streams.get(o.cid); if (s) s.subs.delete(o.id); return {}; }
  if (typeof p !== 'string' || !PATH_RE.test(p)) throw Object.assign(new Error('path'), { code: 400 });
  switch (o.op) {
    case 'get': return o.kind === 'doc' ? snapDoc(p) : { docs: children(p) };
    case 'set': { if (typeof o.data !== 'object' || !o.data) throw Object.assign(new Error('data'), { code: 400 }); const t = store.has(p) ? 'modified' : 'added'; store.set(p, o.data); notify(p, t); return {}; }
    case 'update': { if (typeof o.data !== 'object' || !o.data) throw Object.assign(new Error('data'), { code: 400 }); const t = store.has(p) ? 'modified' : 'added'; store.set(p, Object.assign({}, store.get(p) || {}, o.data)); notify(p, t); return {}; }
    case 'delete': if (store.delete(p)) notify(p, 'removed'); return {};
    case 'add': { const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), q = p + '/' + id; store.set(q, o.data || {}); notify(q, 'added'); return { id }; }
    case 'sub': {
      const s = streams.get(o.cid); if (!s) throw Object.assign(new Error('stream'), { code: 409 });
      if (s.subs.size > 32) throw Object.assign(new Error('subs'), { code: 429 });
      s.subs.set(o.id, { kind: o.kind, path: p });
      send(s, o.id, o.kind === 'doc' ? snapDoc(p) : (() => { const d = children(p); return { docs: d, changes: d.map(doc => ({ type: 'added', doc })) }; })());
      return {};
    }
  }
  throw Object.assign(new Error('op'), { code: 400 });
}
function cleanup() {
  const now = Date.now(), dead = [];
  for (const [k, v] of store) if (segs(k) === 2 && now - (v.t || 0) > ROOM_TTL) dead.push(k);
  for (const room of dead) for (const k of [...store.keys()]) if (k === room || k.startsWith(room + '/')) store.delete(k);
}
setInterval(cleanup, 10 * 60 * 1000).unref();
setInterval(() => { for (const [cid, s] of streams) { try { s.res.write(': ping\n\n'); } catch (e) { streams.delete(cid); } } }, 15000).unref();

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return fs.createReadStream(INDEX).pipe(res);
    }
    if (req.method === 'GET' && u.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (req.method === 'GET' && u.pathname === '/events') {
      const cid = (u.searchParams.get('cid') || '').slice(0, 40); if (!cid) { res.writeHead(400); return res.end(); }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write('retry: 1500\n\n');
      const old = streams.get(cid); if (old) { try { old.res.end(); } catch (e) { } }
      const s = { res, subs: new Map() }; streams.set(cid, s);
      res.write('data: ' + JSON.stringify({ hello: true }) + '\n\n');
      req.on('close', () => { if (streams.get(cid) === s) streams.delete(cid); });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api') {
      const o = await body(req), r = op(o);
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r));
    }
    res.writeHead(404); res.end('not found');
  } catch (e) {
    res.writeHead(e.code || 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message) }));
  }
});
server.listen(PORT, () => console.log('Banco Imobiliário de Países no ar: porta ' + PORT));
