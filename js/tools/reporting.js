/* Quarterly reporting: request headcount and payroll from each CEO, record the
   replies, and produce the compliance spreadsheet. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  let askFinancials = true;

  const first = name => (name || '').trim().split(/\s+/)[0] || 'there';
  function signoff() {
    const s = FO.state.settings;
    return [s.senderName, s.senderTitle, s.fundName].filter(Boolean).join('\n');
  }
  function requestDraft(p, reminder) {
    const s = FO.state.settings, q = FO.q(), pq = P.prevQuarter(q), prev = FO.hc(p, pq);
    const lines = ['Hi ' + first(p.ceo) + ','];
    lines.push('', reminder
      ? 'A quick reminder on our ' + P.quarterLabel(q) + ' reporting request. When you have a moment, could you send the following for ' + p.name + ' as of ' + P.quarterEnd(q) + ':'
      : 'I hope you are doing well. For our ' + P.quarterLabel(q) + ' reporting, could you please send the following for ' + p.name + ' as of ' + P.quarterEnd(q) + ':');
    lines.push('', '1. Total headcount', '2. Total Wisconsin headcount', '3. Total Wisconsin payroll for the quarter');
    if (prev && (prev.total != null || prev.wi != null || prev.payroll != null)) {
      lines.push('', 'For reference, here is what you reported for ' + P.quarterLabel(pq) + ':',
        'Total headcount: ' + (prev.total != null ? U.num(prev.total) : 'not reported'),
        'Total Wisconsin headcount: ' + (prev.wi != null ? U.num(prev.wi) : 'not reported'),
        'Total Wisconsin payroll: ' + (prev.payroll != null ? U.money(prev.payroll) : 'not reported'));
    }
    if (askFinancials) lines.push('', 'Please also send your ' + P.quarterLabel(q) + ' financial statements: the P&L, the balance sheet, and the comparison to the board approved budget. A PDF or Excel file is fine.');
    lines.push('', 'You can reply to this email with the numbers. Thank you!', '', signoff());
    return { to: p.email, subject: (reminder ? 'Reminder: ' : '') + (s.fundName ? s.fundName + ' ' : '') + P.quarterLabel(q) + ' reporting request for ' + p.name, body: lines.join('\n') };
  }
  const status = p => {
    const q = FO.q(), d = FO.hc(p, q), r = (p.requests || {})[q];
    if (d && d.total != null && d.wi != null && d.payroll != null) return 'received';
    if (d && (d.total != null || d.wi != null || d.payroll != null)) return 'partial';
    return r && r.sentOn ? 'requested' : 'todo';
  };
  function markRequested(p, reminder) {
    p.requests = p.requests || {};
    const r = p.requests[FO.q()] = p.requests[FO.q()] || {};
    if (reminder) r.remindedOn = U.today(); else r.sentOn = r.sentOn || U.today();
    FO.save();
  }
  function draftsModal(list, reminder) {
    const body = h('div.stack', h('label.check', h('input', { type: 'checkbox', checked: askFinancials, onchange: e => { askFinancials = e.target.checked; close(); draftsModal(list, reminder); } }), 'Also ask for financial statements'),
      list.map(p => U.draftCard(requestDraft(p, reminder), { file: p.name + ' ' + FO.q() + ' request', onsend: () => markRequested(p, reminder),
        extra: h('button', { onclick: e => { markRequested(p, reminder); e.target.textContent = 'Marked as sent'; e.target.disabled = true; } }, 'Mark as sent') })));
    const close = U.modal((reminder ? 'Reminder emails' : 'Request emails') + ' for ' + P.quarterLabel(FO.q()), body, c => [
      h('button', { onclick: () => { list.forEach(p => markRequested(p, reminder)); c(); FO.refresh(); } }, 'Mark all as sent'),
      h('button.primary', { onclick: () => { c(); FO.refresh(); } }, 'Done')]);
  }
  function replyModal(p) {
    const q = FO.q();
    const ta = h('textarea', { rows: 9, placeholder: 'Paste the reply here, for example:\nTotal headcount: 42\nWI headcount: 31\nWI payroll: $1,245,300' });
    const out = h('div.parsed');
    let found = null;
    const read = () => {
      found = P.parseHeadcountReply(ta.value);
      FO.ui.fill(out, h('div.kv', h('span', 'Total headcount'), h('strong', found.total != null ? U.num(found.total) : 'not found')),
        h('div.kv', h('span', 'Wisconsin headcount'), h('strong', found.wi != null ? U.num(found.wi) : 'not found')),
        h('div.kv', h('span', 'Wisconsin payroll'), h('strong', found.payroll != null ? U.money(found.payroll) : 'not found')));
    };
    ta.addEventListener('input', read);
    U.modal('Reply from ' + p.name, h('div.stack', h('p.muted', 'Paste the email. The numbers are read out below so you can check them before saving.'), ta, out), close => [
      h('button', { onclick: close }, 'Cancel'),
      h('button.primary', { onclick: () => {
        if (!found || (found.total == null && found.wi == null && found.payroll == null)) return U.toast('No numbers found in that text. Type them into the table instead.', 'warn');
        p.hc = p.hc || {};
        const d = p.hc[q] = p.hc[q] || {};
        ['total', 'wi', 'payroll'].forEach(k => { if (found[k] != null) d[k] = found[k]; });
        d.receivedOn = U.today(); FO.save(); close(); FO.refresh(); U.toast('Saved numbers for ' + p.name);
      } }, 'Save numbers')]);
  }
  async function exportXlsx() {
    const s = FO.state.settings, q = FO.q(), pq = P.prevQuarter(q);
    const wb = new ExcelJS.Workbook();
    wb.creator = s.fundName || 'Fund ops toolkit';
    const ws = wb.addWorksheet(P.quarterLabel(q));
    ws.addRow([(s.fundName || 'Fund') + ': portfolio employment report']).font = { bold: true, size: 14 };
    ws.addRow(['As of ' + P.quarterEnd(q) + (s.complianceInvestor ? '. Prepared for ' + s.complianceInvestor : '')]);
    ws.addRow([]);
    const head = ws.addRow(['Company', 'Total headcount', 'WI headcount', 'WI payroll', P.quarterLabel(pq) + ' total headcount', P.quarterLabel(pq) + ' WI headcount', P.quarterLabel(pq) + ' WI payroll', 'Change in WI headcount', 'Date received']);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8C1414' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
    const start = 5;
    const ps = FO.state.portcos.slice().sort((a, b) => a.name.localeCompare(b.name));
    ps.forEach((p, i) => {
      const d = FO.hc(p, q) || {}, pr = FO.hc(p, pq) || {}, r = start + i;
      ws.addRow([p.name, d.total ?? null, d.wi ?? null, d.payroll ?? null, pr.total ?? null, pr.wi ?? null, pr.payroll ?? null,
        d.wi != null && pr.wi != null ? { formula: 'C' + r + '-F' + r, result: d.wi - pr.wi } : null, d.receivedOn || null]);
    });
    const end = start + ps.length - 1;
    const sumOf = k => ps.reduce((a, p) => a + ((FO.hc(p, q) || {})[k] || 0), 0), sumPrev = k => ps.reduce((a, p) => a + ((FO.hc(p, pq) || {})[k] || 0), 0);
    if (ps.length) {
      const tot = ws.addRow(['Total', ...['B', 'C', 'D', 'E', 'F', 'G'].map((c, i) => ({ formula: 'SUM(' + c + start + ':' + c + end + ')', result: i < 3 ? sumOf(['total', 'wi', 'payroll'][i]) : sumPrev(['total', 'wi', 'payroll'][i - 3]) }))]);
      tot.font = { bold: true };
      tot.eachCell(c => { c.border = { top: { style: 'thin' } }; });
    }
    ws.columns.forEach((c, i) => { c.width = i === 0 ? 30 : 18; });
    ['D', 'G'].forEach(c => { ws.getColumn(c).numFmt = '$#,##0'; });
    ws.getRow(4).height = 32;
    const all = wb.addWorksheet('All quarters');
    all.addRow(['Company', 'Quarter', 'Total headcount', 'WI headcount', 'WI payroll', 'Date received']).font = { bold: true };
    ps.forEach(p => Object.keys(p.hc || {}).sort().forEach(k => { const d = p.hc[k]; all.addRow([p.name, P.quarterLabel(k), d.total ?? null, d.wi ?? null, d.payroll ?? null, d.receivedOn || null]); }));
    all.columns.forEach((c, i) => { c.width = i === 0 ? 30 : 16; });
    all.getColumn('E').numFmt = '$#,##0';
    const buf = await wb.xlsx.writeBuffer();
    U.download((s.fundName || 'Fund').replace(/[^\w -]/g, '') + ' employment report ' + q + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const missing = ps.filter(p => status(p) !== 'received').length;
    U.toast(missing ? 'Spreadsheet downloaded. ' + missing + ' compan' + (missing === 1 ? 'y is' : 'ies are') + ' still missing numbers.' : 'Spreadsheet downloaded', missing ? 'warn' : '');
  }

  FO.tools.reporting = {
    title: 'Quarterly reporting', group: 'Each quarter',
    summary() {
      const ps = FO.state.portcos; if (!ps.length) return null;
      return { done: ps.filter(p => status(p) === 'received').length, total: ps.length, label: 'headcount replies in' };
    },
    render(root) {
      const q = FO.q(), pq = P.prevQuarter(q), ps = FO.state.portcos;
      if (!ps.length) return root.append(U.empty('No portfolio companies yet', 'Add your companies and their CEOs first. Then this page writes the request emails and builds the spreadsheet.', h('button.primary', { onclick: () => FO.go('data') }, 'Add companies')));
      const counts = { received: 0, partial: 0, requested: 0, todo: 0 };
      ps.forEach(p => counts[status(p)]++);
      const outstanding = ps.filter(p => status(p) !== 'received');
      root.append(h('div.toolbar',
        h('div.progress-note', h('strong', counts.received + ' of ' + ps.length), ' companies have reported for ' + P.quarterLabel(q) + ' (as of ' + P.quarterEnd(q) + ')'),
        h('div.row',
          h('button.primary', { onclick: () => draftsModal(ps.filter(p => status(p) === 'todo').length ? ps.filter(p => status(p) === 'todo') : ps, false) }, 'Write request emails'),
          h('button', { disabled: !ps.some(p => ['requested', 'partial'].includes(status(p))), onclick: () => draftsModal(ps.filter(p => ['requested', 'partial'].includes(status(p))), true) }, 'Write reminders'),
          h('button', { onclick: exportXlsx }, 'Download spreadsheet'))));
      const cell = (p, key, isMoney) => {
        const d = FO.hc(p, q) || {};
        return h('td.num', h('input.cell', { inputmode: 'decimal', 'aria-label': p.name + ' ' + key, value: d[key] != null ? (isMoney ? U.money(d[key]) : U.num(d[key])) : '', placeholder: 'waiting',
          onchange: e => {
            p.hc = p.hc || {}; const rec = p.hc[q] = p.hc[q] || {};
            rec[key] = e.target.value.trim() === '' ? null : P.parseNumber(e.target.value);
            if (rec[key] == null && e.target.value.trim() !== '') U.toast('That is not a number', 'warn');
            if (rec[key] != null && !rec.receivedOn) rec.receivedOn = U.today();
            FO.save(); FO.refresh();
          } }));
      };
      const label = { received: ['Received', 'good'], partial: ['Partly received', 'warn'], requested: ['Requested', 'info'], todo: ['Not requested', ''] };
      const flag = p => {
        const d = FO.hc(p, q), pr = FO.hc(p, pq);
        if (!d) return null;
        if (d.wi != null && d.total != null && d.wi > d.total) return h('div.flag', 'WI headcount is larger than total headcount');
        if (d.wi != null && pr && pr.wi && Math.abs(d.wi - pr.wi) / pr.wi >= 0.3) return h('div.flag', 'WI headcount moved ' + U.pctText(U.pct(d.wi, pr.wi)) + ' from last quarter. Worth confirming.');
        return null;
      };
      root.append(h('div.card.flush', h('table.grid',
        h('thead', h('tr', h('th', 'Company'), h('th.num', P.quarterLabel(pq) + ' reported'), h('th.num', 'Total headcount'), h('th.num', 'WI headcount'), h('th.num', 'WI payroll'), h('th', 'Status'), h('th', ''))),
        h('tbody', ps.map(p => {
          const pr = FO.hc(p, pq), st = status(p), r = (p.requests || {})[q] || {};
          return h('tr', h('td', h('strong', p.name), h('div.muted', p.ceo || 'No CEO saved'), flag(p)),
            h('td.num.muted', pr ? [U.num(pr.total) || '?', U.num(pr.wi) || '?', U.money(pr.payroll) || '?'].join(' / ') : 'none on file'),
            cell(p, 'total'), cell(p, 'wi'), cell(p, 'payroll', true),
            h('td', U.pill(label[st][0], label[st][1]), r.sentOn && st !== 'received' ? h('div.muted', 'Sent ' + r.sentOn + (r.remindedOn ? ', reminded ' + r.remindedOn : '')) : null),
            h('td.actions.stacked', h('button.small', { onclick: () => replyModal(p) }, 'Paste reply'), h('button.small', { onclick: () => draftsModal([p], st !== 'todo') }, st === 'todo' ? 'Request' : 'Remind')));
        })))));
      root.append(h('p.muted.note', outstanding.length ? 'Still waiting on: ' + outstanding.map(p => p.name).join(', ') + '.' : 'Every company has reported. Download the spreadsheet and send it' + (FO.state.settings.complianceInvestor ? ' to ' + FO.state.settings.complianceInvestor : '') + '.'));
    }
  };
  FO.reportingStatus = status;
})();
