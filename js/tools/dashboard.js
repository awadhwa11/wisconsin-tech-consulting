/* Portfolio dashboard: read each company's quarterly statements (PDF, Excel or
   CSV), confirm the numbers, and chart revenue, expenses, burn and runway. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h, C = FO.charts;
  let selected = null;
  const FIELDS = [['revenue', 'Revenue'], ['expenses', 'Total expenses'], ['netIncome', 'Net income'], ['cash', 'Cash at quarter end'], ['budgetRevenue', 'Budgeted revenue'], ['budgetExpenses', 'Budgeted expenses']];

  async function readStatement(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) return P.extractFinancials(await U.readPdfRows(file));
    if (name.endsWith('.csv') || name.endsWith('.txt')) return P.extractFinancials(P.gridToRows(P.parseCsv(await U.readFile(file))));
    if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
      const sheets = await U.readWorkbook(file);
      // Read every sheet and keep the first value found for each number.
      const merged = { sources: {} };
      for (const sh of sheets) {
        const f = P.extractFinancials(P.gridToRows(sh.grid));
        for (const [k] of FIELDS) if (merged[k] == null && f[k] != null) merged[k] = f[k];
        if (!merged.quarter && f.quarter) merged.quarter = f.quarter;
        Object.entries(f.sources).forEach(([k, v]) => { if (!merged.sources[k]) merged.sources[k] = v + ' (sheet ' + sh.name + ')'; });
      }
      return merged;
    }
    throw new Error('Use a PDF, .xlsx or .csv file. Older .xls files need to be saved as .xlsx first.');
  }
  function saveQuarter(p, quarter, vals, source) {
    p.fin = p.fin || [];
    let f = p.fin.find(x => x.quarter === quarter);
    if (!f) { f = { quarter }; p.fin.push(f); }
    for (const [k] of FIELDS) if (vals[k] != null) f[k] = vals[k];
    if (source) f.source = f.source && f.source !== 'Demo data' && !f.source.includes(source) ? f.source + ', ' + source : source;
    FO.save();
  }
  function reviewModal(p, vals, source, note) {
    const draft = { quarter: vals.quarter || FO.q() };
    FIELDS.forEach(([k]) => { draft[k] = vals[k] != null ? vals[k] : null; });
    const quarters = {}; let k = P.nextQuarter(FO.q()); for (let i = 0; i < 14; i++) { k = P.prevQuarter(k); quarters[k] = P.quarterLabel(k); }
    if (!quarters[draft.quarter]) quarters[draft.quarter] = P.quarterLabel(draft.quarter);
    const src = vals.sources || {};
    const hint = key => ({ revenue: src.revenue, expenses: [src.opex, src.cogs].filter(Boolean).join(' + ') || (vals.expenses != null ? 'revenue minus net income' : ''), netIncome: src.netIncome, cash: src.cash, budgetRevenue: vals.budgetRevenue != null ? 'budget column' : '', budgetExpenses: vals.budgetExpenses != null ? 'budget column' : '' }[key]);
    const body = h('div.stack', note ? h('p.muted', note) : null,
      h('div.form-grid', U.field('Quarter', draft, 'quarter', { options: quarters }),
        FIELDS.map(([key, label]) => { const f = U.field(label, draft, key, { type: 'number', hint: hint(key) ? 'Read from: ' + hint(key) : (source ? 'Not found in the file' : '') }); const i = f.querySelector('input'); if (draft[key] != null) i.value = U.money(draft[key]); return f; })));
    U.modal((source ? 'Check the numbers for ' : 'Enter numbers for ') + p.name, body, close => [h('button', { onclick: close }, 'Cancel'),
      h('button.primary', { onclick: () => { saveQuarter(p, draft.quarter, draft, source); close(); selected = p.id; FO.refresh(); U.toast('Saved ' + P.quarterLabel(draft.quarter) + ' for ' + p.name); } }, 'Save quarter')]);
  }
  async function onFiles(p, files) {
    const merged = { sources: {} }; const names = [], problems = [];
    for (const file of files) {
      try {
        const f = await readStatement(file);
        FIELDS.forEach(([k]) => { if (merged[k] == null && f[k] != null) merged[k] = f[k]; });
        if (!merged.quarter && f.quarter) merged.quarter = f.quarter;
        Object.assign(merged.sources, Object.fromEntries(Object.entries(f.sources || {}).filter(([k]) => !merged.sources[k])));
        names.push(file.name);
      } catch (e) { problems.push(file.name + ': ' + (e.message || 'could not be read')); }
    }
    if (problems.length) U.toast(problems.join(' '), 'bad');
    if (!names.length) return;
    const got = FIELDS.filter(([k]) => merged[k] != null).length;
    reviewModal(p, merged, names.join(', '), got ? 'Found ' + got + ' of ' + FIELDS.length + ' numbers in ' + names.join(', ') + '. Check each one against the statement, fill in anything missing, then save.'
      : 'No standard totals were found in ' + names.join(', ') + ' (scanned PDFs have no readable text). Type the numbers in below.');
  }
  function runwayPill(f) {
    const r = FO.runwayMonths(f);
    if (r == null) return h('span.muted', 'needs cash and burn');
    if (r === Infinity) return U.pill('Profitable', 'good');
    if (f.cash <= 0) return U.pill('Out of cash', 'bad');
    const t = (r >= 24 ? '24+' : r.toFixed(0)) + ' months';
    return U.pill(t, r < 6 ? 'bad' : r < 12 ? 'warn' : 'good');
  }
  function detail(p) {
    const fs = FO.finSeries(p), labels = fs.map(f => 'Q' + f.quarter.slice(6) + " '" + f.quarter.slice(2, 4));
    const col = k => fs.map(f => (f[k] == null ? null : f[k]));
    const hcQ = Object.keys(p.hc || {}).sort();
    const hasBudget = fs.some(f => f.budgetRevenue != null || f.budgetExpenses != null);
    const last = fs[fs.length - 1];
    const variance = last && last.budgetRevenue ? U.pct(last.revenue, last.budgetRevenue) : null;
    return h('div.detail',
      h('div.detail-head', h('div', h('h2', p.name), h('div.muted', [p.sector, FO.FUNDRAISING[p.fundraising]].filter(Boolean).join(', '))),
        h('div.row', U.filePicker('Add statements', '.pdf,.xlsx,.xlsm,.csv', true, files => onFiles(p, files), '.primary'), h('button', { onclick: () => reviewModal(p, {}, '') }, 'Type numbers in'))),
      !fs.length ? U.empty('No financials for ' + p.name + ' yet', 'Add the P&L, balance sheet and budget comparison the company sent. PDF, Excel and CSV all work, and you can pick several files at once.') : [
        variance != null ? h('p.insight', P.quarterLabel(last.quarter) + ' revenue came in ' + U.pctText(variance) + ' against the board approved budget' + (last.budgetExpenses && last.expenses != null ? ', with expenses ' + U.pctText(U.pct(last.expenses, last.budgetExpenses)) + ' against budget.' : '.')) : null,
        h('div.chart-grid',
          C.chart({ type: 'line', title: 'Revenue and expenses by quarter', labels, series: [{ name: 'Revenue', color: C.COLORS.blue, values: col('revenue') }, { name: 'Expenses', color: C.COLORS.orange, values: col('expenses') }] }),
          C.chart({ type: 'bar', title: 'Net burn by quarter (below zero means profitable)', labels, series: [{ name: 'Net burn', color: C.COLORS.orange, values: fs.map(f => FO.netBurn(f)) }] }),
          C.chart({ type: 'line', title: 'Cash at quarter end', labels, series: [{ name: 'Cash', color: C.COLORS.aqua, values: col('cash') }] }),
          hasBudget ? C.chart({ type: 'bar', title: 'Revenue against budget', labels, series: [{ name: 'Actual', color: C.COLORS.blue, values: col('revenue') }, { name: 'Budget', color: C.COLORS.gray, values: col('budgetRevenue') }] }) : null,
          hcQ.length > 1 ? C.chart({ type: 'line', title: 'Headcount', fmt: v => String(Math.round(v)), labels: hcQ.map(k => 'Q' + k.slice(6) + " '" + k.slice(2, 4)), series: [{ name: 'Total', color: C.COLORS.blue, values: hcQ.map(k => p.hc[k].total ?? null) }, { name: 'Wisconsin', color: C.COLORS.aqua, values: hcQ.map(k => p.hc[k].wi ?? null) }] }) : null),
        h('div.card.flush', h('table.grid', h('thead', h('tr', h('th', 'Quarter'), [['Revenue'], ['Expenses'], ['Net income'], ['Cash'], ['Budget revenue'], ['Budget expenses']].map(([l]) => h('th.num', l)), h('th.num', 'Net burn'), h('th', 'Runway'), h('th', ''))),
          h('tbody', fs.slice().reverse().map(f => h('tr', h('td.nowrap', P.quarterLabel(f.quarter), h('div.muted.src', { title: f.source || 'Typed in' }, f.source || 'Typed in')), FIELDS.map(([k]) => h('td.num', U.money(f[k]) || h('span.muted', 'none'))), h('td.num', U.money(FO.netBurn(f))), h('td', runwayPill(f)),
            h('td.actions', h('button.small', { onclick: () => reviewModal(p, f, '') }, 'Edit'), h('button.small', { onclick: () => { if (confirm('Remove ' + P.quarterLabel(f.quarter) + ' for ' + p.name + '?')) { p.fin = p.fin.filter(x => x !== f); FO.save(); FO.refresh(); } } }, 'Remove')))))))]);
  }
  FO.tools.dashboard = {
    title: 'Portfolio dashboard', group: 'Each quarter',
    summary() {
      const ps = FO.state.portcos; if (!ps.length) return null;
      return { done: ps.filter(p => FO.fin(p, FO.q())).length, total: ps.length, label: 'financial statements entered' };
    },
    render(root) {
      const ps = FO.state.portcos;
      if (!ps.length) return root.append(U.empty('No portfolio companies yet', 'Add your companies first. Then load their quarterly statements here to see trends.', h('button.primary', { onclick: () => FO.go('data') }, 'Add companies')));
      const latest = p => { const fs = FO.finSeries(p); return fs[fs.length - 1] || null; };
      const prior = p => { const fs = FO.finSeries(p); return fs[fs.length - 2] || null; };
      const withData = ps.filter(latest);
      const short = withData.filter(p => { const r = FO.runwayMonths(latest(p)); return r != null && r < 12; });
      const tot = k => withData.reduce((a, p) => a + (latest(p)[k] || 0), 0);
      root.append(h('div.tiles',
        h('div.tile', h('div.tile-num', U.compact(tot('revenue')) || '$0'), h('div.tile-label', 'Revenue across the portfolio, latest quarter on file')),
        h('div.tile', h('div.tile-num', U.compact(withData.reduce((a, p) => a + Math.max(0, FO.netBurn(latest(p)) || 0), 0)) || '$0'), h('div.tile-label', 'Combined net burn per quarter')),
        h('div.tile', h('div.tile-num', String(short.length)), h('div.tile-label', short.length ? 'Under 12 months of runway: ' + short.map(p => p.name).join(', ') : 'Companies under 12 months of runway')),
        h('div.tile', h('div.tile-num', withData.length + ' of ' + ps.length), h('div.tile-label', 'Companies with financials on file'))));
      root.append(h('div.card.flush', h('table.grid.clickable',
        h('thead', h('tr', h('th', 'Company'), h('th', 'Latest'), h('th.num', 'Revenue'), h('th', 'Trend'), h('th.num', 'Expenses'), h('th.num', 'Net burn'), h('th.num', 'Cash'), h('th', 'Runway'), h('th.num', 'Revenue vs budget'))),
        h('tbody', ps.map(p => {
          const f = latest(p), pr = prior(p);
          const row = h('tr' + (selected === p.id ? '.selected' : ''), { tabindex: 0, onclick: () => { selected = p.id; FO.refresh(); }, onkeydown: e => { if (e.key === 'Enter') { selected = p.id; FO.refresh(); } } },
            h('td', h('strong', p.name)),
            f ? [h('td', P.quarterLabel(f.quarter), f.quarter !== FO.q() ? h('div.muted', P.quarterLabel(FO.q()) + ' not in yet') : null),
              h('td.num', U.money(f.revenue), pr && U.pct(f.revenue, pr.revenue) != null ? h('div.muted', U.pctText(U.pct(f.revenue, pr.revenue)) + ' on prior quarter') : null),
              h('td', C.sparkline(FO.finSeries(p).map(x => x.revenue))),
              h('td.num', U.money(f.expenses)), h('td.num', U.money(FO.netBurn(f))), h('td.num', U.money(f.cash)), h('td', runwayPill(f)),
              h('td.num', f.budgetRevenue ? U.pctText(U.pct(f.revenue, f.budgetRevenue)) : h('span.muted', 'no budget'))]
              : h('td.muted', { colspan: 8 }, 'No statements loaded yet. Select this row to add them.'));
          return row;
        })))));
      const p = ps.find(x => x.id === selected) || withData[0] || ps[0];
      selected = p.id;
      root.append(detail(p));
      root.append(h('p.muted.note', 'Runway is cash divided by monthly net burn (quarterly burn divided by three). Numbers are read from the statements you load and confirmed by you before they are saved.'));
    }
  };
})();
