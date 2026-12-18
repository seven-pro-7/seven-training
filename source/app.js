const store = require('./utils/store.js');
const cloud = require('./utils/cloud.js');

App({
  globalData: { gotoDay: null, editRecordId: null, shareRecordId: null, trainHost: null, openPlanPicker: false },
  onLaunch() {
    store.load();
    cloud.init();
    cloud.pullOnLaunch();
  },
  onShow() {
    cloud.pullOnShow();
  }
});
