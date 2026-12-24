// 微信只提供一个图片菜单，接收人和朋友圈发布均由用户在微信中确认。
function options() {
  if (typeof wx.showShareImageMenu !== 'function') {
    return { shareLabel: '', shareHint: '保存图片后，可在微信中发给好友或发朋友圈。' };
  }
  let version = '';
  try {
    version = (wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync()).SDKVersion;
  } catch (_) {}
  const [major, minor, patch] = (version || '').split('.').map(Number);
  const moments = major > 3 || (major === 3 && (minor > 8 || (minor === 8 && patch >= 2)));
  return moments
    ? { shareLabel: '分享给微信好友或朋友圈', shareHint: '' }
    : { shareLabel: '分享给微信好友', shareHint: '如需发朋友圈，可先保存图片。' };
}

function share(path) {
  const fail = err => {
    if (!/cancel/i.test(err && err.errMsg)) {
      wx.showToast({ title: '无法分享，请先保存图片', icon: 'none' });
    }
  };
  try {
    wx.showShareImageMenu({ path, needShowEntrance: true, entrancePath: 'pages/train/train', fail });
  } catch (err) { fail(err); }
}

// 仅在用户明确点击保存后申请相册权限。关闭、换图后，停止重试或保存下一张。
function save(filePath, current, success, finish, retry = false) {
  if (!current()) return;
  wx.saveImageToPhotosAlbum({
    filePath,
    success: () => { if (current()) success(); },
    fail: err => {
      if (!current()) return;
      if (/cancel/i.test(err.errMsg)) return finish();
      if (retry || !/auth|deny|permission/i.test(err.errMsg)) return finish('保存失败，请重试');
      wx.showModal({
        title: '需要相册权限', content: '请在设置中允许保存图片到相册。', confirmText: '去设置',
        success: res => {
          if (!current() || !res.confirm) return finish();
          wx.openSetting({
            success: r => r.authSetting['scope.writePhotosAlbum']
              ? save(filePath, current, success, finish, true) : finish('未开启相册权限'),
            fail: () => finish('无法打开设置')
          });
        },
        fail: () => finish('请检查相册权限')
      });
    }
  });
}

// 两个海报组件共用预览文件和导出任务标识，分享不再二次绘图或写相册。
const actions = {
  onPreview() {
    if (this._job && this.data.image) wx.previewImage({ urls: [this.data.image] });
  },
  onShare() {
    if (this._job && this.data.image && !this.data.saving && this.data.shareLabel) share(this.data.image);
  },
  onSave() {
    this.saveImages((current, finish) => {
      save(this.data.image, current, () => finish('已保存到相册'), finish);
    });
  },
  saveImages(start) {
    const job = this._job;
    if (!job || !this.data.image || this.data.saving) return;
    this.setData({ saving: true });
    const current = () => job === this._job;
    start(current, title => {
      if (!current()) return;
      this.setData({ saving: false });
      if (title) wx.showToast({ title, icon: 'none' });
    });
  }
};

module.exports = { options, actions, save };
