const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const app = getApp();

Page({
  data: { vm: null, ovIdx: 0, share: { show: false, kind: 'day', recordId: '', week: 0, ym: '' } },
  onShow() {
    this.refresh();
    const g = app.globalData;
    if (g && g.shareRecordId) {
      const id = g.shareRecordId;
      g.shareRecordId = null;
      this.setData({ share: { show: true, kind: 'day', recordId: id, week: 0, ym: '' } });
    }
  },
  refresh() {
    const db = store.load();
    this.logs = GZ.buildReview(db).logs;
    this.setData({ vm: GZ.buildPlan(db, { cycle: this.cycle }) });
  },
  onCycle(e) {
    const d = Number(e.currentTarget.dataset.d), vm = this.data.vm;
    const next = vm.cycle + d;
    if (next < 1 || next > vm.maxCycle) return;
    this.cycle = next;
    this.setData({ vm: GZ.buildPlan(store.load(), { cycle: next }) });
  },
  goNext(e) { app.globalData.gotoDay = e.currentTarget.dataset.day; wx.switchTab({ url: '/pages/train/train' }); },
  onOv(e) { this.setData({ ovIdx: Number(e.currentTarget.dataset.i) }); },
  onCell(e) {
    const c = e.currentTarget.dataset.c;
    if (c.status === 'done') {
      if (c.recordId) {
        this.setData({ 'share.show': false });
        wx.navigateTo({ url: '/pages/session-detail/session-detail?id=' + encodeURIComponent(c.recordId) });
      }
      return;
    }
    if (c.status === 'next' || c.status === 'ready') {
      app.globalData.gotoDay = c.day;
      wx.switchTab({ url: '/pages/train/train' });
    } else {
      wx.showToast({ title: '理想推演：假设每次都加重', icon: 'none' });
    }
  },
  openShare(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ share: { show: true, kind: 'day', recordId: id, week: 0, ym: '' } });
  },
  closeShare() { this.setData({ 'share.show': false }); },
  editRecord(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },
  noop() {}
});
