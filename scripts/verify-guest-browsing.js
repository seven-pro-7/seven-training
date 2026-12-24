// node scripts/verify-guest-browsing.js：用真实 Page 和退出逻辑验证游客选择的作用域。
const assert = require('assert');
const stack = [], routes = [];
const app = { globalData: {} };
global.getApp = () => app;
global.getCurrentPages = () => stack;
global.wx = {
  getStorageSync() {}, setStorageSync() {}, removeStorageSync() {},
  navigateTo({ url, complete }) { routes.push(url); complete(); },
  switchTab({ url }) { routes.push(url); }
};
const cloud = require('../source/utils/cloud');
const store = require('../source/utils/store');
const definitions = {};
function enter(name, opts = {}) {
  const route = `pages/${name}/${name}`;
  global.Page = def => { definitions[name] = def; };
  require('../source/' + route);
  const page = Object.create(definitions[name]);
  page.route = route;
  page.data = JSON.parse(JSON.stringify(page.data));
  page.setData = (patch, cb) => {
    for (const [path, value] of Object.entries(patch)) {
      const keys = path.split('.');
      const key = keys.pop();
      keys.reduce((obj, k) => obj[k], page.data)[key] = value;
    }
    if (cb) cb();
  };
  stack.push(page);
  page.onLoad(opts);
  assert.ok(!page.data.authSheet.show, `${name} 加载不弹窗`);
  return page;
}
function leave() {
  stack.pop().onUnload();
}
const tap = dataset => ({ currentTarget: { dataset } });
const guest = { detail: { continueAsGuest: true } };

// 今天主动选择首练，确认一次后跨入口、目标、条件、目录和搜索，不放行写入。
const train = enter('train');
assert.strictEqual(routes.pop(), '/pages/onboarding/onboarding', '首次自动跳转不经过主动点击门禁');
train.onChooseFirstPlan();
assert.ok(train.data.authSheet.show && !routes.length);
train.onAuthClose(guest);
assert.strictEqual(routes.pop(), '/pages/onboarding/onboarding');
const first = enter('onboarding');
first.onPickGoal(tap({ v: 'strength' }));
first.onGoalNext();
first.onAnswer(tap({ k: 'place', v: '健身房' }));
assert.strictEqual(first.data.place, '健身房');
first.onOpenList();
first.onQuery({ detail: { value: '器械' } });
assert.ok(!first.data.authSheet.show && first.data.screen === 'list');
first.onBack();
assert.strictEqual(first.data.screen, 'conditions');
first.onStartPlan();
assert.ok(first.data.authSheet.show && !first.data.authSheet.allowGuest);
first.onAuthClose(guest);
assert.strictEqual(store.getWriteSeq(), 0);
leave();
leave();

// 新实例不沿用上次选择。输入关闭不逐字打断，也不豁免其他操作。
const picker = enter('onboarding', { screen: 'list' });
const search = value => picker.onQuery({ detail: { value } });
search('器');
assert.ok(picker.data.authSheet.show);
picker.onAuthClose();
search('器械');
assert.ok(!picker.data.authSheet.show && picker.data.q === '器械');
picker.onOpenFilters();
assert.ok(picker.data.authSheet.show);
picker.onAuthClose();
assert.strictEqual(picker.data.screen, 'list');
store.setSignedIn('test');
cloud.logout();
search('哑铃');
assert.ok(picker.data.authSheet.show);
picker.onAuthClose(guest);
picker.onOpenFilters();
assert.strictEqual(picker.data.screen, 'filters');
store.setSignedIn('test');
cloud.logout();
picker.onBack();
assert.ok(!picker.data.authSheet.show && picker.data.screen === 'list');
picker.onOpenFilters();
assert.ok(picker.data.authSheet.show);
cloud.logout();
picker.onAuthClose(guest);
assert.strictEqual(picker.data.screen, 'list', '过期弹窗不能续行');
picker.onOpenFilters();
assert.ok(picker.data.authSheet.show);
cloud.logout();
store.setSignedIn('other');
picker.onAuthSuccess();
assert.strictEqual(picker.data.screen, 'list', '切换账号后不执行旧会话挂起的操作');
cloud.logout();
leave();

for (const name of ['stats-review', 'stats-goals', 'trend-detail']) {
  const page = enter(name);
  page.onShow();
  assert.ok(!page.data.hasPlan && !page.data.authSheet.show);
  page.goPlan();
  assert.ok(page.data.authSheet.show && page.data.authSheet.allowGuest);
  page.onAuthClose();
  assert.strictEqual(routes.length, 0);
  page.goPlan();
  assert.ok(page.data.authSheet.show);
  page.onAuthClose(guest);
  page.onAuthClose(guest);
  assert.deepStrictEqual(routes.splice(0), ['/pages/plan/plan']);
  page.goPlan();
  assert.deepStrictEqual(routes.splice(0), ['/pages/plan/plan']);
  leave();
}
console.log('ok  首练跨页续行、写入拦截、输入取消与退出重置、数据子页空状态');
