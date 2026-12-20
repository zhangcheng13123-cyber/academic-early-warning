/* ============================================================
   auth.js 账号登录与切换（纯前端演示，状态存 localStorage）
   本地版与 GitHub Pages 静态版通用；不做界面鉴权拦截，
   仅演示登录 / 切换账号 / 退出登录的完整交互。
   ============================================================ */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const KEY = 'ew.session.user';

  /* 演示账号：用户名、姓名、角色、头像字、密码 */
  const ACCOUNTS = [
    { user: 'admin',   name: '教学管理员', role: '教务运行的分析视图', avatar: '教', pwd: '123456' },
    { user: 'teacher', name: '任课教师',   role: '所带班级的教学跟踪', avatar: '师', pwd: '123456' },
    { user: 'dean',    name: '教务处长',   role: '全校层面的教学监控', avatar: '务', pwd: '123456' },
  ];

  let current = null;

  function read() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function write(user) {
    try { user ? localStorage.setItem(KEY, user) : localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ }
  }
  function find(user) { return ACCOUNTS.find(a => a.user === user) || null; }

  function flash(msg) {
    let el = $('#authFlash');
    if (!el) {
      el = document.createElement('div');
      el.id = 'authFlash';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);' +
        'z-index:200;padding:9px 18px;border-radius:6px;background:#1f2a3a;color:#fff;' +
        'font-size:12.5px;box-shadow:0 8px 24px rgba(13,21,38,.25);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 2200);
  }

  function render() {
    const a = current ? find(current) : null;
    $('#userAvatar').textContent = a ? a.avatar : '游';
    $('#userName').textContent = a ? a.name : '未登录';
    $('#userRole').textContent = a ? a.role : '点击登录账号';
    const list = $('#userPopList');
    list.innerHTML = ACCOUNTS.map(x => {
      const on = a && x.user === a.user;
      return '<button class="user-pop-item' + (on ? ' active' : '') + '" type="button" data-user="' + x.user + '">' +
        '<span class="mini-avatar">' + x.avatar + '</span>' +
        '<span class="meta"><b>' + x.name + '</b><span>' + x.role + '</span></span>' +
        (on ? '<span class="tick">✓</span>' : '') + '</button>';
    }).join('');
    list.querySelectorAll('.user-pop-item').forEach(btn => {
      btn.onclick = () => { setUser(btn.dataset.user); closePop(); };
    });
    $('#btnSwitch').textContent = a ? '切换账号' : '登录';
    $('#btnLogout').style.display = a ? '' : 'none';
  }

  function setUser(user) {
    current = user;
    write(user);
    render();
    const a = find(user);
    if (a) flash('已切换至 ' + a.name);
  }

  function closePop() { $('#topUser').classList.remove('open'); }
  function openLogin() {
    closePop();
    $('#loginError').classList.remove('show');
    $('#loginError').textContent = '';
    $('#loginUser').value = '';
    $('#loginPwd').value = '';
    $('#loginMask').classList.add('open');
    setTimeout(() => $('#loginUser').focus(), 30);
  }
  function closeLogin() { $('#loginMask').classList.remove('open'); }

  function submit() {
    const u = $('#loginUser').value.trim();
    const p = $('#loginPwd').value.trim();
    const err = $('#loginError');
    const a = ACCOUNTS.find(x => x.user === u);
    if (!a || a.pwd !== p) {
      err.textContent = a ? '密码错误，请重新输入。' : '用户名不存在，请使用演示账号登录。';
      err.classList.add('show');
      return;
    }
    closeLogin();
    setUser(a.user);
    flash('欢迎回来，' + a.name);
  }

  function bind() {
    $('#userTrigger').onclick = e => { e.stopPropagation(); $('#topUser').classList.toggle('open'); };
    document.addEventListener('click', e => { if (!e.target.closest('#topUser')) closePop(); });
    $('#btnSwitch').onclick = openLogin;
    $('#btnLogout').onclick = () => {
      current = null; write(null); render(); closePop(); flash('已退出登录');
    };
    $('#loginClose').onclick = closeLogin;
    $('#loginCancel').onclick = closeLogin;
    $('#loginOk').onclick = submit;
    $('#loginMask').onclick = e => { if (e.target.id === 'loginMask') closeLogin(); };
    $('#loginPwd').onkeydown = e => { if (e.key === 'Enter') submit(); };
    $('#loginUser').onkeydown = e => { if (e.key === 'Enter') $('#loginPwd').focus(); };
    /* 登录弹窗打开时拦截 ESC，避免触发app.js的“返回上一页” */
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#loginMask').classList.contains('open')) {
        e.stopImmediatePropagation();
        closeLogin();
      }
    }, true);
  }

  function init() {
    if (!$('#topUser')) return;
    current = read() || 'admin';   /* 默认以教学管理员身份进入，保持原有展示 */
    write(current);
    bind();
    render();
    document.title = '学业预警与动态评价平台 · ' + (current ? find(current).name : '未登录');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.Auth = { init: init, current: () => current };
})();
