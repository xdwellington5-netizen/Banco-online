// Servidor do Banco Imobiliário de Países (modo online independente).
// Sem dependências: só precisa do Node.js 18 ou mais novo.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const INDEX = [path.join(__dirname, 'jogo.html'), path.join(__dirname, 'public', 'index.html')].find(f => fs.existsSync(f)) || path.join(__dirname, 'jogo.html');
const MAX_BODY = 300 * 1024, ROOM_TTL = 24 * 3600 * 1000;
const PATH_RE = /^(rooms(\/[A-Za-z0-9_\-.~:@+]{1,200}){0,5}|ranking(\/[A-Za-z0-9_\-.~:@+]{1,200})?)$/;
/* ---- ranking validado pelo servidor ---- */
const DATA_FILE = path.join(process.env.DATA_DIR || __dirname, 'dados-ranking.json');
const MIN_ROUND = +process.env.BIP_MIN_ROUND || 5, MIN_SECS = process.env.BIP_MIN_SECS !== undefined ? +process.env.BIP_MIN_SECS : 90, MAX_WINS_HOUR = 12;
let DATA = { keys: {}, counted: [], hist: {} };
try { DATA = Object.assign(DATA, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { }
let saveT = null;
const saveData = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const ranking = {}; for (const [k, v] of store) if (k.startsWith('ranking/')) ranking[k] = v; fs.writeFileSync(DATA_FILE, JSON.stringify(Object.assign({}, DATA, { ranking }))); } catch (e) { } }, 1500); };

const store = new Map();      // caminho -> objeto do documento
const streams = new Map();
const started = new Map();   // sala -> { t } quando virou 'playing'    // cid -> { res, subs: Map(id -> {kind, path}), t }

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
if (DATA.ranking) for (const [k, v] of Object.entries(DATA.ranking)) store.set(k, v);
const bad = (c, m) => Object.assign(new Error(m || 'forbidden'), { code: c });
const hkey = k => crypto.createHash('sha256').update(String(k)).digest('hex');
function auth(o) {            // o uid só é aceito se a chave secreta bater com a primeira vista
  const uid = typeof o.uid === 'string' ? o.uid.slice(0, 60) : '', key = typeof o.key === 'string' ? o.key : '';
  if (!uid || key.length < 16) return null;
  const h = hkey(key);
  if (!DATA.keys[uid]) { DATA.keys[uid] = h; saveData(); }
  return DATA.keys[uid] === h ? uid : null;
}
function validateWin(code) {
  const meta = store.get('rooms/' + code), st = store.get(`rooms/${code}/state/g`), t0 = started.get(code);
  if (!meta || !st || !t0 || (Date.now() - t0) < MIN_SECS * 1000) return null;
  let g; try { g = JSON.parse(st.g); } catch (e) { return null; }
  if (!g || !g.over || g.endedManually || g.mode !== 'online' || !g.gid || (g.round | 0) < MIN_ROUND) return null;
  if (DATA.counted.includes(g.gid)) return null;
  const humans = (g.players || []).filter(p => p.type === 'human' && p.uid);
  const uids = [...new Set(humans.map(p => p.uid))];
  if (uids.length < 2 || uids.length !== humans.length) return null;
  for (const u of uids) { if (!store.has(`rooms/${code}/players/${u}`) || !DATA.keys[u]) return null; }
  const w = g.players[g.winner]; if (!w || w.type !== 'human' || !uids.includes(w.uid)) return null;
  const now = Date.now(), h = (DATA.hist[w.uid] = (DATA.hist[w.uid] || []).filter(t => now - t < 3600e3));
  if (h.length >= MAX_WINS_HOUR) return null;
  return { uid: w.uid, gid: g.gid, h };
}
function creditWin(code) {
  const v = validateWin(code); if (!v) return;
  DATA.counted.push(v.gid); if (DATA.counted.length > 5000) DATA.counted.shift(); v.h.push(Date.now());
  const pd = store.get(`rooms/${code}/players/${v.uid}`) || {}, k = 'ranking/' + v.uid, cur = store.get(k) || { uid: v.uid, wins: 0 };
  store.set(k, { uid: v.uid, name: String(pd.name || 'Jogador').slice(0, 14), av: pd.av && typeof pd.av.e === 'string' ? { e: pd.av.e.slice(0, 8), b: (pd.av.b | 0) % 10 } : null, wins: cur.wins + 1, last: Date.now() });
  notify(k, 'modified'); saveData();
}
function guard(o, p) {
  const writes = ['set', 'update', 'delete', 'add'].includes(o.op);
  if (!writes) return;
  if (p === 'ranking' || p.startsWith('ranking/')) throw bad(403, 'ranking só o servidor altera');
  const uid = auth(o); if (!uid) throw bad(401, 'auth');
  const m = p.match(/^rooms\/[^/]+\/players\/([^/]+)$/); if (m && m[1] !== uid) throw bad(403);
}
function afterWrite(o, p) {
  if (!['set', 'update'].includes(o.op)) return;
  const m = p.match(/^rooms\/([^/]+)$/); if (!m) return;
  const meta = store.get(p) || {};
  if (meta.status === 'playing' && !started.has(m[1])) started.set(m[1], Date.now());
  if (meta.status === 'over' && o.uid === meta.host) creditWin(m[1]);
}
function op(o) {
  const p = o.path;
  if (o.op === 'unsub') { const s = streams.get(o.cid); if (s) s.subs.delete(o.id); return {}; }
  if (typeof p !== 'string' || !PATH_RE.test(p)) throw Object.assign(new Error('path'), { code: 400 });
  guard(o, p);
  const r = op2(o, p); afterWrite(o, p); return r;
}
function op2(o, p) {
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
