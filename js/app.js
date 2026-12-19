/* Shell: sidebar, quarter switcher, the "This quarter" home page, routing. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  const BASE_ORDER = ['reporting', 'dashboard', 'outreach', 'triage', 'dealflow', 'social', 'website', 'data'];
  const order = () => (FO.sync && FO.sync.active ? BASE_ORDER.concat('team') : BASE_ORDER);
  let current = 'home';

  FO.tools.home = {
    title: 'This quarter',
    render(root) {
      const s = FO.state.settings, q = FO.q();
      if (!FO.state.portcos.length) {
        root.append(h('div.welcome', h('h2', 'Seven recurring jobs, one place'), h('p', 'This toolkit handles the quarterly reporting emails and spreadsheet, portfolio financial tracking, investor and corporate outreach, email sorting, incoming investment requests, LinkedIn drafts and website upkeep. It drafts and organizes. A person always reviews and sends.'),
          h('div.row', FO.sync.can('admin') ? h('button.primary', { onclick: () => { FO.replaceAll(FO.demo()); } }, 'Explore with sample data') : null, h('button' + (FO.sync.can('admin') ? '' : '.primary'), { onclick: () => FO.go('data') }, 'Start with your own companies')),
          h('p.muted', FO.sync.active ? 'This is the shared team workspace. What you add here is visible to everyone on the team.' : 'Sample data is fictional and can be erased in one step under Companies and contacts.')));
        return;
      }
      const steps = [['reporting', 'Collect headcount and payroll', 'Email each CEO, record replies, send the spreadsheet' + (s.complianceInvestor ? ' to ' + s.complianceInvestor : '')],
        ['dashboard', 'Load financial statements', 'P&L, balance sheet and budget comparison for each company'],
        ['outreach', 'Send investor and corporate updates', 'Fundraising status and summaries to investors, check ins to corporates'],
        ['website', 'Check the website', 'Portfolio page, team page, links']];
      root.append(h('p.lede', P.quarterLabel(q) + ' closed on ' + P.quarterEnd(q) + '. Here is where the quarterly work stands.'));
      root.append(h('ol.steps', steps.map(([id, title, sub]) => {
        const sm = FO.tools[id].summary() || { done: 0, total: 0, label: '' };
        const frac = sm.total ? sm.done / sm.total : 0, complete = sm.total > 0 && sm.done === sm.total;
        return h('li.step' + (complete ? '.complete' : ''), h('button.step-btn', { onclick: () => FO.go(id) },
          h('span.step-title', title), h('span.step-sub', sub),
          h('span.meter', { role: 'img', 'aria-label': sm.done + ' of ' + sm.total + ' ' + sm.label }, h('span.meter-fill', { style: 'width:' + Math.round(frac * 100) + '%' })),
          h('span.step-count', complete ? 'Done: ' + sm.total + ' of ' + sm.total + ' ' + sm.label : sm.done + ' of ' + sm.total + ' ' + sm.label)));
      })));
      const daily = ['triage', 'dealflow', 'social'].map(id => ({ id, sm: FO.tools[id].summary() }));
      root.append(h('h3', 'Day to day'), h('div.daily', daily.map(({ id, sm }) => h('button.daily-item', { onclick: () => FO.go(id) }, h('strong', FO.tools[id].title), h('span' + (sm ? '' : '.muted'), sm ? sm.text : 'Nothing waiting')))));
    }
  };

  function nav() {
    const groups = {};
    order().forEach(id => { const t = FO.tools[id]; (groups[t.group] = groups[t.group] || []).push(id); });
    const link = id => h('a.nav-link' + (current === id ? '.on' : ''), { href: '#' + id, 'aria-current': current === id ? 'page' : null }, FO.tools[id].title);
    const q = FO.q();
    FO.ui.fill(document.getElementById('nav'), 
      h('div.brand', h('div.brand-name', FO.state.settings.fundName || 'Fund ops toolkit'), h('div.brand-sub', (FO.state.settings.fundName ? 'Fund ops toolkit by ' : 'by ') + 'Wisconsin Tech Consulting')),
      h('div.quarter', h('button', { 'aria-label': 'Previous quarter', onclick: () => setQ(P.prevQuarter(q)) }, '\u2039'), h('div', h('div.quarter-label', P.quarterLabel(q)), h('div.quarter-sub', 'Reporting quarter')), h('button', { 'aria-label': 'Next quarter', onclick: () => setQ(P.nextQuarter(q)) }, '\u203A')),
      link('home'), Object.entries(groups).map(([g, ids]) => [h('div.nav-group', g), ids.map(link)]),
      FO.sync && FO.sync.active ? h('div.account', h('div.account-name', FO.sync.user.name), h('div.sync-status.' + FO.sync.status, { id: 'sync-status', role: 'status' }, { saved: 'All changes saved', saving: 'Saving...', offline: 'Not saved yet. Retrying...', readonly: 'View only' }[FO.sync.status]), h('button.signout', { onclick: FO.sync.signOut }, 'Sign out'))
        : h('div.account', h('div.sync-status', FO.sync && FO.sync.preview ? 'Preview. Downloads and email-app buttons are off here; everything else works. Data stays in this browser.' : 'Single-user mode. Data stays in this browser.')));
  }
  function setQ(q) { FO.state.settings.quarter = q; FO.save(); nav(); FO.refresh(); }
  FO.refreshChrome = nav;
  // Swap in a whole new data set (sample data, restore, erase). In team mode each person's quarter and private triage stay put.
  FO.replaceAll = function (next) {
    if (FO.sync.active) { next.settings.quarter = FO.state.settings.quarter; next.inbox = FO.state.inbox.concat((next.inbox || []).filter(m => !m.id)); }
    FO.state = next; FO.save(); nav(); FO.refresh();
  };
  FO.refresh = function () {
    const main = document.getElementById('main'), t = FO.tools[current], y = window.scrollY;
    const root = h('div.view');
    root.append = (...kids) => Element.prototype.append.apply(root, Array.from(h('div', null, kids).childNodes)); // tolerate null and nested lists
    FO.ui.fill(main, h('header.view-head', h('h1', t.title)), root);
    try { t.render(root); } catch (e) { console.error(e); root.append(U.empty('This page hit a problem', e.message + '. Your saved data is not affected. Reload the page, and if it keeps happening, download a backup under Companies and contacts and report it.')); }
    document.title = t.title + ' | ' + (FO.state.settings.fundName || 'Fund ops toolkit');
    window.scrollTo(0, y);
    if (FO.sync && FO.sync.onRender) FO.sync.onRender();
  };
  FO.go = function (id, section) {
    if (section && FO.tools[id].focus) FO.tools[id].focus(section);
    if (location.hash === '#' + id) { current = id; nav(); FO.refresh(); } else location.hash = id;
  };
  function route() {
    const id = location.hash.slice(1);
    current = FO.tools[id] && (id !== 'team' || (FO.sync && FO.sync.active)) ? id : 'home';
    document.querySelectorAll('.modal-wrap').forEach(m => m.remove()); // a dialog never outlives its page
    nav(); FO.refresh(); window.scrollTo(0, 0);
  }
  FO.start = function () { window.addEventListener('hashchange', route); route(); }; // called by js/sync.js once it knows which mode applies
})();
