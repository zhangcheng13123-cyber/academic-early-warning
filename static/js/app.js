/* ============================================================
   app.js 应用逻辑 v2
   导航栈 / 面包屑返回 / 按钮反馈 / 骨架与空态 / toast / ESC
   ============================================================ */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

  const S = {
    view: 'dashboard',
    stack: [],
    page: 1, kw: '', risk: '', cls: '',
    sortKey: 'prob', sortDesc: true,
    metrics: null, classes: [],
    detailOpen: false,
  };

  const ICON = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    students: '<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c0-3.3 3-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/>',
    model: '<path d="M4 19V9M10 19V5M16 19v-7M22 19V3"/><path d="M2 19h20"/>',
    logs: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
  };
  function icon(name) { return `<svg class="icon icon-sm" viewBox="0 0 24 24">${ICON[name] || ''}</svg>`; }

  /* ---------- 反馈 ---------- */
  let toastTimer;
  function toast(msg) {
    $('#toastMsg').textContent = msg;
    $('#toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2600);
  }
  let loadingN = 0;
  function loading(on, text) {
    loadingN = Math.max(0, loadingN + (on ? 1 : -1));
    $('#loadingText').textContent = text || '正在加载数据…';
    $('#loading').classList.toggle('open', loadingN > 0);
  }
  async function api(path) {
    // 仅在请求超过 220ms 时才显示遮罩，避免本地快速响应造成的整页闪白
    let shown = false;
    const timer = setTimeout(() => { shown = true; loading(true); }, 220);
    try {
      const r = await fetch(path, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || ('HTTP ' + r.status));
      return d;
    } finally {
      clearTimeout(timer);
      if (shown) loading(false);
    }
  }

  function countUp(node, target, dec) {
    const dur = 720, t0 = performance.now();
    (function step(now) {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      const v = target * e;
      node.textContent = dec ? v.toFixed(dec) : Math.round(v).toLocaleString();
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  }

  const TITLE = { dashboard: '总览驾驶舱', students: '学生风险名单', model: '模型评估', logs: '系统日志' };
  const GROUP = { dashboard: '工作台', students: '工作台', model: '分析', logs: '分析' };
  const GROUP_HOME = { '工作台': 'dashboard', '分析': 'model' };

  /* ---------- 侧栏：桌面折叠 rail / 窄屏抽屉 ---------- */
  function drawerOpen() { return $('#sidebar').classList.contains('mobile-open'); }
  function setDrawer(open) {
    $('#sidebar').classList.toggle('mobile-open', open);
    $('#sideScrim').classList.toggle('show', open);
  }
  function closeDrawer() { if (drawerOpen()) setDrawer(false); }

  /* ---------- 通知面板 ---------- */
  const N = { open: false, built: false };
  function setNotif(open) {
    const pop = $('#notifPop');
    if (!pop) return;
    N.open = open;
    pop.classList.toggle('open', open);
    $('#btnNotif').classList.toggle('active', open);
    if (open) buildNotif();
  }
  async function buildNotif() {
    if (N.built) return;
    const list = $('#notifList');
    list.innerHTML = '<div class="notif-empty">正在读取…</div>';
    try {
      const [k, lg] = await Promise.all([api('/api/kpi'), api('/api/logs')]);
      const items = [
        { tone: 'risk', view: 'students', title: '高风险 ' + k.high_risk + ' 人待跟进',
          desc: '按挂科概率降序排列，可直接进入名单处理' },
        { tone: 'warn', view: 'students', title: '中风险 ' + k.medium_risk + ' 人需关注',
          desc: '建议本周内完成一次学业谈话并记录' },
        { tone: 'info', view: 'model', title: '模型 ' + k.model_version + ' 已入库',
          desc: '测试集 R² ' + k.test_r2.toFixed(3) + ' · ROC-AUC ' + k.test_auc.toFixed(3) },
      ];
      (lg.data || []).slice(0, 3).forEach(l => items.push({
        tone: 'gray', view: 'logs',
        title: l.action + ' · ' + String(l.ts).slice(5, 16).replace('T', ' '),
        desc: l.detail,
      }));
      list.innerHTML = items.map(it =>
        '<div class="notif-item" data-view="' + it.view + '">' +
          '<span class="ni-dot ' + it.tone + '"></span>' +
          '<div class="ni-body"><div class="ni-title">' + it.title + '</div>' +
          '<div class="ni-desc">' + it.desc + '</div></div>' +
        '</div>').join('');
      Array.from(list.querySelectorAll('.notif-item')).forEach(el => {
        el.onclick = () => { setNotif(false); go(el.dataset.view, TITLE[el.dataset.view]); };
      });
      N.built = true;
    } catch (e) {
      list.innerHTML = '<div class="notif-empty">通知读取失败，请稍后重试</div>';
    }
  }

  /* ---------- 面包屑：站点 / 分组 / 当前页（三段均为真实链接，href 指向对应视图） ---------- */
  function updateCrumb(view, title) {
    const grp = GROUP[view] || '';
    const grpView = GROUP_HOME[grp] || 'dashboard';
    const nowText = title || TITLE[view] || '';
    const grpEl = $('#crumbGroup');
    grpEl.textContent = grp;
    grpEl.setAttribute('href', '#' + grpView);
    grpEl.setAttribute('title', '前往' + TITLE[grpView]);
    const nowEl = $('#crumbNow');
    nowEl.textContent = nowText;
    nowEl.setAttribute('href', '#' + view);
    nowEl.setAttribute('title', '当前页面：' + nowText + '（点击刷新本页数据）');
    nowEl.setAttribute('aria-current', 'page');
    const home = $('#crumbHome');
    home.setAttribute('href', '#dashboard');
    home.setAttribute('title', view === 'dashboard' ? '当前：总览驾驶舱' : '返回总览驾驶舱');
  }

  /* ---------- 导航：带返回栈 ---------- */
  function go(view, title, push) {
    if (push !== false && S.view !== view) S.stack.push(S.view);
    S.view = view;
    $$('.view').forEach(v => v.classList.remove('active'));
    $('#view-' + view).classList.add('active');
    $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
    updateCrumb(view, title);
    try { history.replaceState(null, '', '#' + view); } catch (e) { /* 特殊环境下忽略 */ }
    closeDrawer();
    setNotif(false);
    if (view === 'dashboard') loadDashboard();
    if (view === 'students') loadStudents();
    if (view === 'model') loadModel();
    if (view === 'logs') loadLogs();
  }
  function back() {
    const prev = S.stack.pop();
    go(prev || 'dashboard', prev === 'students' ? '学生风险名单' :
       prev === 'model' ? '模型评估' : prev === 'logs' ? '系统日志' : '总览驾驶舱', false);
  }
  function skeleton(box, rows) {
    box.innerHTML = Array.from({ length: rows || 3 }, () =>
      '<div class="skeleton sk-line" style="width:' + (60 + Math.random() * 35) + '%"></div>').join('');
  }

  /* ---------- 总览 ---------- */
  async function loadDashboard() {
    skeleton($('#chartClass'), 5);
    try {
      const [k, cls, risk, trend, sc] = await Promise.all([
        api('/api/kpi'), api('/api/class-compare'), api('/api/risk-distribution'),
        api('/api/trend'), api('/api/score-distribution'),
      ]);

      $('#heroR2').textContent = (k.test_r2 * 100).toFixed(1) + '%';
      $('#heroAuc').textContent = (k.test_auc * 100).toFixed(1) + '%';
      $('#heroVer').textContent = k.model_version;
      $('#modelVersion').textContent = k.model_version;
      countUp($('#kpiTotal'), k.total_students);
      countUp($('#kpiHigh'), k.high_risk);
      countUp($('#kpiMid'), k.medium_risk);
      countUp($('#kpiAvg'), k.avg_score, 1);
      $('#kpiHighPct').textContent = (k.high_risk / k.total_students * 100).toFixed(1) + '% 占比';
      $('#kpiMidPct').textContent = (k.medium_risk / k.total_students * 100).toFixed(1) + '% 占比';
      $('#navBadge').textContent = k.high_risk;

      // sparkline：由班级均分驱动的迷你趋势
      const means = cls.data.map(d => d.avg_score);
      Charts.spark($('#sparkAvg'), means, Charts.C.cyan);
      Charts.spark($('#sparkTotal'), cls.data.map(d => d.total), Charts.C.brand);
      Charts.spark($('#sparkHigh'), cls.data.map(d => d.fail_count), Charts.C.risk);
      Charts.spark($('#sparkMid'), cls.data.map(d => d.total - d.fail_count), Charts.C.amber);

      Charts.bars($('#chartClass'), {
        labels: cls.data.map(d => d.class_name.replace(/^20\d\d级/, '').replace('级', '')),
        series: [
          { name: '平均分', data: cls.data.map(d => d.avg_score), color: Charts.C.brand },
          { name: '挂科人数', data: cls.data.map(d => d.fail_count), color: Charts.C.risk },
        ],
      });

      Charts.stackBar($('#chartRisk'), risk.data.map(d => ({ name: d.level, value: d.cnt })));

      const wm = {};
      trend.data.forEach(d => {
        (wm[d.week] = wm[d.week] || []).push(d);
      });
      const weeks = Object.keys(wm).sort((a, b) => a - b).map(w => {
        const rows = wm[w];
        return {
          w: +w,
          quiz: rows.reduce((s, r) => s + r.avg_quiz, 0) / rows.length,
          hw: rows.reduce((s, r) => s + r.avg_hw, 0) / rows.length,
        };
      });
      Charts.line($('#chartTrend'), {
        labels: weeks.map(x => '第' + x.w + '周'),
        series: [
          { name: '测验均分', data: weeks.map(x => +x.quiz.toFixed(1)), color: Charts.C.brand },
          { name: '作业均分', data: weeks.map(x => +x.hw.toFixed(1)), color: Charts.C.amber },
        ],
      });

      Charts.histogram($('#chartScore'), {
        labels: sc.data.map(d => d.bin + '分'),
        values: sc.data.map(d => d.cnt),
        pass: 60,
      });

      // 高风险速览
      const top = await api('/api/students?page=1&risk=' + encodeURIComponent('高风险'));
      $('#quickRisk').innerHTML = top.data.length ? (
        '<div class="table-wrap" style="max-height:none"><table class="data"><thead><tr>' +
        '<th>学号</th><th>姓名</th><th>班级</th><th class="num">预测分</th><th class="num">挂科概率</th><th class="ctr">等级</th>' +
        '</tr></thead><tbody>' + top.data.slice(0, 8).map(s => quickRow(s)).join('') + '</tbody></table></div>'
      ) : emptyBox('暂无高风险学生', '当前筛选条件下没有需要预警的学生。');
      bindQuick();
    } catch (e) {
      errorBox($('#view-dashboard'), e, loadDashboard);
    }
  }

  function quickRow(s) {
    return `<tr data-id="${s.id}">
      <td class="mono">${s.student_no}</td><td>${s.name}</td><td>${s.class_name}</td>
      <td class="num">${s.pred_score}</td>
      <td class="num"><span class="pbar"><i style="width:${Math.round(s.fail_prob*100)}%;background:${Charts.C.risk}"></i></span>${(s.fail_prob*100).toFixed(1)}%</td>
      <td class="ctr"><span class="badge high">高风险</span></td></tr>`;
  }
  function bindQuick() {
    $$('#quickRisk tr[data-id]').forEach(tr => tr.addEventListener('click', () => openDetail(tr.dataset.id)));
  }
  function emptyBox(title, desc) {
    return `<div class="empty"><svg class="icon" viewBox="0 0 24 24"><path d="M3 7h18v12H3z"/><path d="M3 7l2-3h14l2 3"/></svg>
      <h4>${title}</h4><p>${desc}</p></div>`;
  }
  function errorBox(view, e, retry) {
    view.insertAdjacentHTML('afterbegin',
      `<div class="err-banner" id="errBar"><svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>
       <span>数据加载失败：${e.message}</span><button class="btn" id="errRetry">重试</button></div>`);
    $('#errRetry').onclick = () => { $('#errBar')?.remove(); retry(); };
  }

  /* ---------- 学生名单 ---------- */
  async function loadStudents() {
    skeleton($('#stuBody'), 6);
    try {
      const params = new URLSearchParams({ page: S.page, kw: S.kw, risk: S.risk, cls: S.cls });
      const r = await api('/api/students?' + params);
      $('#stuCount').textContent = r.total;
      $('#pageInfo').textContent = `第 ${r.page} / ${r.pages || 1} 页`;
      $('#pgPrev').disabled = r.page <= 1;
      $('#pgNext').disabled = r.page >= r.pages;

      if (!r.data.length) {
        $('#stuBody').innerHTML = `<tr><td colspan="8">${emptyBox('没有匹配的学生', '请调整筛选条件后重试。')}</td></tr>`;
        $('#pgNums').innerHTML = '';
        return;
      }
      $('#stuBody').innerHTML = r.data.map(s => {
        const isH = s.risk_level === '高风险', isM = s.risk_level === '中风险';
        const cls = isH ? 'high' : isM ? 'mid' : 'low';
        const col = isH ? Charts.C.risk : isM ? Charts.C.warn : Charts.C.ok;
        return `<tr class="${isH ? 'row-high' : isM ? 'row-mid' : ''}" data-id="${s.id}">
          <td class="mono">${s.student_no}</td><td>${s.name}</td><td>${s.class_name}</td>
          <td class="num">${s.final_score}</td><td class="num">${s.pred_score}</td>
          <td class="num"><span class="pbar"><i style="width:${Math.round(s.fail_prob*100)}%;background:${col}"></i></span>${(s.fail_prob*100).toFixed(1)}%</td>
          <td class="ctr"><span class="badge ${cls}">${s.risk_level}</span></td>
          <td class="ctr">${icon('students')}</td></tr>`;
      }).join('');
      $$('#stuBody tr[data-id]').forEach(tr => tr.addEventListener('click', () => openDetail(tr.dataset.id)));
      renderPager(r.pages, r.page);
    } catch (e) { errorBox($('#view-students'), e, loadStudents); }
  }

  function renderPager(pages, cur) {
    const list = [];
    for (let p = 1; p <= (pages || 0); p++) {
      if (p === 1 || p === pages || Math.abs(p - cur) <= 1) list.push(p);
      else if (list[list.length - 1] !== '…') list.push('…');
    }
    $('#pgNums').innerHTML = list.map(p => p === '…'
      ? '<span class="muted">…</span>'
      : `<button class="pg ${p === cur ? 'cur' : ''}" data-p="${p}">${p}</button>`).join('');
    $$('#pgNums button').forEach(b => b.onclick = () => { S.page = +b.dataset.p; loadStudents(); });
  }

  /* ---------- 详情 ---------- */
  async function openDetail(id) {
    try {
      const d = await api('/api/student-detail?id=' + id), s = d.student;
      const p = s.fail_prob || 0, cls = p >= .65 ? 'high' : p >= .35 ? 'mid' : 'low';
      $('#dName').textContent = s.name;
      $('#dNo').textContent = s.student_no;
      $('#dBadge').innerHTML = `<span class="badge ${cls}">${s.risk_level || '—'}</span>`;
      const items = [
        ['班级', s.class_name], ['性别', s.gender], ['真实期末分', s.final_score],
        ['模型预测分', s.pred_score != null ? s.pred_score.toFixed(1) : '—'],
        ['挂科概率', (p * 100).toFixed(1) + '%'], ['前序课成绩', s.prev_score],
        ['模型版本', s.model_version || '—'], ['数据量', d.weeks.length + ' 周'],
      ];
      $('#dFacts').innerHTML = items.map(x => `<div><div class="fact-k">${x[0]}</div><div class="fact-v">${x[1]}</div></div>`).join('');

      Charts.line($('#dTrend'), {
        labels: d.weeks.map(w => '第' + w.week + '周'),
        series: [
          { name: '作业均分', data: d.weeks.map(w => w.homework_avg), color: Charts.C.brand },
          { name: '测验均分', data: d.weeks.map(w => w.quiz_avg), color: Charts.C.amber },
          { name: '出勤率(%)', data: d.weeks.map(w => w.attendance != null ? +(w.attendance*100).toFixed(0) : null), color: Charts.C.ok },
        ],
      });
      Charts.radar($('#dRadar'), [
        d.weeks.reduce((a,w)=>a+(w.homework_rate||0),0)/d.weeks.length*100,
        d.weeks.reduce((a,w)=>a+(w.homework_avg||0),0)/d.weeks.length,
        d.weeks.reduce((a,w)=>a+(w.quiz_avg||0),0)/d.weeks.length,
        d.weeks.reduce((a,w)=>a+(w.attendance||0),0)/d.weeks.length*100,
        Math.min(100, d.weeks.reduce((a,w)=>a+(w.study_hours||0),0)/d.weeks.length*10),
        s.prev_score,
      ], ['作业完成','作业均分','测验均分','出勤率','学习时长','前序课'], d.class_avg);
      const plain = {
        '前序课成绩': '以前课程基础越薄弱，越容易跟不上后续内容',
        '出勤率': '缺课越多，学习过程越容易脱节',
        '作业均分': '作业得分越低，说明知识掌握越不扎实',
        '作业完成率': '作业缺交越多，平时练习投入越不足',
        '测验均分': '每周小测得分偏低，说明阶段知识掌握不牢',
        '周均学习时长': '课外学习时间偏少，复习与练习不够',
        '提问次数': '主动提问偏少，遇到问题可能没有及时暴露',
      };
      const avgOf = (key, scale) => {
        const vs = d.weeks.map(w => w[key]).filter(v => v != null);
        return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length * (scale || 1) : null;
      };
      const own = {
        '作业完成率': avgOf('homework_rate', 100), '作业均分': avgOf('homework_avg', 1),
        '测验均分': avgOf('quiz_avg', 1), '出勤率': avgOf('attendance', 100),
        '周均学习时长': avgOf('study_hours', 1), '提问次数': avgOf('questions', 1),
        '前序课成绩': s.prev_score,
      };
      const clsAvg = {
        '作业完成率': d.class_avg[0], '作业均分': d.class_avg[1], '测验均分': d.class_avg[2],
        '出勤率': d.class_avg[3],
        '周均学习时长': d.class_avg[4] != null ? d.class_avg[4] / 10 : null,
        '前序课成绩': d.class_avg[5], '提问次数': null,
      };
      const fmtVal = (name, v) => {
        if (v == null || !isFinite(v)) return '—';
        if (name === '前序课成绩' || name === '作业均分' || name === '测验均分') return v.toFixed(1) + ' 分';
        if (name === '出勤率' || name === '作业完成率') return v.toFixed(0) + '%';
        if (name === '周均学习时长') return v.toFixed(1) + ' 小时';
        if (name === '提问次数') return v.toFixed(1) + ' 次';
        return v.toFixed(1);
      };
      const topPct = Math.round(d.top_features.reduce((a, f) => a + f.value, 0) * 100);
      $('#dReasons').innerHTML = d.top_features.map((f, i) => {
        const pct = Math.round(f.value * 100);
        const why = plain[f.name] || '该项与风险高低关系密切';
        const cmp = own[f.name] != null
          ? `本人 ${fmtVal(f.name, own[f.name])}` + (clsAvg[f.name] != null ? ` · 班级平均 ${fmtVal(f.name, clsAvg[f.name])}` : '')
          : '';
        return `<div class="reason"><span class="n">${i+1}</span>
          <div class="reason-main">
            <div class="reason-head"><strong>${f.name}</strong><span class="reason-cmp">${cmp}</span></div>
            <div class="reason-why">${why}</div>
          </div>
          <span class="reason-pct">权重 ${pct}%</span></div>`;
      }).join('') +
        `<div class="reason-note">以上三项是模型整体判断时最看重的因素，排序对全校学生相同；百分比表示各项权重，三项合计约 ${topPct}%，其余因素合计约 ${100 - topPct}%。每项右侧给出该生本人与班级平均的对比，便于判断是否明显偏弱。</div>`;

      S.detailOpen = true;
      $('#detailMask').classList.add('open');
      document.dispatchEvent(new CustomEvent('tilt-pause'));
    } catch (e) { toast('详情加载失败：' + e.message); }
  }
  function closeDetail() { S.detailOpen = false; $('#detailMask').classList.remove('open'); }

  /* ---------- 模型评估 ---------- */
  async function loadModel() {
    try {
      if (!S.metrics) S.metrics = await api('/api/metrics');
      const m = S.metrics;
      const br = m.regression[m.best_regression], bc = m.classification[m.best_classification];
      const pct = v => (v * 100).toFixed(1) + '%';
      $('#modelMeta').textContent = `${m.version} · 更新于 ${m.trained_at.replace('T',' ')} · 共 ${m.n_samples} 名学生（${m.n_train} 人用于学习，${m.n_test} 人用于检验）`;
      const metricCards = arr => arr.map(x =>
        `<div class="metric"><div class="metric-k">${x.k}</div><div class="metric-v">${x.v}</div><div class="metric-s">${x.s}</div></div>`).join('');
      $('#regMetrics').innerHTML = metricCards([
        { k: '预测平均分差', v: br.MAE.toFixed(1) + ' 分', s: '越接近 0 越准' },
        { k: '明显偏差', v: br.RMSE.toFixed(1) + ' 分', s: '大误差的量级' },
        { k: '成绩吻合度', v: pct(br.R2), s: '越接近 100% 越好' },
      ]);
      $('#clfMetrics').innerHTML = metricCards([
        { k: '整体准确率', v: pct(bc.Accuracy), s: '多数判断正确' },
        { k: '预警可信度', v: pct(bc.Precision), s: '预警较可靠' },
        { k: '风险发现率', v: pct(bc.Recall), s: '仍有部分漏判' },
        { k: '综合表现', v: pct(bc.F1), s: '准确全面兼顾' },
        { k: '风险排序能力', v: pct(bc.ROC_AUC), s: '高风险更靠前' },
      ]);
      $('#cvInfo').innerHTML =
        '<div>说明：线性回归按各项因素加权估算分数，随机森林由多棵判断树综合估算，逻辑分类按概率判断是否挂科；随机森林分别用于两项任务，因此出现两次。</div>' +
        `<div style="margin-top:4px">换不同批学生反复检验：成绩吻合度平均 ${pct(m.cv_r2.mean)}，上下波动约 ${(m.cv_r2.std * 100).toFixed(1)}%。</div>`;
      const rows = [];
      const name = { Ridge: '线性回归', RandomForest: '随机森林', LogisticRegression: '逻辑分类' };
      Object.keys(m.regression).forEach(k => rows.push([name[k] || k, '预测期末成绩',
        `平均差 ${m.regression[k].MAE.toFixed(1)} 分 · 成绩吻合度 ${pct(m.regression[k].R2)}`]));
      Object.keys(m.classification).forEach(k => rows.push([name[k] || k, '判断是否会挂科',
        `预警可信度 ${pct(m.classification[k].Precision)} · 风险排序能力 ${pct(m.classification[k].ROC_AUC)}`]));
      $('#cmpTable').innerHTML = '<thead><tr><th>方法</th><th>用来做什么</th><th>效果如何</th></tr></thead><tbody>' +
        rows.map(r => `<tr><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('') + '</tbody>';

      Charts.roc($('#chartRoc'), m.roc_curve, bc.ROC_AUC);
      Charts.hbar($('#chartImp'), m.feature_importance.slice().sort((a,b)=>b.value-a.value));
      Charts.heatmap($('#chartCm'), m.confusion_matrix);
      Charts.scatter($('#chartScatter'), { points: m.test_scatter });
    } catch (e) { errorBox($('#view-model'), e, loadModel); }
  }

  /* ---------- 日志 ---------- */
  async function loadLogs() {
    try {
      const d = await api('/api/logs');
      $('#logList').innerHTML = d.data.map(l =>
        `<li><time>${l.ts}</time><span class="act">${l.action}</span><span>${l.detail || ''}</span></li>`).join('');
    } catch (e) { errorBox($('#view-logs'), e, loadLogs); }
  }

  /* ---------- 按钮反馈 ---------- */
  function busy(btn, on, text) {
    if (on) {
      btn.dataset.orig = btn.innerHTML;
      btn.classList.add('is-loading'); btn.disabled = true;
      btn.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M20 6v5h-5"/><path d="M4 18v-5h5"/></svg> ' + text;
    } else {
      btn.classList.remove('is-loading'); btn.disabled = false;
      if (btn.dataset.orig) btn.innerHTML = btn.dataset.orig;
    }
  }
  function done(btn, text) {
    btn.classList.add('is-done'); btn.textContent = text;
    setTimeout(() => { btn.classList.remove('is-done'); if (btn.dataset.orig) btn.innerHTML = btn.dataset.orig; }, 1800);
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $$('.nav-item').forEach(n => n.onclick = () => go(n.dataset.view, n.dataset.title));
    $$('[data-go]').forEach(n => n.onclick = () => go(n.dataset.go,
      n.dataset.go === 'dashboard' ? '总览驾驶舱' : n.dataset.go === 'students' ? '学生风险名单' : '模型评估'));
    $('#btnToggle').onclick = () => {
      if (innerWidth <= 900) setDrawer(!drawerOpen());
      else $('#sidebar').classList.toggle('collapsed');
    };
    $('#sideClose').onclick = () => setDrawer(false);
    $('#sideScrim').onclick = () => setDrawer(false);

    $('#crumbHome').onclick = e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (S.view === 'dashboard') { toast('已在总览驾驶舱'); return; }
      go('dashboard', TITLE.dashboard);
    };
    $('#crumbGroup').onclick = e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const target = GROUP_HOME[GROUP[S.view]] || 'dashboard';
      if (S.view === target) { toast('已在' + TITLE[target]); return; }
      go(target, TITLE[target]);
    };
    $('#crumbNow').onclick = e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go(S.view, TITLE[S.view], false);
      toast('已刷新' + TITLE[S.view]);
    };
    addEventListener('hashchange', () => {
      const v = location.hash.replace(/^#/, '');
      if (TITLE[v] && v !== S.view) go(v, TITLE[v]);
    });
    $('#sideHome').onclick = () => {
      if (S.view === 'dashboard') { toast('已在总览驾驶舱'); return; }
      go('dashboard', TITLE.dashboard);
    };

    $('#btnNotif').onclick = e => { e.stopPropagation(); setNotif(!N.open); };
    $('#notifRead').onclick = e => {
      e.stopPropagation();
      const pip = $('#notifPip');
      if (pip) pip.style.display = 'none';
      toast('通知已全部标为已读');
    };
    document.addEventListener('click', e => {
      if (N.open && !e.target.closest('#notif')) setNotif(false);
    });

    $('#btnFilter').onclick = () => {
      S.kw = $('#fKw').value.trim(); S.risk = $('#fRisk').value; S.cls = $('#fClass').value;
      S.page = 1; loadStudents(); toast('筛选条件已应用');
    };
    $('#btnClear').onclick = () => {
      $('#fKw').value = ''; $('#fRisk').value = ''; $('#fClass').value = '';
      S.kw = S.risk = S.cls = ''; S.page = 1; loadStudents(); toast('筛选已清除');
    };
    $('#fKw').onkeydown = e => { if (e.key === 'Enter') $('#btnFilter').click(); };
    $('#pgPrev').onclick = () => { if (S.page > 1) { S.page--; loadStudents(); } };
    $('#pgNext').onclick = () => { S.page++; loadStudents(); };

    $('#dClose').onclick = closeDetail;
    $('#dBack').onclick = closeDetail;
    $('#detailMask').onclick = e => { if (e.target.id === 'detailMask') closeDetail(); };
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (S.detailOpen) closeDetail();
        else if (N.open) setNotif(false);
        else if (drawerOpen()) setDrawer(false);
        else if (S.view !== 'dashboard') back();
      }
    });
    // 尺寸变化时重绘图表：viewBox 依赖容器像素，需按新宽度重建以保证字号与占满
    let rzTimer = null, lastW = innerWidth;
    addEventListener('resize', () => {
      if (innerWidth > 900) closeDrawer();
      if (Math.abs(innerWidth - lastW) < 2) return;
      lastW = innerWidth;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => {
        if (S.detailOpen) return; // 弹窗打开时不动背景
        if (S.view === 'dashboard') loadDashboard();
        else if (S.view === 'model') loadModel();
        else if (S.view === 'students') loadStudents();
      }, 220);
    });

    $('#btnRetrain').onclick = async () => {
      const btn = $('#btnRetrain');
      if (!confirm('重新训练将覆盖现有模型与预测结果，确认继续？')) return;
      busy(btn, true, '训练中…');
      try {
        const r = await api('/api/retrain');
        S.metrics = null; done(btn, '训练完成');
        toast(`模型 ${r.version} 训练完成，R² = ${r.r2}`);
        go('dashboard', '总览驾驶舱', false);
      } catch (e) { toast('训练失败：' + e.message); busy(btn, false); }
    };

    $('#btnExport').onclick = async () => {
      const btn = $('#btnExport'); busy(btn, true, '导出中…');
      try {
        const r = await api('/api/export');
        done(btn, '已导出'); toast(`已导出 ${r.count} 条记录`);
      } catch (e) { toast('导出失败：' + e.message); busy(btn, false); }
    };

    $('#topSearch').onkeydown = e => {
      if (e.key !== 'Enter') return;
      S.kw = $('#topSearch').value.trim();
      $('#fKw').value = S.kw;
      S.risk = ''; S.cls = ''; S.page = 1;
      $('#fRisk').value = ''; $('#fClass').value = '';
      go('students', '学生风险名单');
      toast(S.kw ? '已搜索：' + S.kw : '已显示全部学生');
    };

    $$('th[data-sort]').forEach(th => th.onclick = () => {
      const k = th.dataset.sort;
      S.sortDesc = S.sortKey === k ? !S.sortDesc : true; S.sortKey = k;
      $$('th[data-sort]').forEach(h => h.classList.remove('sorted'));
      th.classList.add('sorted');
      th.querySelector('.sort').textContent = S.sortDesc ? '↓' : '↑';
      toast('当前页已按' + (k === 'prob' ? '挂科概率' : k === 'pred' ? '预测分' : '真实分') + '排序');
    });
  }

  /* ---------- 深链接：?view=students&id=5 直接进入指定视图 ---------- */
  function parseDeepLink() {
    const q = new URLSearchParams(location.search);
    const hv = location.hash.replace(/^#/, '');
    const v = q.get('view') || (TITLE[hv] ? hv : '');
    const id = q.get('id');
    const view = id ? 'students'
      : (['dashboard', 'students', 'model', 'logs'].indexOf(v) >= 0 ? v : 'dashboard');
    return { view: view, id: id, risk: q.get('risk') || '' };
  }

  async function init() {
    bind();
    // 初始化排序指示器，与 S.sortKey 保持一致
    const initSort = document.querySelector(`th[data-sort="${S.sortKey}"]`);
    if (initSort) {
      initSort.classList.add('sorted');
      initSort.querySelector('.sort').textContent = S.sortDesc ? '↓' : '↑';
    }
    try {
      S.classes = (await api('/api/classes')).data;
      $('#fClass').innerHTML = '<option value="">全部班级</option>' + S.classes.map(c => `<option value="${c}">${c}</option>`).join('');
    } catch (e) { /* 静默 */ }

    const link = parseDeepLink();
    if (link.risk) {
      S.risk = link.risk;
      const sel = $('#fRisk');
      if (sel) sel.value = link.risk;
    }
    go(link.view, TITLE[link.view], false);
    if (link.id) {
      await new Promise(r => setTimeout(r, 600));
      openDetail(Number(link.id));
    }
  }
  document.addEventListener('DOMContentLoaded', init);
})();
