const cloud = require('../../utils/cloud.js');

Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '微信登录以保存训练数据' },
    reason: { type: String, value: '授权微信头像与昵称后，自动同步云端训练计划、历史记录与战报名片' }
  },
  data: {
    nickName: '',
    tempAvatarPath: '',
    busy: false,
    errorText: ''
  },
  lifetimes: {
    detached() {
      this._restoreTabBar();
    }
  },
  observers: {
    show(visible) {
      if (visible) {
        this.setData({ busy: false, errorText: '' });
        this._hideTabBar();
      } else {
        this._restoreTabBar();
      }
    }
  },
  methods: {
    noop() {},

    _hideTabBar() {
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
      const url = e && e.detail && e.detail.avatarUrl;
      if (!url) return;
      this.setData({ tempAvatarPath: url, errorText: '' });
    },

    onNickInput(e) {
      const val = (e && e.detail && typeof e.detail.value === 'string') ? e.detail.value : '';
      this.setData({ nickName: val, errorText: '' });
    },

    onConfirmFull() {
      return this._submit({
        nickName: (this.data.nickName || '').trim(),
        tempAvatarPath: this.data.tempAvatarPath || '',
        skipProfile: false
      });
    },

    onConfirmLite() {
      return this._submit({ skipProfile: true });
    },

    _submit(opts) {
      if (this.data.busy) return Promise.resolve({ ok: false, busy: true });
      this.setData({ busy: true, errorText: '' });
      return cloud.signInWithWeChat(opts).then((res) => {
        this.setData({ busy: false });
        if (res && res.ok) {
          this.setData({ nickName: '', tempAvatarPath: '', errorText: '' });
          if (res.profileWarning && typeof wx !== 'undefined' && wx.showToast) {
            wx.showToast({ title: '微信已登录，头像同步稍后重试', icon: 'none' });
          } else if (typeof wx !== 'undefined' && wx.showToast) {
            wx.showToast({ title: '微信登录成功', icon: 'none' });
          }
          this._restoreTabBar();
          this.triggerEvent('success', res);
          return res;
        }
        const msg = (res && res.error && res.error.text) || '微信登录暂时不可用，请检查网络或小程序配置后重试';
        this.setData({ errorText: msg });
        return res;
      }).catch((err) => {
        const msg = (err && (err.message || err.text)) || '微信登录失败，请重试';
        this.setData({ busy: false, errorText: msg });
        return { ok: false, error: { text: msg } };
      });
    },

    onCancel() {
      if (this.data.busy) return;
      this.setData({ errorText: '' });
      this._restoreTabBar();
      this.triggerEvent('close');
    }
  }
});
