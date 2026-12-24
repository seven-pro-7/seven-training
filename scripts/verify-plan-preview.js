'use strict';

// 只模拟微信存储、导航和云通知；登录续行、计划引擎和草稿队列使用真实模块。
const assert = require('assert');
const cache = new Map();
const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
let pageDef, notify, settingsUrl;
global.wx = {
  getStorageSync: (key) => clone(cache.get(key)),
  setStorageSync: (key, value) => cache.set(key, clone(value)),
  removeStorageSync: (key) => cache.delete(key),
  navigateTo: ({ url }) => { settingsUrl = url; },
  showToast() {},
  switchTab() {}
};
global.getApp = () => ({ globalData: {} });
global.Page = (def) => { pageDef = def; };
const GZ = require('../source/utils/engine');
const store = require('../source/utils/store');
const cloud = require('../source/utils/cloud');
cloud.subscribe = (fn) => { notify = fn; };
cloud.restoreError = () => '';
require('../source/pages/plan/plan');

const tap = (dataset) => ({ currentTarget: { dataset } });
const open = (page, id) => page.openPreview(tap({ id }));
const guest = (page) => page.onAuthClose({ detail: { continueAsGuest: true } });
function mount() {
  const page = Object.assign({}, pageDef, {
    data: clone(pageDef.data),
    setData(patch) {
      for (const [path, value] of Object.entries(patch)) {
        const parts = path.split('.');
        const key = parts.pop();
        parts.reduce((obj, part) => obj[part], this.data)[key] = value;
      }
    }
  });
  page.onLoad();
  page.onShow();
  return page;
}

function restore(account, templates) {
  store.setSignedIn(account);
  const db = GZ.emptyProfile();
  for (const id of templates) GZ.startProgram(db, GZ.templateDef(db, id));
  store.save(db, { fromCloud: true });
  if (db.days.length) {
    store.saveOpen({ programId: GZ.activePid(db), day: db.days[0].id, note: '未完成' }, { fromCloud: true });
  }
  return GZ.activePid(db);
}

function expectUntouched(page) {
  const before = [store.load(), store.loadOpen(), store.getWriteSeq()];
  page.startSelectedPlan();
  assert.deepStrictEqual([store.load(), store.loadOpen(), store.getWriteSeq()], before);
  assert.strictEqual(page.data.preview, null);
}

for (const action of ['openPreview', 'onPreviewDay', 'openPreviewGuide', 'startSelectedPlan']) {
  store.clearSignedIn();
  const page = mount();
  open(page, 'machine_two');
  if (action !== 'openPreview') {
    guest(page);
    assert.strictEqual(page.data.preview.live, false);
    // 预览留在页面上，游客浏览许可已随会话结束而失效。
    cloud.logout();
    if (action === 'onPreviewDay') page.onPreviewDay(tap({ i: 1 }));
    if (action === 'openPreviewGuide') page.openPreviewGuide(tap({ name: page.data.preview.days[0].slots[0].name }));
    if (action === 'startSelectedPlan') page.startSelectedPlan();
  }
  assert.ok(page.data.authSheet.show);
  const pid = restore(action, ['machine_two']);
  const seq = store.getWriteSeq();
  notify({}, { type: 'synced', dataChanged: true });
  page.onAuthSuccess();
  if (action !== 'startSelectedPlan') {
    assert.strictEqual(page.data.preview.live, true);
    assert.strictEqual(page.data.preview.inst.id, pid);
    if (action === 'onPreviewDay') assert.strictEqual(page.data.previewDayIdx, 1);
    if (action === 'openPreviewGuide') assert.ok(page.data.guideSheet);
    page.closeGuideSheet();
    expectUntouched(page);
  }
  assert.strictEqual(store.getWriteSeq(), seq);
  assert.strictEqual(store.loadOpen().programId, pid);
}

// 由设置页登录，恢复的是另一套计划；不要用游客选择替换它。
store.clearSignedIn();
const page = mount();
open(page, '531');
guest(page);
page.goSetOneRM();
guest(page);
assert.strictEqual(settingsUrl, '/pages/settings/settings');
restore('settings', ['machine_two']);
const db = store.load();
db.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
store.save(db, { fromCloud: true });
page.onShow();
assert.strictEqual(page.data.preview.needsMax, false);
expectUntouched(page);

// 首次加载期间换号，旧预览从已有实例变为新模板；切换前后均不能写入。
open(page, 'machine_two');
cloud.isBootstrapping = () => true;
page.startSelectedPlan();
assert.ok(page.data.preview.live);
restore('other', ['db_two']);
cloud.isBootstrapping = () => false;
notify({}, { type: 'synced', switchedAccount: true });
assert.strictEqual(page.data.preview.live, false);
expectUntouched(page);

// 即使同模板存在早期暂停实例，也优先当前实例；恢复当前实例不清稿。
const current = restore('duplicate', ['machine_two', 'machine_two']);
page.onShow();
open(page, 'machine_two');
assert.strictEqual(page.data.preview.inst.id, current);
expectUntouched(page);
page.onTogglePause(tap({ id: current, status: 'active' }));
open(page, 'machine_two');
page.startSelectedPlan();
assert.strictEqual(GZ.activeProgram(store.load()).status, 'active');
assert.strictEqual(store.loadOpen().programId, current);

// 重新选择后可正常开启其他模板，再续练旧实例，不因过期的展示标记重复创建。
open(page, 'db_two');
page.startSelectedPlan();
assert.strictEqual(store.loadOpen(), null);
assert.strictEqual(store.load().programs.length, 3);
open(page, 'machine_two');
const target = page.data.preview.inst.id;
page.data.preview.live = false;
page.startSelectedPlan();
assert.strictEqual(GZ.activePid(store.load()), target);
assert.strictEqual(store.load().programs.length, 3);

store.clearSignedIn();
page.onShow();
open(page, 'machine_two');
guest(page);
page.startSelectedPlan();
restore('new', []);
page.onAuthSuccess();
page.onAuthSuccess();
assert.strictEqual(store.load().programs.length, 1);
console.log('✓ 计划预览：登录续行、设置返回、切换账号、同模板复用及草稿保护');
