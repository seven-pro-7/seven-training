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
  showModal: ({ title }) => assert.fail(`记组、调重和提交无需二次确认：${title}`),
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

function checkRows(page) {
  const { vm, exBlocks, qm } = page.data;
  assert.equal(exBlocks.length, vm.items.length);
  vm.items.forEach(({ slotId, sets }, i) => {
    const row = exBlocks[i].qm;
    assert.equal(row.slot, slotId);
    assert.equal(row.dots.length, sets, slotId);
    assert.equal(row.done, page.entry(slotId).groups.length);
    assert.equal(row.targetIndex, Math.min(row.done, sets - 1), `${slotId} 胶囊跟随待练组，记完后显示末组实做`);
    if (!row.skipped) assert.equal(row.dots[row.targetIndex].now, !row.allDone);
    assert.deepEqual(row.dots.map(d => d.done), Array.from({ length: sets }, (_, j) => j < row.done));
    if (slotId === page.focus) assert.deepEqual(row.dots, qm.dots);
  });
  assert.equal(qm.slot, page.focus);
}

function checkReady(page) {
  checkRows(page);
  assert.equal(page.data.home.mode, 'ready');
  assert.equal(page.data.home.showFoot, true);
  assert.ok(!page.data.result && !page.data.celebrate);
  assert.equal(store.load().records.length, 0, '提交前只保存草稿');
}

function run() {
  const dir = path.join(__dirname, '../source/pages/train');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.wxml'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, handler] of source.matchAll(/\b(?:bind|catch):?\w+="(\w+)"/g)) {
      assert.equal(typeof definition[handler], 'function', `${file}: ${handler}`);
    }
    assert.doesNotMatch(source, /set-screen|onOpenDetail|openLog|onQmCollapse|closeConfirm|onGroupScope/);
  }
  let total = 0;
  for (const { id } of G.templateCatalog()) {
    const page = mount(id);
    const { vm, home } = page.data;
    assert.ok(home.prompt && page.data.companionSrc, id);
    assert.equal(home.showFoot, false);
    checkRows(page);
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
        const reps = parseInt(q.goalNum, 10);
        assert.equal(reps, SL.prescribedReps(it, i), `${slot} 第 ${i + 1} 组显示目标`);
        if (it.inputType === 'wave') assert.equal(Number(q.weight), it.loads[i].weight);
        page.onQmDot(event(slot, { i }));
        if (q.dots[i].amrap && !q.isCardio && i === it.sets - 1) {
          assert.equal(page.entry(slot).groups.length, i, `${slot} 不能把末组目标当实做`);
          assert.equal(page.data.lastSet.reps, '');
          assert.equal(page.data.lastSet.value, reps);
          page.onQmGateReps(event(slot, {}, String(reps)));
          page.onQmGateSave(event(slot));
        }
        assert.equal(page.data.lastSet, null);
        if (q.needsWeight) {
          assert.equal(page.data.groupEditor.weight, '');
          assert.equal(page.entry(slot).groups.length, i);
          page.onGroupInput(event(slot, { k: 'weight' }, '10'));
          if (page.data.groupEditor.reps === '') page.onGroupInput(event(slot, { k: 'reps' }, String(reps)));
          page.onGroupSave();
        }
        assert.equal(page.data.groupEditor, null, `${slot} 正常记组不打开编辑抽屉`);
        assert.equal(page.entry(slot).groups[i].reps, reps, `${slot} 按显示次数记组`);
        checkRows(page);
        total++;
      }
      const row = page.data.vm.items.find(x => x.slotId === slot);
      assert.ok(row.logged && row.statusText, `${id}: ${slot}`);
    }
    checkReady(page);
    page.onSubmit();
    assert.ok(page.data.result, `${id} 结算`);
    const records = store.load().records;
    assert.equal(records.length, 1);
    for (const it of items) assert.equal(records[0].entries[it.slotId].groups.length, it.sets);
    page.onUnload();
  }
  console.log(`通过：${G.templateCatalog().length} 套计划首练、动作教学、${total} 组记录和整课结算`);

  let p = mount('sl5x5');
  const slot = p.focus;
  const other = p.data.exBlocks[1].qm;
  const planned = Number(p.data.qm.weight);
  const hold = event(slot, { i: 0 });
  p.openGroupEditor(hold);
  assert.equal(p.data.groupEditor.i, 0);
  p.onQmDot(hold);
  assert.equal(p.entry(slot).groups.length, 0, '长按进入编辑后即使收到松手点击也不应记组');
  p.closeGroupEditor();
  p.onQmDot(event(slot, { i: 0 }));
  p.onQmDot(event(other.slot, { i: 0 }));
  checkRows(p);
  assert.equal(p.data.qm.slot, other.slot, '无需先点动作行即可跨动作记组');
  assert.equal(p.entry(other.slot).groups[0].reps, Number(other.goalNum));
  assert.equal(p.entry(other.slot).groups[0].weight, Number(other.weight));
  assert.equal(p.entry(slot).groups.length, 1);
  p.onRow(event(slot));
  p.onQmDot(event(other.slot, { i: 0 }));
  checkRows(p);
  assert.equal(p.data.groupEditor, null);
  assert.equal(p.entry(other.slot).groups.length, 0, '跨动作再点最近一组直接撤销');
  assert.equal(p.entry(slot).groups.length, 1);
  p.onRow(event(slot));
  p.openGroupEditor(event(slot, { i: 0 }));
  assert.equal(p.data.groupEditor.correcting, true);
  p.onGroupInput(event(slot, { k: 'reps' }, '0'));
  p.onGroupSave();
  assert.ok(p.data.qm.dots[0].miss);
  assert.match(p.data.qm.missText, /第 1 组未达标/);
  p.openGroupEditor(event(slot, { i: 1 }));
  p.onGroupInput(event(slot, { k: 'weight' }, String(planned + 5)));
  p.onGroupTarget();
  assert.equal(p.entry(slot).groups.length, 1);
  for (const day of ['SL1', 'SL2']) {
    assert.equal(G.buildTrain(store.load(), { day }).items[0].weight, planned + 5, `${day} 同刺激深蹲同步调重`);
  }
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
  assert.equal(G.buildTrain(store.load()).items[0].weight, planned + 5);
  assert.ok(p.data.vm.items[0].hasMiss);
  assert.ok(p.data.vm.items[0].statusText.includes('未达标'));
  p.onUnload();
  console.log('通过：跨动作记组与撤销、单组更正、零次未达、跨日同步调重、退出恢复和批量补齐');
}

if (require.main === module) run();
module.exports = { mount, event };
