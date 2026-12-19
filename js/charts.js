/* Small SVG charts: line and bar, one shared y axis, hover tooltip. */
(function () {
  'use strict';
  const FO = window.FO, U = FO.ui, h = U.h;
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, ...kids) => { const el = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]); kids.forEach(c => c != null && el.append(c)); return el; };
  const COLORS = { blue: '#257de0', orange: '#f47230', aqua: '#00b894', gray: '#8e8a88' };
  function niceTicks(min, max) {
    if (min === max) { max = min + 1; }
    const span = max - min, step0 = Math.pow(10, Math.floor(Math.log10(span / 4)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * step0).find(st => span / st <= 5) || step0 * 10;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }
  /* opts: {type:'line'|'bar', labels:[], series:[{name,color,values:[],dashed}], fmt, title, height} */
  function chart(opts) {
    const W = 560, H = opts.height || 230, m = { l: 54, r: opts.type === 'line' ? 84 : 14, t: 12, b: 26 };
    const fmt = opts.fmt || U.compact, n = opts.labels.length;
    const all = opts.series.flatMap(x => x.values).filter(v => v != null && isFinite(v));
    const wrap = h('div.chart');
    if (!all.length || !n) { wrap.append(h('div.chart-empty', 'No numbers yet for this chart')); return wrap; }
    const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const y = v => m.t + ih - (v - lo) / (hi - lo) * ih;
    const band = iw / n, x = i => m.l + band * (i + 0.5);
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opts.title });
    ticks.forEach(t => {
      svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'gridline' }));
      const tx = s('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }); tx.textContent = fmt(t) || '$0'; svg.append(tx);
    });
    const every = Math.ceil(n / 8);
    opts.labels.forEach((l, i) => { if (i % every && i !== n - 1) return; const tx = s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'tick' }); tx.textContent = l; svg.append(tx); });
    if (opts.type === 'bar') {
      const k = opts.series.length, bw = Math.min(26, (band - 10) / k);
      opts.series.forEach((ser, si) => ser.values.forEach((v, i) => {
        if (v == null) return;
        const x0 = x(i) - (k * bw + (k - 1) * 2) / 2 + si * (bw + 2), y0 = Math.min(y(v), y(0)), hh = Math.max(1, Math.abs(y(v) - y(0)));
        const r = Math.min(4, hh, bw / 2), up = v >= 0;
        const d = up ? `M${x0},${y0 + hh}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${y0 + hh}Z`
          : `M${x0},${y0}V${y0 + hh - r}Q${x0},${y0 + hh} ${x0 + r},${y0 + hh}H${x0 + bw - r}Q${x0 + bw},${y0 + hh} ${x0 + bw},${y0 + hh - r}V${y0}Z`;
        svg.append(s('path', { d, fill: ser.color }));
      }));
    } else {
      const ends = [];
      opts.series.forEach(ser => {
        let d = '', pen = false, last = null;
        ser.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i) + ',' + y(v); pen = true; last = i; });
        svg.append(s('path', { d, fill: 'none', stroke: ser.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': ser.dashed ? '5 4' : null }));
        ser.values.forEach((v, i) => { if (v != null && n <= 12) svg.append(s('circle', { cx: x(i), cy: y(v), r: 3.5, fill: ser.color, stroke: '#fff', 'stroke-width': 2 })); });
        if (last != null) ends.push({ ser, y: y(ser.values[last]), x: x(last) });
      });
      // Direct labels at line ends, nudged apart so they never overlap.
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      ends.forEach(e => { const tx = s('text', { x: e.x + 10, y: e.y + 4, class: 'endlabel' }); tx.textContent = e.ser.name; svg.append(tx); });
    }
    const cross = s('line', { y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' });
    svg.append(cross);
    const tip = h('div.tip');
    const show = i => {
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      FO.ui.fill(tip, h('div.tip-title', opts.labels[i]), opts.series.map(ser => h('div.tip-row', h('span.swatch', { style: 'background:' + ser.color }), h('span', ser.name), h('strong', ser.values[i] == null ? 'no data' : fmt(ser.values[i]) || '$0'))));
      tip.style.display = 'block';
      const left = x(i) / W * 100;
      tip.style.left = left > 60 ? '' : 'calc(' + left + '% + 12px)';
      tip.style.right = left > 60 ? 'calc(' + (100 - left) + '% + 12px)' : '';
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; };
    opts.labels.forEach((l, i) => {
      const hit = s('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, fill: 'transparent', tabindex: 0, 'aria-label': l + ': ' + opts.series.map(ser => ser.name + ' ' + (ser.values[i] == null ? 'no data' : fmt(ser.values[i]))).join(', ') });
      hit.addEventListener('mouseenter', () => show(i)); hit.addEventListener('focus', () => show(i)); hit.addEventListener('blur', hide);
      svg.append(hit);
    });
    svg.addEventListener('mouseleave', hide);
    U.fill(wrap, h('div.chart-title', opts.title),
      opts.series.length > 1 ? h('div.legend', opts.series.map(ser => h('span.legend-item', h('span.swatch' + (ser.dashed ? '.dashed' : ''), { style: (ser.dashed ? 'border-color:' : 'background:') + ser.color }), ser.name))) : null,
      h('div.chart-plot', svg, tip));
    return wrap;
  }
  function sparkline(values, color) {
    const v = values.filter(x => x != null);
    if (v.length < 2) return h('span.muted', '');
    const W = 84, H = 24, lo = Math.min(...v), hi = Math.max(...v);
    const pts = v.map((val, i) => (2 + i * (W - 4) / (v.length - 1)) + ',' + (H - 3 - (hi === lo ? 0.5 : (val - lo) / (hi - lo)) * (H - 6)));
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true' },
      s('polyline', { points: pts.join(' '), fill: 'none', stroke: color || COLORS.blue, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const [lx, ly] = pts[pts.length - 1].split(',');
    svg.append(s('circle', { cx: lx, cy: ly, r: 2.5, fill: color || COLORS.blue }));
    return svg;
  }
  FO.charts = { chart, sparkline, COLORS };
})();
