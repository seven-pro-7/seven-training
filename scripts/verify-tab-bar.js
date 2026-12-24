// node scripts/verify-tab-bar.js：用真实页面的遮挡条件驱动微信组件。
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = require('../source/app.json');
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
  ['log', 'rest.show', 'missSheet', 'closeConfirm', 'celebrate', 'result', 'share.show'],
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
  state.lifetimes.ready.call(page);
  assert.strictEqual(nav.data.selected, selected);
  assert.strictEqual(nav.data.blocked, false);
  const tap = index => nav.switchTab({ currentTarget: { dataset: { index } } });
  const next = (selected + 1) % 3;
  tap(selected);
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
  tap(next);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, '/' + bar.data.list[next].pagePath);
  calls.pop().complete({ errMsg: 'switchTab:fail' });
  assert.strictEqual(nav.data.selected, selected);
  tap(next);
  calls.pop().complete({ errMsg: 'switchTab:ok' });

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
console.log('ok  三页胶囊导航：选中、切换、重复点击、失败重试、多层遮挡与恢复');
