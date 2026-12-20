/* ============================================================
   charts.js 自研 SVG 图表引擎 v4
   核心改动：viewBox 采用容器真实像素尺寸，1 单位 = 1 像素，
   文字不再随容器缩放而变小；图表高度铺满卡片；文字改为深色高对比。
   图表：风险条、迷你趋势、折线、柱状、散点、横向条、ROC、热力图、雷达、堆叠条、直方图
   ============================================================ */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const C = {
    brand: '#206bc4', cyan: '#2f8fd6', amber: '#b8791a', gray: '#5a6577',
    ok: '#2fb344', warn: '#d99200', risk: '#d63939',
    grid: '#eceff3', axis: '#a9b3c1', text: '#566274', ink: '#1f2a3a', soft: '#f6f8fa'
  };
  const SERIES = [C.brand, C.cyan, C.amber, C.ok, C.risk, '#5a7ca8', C.gray];
  /* 模型评估页图表的次要文字：比通用灰色更深，避免在浅色卡片上发虚 */
  const READ = '#3c485a';

  let tip = null;
  function getTip() {
    if (!tip) { tip = document.createElement('div'); tip.className = 'svg-tip'; document.body.appendChild(tip); }
    return tip;
  }
  function showTip(html, e) {
    const t = getTip(); t.innerHTML = html; t.classList.add('show'); moveTip(e);
  }
  function bindTip(node, html) {
    node.addEventListener('mouseenter', e => showTip(html, e));
    node.addEventListener('mousemove', moveTip);
    node.addEventListener('mouseleave', () => getTip().classList.remove('show'));
  }
  function moveTip(e) {
    const t = getTip();
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + t.offsetWidth > innerWidth - 8) x = e.clientX - t.offsetWidth - 14;
    if (y + t.offsetHeight > innerHeight - 8) y = e.clientY - t.offsetHeight - 14;
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }

  /* ---------- 靠近放大：外层组缩放，内层保留入场动画，互不覆盖 ---------- */
  function zoomable(node, origin, transform) {
    node.style.transformOrigin = origin;
    node.style.transition = 'transform .18s cubic-bezier(.4,0,.2,1)';
    node.dataset.zoom = transform;
    return node;
  }
  function zoomText(t, scale) {
    const x = t.getAttribute('x'), y = t.getAttribute('y');
    return zoomable(t, `${x}px ${y}px`, `scale(${scale})`);
  }
  function bindZoom(trigger, targets) {
    const on = () => targets.forEach(t => { t.style.transform = t.dataset.zoom; });
    const off = () => targets.forEach(t => { t.style.transform = ''; });
    trigger.addEventListener('mouseenter', on);
    trigger.addEventListener('mouseleave', off);
  }

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  /* 容器真实像素尺寸：让 1 viewBox 单位 = 1 CSS 像素，字号不再被缩放 */
  function dims(box, designW, designH) {
    return {
      w: Math.max(box.clientWidth || designW, 220),
      h: Math.max(box.clientHeight || designH, 150)
    };
  }
  function svg(box, w, h) {
    box.innerHTML = '';
    return el('svg', { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'xMidYMid meet', role: 'img' }, box);
  }
  function text(s, x, y, str, o) {
    o = o || {};
    const t = el('text', {
      x, y, 'font-size': o.size || 12, fill: o.fill || C.text,
      'text-anchor': o.anchor || 'start', 'font-weight': o.weight || 400,
      'font-family': '-apple-system,BlinkMacSystemFont,Segoe UI,Microsoft YaHei,sans-serif'
    }, s);
    t.textContent = str;
    return t;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const e = Math.floor(Math.log10(v)), b = Math.pow(10, e), n = v / b;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * b;
  }
  function animPath(node, len) {
    node.style.setProperty('--len', len);
    node.style.strokeDasharray = len;
    node.style.animation = 'drawLine .9s cubic-bezier(.4,0,.2,1) both';
  }
  function uid(p) { return p + Math.random().toString(36).slice(2, 8); }

  function vgrad(s, color, top, bottom) {
    const defs = s.querySelector('defs') || el('defs', {}, s);
    const id = uid('g');
    const g = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': top == null ? .95 : top }, g);
    el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': bottom == null ? .66 : bottom }, g);
    return `url(#${id})`;
  }
  function areaGrad(s, color) {
    const defs = s.querySelector('defs') || el('defs', {}, s);
    const id = uid('a');
    const g = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': .2 }, g);
    el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': .01 }, g);
    return `url(#${id})`;
  }

  /* 图例：加大色块与字号，深色文字 */
  function legend(s, x, y, items) {
    let cx = x;
    items.forEach(it => {
      const col = it.color;
      if (it.dashed) {
        el('line', { x1: cx, y1: y - 4, x2: cx + 15, y2: y - 4, stroke: col, 'stroke-width': 2.5, 'stroke-dasharray': '5 3' }, s);
      } else {
        el('rect', { x: cx, y: y - 10, width: 14, height: 11, rx: 2, fill: col }, s);
      }
      text(s, cx + 20, y + 1, it.name, { size: 12, fill: C.ink });
      cx += Math.max(82, String(it.name).length * 13 + 36);
    });
  }

  /* ---------- 风险水平条形图 ---------- */
  function riskBars(box, data) {
    const d = dims(box, 520, 220), w = d.w, h = d.h;
    const rowH = Math.max(52, (h - 24) / data.length), s = svg(box, w, h);
    const labelW = 74, barX = labelW + 8, barW = w - labelW - 130;
    const total = data.reduce((a, x) => a + x.value, 0) || 1;
    const colorOf = n => n.indexOf('高') >= 0 ? C.risk : n.indexOf('中') >= 0 ? C.warn : C.ok;
    for (let i = 1; i <= 4; i++) {
      const x = barX + barW * i / 4;
      el('line', { x1: x, y1: 8, x2: x, y2: h - 14, stroke: C.grid, 'stroke-dasharray': '2 3' }, s);
    }
    data.forEach((x, i) => {
      const y = 14 + i * rowH;
      const row = el('g', {}, s);
      /* 命中区覆盖整行，指针靠近文字或色条都能触发放大 */
      el('rect', { x: 0, y: y - 4, width: w, height: rowH, fill: 'transparent' }, row);
      const label = text(row, labelW, y + 16, x.name, { size: 13, fill: C.ink, weight: 600, anchor: 'end' });
      el('rect', { x: barX, y: y + 4, width: barW, height: 22, rx: 2, fill: C.soft }, row);
      const bw = (x.value / total) * barW;
      /* 外层负责悬停加粗，内层负责入场伸展，两层 transform 不冲突 */
      const barZoom = zoomable(el('g', {}, row), `${barX}px ${y + 15}px`, 'scaleY(1.6)');
      const anim = el('g', {}, barZoom);
      anim.style.transformOrigin = `${barX}px ${y + 15}px`;
      anim.style.animation = `growX .7s cubic-bezier(.4,0,.2,1) both`;
      anim.style.animationDelay = (i * .08) + 's';
      const bar = el('rect', { x: barX, y: y + 4, width: bw, height: 22, rx: 2, fill: vgrad(s, colorOf(x.name)) }, anim);
      const pct = (x.value / total * 100).toFixed(1);
      bindTip(bar, `<b>${x.name}</b><br>${x.value} 人 · 占比 ${pct}%`);
      const vtext = text(row, barX + barW + 10, y + 20, String(x.value), { size: 14, fill: C.ink, weight: 600 });
      const ptext = text(row, barX + barW + 48, y + 20, pct + '%', { size: 12, fill: C.text });
      bindZoom(row, [barZoom, zoomText(label, 1.08), zoomText(vtext, 1.12), zoomText(ptext, 1.1)]);
    });
  }

  /* ---------- 迷你趋势：KPI 内固定尺寸，不自适应 ---------- */
  function spark(box, values, color) {
    const w = 96, h = 28, s = svg(box, w, h);
    const min = Math.min.apply(null, values), max = Math.max.apply(null, values), rng = max - min || 1;
    const pts = values.map((v, i) => [i / (values.length - 1) * w, h - 3 - ((v - min) / rng) * (h - 8)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
    el('path', { d: `M 0 ${h} ` + d.slice(1) + ` L ${w} ${h} Z`, fill: areaGrad(s, color || C.cyan) }, s);
    el('path', { d, fill: 'none', stroke: color || C.cyan, 'stroke-width': 1.6, 'stroke-linejoin': 'round' }, s);
    const last = pts[pts.length - 1];
    el('circle', { cx: last[0] - 1, cy: last[1], r: 2.6, fill: color || C.cyan }, s);
  }

  /* ---------- 折线图：图例 + 十字引导 ---------- */
  function line(box, cfg) {
    const d = dims(box, 560, 250), w = d.w, h = d.h;
    const m = { t: 42, r: 20, b: 44, l: 50 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b, s = svg(box, w, h);
    const labels = cfg.labels || [], series = cfg.series || [];
    let maxV = -Infinity, minV = Infinity;
    series.forEach(se => se.data.forEach(v => {
      if (v == null || !isFinite(v)) return;
      if (v > maxV) maxV = v;
      if (v < minV) minV = v;
    }));
    if (!isFinite(maxV)) { maxV = 1; minV = 0; }
    /* 纵轴按数据跨度自适应：成绩集中在 60~75 时不再从 0 起算，
       避免曲线被压成贴顶的一条平线，同时保留 5 分刻度便于读数 */
    const spanV = Math.max(maxV - minV, 1), padV = spanV * 0.3;
    let yMax = Math.ceil((maxV + padV) / 5) * 5;
    let yMin = Math.max(0, Math.floor((minV - padV) / 5) * 5);
    if (yMax - yMin < 10) yMax = yMin + 10;
    const scaleY = v => m.t + ih - ((v - yMin) / (yMax - yMin)) * ih;
    legend(s, m.l, 18, series.map((se, i) => ({
      name: se.name || '', color: se.color || SERIES[i % SERIES.length], dashed: se.dashed
    })));
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - ih * i / 4;
      el('line', { x1: m.l, y1: y, x2: w - m.r, y2: y, stroke: C.grid }, s);
      text(s, m.l - 8, y + 4, String(Math.round(yMin + (yMax - yMin) * i / 4)), { size: 12, anchor: 'end' });
    }
    const X = i => m.l + (labels.length === 1 ? iw / 2 : iw * i / (labels.length - 1));
    // 标签过密时隔位显示，避免相邻文字重叠
    const xStep = labels.length > 1 ? iw / (labels.length - 1) : iw;
    const xSkip = xStep < 56 ? Math.ceil(56 / xStep) : 1;
    labels.forEach((lb, i) => {
      if (i % xSkip !== 0) return;
      text(s, X(i), h - 14, String(lb), { size: 12, anchor: 'middle' });
    });
    el('line', { x1: m.l, y1: m.t + ih, x2: w - m.r, y2: m.t + ih, stroke: C.axis }, s);
    const dotsByIndex = [];
    series.forEach((se, si) => {
      const col = se.color || SERIES[si % SERIES.length], pts = [];
      se.data.forEach((v, i) => { if (v != null) pts.push([X(i), scaleY(v), v, i]); });
      if (!pts.length) return;
      const wantArea = se.area === true || (se.area !== false && series.length === 1);
      if (wantArea) {
        const dd = `M ${pts[0][0]} ${m.t + ih} ` + pts.map(p => `L ${p[0]} ${p[1]}`).join(' ') + ` L ${pts[pts.length-1][0]} ${m.t + ih} Z`;
        el('path', { d: dd, fill: areaGrad(s, col) }, s);
      }
      const dd = pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0]} ${p[1]}`).join(' ');
      const path = el('path', { d: dd, fill: 'none', stroke: col, 'stroke-width': 2.6,
        'stroke-dasharray': se.dashed ? '6 4' : '', 'stroke-linejoin': 'round' }, s);
      animPath(path, 1200);
      pts.forEach(p => {
        const dot = el('circle', { cx: p[0], cy: p[1], r: 3.6, fill: '#fff', stroke: col, 'stroke-width': 2 }, s);
        zoomable(dot, `${p[0]}px ${p[1]}px`, 'scale(1.75)');
        (dotsByIndex[p[3]] = dotsByIndex[p[3]] || []).push(dot);
      });
    });
    const guide = el('line', { x1: 0, y1: m.t, x2: 0, y2: m.t + ih, stroke: C.axis,
      'stroke-width': 1, 'stroke-dasharray': '3 3', opacity: 0 }, s);
    const step = labels.length > 1 ? iw / (labels.length - 1) : iw;
    labels.forEach((lb, i) => {
      const gx = X(i);
      const hit = el('rect', { x: gx - step / 2, y: m.t, width: step, height: ih, fill: 'transparent' }, s);
      hit.addEventListener('mouseenter', e => {
        guide.setAttribute('x1', gx); guide.setAttribute('x2', gx); guide.setAttribute('opacity', 1);
        (dotsByIndex[i] || []).forEach(d => { d.style.transform = d.dataset.zoom; });
        const rows = series.filter(se => se.data[i] != null)
          .map(se => `${se.name || '系列'}：<b>${se.data[i]}</b>`).join('<br>');
        showTip(`<b>${lb}</b><br>${rows}`, e);
      });
      hit.addEventListener('mousemove', moveTip);
      hit.addEventListener('mouseleave', () => {
        guide.setAttribute('opacity', 0);
        (dotsByIndex[i] || []).forEach(d => { d.style.transform = ''; });
        getTip().classList.remove('show');
      });
    });
  }

  /* ---------- 柱状图：图例 + 柱顶数值 + 渐变 ---------- */
  function bars(box, cfg) {
    const d = dims(box, 560, 250), w = d.w, h = d.h;
    const m = { t: 42, r: 18, b: 58, l: 50 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b, s = svg(box, w, h);
    const labels = cfg.labels || [], series = cfg.series || [];
    let maxV = 0;
    series.forEach(se => se.data.forEach(v => { if (v > maxV) maxV = v; }));
    maxV = niceMax(maxV * 1.12);
    legend(s, m.l, 18, series.map((se, i) => ({ name: se.name || '', color: se.color || SERIES[i % SERIES.length] })));
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - ih * i / 4;
      el('line', { x1: m.l, y1: y, x2: w - m.r, y2: y, stroke: C.grid }, s);
      text(s, m.l - 8, y + 4, String(Math.round(maxV * i / 4)), { size: 12, anchor: 'end' });
    }
    el('line', { x1: m.l, y1: m.t + ih, x2: w - m.r, y2: m.t + ih, stroke: C.axis }, s);
    const gw = iw / (labels.length || 1), bw = Math.min(26, gw * .68 / series.length);
    const grads = series.map((se, i) => vgrad(s, se.color || SERIES[i % SERIES.length]));
    labels.forEach((lb, gi) => {
      const gx = m.l + gw * gi + gw / 2;
      /* 整列作为靠近区域：指针进入列内即放大该列柱子与柱顶数值 */
      const colG = el('g', {}, s);
      zoomable(colG, `${gx}px ${m.t + ih}px`, 'scale(1.07)');
      el('rect', { x: m.l + gw * gi, y: m.t - 6, width: gw, height: ih + 8, fill: 'transparent' }, colG);
      series.forEach((se, si) => {
        const v = se.data[gi] || 0, bh = v / maxV * ih;
        const x = gx - (series.length * bw) / 2 + si * bw;
        const r = el('rect', { x: x + 1, y: m.t + ih - bh, width: bw - 2, height: bh, rx: 2, fill: grads[si] }, colG);
        r.style.transformOrigin = `${x} ${m.t + ih}`;
        r.style.animation = 'growBar .65s cubic-bezier(.4,0,.2,1) both';
        r.style.animationDelay = (gi * .04 + si * .02) + 's';
        bindTip(r, `<b>${se.name || ''}</b><br>${lb}：${v}`);
        if (series.length <= 2 && bh > 14) {
          text(colG, x + bw / 2, m.t + ih - bh - 6, v, { size: 12.5, anchor: 'middle', fill: C.ink, weight: 600 });
        }
      });
      bindZoom(colG, [colG]);
      // gw 足够时平排居中，过窄时斜排；标签过长则截断
      const label = String(lb).slice(0, 8);
      if (gw >= 62) {
        text(s, gx, m.t + ih + 18, label, { size: 12, anchor: 'middle' });
      } else {
        const t = text(s, gx, m.t + ih + 16, label, { size: 11.5, anchor: 'end' });
        t.setAttribute('transform', `rotate(-32 ${gx} ${m.t + ih + 16})`);
      }
    });
  }

  /* ---------- 散点图：按误差着色 + 参考线 ---------- */
  function scatter(box, cfg) {
    const d = dims(box, 460, 250), w = d.w, h = d.h;
    const m = { t: 20, r: 22, b: 46, l: 52 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b, s = svg(box, w, h);
    const pts = cfg.points || [], lo = 20, hi = 100;
    const sx = v => m.l + (v - lo) / (hi - lo) * iw;
    const sy = v => m.t + ih - (v - lo) / (hi - lo) * ih;
    el('rect', { x: m.l, y: sy(hi) - 10 / (hi - lo) * ih, width: iw, height: 20 / (hi - lo) * ih,
      fill: C.ok, 'fill-opacity': .05 }, s);
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4;
      el('line', { x1: m.l, y1: sy(v), x2: w - m.r, y2: sy(v), stroke: C.grid }, s);
      el('line', { x1: sx(v), y1: m.t, x2: sx(v), y2: m.t + ih, stroke: C.grid }, s);
      text(s, m.l - 8, sy(v) + 4, String(v), { size: 12.5, anchor: 'end', fill: READ });
      text(s, sx(v), h - 18, String(v), { size: 12.5, anchor: 'middle', fill: READ });
    }
    el('line', { x1: m.l, y1: m.t + ih, x2: w - m.r, y2: m.t + ih, stroke: C.axis }, s);
    el('line', { x1: sx(lo), y1: sy(lo), x2: sx(hi), y2: sy(hi), stroke: C.ink,
      'stroke-width': 1.4, 'stroke-dasharray': '5 4', opacity: .55 }, s);
    text(s, sx(hi) - 6, sy(hi) + 15, 'y = x', { size: 12.5, anchor: 'end', fill: READ });
    pts.forEach(p => {
      const err = Math.abs(p.actual - p.predicted);
      const col = err <= 5 ? C.ok : err <= 10 ? C.brand : C.warn;
      const c = el('circle', { cx: sx(p.actual), cy: sy(p.predicted), r: 4, fill: col, opacity: .76 }, s);
      zoomable(c, `${sx(p.actual)}px ${sy(p.predicted)}px`, 'scale(1.9)');
      bindZoom(c, [c]);
      bindTip(c, `实际 <b>${p.actual}</b>　预测 <b>${p.predicted}</b><br>误差 ${err.toFixed(1)} 分`);
    });
    text(s, m.l + iw / 2, h - 2, '实际期末分', { size: 13, anchor: 'middle', fill: READ });
  }

  /* ---------- 横向条形图：同色系深浅 ---------- */
  function mix(a, b, t) {
    const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
    return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  function hbar(box, data) {
    const d = dims(box, 460, 250), w = d.w, h = d.h;
    /* 行高随容器高度铺开：7 个特征均匀占据整张卡片，不再挤在顶部留大片空白。
       条形高度取行高的一部分，并设上限避免过高时显得笨重 */
    const topPad = 10, bottomPad = 26;
    const rowH = (h - topPad - bottomPad) / data.length;
    const barH = Math.max(14, Math.min(38, rowH * 0.5));
    const s = svg(box, w, h);
    const labelW = 110, barW = w - labelW - 84;
    const max = Math.max.apply(null, data.map(x => x.value)) || 1;
    /* 刻度减为 3 个：窄卡片内不再出现数字粘连 */
    for (let i = 0; i <= 2; i++) {
      const x = labelW + barW * i / 2;
      el('line', { x1: x, y1: 6, x2: x, y2: h - bottomPad + 6, stroke: C.grid, 'stroke-dasharray': '2 3' }, s);
      text(s, x, h - 8, (max * i / 2).toFixed(2), { size: 11.5, anchor: 'middle', fill: READ });
    }
    data.forEach((x, i) => {
      const y = topPad + i * rowH;
      const cy = y + rowH / 2;
      const row = el('g', {}, s);
      /* 命中区覆盖整行，指针靠近文字或色条都能触发放大 */
      el('rect', { x: 0, y: y, width: w, height: rowH, fill: 'transparent' }, row);
      const label = text(row, labelW - 10, cy + 5, x.name, { size: 14, fill: C.ink, anchor: 'end', weight: 500 });
      el('rect', { x: labelW, y: cy - barH / 2, width: barW, height: barH, rx: 2, fill: C.soft }, row);
      const bw = x.value / max * barW;
      const col = mix(C.brand, C.cyan, i / Math.max(1, data.length - 1));
      const barZoom = zoomable(el('g', {}, row), `${labelW}px ${cy}px`, 'scaleY(1.7)');
      const anim = el('g', {}, barZoom);
      anim.style.transformOrigin = `${labelW}px ${cy}px`;
      anim.style.animation = 'growX .6s cubic-bezier(.4,0,.2,1) both';
      anim.style.animationDelay = (i * .05) + 's';
      const r = el('rect', { x: labelW, y: cy - barH / 2, width: bw, height: barH, rx: 2, fill: col }, anim);
      bindTip(r, `<b>${x.name}</b><br>重要性 ${x.value.toFixed(3)}`);
      const vtext = text(row, labelW + barW + 8, cy + 5, x.value.toFixed(3), { size: 12.5, fill: C.ink, weight: 600 });
      bindZoom(row, [barZoom, zoomText(label, 1.08), zoomText(vtext, 1.12)]);
    });
  }

  /* ---------- ROC ---------- */
  function roc(box, points, auc) {
    const d = dims(box, 380, 250), w = d.w, h = d.h;
    const m = { t: 22, r: 22, b: 46, l: 52 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b, s = svg(box, w, h);
    const sx = v => m.l + v * iw, sy = v => m.t + ih - v * ih;
    for (let i = 0; i <= 5; i++) {
      const v = i / 5;
      el('line', { x1: m.l, y1: sy(v), x2: w - m.r, y2: sy(v), stroke: C.grid }, s);
      el('line', { x1: sx(v), y1: m.t, x2: sx(v), y2: m.t + ih, stroke: C.grid }, s);
      text(s, m.l - 8, sy(v) + 4, v.toFixed(1), { size: 12.5, anchor: 'end', fill: READ });
      text(s, sx(v), h - 18, v.toFixed(1), { size: 12.5, anchor: 'middle', fill: READ });
    }
    el('line', { x1: sx(0), y1: sy(0), x2: sx(1), y2: sy(1), stroke: C.axis, 'stroke-dasharray': '5 4' }, s);
    const dd = points.map((p, i) => `${i ? 'L' : 'M'} ${sx(p.fpr)} ${sy(p.tpr)}`).join(' ');
    el('path', { d: `${dd} L ${sx(1)} ${sy(0)} L ${sx(0)} ${sy(0)} Z`, fill: areaGrad(s, C.brand) }, s);
    const path = el('path', { d: dd, fill: 'none', stroke: C.brand, 'stroke-width': 2.6 }, s);
    animPath(path, 1400);
    text(s, m.l + iw / 2, h - 2, '误报比例', { size: 13, anchor: 'middle', fill: READ });
    const t = text(s, 13, m.t + ih / 2, '识别比例', { size: 13, anchor: 'middle', fill: READ });
    t.setAttribute('transform', `rotate(-90 13 ${m.t + ih / 2})`);
    el('rect', { x: w - m.r - 120, y: m.t + 4, width: 116, height: 25, rx: 2, fill: C.brand }, s);
    text(s, w - m.r - 62, m.t + 21, '区分能力 ' + auc, { size: 12.5, anchor: 'middle', fill: '#fff', weight: 600 });
  }

  /* ---------- 混淆矩阵 ---------- */
  function heatmap(box, matrix) {
    const d = dims(box, 380, 250), w = d.w, h = d.h;
    /* 矩阵随容器自适应放大：左侧留给「真实」标签，右侧留给合计列，
       去掉旧的 84px 上限，避免卡片被撑高后矩阵缩在中间一小块 */
    const sidePad = Math.min(150, w * 0.32), topPad = Math.min(74, h * 0.16);
    const cell = Math.max(58, Math.min((w - sidePad) / 2, (h - topPad) / 2));
    const x0 = Math.max(58, (w - 2 * cell - sidePad * 0.45) / 2);
    const y0 = (h - 2 * cell) / 2 + topPad * 0.5, s = svg(box, w, h);
    const numSize = Math.max(24, Math.min(48, cell * 0.34));
    const pctSize = Math.max(12.5, Math.min(18, cell * 0.13));
    const labSize = Math.max(13, Math.min(18, cell * 0.14));
    let max = 0; matrix.forEach(r => r.forEach(v => { if (v > max) max = v; })); max = max || 1;
    const tot = matrix.flat().reduce((a, b) => a + b, 0) || 1;
    text(s, x0 + cell, y0 - 20, '预测结果', { size: labSize + 1, anchor: 'middle', fill: C.ink, weight: 600 });
    text(s, x0 - 14, y0 + cell, '真实', { size: labSize + 1, anchor: 'end', fill: C.ink, weight: 600 });
    ['通过', '挂科'].forEach((l, i) => {
      text(s, x0 + cell * i + cell / 2, y0 - 6, l, { size: labSize, anchor: 'middle', fill: READ });
      text(s, x0 - 12, y0 + cell * i + cell / 2 + 5, l, { size: labSize, anchor: 'end', fill: READ });
    });
    matrix.forEach((row, ri) => row.forEach((v, ci) => {
      const a = .12 + .72 * (v / max);
      const fill = ci === ri ? `rgba(32,107,196,${a})` : `rgba(214,57,57,${a})`;
      const cx = x0 + cell * ci, cy = y0 + cell * ri;
      const r = el('rect', { x: cx, y: cy, width: cell - 3, height: cell - 3,
        rx: 3, fill, stroke: '#fff', 'stroke-width': 2 }, s);
      bindTip(r, `${ri ? '真实挂科' : '真实通过'} → ${ci ? '预测挂科' : '预测通过'}：<b>${v}</b> 人`);
      const dark = v / max > .55;
      text(s, cx + cell / 2 - 1, cy + cell / 2 + 2, String(v),
        { size: numSize, anchor: 'middle', fill: dark ? '#fff' : C.ink, weight: 600 });
      text(s, cx + cell / 2 - 1, cy + cell / 2 + numSize * 0.72,
        (v / tot * 100).toFixed(1) + '%',
        { size: pctSize, anchor: 'middle', fill: dark ? 'rgba(255,255,255,.95)' : READ });
    }));
    matrix.forEach((row, ri) => {
      const sum = row.reduce((a, b) => a + b, 0);
      text(s, x0 + cell * 2 + 14, y0 + cell * ri + cell / 2 + 5, String(sum),
        { size: labSize, fill: C.ink, weight: 500 });
    });
    text(s, x0 + cell * 2 + 14, y0 - 6, '合计', { size: labSize, fill: C.ink, weight: 500 });
  }

  /* ---------- 雷达：学生个人与班级平均双系列 ---------- */
  function radar(box, values, names, classAvg) {
    const d = dims(box, 380, 250), w = d.w, h = d.h, s = svg(box, w, h);
    const cx = w / 2, cy = h / 2 + 8, R = Math.min(w, h - 22) * .32, n = values.length;
    const pt = (i, ratio) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + R * ratio * Math.cos(a), cy + R * ratio * Math.sin(a)]; };
    for (let ring = 1; ring <= 4; ring++) {
      const pts = []; for (let i = 0; i < n; i++) pts.push(pt(i, ring / 4).join(','));
      el('polygon', { points: pts.join(' '), fill: ring === 4 ? C.soft : 'none', stroke: C.grid }, s);
      text(s, cx + 5, cy - R * ring / 4 + 4, String(ring * 25), { size: 10.5, fill: C.text });
    }
    for (let i = 0; i < n; i++) {
      const p = pt(i, 1); el('line', { x1: cx, y1: cy, x2: p[0], y2: p[1], stroke: C.grid }, s);
      const lp = pt(i, 1.2); text(s, lp[0], lp[1] + 4, names[i], { size: 12, anchor: 'middle', fill: C.ink });
    }
    /* 同一维度上本人与班级平均两个点联动放大，并扩大命中半径便于靠近触发 */
    const axisDots = [];
    if (Array.isArray(classAvg) && classAvg.length === values.length) {
      const avgPts = classAvg.map((v, i) => pt(i, Math.max(.05, v / 100)).join(',')).join(' ');
      const avgPoly = el('polygon', { points: avgPts, fill: C.gray, 'fill-opacity': .10, stroke: C.gray, 'stroke-width': 1.8, 'stroke-dasharray': '5 4' }, s);
      bindTip(avgPoly, '<b>班级平均</b>');
      classAvg.forEach((v, i) => {
        const p = pt(i, Math.max(.05, v / 100));
        const dot = el('circle', { cx: p[0], cy: p[1], r: 2.8, fill: '#fff', stroke: C.gray, 'stroke-width': 1.6 }, s);
        zoomable(dot, `${p[0]}px ${p[1]}px`, 'scale(1.9)');
        (axisDots[i] = axisDots[i] || []).push(dot);
      });
    }
    const vpts = values.map((v, i) => pt(i, Math.max(.05, v / 100)).join(',')).join(' ');
    const poly = el('polygon', { points: vpts, fill: C.brand, 'fill-opacity': .16, stroke: C.brand, 'stroke-width': 2 }, s);
    poly.style.animation = 'fadeUp .6s cubic-bezier(.4,0,.2,1) both';
    const dotPos = [];
    values.forEach((v, i) => {
      const p = pt(i, Math.max(.05, v / 100));
      const dot = el('circle', { cx: p[0], cy: p[1], r: 3.6, fill: '#fff', stroke: C.brand, 'stroke-width': 2 }, s);
      zoomable(dot, `${p[0]}px ${p[1]}px`, 'scale(1.9)');
      (axisDots[i] = axisDots[i] || []).push(dot);
      dotPos.push(p);
    });
    values.forEach((v, i) => {
      const p = dotPos[i];
      const hit = el('circle', { cx: p[0], cy: p[1], r: 11, fill: 'transparent' }, s);
      bindZoom(hit, axisDots[i] || []);
      bindTip(hit, `${names[i]}：本人 <b>${v.toFixed(1)}</b>` +
        (axisDots[i] && axisDots[i].length > 1 ? `<br>班级平均 <b>${classAvg[i].toFixed(1)}</b>` : ''));
    });
    const items = [{ name: '本人', color: C.brand }];
    if (Array.isArray(classAvg) && classAvg.length === values.length) items.push({ name: '班级平均', color: C.gray, dashed: true });
    legend(s, 12, 20, items);
  }

  /* ---------- 风险构成：100% 堆叠条 + 三列明细，铺满卡片 ---------- */
  function stackBar(box, data) {
    const d = dims(box, 520, 220), w = d.w, h = d.h, s = svg(box, w, h);
    const total = data.reduce((a, x) => a + x.value, 0) || 1;
    const colorOf = n => n.indexOf('高') >= 0 ? C.risk : n.indexOf('中') >= 0 ? C.warn : C.ok;
    /* 四周预留安全边距：靠近放大时 svg 以中心放大约 6%，若内容贴边绘制，
       最左列人数与"占比"文字会溢出 .chart 的裁切区而被遮挡。留出边距后
       放大仍有完整反馈，但任何一侧都不会被切掉。 */
    const pad = Math.max(14, w * .045), iw = w - 2 * pad;
    const barY = Math.max(30, h * .05), barH = Math.min(58, Math.max(38, h * .24)), gap = 3;
    const g = el('g', {}, s);
    g.style.transformOrigin = `${pad}px ${barY}px`;
    g.style.animation = 'growX .75s cubic-bezier(.4,0,.2,1) both';
    let x = pad;
    data.forEach(v => {
      const wd = v.value / total * iw;
      const segW = Math.max(1, wd - gap);
      const segG = el('g', {}, g);
      /* 命中区上下各扩 8 像素，指针贴近色段即可触发加粗 */
      el('rect', { x, y: barY - 8, width: segW, height: barH + 16, fill: 'transparent' }, segG);
      const seg = el('rect', { x, y: barY, width: segW, height: barH, rx: 2, fill: colorOf(v.name) }, segG);
      zoomable(seg, `${x + segW / 2}px ${barY + barH / 2}px`, 'scaleY(1.24)');
      bindTip(seg, `<b>${v.name}</b><br>${v.value} 人 · 占比 ${(v.value / total * 100).toFixed(1)}%`);
      /* 占比统一标在色段上方：任何段宽都不会挤压文字，也避免窄段贴边；
         直接挂到 svg 而非动画组，防止入场 scaleX 把文字横向拉伸 */
      const ptext = text(s, x + wd / 2 - gap / 2, barY - 9, (v.value / total * 100).toFixed(1) + '%',
        { size: 11.5, anchor: 'middle', fill: C.ink, weight: 600 });
      zoomText(ptext, 1.16);
      bindZoom(segG, [seg, ptext]);
      bindZoom(ptext, [seg, ptext]);
      x += wd;
    });
    // 明细：三列等宽，人数与占比分行；整块在剩余空间垂直居中，消除底部空框
    const colW = iw / data.length, detailH = 74;
    const freeTop = barY + barH;
    const detailY = freeTop + Math.max(24, (h - freeTop - detailH) * .5);
    data.forEach((v, i) => {
      const cx = pad + i * colW;
      el('rect', { x: cx, y: detailY - 12, width: 12, height: 12, rx: 2, fill: colorOf(v.name) }, s);
      text(s, cx + 18, detailY - 1, v.name, { size: 14, fill: C.ink, weight: 600 });
      text(s, cx, detailY + 36, String(v.value), { size: 30, fill: C.ink, weight: 600 });
      text(s, cx + String(v.value).length * 18 + 4, detailY + 36, '人', { size: 13, fill: C.text });
      text(s, cx, detailY + 60, '占比 ' + (v.value / total * 100).toFixed(1) + '%',
        { size: 13, fill: C.text });
    });
  }

  /* ---------- 成绩分布直方图：及格线 + 分段着色 ---------- */
  function histogram(box, cfg) {
    const d = dims(box, 560, 250), w = d.w, h = d.h;
    const m = { t: 44, r: 18, b: 42, l: 52 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b, s = svg(box, w, h);
    const labels = cfg.labels || [], values = cfg.values || [], pass = cfg.pass || 60;
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const maxV = niceMax(Math.max.apply(null, values) * 1.16);
    legend(s, m.l, 18, [{ name: '不及格', color: C.risk }, { name: '及格', color: C.brand }]);
    for (let i = 0; i <= 4; i++) {
      const y = m.t + ih - ih * i / 4;
      el('line', { x1: m.l, y1: y, x2: w - m.r, y2: y, stroke: C.grid }, s);
      text(s, m.l - 10, y + 4, String(Math.round(maxV * i / 4)), { size: 12, anchor: 'end' });
    }
    el('line', { x1: m.l, y1: m.t + ih, x2: w - m.r, y2: m.t + ih, stroke: C.axis }, s);
    const gw = iw / values.length, bw = gw * .56;
    const passIdx = labels.findIndex(l => parseInt(l, 10) >= pass);
    values.forEach((v, i) => {
      const bh = v / maxV * ih, bx = m.l + gw * i + (gw - bw) / 2;
      const col = (passIdx > -1 && i < passIdx) ? C.risk : C.brand;
      const binG = el('g', {}, s);
      zoomable(binG, `${bx + bw / 2}px ${m.t + ih}px`, 'scale(1.08)');
      el('rect', { x: m.l + gw * i, y: m.t - 6, width: gw, height: ih + 8, fill: 'transparent' }, binG);
      const r = el('rect', { x: bx, y: m.t + ih - bh, width: bw, height: Math.max(1, bh), rx: 2,
        fill: col, 'fill-opacity': .9 }, binG);
      r.style.transformOrigin = `${bx + bw / 2}px ${m.t + ih}px`;
      r.style.animation = 'growBar .62s cubic-bezier(.4,0,.2,1) both';
      r.style.animationDelay = (i * .04) + 's';
      bindTip(r, `<b>${labels[i]}</b> 分段<br>${v} 人 · 占比 ${(v / total * 100).toFixed(1)}%`);
      // 相邻柱数值标签上下错开，既保留全部数据又避免"7574"粘连
      if (v > 0) {
        const stagger = (gw < 58 && i % 2 === 1) ? 14 : 0;
        text(binG, bx + bw / 2, m.t + ih - bh - 7 - stagger, String(v),
          { size: 12, anchor: 'middle', fill: C.ink, weight: 600 });
      }
      bindZoom(binG, [binG]);
      // X 轴按像素密度抽稀，只显示数字避免"20分30分"挤成一团
      const raw = String(labels[i]).replace('分', '');
      const xSkip = gw < 46 ? Math.ceil(46 / gw) : 1;
      if (i % xSkip === 0) {
        text(s, m.l + gw * i + gw / 2, m.t + ih + 17,
          gw < 46 ? raw : raw + '分', { size: 12, anchor: 'middle' });
      }
    });
    if (passIdx > -1) {
      const lx = m.l + gw * passIdx;
      el('line', { x1: lx, y1: m.t - 4, x2: lx, y2: m.t + ih, stroke: C.risk,
        'stroke-width': 1.3, 'stroke-dasharray': '4 3', opacity: .65 }, s);
      text(s, lx + 6, m.t - 9, '及格线 ' + pass, { size: 12, fill: C.risk, weight: 600 });
    }
  }

  /* ---------- 多半径饼图（南丁格尔玫瑰）：用于风险等级构成 ---------- */
  function rose(box, data) {
    const d = dims(box, 380, 260), w = d.w, h = d.h, s = svg(box, w, h);
    const cx = w / 2, cy = h / 2 + 6, R = Math.min(w - 110, h - 40) * .34;
    const total = data.reduce((a, x) => a + x.value, 0) || 1;
    const max = Math.max.apply(null, data.map(x => x.value)) || 1;
    const n = data.length;
    const colOf = nm => nm.indexOf('高') >= 0 ? C.risk : nm.indexOf('中') >= 0 ? C.warn : C.ok;
    [0.25, 0.5, 0.75, 1].forEach(f => {
      el('circle', { cx, cy, r: R * f, fill: 'none', stroke: C.grid, 'stroke-dasharray': '3 3' }, s);
    });
    data.forEach((x, i) => {
      const a0 = -Math.PI / 2 + i * 2 * Math.PI / n + 0.03;
      const a1 = -Math.PI / 2 + (i + 1) * 2 * Math.PI / n - 0.03;
      const r = Math.max(R * 0.10, R * Math.sqrt(x.value / max));
      const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      const large = (a1 - a0) > Math.PI ? 1 : 0;
      const wedge = el('path', {
        d: `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`,
        fill: colOf(x.name), 'fill-opacity': .9, stroke: '#fff', 'stroke-width': 1.6
      }, s);
      zoomable(wedge, `${cx}px ${cy}px`, 'scale(1.06)');
      bindTip(wedge, `<b>${x.name}</b><br>${x.value} 人 · 占比 ${(x.value / total * 100).toFixed(1)}%`);
      const am = (a0 + a1) / 2, lr = R + 26;
      const lx = cx + lr * Math.cos(am), ly = cy + lr * Math.sin(am);
      const anchor = Math.cos(am) > 0.3 ? 'start' : Math.cos(am) < -0.3 ? 'end' : 'middle';
      text(s, lx, ly - 4, x.name, { size: 12.5, anchor, fill: C.ink, weight: 600 });
      text(s, lx, ly + 12, `${(x.value / total * 100).toFixed(1)}%`, { size: 11.5, anchor, fill: READ });
    });
    const lbl = total >= 10000 ? (total / 10000).toFixed(1) + '万' : String(total);
    const rIn = Math.max(23, R * .36);
    el('circle', { cx, cy, r: rIn, fill: '#fff', stroke: C.grid }, s);
    text(s, cx, cy - 2, lbl, { size: lbl.length > 3 ? 14.5 : 18, anchor: 'middle', fill: C.ink, weight: 600 });
    text(s, cx, cy + 11, '名在校生', { size: 9, anchor: 'middle', fill: C.text });
  }

  /* ---------- 多序列雷达：两套数据的指标对照（0~1 归一） ---------- */
  function multiRadar(box, cfg) {
    const d = dims(box, 380, 260), w = d.w, h = d.h, s = svg(box, w, h);
    const cx = w / 2, cy = h / 2 + 8, R = Math.min(w - 96, h - 58) * .36;
    const axes = cfg.axes || [], series = cfg.series || [], n = axes.length;
    const pt = (i, ratio) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + R * ratio * Math.cos(a), cy + R * ratio * Math.sin(a)];
    };
    for (let ring = 1; ring <= 4; ring++) {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push(pt(i, ring / 4).join(','));
      el('polygon', { points: pts.join(' '), fill: ring === 4 ? C.soft : 'none', stroke: C.grid }, s);
    }
    for (let i = 0; i < n; i++) {
      const p = pt(i, 1);
      el('line', { x1: cx, y1: cy, x2: p[0], y2: p[1], stroke: C.grid }, s);
      const lp = pt(i, 1.26);
      text(s, lp[0], lp[1] + 4, axes[i], { size: 12.5, anchor: 'middle', fill: C.ink });
    }
    series.forEach(se => {
      const col = se.color || C.brand;
      const pts = se.values.map((v, i) => pt(i, Math.max(.04, v)).join(',')).join(' ');
      el('polygon', { points: pts, fill: col, 'fill-opacity': .14, stroke: col, 'stroke-width': 2 }, s);
      se.values.forEach((v, i) => {
        const p = pt(i, Math.max(.04, v));
        const dot = el('circle', { cx: p[0], cy: p[1], r: 3.4, fill: '#fff', stroke: col, 'stroke-width': 2 }, s);
        zoomable(dot, `${p[0]}px ${p[1]}px`, 'scale(1.8)');
        bindTip(dot, `<b>${se.name}</b><br>${axes[i]}：${(v * 100).toFixed(1)}%`);
      });
    });
    legend(s, 12, 20, series.map(se => ({ name: se.name, color: se.color || C.brand })));
  }

  global.Charts = { riskBars, stackBar, histogram, spark, line, bars, scatter, hbar, roc, heatmap, radar, rose, multiRadar, C };
})(window);
