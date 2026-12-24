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

// 只记在页面实例上；从「今天」主动进入首练时，沿用入口刚确认过的选择。
function guestAllowed(page, version) {
  if (page._guestVersion === version) return true;
  if (page.route !== 'pages/onboarding/onboarding' || typeof getCurrentPages !== 'function') return false;
  const stack = getCurrentPages();
  const from = stack[stack.length - 2];
  return stack[stack.length - 1] === page && from && from.route === 'pages/train/train' && from._guestVersion === version;
}

function browse(page, action, inputKey) {
  if (page.data.authSheet.show) return;
  const version = cloud.getSessionVersion();
  if (cloud.isSignedIn() || guestAllowed(page, version)) return action && action();
  // 输入值已经更新，取消也不回滚；同一输入框不逐字弹窗。
  if (inputKey) {
    const last = page._promptedInput;
    if (last && last.version === version && last.key === inputKey) return;
    page._promptedInput = { version, key: inputKey };
    if (wx.hideKeyboard) wx.hideKeyboard();
  }
  page._authPending = { browse: action, version };
  openSheet(page, { allowGuest: true });
}

// 只包装明确列出的浏览事件；生命周期、返回、关闭和写操作不走游客续行。
function withGuestPrompts(actions, page) {
  actions.forEach((key) => {
    const action = page[key];
    page[key] = function (event) {
      return browse(this, () => action.call(this, event));
    };
  });
  return page;
}

function suggestOnInput(page, key) {
  browse(page, null, key);
}

function requireLogin(pageInst, onAuthed, opts) {
  if (cloud.isSignedIn()) {
    return true;
  }
  if (!pageInst || typeof pageInst.setData !== 'function' || pageInst.data.authSheet.show) return false;
  pageInst._authPending = {
    version: cloud.getSessionVersion(),
    fn: typeof onAuthed === 'function' ? onAuthed : null,
    opts: opts || {}
  };
  openSheet(pageInst, { ...opts, allowGuest: false });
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
  if (!pending || pending.version !== cloud.getSessionVersion()) return;
  if (pending.browse) return pending.browse();
  if (typeof pending.fn === 'function') {
    return pending.fn(detail || {});
  }
}

function handleClose(pageInst, detail) {
  if (!pageInst || !pageInst.data.authSheet.show) return;
  const pending = pageInst._authPending;
  pageInst._authPending = null;
  if (typeof pageInst.setData === 'function') {
    pageInst.setData({ 'authSheet.show': false });
  }
  if (pending && 'browse' in pending) {
    if (!detail || detail.continueAsGuest !== true || pending.version !== cloud.getSessionVersion()) return;
    pageInst._guestVersion = pending.version;
    return pending.browse && pending.browse();
  }
  // 若被拦截前 UI 控件（如 switch / input）已经乐观改变，取消后通过 refresh 还原未登录态显示
  if (pending && typeof pageInst.refresh === 'function') {
    try { pageInst.refresh(); } catch (e) {}
  }
}

module.exports = {
  defaultData,
  browse,
  withGuestPrompts,
  suggestOnInput,
  openSheet,
  requireLogin,
  handleSuccess,
  handleClose
};
