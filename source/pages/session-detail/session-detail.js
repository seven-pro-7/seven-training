const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const app = getApp();

Page({
  data: { detail: null },

  onLoad(opts) {
    this.recordId = opts && opts.id ? decodeURIComponent(opts.id) : '';
    this.refresh();
  },
  onShow() { this.refresh(); },

  refresh() {
    if (!this.recordId) return;
    const logs = GZ.buildReview(store.load()).logs || [];
    const detail = logs.find((l) => l.id === this.recordId) || null;
    this.setData({ detail });
  },

  openShare() {
    const d = this.data.detail;
    if (!d) return;
    app.globalData.shareRecordId = d.id;
    wx.navigateBack();
  },

  editRecord() {
    const d = this.data.detail;
    if (!d) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(d.id) });
  }
});
