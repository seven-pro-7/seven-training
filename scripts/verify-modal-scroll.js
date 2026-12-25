// node scripts/verify-modal-scroll.js — 检查实际 WXML 中的页面锁、嵌套遮罩与滚动内容。
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = file => fs.readFileSync(path.join(__dirname, '../source', file), 'utf8');
const locks = {
  train: ['orderDrag', 'groupEditor', 'guideSheet', 'moreOpen', 'missSheet', 'celebrate', 'result', 'share.show'],
  plan: ['slotSheet', 'preview', 'guideSheet', 'share.show'],
  stats: ['characterOpen'],
  'stats-goals': ['periodSheetOpen', 'badgeOpen'],
  'stats-review': ['shareOpen'],
  'trend-detail': [],
  'session-detail': ['shareOpen'],
  'session-edit': [], settings: [], library: ['detail'], onboarding: ['guideSheet']
};
for (const route of require('../source/app.json').pages) {
  const wxml = read(route + '.wxml').replace(/<include src="\.\/([^"]+)"\s*\/>/g,
    (_, name) => read(path.join(path.dirname(route), name)));
  const name = path.basename(route);
  if (!locks[name]) {
    assert.doesNotMatch(wxml, /<auth-sheet|<share-sheet|class="mask\b/, route);
    continue;
  }
  const meta = wxml.match(/^<page-meta page-style="{{\((.+)\) \? 'overflow: hidden; overscroll-behavior: none;' : ''}}" \/>/);
  assert.ok(meta, `${name} 的首节点须按弹层状态锁定或恢复页面滚动`);
  const fields = locks[name].slice();
  if (name === 'train') assert.doesNotMatch(wxml, /closeConfirm|onCloseConfirm/);
  assert.match(wxml, /<auth-sheet\b[^>]*show="{{authSheet.show}}"/, `${name} 缺少登录弹层`);
  if (wxml.includes('bindtap="goPlan"')) {
    assert.match(wxml, /<auth-sheet\b[^>]*allow-guest="{{authSheet.allowGuest}}"[^>]*bind:success="onAuthSuccess"[^>]*bind:close="onAuthClose"/, `${name} 去选计划须支持游客续行`);
  }
  fields.push('authSheet.show');
  for (const field of fields) assert.ok(meta[1].includes(field), `${name} 漏锁 ${field}`);
  for (const mask of wxml.matchAll(/<view class="mask(?: action-mask)?"[^>]*>\s*<view [^>]*>/g)) {
    assert.match(mask[0], /class="mask-backdrop" catchtouchmove="noop"/, `${name} 只拦截遮罩，保留内部滚动`);
  }
  if (wxml.includes('catchtouchmove="noop"')) assert.match(read(route + '.js'), /\bnoop\(/);
  if (name === 'onboarding') {
    for (const tag of wxml.matchAll(/<scroll-view [^>]+>/g)) assert.ok(tag[0].includes('scroll-y="{{!guideSheet && !authSheet.show}}"'));
  }
  if (name === 'plan') assert.match(wxml, /class="sheet {{guideSheet \|\| authSheet.show \? 'scroll-locked'/);
}
assert.match(read('app.wxss'), /\.sheet \{[^}]*overflow-y: auto; overscroll-behavior: contain/);
assert.match(read('components/auth-sheet/auth-sheet.wxml'), /class="as-backdrop" catchtouchmove="noop"/);
console.log(`ok  ${Object.keys(locks).length} 个页面弹层滚动锁、遮罩触摸隔离、嵌套图解与独立滚动区`);
