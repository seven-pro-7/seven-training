const store = require('./utils/store.js');
const cloud = require('./utils/cloud.js');

App({
  globalData: {
    gotoDay: null,
    editRecordId: null,
    shareRecordId: null,
    trainHost: null,
    openPlanPicker: false,
    autoStartFirst: false,
    onboardingDismissed: false,
    statsSeg: null,
    statsGtab: 0,
    viewPid: null
  },
  onLaunch() {
    store.load();
    cloud.init();
    if (cloud.isSignedIn()) {
      cloud.pullOnLaunch();
    }
  },
  onShow() {
    if (cloud.isSignedIn()) {
      cloud.pullOnShow();
    }
  }
});
