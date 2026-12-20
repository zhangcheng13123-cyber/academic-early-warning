/* ============================================================
   interactions.js 指针精细化交互驱动
   职责：把指针位置换算为板块的缩放 / 3D 旋转 / 光斑坐标，
         通过 rAF 阻尼插值写入 CSS 变量，交给 CSS 合成层渲染。
   依赖：interactions.css
   约束：不使用阴影抬升；含表格的卡片仅放大、不倾斜；
         触屏跳过；prefers-reduced-motion 下仅停用 JS 倾斜，
         保留 CSS 的 hover 数字与边框反馈。
   ============================================================ */
(function () {
  'use strict';

  /* 含表格、指标小卡或图表的卡片完全静止：外框不倾斜、不缩放、不跟随光斑，
     避免鼠标在框内移动时外框晃动；指标小卡与图表内部另有"靠近放大"反馈，见 proximity()。 */
  function isStatic(el) {
    return el.classList.contains('card') && !!el.querySelector('.table-wrap, .metrics, .chart');
  }

  /* 触屏兼容由事件层的 pointerType === 'touch' 判定；
     此处不再用 (hover: hover) 媒体查询，避免部分内嵌浏览器误判而整体停用。 */
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  var SEL = '.card, .kpi, .metric, .hero-stat';

  /* 旋转与放大克制在小幅范围：保留跟随指针的立体感，又不影响读表与查看详情 */
  var MAX_TILT = { card: 1.4, kpi: 1.2, metric: 0.9, 'hero-stat': 1.0 };
  var LIFT = { card: 1.008, kpi: 1.012, metric: 1.0, 'hero-stat': 1.04 };
  var NEAR_DIST = 48;   // 指标小卡靠近感应距离（像素）
  var NEAR_MAX = 0.07;  // 指标小卡靠近最多再放大 7%
  var CHART_DIST = 70;  // 图表靠近感应距离（像素）
  var CHART_MAX = 0.06; // 图表内部靠近最多放大 6%
  var K = 0.17; // 阻尼系数：约 6 帧收敛，手感偏稳重

  var states = new Map();
  var chartStates = new Map();
  var raf = 0;
  var current = null;

  /* 详情弹窗打开或正在输入时暂停倾斜，避免阅读与录入被位移干扰 */
  function busy() {
    if (document.querySelector('.modal-mask.open')) return true;
    var a = document.activeElement;
    return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  function kindOf(el) {
    if (el.classList.contains('card')) return 'card';
    if (el.classList.contains('kpi')) return 'kpi';
    if (el.classList.contains('metric')) return 'metric';
    return 'hero-stat';
  }

  function stateOf(el) {
    var s = states.get(el);
    if (!s) {
      var kind = kindOf(el);
      s = {
        rx: 0, ry: 0, sc: 1, gl: 0, z: 1,        // 当前渲染值
        tx: 0, ty: 0, ts: 1, tg: 0, tz: 1,       // 目标值
        mx: 50, my: 50,
        kind: kind,
        maxTilt: MAX_TILT[kind]
      };
      states.set(el, s);
      el.classList.add('tilt-target');
    }
    return s;
  }

  function wake() { if (!raf) raf = requestAnimationFrame(step); }

  function step() {
    var more = false;
    states.forEach(function (s, el) {
      s.rx += (s.tx - s.rx) * K;
      s.ry += (s.ty - s.ry) * K;
      s.sc += (s.ts - s.sc) * K;
      s.gl += (s.tg - s.gl) * K;
      s.z += (s.tz - s.z) * K;

      if (Math.abs(s.tx - s.rx) > 0.012 || Math.abs(s.ty - s.ry) > 0.012 ||
          Math.abs(s.ts - s.sc) > 0.0008 || Math.abs(s.tg - s.gl) > 0.004 ||
          Math.abs(s.tz - s.z) > 0.0006) {
        more = true;
      } else {
        s.rx = s.tx; s.ry = s.ty; s.sc = s.ts; s.gl = s.tg; s.z = s.tz;
      }

      el.style.setProperty('--rx', s.rx.toFixed(2) + 'deg');
      el.style.setProperty('--ry', s.ry.toFixed(2) + 'deg');
      el.style.setProperty('--sc', s.sc.toFixed(4));
      el.style.setProperty('--gl', s.gl.toFixed(3));
      el.style.setProperty('--mz', s.z.toFixed(4));
      el.style.setProperty('--mx', s.mx.toFixed(1) + '%');
      el.style.setProperty('--my', s.my.toFixed(1) + '%');
    });
    chartStates.forEach(function (s, el) {
      s.z += (s.tz - s.z) * K;
      if (Math.abs(s.tz - s.z) > 0.0006) more = true;
      else s.z = s.tz;
      el.style.setProperty('--cz', s.z.toFixed(4));
    });
    raf = more ? requestAnimationFrame(step) : 0;
  }

  function relax(el) {
    var s = states.get(el);
    if (!s) return;
    s.tx = 0; s.ty = 0; s.ts = 1; s.tg = 0; s.tz = 1; s.mx = 50; s.my = 50;
    wake();
  }

  function relaxAll() {
    states.forEach(function (s, el) { relax(el); });
    chartStates.forEach(function (s) { s.tz = 1; });
    wake();
    current = null;
  }

  /* 指标小卡"靠近即放大"：按指针到小卡矩形的最短距离计算目标倍率，
     由 rAF 阻尼插值写入 --mz，外框静止而内部小卡随靠近平滑放大。 */
  function proximity(e) {
    var list = document.querySelectorAll('.metrics .metric');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!el.offsetParent) continue; // 不可见视图不参与
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      var dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
      var dy = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      var d = Math.sqrt(dx * dx + dy * dy);
      var near = d < NEAR_DIST ? Math.pow(1 - d / NEAR_DIST, 1.6) : 0;
      stateOf(el).tz = 1 + NEAR_MAX * near;
    }
    /* 图表内部靠近放大：外框保持静止，仅让 .chart svg 随距离平滑放大，
       覆盖新加入的 OULAD 玫瑰图、雷达图、条形图及原有全部图表。 */
    var charts = document.querySelectorAll('.chart');
    for (var j = 0; j < charts.length; j++) {
      var ch = charts[j];
      if (!ch.offsetParent) continue;
      var cr = ch.getBoundingClientRect();
      if (!cr.width || !cr.height) continue;
      var cdx = e.clientX < cr.left ? cr.left - e.clientX : e.clientX > cr.right ? e.clientX - cr.right : 0;
      var cdy = e.clientY < cr.top ? cr.top - e.clientY : e.clientY > cr.bottom ? e.clientY - cr.bottom : 0;
      var cd = Math.sqrt(cdx * cdx + cdy * cdy);
      var cnear = cd < CHART_DIST ? Math.pow(1 - cd / CHART_DIST, 1.6) : 0;
      var cs = chartStates.get(ch);
      if (!cs) { cs = { z: 1, tz: 1 }; chartStates.set(ch, cs); }
      cs.tz = 1 + CHART_MAX * cnear;
    }
    wake();
  }

  function scan() {
    document.querySelectorAll(SEL + ':not(.tilt-target)').forEach(function (el) {
      // 详情弹窗内的卡片不参与倾斜，避免影响表单与图表阅读
      if (el.closest('.modal-mask')) return;
      if (isStatic(el)) { el.classList.add('tilt-still'); return; }
      stateOf(el);
    });
  }

  /* 打标始终执行：reduced-motion 下仍保留 CSS 的 hover 数字与边框反馈 */
  document.addEventListener('DOMContentLoaded', scan);
  if (document.readyState !== 'loading') scan();
  var mo = new MutationObserver(function () { scan(); });
  mo.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('tilt-pause', relaxAll);

  /* reduced-motion 下停用 JS 倾斜与缩放，保留静态 hover 反馈 */
  if (reduce) return;

  document.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    if (busy()) {
      if (current) { relax(current); current = null; }
      return;
    }
    var el = e.target.closest ? e.target.closest(SEL) : null;
    if (el && (el.closest('.modal-mask') || isStatic(el))) el = null;

    if (el !== current) {
      if (current) relax(current);
      current = el;
      if (el) {
        var entering = stateOf(el);
        entering.ts = LIFT[entering.kind];
        entering.tg = 1;
      }
    }
    proximity(e);
    if (!el) return;

    var s = stateOf(el);
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    var py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    var nx = px * 2 - 1;
    var ny = py * 2 - 1;

    /* 与主流 tilt 手感一致：指针所在一侧向后退，形成按压透视 */
    s.tx = -ny * s.maxTilt;
    s.ty = nx * s.maxTilt;
    s.mx = px * 100;
    s.my = py * 100;
    wake();
  }, { passive: true });

  /* 指针离开窗口时全部回位，避免指标小卡停在放大状态 */
  document.documentElement.addEventListener('mouseleave', function () {
    if (current) current = null;
    relaxAll();
  });

  /* 点击瞬间收回缩放，给出轻微的按压反馈；随后 pointermove 会恢复 */
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch' || busy()) return;
    var el = e.target.closest ? e.target.closest(SEL) : null;
    if (!el || el.closest('.modal-mask') || isStatic(el)) return;
    stateOf(el).ts = 1;
    wake();
  }, { passive: true });
})();
