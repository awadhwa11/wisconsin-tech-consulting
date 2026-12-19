/* Deal flow: check each incoming investment request against the fund's
   criteria, write the first reply, and track where every request stands. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  const STAGES = { new: 'New', asked: 'Asked for missing details', materials: 'Asked for summary and deck', received: 'Materials received', review: 'In review', match: 'Match, following up', passed: 'Passed' };
  const OPEN = ['new', 'asked', 'materials', 'received', 'review'];
  const first = n => (n || '').trim().split(/\s+/)[0] || 'there';
  const sign = () => { const s = FO.state.settings; return [s.senderName, s.senderTitle, s.fundName].filter(Boolean).join('\n'); };
  const crit = () => FO.state.settings.criteria || [];

  function fromEmail(m) {
    // Website form mail usually carries the founder's details in the body.
    const body = m.body || '';
    const name = (body.match(/^\s*name\s*[:\-]\s*(.+)$/im) || [])[1];
    const email = (body.match(/^\s*e-?mail\s*[:\-]\s*(\S+@\S+)/im) || [])[1];
    const d = { id: FO.uid(), received: U.today(), contact: (name || m.fromName || '').trim(), email: (email || m.fromEmail || '').trim(), subject: m.subject || '', message: body, stage: 'new', notes: '', criteria: {}, history: [], owner: FO.sync.active ? FO.sync.user.id : '' };
    d.company = P.guessCompany({ subject: m.subject, body, fromEmail: d.email });
    const a = P.analyzeCriteria((m.subject || '') + '\n' + body, crit());
    crit().forEach(c => { d.criteria[c.id] = a[c.id].status; });
    d.hits = Object.fromEntries(crit().map(c => [c.id, a[c.id].hit]));
    return d;
  }
  FO.addDealFromEmail = m => { const d = fromEmail(m); FO.state.deals.unshift(d); FO.save(); return d; };

  /* Which reply fits: a criterion marked "no" means decline; anything still
     unanswered means ask for it; otherwise ask for the summary and deck. */
  function nextStep(d) {
    const cs = crit();
    if (d.stage === 'received' || d.stage === 'review') return 'ack';
    if (cs.some(c => d.criteria[c.id] === 'no')) return 'decline';
    if (cs.some(c => (d.criteria[c.id] || 'missing') === 'missing')) return 'ask';
    return 'materials';
  }
  function reply(d, kind) {
    const s = FO.state.settings, fund = s.fundName || 'our fund', co = d.company || 'your company';
    const open = ['Hi ' + first(d.contact) + ',', '', 'Thank you for reaching out to ' + fund + ' about ' + co + '.'];
    const followUp = 'We review every submission. To be respectful of your time, we will follow up if ' + co + ' appears to be a match for the fund. If you do not hear from us, please take it as a sign that the fit was not right for us at this time, and not as a judgment of the company.';
    let body, subject = 'Re: ' + (d.subject || co);
    if (kind === 'ask') {
      const missing = crit().filter(c => (d.criteria[c.id] || 'missing') === 'missing');
      body = open.concat(['', 'Before we take a closer look, could you help us with a few details that we use to check fit with our investment criteria:', '', ...missing.map((c, i) => (i + 1) + '. ' + c.ask), '', 'A short reply to this email is all we need.', '', followUp]);
    } else if (kind === 'materials') {
      body = open.concat(['', 'From what you shared, ' + co + ' looks like it fits the basics of what we invest in. As a next step, please send us:', '', '1. An executive summary (one to two pages)', '2. Your current pitch deck', '', followUp]);
    } else if (kind === 'ack') {
      body = ['Hi ' + first(d.contact) + ',', '', 'Thank you for sending the executive summary and pitch deck for ' + co + '. We have what we need for our review.', '', followUp];
    } else {
      const no = crit().filter(c => d.criteria[c.id] === 'no').map(c => c.label.toLowerCase());
      body = open.concat(['', 'We appreciate you thinking of us. Based on our investment criteria' + (no.length ? ' (' + no.join(', ') + ')' : '') + ', ' + co + ' is not a fit for the fund right now, so we will not be moving forward.', '', 'We wish you the best with the raise.']);
    }
    return { to: d.email, subject, body: body.concat(['', sign()]).join('\n') };
  }
  const stageAfter = { ask: 'asked', materials: 'materials', ack: 'review', decline: 'passed' };
  const kindName = { ask: 'Ask for the missing details', materials: 'Ask for the summary and deck', ack: 'Confirm materials received', decline: 'Decline politely' };

  function dealModal(d) {
    let kind = nextStep(d);
    const draftBox = h('div');
    const paint = () => {
      const dr = reply(d, kind);
      FO.ui.fill(draftBox, 
        h('div.row', Object.entries(kindName).map(([k, l]) => h('button.small' + (k === kind ? '.on' : ''), { onclick: () => { kind = k; paint(); } }, l))),
        U.draftCard(dr, { rows: 14, file: 'Reply to ' + (d.company || d.contact), extra: h('button.primary', { onclick: () => { d.stage = stageAfter[kind]; d.history.push({ date: U.today(), note: kindName[kind] }); FO.save(); close(); FO.refresh(); U.toast('Marked as sent. Stage is now "' + STAGES[d.stage] + '"'); } }, 'Mark reply as sent') }));
    };
    const critRows = crit().map(c => h('tr', h('td', h('strong', c.label), d.hits && d.hits[c.id] ? h('div.muted', 'Message mentions "' + d.hits[c.id] + '"') : h('div.muted', 'Not mentioned in the message')),
      h('td', h('div.seg', { role: 'group', 'aria-label': c.label }, [['met', 'Meets'], ['missing', 'Not addressed'], ['no', 'Does not meet']].map(([v, l]) =>
        h('button.small' + ((d.criteria[c.id] || 'missing') === v ? '.on' : ''), { onclick: e => { d.criteria[c.id] = v; FO.save(); e.target.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); kind = nextStep(d); paint(); } }, l))))));
    const body = h('div.stack',
      h('div.form-grid', U.field('Company', d, 'company', { onchange: paint }), U.field('Contact', d, 'contact', { onchange: paint }), U.field('Email', d, 'email', { onchange: paint }), U.field('Stage', d, 'stage', { options: STAGES, onchange: () => { kind = nextStep(d); paint(); } }),
        FO.sync.active ? U.field('Handled by', d, 'owner', { options: Object.fromEntries([['', 'Nobody yet']].concat(FO.sync.team.map(t => [t.id, t.name]))) }) : null),
      h('details', h('summary', 'Their message'), h('pre.mail-body', d.message || '(none saved)')),
      h('h3', 'Fund criteria'), h('p.muted', 'The first guess comes from keywords in the message. Correct it before writing the reply.'), h('table.grid', h('tbody', critRows)),
      h('h3', 'Reply'), draftBox, U.field('Notes', d, 'notes', { rows: 2, wide: true }),
      d.history.length ? h('p.muted', 'History: ' + d.history.map(x => x.date + ' ' + x.note).join('; ')) : null);
    paint();
    const close = U.modal(d.company || d.contact || 'Investment request', body, c => [
      h('button.ghost', { onclick: () => { if (confirm('Delete this request?')) { FO.state.deals = FO.state.deals.filter(x => x !== d); FO.save(); c(); FO.refresh(); } } }, 'Delete'),
      h('button.primary', { onclick: () => { c(); FO.refresh(); } }, 'Done')]);
  }
  function addModal() {
    const m = { fromName: '', fromEmail: '', subject: '', body: '' };
    U.modal('Add an investment request', h('div.stack', h('p.muted', 'Paste the email or website form message. Company, contact and criteria are read from it and you can correct them on the next screen.'),
      h('div.form-grid', U.field('Contact name', m, 'fromName'), U.field('Contact email', m, 'fromEmail'), U.field('Subject', m, 'subject', { wide: true }), U.field('Message', m, 'body', { rows: 9, wide: true }))),
      close => [h('button', { onclick: close }, 'Cancel'), h('button.primary', { onclick: () => {
        if (!m.body.trim() && !m.fromEmail.trim()) return U.toast('Paste the message or add an email address', 'warn');
        const pasted = /^(from|subject):/im.test(m.body) ? P.emailsFromPaste(m.body)[0] : null;
        const d = FO.addDealFromEmail(pasted ? Object.assign(pasted, { fromName: m.fromName || pasted.fromName, fromEmail: m.fromEmail || pasted.fromEmail, subject: m.subject || pasted.subject }) : m);
        close(); FO.refresh(); dealModal(d);
      } }, 'Check against criteria')]);
  }
  function intakeForm() {
    const s = FO.state.settings, esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Submit your company to ${esc(s.fundName || 'the fund')}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 20px;color:#242527}label{display:block;margin:18px 0 6px;font-weight:600}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #cfc8c5;border-radius:6px;font:inherit}button{margin-top:24px;padding:12px 20px;border:0;border-radius:6px;background:#8c1414;color:#fff;font:inherit;font-weight:600;cursor:pointer}p.small{color:#62605f;font-size:14px}</style></head>
<body><h1>Tell us about your company</h1>
<p>${esc(s.fundName || 'The fund')} reviews every submission. We follow up when a company appears to be a match for the fund.</p>
<form id="f"><label for="name">Your name</label><input id="name" required><label for="email">Your email</label><input id="email" type="email" required><label for="company">Company name</label><input id="company" required>
${crit().map((c, i) => `<label for="c${i}">${esc(c.ask)}</label><textarea id="c${i}" rows="2" required data-label="${esc(c.label)}"></textarea>`).join('\n')}
<label for="more">Anything else we should know</label><textarea id="more" rows="3"></textarea>
<button>Send to ${esc(s.fundName || 'the fund')}</button><p class="small">This opens your email app with your answers filled in. Press send there to submit.</p></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();var g=function(i){return document.getElementById(i).value.trim()};var b='Name: '+g('name')+'\\nEmail: '+g('email')+'\\nCompany: '+g('company')+'\\n';document.querySelectorAll('textarea[data-label]').forEach(function(t){b+='\\n'+t.dataset.label+': '+t.value.trim()+'\\n'});if(g('more'))b+='\\nMore: '+g('more');location.href='mailto:${encodeURIComponent(s.dealInbox || s.senderEmail || '')}?subject='+encodeURIComponent('Investment request: '+g('company'))+'&body='+encodeURIComponent(b)});</script>
</body></html>`;
  }
  FO.tools.dealflow = {
    title: 'Deal flow', group: 'Every day',
    summary() { const n = FO.state.deals.filter(d => d.stage === 'new').length; return n ? { text: n + ' new investment request' + (n === 1 ? '' : 's') + ' to answer' } : null; },
    render(root) {
      const deals = FO.state.deals;
      root.append(h('div.toolbar', h('div.row', h('button.primary', { onclick: addModal }, 'Add a request'), h('button', { onclick: () => FO.go('data', 'criteria') }, 'Edit fund criteria'),
        h('button', { onclick: () => { if (!FO.state.settings.dealInbox && !FO.state.settings.senderEmail) return U.toast('Add the deal inbox address under Companies and contacts first', 'warn'); U.download('intake-form.html', intakeForm(), 'text/html'); U.toast('Form downloaded. It asks founders your criteria questions up front.'); } }, 'Download website intake form')),
        deals.length ? h('button', { onclick: () => U.download('deal flow.csv', P.toCsv([['Received', 'Company', 'Contact', 'Email', 'Stage', 'Notes']].concat(deals.map(d => [d.received, d.company, d.contact, d.email, STAGES[d.stage], d.notes]))), 'text/csv') }, 'Download list') : null));
      if (!deals.length) return root.append(U.empty('No investment requests yet', 'Add a request by pasting the email, or move one over from Email triage. Each request is checked against the fund criteria and gets a ready first reply: a request for whatever is missing, or a request for the executive summary and pitch deck.'));
      root.append(h('div.tiles', [['new', 'New, need a first reply'], ['asked', 'Waiting on details'], ['materials', 'Waiting on summary and deck'], ['review', 'In review']].map(([k, l]) => h('div.tile', h('div.tile-num', String(deals.filter(d => d.stage === k || (k === 'review' && d.stage === 'received')).length)), h('div.tile-label', l)))));
      const days = d => Math.max(0, Math.round((Date.now() - new Date(d.received).getTime()) / 864e5));
      const table = list => h('div.card.flush', h('table.grid.clickable', h('thead', h('tr', h('th', 'Company'), h('th', 'Contact'), h('th', 'Criteria'), h('th', 'Stage'), h('th', 'Next step'), FO.sync.active ? h('th', 'Handled by') : null, h('th.num', 'Days open'))),
        h('tbody', list.map(d => {
          const cs = crit(), met = cs.filter(c => d.criteria[c.id] === 'met').length, no = cs.filter(c => d.criteria[c.id] === 'no').length;
          return h('tr', { tabindex: 0, onclick: () => dealModal(d), onkeydown: e => { if (e.key === 'Enter') dealModal(d); } }, h('td', h('strong', d.company || 'Unnamed company')), h('td', d.contact, h('div.muted', d.email)),
            h('td', met + ' of ' + cs.length + ' met', no ? h('div.flag', no + ' not met') : null), h('td', U.pill(STAGES[d.stage], d.stage === 'new' ? 'warn' : d.stage === 'match' ? 'good' : d.stage === 'passed' ? '' : 'info')),
            h('td', OPEN.includes(d.stage) ? (d.stage === 'asked' || d.stage === 'materials' ? 'Waiting on founder' : kindName[nextStep(d)]) : h('span.muted', 'Closed')), FO.sync.active ? h('td', (FO.sync.team.find(t => t.id === d.owner) || {}).name || h('span.muted', 'Nobody yet')) : null, h('td.num', OPEN.includes(d.stage) ? String(days(d)) : ''));
        }))));
      const open = deals.filter(d => OPEN.includes(d.stage)), closed = deals.filter(d => !OPEN.includes(d.stage));
      if (deals.length > 8) root.append(U.tableFilter('Find a request by company, contact or stage'));
      if (open.length) root.append(table(open));
      if (closed.length) root.append(h('details.closed', h('summary', closed.length + ' closed (matched or passed)'), table(closed)));
    }
  };
})();
