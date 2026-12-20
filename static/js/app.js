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
    isStatic: false,
    editingId: null,
    metricsEditable: true,
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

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
  async function api(path, opts) {
    // 仅在请求超过 220ms 时才显示遮罩，避免本地快速响应造成的整页闪白
    let shown = false;
    const timer = setTimeout(() => { shown = true; loading(true); }, 220);
    try {
      const r = await fetch(path, Object.assign({ cache: 'no-store' }, opts || {}));
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || ('HTTP ' + r.status));
      return d;
    } finally {
      clearTimeout(timer);
      if (shown) loading(false);
    }
  }
  function postApi(path, body) {
    return api(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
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
      let r = await api('/api/students?' + params);
      // 删除最后一页最后一条后自动回退到有效页
      if (r.page > 1 && r.page > (r.pages || 1)) { S.page = Math.max(1, r.pages || 1); r = await api('/api/students?' + new URLSearchParams({ page: S.page, kw: S.kw, risk: S.risk, cls: S.cls })); }
      $('#stuCount').textContent = r.total;
      $('#pageInfo').textContent = `第 ${r.page} / ${r.pages || 1} 页`;
      $('#pgPrev').disabled = r.page <= 1;
      $('#pgNext').disabled = r.page >= (r.pages || 1);

      if (!r.data.length) {
        const filtering = S.kw || S.risk || S.cls;
        $('#stuBody').innerHTML = `<tr><td colspan="8">${emptyBox(
          filtering ? '没有匹配的学生' : '名单还是空的',
          filtering ? '请调整查询条件后重试，或点击“重置”查看全部名单。' : '点击右上角“导入名单”批量导入 CSV，或“新增学生”逐条录入。')}</td></tr>`;
        $('#pgNums').innerHTML = '';
        return;
      }
      $('#stuBody').innerHTML = r.data.map(s => {
        const pending = !s.risk_level;
        const isH = s.risk_level === '高风险', isM = s.risk_level === '中风险';
        const cls = pending ? 'pending' : isH ? 'high' : isM ? 'mid' : 'low';
        const col = pending ? '#94a3b8' : isH ? Charts.C.risk : isM ? Charts.C.warn : Charts.C.ok;
        const probCell = s.fail_prob == null ? '—'
          : `<span class="pbar"><i style="width:${Math.round(s.fail_prob * 100)}%;background:${col}"></i></span>${(s.fail_prob * 100).toFixed(1)}%`;
        return `<tr class="${isH ? 'row-high' : isM ? 'row-mid' : ''}" data-id="${s.id}">
          <td class="mono">${esc(s.student_no)}</td><td>${esc(s.name)}</td><td>${esc(s.class_name)}</td>
          <td class="num">${s.final_score == null ? '—' : s.final_score}</td>
          <td class="num">${s.pred_score == null ? '—' : s.pred_score}</td>
          <td class="num">${probCell}</td>
          <td class="ctr"><span class="badge ${cls}">${esc(s.risk_level || '待评估')}</span></td>
          <td class="ctr ops">
            <button class="op-btn" data-act="detail" data-id="${s.id}">画像</button>
            <button class="op-btn" data-act="edit" data-id="${s.id}">编辑</button>
            <button class="op-btn danger" data-act="del" data-id="${s.id}">删除</button>
          </td></tr>`;
      }).join('');
      $$('#stuBody tr[data-id]').forEach(tr => {
        tr.addEventListener('click', e => {
          const btn = e.target.closest('.op-btn');
          const id = +tr.dataset.id;
          if (btn) {
            e.stopPropagation();
            if (btn.dataset.act === 'detail') openDetail(id);
            else if (btn.dataset.act === 'edit') openStudentModal(id);
            else if (btn.dataset.act === 'del') {
              const tds = tr.querySelectorAll('td');
              askDelete(id, tds[0].textContent, tds[1].textContent);
            }
            return;
          }
          openDetail(id);
        });
      });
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
      const pending = !s.risk_level || s.fail_prob == null;
      const p = s.fail_prob || 0;
      const cls = pending ? 'pending' : p >= .65 ? 'high' : p >= .35 ? 'mid' : 'low';
      $('#dName').textContent = s.name;
      $('#dNo').textContent = s.student_no;
      $('#dBadge').innerHTML = `<span class="badge ${cls}">${s.risk_level || '待评估'}</span>`;
      const items = [
        ['班级', s.class_name], ['性别', s.gender],
        ['真实期末分', s.final_score == null ? '—' : s.final_score],
        ['模型预测分', s.pred_score != null ? s.pred_score.toFixed(1) : '—'],
        ['挂科概率', s.fail_prob != null ? (p * 100).toFixed(1) + '%' : '—'],
        ['前序课成绩', s.prev_score],
        ['模型版本', s.model_version || '—'], ['数据量', d.weeks.length + ' 周'],
      ];
      $('#dFacts').innerHTML = items.map(x => `<div><div class="fact-k">${x[0]}</div><div class="fact-v">${esc(x[1])}</div></div>`).join('');

      if (!d.weeks.length) {
        $('#dTrend').innerHTML = `<div class="empty" style="padding:16px 10px"><h4>暂无八周过程记录</h4><p>该学生目前只有基本信息，尚未录入过程性指标，因此暂不计算预警等级与趋势画像。可在名单页点击“编辑”补录六项过程指标。</p></div>`;
        $('#dRadar').innerHTML = `<div class="empty" style="padding:16px 10px"><h4>暂无可绘制的学习画像</h4><p>补录过程指标后，系统会自动生成八周记录并重新计算预警等级。</p></div>`;
        $('#dReasons').innerHTML = `<div class="reason-note">该生尚未补齐过程指标，模型暂时无法给出个性化预警原因。全校整体上最看重的三项因素为：${d.top_features.map(f => esc(f.name) + '（权重 ' + Math.round(f.value * 100) + '%）').join('、')}；补齐过程数据后即可看到本人与班级平均的对比。</div>`;
        S.detailOpen = true;
        $('#detailMask').classList.add('open');
        document.dispatchEvent(new CustomEvent('tilt-pause'));
        return;
      }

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

  /* ---------- 名单管理：新增 / 编辑 / 删除 / 批量导入 ---------- */
  function refreshClassOptions() {
    const cur = $('#fClass').value;
    $('#fClass').innerHTML = '<option value="">全部班级</option>' +
      S.classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (cur && S.classes.indexOf(cur) >= 0) $('#fClass').value = cur;
  }

  function syncClassNew() {
    const isNew = $('#sfClass').value === '__new__';
    $('#sfClassNew').style.display = isNew ? '' : 'none';
    if (isNew) $('#sfClassNew').focus();
  }
  function fillClassSelect(value) {
    const sel = $('#sfClass');
    let opts = S.classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (value && S.classes.indexOf(value) < 0) {
      opts = `<option value="${esc(value)}">${esc(value)}</option>` + opts;
    }
    sel.innerHTML = opts + '<option value="__new__">＋ 新建班级…</option>';
    sel.value = value || (S.classes[0] || '__new__');
    $('#sfClassNew').value = '';
    $('#sfClassNew').style.display = sel.value === '__new__' ? '' : 'none';
  }

  const MFIELDS = [
    ['homework_rate', '#sfHwRate', '作业完成率'],
    ['homework_avg', '#sfHwAvg', '作业均分'],
    ['quiz_avg', '#sfQuiz', '测验均分'],
    ['attendance', '#sfAtt', '出勤率'],
    ['study_hours', '#sfHours', '周均学习时长'],
    ['questions', '#sfQ', '提问次数'],
  ];
  function setMetricsEnabled(on) { MFIELDS.forEach(f => { $(f[1]).disabled = !on; }); }

  function openStudentModal(id) {
    S.editingId = id || null;
    const err = $('#sfError'); err.classList.remove('show'); err.textContent = '';
    $('#stuTitle').textContent = id ? '编辑学生信息' : '新增学生';
    ['#sfNo', '#sfName', '#sfPrev', '#sfFinal'].forEach(s => { $(s).value = ''; });
    MFIELDS.forEach(f => { $(f[1]).value = ''; });
    $('#sfGender').value = '男';
    if (!id) {
      S.metricsEditable = true;
      fillClassSelect(S.classes[0] || '__new__');
      setMetricsEnabled(true);
      $('#sfMetricsTip').className = 'form-tip';
      $('#sfMetricsTip').textContent = '六项全部填写后，系统按八周平均值生成 8 周记录并立即计算预警等级；只填基本信息则记为“待评估”，之后可再次编辑补录。';
      $('#stuMask').classList.add('open');
      setTimeout(() => $('#sfNo').focus(), 60);
      return;
    }
    api('/api/student-detail?id=' + id).then(d => {
      const s = d.student;
      $('#sfNo').value = s.student_no || '';
      $('#sfName').value = s.name || '';
      fillClassSelect(s.class_name);
      $('#sfGender').value = s.gender === '女' ? '女' : '男';
      $('#sfPrev').value = s.prev_score == null ? '' : s.prev_score;
      $('#sfFinal').value = s.final_score == null ? '' : s.final_score;
      const hasWeeks = d.weeks && d.weeks.length > 0;
      S.metricsEditable = !hasWeeks;
      setMetricsEnabled(!hasWeeks);
      if (hasWeeks) {
        $('#sfMetricsTip').className = 'form-tip warn';
        $('#sfMetricsTip').textContent = `该生已有 ${d.weeks.length} 周过程记录；为避免覆盖历史趋势，此处只修改基本信息。如需重录过程数据，可通过“导入名单”在对应列填写八周平均值后覆盖。`;
      } else {
        $('#sfMetricsTip').className = 'form-tip';
        $('#sfMetricsTip').textContent = '该生尚未录入过程指标：六项全部填写后将生成 8 周记录并计算预警等级。';
      }
      $('#stuMask').classList.add('open');
    }).catch(e => toast('读取学生信息失败：' + e.message));
  }
  function closeStudentModal() {
    $('#stuMask').classList.remove('open');
    S.editingId = null;
  }

  async function saveStudent() {
    const err = $('#sfError');
    err.classList.remove('show'); err.textContent = '';
    const btn = $('#stuSave');
    try {
      const no = $('#sfNo').value.trim(), name = $('#sfName').value.trim();
      let clsName = $('#sfClass').value;
      if (clsName === '__new__') clsName = $('#sfClassNew').value.trim();
      const gender = $('#sfGender').value;
      const prevRaw = $('#sfPrev').value.trim(), finalRaw = $('#sfFinal').value.trim();
      if (!no) throw new Error('请填写学号');
      if (!/^[0-9A-Za-z_-]{4,20}$/.test(no)) throw new Error('学号需为 4–20 位字母、数字、下划线或短横线');
      if (!name) throw new Error('请填写姓名');
      if (!clsName) throw new Error('请选择或填写班级');
      if (prevRaw === '') throw new Error('请填写前序课成绩');
      const prev = Number(prevRaw);
      if (!isFinite(prev) || prev < 0 || prev > 100) throw new Error('前序课成绩需在 0–100 之间');
      let final = null;
      if (finalRaw !== '') {
        final = Number(finalRaw);
        if (!isFinite(final) || final < 0 || final > 100) throw new Error('真实期末分需在 0–100 之间');
      }
      let metrics = undefined;
      if (S.metricsEditable) {
        const filled = MFIELDS.map(f => ({ key: f[0], label: f[2], raw: $(f[1]).value.trim() }));
        if (filled.some(x => x.raw !== '')) {
          const missing = filled.filter(x => x.raw === '').map(x => x.label);
          if (missing.length) throw new Error('过程指标需六项全部填写，缺少：' + missing.join('、'));
          metrics = {};
          filled.forEach(x => {
            const v = Number(x.raw);
            if (!isFinite(v)) throw new Error(x.label + '必须是数字');
            metrics[x.key] = v;
          });
        } else {
          metrics = null;
        }
      }
      const payload = { student_no: no, name: name, class_name: clsName, gender: gender, prev_score: prev, final_score: final };
      if (metrics !== undefined) payload.metrics = metrics;
      const isEdit = !!S.editingId;
      if (isEdit) payload.id = S.editingId;
      btn.disabled = true;
      await postApi(isEdit ? '/api/student/update' : '/api/student/add', payload);
      closeStudentModal();
      try { S.classes = (await api('/api/classes')).data; refreshClassOptions(); } catch (e) { /* 忽略 */ }
      let msg = (isEdit ? '已更新 ' : '已新增 ') + name;
      if (metrics) msg += S.isStatic ? '，已保存过程指标（静态演示版不运行模型推理）' : '，已生成八周记录并计算预警';
      else if (!isEdit) msg += S.isStatic ? '，已加入名单' : '，状态为待评估（可稍后编辑补录过程指标）';
      toast(msg);
      await loadStudents();
    } catch (e) {
      err.textContent = e.message;
      err.classList.add('show');
    } finally { btn.disabled = false; }
  }

  let confirmCb = null;
  function closeConfirm() { $('#confirmMask').classList.remove('open'); confirmCb = null; }
  function askConfirm(msg, cb) {
    $('#confirmMsg').textContent = msg;
    confirmCb = cb;
    $('#confirmMask').classList.add('open');
  }
  function askDelete(id, no, name) {
    askConfirm(`确认删除学生「${name}」（学号 ${no}）吗？删除后该生的八周过程记录与预警结果将一并移除，且无法恢复。`, async () => {
      try {
        await postApi('/api/student/delete', { id: id });
        toast('已删除 ' + name);
        await loadStudents();
      } catch (e) { toast('删除失败：' + e.message); }
    });
  }

  /* ---------- 批量导入 ---------- */
  function openImport() {
    $('#impError').classList.remove('show'); $('#impError').textContent = '';
    const box = $('#impResult'); box.classList.remove('show', 'has-err'); box.innerHTML = '';
    $('#impText').value = '';
    $('#impFile').value = '';
    $('#impFileInfo').textContent = '尚未选择文件，也可直接粘贴或拖入下方文本框';
    $('#impMask').classList.add('open');
  }
  function closeImport() { $('#impMask').classList.remove('open'); }

  function downloadTemplate() {
    const lines = [
      '学号,姓名,班级,性别,前序课成绩,真实期末分,作业完成率,作业均分,测验均分,出勤率,周均学习时长,提问次数',
      '072101,张三,2025级软件工程3班,男,78,,85,76,80,92,6.5,4',
      '072102,李四,2025级软件工程3班,女,66,,,,,,,',
    ];
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '学生名单导入模板.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('模板已下载：第一行示例含过程指标，第二行示例仅基本信息');
  }

  async function readCsvFile(file) {
    const buf = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      try { text = new TextDecoder('gbk').decode(buf); } catch (e2) { text = new TextDecoder('utf-8').decode(buf); }
    }
    return text.replace(/^\ufeff/, '');
  }
  async function pickImportFile(file) {
    try {
      const text = await readCsvFile(file);
      $('#impText').value = text;
      $('#impFileInfo').textContent = `已读取 ${file.name}（${(file.size / 1024).toFixed(1)} KB），确认下方内容后点击“开始导入”`;
      $('#impError').classList.remove('show');
    } catch (e) {
      $('#impError').textContent = '文件读取失败：' + e.message;
      $('#impError').classList.add('show');
    }
  }

  async function runImport() {
    const err = $('#impError'), resBox = $('#impResult');
    err.classList.remove('show'); err.textContent = '';
    resBox.classList.remove('show', 'has-err'); resBox.innerHTML = '';
    const text = $('#impText').value.trim();
    if (!text) {
      err.textContent = '请先选择 CSV 文件、拖入文件或粘贴带表头的表格内容';
      err.classList.add('show');
      return;
    }
    const btn = $('#impGo');
    btn.disabled = true; btn.textContent = '正在导入…';
    try {
      const r = await postApi('/api/students/import', { csv: text });
      let html = `导入完成：共读取 ${r.total_rows} 行，<b>新增 ${r.added} 人</b>，<b>更新 ${r.updated} 人</b>` +
        (r.failed ? `，<b>失败 ${r.failed} 行</b>` : '，全部成功') + '。';
      if (S.isStatic) html += '<div style="margin-top:4px">当前为静态演示版：名单变动仅保存在本浏览器内存中，刷新页面后恢复初始快照；本地运行时数据写入 SQLite。</div>';
      if (r.errors && r.errors.length) {
        html += '<div class="imp-err-list">' + r.errors.map(e => `第 ${e.row} 行：${esc(e.msg)}`).join('<br>') + '</div>';
        resBox.classList.add('has-err');
      }
      resBox.innerHTML = html;
      resBox.classList.add('show');
      try { S.classes = (await api('/api/classes')).data; refreshClassOptions(); } catch (e) { /* 忽略 */ }
      toast(`导入完成：新增 ${r.added} 人，更新 ${r.updated} 人` + (r.failed ? `，${r.failed} 行有误` : ''));
      await loadStudents();
    } catch (e) {
      err.textContent = e.message;
      err.classList.add('show');
    } finally { btn.disabled = false; btn.textContent = '开始导入'; }
  }

  /* ---------- 模型评估：数据集清单驱动，任意输入数据同一套流程 ---------- */
  let datasets = [];
  let activeDatasetId = null;
  let datasetMetrics = {};
  let simRisk = null;

  async function loadModel() {
    try {
      await refreshDatasets();
      if (!datasets.length) throw new Error('尚未登记任何数据集');
      if (!activeDatasetId || !datasets.some(d => d.id === activeDatasetId)) {
        activeDatasetId = datasets[0].id;
      }
      renderDatasetTabs();
      bindModelControls();
      await ensureDatasetMetrics(activeDatasetId);
      renderModelView();
    } catch (e) { errorBox($('#view-model'), e, loadModel); }
  }

  async function refreshDatasets() {
    const d = await api('/api/datasets');
    datasets = d.data || [];
    renderDatasetTabs();
  }

  function renderDatasetTabs() {
    $('#srcSwitch').innerHTML = datasets.map(d =>
      `<button class="src-btn ${d.id === activeDatasetId ? 'active' : ''}" type="button" data-id="${d.id}" title="${esc(d.file_name)}">${esc(d.name)} <em>${Number(d.n_samples || 0).toLocaleString()} 人</em></button>`).join('');
  }

  async function ensureDatasetMetrics(id) {
    if (datasetMetrics[id]) return;
    const d = await api('/api/dataset?id=' + id);
    datasetMetrics[id] = d.metrics;
    const meta = datasets.find(x => x.id === id);
    if (meta && meta.source === 'sim' && !simRisk) {
      try { simRisk = (await api('/api/risk-distribution')).data; } catch (e) { simRisk = []; }
    }
  }

  function bindModelControls() {
    const tabs = $('#srcSwitch');
    if (!tabs.dataset.bound) {
      tabs.dataset.bound = '1';
      tabs.addEventListener('click', async e => {
        const btn = e.target.closest('.src-btn');
        if (!btn) return;
        activeDatasetId = Number(btn.dataset.id);
        tabs.querySelectorAll('.src-btn').forEach(b => b.classList.toggle('active', b === btn));
        try { await ensureDatasetMetrics(activeDatasetId); renderModelView(); }
        catch (err) { toast(err.message || '数据集加载失败'); }
      });
    }
    const manage = $('#dsManage');
    if (!manage.dataset.bound) {
      manage.dataset.bound = '1';
      manage.onclick = openDsModal;
      bindDsModal();
    }
  }

  function bindDsModal() {
    $('#dsClose').onclick = closeDsModal;
    $('#dsMask').onclick = e => { if (e.target.id === 'dsMask') closeDsModal(); };
    $('#dsFile').onchange = () => {
      const f = $('#dsFile').files[0];
      $('#dsFileInfo').textContent = f ? f.name : '尚未选择文件';
      $('#dsImportError').classList.remove('show');
    };
    $('#dsImportGo').onclick = importDataset;
    $('#dsSearch').oninput = renderDsList;
    $('#dsRefresh').onclick = async () => {
      try { await refreshDatasets(); renderDsList(); toast('数据集列表已刷新'); }
      catch (e) { toast(e.message || '刷新失败'); }
    };
    $('#dsList').addEventListener('click', async e => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const item = e.target.closest('.ds-item');
      if (btn.dataset.act === 'save') {
        const fields = {
          name: item.querySelector('[data-f="name"]').value.trim(),
          file_name: item.querySelector('[data-f="file_name"]').value.trim(),
          n_samples: item.querySelector('[data-f="n_samples"]').value.trim(),
          description: item.querySelector('[data-f="description"]').value.trim(),
        };
        if (!fields.name || !fields.file_name) { toast('名称与文件名不能为空'); return; }
        try {
          await postApi('/api/dataset/update', Object.assign({ id }, fields));
          delete datasetMetrics[id];
          await refreshDatasets(); renderDsList();
          if (activeDatasetId === id) { await ensureDatasetMetrics(id); renderModelView(); }
          toast('数据集信息已保存');
        } catch (err) { toast(err.message || '保存失败'); }
      } else if (btn.dataset.act === 'delete') {
        if (!confirm('确认删除该数据集？')) return;
        try {
          await postApi('/api/dataset/delete', { id });
          delete datasetMetrics[id];
          await refreshDatasets(); renderDsList();
          if (activeDatasetId === id) {
            activeDatasetId = datasets.length ? datasets[0].id : null;
            renderDatasetTabs();
            if (activeDatasetId) { await ensureDatasetMetrics(activeDatasetId); renderModelView(); }
          }
          toast('数据集已删除');
        } catch (err) { toast(err.message || '删除失败'); }
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#dsMask').classList.contains('open')) closeDsModal();
    });
  }

  async function openDsModal() {
    try { await refreshDatasets(); renderDsList(); $('#dsMask').classList.add('open'); }
    catch (e) { toast(e.message || '数据集加载失败'); }
  }

  function closeDsModal() { $('#dsMask').classList.remove('open'); }

  function renderDsList() {
    const kw = ($('#dsSearch').value || '').trim().toLowerCase();
    const rows = datasets.filter(d => !kw ||
      [d.name, d.file_name, d.description].join(' ').toLowerCase().includes(kw));
    if (!rows.length) { $('#dsList').innerHTML = '<div class="form-tip">没有匹配的数据集</div>'; return; }
    $('#dsList').innerHTML = rows.map(d => `
      <div class="ds-item" data-id="${d.id}">
        <div class="ds-grid">
          <label class="field"><span>名称</span><input class="input" data-f="name" value="${esc(d.name)}"></label>
          <label class="field"><span>文件名</span><input class="input" data-f="file_name" value="${esc(d.file_name)}"></label>
          <label class="field"><span>样本数</span><input class="input" data-f="n_samples" type="number" min="0" value="${d.n_samples || 0}"></label>
          <label class="field"><span>基本信息</span><input class="input" data-f="description" value="${esc(d.description || '')}"></label>
        </div>
        <div class="ds-actions">
          ${d.source === 'import' ? `<button class="btn btn-danger" data-act="delete" data-id="${d.id}" type="button">删除</button>` : ''}
          <button class="btn btn-primary" data-act="save" data-id="${d.id}" type="button">保存</button>
        </div>
      </div>`).join('');
  }

  async function importDataset() {
    const err = $('#dsImportError');
    err.classList.remove('show');
    const file = $('#dsFile').files[0];
    if (!file) { err.textContent = '请先选择 JSON 文件'; err.classList.add('show'); return; }
    try {
      const content = await file.text();
      const res = await postApi('/api/dataset/import', {
        file_name: file.name, content,
        name: file.name.replace(/\.json$/i, ''),
        description: `由 ${file.name} 导入`,
      });
      $('#dsFile').value = '';
      $('#dsFileInfo').textContent = '尚未选择文件';
      await refreshDatasets(); renderDsList();
      activeDatasetId = res.id;
      renderDatasetTabs();
      await ensureDatasetMetrics(res.id);
      renderModelView();
      toast('数据集已导入并切换');
    } catch (e) { err.textContent = e.message || '导入失败'; err.classList.add('show'); }
  }

  /* 同一套渲染函数：传入哪批数据，就显示哪批数据的结果 */
  function renderModelView() {
    const m = datasetMetrics[activeDatasetId];
    if (!m) return;
    const pct = v => (v * 100).toFixed(1) + '%';
    const br = m.regression[m.best_regression], bc = m.classification[m.best_classification];
    const metricCards = arr => arr.map(x =>
      `<div class="metric"><div class="metric-k">${x.k}</div><div class="metric-v">${x.v}</div></div>`).join('');

    $('#regMetrics').innerHTML = metricCards([
      { k: '预测平均分差', v: br.MAE.toFixed(1) + ' 分' },
      { k: '明显偏差', v: br.RMSE.toFixed(1) + ' 分' },
      { k: '成绩吻合度', v: pct(br.R2) },
    ]);
    $('#clfMetrics').innerHTML = metricCards([
      { k: '整体准确率', v: pct(bc.Accuracy) },
      { k: '预警可信度', v: pct(bc.Precision) },
      { k: '风险发现率', v: pct(bc.Recall) },
      { k: '综合表现', v: pct(bc.F1) },
      { k: '风险排序能力', v: pct(bc.ROC_AUC) },
    ]);
    const abilities = [
      { title: '期末成绩预估', value: pct(br.R2),
        sub: `成绩吻合度 · 平均差 ${br.MAE.toFixed(1)} 分`,
        use: '提前看到成绩区间，对可能跟不上的学生安排辅导。' },
      { title: '挂科风险名单', value: pct(bc.Recall),
        sub: `风险发现率 · 预警可信度 ${pct(bc.Precision)}`,
        use: '期末前拿到需要关注的学生名单，逐个沟通。' },
      { title: '风险高低排序', value: pct(bc.ROC_AUC),
        sub: '风险排序能力',
        use: '时间有限时先看排在最前的学生，优先帮助最危险的人。' },
      { title: '跨批复验', value: pct(m.cv_r2.mean),
        sub: `吻合度波动 ±${(m.cv_r2.std * 100).toFixed(1)}%`,
        use: '换一批学生再测仍有接近表现，结果可以放心用。' },
    ];
    $('#abilityGrid').innerHTML = abilities.map((a, i) => `
      <div class="ability-item">
        <div class="ability-head"><span class="ability-no">0${i + 1}</span><span class="ability-title">${a.title}</span></div>
        <div><div class="ability-num">${a.value}</div><div class="ability-sub">${a.sub}</div></div>
        <div class="ability-use"><b>用途</b> ${a.use}</div>
      </div>`).join('');

    Charts.roc($('#chartRoc'), m.roc_curve, bc.ROC_AUC);
    Charts.hbar($('#chartImp'), m.feature_importance.slice().sort((a, b) => b.value - a.value));
    Charts.heatmap($('#chartCm'), m.confusion_matrix);
    Charts.scatter($('#chartScatter'), { points: m.test_scatter });

    const meta = datasets.find(d => d.id === activeDatasetId);
    const risk = meta && meta.source === 'sim'
      ? (simRisk || []).map(x => ({ name: x.level, value: x.cnt }))
      : (m.risk_distribution || []).map(x => ({ name: x.level, value: x.count }));
    if (risk.length) Charts.rose($('#chartRiskRose'), risk);
    else $('#chartRiskRose').innerHTML = '';
  }

  /* ---------- 日志 ---------- */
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

    // 名单管理：新增 / 编辑 / 删除 / 导入
    $('#btnAddStu').onclick = () => openStudentModal(null);
    $('#btnImport').onclick = openImport;
    $('#stuClose').onclick = closeStudentModal;
    $('#stuCancel').onclick = closeStudentModal;
    $('#stuSave').onclick = saveStudent;
    $('#sfClass').onchange = syncClassNew;
    $('#stuMask').onclick = e => { if (e.target.id === 'stuMask') closeStudentModal(); };
    $('#impClose').onclick = closeImport;
    $('#impCancel').onclick = closeImport;
    $('#impGo').onclick = runImport;
    $('#impTpl').onclick = downloadTemplate;
    $('#impFile').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) pickImportFile(f); };
    $('#impText').addEventListener('dragover', e => { e.preventDefault(); });
    $('#impText').addEventListener('drop', e => {
      e.preventDefault();
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) pickImportFile(f);
    });
    $('#impMask').onclick = e => { if (e.target.id === 'impMask') closeImport(); };
    $('#confirmClose').onclick = closeConfirm;
    $('#confirmCancel').onclick = closeConfirm;
    $('#confirmOk').onclick = () => { const cb = confirmCb; closeConfirm(); if (cb) cb(); };
    $('#confirmMask').onclick = e => { if (e.target.id === 'confirmMask') closeConfirm(); };

    $('#dClose').onclick = closeDetail;
    $('#dBack').onclick = closeDetail;
    $('#detailMask').onclick = e => { if (e.target.id === 'detailMask') closeDetail(); };
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (S.detailOpen) closeDetail();
        else if ($('#stuMask').classList.contains('open')) closeStudentModal();
        else if ($('#impMask').classList.contains('open')) closeImport();
        else if ($('#confirmMask').classList.contains('open')) closeConfirm();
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
      const h = await api('/api/health');
      S.isStatic = h.mode === 'static-snapshot';
    } catch (e) { /* 忽略 */ }
    if (S.isStatic) {
      const bar = $('#rosterMode');
      if (bar) {
        bar.textContent = '当前为 GitHub Pages 静态演示版：新增、编辑、删除与导入仅保存在本浏览器内存中，刷新页面后恢复初始名单；完整写入 SQLite 并记入系统日志的效果，请在本地运行 python web_server.py 体验。';
        bar.style.background = '#fff8e6';
        bar.style.borderLeftColor = '#d97706';
        bar.style.color = '#7a4a00';
      }
    }
    try {
      S.classes = (await api('/api/classes')).data;
      refreshClassOptions();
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
