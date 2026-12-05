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
  data: { vm: null, date: '', dateText: '', bw: '', note: '' },

  onLoad() { this.sync(); },
  onShow() { this.sync(); },
  onUnload() {
    const host = trainHost();
    if (host) {
      host.menuOpen = false;
      host.persistOpen();
    }
  },

  sync() {
    const host = trainHost();
    if (!host) return;
    this.setData({
      vm: host.data.vm,
      date: host.date || host.data.date || '',
      dateText: host.data.dateText || '',
      bw: host.bw != null ? host.bw : (host.data.bw || ''),
      note: host.note != null ? host.note : (host.data.note || '')
    });
  },

  onDay(e) {
    const host = trainHost();
    if (!host) return;
    host.onDay(e);
    this.sync();
  },
  onDeload(e) {
    const host = trainHost();
    if (!host) return;
    host.onDeload(e);
    this.sync();
  },
  onDate(e) {
    const host = trainHost();
    if (!host) return;
    host.onDate(e);
    this.sync();
  },
  onBw(e) {
    const host = trainHost();
    if (host) host.onBw(e);
    this.setData({ bw: e.detail.value });
  },
  onNote(e) {
    const host = trainHost();
    if (host) host.onNote(e);
    this.setData({ note: e.detail.value });
  },
  onDone() { wx.navigateBack(); },
  cancelEdit() {
    const host = trainHost();
    if (host) host.cancelEdit();
    wx.navigateBack();
  }
});
