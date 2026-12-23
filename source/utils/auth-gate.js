// 浏览可选登录，写入必须登录。一次弹窗只保留触发它的操作。
const cloud = require('./cloud.js');

function defaultData() {
  return {
    show: false,
    allowGuest: false,
    title: '登录后使用完整功能',
    reason: '用微信登录，保存训练计划、同步训练记录，换设备也能接着练。'
  };
}

function openSheet(pageInst, opts) {
  opts = opts || {};
  if (!pageInst || typeof pageInst.setData !== 'function') return;
  const sheet = defaultData();
  sheet.show = true;
  sheet.allowGuest = !!opts.allowGuest;
  if (opts.title) sheet.title = opts.title;
  if (opts.reason) sheet.reason = opts.reason;
  pageInst.setData({ authSheet: sheet });
}

// 只包装明确列出的浏览事件；生命周期、返回、关闭和写操作不走游客续行。
function withGuestPrompts(actions, page) {
  actions.forEach((key) => {
    const action = page[key];
    page[key] = function (event) {
      if (cloud.isSignedIn()) return action.call(this, event);
      if (this.data.authSheet.show) return;
      this._authPending = { browse: () => action.call(this, event) };
      openSheet(this, { allowGuest: true });
    };
  });
  return page;
}

// 输入时保留已填内容，同一输入框不逐字弹窗。
function suggestOnInput(page, key) {
  if (cloud.isSignedIn() || page.data.authSheet.show || page._promptedInput === key) return;
  page._promptedInput = key;
  if (wx.hideKeyboard) wx.hideKeyboard();
  openSheet(page, { allowGuest: true });
}

function requireLogin(pageInst, onAuthed, opts) {
  if (cloud.isSignedIn()) {
    return true;
  }
  if (!pageInst || typeof pageInst.setData !== 'function' || pageInst.data.authSheet.show) return false;
  pageInst._authPending = {
    fn: typeof onAuthed === 'function' ? onAuthed : null,
    opts: opts || {}
  };
  openSheet(pageInst, opts);
  return false;
}

function handleSuccess(pageInst, detail) {
  if (!pageInst || !cloud.isSignedIn() || !pageInst.data.authSheet.show) return;
  const pending = pageInst._authPending;
  pageInst._authPending = null;
  if (typeof pageInst.setData === 'function') {
    pageInst.setData({ 'authSheet.show': false });
  }
  if (typeof pageInst.refresh === 'function' && !(pending && pending.opts && pending.opts.skipRefreshBeforeResume)) {
    try { pageInst.refresh(); } catch (e) {}
  }
  if (pending && pending.browse) return pending.browse();
  if (pending && typeof pending.fn === 'function') {
    return pending.fn(detail || {});
  }
}

function handleClose(pageInst, detail) {
  if (!pageInst) return;
  const pending = pageInst._authPending;
  pageInst._authPending = null;
  if (typeof pageInst.setData === 'function') {
    pageInst.setData({ 'authSheet.show': false });
  }
  // 若被拦截前 UI 控件（如 switch / input）已经乐观改变，取消后通过 refresh 还原未登录态显示
  if (pending && pending.browse) {
    if (detail && detail.continueAsGuest) return pending.browse();
    return;
  }
  if (pending && typeof pageInst.refresh === 'function') {
    try { pageInst.refresh(); } catch (e) {}
  }
}

module.exports = {
  defaultData,
  withGuestPrompts,
  suggestOnInput,
  openSheet,
  requireLogin,
  handleSuccess,
  handleClose
};
