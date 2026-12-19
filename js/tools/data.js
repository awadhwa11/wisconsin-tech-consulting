/* Companies and contacts: the shared records every other tool reads from,
   plus fund details, deal criteria, imports and backup. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  let focus = null;
  const TYPES = { investor: 'Investor', corporate: 'Corporate partner', legal: 'Legal counsel', other: 'Other' };

  FO.editPortco = function (p) {
    const isNew = !p;
    p = p || { id: FO.uid(), name: '', ceo: '', email: '', sector: '', tags: [], description: '', execSummary: '', fundraising: 'none', website: '', news: '', hc: {}, fin: [], requests: {} };
    U.modal(isNew ? 'Add a portfolio company' : p.name, h('div.form-grid', U.field('Company name', p, 'name'), U.field('CEO', p, 'ceo'), U.field('CEO email', p, 'email', { type: 'email' }), U.field('Website', p, 'website'),
      U.field('Sector', p, 'sector', { placeholder: 'Digital health' }), U.field('Tags', p, 'tags', { list: true, placeholder: 'healthcare, software', hint: 'Comma separated. Used to match companies with investor and corporate interests.' }),
      U.field('Fundraising status', p, 'fundraising', { options: FO.FUNDRAISING }), h('span'),
      U.field('Brief description', p, 'description', { rows: 2, wide: true, hint: 'One or two sentences. Used on the website, in updates and in posts.' }), U.field('Executive summary', p, 'execSummary', { rows: 5, wide: true })),
      close => [!isNew ? h('button.ghost', { onclick: () => { if (confirm('Delete ' + p.name + ' and all of its saved numbers?')) { FO.state.portcos = FO.state.portcos.filter(x => x !== p); FO.save(); close(); FO.refresh(); } } }, 'Delete company') : null,
        h('button.primary', { onclick: () => { if (!p.name.trim()) return U.toast('Give the company a name', 'warn'); if (isNew) FO.state.portcos.push(p); FO.save(); close(); FO.refresh(); } }, isNew ? 'Add company' : 'Done')]);
  };
  function editContact(c) {
    const isNew = !c;
    c = c || { id: FO.uid(), name: '', org: '', email: '', type: 'investor', interests: [], notes: '' };
    U.modal(isNew ? 'Add a contact' : c.name || c.org, h('div.form-grid', U.field('Name', c, 'name'), U.field('Organization', c, 'org'), U.field('Email', c, 'email', { type: 'email' }), U.field('Type', c, 'type', { options: TYPES }),
      U.field('Interests', c, 'interests', { list: true, wide: true, placeholder: 'energy, hardware', hint: 'Comma separated. Matched against company tags when writing outreach.' }), U.field('Notes', c, 'notes', { rows: 2, wide: true })),
      close => [!isNew ? h('button.ghost', { onclick: () => { FO.state.contacts = FO.state.contacts.filter(x => x !== c); FO.save(); close(); FO.refresh(); } }, 'Delete contact') : null,
        h('button.primary', { onclick: () => { if (!c.name.trim() && !c.org.trim()) return U.toast('Add a name or organization', 'warn'); if (isNew) FO.state.contacts.push(c); FO.save(); close(); FO.refresh(); } }, isNew ? 'Add contact' : 'Done')]);
  }
  const list = v => String(v || '').split(/[;,]/).map(x => x.trim()).filter(Boolean);
  const get = (o, ...names) => { for (const n of names) if (o[n]) return o[n]; return ''; };
  async function importFile(kind, file) {
    let rows;
    if (/\.xlsx$/i.test(file.name)) { const sh = (await U.readWorkbook(file))[0]; rows = P.csvObjects(P.toCsv(sh ? sh.grid : [])); }
    else rows = P.csvObjects(await U.readFile(file));
    let n = 0, skipped = 0;
    if (kind === 'portcos') rows.forEach(r => {
      const name = get(r, 'company', 'company name', 'name'); if (!name) return skipped++;
      let p = FO.state.portcos.find(x => x.name.toLowerCase() === name.toLowerCase());
      if (!p) { p = { id: FO.uid(), name, hc: {}, fin: [], requests: {}, tags: [], fundraising: 'none' }; FO.state.portcos.push(p); }
      const fr = get(r, 'fundraising', 'fundraising status').toLowerCase();
      Object.assign(p, { ceo: get(r, 'ceo', 'ceo name') || p.ceo || '', email: get(r, 'email', 'ceo email') || p.email || '', sector: get(r, 'sector') || p.sector || '', website: get(r, 'website') || p.website || '',
        description: get(r, 'description', 'brief description') || p.description || '', execSummary: get(r, 'executive summary', 'summary') || p.execSummary || '',
        tags: list(get(r, 'tags')).length ? list(get(r, 'tags')) : p.tags, fundraising: /now|current/.test(fr) ? 'now' : /3/.test(fr) ? 'soon' : /6/.test(fr) ? 'later' : p.fundraising || 'none' }); n++;
    });
    if (kind === 'contacts') rows.forEach(r => {
      const name = get(r, 'name', 'contact', 'full name'), org = get(r, 'organization', 'company', 'org', 'firm'), email = get(r, 'email', 'e-mail address', 'email address');
      if (!name && !org) return skipped++;
      if (email && FO.state.contacts.some(c => (c.email || '').toLowerCase() === email.toLowerCase())) return skipped++;
      const t = get(r, 'type', 'category').toLowerCase();
      FO.state.contacts.push({ id: FO.uid(), name, org, email, type: /corp/.test(t) ? 'corporate' : /legal|counsel|law/.test(t) ? 'legal' : /invest|lp|vc|angel/.test(t) || !t ? 'investor' : 'other', interests: list(get(r, 'interests', 'tags')), notes: get(r, 'notes') }); n++;
    });
    if (kind === 'history') rows.forEach(r => {
      const name = get(r, 'company', 'company name'), p = FO.state.portcos.find(x => x.name.toLowerCase() === name.toLowerCase()), q = P.detectQuarter(get(r, 'quarter', 'period'));
      if (!p || !q) return skipped++;
      p.hc = p.hc || {};
      p.hc[q] = Object.assign(p.hc[q] || {}, { total: P.parseNumber(get(r, 'total headcount', 'headcount', 'total')), wi: P.parseNumber(get(r, 'wi headcount', 'wisconsin headcount', 'wi')), payroll: P.parseNumber(get(r, 'wi payroll', 'wisconsin payroll', 'payroll')) }); n++;
    });
    FO.save(); FO.refresh();
    U.toast('Imported ' + n + ' row' + (n === 1 ? '' : 's') + (skipped ? ', skipped ' + skipped + ' (missing name, duplicate, or company not found)' : ''), skipped ? 'warn' : '');
  }
  const TEMPLATES = {
    portcos: [['Company', 'CEO', 'Email', 'Sector', 'Tags', 'Fundraising', 'Description', 'Executive summary', 'Website'], ['Example Co', 'Jane Doe', 'jane@example.com', 'Software', 'software; healthcare', 'Currently fundraising', 'One or two sentences.', 'Longer summary.', 'https://example.com']],
    contacts: [['Name', 'Organization', 'Email', 'Type', 'Interests', 'Notes'], ['John Roe', 'Example Capital', 'john@example.com', 'Investor', 'software; energy', '']],
    history: [['Company', 'Quarter', 'Total headcount', 'WI headcount', 'WI payroll'], ['Example Co', 'Q2 2026', '20', '17', '391000']]
  };
  const importRow = (kind, label) => h('div.row', U.filePicker('Import ' + label, '.csv,.xlsx', false, f => importFile(kind, f[0])), h('button.ghost', { onclick: () => U.download(kind + '-template.csv', P.toCsv(TEMPLATES[kind]), 'text/csv') }, 'Download template'));

  FO.tools.data = {
    title: 'Companies and contacts', group: 'Setup',
    focus(section) { focus = section; },
    render(root) {
      const s = FO.state.settings, st = FO.state;
      root.append(h('div.card', h('h3', 'Fund details'), h('p.muted', 'Used in email subjects, sign-offs and the spreadsheet heading.'), h('div.form-grid',
        U.field('Fund name', s, 'fundName', { onchange: FO.refreshChrome }), U.field('Website', s, 'websiteUrl', { placeholder: 'https://' }), U.field('Emails are signed by', s, 'senderName'), U.field('Title', s, 'senderTitle'),
        U.field('Sender email', s, 'senderEmail', { type: 'email' }), U.field('Inbox for investment requests', s, 'dealInbox', { type: 'email' }), U.field('Investor who receives the employment report', s, 'complianceInvestor', { wide: true }))));
      root.append(h('div.card', h('div.row.between', h('h3', st.portcos.length + ' portfolio companies'), h('div.row', h('button.primary', { onclick: () => FO.editPortco() }, 'Add company'), importRow('portcos', 'companies'))),
        st.portcos.length ? h('table.grid.clickable', h('thead', h('tr', h('th', 'Company'), h('th', 'CEO'), h('th', 'Sector and tags'), h('th', 'Fundraising'), h('th', 'Missing'))), h('tbody', st.portcos.map(p => {
          const miss = [!p.ceo && 'CEO', !p.email && 'email', !p.description && 'description', !p.execSummary && 'summary'].filter(Boolean);
          return h('tr', { tabindex: 0, onclick: () => FO.editPortco(p), onkeydown: e => { if (e.key === 'Enter') FO.editPortco(p); } }, h('td', h('strong', p.name)), h('td', p.ceo, h('div.muted', p.email)), h('td', p.sector, h('div.muted', (p.tags || []).join(', '))), h('td', FO.FUNDRAISING[p.fundraising || 'none']), h('td', miss.length ? h('span.flag', miss.join(', ')) : h('span.muted', 'complete')));
        }))) : h('p.muted', 'Add each company once. Quarterly reporting, the dashboard, outreach, posts and website content all read from this list.'),
        h('div.row', importRow('history', 'past headcount and payroll'), h('span.muted', 'Bring in earlier quarters so request emails can quote last quarter\'s numbers.'))));
      root.append(h('div.card', h('div.row.between', h('h3', st.contacts.length + ' contacts'), h('div.row', st.contacts.length > 8 ? U.tableFilter('Find a contact') : null, h('button.primary', { onclick: () => editContact() }, 'Add contact'), importRow('contacts', 'contacts'))),
        st.contacts.length ? h('table.grid.clickable', h('thead', h('tr', h('th', 'Name'), h('th', 'Organization'), h('th', 'Type'), h('th', 'Email'), h('th', 'Interests'))), h('tbody', st.contacts.slice().sort((a, b) => a.type.localeCompare(b.type) || (a.org || '').localeCompare(b.org || '')).map(c =>
          h('tr', { tabindex: 0, onclick: () => editContact(c), onkeydown: e => { if (e.key === 'Enter') editContact(c); } }, h('td', h('strong', c.name)), h('td', c.org), h('td', TYPES[c.type] || c.type), h('td', c.email), h('td.muted', (c.interests || []).join(', ')))))) : h('p.muted', 'Investors, corporate partners and legal counsel. Email triage treats everyone here as an important sender.')));
      const critCard = h('div.card', { id: 'criteria' }, h('h3', 'Fund investment criteria'), h('p.muted', 'Deal flow checks each incoming request against these. "Question to ask" is the wording used in the reply when a founder has not covered it. Keywords are what the tool looks for in their message.'),
        s.criteria.map(c => h('div.crit', h('div.form-grid', U.field('Criterion', c, 'label'), U.field('Keywords', c, 'keywords', { list: true }), U.field('Question to ask the founder', c, 'ask', { wide: true })),
          h('button.small.ghost', { onclick: () => { s.criteria = s.criteria.filter(x => x !== c); FO.save(); FO.refresh(); } }, 'Remove criterion'))),
        h('div.row', h('button', { onclick: () => { s.criteria.push({ id: FO.uid(), label: 'New criterion', ask: '', keywords: [] }); FO.save(); FO.refresh(); } }, 'Add criterion'), h('button.ghost', { onclick: () => { if (confirm('Replace your criteria with the starter list?')) { s.criteria = JSON.parse(JSON.stringify(FO.DEFAULT_CRITERIA)); FO.save(); FO.refresh(); } } }, 'Reset to starter list')));
      root.append(critCard);
      const team = FO.sync.active, admin = FO.sync.can('admin');
      const restoreBtn = U.filePicker('Restore from backup', '.json', false, async f => { try { const d = JSON.parse(await U.readFile(f[0])); if (!d.settings || !Array.isArray(d.portcos)) throw new Error('not a backup file'); if (!confirm('Replace ' + (team ? 'the whole team\'s data' : 'everything in this browser') + ' with the backup from ' + f[0].name + '?')) return; FO.replaceAll(Object.assign(FO.blank(), d)); U.toast('Backup restored'); } catch (e) { U.toast('That file is not a toolkit backup', 'bad'); } });
      root.append(h('div.card', h('h3', team ? 'Backup' : 'Backup and moving between computers'),
        h('p', team ? 'This is the shared team workspace. Changes save to the team server as you make them, and the server keeps a dated copy of the database for each of the last 14 days. You can also download a copy here.' : 'Everything you enter is stored in this browser on this computer. Nothing is uploaded. Download a backup regularly, and use it to move your data to another computer or share it with a colleague.'),
        h('div.row', h('button.primary', { onclick: () => U.download('fund-ops-backup-' + U.today() + '.json', JSON.stringify(FO.state, null, 1), 'application/json') }, 'Download backup'),
          admin ? restoreBtn : null,
          admin ? h('button', { onclick: () => { if ((st.portcos.length || team) && !confirm(team ? 'Replace the whole team\'s data with the fictional sample data?' : 'Replace your current data with the fictional sample data?')) return; FO.replaceAll(FO.demo()); U.toast('Sample data loaded'); } }, 'Load sample data') : null,
          admin ? h('button.ghost', { onclick: () => { if (confirm(team ? 'Erase all shared data for the whole team? Accounts are kept. Download a backup first.' : 'Erase everything saved in this browser? Download a backup first if you need it.')) FO.replaceAll(FO.blank()); } }, 'Erase everything') : null),
        team && !admin ? h('p.muted', 'Restoring, loading sample data and erasing are limited to admins.') : null));
      if (focus) { const el = document.getElementById(focus); focus = null; if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 0); }
    }
  };
})();
