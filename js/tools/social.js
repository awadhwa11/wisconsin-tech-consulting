/* Social posts: draft LinkedIn posts for the fund page and the managing
   director's own account, and keep a simple calendar of what is planned. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse, U = FO.ui, h = U.h;
  const d = { account: 'fund', type: 'attended', event: '', host: '', date: '', takeaway: '', portco: '', news: '', link: '', tag: '' };
  const TYPES = { attended: 'Event attended', speaking: 'Speaking or invited to speak', portco: 'Portfolio company news', fund: 'Fund news' };
  const tags = () => (FO.state.settings.hashtags || '').trim();
  const clean = s => (s || '').trim().replace(/\.$/, '');

  function variants() {
    const s = FO.state.settings, fund = s.fundName || 'our fund', me = d.account === 'personal';
    const we = me ? 'I' : 'We', our = me ? 'my' : 'our', us = me ? 'me' : 'us';
    const ev = clean(d.event) || 'the event', host = clean(d.host), when = clean(d.date), take = clean(d.takeaway), link = d.link.trim(), mention = d.tag.trim();
    const p = FO.state.portcos.find(x => x.id === d.portco), news = clean(d.news);
    const tail = [mention ? 'Thank you ' + mention + '.' : '', link, tags()].filter(Boolean).join('\n\n');
    const join = parts => parts.filter(Boolean).join('\n\n');
    if (d.type === 'attended') return [
      join([(me ? 'I spent ' : 'Our team spent ') + (when ? when + ' at ' : 'time at ') + ev + (host ? ', hosted by ' + host : '') + '.', take ? 'What stayed with ' + us + ': ' + take + '.' : '', 'Rooms like this are where Wisconsin founders and investors find each other, and ' + we.toLowerCase() + ' left with a list of people to follow up with.', tail]),
      join([take ? take + '.' : 'A good day for the Wisconsin startup community.', 'That was ' + our + ' main takeaway from ' + ev + (when ? ' ' + when : '') + (host ? '. Thank you to ' + host + ' for putting it together' : '') + '.', 'If we met there and have not connected yet, send ' + us + ' a note.', tail])];
    if (d.type === 'speaking') return [
      join([(me ? 'I am' : (s.senderName || 'Our managing director') + ' is') + ' speaking at ' + ev + (when ? ' on ' + when : '') + (host ? ', hosted by ' + host : '') + '.', take ? 'The topic: ' + take + '.' : '', 'If you are a founder or student who will be there, come say hello afterward.', tail]),
      join(['Looking forward to ' + ev + (when ? ' on ' + when : '') + '.', (me ? 'I was invited' : (s.senderName || 'Our managing director') + ' was invited') + (host ? ' by ' + host : '') + ' to talk about ' + (take || 'early stage investing in Wisconsin') + '.', 'Questions you want covered? Leave them in the comments.', tail])];
    if (d.type === 'portco') {
      const name = p ? p.name : 'one of our portfolio companies';
      return [
        join(['News from ' + name + ': ' + (news || 'a milestone worth sharing') + '.', p && p.description ? p.description : '', (me ? 'I am' : 'We are') + ' proud to back this team' + (me ? ' through ' + fund : '') + '.', tail]),
        join([(news ? news.charAt(0).toUpperCase() + news.slice(1) : 'A milestone') + '. That is what the team at ' + name + ' just did.', p && p.description ? 'For those who do not know them yet: ' + p.description : '', 'Congratulations to ' + (p && p.ceo ? p.ceo + ' and the team' : 'the whole team') + '.', tail])];
    }
    return [
      join(['An update from ' + fund + ': ' + (news || take || 'something new to share') + '.', take && news ? take + '.' : '', 'Thank you to the founders, investors and partners who make this work possible.', tail]),
      join([(news || take || 'Something new') + '.', me ? 'I am glad to share this on behalf of ' + fund + '.' : 'We are glad to share this with everyone who follows the fund.', tail])];
  }
  function aiPrompt() {
    const s = FO.state.settings, p = FO.state.portcos.find(x => x.id === d.portco);
    return ['Write a LinkedIn post for ' + (d.account === 'personal' ? (s.senderName || 'the managing director') + ', ' + (s.senderTitle || 'managing director') + ' of ' + (s.fundName || 'a venture fund') + ', in first person' : 'the company page of ' + (s.fundName || 'a venture fund') + ', in the "we" voice') + '.',
      'Post type: ' + TYPES[d.type] + '.', d.event && 'Event: ' + d.event, d.host && 'Host: ' + d.host, d.date && 'Date: ' + d.date, p && 'Portfolio company: ' + p.name + '. ' + (p.description || ''), d.news && 'News: ' + d.news, d.takeaway && 'Key point: ' + d.takeaway, d.tag && 'Thank or mention: ' + d.tag, d.link && 'Link to include: ' + d.link,
      'Keep it under 150 words, warm and specific, no buzzwords, no em dashes, at most three hashtags' + (tags() ? ' from: ' + tags() : '') + '. Put the most interesting fact in the first two lines.'].filter(Boolean).join('\n');
  }
  FO.tools.social = {
    title: 'Social posts', group: 'As needed',
    summary() { const n = FO.state.posts.filter(p => p.status !== 'posted').length; return n ? { text: n + ' post' + (n === 1 ? '' : 's') + ' drafted and not yet posted' } : null; },
    render(root) {
      const s = FO.state.settings, out = h('div.stack');
      const show = k => d.type === 'portco' || d.type === 'fund' ? ['news', 'portco', 'takeaway'].includes(k) && (k !== 'portco' || d.type === 'portco') : ['event', 'host', 'date', 'takeaway'].includes(k);
      const paint = () => {
        FO.ui.fill(out, variants().map((text, i) => {
          const ta = h('textarea.draft-body', { rows: Math.min(16, text.split('\n').length + 3) }); ta.value = text;
          const count = h('span.muted'); const upd = () => { const n = ta.value.length; count.textContent = n + ' of 3,000 characters' + (n > 3000 ? '. Too long for LinkedIn.' : ''); }; ta.addEventListener('input', upd); upd();
          return h('div.draft', h('div.draft-head', h('strong', 'Option ' + (i + 1)), count), ta, h('div.row', h('button', { onclick: () => U.copy(ta.value, 'Post') }, 'Copy post'),
            h('button', { onclick: () => { FO.state.posts.unshift({ id: FO.uid(), created: U.today(), planned: d.date && /^\d{4}-\d\d-\d\d$/.test(d.date) ? d.date : '', account: d.account, type: d.type, text: ta.value, status: 'draft' }); FO.save(); FO.refresh(); U.toast('Saved to planned posts'); } }, 'Save to planned posts')));
        }), h('div.row', h('button', { onclick: () => U.copy(aiPrompt(), 'Prompt') }, 'Copy a prompt for an AI assistant'), h('span.muted', 'Paste it into the assistant you already use for a more polished draft.')));
      };
      const f = (label, key, o) => U.field(label, d, key, Object.assign({ onchange: paint }, o));
      root.append(h('div.two-col',
        h('div.card', h('h3', 'What is the post about'), h('div.form-grid.one',
          f('Posting as', 'account', { options: { fund: (s.fundName || 'The fund') + ' page', personal: (s.senderName || 'Managing director') + ', personal account' }, onchange: () => FO.refresh() }),
          f('Kind of post', 'type', { options: TYPES, onchange: () => FO.refresh() }),
          show('event') ? f('Event name', 'event', { placeholder: 'Wisconsin Entrepreneurship Conference' }) : null,
          show('host') ? f('Host or organizer', 'host') : null,
          show('date') ? f('When', 'date', { placeholder: 'this week, or June 4' }) : null,
          show('portco') ? f('Portfolio company', 'portco', { options: Object.fromEntries([['', 'Choose a company']].concat(FO.state.portcos.map(p => [p.id, p.name]))) }) : null,
          show('news') ? f('The news in one line', 'news', { rows: 2, placeholder: d.type === 'portco' ? 'signed its second municipal customer' : 'our first close for Fund II' }) : null,
          f(d.type === 'speaking' ? 'Topic' : 'Main takeaway or point', 'takeaway', { rows: 2 }),
          f('People or organizations to thank', 'tag', { placeholder: '@Name, @Organization' }), f('Link', 'link', { placeholder: 'https://' }),
          U.field('Hashtags used on every post', s, 'hashtags', { onchange: paint }))),
        h('div', h('h3', 'Drafts'), out)));
      paint();
      const posts = FO.state.posts;
      root.append(h('h3', 'Planned posts'));
      if (!posts.length) return root.append(U.empty('No planned posts', 'Save a draft above to keep track of what is waiting for approval and what has gone out. Posting is always done by a person on LinkedIn; this tool never posts.'));
      root.append(h('div.card.flush', h('table.grid', h('thead', h('tr', h('th', 'Post'), h('th', 'Account'), h('th', 'Planned date'), h('th', 'Status'), h('th', ''))),
        h('tbody', posts.map(p => h('tr', h('td.post-text', p.text.slice(0, 150) + (p.text.length > 150 ? '...' : '')), h('td', p.account === 'personal' ? 'Personal' : 'Fund page'),
          h('td', h('input', { type: 'date', value: p.planned || '', 'aria-label': 'Planned date', onchange: e => { p.planned = e.target.value; FO.save(); } })),
          h('td', h('select', { 'aria-label': 'Status', onchange: e => { p.status = e.target.value; FO.save(); } }, [['draft', 'Draft'], ['approved', 'Approved'], ['posted', 'Posted']].map(([v, l]) => h('option', { value: v, selected: p.status === v }, l)))),
          h('td.actions', h('button.small', { onclick: () => U.copy(p.text, 'Post') }, 'Copy'), h('button.small', { onclick: () => { FO.state.posts = posts.filter(x => x !== p); FO.save(); FO.refresh(); } }, 'Delete'))))))));
    }
  };
})();
