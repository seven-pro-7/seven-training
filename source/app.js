App({
  globalData: { gotoDay: null, editRecordId: null, shareRecordId: null, trainHost: null },
  onLaunch() {
    // 首次启动时初始化默认参数与第 1 周示例记录
    require('./utils/store.js').load();
  }
});
