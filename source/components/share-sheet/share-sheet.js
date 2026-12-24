const Poster = require('../../utils/poster-share');
const store = require('../../utils/store.js');
const Monthly = require('../../utils/monthly.js');
const Recap = require('../../utils/recap.js');
const RecapCards = require('../../utils/recap-cards.js');
const GZ = require('../../utils/engine.js');

Component({
  properties: {
    show: { type: Boolean, value: false },
    topInset: { type: Number, value: 0 },
    kind: { type: String, value: 'day' },
    recordId: { type: String, value: '' },
    week: { type: Number, value: 0 },
    ym: { type: String, value: '' },
    programId: { type: String, value: '' }
  },
  data: {
    activeKind: 'day',
    page: Recap.DEFAULT_PAGE,
    pages: Recap.PAGES.map(p => ({ id: p.id, label: p.short.replace(/^P\d+ /, '') })),
    theme: Recap.DEFAULT_THEME,
    themes: Recap.THEMES,
    hasData: false,
    emptyText: '',
    periods: [],
    periodIndex: 0,
    periodLabel: '',
    image: '',
    failed: false,
    saving: false
  },
  lifetimes: {
    detached() { this.reset(); }
  },
  observers: {
    'show, kind, recordId, week, ym': function (show) {
      if (!show) return this.reset();
      if (!this.getTabBar && !this._tabBarHidden && typeof wx !== 'undefined' && wx.hideTabBar) {
        this._tabBarHidden = true;
        wx.hideTabBar({ animation: false, fail() {} });
      }
      this._kind = this.properties.kind || 'day';
      this._recordId = this.properties.recordId || '';
      this._week = this.properties.week || null;
      this._ym = this.properties.ym || null;
      this._page = Recap.DEFAULT_PAGE;
      this._theme = store.loadShareTheme();
      this.rebuild();
    },
    programId: function () {
      if (this.properties.show) this.rebuild();
    }
  },
  methods: {
    ...Poster.actions,
    noop() {},
    reset() {
      this._job = this._payload = this._canvas = null;
      if (this._tabBarHidden && typeof wx !== 'undefined' && wx.showTabBar) {
        this._tabBarHidden = false;
        wx.showTabBar({ animation: false, fail() {} });
      }
    },
    onClose() {
      this.reset();
      this.triggerEvent('close');
    },
    onProfile() {
      this.onClose();
      wx.navigateTo({ url: '/pages/settings/settings' });
    },
    plan() {
      const raw = store.load();
      return GZ.planView(raw, this.properties.programId);
    },
    onKind(e) {
      const k = e.currentTarget.dataset.kind;
      if (k !== 'day' && k !== 'week' && k !== 'month') return;
      if (this.data.saving || k === this._kind) return;
      if (this._payload) {
        const synced = Recap.syncKindTarget(this.plan(), this._payload, k);
        if (k === 'day' && synced.id) this._recordId = synced.id;
        if (k === 'week' && synced.week) this._week = synced.week;
        if (k === 'month' && synced.ym) this._ym = synced.ym;
      }
      this._kind = k;
      this.rebuild();
    },
    onTheme(e) {
      const th = Recap.normTheme(e.currentTarget.dataset.theme);
      if (this.data.saving || th === this._theme) return;
      this._theme = store.saveShareTheme(th);
      this.paint();
    },
    onPage(e) {
      const pg = Recap.normPage(e.currentTarget.dataset.page);
      if (this.data.saving || pg === this._page) return;
      this._page = pg;
      this.paint();
    },
    onTouchStart(e) {
      if (e.touches && e.touches[0]) {
        this._sx = e.touches[0].clientX;
        this._sy = e.touches[0].clientY;
      }
    },
    onTouchEnd(e) {
      if (!e.changedTouches || !e.changedTouches[0] || this._sx == null) return;
      const dx = e.changedTouches[0].clientX - this._sx;
      const dy = e.changedTouches[0].clientY - this._sy;
      this._sx = null;
      if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
      const order = Recap.PAGES.map((p) => p.id);
      const cur = order.indexOf(Recap.normPage(this._page));
      const nxt = dx < 0 ? Math.min(order.length - 1, cur + 1) : Math.max(0, cur - 1);
      if (!this.data.saving && nxt !== cur) {
        this._page = order[nxt];
        this.paint();
      }
    },
    onPeriod(e) {
      const i = Number(e.detail.value);
      const key = (this._keys || [])[i];
      if (this.data.saving || !key) return;
      if (this._kind === 'week') { this._week = key; this._recordId = ''; this._ym = null; }
      else { this._ym = key; this._recordId = ''; this._week = null; }
      this.rebuild();
    },
    rebuild() {
      if (!this.properties.show) return;
      const db = this.plan();
      const kind = this._kind || 'day';
      let data = null;
      if (db) {
        if (kind === 'week') data = Recap.buildWeekRecap(db, this._week);
        else if (kind === 'month') data = Recap.buildMonthRecap(db, this._ym);
        else {
          data = Recap.buildSessionRecap(db, this._recordId);
          // 汇总器默认回退最近一次；明确指定的记录失效时不能展示另一张战报。
          if (data && this._recordId && data.recordId !== this._recordId) data = null;
        }
      }
      const emptyText = kind === 'month' ? '还没有可生成月报的训练' : kind === 'week' ? '还没有可生成周报的训练' : '这次没有可分享的训练';
      if (!data) {
        this._job = this._payload = this._canvas = null;
        this.setData({ activeKind: kind, hasData: false, emptyText, periods: [], periodLabel: '', image: '', saving: false });
        return;
      }
      if (kind === 'day' && data.recordId) {
        this._recordId = data.recordId;
        this._week = data.week;
        if (data.date) this._ym = data.date.slice(0, 7);
      }
      let periods = [], keys = [], periodIndex = 0, periodLabel = data.date || '';
      if (kind === 'week') {
        keys = data.weeks || [];
        periods = keys.map((w) => GZ.weekText(w, db.params));
        periodIndex = Math.max(0, keys.indexOf(data.week));
        periodLabel = data.weekText;
        this._week = data.week;
      } else if (kind === 'month') {
        keys = data.months || [];
        periods = keys.map((m) => Monthly.ymText(m));
        periodIndex = Math.max(0, keys.indexOf(data.ym));
        periodLabel = Monthly.ymText(data.ym);
        this._ym = data.ym;
      }
      this._keys = keys;
      this._payload = data;
      this.paint({ ...Poster.options(), activeKind: kind, hasData: true, periods, periodIndex, periodLabel });
    },
    onRetry() { this.paint(); },
    paint(patch = {}) {
      if (!this._payload) return;
      const job = this._job = {};
      const current = () => job === this._job;
      const fail = () => { if (current()) this.setData({ failed: true }); };
      this.setData({ ...patch, theme: this._theme, page: this._page, image: '', saving: false, failed: false }, () => {
        if (!current()) return;
        this.createSelectorQuery().select('#poster').fields({ node: true }).exec(res => {
          if (!current()) return;
          this._canvas = res && res[0] && res[0].node;
          if (!this._canvas) return fail();
          this.renderImage(this._page, current, image => this.setData({ image }), fail);
        });
      });
    },
    renderImage(page, current, done, fail) {
      const canvas = this._canvas;
      const { W, H } = RecapCards;
      RecapCards.drawRecapCard(canvas, this._payload, page, this._theme).then(() => {
        if (!current()) return;
        wx.canvasToTempFilePath({
          canvas, width: W, height: H, destWidth: W, destHeight: H, fileType: 'png',
          success: r => { if (current()) r.tempFilePath ? done(r.tempFilePath) : fail(); },
          fail
        }, this);
      }).catch(fail);
    },
    onSaveAll() {
      this.saveImages((current, finish) => {
        const next = i => {
          if (!current()) return;
          if (i === Recap.PAGES.length) return finish('已保存全套 3 张');
          const page = Recap.PAGES[i].id;
          const save = path => Poster.save(path, current, () => next(i + 1), finish);
          if (page === this._page) save(this.data.image);
          else this.renderImage(page, current, save, () => finish('导出失败，请重试'));
        };
        next(0);
      });
    },
    onCopy() {
      const data = this._payload;
      if (!data || !data.captions) return;
      wx.setClipboardData({
        data: data.captions.concise,
        success: () => wx.showToast({ title: '配文已复制', icon: 'none' }),
        fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' })
      });
    }
  }
});
