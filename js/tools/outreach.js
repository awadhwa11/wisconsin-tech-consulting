/* Quarterly outreach: the investor update, corporate introductions, and a log
   of the problems corporate contacts say they are trying to solve. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  let tab = 'investors';
  const include = {}; // portco id -> false when left out of this quarter's update
  const first = n => (n || '').trim().split(/\s+/)[0] || 'there';
  const sign = () => { const s = FO.state.settings; return [s.senderName, s.senderTitle, s.fundName].filter(Boolean).join('\n'); };
  const overlap = (a, b) => (a || []).filter(x => (b || []).map(y => y.toLowerCase()).includes(x.toLowerCase()));
  const tagsOf = p => (p.tags || []).concat(p.sector ? [p.sector] : []);
  const log = () => (FO.state.outreachLog[FO.q()] = FO.state.outreachLog[FO.q()] || {});

  function companyBlock(p) {
    return [p.name + (p.sector ? ' (' + p.sector + ')' : ''), 'Fundraising status: ' + FO.FUNDRAISING[p.fundraising || 'none'], p.description || '', p.execSummary && p.execSummary !== p.description ? 'Summary: ' + p.execSummary : '', p.news ? 'Recent news: ' + p.news : '', p.website || '']
      .filter(Boolean).join('\n');
  }
  function investorDraft(c) {
    const s = FO.state.settings, ps = FO.state.portcos.filter(p => include[p.id] !== false);
    const order = ['now', 'soon', 'later', 'none'];
    const sorted = ps.slice().sort((a, b) => order.indexOf(a.fundraising || 'none') - order.indexOf(b.fundraising || 'none'));
    const fit = c.interests && c.interests.length ? sorted.filter(p => overlap(tagsOf(p), c.interests).length && ['now', 'soon'].includes(p.fundraising)) : [];
    const lines = ['Hi ' + first(c.name) + ',', '', 'Here is our ' + P.quarterLabel(FO.q()) + ' update on the ' + (s.fundName || 'fund') + ' portfolio. Each company is listed with its fundraising status, in case one is a fit for something you are looking at.'];
    if (fit.length) lines.push('', 'Given what ' + (c.org || 'you') + ' invests in, ' + fit.map(p => p.name).join(' and ') + ' may be worth a closer look.');
    sorted.forEach(p => lines.push('', companyBlock(p)));
    lines.push('', 'If any of these are of interest, reply to me and I will make the introduction and send the full executive summary.', '', sign());
    return { to: c.email, subject: (s.fundName || 'Portfolio') + ' update: ' + P.quarterLabel(FO.q()), body: lines.join('\n') };
  }
  function corporateDraft(c) {
    const s = FO.state.settings;
    const fit = FO.state.portcos.filter(p => overlap(tagsOf(p), c.interests).length);
    const list = fit.length ? fit : [];
    const lines = ['Hi ' + first(c.name) + ',', '', 'I hope the quarter is going well.'];
    if (list.length) {
      lines.push('', 'A few of our portfolio companies are working on things that may be useful to ' + (c.org || 'your team') + ':');
      list.forEach(p => lines.push('', p.name + ': ' + (p.description || p.sector || '')));
      lines.push('', 'If any of these look relevant, I am glad to introduce you to the founder.');
    } else lines.push('', 'I wanted to check in as we plan the next quarter with our portfolio companies.');
    lines.push('', 'I would also like to ask: what problems is ' + (c.org || 'your team') + ' trying to solve right now? We share what we hear with our founders, and it often leads to a useful conversation.', '', sign());
    return { to: c.email, subject: 'Checking in from ' + (s.fundName || 'the fund'), body: lines.join('\n'), fit };
  }
  function sentToggle(c) {
    const l = log();
    return h('button', { onclick: e => { l[c.id] = l[c.id] ? null : U.today(); FO.save(); e.target.textContent = l[c.id] ? 'Sent ' + l[c.id] + ' (undo)' : 'Mark as sent'; } }, l[c.id] ? 'Sent ' + l[c.id] + ' (undo)' : 'Mark as sent');
  }
  function investors(root) {
    const ps = FO.state.portcos, inv = FO.state.contacts.filter(c => c.type === 'investor');
    if (!ps.length || !inv.length) return root.append(U.empty('Add companies and investor contacts first', 'The update is written from each company\'s description, executive summary and fundraising status, and addressed to each investor contact.', h('button.primary', { onclick: () => FO.go('data') }, 'Open companies and contacts')));
    const gaps = ps.filter(p => !p.description || !p.execSummary);
    root.append(h('div.card', h('h3', 'Confirm what goes in the ' + P.quarterLabel(FO.q()) + ' update'),
      h('p.muted', 'Check each company\'s status before writing. Changes here are saved to the company record.'),
      h('table.grid', h('thead', h('tr', h('th', 'Include'), h('th', 'Company'), h('th', 'Fundraising status'), h('th', 'Recent news (optional)'), h('th', ''))),
        h('tbody', ps.map(p => h('tr', h('td', h('input', { type: 'checkbox', 'aria-label': 'Include ' + p.name, checked: include[p.id] !== false, onchange: e => { include[p.id] = e.target.checked; drafts(); } })),
          h('td', h('strong', p.name), !p.description || !p.execSummary ? h('div.flag', 'Missing ' + [!p.description && 'description', !p.execSummary && 'executive summary'].filter(Boolean).join(' and ')) : null),
          h('td', h('select', { 'aria-label': 'Fundraising status for ' + p.name, onchange: e => { p.fundraising = e.target.value; FO.save(); drafts(); } }, Object.entries(FO.FUNDRAISING).map(([v, l]) => h('option', { value: v, selected: (p.fundraising || 'none') === v }, l)))),
          h('td', h('input', { value: p.news || '', placeholder: 'One line of news', onchange: e => { p.news = e.target.value; FO.save(); drafts(); } })),
          h('td.actions', h('button.small', { onclick: () => FO.editPortco(p) }, 'Edit summary')))))),
      gaps.length ? h('p.flag', gaps.length + ' compan' + (gaps.length === 1 ? 'y is' : 'ies are') + ' missing text that the update uses.') : null));
    const box = h('div.stack');
    const sentCount = () => inv.filter(c => log()[c.id]).length;
    function drafts() {
      FO.ui.fill(box, h('div.toolbar', h('h3', inv.length + ' investor emails'), h('div.row',
        h('button', { onclick: () => U.download('investor update ' + FO.q() + '.txt', inv.map(c => { const d = investorDraft(c); return 'To: ' + d.to + '\nSubject: ' + d.subject + '\n\n' + d.body; }).join('\n\n==========\n\n')) }, 'Download all as one file'),
        h('button', { onclick: () => U.copy(inv.map(c => c.email).filter(Boolean).join('; '), 'Addresses') }, 'Copy all addresses'))),
        inv.map(c => U.draftCard(investorDraft(c), { rows: 12, file: 'Update for ' + (c.org || c.name), badge: h('span.muted', [c.name, c.org].filter(Boolean).join(', ')), extra: sentToggle(c) })));
    }
    drafts(); root.append(box);
  }
  function corporates(root) {
    const corp = FO.state.contacts.filter(c => c.type === 'corporate');
    if (!corp.length) return root.append(U.empty('No corporate contacts yet', 'Add the companies you have relationships with, and the areas each one cares about. Each email suggests the portfolio companies that match.', h('button.primary', { onclick: () => FO.go('data') }, 'Add contacts')));
    root.append(h('p.muted', 'Each email suggests portfolio companies whose tags match the contact\'s interests, then asks what problems they are trying to solve. Record the answers under "What we heard".'));
    root.append(h('div.stack', corp.map(c => { const d = corporateDraft(c); return U.draftCard(d, { rows: 12, file: 'Check in with ' + (c.org || c.name), badge: h('span.muted', (c.org || c.name) + (d.fit.length ? ': matches ' + d.fit.map(p => p.name).join(', ') : ': no tag matches, general check in')), extra: sentToggle(c) }); })));
  }
  function heard(root) {
    const corp = FO.state.contacts.filter(c => c.type === 'corporate');
    const draft = { contactId: corp[0] ? corp[0].id : '', problem: '', tags: [] };
    root.append(h('div.card', h('h3', 'Record a problem a corporate contact raised'),
      h('div.form-grid', U.field('Who said it', draft, 'contactId', { options: Object.fromEntries([['', 'Someone not in contacts']].concat(corp.map(c => [c.id, (c.org || c.name)]))) }),
        U.field('Topics', draft, 'tags', { list: true, placeholder: 'energy, supply chain', hint: 'Comma separated. Matched against company tags.' }),
        U.field('The problem, in their words', draft, 'problem', { rows: 3, wide: true })),
      h('button.primary', { onclick: () => { if (!draft.problem.trim()) return U.toast('Write the problem first', 'warn'); FO.state.corpNotes.unshift({ id: FO.uid(), date: U.today(), contactId: draft.contactId, problem: draft.problem.trim(), tags: draft.tags }); FO.save(); FO.refresh(); } }, 'Save note')));
    const notes = FO.state.corpNotes;
    if (!notes.length) return root.append(U.empty('Nothing recorded yet', 'When a corporate contact tells you what they are working on, save it here. The page then shows which portfolio companies should hear about it.'));
    notes.forEach(n => {
      const c = FO.state.contacts.find(x => x.id === n.contactId);
      const tags = (n.tags || []).concat(c ? c.interests || [] : []);
      const fit = FO.state.portcos.filter(p => overlap(tagsOf(p), tags).length);
      const relay = p => U.modal('Note to ' + p.name, U.draftCard({ to: p.email, subject: 'Something we heard that may be relevant to ' + p.name,
        body: ['Hi ' + first(p.ceo) + ',', '', 'In a recent conversation, ' + (c ? 'a contact at ' + (c.org || c.name) : 'one of our corporate contacts') + ' described a problem that sounds close to what you do:', '', n.problem, '', 'If you would like an introduction, let me know and I will ask whether they are open to a conversation.', '', sign()].join('\n') }));
      root.append(h('div.card.note-card', h('div.row.between', h('strong', c ? (c.org || c.name) : 'Unlisted contact'), h('span.muted', n.date)), h('p', n.problem),
        h('div.row', (n.tags || []).map(t => U.pill(t)), fit.length ? h('span.muted', 'Could matter to:') : h('span.muted', 'No portfolio company tags match yet.'), fit.map(p => h('button.small', { onclick: () => relay(p) }, 'Write to ' + p.name)),
          h('button.small.ghost', { onclick: () => { FO.state.corpNotes = notes.filter(x => x !== n); FO.save(); FO.refresh(); } }, 'Delete'))));
    });
    root.append(h('button', { onclick: () => U.download('what we heard ' + FO.q() + '.csv', P.toCsv([['Date', 'Contact', 'Problem', 'Topics']].concat(notes.map(n => { const c = FO.state.contacts.find(x => x.id === n.contactId); return [n.date, c ? c.org || c.name : '', n.problem, (n.tags || []).join('; ')]; }))), 'text/csv') }, 'Download notes as a spreadsheet'));
  }
  FO.tools.outreach = {
    title: 'Investor and corporate outreach', group: 'Each quarter',
    summary() {
      const cs = FO.state.contacts.filter(c => c.type === 'investor' || c.type === 'corporate'); if (!cs.length) return null;
      return { done: cs.filter(c => log()[c.id]).length, total: cs.length, label: 'outreach emails sent' };
    },
    render(root) {
      const tabs = [['investors', 'Investor update'], ['corporates', 'Corporate check in'], ['heard', 'What we heard']];
      root.append(h('div.tabs', { role: 'tablist' }, tabs.map(([k, l]) => h('button.tab' + (tab === k ? '.on' : ''), { role: 'tab', 'aria-selected': tab === k, onclick: () => { tab = k; FO.refresh(); } }, l))));
      ({ investors, corporates, heard })[tab](root);
    }
  };
})();
