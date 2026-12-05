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
  data: { swap: null, progression: 'gzclp' },

  onLoad() { this.sync(); },
  onShow() { this.sync(); },
  onUnload() {
    const host = trainHost();
    if (host && host.swapState && host.swapState.show) {
      host.closeSwap();
    }
  },

  sync() {
    const host = trainHost();
    if (!host || !host.swapState) return;
    host.renderSwap();
    const vm = host.data.vm;
    this.setData({
      swap: host.swapState,
      progression: (vm && vm.progression) || 'gzclp'
    });
  },

  swapQ(e) {
    const host = trainHost();
    if (!host) return;
    host.swapQ(e);
    this.setData({ swap: host.swapState });
  },
  swapTier(e) {
    const host = trainHost();
    if (!host) return;
    host.swapTier(e);
    this.setData({ swap: host.swapState });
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
    this.setData({ swap: host.swapState });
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
