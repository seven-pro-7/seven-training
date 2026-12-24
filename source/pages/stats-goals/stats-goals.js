const GZ = require('../../utils/engine.js');
const RecapCards = require('../../utils/recap-cards.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const { buildGoalsHub } = require('../../utils/stats-goals.js');

const THEME_OPT = [
  { id: 'dark', label: '深黑' },
  { id: 'light', label: '浅白' }
];

Page(authGate.withGuestPrompts(['goPlan'], {
  data: {
    authSheet: authGate.defaultData(),
    ready: false,
    bootLoading: false,
    hasPlan: false,
    gtab: 0, // 0 = 目标挑战, 1 = 已获荣誉
    goals: null,
    periodCards: [],
    nextTargets: [],
    honors: [],
    periodSheetOpen: false,
    periodSheetScope: 'week',
    periodSheetTitle: '',
    periodSheetIsCustom: false,
    periodSheetOptions: [],
    badgeOpen: false,
    badgeItem: null,
    badgeTheme: 'dark',
    badgeThemes: THEME_OPT,
    badgeDrawing: false
  },

  noop() {},

  onLoad(opts = {}) {
    this.setData({ gtab: Number(opts.gtab) === 1 ? 1 : 0 });
    this._firstShow = true;
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (!evt) return;
      if (evt.dataChanged || (this.data.bootLoading && (evt.type === 'synced' || evt.type === 'error' || evt.type === 'logout'))) {
        this.refresh();
      }
    });
    this.refresh();
  },

  onShow() {
    if (this._firstShow) this._firstShow = false;
    else this.refresh();
  },

  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  refresh() {
    const db = store.load();
    if (!db.days || !db.days.length) {
      const bootLoading = !!(cloud.isSignedIn() && cloud.isBootstrapping());
      this.setData({
        ready: true, bootLoading, hasPlan: false,
        goals: null, periodCards: [], nextTargets: [], honors: [],
        periodSheetOpen: false, periodSheetOptions: [], badgeOpen: false, badgeItem: null
      });
      return;
    }
    const { periodCards, nextTargets, honors, ...goals } = buildGoalsHub(db);
    this.setData({
      ready: true, bootLoading: false, hasPlan: true,
      goals, periodCards, nextTargets, honors
    });
  },

  // ---------- 目标页两栏与自定义周期挑战 ----------
  onGtab(e) {
    const raw = e.currentTarget.dataset.t;
    const gtab = (Number(raw) === 1 || raw === 'honors' || raw === 'lit') ? 1 : 0;
    this.setData({ gtab });
  },

  openPeriodSheet(e) {
    const scope = e.currentTarget.dataset.scope === 'month' ? 'month' : 'week';
    const card = this.data.periodCards.find(c => c.scope === scope);
    if (!card || !card.alternatives || !card.alternatives.length) return;
    this.setData({
      periodSheetOpen: true,
      periodSheetScope: scope,
      periodSheetTitle: scope === 'month' ? '换一个本月挑战' : '换一个本周挑战',
      periodSheetIsCustom: !!card.isCustom,
      periodSheetOptions: card.alternatives
    });
  },

  closePeriodSheet() {
    this.setData({ periodSheetOpen: false });
  },

  pickPeriodChallenge(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const opt = (this.data.periodSheetOptions || [])[idx];
    if (!opt) return;
    const scope = this.data.periodSheetScope === 'month' ? 'month' : 'week';
    const db = store.load();
    db.goals = GZ.normalizeGoals ? GZ.normalizeGoals(db.goals) : Object.assign({ pinned: [], periodOverrides: { week: null, month: null } }, db.goals || {});
    db.goals.periodOverrides = Object.assign({ week: null, month: null }, db.goals.periodOverrides || {});
    db.goals.periodOverrides[scope] = { key: opt.key, kind: opt.kind, target: opt.target };
    store.save(db);
    this.setData({ periodSheetOpen: false });
    this.refresh();
    wx.showToast({ title: '已切换为：' + opt.title, icon: 'none' });
  },

  resetPeriodChallenge() {
    const scope = this.data.periodSheetScope === 'month' ? 'month' : 'week';
    const db = store.load();
    db.goals = GZ.normalizeGoals ? GZ.normalizeGoals(db.goals) : Object.assign({ pinned: [], periodOverrides: { week: null, month: null } }, db.goals || {});
    db.goals.periodOverrides = Object.assign({ week: null, month: null }, db.goals.periodOverrides || {});
    db.goals.periodOverrides[scope] = null;
    store.save(db);
    this.setData({ periodSheetOpen: false });
    this.refresh();
    wx.showToast({ title: '已恢复系统推荐目标', icon: 'none' });
  },

  // ---------- 成就纪念卡 ----------
  openBadgeCard(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = (this.data.honors || [])[idx];
    if (!item) return;
    this.setData({ badgeOpen: true, badgeItem: item, badgeDrawing: true }, () => this.drawBadge());
  },

  closeBadgeCard() {
    this.setData({ badgeOpen: false, badgeItem: null });
  },

  onBadgeTheme(e) {
    const badgeTheme = e.currentTarget.dataset.id;
    if (badgeTheme === this.data.badgeTheme) return;
    this.setData({ badgeTheme, badgeDrawing: true }, () => this.drawBadge());
  },

  drawBadge() {
    const item = this.data.badgeItem;
    if (!item || !RecapCards.drawBadgeCard) return;
    const q = wx.createSelectorQuery().in(this);
    q.select('#c_badge').fields({ node: true }).exec(async (res) => {
      const node = res && res[0] && res[0].node;
      if (!node) {
        this.setData({ badgeDrawing: false });
        return;
      }
      this._badgeCanvas = node;
      try {
        await RecapCards.drawBadgeCard(node, item, this.data.badgeTheme);
      } catch (err) {
        // ignore canvas error in non-GUI env
      }
      this.setData({ badgeDrawing: false });
    });
  },

  saveBadgeCard() {
    if (!this._badgeCanvas) return;
    wx.canvasToTempFilePath({
      canvas: this._badgeCanvas,
      fileType: 'png',
      quality: 1,
      success: (res) => {
        wx.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => wx.showToast({ title: '纪念卡已存相册', icon: 'none' }),
          fail: () => wx.showToast({ title: '请在设置里开启相册权限', icon: 'none' })
        });
      },
      fail: () => wx.showToast({ title: '生成图片失败', icon: 'none' })
    });
  }
}));
