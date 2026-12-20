/* ============================================================
   GitHub Pages 静态演示适配层
   ------------------------------------------------------------
   GitHub Pages 只提供静态文件托管，没有 Python 后端。
   本层在页面加载前接管 fetch，把 /api/* 请求映射到随站点
   发布的训练结果快照（static-data.js），使看板、筛选、
   分页、下钻与本地版保持一致；名单的新增 / 编辑 / 删除 /
   批量导入在浏览器内存中模拟，并同步重算首页汇总与图表数据。
   重新训练与模型推理依赖 Python，静态版会给出明确提示。
   ============================================================ */
(function () {
  'use strict';

  var D = window.__STATIC_DATA__;
  if (!D) return;                       // 非静态站点（本地后端模式）不启用

  var PAGE_SIZE = 12;

  /* ---------- 运行时可变状态（刷新页面即恢复初始快照） ---------- */
  var students = (D.students || []).slice();
  var details = {};
  Object.keys(D.details || {}).forEach(function (k) { details[k] = D.details[k]; });
  var classList = ((D.classes && D.classes.data) || D.classes || []).slice();
  var logs = ((D.logs && D.logs.data) || []).slice();
  var datasets = ((D.datasets && D.datasets.data) || []).slice();
  var datasetMetrics = {};
  Object.keys(D.datasetMetrics || {}).forEach(function (k) { datasetMetrics[k] = D.datasetMetrics[k]; });
  var nextDatasetId = datasets.reduce(function (m, d) { return Math.max(m, d.id); }, 0) + 1;
  var nextId = students.reduce(function (m, s) { return Math.max(m, s.id); }, 0) + 1;
  var TOP3 = ((D.metrics && D.metrics.feature_importance) || []).slice()
    .sort(function (a, b) { return b.value - a.value; }).slice(0, 3);

  function respond(obj, status) {
    return Promise.resolve(new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    }));
  }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function nowIso() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function pushLog(action, detail) {
    logs.unshift({ ts: nowIso(), action: action, detail: detail });
    logs = logs.slice(0, 30);
    D.logs = { data: logs.slice(0, 20) };
  }

  /* ---------- 数据集注册：静态版在浏览器内存中模拟导入、查询与修改 ---------- */
  function unwrapMetrics(payload) {
    return (payload && typeof payload === 'object' && payload.metrics) ? payload.metrics : payload;
  }

  function importDataset(body) {
    var file_name = String(body.file_name || '').trim();
    var payload;
    try { payload = JSON.parse(body.content || ''); }
    catch (e) { throw new Error('文件内容不是有效的 JSON'); }
    if (!file_name) throw new Error('缺少导入文件名');
    var metrics = unwrapMetrics(payload);
    var required = ['regression', 'classification', 'best_regression',
      'best_classification', 'feature_importance', 'cv_r2', 'roc_curve',
      'confusion_matrix', 'test_scatter'];
    for (var i = 0; i < required.length; i++) {
      if (!metrics || !(required[i] in metrics)) throw new Error('指标文件缺少模型评估所需字段');
    }
    var id = nextDatasetId++;
    var name = String(body.name || file_name.replace(/\.json$/i, '')).trim();
    var desc = String(body.description || ('由 ' + file_name + ' 导入')).trim();
    var row = { id: id, name: name, file_name: file_name, source: 'import',
      n_samples: Number(metrics.n_samples || 0), description: desc,
      created_at: nowIso(), updated_at: nowIso() };
    datasets.push(row);
    datasetMetrics[id] = metrics;
    pushLog('数据集导入', file_name + ' · ' + row.n_samples + ' 条样本');
    return { id: id, name: name, file_name: file_name };
  }

  function updateDataset(body) {
    var id = Number(body.id || 0);
    var row = null;
    for (var i = 0; i < datasets.length; i++) if (datasets[i].id === id) row = datasets[i];
    if (!row) throw new Error('数据集不存在');
    ['name', 'file_name', 'description', 'n_samples'].forEach(function (k) {
      if (k in body) row[k] = k === 'n_samples' ? Number(body[k]) : String(body[k]).trim();
    });
    if (!row.name || !row.file_name) throw new Error('名称与文件名不能为空');
    row.updated_at = nowIso();
    pushLog('数据集信息修改', '编号 ' + id + ' · ' + row.name);
    return { id: id };
  }

  function deleteDataset(body) {
    var id = Number(body.id || 0);
    var row = null;
    for (var i = 0; i < datasets.length; i++) if (datasets[i].id === id) row = datasets[i];
    if (!row) throw new Error('数据集不存在');
    if (row.source === 'sim') throw new Error('本地基准数据不可删除');
    datasets = datasets.filter(function (d) { return d.id !== id; });
    delete datasetMetrics[id];
    pushLog('数据集删除', '编号 ' + id);
    return { id: id };
  }

  /* ---------- 与后端 /api/export 的列顺序、四舍五入规则保持一致 ---------- */
  function downloadCsv(rows) {
    var lines = ['学号,姓名,班级,真实期末分,预测分,挂科概率,风险等级'];
    rows.forEach(function (r) {
      lines.push([
        r.student_no, r.name, r.class_name,
        r.final_score == null ? '' : r.final_score,
        r.pred_score == null ? '' : Math.round(r.pred_score * 10) / 10,
        r.fail_prob == null ? '' : Math.round(r.fail_prob * 1000) / 1000,
        r.risk_level || '待评估'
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

  /* ---------- 汇总数据重算：KPI / 风险分布 / 分数分布 / 班级对比 ---------- */
  function recompute() {
    var high = 0, mid = 0, preds = 0, scores = [];
    students.forEach(function (s) {
      if (s.risk_level === '高风险') high++;
      else if (s.risk_level === '中风险') mid++;
      if (s.pred_score != null) preds++;
      if (s.final_score != null && isFinite(Number(s.final_score))) scores.push(Number(s.final_score));
    });
    var avg = scores.length
      ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length * 10) / 10 : 0;
    D.kpi = Object.assign({}, D.kpi, {
      total_students: students.length, high_risk: high, medium_risk: mid,
      avg_score: avg, predicted: preds
    });

    var lv = { '高风险': 0, '中风险': 0, '低风险': 0 };
    students.forEach(function (s) { if (lv[s.risk_level] != null) lv[s.risk_level]++; });
    D.riskDist = { data: ['高风险', '中风险', '低风险'].filter(function (k) { return lv[k] > 0; })
      .map(function (k) { return { level: k, cnt: lv[k] }; }) };

    var bins = {};
    scores.forEach(function (v) { var b = Math.floor(v / 10) * 10; bins[b] = (bins[b] || 0) + 1; });
    D.scoreDist = { data: Object.keys(bins).map(Number).sort(function (a, b) { return a - b; })
      .map(function (b) { return { bin: b, cnt: bins[b] }; }) };

    var cm = {};
    classList.forEach(function (c) { cm[c] = { class_name: c, sum: 0, cnt: 0, fail: 0, total: 0 }; });
    students.forEach(function (s) {
      var c = cm[s.class_name] || (cm[s.class_name] = { class_name: s.class_name, sum: 0, cnt: 0, fail: 0, total: 0 });
      c.total++;
      if (s.final_score != null && isFinite(Number(s.final_score))) {
        c.sum += Number(s.final_score); c.cnt++;
        if (Number(s.final_score) < 60) c.fail++;
      }
    });
    D.classCompare = { data: Object.keys(cm).map(function (k) {
      var c = cm[k];
      return {
        class_name: c.class_name,
        avg_score: c.cnt ? Math.round(c.sum / c.cnt * 10) / 10 : 0,
        fail_count: c.fail, total: c.total
      };
    }) };
  }

  /* ---------- 校验：与后端 roster.py 规则保持一致 ---------- */
  function toNum(v, label, lo, hi, required) {
    if (v == null || String(v).trim() === '') {
      if (required) throw new Error(label + '不能为空');
      return null;
    }
    var x = Number(String(v).trim());
    if (!isFinite(x)) throw new Error(label + '必须是数字');
    if (x < lo || x > hi) throw new Error(label + '需在 ' + lo + '–' + hi + ' 之间');
    return Math.round(x * 100) / 100;
  }
  function cleanBase(p) {
    var no = String(p.student_no == null ? '' : p.student_no).trim();
    if (!/^[0-9A-Za-z_-]{4,20}$/.test(no)) throw new Error('学号需为 4–20 位字母、数字、下划线或短横线');
    var name = String(p.name == null ? '' : p.name).trim();
    if (name.length < 2 || name.length > 20) throw new Error('姓名长度需为 2–20 个字符');
    var cls = String(p.class_name == null ? '' : p.class_name).trim();
    if (cls.length < 2 || cls.length > 30) throw new Error('班级名称长度需为 2–30 个字符');
    var gender = String(p.gender == null ? '' : p.gender).trim() || '未知';
    if (gender !== '男' && gender !== '女' && gender !== '未知') throw new Error('性别只能填写 男 / 女 / 未知');
    return {
      student_no: no, name: name, class_name: cls, gender: gender,
      prev_score: toNum(p.prev_score, '前序课成绩', 0, 100, true),
      final_score: toNum(p.final_score, '真实期末分', 0, 100, false)
    };
  }
  var MKEYS = [
    ['homework_rate', '作业完成率'], ['homework_avg', '作业均分'], ['quiz_avg', '测验均分'],
    ['attendance', '出勤率'], ['study_hours', '周均学习时长'], ['questions', '提问次数']
  ];
  function cleanMetrics(m) {
    if (!m) return null;
    var allEmpty = MKEYS.every(function (k) { return m[k[0]] == null || String(m[k[0]]).trim() === ''; });
    if (allEmpty) return null;
    var missing = MKEYS.filter(function (k) { return m[k[0]] == null || String(m[k[0]]).trim() === ''; })
      .map(function (k) { return k[1]; });
    if (missing.length) throw new Error('过程指标需六项全部填写，缺少：' + missing.join('、'));
    return {
      homework_rate: toNum(m.homework_rate, '作业完成率', 0, 100, true) / 100,
      homework_avg: toNum(m.homework_avg, '作业均分', 0, 100, true),
      quiz_avg: toNum(m.quiz_avg, '测验均分', 0, 100, true),
      attendance: toNum(m.attendance, '出勤率', 0, 100, true) / 100,
      study_hours: toNum(m.study_hours, '周均学习时长', 0, 24, true),
      questions: Math.round(toNum(m.questions, '提问次数', 0, 200, true))
    };
  }
  function ensureClass(name) {
    if (classList.indexOf(name) < 0) classList.push(name);
  }
  function buildWeeks(sid, met) {
    var out = [];
    for (var w = 1; w <= 8; w++) {
      out.push({
        week: w, homework_rate: met.homework_rate, homework_avg: met.homework_avg,
        quiz_avg: met.quiz_avg, attendance: met.attendance,
        study_hours: met.study_hours, questions: met.questions
      });
    }
    return out;
  }
  function makeDetail(sum, prevScore, weeks) {
    return {
      student: {
        id: sum.id, student_no: sum.student_no, name: sum.name,
        class_id: classList.indexOf(sum.class_name) + 1, gender: sum.gender,
        prev_score: prevScore, final_score: sum.final_score,
        class_name: sum.class_name, major: '',
        pred_score: sum.pred_score, fail_prob: sum.fail_prob,
        risk_level: sum.risk_level, model_version: sum.risk_level ? (D.kpi && D.kpi.model_version) : null
      },
      weeks: weeks || [],
      class_avg: [0, 0, 0, 0, 0, 0],
      top_features: TOP3
    };
  }
  function findById(id) {
    for (var i = 0; i < students.length; i++) if (students[i].id === id) return students[i];
    return null;
  }
  function findByNo(no) {
    for (var i = 0; i < students.length; i++) if (students[i].student_no === no) return students[i];
    return null;
  }

  function addStudent(body) {
    var base = cleanBase(body);
    var met = cleanMetrics(body.metrics);
    if (findByNo(base.student_no)) throw new Error('学号 ' + base.student_no + ' 已存在，如需修改请使用编辑功能');
    ensureClass(base.class_name);
    var id = nextId++;
    var sum = {
      id: id, student_no: base.student_no, name: base.name, gender: base.gender,
      class_name: base.class_name, final_score: base.final_score,
      pred_score: null, fail_prob: null, risk_level: null
    };
    students.push(sum);
    details[id] = makeDetail(sum, base.prev_score, met ? buildWeeks(id, met) : []);
    recompute();
    pushLog('新增学生', '新增 ' + base.student_no + ' ' + base.name + '（' + base.class_name + '）' +
      (met ? '，含八周过程指标（静态版不运行推理）' : '，待补录过程指标'));
    return { ok: true, id: id, has_metrics: !!met };
  }

  function updateStudent(body) {
    var id = Number(body.id) || 0;
    var cur = findById(id);
    if (!cur) throw new Error('学生不存在或已被删除');
    var base = cleanBase(body);
    var met = cleanMetrics(body.metrics);
    var dup = findByNo(base.student_no);
    if (dup && dup.id !== id) throw new Error('学号 ' + base.student_no + ' 已被其他学生使用');
    ensureClass(base.class_name);
    var prevChanged = details[id] && Number(details[id].student.prev_score) !== Number(base.prev_score);
    cur.student_no = base.student_no; cur.name = base.name; cur.gender = base.gender;
    cur.class_name = base.class_name; cur.final_score = base.final_score;
    // 静态演示版不运行模型：前序课成绩变化或重录过程指标后旧预测失效，退回待评估
    if (prevChanged || met) { cur.pred_score = null; cur.fail_prob = null; cur.risk_level = null; }
    var weeks = met ? buildWeeks(id, met) : ((details[id] && details[id].weeks) || []);
    details[id] = makeDetail(cur, base.prev_score, weeks);
    recompute();
    pushLog('修改学生', '更新 ' + base.student_no + ' ' + base.name + '（' + base.class_name + '）' +
      (met ? '，并重写过程指标（静态版不运行推理）' : ''));
    return { ok: true, id: id, has_metrics: !!met };
  }

  function deleteStudent(body) {
    var id = Number(body.id) || 0;
    var cur = findById(id);
    if (!cur) throw new Error('学生不存在或已被删除');
    students = students.filter(function (s) { return s.id !== id; });
    delete details[id];
    recompute();
    pushLog('删除学生', '删除 ' + cur.student_no + ' ' + cur.name + '（' + cur.class_name + '）');
    return { ok: true, id: id };
  }

  /* ---------- 极简 CSV 解析（支持引号转义） ---------- */
  function parseCsvText(text) {
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
        } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  var ALIASES = {
    '学号': 'student_no', 'student_no': 'student_no', 'studentno': 'student_no',
    '姓名': 'name', 'name': 'name',
    '班级': 'class_name', 'class': 'class_name', 'class_name': 'class_name',
    '性别': 'gender', 'gender': 'gender',
    '前序课成绩': 'prev_score', '前序成绩': 'prev_score', 'prev_score': 'prev_score',
    '真实期末分': 'final_score', '期末成绩': 'final_score', '真实分': 'final_score', 'final_score': 'final_score',
    '作业完成率': 'homework_rate', 'homework_rate': 'homework_rate',
    '作业均分': 'homework_avg', 'homework_avg': 'homework_avg',
    '测验均分': 'quiz_avg', 'quiz_avg': 'quiz_avg',
    '出勤率': 'attendance', 'attendance': 'attendance',
    '周均学习时长': 'study_hours', '学习时长': 'study_hours', 'study_hours': 'study_hours',
    '提问次数': 'questions', 'questions': 'questions'
  };
  function importCsv(text) {
    text = String(text || '').replace(/^\ufeff/, '').trim();
    if (!text) throw new Error('导入内容为空，请先选择 CSV 文件或粘贴表格内容');
    var rows = parseCsvText(text);
    if (rows.length < 2) throw new Error('至少需要表头和一行学生数据');
    var fields = rows[0].map(function (h) {
      return ALIASES[String(h || '').replace(/\s+/g, '').replace(/^\ufeff/, '').toLowerCase()] || '';
    });
    var need = [['student_no', '学号'], ['name', '姓名'], ['class_name', '班级'], ['prev_score', '前序课成绩']];
    var miss = need.filter(function (x) { return fields.indexOf(x[0]) < 0; }).map(function (x) { return x[1]; });
    if (miss.length) throw new Error('CSV 缺少必需列：' + miss.join('、') + '（必需列：学号、姓名、班级、前序课成绩）');
    var added = 0, updated = 0, errors = [], touched = false;
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i], rec = {};
      fields.forEach(function (f, j) { if (f) rec[f] = j < r.length && r[j] != null ? String(r[j]).trim() : ''; });
      var met = {};
      MKEYS.forEach(function (k) { met[k[0]] = rec[k[0]] || ''; });
      var payload = {
        student_no: rec.student_no || '', name: rec.name || '', class_name: rec.class_name || '',
        gender: rec.gender || '未知', prev_score: rec.prev_score || '', final_score: rec.final_score || '',
        metrics: MKEYS.some(function (k) { return String(met[k[0]]).trim() !== ''; }) ? met : null
      };
      try {
        var sno = String(payload.student_no || '').trim();
        var ex = sno ? findByNo(sno) : null;
        if (ex) {
          payload.id = ex.id;
          var r2 = updateStudent(payload);
          updated++;
          if (r2.has_metrics) touched = true;
        } else {
          var r3 = addStudent(payload);
          added++;
          if (r3.has_metrics) touched = true;
        }
      } catch (e) {
        errors.push({ row: i + 1, msg: e.message });
      }
    }
    pushLog('导入名单', '批量导入 ' + (rows.length - 1) + ' 行：新增 ' + added + ' 人，更新 ' + updated + ' 人，失败 ' + errors.length + ' 行');
    return {
      ok: true, total_rows: rows.length - 1, added: added, updated: updated,
      failed: errors.length, errors: errors.slice(0, 50), metrics_touched: touched
    };
  }

  var origFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = ((init && init.method) || 'GET').toUpperCase();
    var m = /(?:^|\/)api\/([a-z][a-z/-]*)\/?(?:\?([^#]*))?$/.exec(url);
    if (!m) return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));

    var name = m[1];
    var q = new URLSearchParams(m[2] || '');

    if (method === 'POST') {
      var body = {};
      try { body = JSON.parse((init && init.body) || '{}'); } catch (e) { return respond({ error: '请求体不是有效的 JSON 对象' }, 400); }
      try {
        if (name === 'student/add') return respond(addStudent(body));
        if (name === 'student/update') return respond(updateStudent(body));
        if (name === 'student/delete') return respond(deleteStudent(body));
        if (name === 'students/import') return respond(importCsv(body.csv || ''));
        if (name === 'dataset/import') return respond(importDataset(body));
        if (name === 'dataset/update') return respond(updateDataset(body));
        if (name === 'dataset/delete') return respond(deleteDataset(body));
        if (name === 'retrain') return respond({ error: '当前为 GitHub Pages 静态演示版，不支持在线重新训练；如需体验重训练，请按 README 在本地运行 python web_server.py' }, 400);
        return respond({ error: '接口不存在', path: name }, 404);
      } catch (e) {
        return respond({ error: e.message || String(e) }, 400);
      }
    }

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
      case 'oulad':
        return respond(D.oulad || { error: '公开数据集实证结果暂缺' });
      case 'datasets':
        return respond({ data: datasets.slice() });
      case 'dataset':
        id = Number(q.get('id') || '0');
        if (!datasetMetrics[id]) return respond({ error: '数据集不存在' }, 404);
        var meta = null;
        datasets.forEach(function (d) { if (d.id === id) meta = d; });
        return respond(Object.assign({}, meta || {}, { metrics: datasetMetrics[id] }));
      case 'classes':
        return respond({ data: classList.slice() });
      case 'logs':
        return respond({ data: logs.slice(0, 20) });

      case 'students':
        rows = students.slice();
        kw = (q.get('kw') || '').trim().toLowerCase();
        risk = (q.get('risk') || '').trim();
        cls = (q.get('class') || '').trim();
        if (kw) {
          rows = rows.filter(function (s) {
            return s.name.toLowerCase().indexOf(kw) >= 0 ||
                   String(s.student_no).toLowerCase().indexOf(kw) >= 0;
          });
        }
        if (risk === '待评估') rows = rows.filter(function (s) { return !s.risk_level; });
        else if (risk) rows = rows.filter(function (s) { return s.risk_level === risk; });
        if (cls) rows = rows.filter(function (s) { return s.class_name === cls; });
        rows.sort(function (a, b) {
          var pa = a.fail_prob == null ? -1 : a.fail_prob, pb = b.fail_prob == null ? -1 : b.fail_prob;
          return (pb - pa) || (a.id - b.id);
        });
        total = rows.length;
        page = Math.max(1, parseInt(q.get('page') || '1', 10) || 1);
        return respond({
          total: total, page: page, page_size: PAGE_SIZE,
          pages: Math.ceil(total / PAGE_SIZE),
          data: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
        });

      case 'student-detail':
        pid = parseInt(q.get('id') || '0', 10) || 0;
        return respond(details[pid] || details[String(pid)] || { error: '学生不存在' });

      case 'export':
        downloadCsv(students);
        return respond({ ok: true, count: students.length, mode: 'static' });

      case 'retrain':
        return respond({
          error: '当前为 GitHub Pages 静态演示版，数据是训练完成后的快照，不支持在线重新训练；如需体验重训练，请按 README 在本地运行 python web_server.py'
        }, 400);

      default:
        return respond({ error: '接口不存在', path: name }, 404);
    }
  };
})();
