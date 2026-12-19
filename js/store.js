/* App state. Everything lives in this browser's localStorage; nothing is sent
   anywhere. "Back up" in Companies and contacts writes it all to one JSON file. */
(function () {
  'use strict';
  const P = window.FOParse;
  const KEY = 'fund-ops-toolkit-v1';
  const uid = () => Math.random().toString(36).slice(2, 10);

  const DEFAULT_CRITERIA = [
    { id: 'location', label: 'Based in Wisconsin', ask: 'Where is the company headquartered, and how many of your team are in Wisconsin?', keywords: ['wisconsin', 'WI', 'madison', 'milwaukee', 'green bay', 'eau claire', 'la crosse', 'appleton'] },
    { id: 'stage', label: 'Stage of company', ask: 'What stage is the company at today (pre-seed, seed, Series A), and do you have revenue or pilots?', keywords: ['pre-seed', 'preseed', 'seed', 'series a', 'pre-revenue', 'revenue', 'MRR', 'ARR', 'pilot'] },
    { id: 'raise', label: 'Size and terms of the round', ask: 'How much are you raising in this round, on what terms, and how much is committed so far?', keywords: ['raising', 'raise', 'round', 'convertible note', 'SAFE', 'valuation', 'committed'] },
    { id: 'sector', label: 'Sector and product', ask: 'What does the company build, and for which customers?', keywords: ['software', 'saas', 'platform', 'medical device', 'biotech', 'healthcare', 'manufacturing', 'hardware', 'fintech', 'agtech', 'energy', 'AI'] },
    { id: 'team', label: 'Founding team', ask: 'Who is on the founding team, and is everyone working on the company full time?', keywords: ['founder', 'co-founder', 'cofounder', 'CEO', 'CTO', 'team', 'full-time', 'full time'] }
  ];
  const DEFAULT_SITE_TASKS = [
    'Portfolio page matches the current company list, logos and descriptions',
    'Team page and bios are current',
    'News or updates section has this quarter\'s items',
    'Contact form delivers to the right inbox (send a test)',
    'Run the link check script and fix broken links',
    'Footer year, address and legal text are current',
    'Investment criteria on the site match what the fund tells founders'
  ];
  function blank() {
    return {
      version: 1,
      settings: {
        fundName: '', senderName: '', senderTitle: '', senderEmail: '', complianceInvestor: '', websiteUrl: '', dealInbox: '',
        quarter: P.prevQuarter(P.quarterOf(new Date())), criteria: JSON.parse(JSON.stringify(DEFAULT_CRITERIA)),
        siteTasks: DEFAULT_SITE_TASKS.slice(), hashtags: '#venturecapital #startups #Wisconsin'
      },
      portcos: [], contacts: [], corpNotes: [], posts: [], siteDone: {}, siteRequests: [], deals: [], inbox: [], outreachLog: {}
    };
  }
  let state = blank();
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) state = Object.assign(blank(), JSON.parse(raw));
      state.settings = Object.assign(blank().settings, state.settings);
    } catch (e) { console.error('Could not read saved data', e); }
  }
  let saveFailed = false;
  function save() {
    if (window.FO.onSave) return window.FO.onSave(); // team mode: js/sync.js sends changes to the server
    try { localStorage.setItem(KEY, JSON.stringify(state)); saveFailed = false; }
    catch (e) { if (!saveFailed && window.FO.ui) window.FO.ui.toast('Could not save in this browser. Use Back up to keep a copy.', 'bad'); saveFailed = true; }
  }

  // ---------- derived helpers ----------
  const q = () => state.settings.quarter;
  const hc = (p, quarter) => (p.hc && p.hc[quarter]) || null;
  const fin = (p, quarter) => (p.fin || []).find(f => f.quarter === quarter) || null;
  function finSeries(p) { return (p.fin || []).slice().sort((a, b) => a.quarter.localeCompare(b.quarter)); }
  // Net burn for a quarter: money out minus money in. Negative means profitable.
  function netBurn(f) {
    if (!f) return null;
    if (f.netIncome != null) return -f.netIncome;
    if (f.expenses != null && f.revenue != null) return f.expenses - f.revenue;
    return null;
  }
  function runwayMonths(f) {
    const b = netBurn(f);
    if (b == null || f.cash == null) return null;
    if (b <= 0) return Infinity;
    return f.cash / (b / 3);
  }
  function people() {
    const out = [];
    state.portcos.forEach(p => { if (p.email) out.push({ email: p.email, category: 'portfolio', name: p.name }); });
    state.contacts.forEach(c => { if (c.email) out.push({ email: c.email, category: c.type, name: c.org || c.name }); });
    if (state.settings.senderEmail) out.push({ email: state.settings.senderEmail, category: 'team', name: state.settings.fundName });
    return out;
  }
  const FUNDRAISING = { now: 'Currently fundraising', soon: 'Fundraising in 3 to 6 months', later: 'Fundraising in 6+ months', none: 'Not fundraising' };

  // ---------- demo data (fictional companies) ----------
  function demo() {
    const s = blank();
    Object.assign(s.settings, { fundName: 'Sample Venture Fund', senderName: 'Jordan Avery', senderTitle: 'Managing Director', senderEmail: 'jordan@samplefund.example', complianceInvestor: 'State Investment Partner', websiteUrl: 'https://samplefund.example', dealInbox: 'deals@samplefund.example' });
    const cur = s.settings.quarter;
    const quarters = [];
    let k = cur; for (let i = 0; i < 6; i++) { k = P.prevQuarter(k); quarters.unshift(k); }
    const mk = (name, ceo, sector, tags, fundraising, base, description) => {
      const slug = name.toLowerCase().replace(/[^a-z]+/g, '');
      const p = { id: uid(), name, ceo, email: ceo.split(' ')[0].toLowerCase() + '@' + slug + '.example', sector, tags, fundraising, description, website: 'https://' + slug + '.example',
        execSummary: description + ' The team is ' + base.hc + ' people, with most of them in Wisconsin.', news: '', hc: {}, fin: [], requests: {} };
      quarters.forEach((qq, i) => {
        const g = Math.pow(1 + base.growth, i);
        const total = Math.round(base.hc * Math.pow(1 + base.growth / 2, i));
        const wi = Math.round(total * base.wiShare);
        p.hc[qq] = { total, wi, payroll: Math.round(wi * base.pay / 4 / 100) * 100, receivedOn: '' };
        const revenue = Math.round(base.rev * g / 100) * 100;
        const expenses = Math.round(base.exp * Math.pow(1 + base.growth / 3, i) / 100) * 100;
        const prev = p.fin[i - 1];
        const cash = Math.round((prev ? prev.cash - (prev.expenses - prev.revenue) : base.cash) + (i === base.raiseAt ? base.raise : 0));
        p.fin.push({ quarter: qq, revenue, expenses, netIncome: revenue - expenses, cash, budgetRevenue: Math.round(revenue * base.budgetMiss / 100) * 100, budgetExpenses: Math.round(expenses * 0.97 / 100) * 100, source: 'Demo data' });
      });
      return p;
    };
    s.portcos = [
      mk('Lakebed Robotics', 'Priya Raman', 'Industrial automation', ['manufacturing', 'robotics', 'hardware'], 'now', { hc: 14, wiShare: 0.85, pay: 92000, rev: 180000, exp: 520000, growth: 0.14, cash: 2600000, raise: 0, raiseAt: -1, budgetMiss: 1.12 }, 'Lakebed Robotics builds inspection robots that find defects inside water and wastewater pipes without shutting the line down.'),
      mk('Cranberry Health', 'Marcus Lindqvist', 'Digital health', ['healthcare', 'software', 'clinics'], 'soon', { hc: 22, wiShare: 0.7, pay: 88000, rev: 410000, exp: 690000, growth: 0.09, cash: 1900000, raise: 1500000, raiseAt: 3, budgetMiss: 1.04 }, 'Cranberry Health gives rural clinics a scheduling and follow-up system that cuts missed appointments.'),
      mk('Driftless Software', 'Elena Ortiz', 'B2B software', ['software', 'agriculture', 'supply chain'], 'later', { hc: 9, wiShare: 1, pay: 85000, rev: 240000, exp: 270000, growth: 0.11, cash: 800000, raise: 0, raiseAt: -1, budgetMiss: 0.97 }, 'Driftless Software sells inventory and traceability software to regional food processors and co-ops.'),
      mk('Kettle Energy Storage', 'Tomasz Kowalski', 'Energy', ['energy', 'hardware', 'utilities'], 'now', { hc: 17, wiShare: 0.6, pay: 97000, rev: 60000, exp: 780000, growth: 0.2, cash: 3900000, raise: 3000000, raiseAt: 4, budgetMiss: 1.3 }, 'Kettle Energy Storage makes thermal batteries that let factories shift electric heating to off-peak hours.'),
      mk('Isthmus Bio', 'Naomi Feldman', 'Life sciences tools', ['biotech', 'research', 'lab tools'], 'none', { hc: 11, wiShare: 0.9, pay: 90000, rev: 520000, exp: 470000, growth: 0.06, cash: 1200000, raise: 0, raiseAt: -1, budgetMiss: 1.0 }, 'Isthmus Bio sells sample preparation kits that shorten protein analysis runs for research labs.')
    ];
    const c = (name, org, type, interests, email) => ({ id: uid(), name, org, type, interests, email: email || name.split(' ')[0].toLowerCase() + '@' + org.toLowerCase().replace(/[^a-z]+/g, '') + '.example', notes: '' });
    s.contacts = [
      c('Pat Nguyen', 'Great Lakes Capital', 'investor', ['software', 'healthcare']), c('Alex Brandt', 'Prairie Seed Partners', 'investor', ['hardware', 'energy']),
      c('Sam Okafor', 'Midwest Angels Network', 'investor', []), c('Dana Whitfield', 'State Investment Partner', 'investor', []),
      c('Morgan Hale', 'Hale and Stone LLP', 'legal', []),
      c('Chris Tanaka', 'Northern Utility Co', 'corporate', ['energy', 'utilities']), c('Riley Jensen', 'Heartland Foods', 'corporate', ['agriculture', 'supply chain', 'manufacturing']), c('Jamie Castillo', 'Lakeshore Health System', 'corporate', ['healthcare', 'clinics'])
    ];
    s.corpNotes = [{ id: uid(), contactId: s.contacts[6].id, date: new Date().toISOString().slice(0, 10), problem: 'Lot-level traceability across three plants is still tracked in spreadsheets; audits take weeks.', tags: ['supply chain'] }];
    s.inbox = [
      { fromName: 'Pat Nguyen', fromEmail: s.contacts[0].email, subject: 'Co-invest question before Friday', date: '', body: 'Can you send the updated summary for Lakebed? We have a partner meeting and a deadline Friday.' },
      { fromName: 'Morgan Hale', fromEmail: s.contacts[4].email, subject: 'Side letter, signature needed', date: '', body: 'Attached is the final side letter. Please sign via DocuSign today if possible.' },
      { fromName: 'Priya Raman', fromEmail: s.portcos[0].email, subject: 'Q numbers and a hiring update', date: '', body: 'Total headcount: 21\nWI headcount: 18\nWI payroll: $431,200\nAlso we just signed our second municipal customer.' },
      { fromName: 'Founders Weekly', fromEmail: 'newsletter@foundersweekly.example', subject: 'This week in startups', date: '', body: 'Top stories... Unsubscribe or manage preferences.' },
      { fromName: 'Startup Summit', fromEmail: 'events@startupsummit.example', subject: "You're invited: early bird tickets", date: '', body: 'Register now for the summit. Unsubscribe.' },
      { fromName: 'Taylor Reed', fromEmail: 'taylor@growthpipeline.example', subject: 'Quick question', date: '', body: 'I hope this email finds you well. I came across your fund and wanted to see if you would book a call about our lead generation platform.' },
      { fromName: 'Website form', fromEmail: 'forms@samplefund.example', subject: 'New investment request from the website', date: '', body: 'Name: Avery Collins\nEmail: avery@millracelabs.example\nCompany: Millrace Labs\nMessage: I am the founder of Millrace Labs in Madison, Wisconsin. We build scheduling software for machine shops and are raising a $750k seed round. Happy to share our pitch deck.' },
      { fromName: 'Lee Park', fromEmail: 'lee@campus.example', subject: 'Panel on campus next month', date: '', body: 'Would you be open to joining our entrepreneurship panel on the 14th?' }
    ];
    return s;
  }

  window.FO = {
    get state() { return state; },
    set state(v) { state = v; },
    load, save, blank, demo, uid, q, hc, fin, finSeries, netBurn, runwayMonths, people, FUNDRAISING, DEFAULT_CRITERIA, DEFAULT_SITE_TASKS,
    tools: {}, onSave: null
  };
})();
