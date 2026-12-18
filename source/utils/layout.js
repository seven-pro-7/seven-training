'use strict';

function readWindowInfo() {
  if (typeof wx === 'undefined') return {};
  try {
    if (typeof wx.getWindowInfo === 'function') return wx.getWindowInfo() || {};
  } catch (e) {}
  try {
    if (typeof wx.getSystemInfoSync === 'function') return wx.getSystemInfoSync() || {};
  } catch (e) {}
  return {};
}

function readMenuButton() {
  if (typeof wx === 'undefined' || typeof wx.getMenuButtonBoundingClientRect !== 'function') return null;
  try {
    var rect = wx.getMenuButtonBoundingClientRect();
    if (rect && rect.height > 0 && rect.bottom > 0) return rect;
  } catch (e) {}
  return null;
}

/**
 * 计算自定义导航栏页面（navigationStyle: "custom"）的安全区与胶囊避让高度（单位 px）。
 * - topInset：主内容区顶部内边距，确保灵动岛与微信胶囊完全不被遮挡
 * - navTop / navHeight：供单动作记组页顶部返回栏与微信胶囊水平居中对齐
 * - menuRightInset：胶囊右侧预留宽度，避免顶部右端操作按钮被微信胶囊遮挡
 */
function getCustomNavMetrics() {
  var win = readWindowInfo();
  var menu = readMenuButton();
  var statusBar = Number(win.statusBarHeight) || 44;
  var screenWidth = Number(win.screenWidth || win.windowWidth) || 375;

  var navTop = menu ? Math.round(menu.top) : Math.round(statusBar + 6);
  var navHeight = menu ? Math.round(menu.height) : 32;
  var capsuleBottom = menu ? Math.round(menu.bottom) : (navTop + navHeight);
  var topInset = Math.max(capsuleBottom + 10, statusBar + 48);
  var menuRightInset = menu && menu.left > 0
    ? Math.max(96, Math.round(screenWidth - menu.left + 12))
    : 100;

  return {
    statusBarHeight: Math.round(statusBar),
    navTop: navTop,
    navHeight: navHeight,
    capsuleBottom: capsuleBottom,
    topInset: topInset,
    menuRightInset: menuRightInset
  };
}

module.exports = {
  getCustomNavMetrics: getCustomNavMetrics
};
