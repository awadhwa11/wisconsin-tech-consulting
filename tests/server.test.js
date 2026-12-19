// Run with: node tests/server.test.js   (starts its own server on a temp database)
const { spawn } = require('child_process'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const PORT = 18000 + Math.floor(Math.random() * 1000), BASE = 'http://127.0.0.1:' + PORT;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fo-test-'));
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, PORT, DATA_DIR: dir, SETUP_CODE: 'testcode' }, stdio: 'pipe' });
function client() {
  let jar = '';
  return async (method, url, body, headers) => {
    const r = await fetch(BASE + url, { method, headers: { 'x-fo': '1', 'content-type': 'application/json', cookie: jar, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0];
    let json = null; try { json = await r.json(); } catch (e) {}
    return { status: r.status, json, headers: r.headers };
  };
}
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/healthz'); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  const admin = client(), ed = client(), viewer = client(), anon = client();
  await t('first admin needs the setup code', async () => {
    assert.strictEqual((await anon('GET', '/api/me')).json.needsSetup, true);
    assert.strictEqual((await admin('POST', '/api/setup', { code: 'wrong', name: 'A', email: 'a@x.co', password: 'longpassword1' })).status, 403);
    assert.strictEqual((await admin('POST', '/api/setup', { code: 'testcode', name: 'A', email: 'a@x.co', password: 'short' })).status, 400);
    assert.strictEqual((await admin('POST', '/api/setup', { code: 'testcode', name: 'Admin', email: 'A@x.co', password: 'longpassword1' })).status, 200);
    assert.strictEqual((await anon('POST', '/api/setup', { code: 'testcode', name: 'B', email: 'b@x.co', password: 'longpassword1' })).status, 409);
    assert.strictEqual((await admin('GET', '/api/me')).json.user.role, 'admin');
  });
  await t('everything needs a session; writes need the header', async () => {
    assert.strictEqual((await anon('GET', '/api/state')).status, 401);
    assert.strictEqual((await anon('PUT', '/api/records/portcos/p1', { data: { name: 'X' } })).status, 401);
    assert.strictEqual((await admin('PUT', '/api/records/portcos/p1', { data: { name: 'X' } }, { 'x-fo': '' })).status, 403);
    assert.strictEqual((await admin('PUT', '/api/records/portcos/p1', { data: { name: 'X' } }, { origin: 'https://evil.example' })).status, 403);
  });
  let edId;
  await t('invite, accept, roles', async () => {
    const inv = await admin('POST', '/api/users', { name: 'Ed', email: 'ed@x.co', role: 'editor' }); assert.strictEqual(inv.status, 200); edId = inv.json.id;
    assert.strictEqual((await admin('POST', '/api/users', { name: 'Ed', email: 'ed@x.co' })).status, 409);
    assert.strictEqual((await anon('GET', '/api/invite?token=' + inv.json.inviteToken)).json.email, 'ed@x.co');
    assert.strictEqual((await ed('POST', '/api/invite', { token: inv.json.inviteToken, password: 'editorpassword' })).status, 200);
    assert.strictEqual((await anon('POST', '/api/invite', { token: inv.json.inviteToken, password: 'editorpassword' })).status, 404); // single use
    const v = await admin('POST', '/api/users', { name: 'Vi', email: 'vi@x.co', role: 'viewer' });
    await viewer('POST', '/api/invite', { token: v.json.inviteToken, password: 'viewerpassword' });
    assert.strictEqual((await ed('GET', '/api/users')).status, 403);
    assert.strictEqual((await ed('POST', '/api/users', { name: 'Z', email: 'z@x.co' })).status, 403);
    assert.strictEqual((await viewer('PUT', '/api/records/portcos/p1', { data: { name: 'X' } })).status, 403);
    assert.strictEqual((await viewer('GET', '/api/state')).status, 200);
  });
  await t('records: create, update, conflict, delete, change feed', async () => {
    const a = await admin('PUT', '/api/records/portcos/p1', { data: { name: 'Acme' } }); assert.deepStrictEqual([a.status, a.json.v], [200, 1]);
    const b = await ed('PUT', '/api/records/portcos/p1', { base: 1, data: { name: 'Acme', ceo: 'Jo' } }); assert.strictEqual(b.json.v, 2);
    const c = await admin('PUT', '/api/records/portcos/p1', { base: 1, data: { name: 'Acme Inc' } }); // stale
    assert.strictEqual(c.status, 409); assert.deepStrictEqual(c.json.current.data, { name: 'Acme', ceo: 'Jo' }); assert.strictEqual(c.json.current.v, 2);
    assert.strictEqual((await ed('PUT', '/api/records/portcos/p1', { data: { name: 'dup' } })).status, 409); // create over existing
    const st = await viewer('GET', '/api/state'); assert.strictEqual(st.json.records.length, 1); assert.strictEqual(st.json.team.length, 3);
    const ch = await admin('GET', '/api/changes?since=' + a.json.rev); assert.strictEqual(ch.json.changes.length, 1); assert.strictEqual(ch.json.changes[0].by, 'Ed');
    assert.strictEqual((await admin('DELETE', '/api/records/portcos/p1', { base: 1 })).status, 409);
    const d = await admin('DELETE', '/api/records/portcos/p1', { base: 2 }); assert.strictEqual(d.status, 200);
    assert.strictEqual((await admin('GET', '/api/changes?since=' + b.json.rev)).json.changes[0].deleted, true);
    assert.strictEqual((await ed('PUT', '/api/records/portcos/p1', { base: 2, data: { name: 'late edit' } })).json.current.deleted, true);
    assert.strictEqual((await ed('PUT', '/api/records/nope/p1', { data: {} })).status, 404);
    assert.strictEqual((await ed('PUT', '/api/records/portcos/' + encodeURIComponent('../x'), { data: {} })).status, 400);
    assert.strictEqual((await ed('PUT', '/api/records/portcos/big', { data: { x: 'y'.repeat(400000) } })).status, 413);
  });
  await t('triage inbox is private to each person', async () => {
    await ed('PUT', '/api/records/inbox/m1', { data: { subject: 'private to Ed' } });
    await admin('PUT', '/api/records/inbox/m1', { data: { subject: 'private to Admin' } }); // same id, different owner
    const mine = r => r.json.records.filter(x => x.col === 'inbox').map(x => x.data.subject);
    assert.deepStrictEqual(mine(await ed('GET', '/api/state')), ['private to Ed']);
    assert.deepStrictEqual(mine(await admin('GET', '/api/state')), ['private to Admin']);
    assert.strictEqual((await admin('GET', '/api/changes?since=0')).json.changes.some(x => x.data && x.data.subject === 'private to Ed'), false);
    assert.strictEqual((await admin('GET', '/api/admin/export')).json.records.some(x => x.col === 'inbox'), false);
  });
  await t('admin controls: role change, turn off, last admin, new link', async () => {
    assert.strictEqual((await admin('PATCH', '/api/users/' + edId, { active: false })).status, 200);
    assert.strictEqual((await ed('GET', '/api/state')).status, 401); // signed out everywhere at once
    assert.strictEqual((await ed('POST', '/api/login', { email: 'ed@x.co', password: 'editorpassword' })).status, 401);
    await admin('PATCH', '/api/users/' + edId, { active: true });
    const link = await admin('POST', '/api/users/' + edId + '/reset'); assert.ok(link.json.inviteToken);
    await ed('POST', '/api/invite', { token: link.json.inviteToken, password: 'anewpassword1' });
    assert.strictEqual((await ed('POST', '/api/login', { email: 'ED@x.co ', password: 'anewpassword1' })).status, 200);
    const me = (await admin('GET', '/api/me')).json.user.id;
    assert.strictEqual((await admin('PATCH', '/api/users/' + me, { role: 'viewer' })).status, 409);
    assert.ok((await admin('GET', '/api/activity')).json.activity.length >= 6);
  });
  await t('login throttling and sign out', async () => {
    const x = client(); let last;
    for (let i = 0; i < 9; i++) last = await x('POST', '/api/login', { email: 'vi@x.co', password: 'wrongwrongwrong' });
    assert.strictEqual(last.status, 429);
    await admin('POST', '/api/logout'); assert.strictEqual((await admin('GET', '/api/state')).status, 401);
  });
  await t('static files: app is served, server files and database are not', async () => {
    const ok = await fetch(BASE + '/'); assert.strictEqual(ok.status, 200); assert.ok(ok.headers.get('content-security-policy'));
    for (const p of ['/server/server.js', '/data/fund-ops.db', '/tests/parse.test.js', '/js/../server/server.js', '/js/%2e%2e/server/server.js', '/README.md'])
      assert.strictEqual((await fetch(BASE + p)).status, 404, p);
    assert.strictEqual((await fetch(BASE + '/js/parse.js')).status, 200);
  });
  await t('daily backup file exists', async () => { assert.strictEqual(fs.readdirSync(path.join(dir, 'backups')).length, 1); });
  console.log('\n' + n + ' server test groups passed');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { srv.kill(); setTimeout(() => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(); }, 300); });
