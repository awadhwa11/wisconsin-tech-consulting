/* Small DOM helpers shared by every screen. */
(function () {
  'use strict';
  const FO = window.FO, P = window.FOParse;

  // h('div.card', {onclick}, child, 'text', [more]) -> element
  function h(spec, attrs, ...kids) {
    const [tag, ...cls] = spec.split('.');
    const el = document.createElement(tag || 'div');
    if (cls.length) el.className = cls.join(' ');
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = c => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  }
  // Replace an element's children; accepts nested arrays like h() does.
  function fill(el, ...kids) { el.replaceChildren(...Array.from(h('div', null, kids).childNodes)); return el; }
  const money = n => n == null || !isFinite(n) ? '' : (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  function compact(n) {
    if (n == null || !isFinite(n)) return '';
    const a = Math.abs(n), s = n < 0 ? '-' : '';
    if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
    if (a >= 1e3) return s + '$' + Math.round(a / 1e3) + 'k';
    return s + '$' + Math.round(a);
  }
  const num = n => n == null || n === '' ? '' : Number(n).toLocaleString('en-US');
  const pct = (a, b) => (a == null || b == null || !b ? null : (a - b) / Math.abs(b));
  const pctText = v => v == null ? '' : (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  const today = () => new Date().toISOString().slice(0, 10);

  let toastTimer;
  function toast(msg, kind) {
    const el = document.getElementById('toast');
    el.textContent = msg; el.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    toast((what || 'Text') + ' copied');
  }
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'text/plain;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function modal(title, body, actions) {
    const close = () => wrap.remove();
    const wrap = h('div.modal-wrap', { onmousedown: e => { if (e.target === wrap) close(); } },
      h('div.modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div.modal-head', h('h2', title), h('button.ghost', { onclick: close, 'aria-label': 'Close' }, 'Close')),
        h('div.modal-body', body),
        actions ? h('div.modal-foot', actions(close)) : null));
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    document.body.append(wrap);
    const first = wrap.querySelector('input,textarea,select,button.primary');
    if (first) first.focus();
    return close;
  }
  // Labelled input bound to obj[key]. opts: type, rows, options, hint, onchange, placeholder
  function field(label, obj, key, opts) {
    opts = opts || {};
    let input;
    const set = v => { obj[key] = opts.type === 'number' ? (v === '' ? null : P.parseNumber(v)) : opts.list ? v.split(',').map(s => s.trim()).filter(Boolean) : v; FO.save(); if (opts.onchange) opts.onchange(obj[key]); };
    const val = obj[key] == null ? '' : opts.list ? (obj[key] || []).join(', ') : obj[key];
    if (opts.options) {
      input = h('select', { onchange: e => set(e.target.value) }, Object.entries(opts.options).map(([v, l]) => h('option', { value: v, selected: String(val) === v }, l)));
    } else if (opts.rows) {
      input = h('textarea', { rows: opts.rows, placeholder: opts.placeholder, onchange: e => set(e.target.value) }); input.value = val;
    } else {
      input = h('input', { type: opts.type === 'number' ? 'text' : (opts.type || 'text'), inputmode: opts.type === 'number' ? 'decimal' : null, placeholder: opts.placeholder, value: val, onchange: e => set(e.target.value) });
    }
    return h('label.field' + (opts.wide ? '.wide' : ''), h('span.field-label', label), input, opts.hint ? h('span.hint', opts.hint) : null);
  }
  // An email draft the user can copy, open in their mail app, or save as a draft file.
  function draftCard(d, opts) {
    opts = opts || {};
    const body = h('textarea.draft-body', { rows: opts.rows || Math.min(22, Math.max(8, d.body.split('\n').length + 1)), oninput: e => { d.body = e.target.value; } });
    body.value = d.body;
    const subj = h('input', { value: d.subject, oninput: e => { d.subject = e.target.value; }, 'aria-label': 'Subject' });
    const mailto = () => 'mailto:' + encodeURIComponent(d.to || '') + '?subject=' + encodeURIComponent(d.subject) + '&body=' + encodeURIComponent(d.body);
    return h('div.draft',
      h('div.draft-head', h('div.draft-to', h('span.muted', 'To '), d.to || h('em.warn-text', 'no email address saved')), opts.badge || null),
      h('div.draft-subject', h('span.muted', 'Subject '), subj), body,
      h('div.row',
        h('button', { onclick: () => copy(d.body, 'Email text') }, 'Copy text'),
        h('button', { onclick: () => { const u = mailto(); if (u.length > 1900) toast('Long email: if your mail app cuts it off, use Copy text or Save as draft file', 'warn'); location.href = u; if (opts.onsend) opts.onsend(); } }, 'Open in email app'),
        h('button', { onclick: () => download((opts.file || d.subject).replace(/[^\w -]+/g, '').trim().slice(0, 60) + '.eml', P.buildEml(d), 'message/rfc822') }, 'Save as draft file'),
        opts.extra || null));
  }
  function empty(title, text, action) {
    return h('div.empty', h('h3', title), h('p', text), action || null);
  }
  // A search box that hides rows of the next table in the same card that do not match.
  function tableFilter(placeholder) {
    return h('input.filter', { type: 'search', placeholder, 'aria-label': placeholder, oninput: e => { const q = e.target.value.trim().toLowerCase(), card = e.target.closest('.card, .view'); card.querySelectorAll('table.grid tbody tr').forEach(tr => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); }); } });
  }
  function pill(text, kind) { return h('span.pill' + (kind ? '.' + kind : ''), text); }
  function readFile(file, as) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result); r.onerror = () => rej(r.error);
      if (as === 'buffer') r.readAsArrayBuffer(file); else r.readAsText(file);
    });
  }
  function filePicker(label, accept, multiple, onfiles, cls) {
    const input = h('input', { type: 'file', accept, multiple, style: 'display:none', onchange: async e => { const files = Array.from(e.target.files); e.target.value = ''; if (files.length) onfiles(files); } });
    return h('span', input, h('button' + (cls || ''), { onclick: () => input.click() }, label));
  }
  // Spreadsheet file -> 2D array of plain values for the first sheet that has data.
  async function readWorkbook(file) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await readFile(file, 'buffer'));
    const sheets = [];
    wb.eachSheet(ws => {
      const grid = [];
      ws.eachRow({ includeEmpty: false }, row => {
        const r = [];
        row.eachCell({ includeEmpty: false }, (cell, col) => {
          let v = cell.value;
          if (v && typeof v === 'object') {
            if (v instanceof Date) v = v.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
            else if ('result' in v) v = v.result;
            else if (v.richText) v = v.richText.map(t => t.text).join('');
            else if (v.text) v = v.text;
            else v = '';
          }
          r[col - 1] = v;
        });
        grid.push(Array.from(r, x => (x == null ? '' : x)));
      });
      sheets.push({ name: ws.name, grid });
    });
    return sheets;
  }
  async function readPdfRows(file) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const doc = await pdfjsLib.getDocument({ data: await readFile(file, 'buffer'), isEvalSupported: false }).promise;
    let rows = [];
    for (let i = 1; i <= Math.min(doc.numPages, 15); i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      rows = rows.concat(P.pdfItemsToRows(tc.items));
    }
    return rows;
  }
  FO.ui = { h, fill, tableFilter, money, compact, num, pct, pctText, today, toast, copy, download, modal, field, draftCard, empty, pill, readFile, filePicker, readWorkbook, readPdfRows };
})();
