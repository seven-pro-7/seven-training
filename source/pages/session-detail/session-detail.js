const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const authGate = require('../../utils/auth-gate.js');

Page({
  data: {
    detail: null,
    readOnly: false,
    viewPid: '',
    shareOpen: false,
    authSheet: authGate.defaultData()
  },

  onLoad(opts) {
    this.recordId = opts && opts.id ? decodeURIComponent(opts.id) : '';
    this.viewPid = opts && opts.pid ? decodeURIComponent(opts.pid) : '';
    this.refresh();
  },

  onShow() { this.refresh(); },

  refresh() {
    if (!this.recordId) return;
    const rawDb = store.load();
    const activePid = GZ.activePid(rawDb);
    const activeProg = (rawDb.programs || []).find((p) => p.id === activePid);
    const targetPid = this.viewPid || activePid;
    const viewDb = targetPid && GZ.planView ? (GZ.planView(rawDb, targetPid) || rawDb) : rawDb;
    const logs = GZ.buildReview(viewDb).logs || [];
    const detail = logs.find((l) => l.id === this.recordId) || null;
    const rec = GZ.getRecord(rawDb, this.recordId);
    const recPid = rec ? GZ.recPid(rec) : targetPid;
    const readOnly = (recPid !== activePid) || (activeProg && activeProg.status === 'ended');
    this.setData({ detail, readOnly: !!readOnly, viewPid: targetPid });
  },

  openExDetail(e) {
    const name = e.currentTarget.dataset.name;
    if (!name) return;
    const pid = this.data.viewPid ? ('&pid=' + encodeURIComponent(this.data.viewPid)) : '';
    wx.navigateTo({ url: '/pages/exercise-detail/exercise-detail?name=' + encodeURIComponent(name) + pid });
  },

  openShare() {
    if (!this.data.detail) return;
    this.setData({ shareOpen: true });
  },

  closeShare() {
    this.setData({ shareOpen: false });
  },

  editRecord() {
    const d = this.data.detail;
    if (!d || this.data.readOnly) {
      wx.showToast({ title: '非当前计划记录仅支持查看', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(d.id) });
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose() { authGate.handleClose(this); },

  deleteRecord() {
    const d = this.data.detail;
    if (!d || this.data.readOnly) {
      wx.showToast({ title: '非当前计划记录仅支持查看', icon: 'none' });
      return;
    }
    if (!authGate.requireLogin(this, () => this.deleteRecord(), {
      title: '删除训练记录前，请先微信登录',
      reason: '需要验证微信账号身份后才能同步删除云端记录'
    })) return;
    wx.showModal({
      title: '删除这条训练记录？',
      content: '删除后该计划的后续建议重量会自动重算，无法撤销。',
      confirmText: '删除',
      confirmColor: '#DC2626',
      success: (res) => {
        if (!res.confirm) return;
        const db = store.load();
        GZ.deleteRecord(db, d.id);
        store.save(db);
        wx.showToast({ title: '已删除', icon: 'none' });
        wx.navigateBack();
      }
    });
  }
});
