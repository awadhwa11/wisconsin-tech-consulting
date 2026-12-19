/* Team: accounts, roles, sign-in links and the activity log. Team mode only. */
(function () {
  'use strict';
  const FO = window.FO, U = FO.ui, h = U.h;
  const ROLES = { admin: 'Admin', editor: 'Editor', viewer: 'View only' };
  const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const COLS = { portcos: 'company', contacts: 'contact', deals: 'investment request', posts: 'post', corpNotes: 'corporate note', siteRequests: 'website change', settings: 'fund settings', siteDone: 'website checklist', outreachLog: 'outreach log' };
  function linkModal(name, token) {
    const link = location.origin + location.pathname + '#invite=' + token;
    U.modal('Sign-in link for ' + name, h('div.stack', h('p', 'Send this link to ' + name + ' yourself (email or chat). It lets them choose a password, works once, and expires in 7 days.'), h('pre.code', link)),
      close => [h('button.primary', { onclick: () => U.copy(link, 'Link') }, 'Copy link'), h('button', { onclick: close }, 'Done')]);
  }
  FO.tools.team = {
    title: 'Team and activity', group: 'Setup',
    render(root) {
      const S = FO.sync, me = S.user, admin = me.role === 'admin';
      const pw = { current: '', password: '' };
      root.append(h('div.card', h('h3', 'Your account'), h('p', me.name + ', ' + me.email + '. Access: ' + ROLES[me.role] + '.'),
        h('details', h('summary', 'Change your password'), h('div.form-grid', U.field('Current password', pw, 'current', { type: 'password' }), U.field('New password (10 characters or more)', pw, 'password', { type: 'password' })),
          h('button', { onclick: async () => { const r = await S.call('POST', '/api/password', pw); U.toast(r.status === 200 ? 'Password changed' : r.json.error, r.status === 200 ? '' : 'bad'); } }, 'Change password'))));
      const people = h('div.card', h('h3', 'People'), h('p.muted', 'Loading...')), log = h('div.card', h('h3', 'Recent activity'), h('p.muted', 'Loading...'));
      root.append(people, log);
      const load = async () => {
        const a = await S.call('GET', '/api/activity?limit=150');
        U.fill(log, h('h3', 'Recent activity'), a.json.activity && a.json.activity.length ? h('table.grid', h('tbody', a.json.activity.map(x => h('tr', h('td.nowrap.muted', when(x.at)), h('td', h('strong', x.user_name), ' ' + x.action + (x.col ? ' ' + (COLS[x.col] || x.col) + (x.label && x.col !== 'settings' ? ': ' + x.label : '') : '')))))) : h('p.muted', 'Nothing yet.'));
        if (!admin) return U.fill(people, h('h3', 'People'), h('p', S.team.map(t => t.name).join(', ')), h('p.muted', 'Admins add people and set access.'));
        const r = await S.call('GET', '/api/users'), draft = { name: '', email: '', role: 'editor' };
        const patch = async (u, body) => { const x = await S.call('PATCH', '/api/users/' + u.id, body); if (x.status !== 200) U.toast(x.json.error, 'bad'); load(); };
        U.fill(people, h('h3', r.json.users.filter(u => u.active).length + ' people'),
          h('p.muted', 'Editors can change everything except accounts. View only is for people who should see the dashboard and status but not edit. Email triage is private to each person.'),
          h('table.grid', h('thead', h('tr', h('th', 'Name'), h('th', 'Email'), h('th', 'Access'), h('th', 'Status'), h('th', ''))), h('tbody', r.json.users.map(u => h('tr', h('td', h('strong', u.name)), h('td', u.email),
            h('td', h('select', { 'aria-label': 'Access for ' + u.name, disabled: !u.active, onchange: e => patch(u, { role: e.target.value }) }, Object.entries(ROLES).map(([v, l]) => h('option', { value: v, selected: u.role === v }, l)))),
            h('td', !u.active ? U.pill('Turned off') : u.joined ? U.pill('Active', 'good') : U.pill('Invited, not signed in yet', 'warn')),
            h('td.actions', h('button.small', { disabled: !u.active, onclick: async () => { const x = await S.call('POST', '/api/users/' + u.id + '/reset'); if (x.status === 200) linkModal(u.name, x.json.inviteToken); else U.toast(x.json.error, 'bad'); } }, 'New sign-in link'),
              u.id !== me.id ? h('button.small', { onclick: () => { if (u.active && !confirm('Turn off ' + u.name + "'s account? They are signed out at once and can no longer sign in.")) return; patch(u, { active: !u.active }); } }, u.active ? 'Turn off' : 'Turn on') : null))))),
          h('h3', 'Add a person'), h('div.form-grid', U.field('Name', draft, 'name'), U.field('Email', draft, 'email', { type: 'email' }), U.field('Access', draft, 'role', { options: ROLES })),
          h('div.row', h('button.primary', { onclick: async () => { const x = await S.call('POST', '/api/users', draft); if (x.status !== 200) return U.toast(x.json.error, 'bad'); await load(); linkModal(draft.name, x.json.inviteToken); } }, 'Add and get sign-in link'),
            h('a.btn', { href: '/api/admin/export', download: '' }, 'Download full export')));
      };
      load();
    }
  };
})();
