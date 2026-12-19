// Run with: node tests/parse.test.js
const P = require('../js/parse.js');
const assert = require('assert');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

t('numbers', () => {
  assert.strictEqual(P.parseNumber('$1,234,567.50'), 1234567.5);
  assert.strictEqual(P.parseNumber('(12,345)'), -12345);
  assert.strictEqual(P.parseNumber('$1.2M'), 1200000);
  assert.strictEqual(P.parseNumber('450k'), 450000);
  assert.strictEqual(P.parseNumber('12%'), null);
  assert.strictEqual(P.parseNumber('Total Income'), null);
});
t('quarters', () => {
  assert.strictEqual(P.prevQuarter('2026-Q1'), '2025-Q4');
  assert.strictEqual(P.nextQuarter('2026-Q4'), '2027-Q1');
  assert.strictEqual(P.quarterEnd('2026-Q3'), 'September 30, 2026');
  assert.strictEqual(P.detectQuarter('Profit and Loss\nJuly 1 - September 30, 2026'), '2026-Q3');
  assert.strictEqual(P.detectQuarter('Balance Sheet as of 12/31/2026'), '2026-Q4');
  assert.strictEqual(P.detectQuarter('Q2 2026 board package'), '2026-Q2');
});
t('headcount reply, list style', () => {
  const r = P.parseHeadcountReply('Hi,\n\nHere are our numbers as of September 30, 2026:\n1. Total headcount: 42\n2. Total WI headcount: 31\n3. Total WI payroll: $1,245,300\n\nThanks,\nDana\n\nOn Oct 2, 2026 Fund wrote:\n> Total headcount: 38\n> WI headcount: 29\n> WI payroll: $1,100,000');
  assert.deepStrictEqual(r, { total: 42, wi: 31, payroll: 1245300 });
});
t('headcount reply, sentence style', () => {
  const r = P.parseHeadcountReply('We ended Q3 2026 with 18 total employees, 12 of them in Wisconsin, and WI payroll for the quarter was $412k.');
  assert.deepStrictEqual(r, { total: 18, wi: 12, payroll: 412000 });
});
t('headcount reply, partial', () => {
  const r = P.parseHeadcountReply('Headcount is 7. Will send payroll later.');
  assert.strictEqual(r.total, 7); assert.strictEqual(r.wi, null); assert.strictEqual(r.payroll, null);
});
t('financials, QuickBooks style with budget', () => {
  const grid = [
    ['Acme Robotics'], ['Budget vs. Actuals'], ['July - September, 2026'], [],
    ['', 'Actual', 'Budget', 'over Budget'],
    ['Income'], ['  Subscription revenue', 310000, 300000, 10000],
    ['Total Income', '$412,500.00', '$450,000.00', '-37,500'],
    ['Total Cost of Goods Sold', 82500, 90000, -7500],
    ['Gross Profit', 330000, 360000, -30000],
    ['Total Expenses', 610000, 580000, 30000],
    ['Net Income', '(280,000)', '(220,000)', -60000]
  ];
  const f = P.extractFinancials(P.gridToRows(grid));
  assert.strictEqual(f.revenue, 412500); assert.strictEqual(f.budgetRevenue, 450000);
  assert.strictEqual(f.expenses, 692500); assert.strictEqual(f.budgetExpenses, 670000);
  assert.strictEqual(f.netIncome, -280000); assert.strictEqual(f.quarter, '2026-Q3');
});
t('financials, balance sheet cash and no budget', () => {
  const f = P.extractFinancials(P.gridToRows([['Balance Sheet'], ['As of September 30, 2026'], ['Checking', 100000], ['Total Bank Accounts', '1,950,000.00'], ['Total Assets', 2400000]]));
  assert.strictEqual(f.cash, 1950000); assert.strictEqual(f.revenue, null); assert.strictEqual(f.quarter, '2026-Q3');
});
t('financials, expenses derived when only revenue and net income', () => {
  const f = P.extractFinancials(P.gridToRows([['Revenue', 500], ['Net loss', -200]]));
  assert.strictEqual(f.expenses, 700);
});
t('pdf rows', () => {
  const it = (str, x, y, w) => ({ str, transform: [1, 0, 0, 1, x, y], width: w });
  const rows = P.pdfItemsToRows([it('Total', 40, 500, 25), it('Income', 68, 500, 35), it('412,500.00', 400, 500, 50), it('Net Income', 40, 480, 60), it('(280,000.00)', 395, 480, 55), it('Jul - Sep 2026', 200, 540, 80)]);
  const f = P.extractFinancials(rows);
  assert.strictEqual(f.revenue, 412500); assert.strictEqual(f.netIncome, -280000); assert.strictEqual(f.quarter, '2026-Q3');
});
t('csv round trip', () => {
  const rows = [['a', 'b'], ['x, "y"', 'line\nbreak']];
  assert.deepStrictEqual(P.parseCsv(P.toCsv(rows)), rows);
});
t('eml multipart + encodings', () => {
  const raw = ['From: =?UTF-8?B?SsO8cmdlbg==?= <j@lakefront.vc>', 'Subject: =?UTF-8?Q?Q3_update_=E2=9C=93?=', 'Date: Mon, 5 Oct 2026 10:00:00 -0500',
    'Content-Type: multipart/alternative; boundary="b1"', '', '--b1', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
    'Hello =E2=80=94 see attached.=', ' More.', '--b1', 'Content-Type: text/html', '', '<p>Hello</p>', '--b1--'].join('\r\n');
  const m = P.parseEml(raw);
  assert.strictEqual(m.fromName, 'Jürgen'); assert.strictEqual(m.fromEmail, 'j@lakefront.vc');
  assert.strictEqual(m.subject, 'Q3 update ✓'); assert.strictEqual(m.body, 'Hello — see attached. More.');
});
t('eml html only', () => {
  const m = P.parseEml('From: a@b.co\nSubject: Hi\nContent-Type: text/html\n\n<div>One</div><div>Two &amp; three</div>');
  assert.strictEqual(m.body, 'One\nTwo & three');
});
t('mbox split', () => {
  assert.strictEqual(P.splitMbox('From a@b Mon\nFrom: a@b.co\nSubject: 1\n\nx\nFrom c@d Tue\nFrom: c@d.co\nSubject: 2\n\ny\n').length, 2);
});
t('triage', () => {
  const ctx = { people: [{ email: 'pat@lakefront.vc', category: 'investor' }, { email: 'ceo@acme.com', category: 'portfolio' }, { email: 'sam@gmail.com', category: 'legal' }] };
  const c = (fromEmail, subject, body, bulk) => P.classifyEmail({ fromEmail, subject, body, bulk }, ctx);
  assert.strictEqual(c('other@lakefront.vc', 'Capital call notice', 'Wire instructions attached').priority, 1);
  assert.strictEqual(c('other@lakefront.vc', 'Capital call notice', 'Wire instructions attached').urgent, true);
  assert.strictEqual(c('ceo@acme.com', 'Q3 financials', 'attached').category, 'Portfolio company');
  assert.strictEqual(c('sam@gmail.com', 'Side letter', 'draft').category, 'Legal counsel');
  assert.strictEqual(c('random@gmail.com', 'hello', 'hi there').category, 'Needs a look'); // free-mail domain never matches by domain
  assert.strictEqual(c('noreply@eventbrite.com', 'You are invited', 'Register now. Unsubscribe').category, 'Event invitation');
  assert.strictEqual(c('news@substack.com', 'Weekly', 'Seed round news... unsubscribe', true).priority, 3);
  assert.strictEqual(c('founder@newco.io', 'Investment opportunity', 'I am the founder of NewCo. We are raising a seed round and seeking investment.').category, 'Investment request');
  assert.strictEqual(c('rep@leadgen.biz', 'Quick question', 'I hope this email finds you well. Can we book a call?').category, 'Cold outreach');
  ctx.people.push({ email: 'me@fund.org', category: 'team' });
  assert.strictEqual(c('forms@fund.org', 'Website form', 'I am the founder of X. We are raising a seed round and have a pitch deck.').category, 'Investment request');
  assert.strictEqual(c('colleague@fund.org', 'Lunch', 'Thursday?').category, 'Fund team');
  assert.strictEqual(c('someone@uw.edu', 'Lunch', 'Are you free Thursday?').priority, 2);
});
t('deal criteria', () => {
  const crit = [{ id: 'wi', keywords: ['wisconsin', 'madison', 'WI'] }, { id: 'stage', keywords: ['seed', 'pre-seed'] }, { id: 'amt', keywords: ['raising', '$'] }];
  const r = P.analyzeCriteria('We are a Madison startup raising a pre-seed round.', crit);
  assert.strictEqual(r.wi.status, 'met'); assert.strictEqual(r.stage.status, 'met'); assert.strictEqual(r.amt.hit, 'raising');
  assert.strictEqual(P.analyzeCriteria('We win awards', crit).wi.status, 'missing'); // "wi" inside "win" must not match
  assert.strictEqual(P.guessCompany({ fromEmail: 'jo@brightpath.io', subject: 'Hi', body: '' }), 'Brightpath');
  assert.strictEqual(P.guessCompany({ fromEmail: 'jo@gmail.com', subject: 'Hi', body: 'I am the founder of Bright Path Labs. We' }), 'Bright Path Labs');
});
t('eml draft', () => {
  const e = P.buildEml({ to: 'a@b.co', subject: 'Q3 request', body: 'Hi\nthere' });
  assert.ok(e.includes('X-Unsent: 1') && e.endsWith('Hi\r\nthere'));
});
console.log('\n' + n + ' test groups passed');
