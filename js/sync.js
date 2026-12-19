/* Team mode. When the page is served by server/server.js this signs the user
   in, loads the shared records, saves each changed record on its own (so two
   people editing different things never overwrite each other), merges edits to
   the same record field by field, and pulls in other people's changes.
   When there is no server (double-clicked file, static hosting) the app falls
   back to single-user mode and keeps data in this browser. */
(function () {
  'use strict';
  const FO = window.FO, U = FO.ui, h = U.h;
  const ARR = ['portcos', 'contacts', 'corpNotes', 'posts', 'siteRequests', 'deals', 'inbox'], MAPS = ['siteDone', 'outreachLog'], NEWEST_FIRST = ['corpNotes', 'posts', 'siteRequests', 'deals'];
  const QKEY = 'fund-ops-quarter', POLL_MS = 8000;
  const S = FO.sync = { active: false, user: null, team: [], status: 'saved' };
  let snaps = {}, rev = 0, timer = null, flushing = false, dirty = false, needRefresh = false;

  async function call(method, url, body) {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'x-fo': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let json = null; try { json = await r.json(); } catch (e) { /* not JSON: static host */ }
    return { status: r.status, json: json || {} };
  }
  S.call = call;
  S.can = role => !S.active || (S.user && (role === 'edit' ? S.user.role !== 'viewer' : S.user.role === 'admin'));

  // ---------- state <-> records ----------
  const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
  function toRecords(st) {
    const out = {}, s = Object.assign({}, st.settings); delete s.quarter; // the quarter being viewed is each person's own choice
    out['settings/main'] = s;
    ARR.forEach(c => (st[c] || []).forEach(r => { if (!r.id) r.id = FO.uid(); out[c + '/' + r.id] = r; }));
    MAPS.forEach(c => Object.entries(st[c] || {}).forEach(([k, v]) => { if (isObj(v) && Object.keys(v).length) out[c + '/' + k] = v; }));
    return out;
  }
  function getLocal(key) {
    const [c, id] = key.split('/'), st = FO.state;
    return c === 'settings' ? st.settings : ARR.includes(c) ? st[c].find(r => r.id === id) : st[c][id];
  }
  function setLocal(key, data) {
    const [c, id] = key.split('/'), st = FO.state, cur = getLocal(key);
    if (c === 'settings') { const quarter = st.settings.quarter; Object.keys(st.settings).forEach(k => delete st.settings[k]); Object.assign(st.settings, FO.blank().settings, data, { quarter }); return; }
    if (cur) { Object.keys(cur).forEach(k => delete cur[k]); Object.assign(cur, data); return; } // in place, so open screens keep a valid reference
    if (ARR.includes(c)) { if (NEWEST_FIRST.includes(c)) st[c].unshift(data); else st[c].push(data); } else st[c][id] = data;
  }
  function removeLocal(key) {
    const [c, id] = key.split('/'), st = FO.state;
    if (ARR.includes(c)) st[c] = st[c].filter(r => r.id !== id); else if (MAPS.includes(c)) delete st[c][id];
  }
  function build(records) {
    const st = FO.blank();
    st.settings.quarter = localStorage.getItem(QKEY) || st.settings.quarter;
    records.slice().sort((a, b) => a.c - b.c).forEach(r => {
      if (r.col === 'settings') Object.assign(st.settings, r.data, { quarter: st.settings.quarter });
      else if (ARR.includes(r.col)) { if (NEWEST_FIRST.includes(r.col)) st[r.col].unshift(r.data); else st[r.col].push(r.data); }
      else if (MAPS.includes(r.col)) st[r.col][r.id] = r.data;
    });
    FO.state = st;
    const cur = toRecords(st); snaps = {};
    records.forEach(r => { const key = r.col + '/' + r.id; if (cur[key]) snaps[key] = { v: r.v, c: r.c, json: JSON.stringify(cur[key]) }; });
  }
  const label = (key, d) => (d && (d.name || d.company || d.org || d.subject)) || (key.startsWith('settings') ? 'fund settings' : 'a record');

  // ---------- three-way merge ----------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const keyed = a => Array.isArray(a) && a.length > 0 && a.every(x => isObj(x) && x.quarter);
  function merge(base, mine, theirs, stats) {
    if (same(mine, base)) return theirs;
    if (same(theirs, base) || same(mine, theirs)) return mine;
    // Quarterly financial rows merge by quarter instead of as one block.
    if ((keyed(mine) || keyed(theirs)) && [base, mine, theirs].every(x => x == null || keyed(x) || (Array.isArray(x) && !x.length))) {
      const m = a => Object.fromEntries((a || []).map(x => [x.quarter, x]));
      return Object.values(merge(m(base), m(mine), m(theirs), stats)).sort((a, b) => a.quarter.localeCompare(b.quarter));
    }
    if (isObj(mine) && isObj(theirs)) {
      const b = isObj(base) ? base : {}, out = {};
      new Set(Object.keys(theirs).concat(Object.keys(mine))).forEach(k => { const v = merge(b[k], mine[k], theirs[k], stats); if (v !== undefined) out[k] = v; });
      return out;
    }
    stats.conflicts++; return theirs; // both changed the same field: the earlier save stands
  }
  S._merge = merge;

  // ---------- saving ----------
  function setStatus(s) {
    S.status = s;
    const el = document.getElementById('sync-status'); if (!el) return;
    el.textContent = { saved: 'All changes saved', saving: 'Saving...', offline: 'Not saved yet. Retrying...', readonly: 'View only' }[s];
    el.className = 'sync-status ' + s;
  }
  function schedule() {
    try { localStorage.setItem(QKEY, FO.state.settings.quarter); } catch (e) { /* private mode */ }
    dirty = true; clearTimeout(timer); timer = setTimeout(flush, 350); setStatus('saving');
  }
  function restore() { // put local state back to what the server last confirmed
    build(Object.entries(snaps).map(([key, s]) => ({ col: key.split('/')[0], id: key.split('/').slice(1).join('/'), v: s.v, c: s.c, data: JSON.parse(s.json) })));
    FO.refreshChrome(); FO.refresh();
  }
  async function flush() {
    if (flushing) return;
    flushing = true;
    let failed = false, rounds = 0;
    try {
      while (dirty && rounds++ < 5) {
        dirty = false;
        const cur = toRecords(FO.state), ops = [];
        for (const key in cur) { const json = JSON.stringify(cur[key]), s = snaps[key]; if (!s || s.json !== json) ops.push({ key, json, put: true }); }
        for (const key in snaps) if (!cur[key] && key !== 'settings/main') ops.push({ key, put: false });
        for (const op of ops) {
          const s = snaps[op.key], url = '/api/records/' + op.key.split('/').map(encodeURIComponent).join('/');
          const r = await call(op.put ? 'PUT' : 'DELETE', url, op.put ? { base: s ? s.v : 0, data: JSON.parse(op.json) } : { base: s.v });
          if (r.status === 200) { if (op.put) snaps[op.key] = { v: r.json.v, c: s ? s.c : r.json.rev, json: op.json }; else delete snaps[op.key]; continue; }
          if (r.status === 401) { location.reload(); return; }
          if (r.status === 403) { restore(); dirty = false; U.toast(r.json.error || 'Your account cannot change this.', 'warn'); setStatus(S.user.role === 'viewer' ? 'readonly' : 'saved'); return; }
          if (r.status === 409) { resolve(op, r.json.current || {}); continue; }
          if (r.status === 413 || r.status === 400) { U.toast((r.json.error || 'That change could not be saved.') + ' It was undone.', 'bad'); if (s) setLocal(op.key, JSON.parse(s.json)); else removeLocal(op.key); needRefresh = true; continue; }
          throw new Error('server ' + r.status);
        }
      }
    } catch (e) { failed = true; dirty = true; }
    flushing = false;
    if (failed) { setStatus('offline'); clearTimeout(timer); timer = setTimeout(flush, 5000); }
    else setStatus(S.user.role === 'viewer' ? 'readonly' : 'saved');
    softRefresh();
  }
  function resolve(op, theirs) {
    const s = snaps[op.key], mine = op.put ? JSON.parse(op.json) : null;
    if (theirs.deleted) { // they deleted what I was editing
      if (op.put) { removeLocal(op.key); U.toast((theirs.by || 'Someone') + ' deleted ' + label(op.key, mine) + ' while you were editing it.', 'warn'); }
      delete snaps[op.key]; needRefresh = true; return;
    }
    if (!op.put) { // I deleted what they just edited: keep theirs
      setLocal(op.key, theirs.data); snaps[op.key] = { v: theirs.v, c: s.c, json: JSON.stringify(theirs.data) };
      U.toast(label(op.key, theirs.data) + ' was not deleted because ' + (theirs.by || 'someone') + ' just changed it.', 'warn'); needRefresh = true; return;
    }
    const stats = { conflicts: 0 }, merged = merge(s ? JSON.parse(s.json) : {}, mine, theirs.data, stats);
    setLocal(op.key, merged);
    snaps[op.key] = { v: theirs.v, c: s ? s.c : 0, json: JSON.stringify(theirs.data) };
    if (!same(merged, theirs.data)) dirty = true; // send the combined version on the next round
    if (stats.conflicts) U.toast((theirs.by || 'Someone') + ' changed the same part of ' + label(op.key, merged) + ' just before you. Their version was kept; check it and redo your edit if needed.', 'warn');
    needRefresh = true;
  }

  // ---------- receiving other people's changes ----------
  // Never redraw under someone who is in a dialog, in a field, or part way through filling in a form.
  let typedAt = 0;
  document.addEventListener('input', () => { typedAt = Date.now(); }, true);
  S.onRender = () => { needRefresh = false; typedAt = 0; };
  const busy = () => !!document.querySelector('.modal-wrap') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') || Date.now() - typedAt < 90000;
  function softRefresh() { if (needRefresh && !busy()) { needRefresh = false; FO.refreshChrome(); FO.refresh(); } }
  async function poll() {
    if (document.hidden || flushing || dirty) return softRefresh();
    try {
      const r = await call('GET', '/api/changes?since=' + rev);
      if (r.status === 401) return location.reload();
      if (r.status !== 200) return;
      if (flushing || dirty) return; // something was typed while we waited; let the save go first
      const cur = toRecords(FO.state);
      for (const ch of r.json.changes) {
        const key = ch.col + '/' + ch.id, s = snaps[key];
        if (s && s.v >= ch.v) continue; // our own save coming back
        if (cur[key] && (!s || JSON.stringify(cur[key]) !== s.json)) continue; // locally edited; the save will merge it
        if (ch.deleted) { if (s) { removeLocal(key); delete snaps[key]; needRefresh = true; } continue; }
        setLocal(key, ch.data); snaps[key] = { v: ch.v, c: ch.c, json: JSON.stringify(toRecords(FO.state)[key] || ch.data) }; needRefresh = true;
      }
      rev = r.json.rev;
      if (S.status === 'offline') setStatus('saved');
    } catch (e) { /* offline: try again on the next tick */ }
    softRefresh();
  }

  // ---------- sign-in screens ----------
  function screen(title, intro, fields, button, onsubmit, footer) {
    const err = h('p.auth-error', { role: 'alert' }), vals = {};
    const form = h('form.auth-card', { onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; const btn = form.querySelector('button.primary'); btn.disabled = true;
      try { const msg = await onsubmit(vals); if (msg) err.textContent = msg; } catch (x) { err.textContent = 'Could not reach the server. Check your connection and try again.'; }
      btn.disabled = false;
    } }, h('h1', title), intro ? h('p.muted', intro) : null,
      fields.map(([key, lbl, type, auto]) => h('label.field', h('span.field-label', lbl), h('input', { type: type || 'text', required: true, autocomplete: auto || 'off', oninput: e => { vals[key] = e.target.value; } }))),
      err, h('button.primary', { type: 'submit' }, button), footer || null);
    U.fill(document.getElementById('auth'), form); document.getElementById('auth').hidden = false;
    form.querySelector('input').focus();
  }
  const done = async r => { if (r.status !== 200) return r.json.error || 'That did not work. Try again.'; history.replaceState(null, '', location.pathname); await enter(r.json.user); };
  const loginScreen = () => screen('Sign in', 'Fund ops toolkit by Wisconsin Tech Consulting', [['email', 'Email', 'email', 'username'], ['password', 'Password', 'password', 'current-password']], 'Sign in',
    async v => done(await call('POST', '/api/login', v)), h('p.muted', 'No account or forgot your password? Ask a team admin for a sign-in link.'));
  const setupScreen = () => screen('Set up the team workspace', 'Create the first admin account. The setup code is printed in the server log (or set by whoever deployed it).',
    [['code', 'Setup code'], ['name', 'Your name', 'text', 'name'], ['email', 'Email', 'email', 'username'], ['password', 'Password (10 characters or more)', 'password', 'new-password']], 'Create admin account', async v => done(await call('POST', '/api/setup', v)));
  async function inviteScreen(token) {
    const r = await call('GET', '/api/invite?token=' + encodeURIComponent(token));
    if (r.status !== 200) { loginScreen(); document.querySelector('.auth-error').textContent = r.json.error || 'That link is not valid.'; return; }
    screen('Welcome, ' + r.json.name, 'Choose a password for ' + r.json.email + '.', [['password', 'Password (10 characters or more)', 'password', 'new-password']], 'Save password and sign in', async v => done(await call('POST', '/api/invite', { token, password: v.password })));
  }
  async function enter(user) {
    const r = await call('GET', '/api/state');
    if (r.status !== 200) return loginScreen();
    S.active = true; S.user = user; S.team = r.json.team; rev = r.json.rev;
    build(r.json.records);
    FO.onSave = () => { if (user.role === 'viewer') { restore(); U.toast('Your account can view but not change things.', 'warn'); } else schedule(); };
    const authEl = document.getElementById('auth'); authEl.hidden = true; U.fill(authEl);
    FO.start(); setStatus(user.role === 'viewer' ? 'readonly' : 'saved');
    setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    window.addEventListener('beforeunload', e => { if (dirty || flushing) { clearTimeout(timer); flush(); e.preventDefault(); e.returnValue = ''; } });
  }
  S.signOut = async () => { await call('POST', '/api/logout'); location.reload(); };

  (async function boot() {
    let me = null;
    if (location.protocol !== 'file:') { try { me = await call('GET', '/api/me'); } catch (e) { me = null; } }
    if (!me || me.status !== 200 || !('user' in me.json)) { // no server: single-user mode
      let framed = false; try { framed = window.top !== window; } catch (e) { framed = true; }
      if (framed) { // embedded preview: the host frame blocks downloads, pop-up confirmations and mail links
        S.preview = true; window.confirm = () => true;
        U.download = () => U.toast('Downloads are turned off in this preview. They work in the tool itself.', 'warn');
      }
      FO.load(); FO.start(); return;
    }
    const invite = (location.hash.match(/^#invite=([\w-]+)/) || [])[1];
    if (me.json.needsSetup) return setupScreen();
    if (invite) return inviteScreen(invite);
    if (!me.json.user) return loginScreen();
    enter(me.json.user);
  })();
})();
