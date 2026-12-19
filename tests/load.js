// Load check: 20 people signed in at once, each polling and saving for a while.
// Run with: node tests/load.js   (starts its own server on a temp database)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const PORT = 17000 + Math.floor(Math.random() * 900), BASE = 'http://127.0.0.1:' + PORT, USERS = +process.env.USERS || 20, SECONDS = +process.env.SECONDS || 20;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fo-load-'));
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: { ...process.env, PORT, DATA_DIR: dir, SETUP_CODE: 'load' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client() { let jar = ''; return async (m, u, b) => { const t = performance.now(); const r = await fetch(BASE + u, { method: m, headers: { 'x-fo': '1', 'content-type': 'application/json', cookie: jar }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; const json = await r.json().catch(() => ({})); return { status: r.status, json, ms: performance.now() - t }; }; }
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/healthz'); break; } catch (e) { await sleep(100); } }
  const admin = client(); await admin('POST', '/api/setup', { code: 'load', name: 'Admin', email: 'admin@x.co', password: 'longpassword1' });
  // A realistic amount of data: 40 companies with 5 years of quarters, 600 contacts, 400 deals.
  const fin = Array.from({ length: 20 }, (_, i) => ({ quarter: (2022 + Math.floor(i / 4)) + '-Q' + (i % 4 + 1), revenue: 1e5 * i, expenses: 2e5, netIncome: -1e5, cash: 1e6, budgetRevenue: 1e5, budgetExpenses: 2e5, source: 'statement.pdf' }));
  const hc = Object.fromEntries(fin.map(f => [f.quarter, { total: 20, wi: 15, payroll: 300000, receivedOn: '2026-01-01' }]));
  for (let i = 0; i < 40; i++) await admin('PUT', '/api/records/portcos/p' + i, { data: { id: 'p' + i, name: 'Company ' + i, ceo: 'CEO ' + i, email: 'ceo@c' + i + '.example', description: 'x'.repeat(200), execSummary: 'y'.repeat(1200), tags: ['software'], fin, hc, requests: {} } });
  for (let i = 0; i < 600; i++) await admin('PUT', '/api/records/contacts/c' + i, { data: { id: 'c' + i, name: 'Contact ' + i, org: 'Org ' + i, email: 'p@o' + i + '.example', type: 'investor', interests: ['software'], notes: '' } });
  for (let i = 0; i < 400; i++) await admin('PUT', '/api/records/deals/d' + i, { data: { id: 'd' + i, company: 'Startup ' + i, contact: 'Founder', email: 'f@s' + i + '.example', message: 'z'.repeat(1500), stage: 'new', criteria: {}, history: [] } });
  const people = [admin];
  for (let i = 1; i < USERS; i++) { const inv = await admin('POST', '/api/users', { name: 'User ' + i, email: 'u' + i + '@x.co', role: 'editor' }); const c = client(); await c('POST', '/api/invite', { token: inv.json.inviteToken, password: 'longpassword' + i }); people.push(c); }
  const lat = { state: [], changes: [], write: [] }; let conflicts = 0, errors = 0, writes = 0;
  const end = Date.now() + SECONDS * 1000;
  await Promise.all(people.map(async (c, u) => {
    const st = await c('GET', '/api/state'); lat.state.push(st.ms); let rev = st.json.rev; const v = {};
    st.json.records.forEach(r => { v[r.col + '/' + r.id] = r.v; });
    while (Date.now() < end) {
      // Far busier than real use: every person saves about once a second and polls every two (the app polls every eight).
      const key = Math.random() < 0.3 ? 'portcos/p' + Math.floor(Math.random() * 40) : 'deals/d' + Math.floor(Math.random() * 400);
      const w = await c('PUT', '/api/records/' + key, { base: v[key], data: { id: key.split('/')[1], name: 'edited by ' + u, at: Date.now(), fin, hc } }); lat.write.push(w.ms); writes++;
      if (w.status === 200) v[key] = w.json.v; else if (w.status === 409) { conflicts++; v[key] = w.json.current.v; } else errors++;
      await sleep(500 + Math.random() * 1000);
      const ch = await c('GET', '/api/changes?since=' + rev); lat.changes.push(ch.ms); if (ch.status !== 200) errors++; else { rev = ch.json.rev; ch.json.changes.forEach(r => { v[r.col + '/' + r.id] = r.v; }); }
    }
  }));
  const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) + ' ms';
  const size = (await (await fetch(BASE + '/healthz')).text(), fs.statSync(path.join(dir, 'fund-ops.db')).size);
  console.log(`${USERS} people for ${SECONDS}s, 1,041 records loaded`);
  console.log(`full load of all data:  median ${pct(lat.state, 0.5)}, slowest ${pct(lat.state, 1)}`);
  console.log(`saves:   ${writes} (${(writes / SECONDS).toFixed(1)}/s), median ${pct(lat.write, 0.5)}, 95th percentile ${pct(lat.write, 0.95)}, slowest ${pct(lat.write, 1)}`);
  console.log(`polls:   ${lat.changes.length}, median ${pct(lat.changes, 0.5)}, 95th percentile ${pct(lat.changes, 0.95)}`);
  console.log(`conflicts detected and returned for merging: ${conflicts}; errors: ${errors}; database file: ${(size / 1048576).toFixed(1)} MB; server memory: see below`);
  if (errors) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { try { console.log('server memory (RSS): ' + (parseInt(fs.readFileSync('/proc/' + srv.pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024).toFixed(0) + ' MB'); } catch (e) {} srv.kill(); setTimeout(() => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(); }, 300); });
