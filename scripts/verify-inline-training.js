// node scripts/verify-inline-training.js — 在每套公开计划上运行真实的「今天」页事件和本地存储。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const storage = new Map();
const app = { globalData: {} };
let definition;
global.Page = (p) => { definition = p; };
global.getApp = () => app;
global.wx = {
  getStorageSync: (key) => structuredClone(storage.get(key)),
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  removeStorageSync: (key) => storage.delete(key),
  arrayBufferToBase64: (buf) => Buffer.from(buf).toString('base64'),
  showToast() {},
  showModal: ({ success }) => success({ confirm: true }),
  navigateTo: () => assert.fail('单页训练不得跳转到动作详情')
};
const store = require('../source/utils/store');
require('../source/utils/cloud').flushPending = () => {};
require('../source/pages/train/train');

function mount(template) {
  if (template) {
    storage.clear();
    store.setSignedIn('training-test');
    const db = G.normalize(G.defaults(false));
    G.startProgram(db, G.templateDef(db, template, { trialProfile: { bodyWeight: 65, gender: 'female' } }));
    assert.ok(store.save(db, { fromCloud: true }));
  }
  const page = Object.create(definition);
  page.data = structuredClone(definition.data);
  page.setData = (patch) => {
    for (const [key, value] of Object.entries(patch)) {
      const keys = key.split('.');
      const last = keys.pop();
      keys.reduce((obj, k) => obj[k], page.data)[last] = structuredClone(value);
    }
  };
  page.armRest = () => {};
  page.onLoad();
  return page;
}

function event(slot, opts = {}, value) {
  return { currentTarget: { dataset: { slot, ...opts } }, detail: { value } };
}

function run() {
  const dir = path.join(__dirname, '../source/pages/train');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.wxml'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, handler] of source.matchAll(/\b(?:bind|catch):?\w+="(\w+)"/g)) {
      assert.equal(typeof definition[handler], 'function', `${file}: ${handler}`);
    }
    assert.doesNotMatch(source, /set-screen|onOpenDetail|openLog/);
  }
  let total = 0;
  for (const { id } of G.templateCatalog()) {
    const page = mount(id);
    const { vm, home } = page.data;
    assert.ok(home.prompt && page.data.companionSrc && page.data.expanded, id);
    const items = vm.items;
    assert.ok(items.length, id);
    for (const it of items) {
      const slot = it.slotId;
      assert.equal(page.focus, slot, `${id} 顺序推进`);
      assert.equal(page.data.qm.dots.length, it.sets);
      if (id !== 'gzclp') assert.doesNotMatch([it.badge, it.schemeText, home.prompt].join(' '), /\bT[123]\b/);
      if (it.inputType === 'wave') {
        for (const load of it.loads) assert.ok(it.loadSummary.includes(String(load.weight)), it.loadSummary);
      }
      page.onExerciseGuide(event(slot));
      assert.equal(page.data.guideSheet.name, it.name);
      page.closeExerciseGuide();
      for (let i = 0; i < it.sets; i++) {
        const q = page.data.qm;
        assert.equal(q.done, i, slot);
        assert.equal(q.dots[i].now, true);
        if (it.inputType === 'wave') assert.equal(Number(q.weight), it.loads[i].weight);
        page.onQmDot(event(slot, { i }));
        if (page.data.groupEditor) {
          const ed = page.data.groupEditor;
          assert.ok(it.isCardio || SL.isAmrapIndex(it, i) || q.needsWeight);
          if (ed.weight === '') page.onGroupInput(event(slot, { k: 'weight' }, '10'));
          if (ed.reps === '') page.onGroupInput(event(slot, { k: 'reps' }, String(SL.prescribedReps(it, i))));
          page.onGroupSave();
        }
        if (page.data.closeConfirm) {
          assert.equal(it, items.at(-1));
          assert.equal(i, it.sets - 1);
          page.onCloseConfirmYes();
        }
        total++;
      }
      if (it !== items.at(-1)) {
        const row = page.data.vm.items.find(x => x.slotId === slot);
        assert.ok(row.logged && row.statusText, `${id}: ${slot}`);
      }
    }
    assert.ok(page.data.result, `${id} 结算`);
    const records = store.load().records;
    assert.equal(records.length, 1);
    for (const it of items) assert.equal(records[0].entries[it.slotId].groups.length, it.sets);
    page.onUnload();
  }
  console.log(`通过：${G.templateCatalog().length} 套计划首练、动作教学、${total} 组记录和整课结算`);

  let p = mount('sl5x5');
  const slot = p.focus;
  const planned = Number(p.data.qm.weight);
  p.onQmDot(event(slot, { i: 0 }));
  p.onQmDot(event(slot, { i: 0 }));
  p.onGroupInput(event(slot, { k: 'reps' }, '0'));
  p.onGroupSave();
  assert.ok(p.data.qm.dots[0].miss);
  assert.match(p.data.qm.missText, /第 1 组未达标/);
  p.openGroupEditor(event(slot));
  p.onGroupInput(event(slot, { k: 'weight' }, String(planned + 5)));
  p.onGroupScope(event(slot, { scope: 'remaining' }));
  p.onGroupTarget();
  p.onHide();
  p.onUnload();
  p = mount();
  assert.equal(p.focus, slot);
  assert.equal(Number(p.data.qm.weight), planned + 5);
  assert.equal(p.data.qm.done, 1);
  assert.ok(p.data.qm.dots[0].miss);
  p.openMore(event(slot));
  p.onMoreAction(event(slot, { action: 'all' }));
  assert.deepEqual(p.entry(slot).groups.map(g => g.weight), [planned, ...Array(4).fill(planned + 5)]);
  assert.equal(G.buildTrain(store.load()).items[0].weight, planned);
  assert.ok(p.data.vm.items[0].hasMiss);
  assert.ok(p.data.vm.items[0].statusText.includes('未达标'));
  p.onUnload();
  console.log('通过：单组更正、零次未达、仅调剩余组、退出恢复和批量补齐');
}

if (require.main === module) run();
module.exports = { mount, event };
