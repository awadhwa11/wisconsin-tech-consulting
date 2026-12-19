/* Website upkeep: a quarterly checklist, a list of requested changes, and
   ready-to-paste portfolio page content built from the company records. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  const esc = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function snippet() {
    return '<section class="portfolio">\n' + FO.state.portcos.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p =>
      '  <article class="portfolio-company">\n    <h3>' + (p.website ? '<a href="' + esc(p.website) + '">' + esc(p.name) + '</a>' : esc(p.name)) + '</h3>\n' + (p.sector ? '    <p class="sector">' + esc(p.sector) + '</p>\n' : '') + '    <p>' + esc(p.description) + '</p>\n  </article>').join('\n') + '\n</section>';
  }
  const plain = () => FO.state.portcos.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => p.name + (p.sector ? ' (' + p.sector + ')' : '') + '\n' + (p.description || '') + (p.website ? '\n' + p.website : '')).join('\n\n');
  FO.tools.website = {
    title: 'Website upkeep', group: 'As needed',
    summary() {
      const tasks = FO.state.settings.siteTasks || [], done = (FO.state.siteDone[FO.q()] || {});
      return tasks.length ? { done: tasks.filter(t => done[t]).length, total: tasks.length, label: 'website checks done' } : null;
    },
    render(root) {
      const s = FO.state.settings, q = FO.q(), done = FO.state.siteDone[q] = FO.state.siteDone[q] || {};
      const tasks = s.siteTasks || [];
      const add = { text: '' };
      root.append(h('div.two-col',
        h('div.card', h('h3', 'Checks for ' + P.quarterLabel(q)), s.websiteUrl ? h('p.muted', 'Site: ', h('a', { href: s.websiteUrl, target: '_blank', rel: 'noopener' }, s.websiteUrl)) : h('p.flag', 'Add the website address under Companies and contacts.'),
          h('ul.checklist', tasks.map(t => h('li', h('label.check', h('input', { type: 'checkbox', checked: !!done[t], onchange: e => { done[t] = e.target.checked ? U.today() : null; FO.save(); FO.refresh(); } }), h('span', t, done[t] ? h('span.muted', ' done ' + done[t]) : null)),
            h('button.small.ghost', { 'aria-label': 'Remove check: ' + t, onclick: () => { s.siteTasks = tasks.filter(x => x !== t); FO.save(); FO.refresh(); } }, 'Remove')))),
          h('div.row', h('input.grow', { placeholder: 'Add a check', 'aria-label': 'New check', oninput: e => { add.text = e.target.value; } }), h('button', { onclick: () => { if (add.text.trim()) { s.siteTasks = tasks.concat(add.text.trim()); FO.save(); FO.refresh(); } } }, 'Add'))),
        h('div.card', h('h3', 'Broken link and page check'), h('p', 'A script in this project crawls the site and lists broken links, missing page titles and descriptions, images without alt text, and out of date copyright years.'),
          h('pre.code', 'python scripts/site_check.py ' + (s.websiteUrl || 'https://yourfund.com')), h('p.muted', 'It needs Python 3 and nothing else. It writes site-report.csv next to where you run it. See the README for details.'),
          h('button', { onclick: () => U.copy('python scripts/site_check.py ' + (s.websiteUrl || 'https://yourfund.com'), 'Command') }, 'Copy command'))));
      root.append(h('div.card', h('h3', 'Portfolio page content'), h('p.muted', 'Built from the ' + FO.state.portcos.length + ' company records, in alphabetical order. Update a company once under Companies and contacts and the website text, investor update and social posts all stay consistent.'),
        FO.state.portcos.length ? [h('pre.code.tall', snippet()), h('div.row', h('button', { onclick: () => U.copy(snippet(), 'HTML') }, 'Copy HTML'), h('button', { onclick: () => U.copy(plain(), 'Text') }, 'Copy as plain text'), h('span.muted', 'Use plain text for site builders like Squarespace or Wix.'))] : h('p.muted', 'No companies yet.')));
      const req = { text: '', page: '' };
      const reqs = FO.state.siteRequests;
      root.append(h('div.card', h('h3', 'Requested changes'), h('div.form-grid', U.field('Page', req, 'page', { placeholder: 'Team page' }), U.field('What needs to change', req, 'text', { placeholder: 'Add new associate bio and photo' })),
        h('button.primary', { onclick: () => { if (!req.text.trim()) return U.toast('Describe the change first', 'warn'); reqs.unshift({ id: FO.uid(), date: U.today(), page: req.page, text: req.text.trim(), done: '' }); FO.save(); FO.refresh(); } }, 'Add change'),
        reqs.length ? h('table.grid', h('thead', h('tr', h('th', 'Asked'), h('th', 'Page'), h('th', 'Change'), h('th', 'Status'), h('th', ''))), h('tbody', reqs.map(r => h('tr', h('td', r.date), h('td', r.page), h('td', r.text),
          h('td', r.done ? U.pill('Done ' + r.done, 'good') : U.pill('Open', 'warn')), h('td.actions', h('button.small', { onclick: () => { r.done = r.done ? '' : U.today(); FO.save(); FO.refresh(); } }, r.done ? 'Reopen' : 'Mark done'), h('button.small', { onclick: () => { FO.state.siteRequests = reqs.filter(x => x !== r); FO.save(); FO.refresh(); } }, 'Delete')))))) : h('p.muted', 'No open requests.'),
        reqs.some(r => !r.done) ? h('button', { onclick: () => U.copy(reqs.filter(r => !r.done).map((r, i) => (i + 1) + '. ' + (r.page ? r.page + ': ' : '') + r.text).join('\n'), 'Open changes') }, 'Copy open changes to send to whoever edits the site') : null));
    }
  };
})();
