// node scripts/verify-tab-bar.js：用真实页面的遮挡条件驱动微信组件。
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = require('../source/app.json');
const gate = require('../source/utils/auth-gate');
const cloud = require('../source/utils/cloud');
const store = require('../source/utils/store');
const read = file => fs.readFileSync(path.join(__dirname, '../source', file), 'utf8');

let definition;
global.Component = config => { definition = config; };
require('../source/custom-tab-bar/index');
const bar = definition;
require('../source' + app.usingComponents['tab-state']);
const state = definition;
delete global.Component;

assert.strictEqual(app.tabBar.custom, true);
assert.deepStrictEqual(bar.data.list, app.tabBar.list.map(({ text, pagePath }) => ({ text, pagePath })));
assert.match(read('custom-tab-bar/index.wxml'), /wx:if="{{!blocked}}"/);
assert.match(read('app.wxss'), /--tabbottom:\s*calc\(12px \+ env\(safe-area-inset-bottom\)\)/);
assert.match(read('pages/train/train.wxss'), /\.home-action\s*\{[^}]*bottom:\s*var\(--tab-reserve\)/);

const calls = [];
global.wx = { switchTab: options => calls.push(options) };
const layers = [
  ['guideSheet', 'groupEditor', 'moreOpen', 'missSheet', 'celebrate', 'result', 'share.show'],
  ['preview', 'guideSheet', 'slotSheet', 'share.show'],
  ['characterOpen']
];

bar.data.list.forEach(({ pagePath }, selected) => {
  const wxml = read(pagePath + '.wxml');
  const tag = wxml.match(/<tab-state\b[^>]*>/);
  assert.ok(tag, pagePath);
  assert.ok(tag[0].includes(`selected="{{${selected}}}"`));
  if (selected) assert.match(wxml, /\btab-page\b/);
  const condition = tag[0].match(/blocked="{{!!\(([^"]+)\)}}"/)[1].split(/\s*\|\|\s*/);
  if (selected === 0) assert.doesNotMatch(tag[0], /closeConfirm|home\.showFoot|home\.ready/, '待提交时仍能切换 Tab');
  const nav = {
    ...bar.methods, data: { ...bar.data },
    setData(patch) { Object.assign(this.data, patch); }
  };
  const page = { ...state.methods, data: { selected, blocked: false }, getTabBar: () => nav };
  function open(...fields) {
    page.data.blocked = condition.some(field => fields.includes(field));
    state.observers['selected, blocked'].call(page);
    assert.strictEqual(nav.data.blocked, !!fields.length, `${pagePath}: ${fields}`);
  }
  const host = {
    route: pagePath,
    data: { authSheet: gate.defaultData() },
    setData(patch) {
      if (patch.authSheet) this.data.authSheet = patch.authSheet;
      else this.data.authSheet.show = patch['authSheet.show'];
      if (this.data.authSheet.show) open('authSheet.show');
      else open();
    }
  };
  global.getCurrentPages = () => [host];
  state.lifetimes.ready.call(page);
  assert.strictEqual(nav.data.selected, selected);
  assert.strictEqual(nav.data.blocked, false);
  const tap = index => nav.switchTab({ currentTarget: { dataset: { index } } });
  const next = (selected + 1) % 3;
  tap(selected);
  assert.strictEqual(host.data.authSheet.show, false);
  open('authSheet.show');
  for (const layer of layers[selected]) {
    open(layer, 'authSheet.show');
    open(layer);
    tap(next);
  }
  // 从子页返回时重同步；下层面板未关闭，不能抢先恢复导航。
  nav.data.blocked = false;
  state.pageLifetimes.show.call(page);
  assert.ok(nav.data.blocked);
  assert.strictEqual(calls.length, 0);
  open();
  tap(next);
  assert.ok(host.data.authSheet.show && host.data.authSheet.allowGuest && nav.data.blocked);
  gate.handleClose(host);
  assert.ok(!nav.data.blocked && !calls.length, '取消不切换、不锁死导航');
  tap(next);
  tap((next + 1) % 3);
  assert.strictEqual(calls.length, 0);
  gate.handleClose(host, { continueAsGuest: true });
  tap(next);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, '/' + bar.data.list[next].pagePath);
  calls.pop().complete({ errMsg: 'switchTab:fail' });
  assert.strictEqual(nav.data.selected, selected);
  tap(next);
  calls.pop().complete({ errMsg: 'switchTab:ok' });

  // 当前页已选择游客后不再提示；登录退出使旧选择失效。
  store.setSignedIn('tab-test');
  cloud.logout();
  tap(next);
  assert.ok(host.data.authSheet.show && !calls.length);
  store.setSignedIn('tab-test');
  gate.handleSuccess(host);
  gate.handleSuccess(host);
  assert.strictEqual(calls.length, 1);
  calls.pop().complete();
  tap(next);
  calls.pop().complete();
  cloud.logout();

  // 即使只有页面实例提供 getTabBar，也只同步当前路由。
  delete page.getTabBar;
  const current = { route: bar.data.list[next].pagePath, getTabBar: () => nav };
  global.getCurrentPages = () => [current];
  nav.data.selected = next;
  state.pageLifetimes.show.call(page);
  assert.strictEqual(nav.data.selected, next);
  current.route = pagePath;
  state.pageLifetimes.show.call(page);
  assert.strictEqual(nav.data.selected, selected);
  delete global.getCurrentPages;
});
delete global.wx;
console.log('ok  三页胶囊导航：游客取消与续行、登录退出、重复点击、失败重试、多层遮挡与恢复');
