// 全局写操作微信登录门禁：未登录时挂起写操作并弹出 <auth-sheet>，授权完成后自动续行。
const cloud = require('./cloud.js');

function defaultData() {
  return {
    show: false,
    title: '微信登录以保存训练数据',
    reason: '授权微信头像与昵称后，自动同步云端训练计划、历史记录与战报名片'
  };
}

function openSheet(pageInst, opts) {
  opts = opts || {};
  if (!pageInst || typeof pageInst.setData !== 'function') return;
  pageInst.setData({
    authSheet: {
      show: true,
      title: opts.title || '微信登录以保存训练数据',
      reason: opts.reason || '授权微信头像与昵称后，自动同步云端训练计划、历史记录与战报名片'
    }
  });
}

function requireLogin(pageInst, onAuthed, opts) {
  if (cloud.isSignedIn()) {
    if (typeof onAuthed === 'function') return onAuthed();
    return true;
  }
  if (!pageInst || typeof pageInst.setData !== 'function') return false;
  pageInst._authPending = {
    fn: typeof onAuthed === 'function' ? onAuthed : null,
    opts: opts || {}
  };
  openSheet(pageInst, opts);
  return false;
}

function handleSuccess(pageInst, detail) {
  if (!pageInst) return;
  const pending = pageInst._authPending;
  pageInst._authPending = null;
  if (typeof pageInst.setData === 'function') {
    pageInst.setData({ 'authSheet.show': false });
  }
  if (typeof pageInst.refresh === 'function' && !(pending && pending.opts && pending.opts.skipRefreshBeforeResume)) {
    try { pageInst.refresh(); } catch (e) {}
  }
  if (pending && typeof pending.fn === 'function') {
    return pending.fn(detail || {});
  }
}

function handleClose(pageInst) {
  if (!pageInst) return;
  const hadPending = !!pageInst._authPending;
  pageInst._authPending = null;
  if (typeof pageInst.setData === 'function') {
    pageInst.setData({ 'authSheet.show': false });
  }
  // 若被拦截前 UI 控件（如 switch / input）已经乐观改变，取消后通过 refresh 还原未登录态显示
  if (hadPending && typeof pageInst.refresh === 'function') {
    try { pageInst.refresh(); } catch (e) {}
  }
}

module.exports = {
  defaultData,
  openSheet,
  requireLogin,
  handleSuccess,
  handleClose
};
