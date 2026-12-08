const store = require('../../utils/store.js');
const Share = require('../../utils/share.js');
const Monthly = require('../../utils/monthly.js');
const Weekly = require('../../utils/weekly.js');
const GZ = require('../../utils/engine.js');

Component({
  properties: {
    show: { type: Boolean, value: false },
    kind: { type: String, value: 'day' },
    recordId: { type: String, value: '' },
    week: { type: Number, value: 0 },
    ym: { type: String, value: '' }
  },
  data: {
    title: '分享这次训练',
    activeKind: 'day',
    style: 'monolith',
    styles: Share.STYLES,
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
      if (!this._tabBarHidden && typeof wx !== 'undefined' && wx.hideTabBar) {
        this._tabBarHidden = true;
        wx.hideTabBar({ animation: false, fail() {} });
      }
      this._kind = this.properties.kind || 'day';
      this._recordId = this.properties.recordId || '';
      this._week = this.properties.week || null;
      this._ym = this.properties.ym || null;
      this._style = store.loadShareStyle();
      this.rebuild();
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
      wx.switchTab({ url: '/pages/settings/settings' });
    },
    onKind(e) {
      const k = e.currentTarget.dataset.kind;
      if (k !== 'day' && k !== 'week' && k !== 'month') return;
      if (k === this._kind) return;
      this._kind = k;
      this.rebuild();
    },
    onStyle(e) {
      const s = Share.normStyle(e.currentTarget.dataset.style);
      if (s === this._style) return;
      this._style = store.saveShareStyle(s);
      this.setData({ style: this._style, ready: false }, () => this.paint());
    },
    onPeriod(e) {
      const i = Number(e.detail.value);
      const key = (this._keys || [])[i];
      if (this._kind === 'week') this._week = key;
      else this._ym = key;
      this.rebuild();
    },
    rebuild() {
      if (!this.properties.show) return;
      const db = store.load();
      const kind = this._kind || 'day';
      const style = Share.normStyle(this._style || store.loadShareStyle());
      this._style = style;
      let data = null;
      if (kind === 'week') data = Weekly.build(db, this._week, {});
      else if (kind === 'month') data = Monthly.build(db, this._ym, {});
      else data = Share.build(db, this._recordId, {});
      const title = kind === 'week' ? '分享本周训练' : kind === 'month' ? '分享本月训练' : '分享这次训练';
      const emptyText = kind === 'month' ? '还没有可生成月报的训练' : kind === 'week' ? '还没有可生成周报的训练' : '这次没有可分享的训练';
      if (!data) {
        this._payload = null;
        this._canvas = null;
        this.setData({ title, activeKind: kind, style, hasData: false, emptyText, periods: [], ready: false });
        return;
      }
      if (kind === 'day' && data.recordId) this._recordId = data.recordId;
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
        title, activeKind: kind, style, hasData: true, emptyText: '',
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
        const availH = Math.max(160, ((stage && stage.height) || 400) - 32);
        const artW = Math.floor(Math.min(availW, availH * 0.75));
        const artH = Math.floor(artW * 4 / 3);
        const drawer = this._kind === 'month' ? Monthly.draw : this._kind === 'week' ? Weekly.draw : Share.draw;
        this._canvas = node;
        drawer(node, data, this._style || 'monolith').then(() => {
          this.setData({ artW, artH, ready: true });
        }).catch(() => {});
      });
    },
    onSave() { this.export(false); },
    onShare() { this.export(true); },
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
            success: () => wx.showToast({ title: '已保存', icon: 'none' }),
            fail: () => wx.showToast({ title: '保存失败', icon: 'none' })
          });
        },
        fail: () => wx.showToast({ title: '导出失败', icon: 'none' })
      });
    }
  }
});
