const store = require('../../utils/store.js');
const Monthly = require('../../utils/monthly.js');
const Recap = require('../../utils/recap.js');
const RecapCards = require('../../utils/recap-cards.js');
const GZ = require('../../utils/engine.js');

Component({
  properties: {
    show: { type: Boolean, value: false },
    kind: { type: String, value: 'day' },
    recordId: { type: String, value: '' },
    week: { type: Number, value: 0 },
    ym: { type: String, value: '' },
    programId: { type: String, value: '' }
  },
  data: {
    title: '小红书训练战报',
    activeKind: 'day',
    page: Recap.DEFAULT_PAGE,
    pages: Recap.PAGES,
    theme: Recap.DEFAULT_THEME,
    themes: Recap.THEMES,
    hasData: true,
    emptyText: '',
    periods: [],
    periodIndex: 0,
    periodLabel: '',
    artW: 240,
    artH: 320,
    ready: false
  },
  lifetimes: {
    detached() {
      if (this._tabBarHidden && typeof wx !== 'undefined' && wx.showTabBar) {
        this._tabBarHidden = false;
        wx.showTabBar({ animation: false, fail() {} });
      }
    }
  },
  observers: {
    'show, kind, recordId, week, ym': function (show) {
      if (!show) {
        if (this._tabBarHidden && typeof wx !== 'undefined' && wx.showTabBar) {
          this._tabBarHidden = false;
          wx.showTabBar({ animation: false, fail() {} });
        }
        return;
      }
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
    noop() {},
    onClose() { this.triggerEvent('close'); },
    onProfile() {
      if (this._tabBarHidden && typeof wx !== 'undefined' && wx.showTabBar) {
        this._tabBarHidden = false;
        wx.showTabBar({ animation: false, fail() {} });
      }
      this.triggerEvent('close');
      wx.navigateTo({ url: '/pages/settings/settings' });
    },
    onKind(e) {
      const k = e.currentTarget.dataset.kind;
      if (k !== 'day' && k !== 'week' && k !== 'month') return;
      if (k === this._kind) return;
      if (this._payload && Recap.syncKindTarget) {
        const synced = Recap.syncKindTarget(store.load(), this._payload, k);
        if (k === 'day' && synced.id) this._recordId = synced.id;
        if (k === 'week' && synced.week) this._week = synced.week;
        if (k === 'month' && synced.ym) this._ym = synced.ym;
      }
      this._kind = k;
      this.rebuild();
    },
    onTheme(e) {
      const th = Recap.normTheme(e.currentTarget.dataset.theme);
      if (th === this._theme) return;
      this._theme = store.saveShareTheme(th);
      this.setData({ theme: this._theme, ready: false }, () => this.paint());
    },
    onPage(e) {
      const pg = Recap.normPage(e.currentTarget.dataset.page);
      if (pg === this._page) return;
      this._page = pg;
      this.setData({ page: this._page, ready: false }, () => this.paint());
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
      if (nxt !== cur) {
        this._page = order[nxt];
        this.setData({ page: this._page, ready: false }, () => this.paint());
      }
    },
    onPeriod(e) {
      const i = Number(e.detail.value);
      const key = (this._keys || [])[i];
      if (this._kind === 'week') { this._week = key; this._recordId = ''; this._ym = null; }
      else { this._ym = key; this._recordId = ''; this._week = null; }
      this.rebuild();
    },
    rebuild() {
      if (!this.properties.show) return;
      const rawDb = store.load();
      const pid = this.properties.programId || '';
      const db = pid && GZ.planView ? (GZ.planView(rawDb, pid) || rawDb) : rawDb;
      const kind = this._kind || 'day';
      const page = Recap.normPage(this._page);
      const theme = Recap.normTheme(this._theme || store.loadShareTheme());
      this._page = page;
      this._theme = theme;
      let data = null;
      if (kind === 'week') data = Recap.buildWeekRecap(db, this._week, {});
      else if (kind === 'month') data = Recap.buildMonthRecap(db, this._ym, {});
      else data = Recap.buildSessionRecap(db, this._recordId, {});
      const title = kind === 'week' ? '分享本周训练' : kind === 'month' ? '分享本月训练' : '小红书训练战报';
      const emptyText = kind === 'month' ? '还没有可生成月报的训练' : kind === 'week' ? '还没有可生成周报的训练' : '这次没有可分享的训练';
      if (!data) {
        this._payload = null;
        this._canvas = null;
        this.setData({ title, activeKind: kind, page, theme, hasData: false, emptyText, periods: [], ready: false });
        return;
      }
      if (kind === 'day' && data.recordId) {
        this._recordId = data.recordId;
        this._week = data.week;
        if (data.date) this._ym = data.date.slice(0, 7);
      }
      let periods = [], keys = [], periodIndex = 0, periodLabel = '';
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
      this.setData({
        title, activeKind: kind, page, theme, hasData: true, emptyText: '',
        periods, periodIndex, periodLabel, ready: false
      }, () => this.paint());
    },
    paint() {
      const data = this._payload;
      if (!data) return;
      const query = this.createSelectorQuery();
      query.select('.share-stage').boundingClientRect();
      query.select('#poster').fields({ node: true, size: true });
      query.exec((res) => {
        const stage = res && res[0];
        const node = res && res[1] && res[1].node;
        if (!node) return;
        const availW = Math.max(120, ((stage && stage.width) || 320) - 36);
        const availH = Math.max(160, ((stage && stage.height) || 400) - 28);
        const artW = Math.floor(Math.min(availW, availH * 0.75));
        const artH = Math.floor(artW * 4 / 3);
        this._canvas = node;
        RecapCards.drawRecapCard(node, data, this._page || Recap.DEFAULT_PAGE, this._theme || Recap.DEFAULT_THEME).then(() => {
          this.setData({ artW, artH, ready: true });
        }).catch(() => {});
      });
    },
    onCopy() {
      const data = this._payload;
      if (!data || !data.captions) return;
      wx.setClipboardData({
        data: data.captions.concise,
        success: () => wx.showToast({ title: '小红书配文已复制', icon: 'none' })
      });
    },
    onSave() { this.export(false); },
    onShare() { this.export(true); },
    onSaveAll() {
      const canvas = this._canvas;
      const data = this._payload;
      if (!canvas || !data || !this.data.ready) { wx.showToast({ title: '图片正在生成', icon: 'none' }); return; }
      const pages = Recap.PAGES.map((p) => p.id);
      const theme = this._theme || Recap.DEFAULT_THEME;
      const curPage = this._page || Recap.DEFAULT_PAGE;
      const saveOne = (idx) => {
        if (idx >= pages.length) {
          RecapCards.drawRecapCard(canvas, data, curPage, theme).then(() => {
            wx.showToast({ title: '已保存全套 3 张', icon: 'none' });
          });
          return;
        }
        RecapCards.drawRecapCard(canvas, data, pages[idx], theme).then(() => {
          wx.canvasToTempFilePath({
            canvas, width: 1080, height: 1440, destWidth: 1080, destHeight: 1440,
            success: (r) => {
              wx.saveImageToPhotosAlbum({
                filePath: r.tempFilePath,
                success: () => saveOne(idx + 1),
                fail: () => {
                  RecapCards.drawRecapCard(canvas, data, curPage, theme);
                  wx.showToast({ title: '保存失败，请检查相册权限', icon: 'none' });
                }
              });
            },
            fail: () => {
              RecapCards.drawRecapCard(canvas, data, curPage, theme);
              wx.showToast({ title: '导出失败', icon: 'none' });
            }
          });
        });
      };
      saveOne(0);
    },
    export(system) {
      const canvas = this._canvas;
      if (!canvas || !this.data.ready) { wx.showToast({ title: '图片正在生成', icon: 'none' }); return; }
      wx.canvasToTempFilePath({
        canvas,
        width: 1080,
        height: 1440,
        destWidth: 1080,
        destHeight: 1440,
        success: (r) => {
          if (system && wx.showShareImageMenu) {
            wx.showShareImageMenu({ path: r.tempFilePath, fail: () => wx.saveImageToPhotosAlbum({ filePath: r.tempFilePath }) });
            return;
          }
          wx.saveImageToPhotosAlbum({
            filePath: r.tempFilePath,
            success: () => wx.showToast({ title: '已保存当前张', icon: 'none' }),
            fail: () => wx.showToast({ title: '保存失败', icon: 'none' })
          });
        },
        fail: () => wx.showToast({ title: '导出失败', icon: 'none' })
      });
    }
  }
});
