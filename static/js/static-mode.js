/* ============================================================
   static-mode.js — GitHub Pages 静态演示适配层
   ------------------------------------------------------------
   GitHub Pages 只提供静态文件托管，没有 Python 后端。
   本层在页面加载前接管 fetch，把 /api/* 请求映射到随站点
   发布的训练结果快照（static-data.js），使所有看板、筛选、
   分页、下钻交互与本地版保持一致。
   仅“重新训练”依赖 sklearn，静态版会给出明确提示。
   ============================================================ */
(function () {
  'use strict';

  var D = window.__STATIC_DATA__;
  if (!D) return;                       // 非静态站点（本地后端模式）不启用

  var PAGE_SIZE = 12;

  function respond(obj, status) {
    return Promise.resolve(new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    }));
  }

  function csvCell(v) {
    v = String(v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  /* 与后端 /api/export 的列顺序、四舍五入规则保持一致；静态版在浏览器端生成并下载 */
  function downloadCsv(rows) {
    var lines = ['学号,姓名,班级,真实期末分,预测分,挂科概率,风险等级'];
    rows.forEach(function (r) {
      lines.push([
        r.student_no, r.name, r.class_name, r.final_score,
        Math.round(r.pred_score * 10) / 10,
        Math.round(r.fail_prob * 1000) / 1000,
        r.risk_level
      ].map(csvCell).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '学业风险名单.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  var origFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var m = /(?:^|\/)api\/([a-z-]+)\/?(?:\?([^#]*))?$/.exec(url);
    if (!m) return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));

    var name = m[1];
    var q = new URLSearchParams(m[2] || '');
    var rows, kw, risk, cls, page, id, total, pid;

    switch (name) {
      case 'health':
        return respond({ ok: true, service: '学业预警平台', mode: 'static-snapshot' });
      case 'kpi':
        return respond(D.kpi);
      case 'risk-distribution':
        return respond(D.riskDist);
      case 'score-distribution':
        return respond(D.scoreDist);
      case 'class-compare':
        return respond(D.classCompare);
      case 'trend':
        return respond(D.trend);
      case 'metrics':
        return respond(D.metrics);
      case 'classes':
        return respond(D.classes);
      case 'logs':
        return respond(D.logs);

      case 'students':
        rows = D.students.slice();
        kw = (q.get('kw') || '').trim().toLowerCase();
        risk = (q.get('risk') || '').trim();
        cls = (q.get('class') || '').trim();
        if (kw) {
          rows = rows.filter(function (s) {
            return s.name.toLowerCase().indexOf(kw) >= 0 ||
                   String(s.student_no).toLowerCase().indexOf(kw) >= 0;
          });
        }
        if (risk) rows = rows.filter(function (s) { return s.risk_level === risk; });
        if (cls) rows = rows.filter(function (s) { return s.class_name === cls; });
        rows.sort(function (a, b) { return (b.fail_prob - a.fail_prob) || (a.id - b.id); });
        total = rows.length;
        page = Math.max(1, parseInt(q.get('page') || '1', 10) || 1);
        return respond({
          total: total, page: page, page_size: PAGE_SIZE,
          pages: Math.ceil(total / PAGE_SIZE),
          data: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
        });

      case 'student-detail':
        pid = parseInt(q.get('id') || '0', 10) || 0;
        return respond(D.details[pid] || D.details[String(pid)] || { error: '学生不存在' });

      case 'export':
        downloadCsv(D.students);
        return respond({ ok: true, count: D.students.length, mode: 'static' });

      case 'retrain':
        return respond({
          error: '当前为 GitHub Pages 静态演示版，数据是训练完成后的快照，不支持在线重新训练；如需体验重训练，请按 README 在本地运行 python web_server.py'
        }, 400);

      default:
        return respond({ error: '接口不存在', path: name }, 404);
    }
  };
})();
