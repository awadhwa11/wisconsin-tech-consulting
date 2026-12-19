// Team mode browser test: real server, two or three people signed in at once. Run with: node tests/team.js
const { chromium } = require('playwright');
const { spawn } = require('child_process'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const PORT = 19000 + Math.floor(Math.random() * 900), BASE = 'http://127.0.0.1:' + PORT, root = path.resolve(__dirname, '..'), shots = process.env.SHOTS;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fo-team-'));
const srv = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { env: { ...process.env, PORT, DATA_DIR: dir, SETUP_CODE: 'teamtest' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const step = name => console.log('ok  ' + (++n) + '. ' + name);
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/healthz'); break; } catch (e) { await sleep(100); } }
  const browser = await chromium.launch(), errors = [];
  const person = async () => { const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/40[139]|429|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); }); p.on('dialog', d => d.accept()); return p; };
  const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, name + '.png') }); };
  const saved = p => p.waitForFunction(() => FO.sync.status === 'saved' && document.getElementById('sync-status'), null, { timeout: 20000 });
  const server = async p => (await p.evaluate(async () => (await FO.sync.call('GET', '/api/state')).json.records));

  const admin = await person();
  await admin.goto(BASE); await admin.getByLabel('Setup code').fill('teamtest'); await admin.getByLabel('Your name').fill('Avery Admin'); await admin.getByLabel('Email').fill('avery@wtc.example'); await admin.getByLabel(/Password/).fill('correct horse battery');
  await shot(admin, 'team-setup'); await admin.getByRole('button', { name: 'Create admin account' }).click();
  await admin.getByText('Explore with sample data').click(); await saved(admin);
  assert.strictEqual((await server(admin)).filter(r => r.col === 'portcos').length, 5); step('first admin set up; sample data saved to the server as separate records');

  await admin.goto(BASE + '/#team'); await admin.getByLabel('Name', { exact: true }).fill('Eli Editor'); await admin.getByLabel('Email', { exact: true }).fill('eli@wtc.example');
  await admin.getByRole('button', { name: 'Add and get sign-in link' }).click();
  const link = await admin.locator('.modal pre.code').innerText(); await shot(admin, 'team-invite'); await admin.getByRole('button', { name: 'Done' }).click();
  const eli = await person(); await eli.goto(link); await eli.getByLabel(/Password/).fill('another long password'); await eli.getByRole('button', { name: 'Save password and sign in' }).click();
  await eli.waitForSelector('.steps'); assert.strictEqual(await eli.evaluate(() => FO.state.portcos.length), 5); step('invited editor joins by link and sees the shared data');
  assert.strictEqual(await admin.evaluate(() => FO.state.inbox.length), 8); assert.strictEqual(await eli.evaluate(() => FO.state.inbox.length), 0); step('email triage is private: admin has 8 emails, editor has none');

  // Editor types a number in the reporting table; admin's open screen picks it up.
  await admin.goto(BASE + '/#reporting'); await admin.waitForSelector('input.cell');
  await eli.goto(BASE + '/#reporting'); await eli.locator('input.cell').first().fill('23'); await eli.locator('input.cell').first().blur(); await saved(eli);
  await admin.waitForFunction(() => document.querySelector('input.cell').value === '23', null, { timeout: 15000 }); await shot(admin, 'team-live'); step('a change by one person appears on the other screen without reloading');

  // Both edit the same company at the same moment, different fields: both must survive.
  await Promise.all([admin.evaluate(() => { const p = FO.state.portcos[0]; p.hc[FO.q()].wi = 19; FO.save(); }), eli.evaluate(() => { const p = FO.state.portcos[0]; p.news = 'signed a second customer'; p.fin.push({ quarter: '2030-Q1', revenue: 1 }); FO.save(); })]);
  await saved(admin); await saved(eli); await sleep(9000);
  const lake = (await server(admin)).find(r => r.col === 'portcos' && r.data.name === 'Lakebed Robotics').data;
  assert.deepStrictEqual([lake.hc[await admin.evaluate(() => FO.q())].total, lake.hc[await admin.evaluate(() => FO.q())].wi, lake.news, lake.fin.some(f => f.quarter === '2030-Q1')], [23, 19, 'signed a second customer', true]);
  for (const p of [admin, eli]) assert.strictEqual(await p.evaluate(() => JSON.stringify([FO.state.portcos[0].hc[FO.q()].wi, FO.state.portcos[0].news])), '[19,"signed a second customer"]');
  step('simultaneous edits to different fields of one record are merged, nothing lost');

  // Same field at the same moment: one wins, the other person is told.
  await Promise.all([admin.evaluate(() => { FO.state.portcos[1].ceo = 'From Admin'; FO.save(); }), eli.evaluate(() => { FO.state.portcos[1].ceo = 'From Eli'; FO.save(); })]);
  await saved(admin); await saved(eli); await sleep(9000);
  const ceo = (await server(admin)).find(r => r.col === 'portcos' && r.data.name === 'Cranberry Health').data.ceo;
  assert.ok(['From Admin', 'From Eli'].includes(ceo)); for (const p of [admin, eli]) assert.strictEqual(await p.evaluate(() => FO.state.portcos[1].ceo), ceo);
  step('simultaneous edits to the same field: both screens end on the same value (' + ceo + ')');

  // Delete vs edit.
  const cid = await admin.evaluate(() => FO.state.contacts[0].id);
  await eli.evaluate(id => { FO.state.contacts.find(c => c.id === id).notes = 'met at conference'; FO.save(); }, cid); await saved(eli);
  await admin.evaluate(id => { FO.state.contacts = FO.state.contacts.filter(c => c.id !== id); FO.save(); }, cid); await saved(admin);
  assert.strictEqual(await admin.evaluate(id => (FO.state.contacts.find(c => c.id === id) || {}).notes, cid), 'met at conference'); step('deleting something a teammate just edited is refused and their edit is kept');

  // View-only account.
  await admin.goto(BASE + '/#team'); await admin.getByLabel('Name', { exact: true }).fill('Val Viewer'); await admin.getByLabel('Email', { exact: true }).fill('val@wtc.example'); await admin.locator('label.field', { hasText: 'Access' }).locator('select').selectOption('viewer');
  await admin.getByRole('button', { name: 'Add and get sign-in link' }).click(); const vlink = await admin.locator('.modal pre.code').innerText(); await admin.getByRole('button', { name: 'Done' }).click();
  const val = await person(); await val.goto(vlink); await val.getByLabel(/Password/).fill('viewer long password'); await val.getByRole('button', { name: 'Save password and sign in' }).click(); await val.waitForSelector('.steps');
  await val.evaluate(() => { FO.state.portcos[0].name = 'Hacked'; FO.save(); }); await sleep(800);
  assert.strictEqual(await val.evaluate(() => FO.state.portcos[0].name), 'Lakebed Robotics'); assert.ok(!(await server(admin)).some(r => r.data.name === 'Hacked'));
  assert.strictEqual(await val.locator('.nav-link', { hasText: 'Team and activity' }).count(), 1); step('view-only account cannot change anything');

  // Tools still work under the server's content security policy.
  await eli.goto(BASE + '/#reporting'); await eli.waitForSelector('input.cell');
  const [dl] = await Promise.all([eli.waitForEvent('download'), eli.getByRole('button', { name: 'Download spreadsheet' }).click()]); assert.ok(fs.statSync(await dl.path()).size > 5000);
  await eli.goto(BASE + '/#dashboard'); await eli.waitForSelector('.detail');
  await eli.locator('.detail input[type=file]').setInputFiles([path.join(root, 'tests', 'fixtures', 'pl-budget.csv'), path.join(root, 'tests', 'fixtures', 'balance-sheet.pdf')]); await eli.waitForSelector('.modal');
  assert.strictEqual((await eli.locator('.modal input').evaluateAll(els => els.map(e => e.value)))[3], '$1,950,000'); await eli.getByRole('button', { name: 'Save quarter' }).click(); await saved(eli);
  step('Excel export and PDF reading work when served with the strict security policy');

  // Offline: change is kept and sent when the connection returns.
  await eli.context().setOffline(true); await eli.evaluate(() => { FO.state.portcos[2].news = 'typed while offline'; FO.save(); });
  await eli.waitForFunction(() => FO.sync.status === 'offline', null, { timeout: 10000 }); await shot(eli, 'team-offline');
  await eli.context().setOffline(false); await saved(eli);
  assert.strictEqual((await server(admin)).find(r => r.data.name === 'Driftless Software').data.news, 'typed while offline'); step('a change made offline is held and saved when the connection returns');

  // Persistence across reload and sign out; activity log.
  await eli.reload(); await eli.waitForSelector('.view'); assert.strictEqual(await eli.evaluate(() => FO.state.portcos[2].news), 'typed while offline');
  await admin.goto(BASE + '/#team'); await admin.waitForSelector('text=Recent activity'); await admin.waitForFunction(() => document.querySelectorAll('.card table.grid tbody tr').length > 10); await shot(admin, 'team-page');
  assert.ok(await admin.locator('tr', { hasText: 'Eli Editor updated company: Lakebed Robotics' }).count() >= 1);
  await eli.getByRole('button', { name: 'Sign out' }).click(); await eli.waitForSelector('.auth-card'); await shot(eli, 'team-login');
  assert.strictEqual((await eli.evaluate(async () => (await fetch('/api/state')).status)), 401); step('data survives reload; activity log names who changed what; sign out ends access');
  await browser.close();
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; } else console.log('\nteam test passed (' + n + ' checks)');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { srv.kill(); setTimeout(() => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(); }, 300); });
