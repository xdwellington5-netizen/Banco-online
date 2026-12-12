// Servidor do Banco Imobiliário de Países (modo online independente).
// Sem dependências: só precisa do Node.js 18 ou mais novo.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const INDEX = [path.join(__dirname, 'jogo.html'), path.join(__dirname, 'public', 'index.html')].find(f => fs.existsSync(f)) || path.join(__dirname, 'jogo.html');
const MAX_BODY = 300 * 1024, ROOM_TTL = 24 * 3600 * 1000;
const PATH_RE = /^(boxes(\/[A-Za-z0-9_\-.~:@+]{1,200})?|rooms(\/[A-Za-z0-9_\-.~:@+]{1,200}){0,5}|ranking(\/[A-Za-z0-9_\-.~:@+]{1,200})?|profiles(\/[A-Za-z0-9_\-.~:@+]{1,200})?)$/;
/* ---- ranking validado pelo servidor ---- */
const DATA_FILE = path.join(process.env.DATA_DIR || __dirname, 'dados-ranking.json');
const MIN_ROUND = +process.env.BIP_MIN_ROUND || 5, MIN_SECS = process.env.BIP_MIN_SECS !== undefined ? +process.env.BIP_MIN_SECS : 90, MAX_WINS_HOUR = 12;
let DATA = { keys: {}, counted: [], hist: {} };
try { DATA = Object.assign(DATA, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { }
let saveT = null;
const saveData = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const ranking = {}; for (const [k, v] of store) if (k.startsWith('ranking/') || k.startsWith('boxes/') || k.startsWith('profiles/')) ranking[k] = v; fs.writeFileSync(DATA_FILE, JSON.stringify(Object.assign({}, DATA, { ranking }))); } catch (e) { } }, 1500); };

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
/*BOXCORE*/
const BC = (() => {
  const RARS = ['comum', 'rara', 'epica', 'lendaria', 'mitica', 'suprema'];
  const TIME = { comum: 60000, rara: 120000, epica: 300000, lendaria: 450000, mitica: 510000 };
  const CYCLE = 3600000;
  const POOL = {
    comum: ['cx_classico', 'cx_explorador', 'cx_estudante', 'cx_turista', 'cx_robo'],
    rara: ['cx_cavaleiro', 'cx_ninja', 'cx_astronauta'],
    epica: ['cx_reimoedas', 'cx_gelo', 'cx_sombras', 'cx_guardiao', 'cx_galactico'],
    lendaria: ['cx_pato', 'cx_cubo'],
    mitica: ['cx_trovao', 'cx_fenix', 'cx_fantasma', 'cx_dragao'],
    suprema: ['cx_demonio']
  };
  const ODDS = { comum: { comum: 100 }, rara: { rara: 85, comum: 15 }, epica: { epica: 80, rara: 20 }, lendaria: { lendaria: 80, epica: 20 }, mitica: { mitica: 85, lendaria: 15 }, suprema: { suprema: 100 } };
  const COINS = { comum: 10, rara: 30, epica: 80, lendaria: 200, mitica: 500, suprema: 0 };
  const zero = () => ({ comum: 0, rara: 0, epica: 0, lendaria: 0, mitica: 0, suprema: 0 });
  const newState = now => ({ v: 1, inv: zero(), opened: zero(), own: {}, coins: 0, cycleStart: now, active: 0, claimed: {}, supreme: false, supremeAt: 0, cycles: 0 });
  /* soma tempo ativo já validado (dt em ms) e entrega as caixas por tempo */
  function tick(S, now, dt) {
    const ev = [];
    if (now - S.cycleStart >= CYCLE) { S.cycleStart += Math.floor((now - S.cycleStart) / CYCLE) * CYCLE; S.active = 0; S.claimed = {}; S.cycles = (S.cycles || 0) + 1; ev.push({ t: 'cycle' }); }
    S.active += Math.max(0, dt | 0);
    Object.keys(TIME).forEach(r => { if (!S.claimed[r] && S.active >= TIME[r]) { S.claimed[r] = true; S.inv[r]++; ev.push({ t: 'box', r }); } });
    return ev;
  }
  /* rnd(n) devolve inteiro aleatório em [0,n) */
  function pickWeighted(w, rnd) {
    const ks = Object.keys(w), tot = ks.reduce((a, k) => a + w[k], 0); let x = rnd(tot);
    for (const k of ks) { if (x < w[k]) return k; x -= w[k]; } return ks[0];
  }
  function open(S, box, rnd, now) {
    if (!ODDS[box] || !(S.inv[box] > 0)) return null;
    S.inv[box]--; S.opened[box]++;
    let rar = pickWeighted(ODDS[box], rnd), skin = null, coins = 0, rerolled = false;
    const free = r => POOL[r].filter(k => !S.own[k]);
    let c = free(rar);
    if (!c.length) {               // tudo dessa raridade já é dele: tenta as outras faixas da própria caixa
      const alt = Object.keys(ODDS[box]).filter(r => r !== rar && free(r).length);
      if (alt.length) { rar = alt[0]; c = free(rar); rerolled = true; }
    }
    if (c.length) { skin = c[rnd(c.length)]; S.own[skin] = { t: now || Date.now(), box }; }
    else { coins = COINS[rar] || 0; S.coins += coins; }
    return { box, rar, skin, coins, rerolled };
  }
  function grantSupreme(S, now) { if (S.supreme) return false; S.supreme = true; S.supremeAt = now || Date.now(); S.inv.suprema++; return true; }
  return { RARS, TIME, CYCLE, POOL, ODDS, COINS, newState, tick, open, grantSupreme, zero };
})();
if (typeof module !== 'undefined') module.exports = BC;
/*ENDBOXCORE*/

const bad = (c, m) => Object.assign(new Error(m || 'forbidden'), { code: c });
const hkey = k => crypto.createHash('sha256').update(String(k)).digest('hex');
function auth(o) {            // o uid só é aceito se a chave secreta bater com a primeira vista
  const uid = typeof o.uid === 'string' ? o.uid.slice(0, 60) : '', key = typeof o.key === 'string' ? o.key : '';
  if (!uid || key.length < 16) return null;
  const h = hkey(key);
  if (!DATA.keys[uid]) { DATA.keys[uid] = h; saveData(); }
  return DATA.keys[uid] === h ? uid : null;
}

/* ---- caixas de skins: tempo ativo, sorteio e Caixa Suprema validados aqui ---- */
const lastBeat = new Map(), BEAT_MIN = 5000, BEAT_MAX = 15000;
const rndInt = n => crypto.randomInt(n);
const boxDoc = uid => { const k = 'boxes/' + uid; let S = store.get(k); if (!S) { S = BC.newState(Date.now()); store.set(k, S); } return S; };
function boxBeat(o) {
  const uid = auth(o); if (!uid) throw bad(401, 'auth');
  const now = Date.now(), prev = lastBeat.get(uid) || 0, S = boxDoc(uid);
  let dt = 0;
  if (o.act === true && prev && now - prev >= BEAT_MIN) dt = Math.min(now - prev, BEAT_MAX);   // nunca mais do que o relógio do servidor
  if (!prev || now - prev >= BEAT_MIN) lastBeat.set(uid, now);
  const ev = BC.tick(S, now, dt); notify('boxes/' + uid, 'modified'); saveData();
  return { state: S, ev, now };
}
function boxOpen(o) {
  const uid = auth(o); if (!uid) throw bad(401, 'auth');
  const S = boxDoc(uid), res = BC.open(S, String(o.box), rndInt, Date.now());
  if (!res) throw bad(409, 'sem caixa');
  notify('boxes/' + uid, 'modified'); saveData(); return { state: S, res };
}
const REJ = [];
function rej(code, why) { REJ.push({ t: new Date().toISOString(), sala: code, motivo: why }); if (REJ.length > 30) REJ.shift(); console.log('[ranking] vitória não contada na sala ' + code + ': ' + why); return null; }
function validateWin(code) {
  const meta = store.get('rooms/' + code), st = store.get(`rooms/${code}/state/g`), t0 = started.get(code);
  if (!meta) return rej(code, 'sala não encontrada');
  if (!st) return rej(code, 'estado da partida não chegou ao servidor');
  if (!t0) return rej(code, 'servidor não viu a partida começar (reiniciou/dormiu durante a partida?)');
  const secs = Math.round((Date.now() - t0) / 1000);
  if (secs < MIN_SECS) return rej(code, 'partida curta demais: ' + secs + 's (mínimo ' + MIN_SECS + 's)');
  let g; try { g = JSON.parse(st.g); } catch (e) { return rej(code, 'estado ilegível'); }
  if (!g || !g.over) return rej(code, 'partida não marcada como terminada');
  if (g.endedManually) return rej(code, 'partida encerrada manualmente');
  if (g.mode !== 'online') return rej(code, 'modo não é online (' + g.mode + ')');
  if (!g.gid) return rej(code, 'partida sem identificador');
  if ((g.round | 0) < MIN_ROUND) return rej(code, 'poucas rodadas: ' + (g.round | 0) + ' (mínimo ' + MIN_ROUND + ')');
  if (DATA.counted.includes(g.gid)) return rej(code, 'partida já contada');
  const humans = (g.players || []).filter(p => p.type === 'human' && p.uid);
  const uids = [...new Set(humans.map(p => p.uid))];
  if (uids.length < 2) return rej(code, 'menos de 2 humanos');
  if (uids.length !== humans.length) return rej(code, 'dois jogadores com o mesmo aparelho/navegador (mesmo ID)');
  for (const u of uids) { if (!store.has(`rooms/${code}/players/${u}`)) return rej(code, 'jogador ausente da sala'); if (!DATA.keys[u]) return rej(code, 'jogador sem chave no servidor'); }
  const teams = !!(g.cfg && g.cfg.teams) && g.players.length === 4;
  const w = g.players[g.winner];
  if (!w) return rej(code, 'sem vencedor');
  // 2x2: todos os humanos do time vencedor ganham; senão só o vencedor
  const wins = (teams ? g.players.filter(p => p.id % 2 === g.winner % 2 && p.type === 'human' && uids.includes(p.uid)) : (w.type === 'human' && uids.includes(w.uid) ? [w] : [])).map(p => p.uid);
  if (!wins.length) return rej(code, 'vencedor não é um humano válido (bot venceu?)');
  const now = Date.now(); let blocked = false;
  const hs = wins.map(u => (DATA.hist[u] = (DATA.hist[u] || []).filter(t => now - t < 3600e3)));
  if (hs.some(h => h.length >= MAX_WINS_HOUR)) blocked = true;
  if (blocked) return rej(code, 'limite de vitórias por hora');
  return { uids: wins, uid: wins[0], gid: g.gid, n: uids.length };
}
function creditWin(code) {
  const v = validateWin(code); if (!v) return;
  DATA.counted.push(v.gid); if (DATA.counted.length > 5000) DATA.counted.shift();
  for (const u of v.uids) {
    (DATA.hist[u] = DATA.hist[u] || []).push(Date.now());
    const pd = store.get(`rooms/${code}/players/${u}`) || {}, k = 'ranking/' + u, cur = store.get(k) || { uid: u, wins: 0 };
    store.set(k, { uid: u, name: String(pd.name || 'Jogador').slice(0, 14), av: pd.av && typeof pd.av.e === 'string' ? { e: pd.av.e.slice(0, 8), b: (pd.av.b | 0) % 10 } : null, wins: cur.wins + 1, last: Date.now() });
    notify(k, 'modified');
    if (v.n === 4) { const B = boxDoc(u); if (BC.grantSupreme(B, Date.now())) notify('boxes/' + u, 'modified'); }
  }
  saveData();
}
function guard(o, p) {
  const writes = ['set', 'update', 'delete', 'add'].includes(o.op);
  if (!writes) return;
  if (p === 'ranking' || p.startsWith('ranking/') || p === 'boxes' || p.startsWith('boxes/')) throw bad(403, 'ranking só o servidor altera');
  const uid = auth(o); if (!uid) throw bad(401, 'auth');
  if (p === 'profiles' || p.startsWith('profiles/')) {                // perfil público: só o dono escreve, tamanho limitado
    if (p !== 'profiles/' + uid || o.op === 'delete' || o.op === 'add') throw bad(403, 'perfil só do dono');
    if (JSON.stringify(o.data || {}).length > 3500) throw bad(413, 'perfil grande demais');
    o.data = Object.assign({}, o.data, { uid, seen: Date.now() });
  }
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
  if (o.op === 'beat') return boxBeat(o);
  if (o.op === 'openbox') return boxOpen(o);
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
    if (req.method === 'GET' && u.pathname === '/diag') { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ minRodadas: MIN_ROUND, minSegundos: MIN_SECS, rankingTotal: [...store.keys()].filter(k => k.startsWith('ranking/')).length, ultimasRecusas: REJ }, null, 1)); return; }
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
