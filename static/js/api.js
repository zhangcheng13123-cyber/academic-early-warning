/* ============================================================
   api.js — 前端数据访问层
   统一封装 fetch，含错误处理与加载状态钩子。
   ============================================================ */
(function (global) {
  'use strict';

  let loadingCount = 0;
  const mask = () => document.getElementById('loadingMask');

  function showLoading() {
    loadingCount++;
    const m = mask();
    if (m) m.classList.add('open');
  }
  function hideLoading() {
    loadingCount = Math.max(0, loadingCount - 1);
    if (loadingCount === 0) {
      const m = mask();
      if (m) m.classList.remove('open');
    }
  }

  async function get(path) {
    showLoading();
    try {
      const resp = await fetch(path, { cache: 'no-store' });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      return data;
    } finally {
      hideLoading();
    }
  }

  global.API = {
    kpi: () => get('/api/kpi'),
    risk: () => get('/api/risk-distribution'),
    scoreDist: () => get('/api/score-distribution'),
    classCompare: () => get('/api/class-compare'),
    trend: () => get('/api/trend'),
    students: (params) => get('/api/students?' + params),
    detail: (id) => get('/api/student-detail?id=' + id),
    metrics: () => get('/api/metrics'),
    classes: () => get('/api/classes'),
    logs: () => get('/api/logs'),
    retrain: () => get('/api/retrain'),
    exportCsv: () => get('/api/export'),
    health: () => get('/api/health'),
  };
})(window);
