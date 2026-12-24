const Poster = require('../../utils/poster-share');
const Art = require('../../utils/character-art');
const { W, H } = require('../../utils/recap-cards');
const { THEMES } = require('../../utils/recap');

// 云文件先取临时路径，网络头像交给微信下载。头像不可用时由画笔绘制昵称首字。
function loadAvatar(canvas, src, current) {
  if (!src) return Promise.resolve(null);
  return new Promise(resolve => {
    let timeout = setTimeout(() => finish(null), 3500);
    function finish(image) {
      clearTimeout(timeout);
      timeout = null;
      resolve(image);
    }
    function decode(path) {
      if (timeout === null || !current() || !path) return finish(null);
      try {
        const image = canvas.createImage();
        image.onload = () => finish(image);
        image.onerror = () => finish(null);
        image.src = path;
      } catch (_) { finish(null); }
    }
    if (/^cloud:\/\//.test(src)) {
      wx.cloud.downloadFile({
        fileID: src, success: res => decode(res.tempFilePath), fail: () => finish(null)
      });
    } else if (/^https?:\/\//.test(src)) {
      wx.getImageInfo({ src, success: res => decode(res.path), fail: () => finish(null) });
    } else {
      decode(src);
    }
  }).catch(() => null);
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    profile: { type: Object, value: {} },
    lifetime: { type: Object, value: {} }
  },
  data: {
    themes: THEMES, theme: 'light', image: '', saving: false, empty: false, failed: false
  },
  lifetimes: {
    ready() {
      this._mounted = true;
      if (this.properties.show) this.render();
    },
    detached() {
      this._mounted = false;
      this.reset();
    }
  },
  observers: {
    'show, profile.**, lifetime.**': function (show) {
      if (!this._mounted) return;
      if (show) this.render();
      else this.reset();
    }
  },
  methods: {
    ...Poster.actions,
    noop() {},
    reset() {
      this._job = null;
      if (this._hiddenTabBar) {
        this._hiddenTabBar = false;
        wx.showTabBar({ animation: false, fail() {} });
      }
    },
    onClose() {
      this.reset();
      this.triggerEvent('close');
    },
    onTheme(e) {
      const theme = e.currentTarget.dataset.theme;
      if (this.data.saving || theme === this.data.theme) return;
      this.render(theme);
    },
    onRetry() { this.render(); },
    render(theme = this.data.theme) {
      if (!this.properties.show) return;
      if (!this.getTabBar && !this._hiddenTabBar && wx.hideTabBar) {
        this._hiddenTabBar = true;
        wx.hideTabBar({ animation: false, fail() {} });
      }
      const { lifetime, profile } = this.properties;
      const empty = !lifetime || (!lifetime.sessions && !lifetime.totalSets && !lifetime.cardioMinutes);
      // 每次换主题、更新档案或重新打开都生成新令牌，旧结果不能覆盖预览或继续保存。
      const job = this._job = {};
      const current = () => job === this._job;
      const fail = () => { if (current()) this.setData({ failed: true }); };
      this.setData({ ...Poster.options(), theme, image: '', saving: false, failed: false, empty }, () => {
        if (empty || !current()) return;
        this.createSelectorQuery().select('#characterPoster').fields({ node: true }).exec(res => {
          if (!current()) return;
          const canvas = res && res[0] && res[0].node;
          if (!canvas) return fail();
          loadAvatar(canvas, profile && profile.avatar, current).then(avatar => {
            if (!current()) return;
            Art.drawPoster(canvas, profile, lifetime, theme, avatar);
            wx.canvasToTempFilePath({
              canvas, width: W, height: H, destWidth: W, destHeight: H, fileType: 'png',
              success: r => { if (current()) this.setData({ image: r.tempFilePath }); },
              fail
            }, this);
          }).catch(fail);
        });
      });
    }
  }
});
