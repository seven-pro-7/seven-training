const GZ = require('../../utils/engine');
const Guide = require('../../utils/mini-exercise-guide');
const app = getApp();

function trainHost() {
  if (app.globalData && app.globalData.trainHost) return app.globalData.trainHost;
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  for (let i = pages.length - 1; i >= 0; i--) {
    if (pages[i] && pages[i].route === 'pages/train/train') return pages[i];
  }
  return null;
}

Page({
  data: { swap: null, rows: [], thumbs: {}, guide: null },

  onShow() { this.sync(true); },
  onUnload() {
    const host = trainHost();
    if (host && host.swapState && host.swapState.show) {
      host.closeSwap();
    }
  },

  sync(refreshRows) {
    const host = trainHost();
    if (!host || !host.swapState) return;
    const db = host.db(), swap = host.swapState;
    const patch = { swap };
    if (refreshRows) {
      const lib = GZ.buildLibrary(db, { category: swap.category, fit: swap.fit, q: swap.q, current: swap.curName });
      patch.rows = Guide.list(this, lib.list);
    }
    if (swap.sel && (!this.data.guide || this.data.guide.name !== swap.sel)) {
      patch.guide = Guide.detail(swap.sel, GZ.libFindIn(db, swap.sel));
    }
    this.setData(patch);
  },

  swapQ(e) {
    const host = trainHost();
    if (!host) return;
    host.swapState.q = e.detail.value;
    host.persistOpen();
    this.sync(true);
  },
  swapFit(e) {
    const host = trainHost();
    if (!host || host.swapState.category.locked) return;
    host.swapState.fit = e.currentTarget.dataset.fit;
    host.persistOpen();
    this.sync(true);
  },
  swapPick(e) {
    const host = trainHost();
    if (!host || !host.swapState) return;
    const name = e.currentTarget.dataset.name;
    if (name === host.swapState.curName) {
      host.closeSwap();
      wx.navigateBack();
      return;
    }
    host.swapPick(e);
    this.sync(false);
  },
  swapScope(e) {
    const host = trainHost();
    if (!host) return;
    host.swapScope(e);
    this.setData({ 'swap.scope': host.swapState.scope });
  },
  swapWeight(e) {
    const host = trainHost();
    if (!host) return;
    host.swapWeight(e);
    this.setData({ 'swap.weight': host.swapState.weight });
  },
  swapRestore() {
    const host = trainHost();
    if (!host) return;
    host.swapRestore(() => { wx.navigateBack(); });
  },
  swapConfirm() {
    const host = trainHost();
    if (!host) return;
    host.swapConfirm(() => { wx.navigateBack(); });
  }
});
