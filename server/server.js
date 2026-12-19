#!/usr/bin/env node
/* Fund ops toolkit server. Serves the app and a small JSON API backed by SQLite.
   No npm packages: needs only Node 22.13 or newer.

     node server/server.js

   Environment:
     PORT         port to listen on (default 8787)
     DATA_DIR     where the database and backups live (default ./data)
     SETUP_CODE   code required to create the first admin (default: printed at first start)
     TRUST_PROXY  set to 1 when running behind a platform's HTTPS proxy (Render, Fly, Railway, nginx)
*/
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
process.removeAllListeners('warning'); // node:sqlite prints an "experimental" notice on Node 22
const { DatabaseSync } = require('node:sqlite');

const PORT = +(process.env.PORT || 8787);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const SESSION_DAYS = 30, INVITE_DAYS = 7, MAX_BODY = 1024 * 1024, MAX_RECORD = 300 * 1024, BACKUPS_KEPT = 14;
// Shared collections, and the ones each person keeps to themselves.
const SHARED = ['settings', 'portcos', 'contacts', 'corpNotes', 'posts', 'siteRequests', 'deals', 'siteDone', 'outreachLog'];
const PRIVATE = ['inbox'];
const ROLES = ['admin', 'editor', 'viewer'];

fs.mkdirSync(path.join(DATA_DIR, 'backups'), { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'fund-ops.db'));
db.exec(`
  PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, pass TEXT, active INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS invites (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS records (col TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, v INTEGER NOT NULL, rev INTEGER NOT NULL, created_rev INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, by_user TEXT, at TEXT, PRIMARY KEY (col, id, owner));
  CREATE INDEX IF NOT EXISTS records_rev ON records(rev);
  CREATE TABLE IF NOT EXISTS activity (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, user_name TEXT, action TEXT NOT NULL, col TEXT, rec_id TEXT, label TEXT);
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  INSERT OR IGNORE INTO meta (k, v) VALUES ('rev', '0');
`);
const q = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'), userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  users: db.prepare('SELECT id, email, name, role, active, created, pass IS NOT NULL AS joined FROM users ORDER BY created'),
  userCount: db.prepare('SELECT COUNT(*) AS n FROM users'), adminCount: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1"),
  insUser: db.prepare('INSERT INTO users (id, email, name, role, pass, active, created) VALUES (?, ?, ?, ?, ?, 1, ?)'),
  session: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1'),
  insSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)'), delSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  delUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'), touchSession: db.prepare('UPDATE sessions SET expires = ? WHERE token_hash = ?'),
  insInvite: db.prepare('INSERT INTO invites (token_hash, user_id, expires) VALUES (?, ?, ?)'), invite: db.prepare('SELECT * FROM invites WHERE token_hash = ? AND expires > ?'), delInvites: db.prepare('DELETE FROM invites WHERE user_id = ?'),
  rec: db.prepare('SELECT * FROM records WHERE col = ? AND id = ? AND owner = ?'),
  insRec: db.prepare('INSERT INTO records (col, id, owner, data, v, rev, created_rev, deleted, by_user, at) VALUES (?, ?, ?, ?, 1, ?, ?, 0, ?, ?)'),
  updRec: db.prepare('UPDATE records SET data = ?, v = ?, rev = ?, deleted = ?, by_user = ?, at = ? WHERE col = ? AND id = ? AND owner = ?'),
  all: db.prepare("SELECT col, id, data, v, created_rev, by_user FROM records WHERE deleted = 0 AND (owner = '' OR owner = ?)"),
  since: db.prepare("SELECT col, id, data, v, created_rev, deleted, by_user FROM records WHERE rev > ? AND (owner = '' OR owner = ?) ORDER BY rev"),
  rev: db.prepare("SELECT v FROM meta WHERE k = 'rev'"), setRev: db.prepare("UPDATE meta SET v = ? WHERE k = 'rev'"),
  log: db.prepare('INSERT INTO activity (at, user_id, user_name, action, col, rec_id, label) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  activity: db.prepare('SELECT at, user_name, action, col, label FROM activity ORDER BY n DESC LIMIT ?'),
  meta: db.prepare('SELECT v FROM meta WHERE k = ?'), setMeta: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
  purge: db.prepare('DELETE FROM sessions WHERE expires < ?'), purgeInv: db.prepare('DELETE FROM invites WHERE expires < ?'), trimLog: db.prepare('DELETE FROM activity WHERE n < (SELECT MAX(n) FROM activity) - 20000')
};
const now = () => new Date().toISOString();
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const uid = () => crypto.randomBytes(9).toString('base64url');
const currentRev = () => +q.rev.get().v;
function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

// ---------- passwords ----------
function hashPassword(pw) {
  return new Promise((res, rej) => { const salt = crypto.randomBytes(16); crypto.scrypt(pw, salt, 64, (e, key) => e ? rej(e) : res('scrypt$' + salt.toString('hex') + '$' + key.toString('hex'))); });
}
function checkPassword(pw, stored) {
  return new Promise(res => {
    const [, salt, hash] = String(stored || 'scrypt$00$00').split('$');
    crypto.scrypt(pw, Buffer.from(salt, 'hex'), 64, (e, key) => { const want = Buffer.from(hash, 'hex'); res(!e && want.length === key.length && crypto.timingSafeEqual(want, key)); });
  });
}
const badPassword = pw => typeof pw !== 'string' || pw.length < 10 ? 'Use a password of at least 10 characters.' : pw.length > 200 ? 'That password is too long.' : null;
const cleanEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;

// ---------- first run ----------
let setupCode = process.env.SETUP_CODE || (q.meta.get('setup_code') || {}).v;
if (!q.userCount.get().n) {
  if (!setupCode) { setupCode = crypto.randomBytes(6).toString('hex'); q.setMeta.run('setup_code', setupCode); }
  console.log('\nNo accounts yet. Open the site and create the first admin with this setup code: ' + setupCode + '\n');
}

// ---------- login throttling (in memory; resets on restart) ----------
const attempts = new Map();
function throttled(key) { const a = attempts.get(key); return a && a.n >= 8 && a.until > Date.now(); }
function failed(key) { const a = attempts.get(key); if (!a || a.until < Date.now()) attempts.set(key, { n: 1, until: Date.now() + 15 * 60e3 }); else a.n++; }
setInterval(() => { const t = Date.now(); for (const [k, a] of attempts) if (a.until < t) attempts.delete(k); q.purge.run(t); q.purgeInv.run(t); }, 10 * 60e3).unref();

// ---------- backups: one consistent copy a day, newest 14 kept ----------
function backup() {
  try {
    const dir = path.join(DATA_DIR, 'backups'), file = path.join(dir, 'fund-ops-' + now().slice(0, 10) + '.db');
    if (!fs.existsSync(file)) db.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'");
    const old = fs.readdirSync(dir).filter(f => /^fund-ops-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().reverse().slice(BACKUPS_KEPT);
    old.forEach(f => fs.unlinkSync(path.join(dir, f)));
    q.trimLog.run();
  } catch (e) { console.error('Backup failed:', e.message); }
}
backup(); setInterval(backup, 6 * 3600e3).unref();

// ---------- http helpers ----------
class HttpError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};
function send(res, status, body, headers) {
  const data = body == null ? '' : JSON.stringify(body);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC, headers)); res.end(data);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'That is too much data for one request.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new HttpError(400, 'The request was not valid JSON.')); } });
    req.on('error', reject);
  });
}
const isHttps = req => TRUST_PROXY ? (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' : !!req.socket.encrypted;
const clientIp = req => (TRUST_PROXY && (req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
function cookie(req, name) { const m = ('; ' + (req.headers.cookie || '')).match(new RegExp('; ' + name + '=([^;]+)')); return m ? m[1] : null; }
function sessionCookie(req, value, maxAge) { return 'fo_session=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (isHttps(req) ? '; Secure' : ''); }
function startSession(req, userId) {
  const t = token(); q.insSession.run(sha(t), userId, Date.now() + SESSION_DAYS * 864e5);
  return { 'Set-Cookie': sessionCookie(req, t, SESSION_DAYS * 86400) };
}
function auth(req) {
  const t = cookie(req, 'fo_session'); if (!t) return null;
  const h = sha(t), u = q.session.get(h, Date.now()); if (!u) return null;
  if (Math.random() < 0.02) q.touchSession.run(Date.now() + SESSION_DAYS * 864e5, h); // sliding expiry
  return u;
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role });
const need = (u, ...roles) => { if (!u) throw new HttpError(401, 'Sign in to continue.'); if (roles.length && !roles.includes(u.role)) throw new HttpError(403, roles.includes('editor') ? 'Your account can view but not change things. Ask an admin for edit access.' : 'Only an admin can do that.'); return u; };
function labelOf(col, id, data) { return String((data && (data.name || data.company || data.org || data.subject || data.fundName || (data.text || data.problem || '').slice(0, 60))) || id).slice(0, 120); }
function invite(userId) { const t = token(); q.delInvites.run(userId); q.insInvite.run(sha(t), userId, Date.now() + INVITE_DAYS * 864e5); return t; }

// ---------- records ----------
function writeRecord(user, col, id, body, del) {
  const priv = PRIVATE.includes(col);
  if (!priv && !SHARED.includes(col)) throw new HttpError(404, 'Unknown collection.');
  if (!/^[\w.-]{1,64}$/.test(id)) throw new HttpError(400, 'Bad record id.');
  need(user, 'admin', 'editor');
  const owner = priv ? user.id : '', base = +body.base || 0;
  let json = null;
  if (!del) {
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw new HttpError(400, 'A record must be an object.');
    json = JSON.stringify(body.data);
    if (json.length > MAX_RECORD) throw new HttpError(413, 'That record is too large to save.');
  }
  return tx(() => {
    const row = q.rec.get(col, id, owner), live = row && !row.deleted;
    if (live && base !== row.v) throw new HttpError(409, 'Someone else changed this first.', { current: { v: row.v, data: JSON.parse(row.data), by: row.by_user } });
    if (!live && (base > 0 || del)) { if (del) return { v: row ? row.v : 0, rev: currentRev() }; throw new HttpError(409, 'This was deleted by someone else.', { current: { deleted: true, v: row ? row.v : 0 } }); }
    const rev = currentRev() + 1, at = now();
    q.setRev.run(String(rev));
    let v = 1;
    if (!row) q.insRec.run(col, id, owner, json, rev, rev, user.name, at);
    else { v = row.v + 1; q.updRec.run(del ? row.data : json, v, rev, del ? 1 : 0, user.name, at, col, id, owner); }
    if (!priv) q.log.run(at, user.id, user.name, del ? 'deleted' : row && live ? 'updated' : 'added', col, id, labelOf(col, id, del ? JSON.parse(row.data) : body.data));
    return { v, rev };
  });
}
const pack = r => ({ col: r.col, id: r.id, v: r.v, c: r.created_rev, by: r.by_user, deleted: r.deleted ? true : undefined, data: r.deleted ? undefined : JSON.parse(r.data) });

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (m !== 'GET') {
    // Cross-site requests cannot set this header without a CORS preflight, which is never granted.
    if (req.headers['x-fo'] !== '1') throw new HttpError(403, 'Request blocked.');
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'Request blocked.');
  }
  const user = auth(req);

  if (p === '/api/me' && m === 'GET') return send(res, 200, { user: user ? publicUser(user) : null, needsSetup: !q.userCount.get().n });

  if (p === '/api/setup' && m === 'POST') {
    if (q.userCount.get().n) throw new HttpError(409, 'Setup is already done. Sign in instead.');
    const b = await readJson(req), ip = 'setup|' + clientIp(req);
    if (throttled(ip)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    if (!setupCode || String(b.code || '').trim() !== setupCode) { failed(ip); throw new HttpError(403, 'That setup code is not right. It is printed in the server log.'); }
    const email = cleanEmail(b.email), name = String(b.name || '').trim().slice(0, 100);
    if (!validEmail(email) || !name) throw new HttpError(400, 'Enter your name and a valid email address.');
    if (badPassword(b.password)) throw new HttpError(400, badPassword(b.password));
    const id = uid(); q.insUser.run(id, email, name, 'admin', await hashPassword(b.password), now());
    q.log.run(now(), id, name, 'created the first admin account', null, null, null);
    return send(res, 200, { user: publicUser(q.userById.get(id)) }, startSession(req, id));
  }
  if (p === '/api/login' && m === 'POST') {
    const b = await readJson(req), email = cleanEmail(b.email), key = clientIp(req) + '|' + email;
    if (throttled(key)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const u = q.userByEmail.get(email);
    const ok = await checkPassword(String(b.password || ''), u && u.pass); // always runs, so timing does not reveal who has an account
    if (!u || !u.pass || !u.active || !ok) { failed(key); throw new HttpError(401, 'That email and password do not match an active account.'); }
    attempts.delete(key);
    return send(res, 200, { user: publicUser(u) }, startSession(req, u.id));
  }
  if (p === '/api/logout' && m === 'POST') {
    const t = cookie(req, 'fo_session'); if (t) q.delSession.run(sha(t));
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (p === '/api/invite' && m === 'GET') {
    const inv = q.invite.get(sha(url.searchParams.get('token') || ''), Date.now());
    if (!inv) throw new HttpError(404, 'This link has expired or was already used. Ask an admin for a new one.');
    const u = q.userById.get(inv.user_id); return send(res, 200, { name: u.name, email: u.email });
  }
  if (p === '/api/invite' && m === 'POST') {
    const b = await readJson(req), inv = q.invite.get(sha(String(b.token || '')), Date.now());
    if (!inv) throw new HttpError(404, 'This link has expired or was already used. Ask an admin for a new one.');
    if (badPassword(b.password)) throw new HttpError(400, badPassword(b.password));
    const pass = await hashPassword(b.password);
    db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(pass, inv.user_id); q.delInvites.run(inv.user_id); q.delUserSessions.run(inv.user_id);
    const u = q.userById.get(inv.user_id);
    if (!u.active) throw new HttpError(403, 'This account is turned off.');
    q.log.run(now(), u.id, u.name, 'set a password', null, null, null);
    return send(res, 200, { user: publicUser(u) }, startSession(req, u.id));
  }

  need(user);
  if (p === '/api/state' && m === 'GET') {
    return send(res, 200, { rev: currentRev(), records: q.all.all(user.id).map(pack), team: q.users.all().filter(u => u.active).map(u => ({ id: u.id, name: u.name })) });
  }
  if (p === '/api/changes' && m === 'GET') {
    const since = +url.searchParams.get('since') || 0, rev = currentRev();
    return send(res, 200, { rev, changes: rev > since ? q.since.all(since, user.id).map(pack) : [] });
  }
  let mt = p.match(/^\/api\/records\/([\w]+)\/([^/]+)$/);
  if (mt && (m === 'PUT' || m === 'DELETE')) return send(res, 200, writeRecord(user, mt[1], decodeURIComponent(mt[2]), await readJson(req), m === 'DELETE'));
  if (p === '/api/activity' && m === 'GET') return send(res, 200, { activity: q.activity.all(Math.min(500, +url.searchParams.get('limit') || 100)) });
  if (p === '/api/password' && m === 'POST') {
    const b = await readJson(req);
    if (!(await checkPassword(String(b.current || ''), user.pass))) throw new HttpError(403, 'Your current password is not right.');
    if (badPassword(b.password)) throw new HttpError(400, badPassword(b.password));
    db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(b.password), user.id);
    q.delUserSessions.run(user.id);
    return send(res, 200, { ok: true }, startSession(req, user.id));
  }

  // ----- admin -----
  if (p === '/api/users' && m === 'GET') { need(user, 'admin'); return send(res, 200, { users: q.users.all() }); }
  if (p === '/api/users' && m === 'POST') {
    need(user, 'admin');
    const b = await readJson(req), email = cleanEmail(b.email), name = String(b.name || '').trim().slice(0, 100), role = ROLES.includes(b.role) ? b.role : 'editor';
    if (!validEmail(email) || !name) throw new HttpError(400, 'Enter a name and a valid email address.');
    if (q.userByEmail.get(email)) throw new HttpError(409, 'Someone with that email already has an account.');
    const id = uid(); q.insUser.run(id, email, name, role, null, now());
    q.log.run(now(), user.id, user.name, 'invited ' + name + ' as ' + role, null, null, null);
    return send(res, 200, { id, inviteToken: invite(id) });
  }
  mt = p.match(/^\/api\/users\/([\w-]+)(\/reset)?$/);
  if (mt && (m === 'PATCH' || m === 'POST')) {
    need(user, 'admin');
    const target = q.userById.get(mt[1]); if (!target) throw new HttpError(404, 'No such person.');
    if (mt[2]) { // new sign-in link (first invite or forgotten password)
      q.log.run(now(), user.id, user.name, 'made a new sign-in link for ' + target.name, null, null, null);
      return send(res, 200, { inviteToken: invite(target.id) });
    }
    const b = await readJson(req);
    const role = ROLES.includes(b.role) ? b.role : target.role, active = b.active == null ? target.active : b.active ? 1 : 0;
    const losingAdmin = target.role === 'admin' && target.active && (role !== 'admin' || !active);
    if (losingAdmin && q.adminCount.get().n <= 1) throw new HttpError(409, 'There has to be at least one active admin.');
    db.prepare('UPDATE users SET role = ?, active = ? WHERE id = ?').run(role, active, target.id);
    if (!active) { q.delUserSessions.run(target.id); q.delInvites.run(target.id); }
    q.log.run(now(), user.id, user.name, (!active ? 'turned off the account of ' : active && !target.active ? 'turned on the account of ' : 'made ' + role + ': ') + target.name, null, null, null);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/export' && m === 'GET') {
    need(user, 'admin');
    const rows = db.prepare("SELECT col, id, data FROM records WHERE deleted = 0 AND owner = ''").all();
    return send(res, 200, { exported: now(), records: rows.map(r => ({ col: r.col, id: r.id, data: JSON.parse(r.data) })), users: q.users.all().map(u => ({ name: u.name, email: u.email, role: u.role, active: !!u.active })) },
      { 'Content-Disposition': 'attachment; filename="fund-ops-export-' + now().slice(0, 10) + '.json"' });
  }
  throw new HttpError(404, 'Not found.');
}

// ---------- static files ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  // Only the app itself is public. The server code, database and tests are never served.
  if (p !== '/index.html' && !/^\/(css|js|vendor)\//.test(p)) return send(res, 404, { error: 'Not found.' });
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 404, { error: 'Not found.' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'Not found.' });
    res.writeHead(200, Object.assign({ 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache' }, SEC));
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch (e) { return send(res, 400, { error: 'Bad request.' }); }
  if (url.pathname === '/healthz') return send(res, 200, { ok: true });
  if (!url.pathname.startsWith('/api/')) return req.method === 'GET' || req.method === 'HEAD' ? serveStatic(req, res, url) : send(res, 405, { error: 'Not allowed.' });
  api(req, res, url).catch(e => {
    if (e instanceof HttpError) return send(res, e.status, Object.assign({ error: e.message }, e.extra));
    console.error(e); send(res, 500, { error: 'The server hit a problem. Nothing was changed.' });
  });
});
server.listen(PORT, () => console.log('Fund ops toolkit is running on port ' + PORT + '. Data folder: ' + DATA_DIR));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); });
