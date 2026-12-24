const cloud = require('../../utils/cloud.js');

Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    reason: { type: String, value: '' },
    allowGuest: { type: Boolean, value: false }
  },
  data: {
    profileStep: false,
    savedAvatar: '',
    nickName: '',
    tempAvatarPath: '',
    busy: false,
    errorText: ''
  },
  lifetimes: {
    detached() {
      this._closed = true;
      this._restoreTabBar();
    }
  },
  observers: {
    show(visible) {
      this._closed = !visible;
      this._login = null;
      this.setData({ profileStep: false, savedAvatar: '', nickName: '', tempAvatarPath: '', busy: false, errorText: '' });
      if (visible) {
        this._hideTabBar();
      } else {
        this._restoreTabBar();
      }
    }
  },
  methods: {
    noop() {},

    _hideTabBar() {
      // 自定义导航由页面的 tab-state 统一管理，旧基础库才操作系统底栏。
      if (this.getTabBar) return;
      if (this._tabBarHidden || typeof wx === 'undefined' || !wx.hideTabBar) return;
      this._tabBarHidden = true;
      wx.hideTabBar({ animation: false, fail: () => { this._tabBarHidden = false; } });
    },

    _restoreTabBar() {
      if (!this._tabBarHidden || typeof wx === 'undefined' || !wx.showTabBar) return;
      this._tabBarHidden = false;
      wx.showTabBar({ animation: false, fail() {} });
    },

    onPickAvatar(e) {
      if (!this.data.profileStep || this.data.busy) return;
      const url = e && e.detail && e.detail.avatarUrl;
      if (!url) return;
      this.setData({ tempAvatarPath: url, errorText: '' });
    },

    onNickInput(e) {
      if (!this.data.profileStep || this.data.busy) return;
      const val = (e && e.detail && typeof e.detail.value === 'string') ? e.detail.value : '';
      this.setData({ nickName: val, errorText: '' });
    },

    async onLogin() {
      if (this._closed || this.data.busy || this.data.profileStep) return;
      this.setData({ busy: true, errorText: '' });
      const res = await cloud.signInWithWeChat().catch(() => null);
      if (this._closed) return;
      if (!res || !res.ok || !res.signedIn) {
        this.setData({ busy: false, errorText: '微信登录失败，请检查网络后重试。' });
        return;
      }
      this._login = res;
      const user = res.user || {};
      if (user.nickName && user.avatarFileId) return this._finish();
      this.setData({ busy: false, profileStep: true, nickName: user.nickName || '', savedAvatar: user.avatarFileId || '' });
    },

    async onSaveProfile() {
      if (this._closed || this.data.busy || !this._login) return;
      this.setData({ busy: true, errorText: '' });
      const name = this.data.nickName.trim();
      const changedName = name === this._login.user.nickName ? '' : name;
      const result = await cloud.saveLoginProfile(this._login.openid, changedName, this.data.tempAvatarPath).catch(() => null);
      if (this._closed) return;
      if (!result || !result.ok) {
        this.setData({ busy: false, errorText: '已登录，资料暂未同步。可以重试，或稍后在设置里完善。' });
        return;
      }
      this._finish();
    },

    _finish() {
      if (this._closed || !this._login) return;
      const user = cloud.getUser();
      if (!cloud.isSignedIn() || user.openid !== this._login.openid) {
        this._login = null;
        this.setData({ busy: false, profileStep: false, nickName: '', tempAvatarPath: '', savedAvatar: '', errorText: '账号已变更，请重新登录。' });
        return;
      }
      this._closed = true;
      this._restoreTabBar();
      this.triggerEvent('success', Object.assign({}, this._login, { user }));
    },

    onSecondary() {
      this.onCancel({ continueAsGuest: this.properties.allowGuest });
    },

    onCancel(e) {
      if (this._closed || this.data.busy) return;
      if (this._login) return this._finish();
      this._closed = true;
      this._restoreTabBar();
      this.triggerEvent('close', { continueAsGuest: !!(e && e.continueAsGuest) });
    }
  }
});
