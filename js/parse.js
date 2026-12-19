/* Pure parsing and classification logic. No DOM access, so it runs in the
   browser (window.FOParse) and in Node for the tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FOParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- numbers ----------
  function parseNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v == null) return null;
    let t = String(v).trim();
    if (!t || /%$/.test(t)) return null;
    const neg = /^\(.*\)$/.test(t) || /^[-\u2212\u2013]/.test(t) || /-$/.test(t);
    t = t.replace(/[()$\s,]/g, '').replace(/^[-\u2212\u2013]|-$/g, '').replace(/^USD/i, '');
    let mult = 1;
    const m = t.match(/^(\d*\.?\d+)(k|m|mm|million|thousand|b)?$/i);
    if (!m) return null;
    const suf = (m[2] || '').toLowerCase();
    if (suf === 'k' || suf === 'thousand') mult = 1e3;
    else if (suf === 'm' || suf === 'mm' || suf === 'million') mult = 1e6;
    else if (suf === 'b') mult = 1e9;
    const n = parseFloat(m[1]) * mult;
    return isFinite(n) ? (neg ? -n : n) : null;
  }

  // ---------- quarters ----------
  function quarterOf(date) {
    const d = date instanceof Date ? date : new Date(date);
    return d.getFullYear() + '-Q' + (Math.floor(d.getMonth() / 3) + 1);
  }
  function prevQuarter(q) {
    const y = +q.slice(0, 4), n = +q.slice(6);
    return n === 1 ? (y - 1) + '-Q4' : y + '-Q' + (n - 1);
  }
  function nextQuarter(q) {
    const y = +q.slice(0, 4), n = +q.slice(6);
    return n === 4 ? (y + 1) + '-Q1' : y + '-Q' + (n + 1);
  }
  function quarterLabel(q) { return 'Q' + q.slice(6) + ' ' + q.slice(0, 4); }
  function quarterEnd(q) {
    const y = q.slice(0, 4), n = +q.slice(6);
    return ['March 31', 'June 30', 'September 30', 'December 31'][n - 1] + ', ' + y;
  }
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // Finds the reporting quarter a statement covers, from its text.
  function detectQuarter(text) {
    const t = String(text || '');
    let m = t.match(/\bQ([1-4])\s*[-' ]?\s*(20\d\d)\b/i) || null;
    if (m) return m[2] + '-Q' + m[1];
    m = t.match(/\b(20\d\d)\s*[- ]?Q([1-4])\b/i);
    if (m) return m[1] + '-Q' + m[2];
    // Prefer an explicit "ended / as of / through" date, then any date.
    const dateRe = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d\d)/gi;
    const all = [];
    let d;
    while ((d = dateRe.exec(t))) {
      const before = t.slice(Math.max(0, d.index - 30), d.index).toLowerCase();
      all.push({ month: MONTHS.indexOf(d[1].toLowerCase()), year: +d[3], strong: /(ended|ending|as of|through|thru|-|to)\s*$/.test(before) });
    }
    const numRe = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g;
    while ((d = numRe.exec(t))) all.push({ month: +d[1] - 1, year: +d[3], strong: false });
    if (!all.length) {
      m = t.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d\d)/i);
      if (m) return m[2] + '-Q' + (Math.floor(MONTHS.indexOf(m[1].toLowerCase()) / 3) + 1);
      return null;
    }
    const pick = all.filter(x => x.strong).pop() || all[all.length - 1];
    return pick.year + '-Q' + (Math.floor(pick.month / 3) + 1);
  }

  // ---------- CSV ----------
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    const s = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(x => x !== '')) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(x => x !== '')) rows.push(row);
    return rows;
  }
  function toCsv(rows) {
    return rows.map(r => r.map(v => {
      const t = v == null ? '' : String(v);
      return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    }).join(',')).join('\r\n');
  }
  // CSV rows -> objects keyed by lowercase header.
  function csvObjects(text) {
    const rows = parseCsv(text);
    if (!rows.length) return [];
    const head = rows[0].map(x => x.trim().toLowerCase());
    return rows.slice(1).map(r => {
      const o = {};
      head.forEach((k, i) => { o[k] = (r[i] || '').trim(); });
      return o;
    });
  }

  // ---------- headcount reply ----------
  // Reads a CEO's reply and pulls out total headcount, WI headcount and WI payroll.
  function parseHeadcountReply(text) {
    let t = String(text || '').replace(/\r/g, '');
    // Drop the quoted original request so last quarter's numbers are not read back.
    const cut = t.search(/^\s*(On .{5,120} wrote:|-{2,}\s*Original Message|From:\s.+\n\s*(Sent|Date):|_{10,})/im);
    if (cut > 0) t = t.slice(0, cut);
    t = t.split('\n').filter(l => !/^\s*>/.test(l)).join('\n');
    const segs = t.split(/\n|;|(?<=[a-z)])\.\s|\.\s+(?=[A-Z])|,\s+/);
    const out = { total: null, wi: null, payroll: null };
    const clean = s => s
      .replace(/^\s*(?:\d{1,2}[.)]|[-*\u2022])\s+/, '')
      .replace(/\bQ[1-4]\s*'?\s*(?:20)?\d\d\b/gi, ' ')
      .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?(?:\s+20\d\d)?/gi, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
      .replace(/\b20\d\d\b/g, ' ');
    const numRe = /\$?\s?\d[\d,]*(?:\.\d+)?\s?(?:k|mm|m|million|thousand)?\b/gi;
    for (const raw of segs) {
      const s = clean(raw);
      const nums = (s.match(numRe) || []).map(x => ({ raw: x, n: parseNumber(x.replace(/\s/g, '')) })).filter(x => x.n != null);
      if (!nums.length) continue;
      const isWi = /\b(WI|Wisconsin|in[- ]state)\b/i.test(s);
      if (/payroll|wages|salar/i.test(s)) {
        if (out.payroll == null) {
          const money = nums.find(x => /\$|k|m|million|thousand/i.test(x.raw)) || nums[nums.length - 1];
          out.payroll = money.n;
        }
      } else if (isWi) {
        if (out.wi == null) out.wi = nums[0].n;
      } else if (/head\s?count|employees|FTE|staff|team|people|total/i.test(s)) {
        if (out.total == null) out.total = nums[0].n;
      }
    }
    return out;
  }

  // ---------- financial statements ----------
  const normLabel = s => String(s || '').toLowerCase().replace(/[:*_]/g, ' ').replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
  const METRICS = {
    revenue: [/^total (net )?(revenues?|income|sales)$/, /^total operating (revenues?|income)$/, /^(net |gross )?(revenues?|sales)$/, /^(total )?(revenues?|sales),? net$/, /^income$/],
    cogs: [/^total (cost of goods sold|cogs|cost of sales|cost of revenue)$/, /^(cost of goods sold|cogs|cost of sales|cost of revenue)$/],
    opex: [/^total (operating )?expenses?$/, /^total opex$/, /^(operating )?expenses$/, /^total expenditures?$/],
    netIncome: [/^net (income|loss|profit|earnings)( \(loss\))?$/, /^net (income|profit) ?\/ ?\(?loss\)?$/, /^net (operating )?income$/],
    cash: [/^total (cash|bank accounts?|cash and cash equivalents|checking\/savings)$/, /^cash and cash equivalents$/, /^(cash|bank accounts?)$/, /^cash (balance|on hand)$/, /^ending cash( balance)?$/]
  };
  /* rows: array of rows; each row is an array of cells {text, x} (x = column
     index for spreadsheets, right-edge position for PDF text).
     Returns the best guess for each metric plus where it came from. */
  function extractFinancials(rows) {
    let budgetX = null, actualX = null;
    for (const r of rows) {
      const b = r.find(c => /^(board[- ])?(approved )?budget(ed)?$/i.test(String(c.text).trim()) || /\bbudget\b/i.test(String(c.text)) && String(c.text).length < 24 && parseNumber(c.text) == null);
      if (b && r.filter(c => parseNumber(c.text) == null && String(c.text).trim()).length >= 2) {
        budgetX = b.x;
        const a = r.find(c => /\bactuals?\b/i.test(String(c.text)));
        if (a) actualX = a.x;
        break;
      }
    }
    const found = {};
    const text = [];
    for (const r of rows) {
      const cells = r.filter(c => c.text !== '' && c.text != null);
      if (!cells.length) continue;
      text.push(cells.map(c => c.text).join(' '));
      const li = cells.findIndex(c => parseNumber(c.text) == null);
      if (li < 0) continue;
      const label = normLabel(cells[li].text);
      const nums = cells.slice(li + 1).map(c => ({ n: parseNumber(c.text), x: c.x })).filter(c => c.n != null);
      if (!nums.length) continue;
      for (const key of Object.keys(METRICS)) {
        const rank = METRICS[key].findIndex(re => re.test(label));
        if (rank < 0) continue;
        if (found[key] && found[key].rank <= rank) continue;
        let actual = nums[0], budget = null;
        if (budgetX != null && nums.length > 1) {
          const near = (x) => nums.slice().sort((p, q) => Math.abs(p.x - x) - Math.abs(q.x - x))[0];
          budget = near(budgetX);
          actual = actualX != null ? near(actualX) : nums.find(c => c !== budget) || nums[0];
          if (actual === budget) budget = null;
        }
        found[key] = { rank, label: cells[li].text, actual: actual.n, budget: budget ? budget.n : null };
      }
    }
    const val = k => (found[k] ? found[k].actual : null);
    const bud = k => (found[k] ? found[k].budget : null);
    const sum = (a, b) => (a == null && b == null ? null : (a || 0) + (b || 0));
    let expenses = sum(val('opex'), val('cogs'));
    let budgetExpenses = sum(bud('opex'), bud('cogs'));
    const revenue = val('revenue'), netIncome = val('netIncome');
    if (expenses == null && revenue != null && netIncome != null) expenses = revenue - netIncome;
    return {
      revenue, expenses, netIncome, cash: val('cash'),
      budgetRevenue: bud('revenue'), budgetExpenses,
      quarter: detectQuarter(text.slice(0, 12).join('\n')) || detectQuarter(text.join('\n')),
      sources: Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.label])),
      rowCount: rows.length
    };
  }
  // 2D array of raw values (spreadsheet or CSV) -> rows of {text, x}.
  function gridToRows(grid) {
    return grid.map(r => (r || []).map((v, i) => ({ text: v == null ? '' : v, x: i })).filter(c => c.text !== ''));
  }
  // pdf.js text items -> rows of {text, x}, grouped by baseline.
  function pdfItemsToRows(items) {
    const lines = [];
    for (const it of items) {
      const str = (it.str || '').trim();
      if (!str) continue;
      const y = it.transform[5], x = it.transform[4], right = x + (it.width || 0);
      let line = lines.find(l => Math.abs(l.y - y) < 3);
      if (!line) { line = { y, cells: [] }; lines.push(line); }
      line.cells.push({ text: str, left: x, x: right });
    }
    lines.sort((a, b) => b.y - a.y);
    return lines.map(l => {
      l.cells.sort((a, b) => a.left - b.left);
      // Merge label fragments that sit next to each other ("Total" + "Income").
      const merged = [];
      for (const c of l.cells) {
        const p = merged[merged.length - 1];
        if (p && parseNumber(p.text) == null && parseNumber(c.text) == null && c.left - p.x < 12) {
          p.text += ' ' + c.text; p.x = c.x;
        } else merged.push({ text: c.text, left: c.left, x: c.x });
      }
      return merged;
    });
  }

  // ---------- email files ----------
  function bytesToUtf8(bin) {
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i) & 255;
    return new TextDecoder('utf-8').decode(arr);
  }
  function decodeQP(s) {
    const bin = s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    try { return bytesToUtf8(bin); } catch (e) { return bin; }
  }
  function decodeB64(s) {
    try { return bytesToUtf8(atob(s.replace(/\s+/g, ''))); } catch (e) { return s; }
  }
  function decodeWords(s) {
    return String(s || '').replace(/=\?[^?]+\?([BQ])\?([^?]*)\?=(\s+(?==\?))?/gi, (_, enc, data) =>
      enc.toUpperCase() === 'B' ? decodeB64(data) : decodeQP(data.replace(/_/g, ' ')));
  }
  function stripHtml(html) {
    return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function splitHeaders(raw) {
    const s = raw.replace(/\r\n/g, '\n');
    const i = s.indexOf('\n\n');
    const head = (i < 0 ? s : s.slice(0, i)).replace(/\n[ \t]+/g, ' ');
    const headers = {};
    for (const line of head.split('\n')) {
      const m = line.match(/^([\w-]+):\s?(.*)$/);
      if (m && !(m[1].toLowerCase() in headers)) headers[m[1].toLowerCase()] = m[2];
    }
    return { headers, body: i < 0 ? '' : s.slice(i + 2) };
  }
  function decodePart(headers, body) {
    const enc = (headers['content-transfer-encoding'] || '').toLowerCase();
    if (enc.includes('quoted-printable')) return decodeQP(body);
    if (enc.includes('base64')) return decodeB64(body);
    return body;
  }
  function bodyOf(headers, body, depth) {
    const ct = headers['content-type'] || 'text/plain';
    const bm = ct.match(/boundary="?([^";]+)"?/i);
    if (/multipart\//i.test(ct) && bm && (depth || 0) < 5) {
      const parts = body.split('--' + bm[1]).slice(1).filter(p => !/^--/.test(p)).map(p => splitHeaders(p.replace(/^\n/, '')));
      const texts = parts.map(p => ({ ct: p.headers['content-type'] || 'text/plain', text: bodyOf(p.headers, p.body, (depth || 0) + 1) }));
      const plain = texts.find(p => /text\/plain/i.test(p.ct) && p.text.trim());
      const nested = texts.find(p => /multipart\//i.test(p.ct) && p.text.trim());
      const html = texts.find(p => /text\/html/i.test(p.ct) && p.text.trim());
      return (plain || nested || html || { text: '' }).text;
    }
    if (/^(image|application|audio|video)\//i.test(ct.trim())) return '';
    const text = decodePart(headers, body);
    return /text\/html/i.test(ct) ? stripHtml(text) : text;
  }
  function splitAddress(from) {
    const f = decodeWords(from || '').trim();
    const m = f.match(/^(.*?)\s*<([^>]+)>\s*$/);
    if (m) return { name: m[1].replace(/^"|"$/g, '').trim(), email: m[2].trim().toLowerCase() };
    const e = f.match(/[^\s<>"]+@[^\s<>"]+/);
    return { name: e ? f.replace(e[0], '').replace(/[<>"()]/g, '').trim() : f, email: e ? e[0].toLowerCase() : '' };
  }
  function parseEml(raw) {
    const { headers, body } = splitHeaders(String(raw));
    const a = splitAddress(headers.from);
    return {
      fromName: a.name, fromEmail: a.email,
      subject: decodeWords(headers.subject || '(no subject)'),
      date: headers.date || '',
      body: bodyOf(headers, body).trim(),
      bulk: !!(headers['list-unsubscribe'] || /bulk|list|junk/i.test(headers.precedence || '') || /auto-/i.test(headers['auto-submitted'] || ''))
    };
  }
  function splitMbox(text) {
    return String(text).replace(/\r\n/g, '\n').split(/^From \S+.*\n/m).map(s => s.trim()).filter(Boolean);
  }
  // Outlook / Gmail CSV export -> emails.
  function emailsFromCsv(text) {
    const pick = (o, names) => { for (const n of names) if (o[n]) return o[n]; return ''; };
    return csvObjects(text).map(o => {
      const addr = pick(o, ['from: (address)', 'from address', 'sender email', 'email', 'from email']);
      const fromRaw = pick(o, ['from', 'sender', 'from: (name)', 'from name']);
      const a = splitAddress(addr ? fromRaw + ' <' + addr + '>' : fromRaw);
      return { fromName: a.name, fromEmail: a.email, subject: pick(o, ['subject', 'title']) || '(no subject)', date: pick(o, ['date', 'received', 'sent', 'date received']), body: pick(o, ['body', 'snippet', 'preview', 'message', 'content']), bulk: false };
    }).filter(e => e.fromEmail || e.subject !== '(no subject)');
  }
  /* Pasted text. If it looks like a raw message with headers, parse it as one.
     Otherwise split on lines of dashes and read "From:" / "Subject:" lines. */
  function emailsFromPaste(text) {
    const t = String(text).trim();
    if (!t) return [];
    return t.split(/\n\s*(?:-{3,}|={3,}|_{3,})\s*\n/).map(chunk => {
      const c = chunk.trim();
      if (!c) return null;
      if (/^[\w-]+:\s/.test(c) && /^(from|subject):/im.test(c.split(/\n\s*\n/)[0])) {
        const lines = c.split('\n');
        let i = 0;
        while (i < lines.length && /^(from|to|cc|subject|date|sent|reply-to):/i.test(lines[i])) i++;
        const head = lines.slice(0, i).join('\n').replace(/^sent:/im, 'Date:');
        return parseEml(head + '\n\n' + lines.slice(i).join('\n'));
      }
      const first = c.split('\n')[0];
      const a = splitAddress(c.match(/[^\s<>"]+@[^\s<>"]+/) ? c.match(/[^\s<>"]+@[^\s<>"]+/)[0] : '');
      return { fromName: a.name, fromEmail: a.email, subject: first.slice(0, 120), date: '', body: c, bulk: false };
    }).filter(Boolean);
  }

  // ---------- triage ----------
  const FREE_MAIL = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'aol.com', 'me.com', 'live.com', 'proton.me', 'protonmail.com', 'msn.com'];
  const domainOf = e => String(e || '').toLowerCase().split('@')[1] || '';
  const RE = {
    automatedFrom: /(^|[._-])(no-?reply|do-?not-?reply|notifications?|newsletter|mailer|digest|updates?|alerts?|marketing|news|hello|team|info|events?|billing|receipts?|bounce)([._+-]|@)/i,
    automatedBody: /(unsubscribe|view (this email )?in (your )?browser|manage (your )?(email )?preferences|you are receiving this (email|message)|email preferences|opt out)/i,
    event: /(webinar|register (now|today|here)|you'?re invited|save the date|rsvp|early[- ]bird|join us (for|at)|summit|conference tickets?)/i,
    pitch: /(seeking (an? )?(investment|funding|investors?)|rais(e|ing) (a |our |\$)|(pre-?seed|seed|series [a-c]) round|pitch deck|investment opportunity|our startup|we are a startup|i'?m the (founder|ceo|co-?founder)|looking for (investors?|funding|investment)|convertible note|\bSAFE\b|cap table|fund criteria|investment request)/gi,
    cold: /(i hope this (email|message) finds you well|quick question|i came across your (profile|company|fund|website)|just (bumping|following up on) (this|my (last|previous))|circling back|15[- ]minute (call|chat)|book a (demo|call|time)|schedule a (quick )?(call|demo)|lead generation|our (services|platform|solution) (can|helps?)|outsourc|white[- ]label|SEO services|grow your (business|pipeline))/i,
    urgent: /\b(urgent|asap|time[- ]sensitive|deadline|by (eod|end of day|tomorrow|friday|monday)|signature (needed|required)|please sign|docusign|capital call|wire (instructions|transfer)|k-?1|board (meeting|consent|vote)|term sheet|closing (date|documents)|action required)\b/i
  };
  /* ctx.people: [{email, category}] where category is investor | portfolio |
     legal | corporate | team. Returns priority 1 (read first) to 3 (skim later). */
  function classifyEmail(mail, ctx) {
    const people = (ctx && ctx.people) || [];
    const from = (mail.fromEmail || '').toLowerCase();
    const dom = domainOf(from);
    const text = (mail.subject || '') + '\n' + (mail.body || '');
    const reasons = [];
    const urgent = RE.urgent.test(text);
    let who = people.find(p => p.email && p.email.toLowerCase() === from);
    if (who) reasons.push('Sender is a saved ' + who.category + ' contact');
    else if (dom && !FREE_MAIL.includes(dom)) {
      who = people.find(p => domainOf(p.email) === dom);
      if (who) reasons.push('Sender domain ' + dom + ' matches a saved ' + who.category + ' contact');
    }
    const label = { investor: 'Investor', portfolio: 'Portfolio company', legal: 'Legal counsel', corporate: 'Corporate partner', team: 'Fund team' };
    // Website form mail arrives from the fund's own domain; let it fall through to the pitch check.
    const formPitch = who && who.category === 'team' && new Set((text.match(RE.pitch) || []).map(x => x.toLowerCase())).size >= 2;
    if (formPitch) { who = null; reasons.length = 0; }
    if (who) {
      if (urgent) reasons.push('Mentions a deadline, signature or money movement');
      return { priority: 1, category: label[who.category] || 'Known contact', kind: who.category, urgent, reasons };
    }
    const pitchHits = (text.match(RE.pitch) || []).map(x => x.toLowerCase());
    const uniquePitch = Array.from(new Set(pitchHits));
    const automated = mail.bulk || RE.automatedFrom.test(from) || RE.automatedBody.test(text);
    if (uniquePitch.length >= 2 && !mail.bulk) {
      reasons.push('Reads like an investment request: "' + uniquePitch.slice(0, 3).join('", "') + '"');
      return { priority: 2, category: 'Investment request', kind: 'pitch', urgent: false, reasons };
    }
    if (automated) {
      const ev = RE.event.test(text);
      reasons.push(mail.bulk ? 'Sent as bulk mail' : RE.automatedFrom.test(from) ? 'Sent from an automated address' : 'Has unsubscribe or mailing list wording');
      return { priority: 3, category: ev ? 'Event invitation' : 'Automated or newsletter', kind: ev ? 'event' : 'automated', urgent: false, reasons };
    }
    if (RE.cold.test(text)) {
      reasons.push('Unknown sender using sales outreach wording');
      return { priority: 3, category: 'Cold outreach', kind: 'cold', urgent: false, reasons };
    }
    if (uniquePitch.length === 1) {
      reasons.push('Unknown sender mentioning "' + uniquePitch[0] + '"');
      return { priority: 2, category: 'Investment request', kind: 'pitch', urgent: false, reasons };
    }
    if (RE.event.test(text)) {
      reasons.push('Event wording from an unknown sender');
      return { priority: 3, category: 'Event invitation', kind: 'event', urgent: false, reasons };
    }
    reasons.push('Unknown sender, written by a person as far as the rules can tell');
    if (urgent) reasons.push('Mentions a deadline, signature or money movement');
    return { priority: urgent ? 1 : 2, category: 'Needs a look', kind: 'unknown', urgent, reasons };
  }

  // ---------- deal flow ----------
  // For each fund criterion, says whether the founder's message speaks to it.
  function analyzeCriteria(text, criteria) {
    const t = String(text || '').toLowerCase();
    const out = {};
    for (const c of criteria || []) {
      const hit = (c.keywords || []).map(k => k.trim().toLowerCase()).filter(Boolean).find(k => {
        const re = new RegExp('(^|[^a-z0-9])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)');
        return re.test(t);
      });
      out[c.id] = { status: hit ? 'met' : 'missing', hit: hit || null };
    }
    return out;
  }
  function guessCompany(mail) {
    const t = (mail.subject || '') + '\n' + (mail.body || '');
    let m = t.match(/(?:company(?: name)?|startup|business)\s*[:\-]\s*([A-Z][\w&.' -]{1,40})/);
    if (m) return m[1].trim();
    m = t.match(/(?:founder|ceo|co-?founder)\s+(?:of|at)\s+([A-Z][\w&.'-]*(?:\s[A-Z][\w&.'-]*){0,2})/);
    if (m) return m[1].trim().replace(/[.,]$/, '');
    const dom = domainOf(mail.fromEmail);
    if (dom && !FREE_MAIL.includes(dom)) { const n = dom.split('.')[0]; return n.charAt(0).toUpperCase() + n.slice(1); }
    return '';
  }

  // ---------- .eml drafts ----------
  function buildEml(d) {
    const enc = s => /[^\x00-\x7F]/.test(s) ? '=?UTF-8?B?' + btoa(unescape(encodeURIComponent(s))) + '?=' : s;
    return ['To: ' + (d.to || ''), d.cc ? 'Cc: ' + d.cc : null, 'Subject: ' + enc(d.subject || ''), 'X-Unsent: 1', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', (d.body || '').replace(/\r?\n/g, '\r\n')]
      .filter(x => x !== null).join('\r\n');
  }

  return { parseNumber, quarterOf, prevQuarter, nextQuarter, quarterLabel, quarterEnd, detectQuarter, parseCsv, toCsv, csvObjects,
    parseHeadcountReply, extractFinancials, gridToRows, pdfItemsToRows, parseEml, splitMbox, emailsFromCsv, emailsFromPaste,
    classifyEmail, analyzeCriteria, guessCompany, buildEml, domainOf, FREE_MAIL, stripHtml };
});
