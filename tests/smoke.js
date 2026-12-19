// Browser smoke test. Run with: node tests/smoke.js   (needs Playwright)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.resolve(__dirname, '..'), shots = process.env.SHOTS;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), fullPage: true }); };
  await page.goto('file://' + root + '/index.html'); // file:// on purpose: it must work by double-click
  await page.getByText('Explore with sample data').click();
  await page.waitForSelector('.steps'); await shot('home');
  const tools = ['reporting', 'dashboard', 'outreach', 'triage', 'dealflow', 'social', 'website', 'data'];
  for (const t of tools) { await page.goto('file://' + root + '/index.html#' + t); await page.waitForSelector('.view'); assert.ok(!(await page.locator('text=This page hit a problem').count()), t + ' crashed'); await shot(t); }

  // Reporting: paste a reply, then export the spreadsheet and read it back.
  await page.goto('file://' + root + '/index.html#reporting');
  await page.getByRole('button', { name: 'Paste reply' }).first().click();
  await page.locator('.modal textarea').fill('Total headcount: 21\nWI headcount: 18\nWI payroll: $431,200');
  await page.getByRole('button', { name: 'Save numbers' }).click();
  assert.strictEqual(await page.locator('input.cell').nth(2).inputValue(), '$431,200');
  await page.getByRole('button', { name: 'Write request emails' }).click();
  assert.strictEqual(await page.locator('.modal .draft').count(), 4);
  const body = await page.locator('.modal .draft-body').first().inputValue();
  assert.ok(/For reference, here is what you reported/.test(body) && !/[\u2014\u2013]/.test(body), 'request email text');
  await shot('reporting-emails');
  await page.getByRole('button', { name: 'Done' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download spreadsheet' }).click()]);
  const xlsx = path.join(root, 'tests', 'out.xlsx'); await dl.saveAs(xlsx);
  const cells = await page.evaluate(async b64 => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer); const ws = wb.worksheets[0]; return { rows: ws.rowCount, sheets: wb.worksheets.length, lakebed: ws.getRow(9).values.slice(1, 5) }; }, fs.readFileSync(xlsx).toString('base64'));
  fs.unlinkSync(xlsx);
  assert.strictEqual(cells.sheets, 2); assert.deepStrictEqual(cells.lakebed, ['Lakebed Robotics', 21, 18, 431200]);

  // Dashboard: load a CSV statement and a generated PDF, confirm and save.
  await page.goto('file://' + root + '/index.html#dashboard');
  assert.ok(await page.locator('.chart svg').count() >= 4, 'charts drawn');
  const csv = path.join(root, 'tests', 'fixtures', 'pl-budget.csv');
  await page.locator('.detail input[type=file]').setInputFiles([csv, path.join(root, 'tests', 'fixtures', 'balance-sheet.pdf')]);
  await page.waitForSelector('.modal');
  const vals = await page.locator('.modal input').evaluateAll(els => els.map(e => e.value));
  assert.deepStrictEqual(vals, ['$412,500', '$692,500', '-$280,000', '$1,950,000', '$450,000', '$670,000'], 'statement values: ' + vals);
  await shot('dashboard-review');
  await page.getByRole('button', { name: 'Save quarter' }).click();
  await page.locator('.chart rect').first().hover(); assert.ok(await page.locator('.tip').first().isVisible(), 'tooltip'); await shot('dashboard-after');

  // Triage: sample inbox sorts into three groups; pitch moves to deal flow.
  await page.goto('file://' + root + '/index.html#triage');
  const counts = await page.locator('.tile-num').allTextContents(); assert.deepStrictEqual(counts, ['3', '2', '3'], 'triage counts ' + counts);
  await page.locator('.mail', { hasText: 'New investment request' }).locator('summary').click();
  await page.getByRole('button', { name: 'Move to deal flow' }).click();
  await page.waitForSelector('table.grid'); await page.locator('tbody tr', { hasText: 'Millrace Labs' }).click();
  const reply = await page.locator('.modal .draft-body').inputValue();
  assert.ok(/executive summary/i.test(reply) || /few details/.test(reply), 'deal reply'); assert.ok(/we will follow up if Millrace Labs appears to be a match/.test(reply), 'follow-up wording');
  assert.strictEqual(await page.locator('.modal .draft-to').innerText(), 'To avery@millracelabs.example'); await shot('deal-modal');
  await page.getByRole('button', { name: 'Mark reply as sent' }).click();

  // Outreach + social + backup round trip.
  await page.goto('file://' + root + '/index.html#outreach'); await page.waitForSelector('.tabs'); assert.strictEqual(await page.locator('.draft').count(), 4);
  await page.getByRole('tab', { name: 'Corporate check in' }).click(); assert.strictEqual(await page.locator('.draft').count(), 3);
  await page.getByRole('tab', { name: 'What we heard' }).click(); assert.ok(await page.getByRole('button', { name: /Write to Driftless/ }).count());
  await page.goto('file://' + root + '/index.html#social'); await page.waitForSelector('.two-col .draft'); assert.strictEqual(await page.locator('.draft').count(), 2);
  await page.goto('file://' + root + '/index.html#data'); await page.getByRole('button', { name: 'Download backup' }).waitFor();
  const [bk] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const data = JSON.parse(fs.readFileSync(await bk.path(), 'utf8')); assert.strictEqual(data.portcos.length, 5); assert.strictEqual(data.deals.length, 1);
  await page.reload(); assert.ok(await page.getByText('5 portfolio companies').count(), 'data persists after reload');
  await page.setViewportSize({ width: 390, height: 800 }); await page.goto('file://' + root + '/index.html#home'); await page.waitForSelector('.steps'); await shot('mobile-home');
  await browser.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('smoke test passed');
})().catch(e => { console.error(e); process.exit(1); });
