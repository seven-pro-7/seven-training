// node scripts/verify-trial-feedback.js
// 用真实训练页、引擎、草稿序列化和本地存储；只隔离微信环境、计时器和网络。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../source/utils/engine');
const storage = new Map();
const app = { globalData: {} };
let pageDef;
global.getApp = () => app;
global.Page = (cfg) => { pageDef = cfg; };
global.wx = {
  getStorageSync: (key) => structuredClone(storage.get(key)),
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  removeStorageSync: (key) => storage.delete(key),
  arrayBufferToBase64: (buf) => Buffer.from(buf).toString('base64'),
  showModal: ({ success }) => success({ confirm: true }),
  showToast() {}
};
const store = require('../source/utils/store');
require('../source/utils/cloud').flushPending = () => {};
require('../source/pages/train/train');

const markup = ['train', 'exercise-list'].map((name) =>
  fs.readFileSync(path.join(__dirname, `../source/pages/train/${name}.wxml`), 'utf8')
).join('\n');
assert.equal((markup.match(/is="trial-feedback"/g) || []).length, 1, '只展示一处首组试重反馈');
assert.match(markup, /wx:elif="{{block\.qm\.needsWeight}}"[^>]*>(?:填重量|现场试重)<\/text>/, '缺少重量时提示填写，不显示占位值');
assert.deepEqual([...markup.matchAll(/data-feeling="(\w+)"/g)].map((m) => m[1]), ['light', 'ok', 'heavy']);
assert.deepEqual([...markup.matchAll(/data-v="([^"]+)" bindtap="onQmEffort"/g)].map((m) => m[1]), ['easy', 'steady', 'hard']);

const profile = { trialProfile: { bodyWeight: 60, gender: 'female' } };
const leg = 'machine_two_A1', chest = 'machine_two_A2';
const event = (slot, extra, value) => ({ currentTarget: { dataset: { slot, ...extra } }, detail: { value } });
const dot = (p, slot, i) => p.onQmDot(event(slot, { i }));
const input = (p, slot, k, value) => p.onGroupInput(event(slot, { k }, String(value)));
function more(p, slot, action) {
  p.openMore(event(slot));
  assert.equal(p.data.moreOpen, true);
  p.onMoreAction(event(slot, { action }));
  assert.equal(p.data.moreOpen, false);
}
function target(p, slot, values) {
  const done = p.entry(slot).groups.length;
  p.openGroupEditor(event(slot, { i: done }));
  assert.equal(p.data.groupEditor.slot, slot);
  for (const [k, value] of Object.entries(values)) input(p, slot, k, value);
  p.onGroupTarget();
  assert.equal(p.data.groupEditor, null);
  assert.equal(p.entry(slot).groups.length, done, '只存目标不记组');
}
function correctFirst(p, slot, reps, weight) {
  p.openGroupEditor(event(slot, { i: 0 }));
  assert.equal(p.data.groupEditor.correcting, true);
  input(p, slot, 'reps', reps);
  if (weight != null) input(p, slot, 'weight', weight);
  p.onGroupSave();
  assert.equal(p.data.groupEditor, null);
}
const feel = (p, slot, feeling) => p.onTrialChoose(event(slot, { feeling }));
const confirm = (p, slot, action = 'apply') => p.onTrialConfirm(event(slot, { action }));
const actual = (p, slot) => p.entry(slot).groups.map((g) => [g.weight, g.reps]);
function ready(p) {
  assert.equal(p.data.home.mode, 'ready');
  assert.equal(p.data.home.showFoot, true);
  assert.ok(!p.data.result && !p.data.celebrate && !p.data.missSheet);
  assert.equal(store.load().records.length, 0);
}
function mount() {
  const p = Object.create(pageDef);
  p.data = structuredClone(pageDef.data);
  p.setData = (patch) => {
    for (const [key, value] of Object.entries(patch)) {
      const parts = key.split('.');
      const last = parts.pop();
      parts.reduce((obj, k) => obj[k], p.data)[last] = structuredClone(value);
    }
  };
  p.armRest = () => {};
  p.onLoad();
  return p;
}
function start(template = 'machine_two', opts = profile) {
  storage.clear();
  store.setSignedIn('trial-test');
  const db = G.emptyProfile();
  G.startProgram(db, G.templateDef(db, template, opts));
  assert.ok(store.save(db, { fromCloud: true }));
  return mount();
}

// 卡片记录实际次数；未确认的建议不进草稿，不改变计划，重进不自动应用。
{
  let p = start();
  const plan = store.load().days;
  p.onRow(event(chest));
  target(p, chest, { reps: 8 });
  dot(p, chest, 0);
  assert.equal(p.data.trialFeedback.firstWeight, 15);
  assert.equal(p.data.trialFeedback.reps, 8);
  assert.ok(p.data.qm.restActive);
  const first = structuredClone(p.entry(chest));
  feel(p, chest, 'heavy');
  assert.equal(p.data.trialFeedback.weight, 10);
  p.onTrialChoose(event(chest, { d: -1 }));
  assert.equal(p.data.trialFeedback.weight, 5);
  assert.deepEqual(p.entry(chest), first);
  p.onUnload();
  p = mount();
  assert.equal(p.data.trialFeedback.feeling, '');
  assert.equal(p.data.qm.weight, '15');
  confirm(p, chest);
  assert.equal(p.entry(chest).w, undefined);
  p.openMissSheet(event(chest));
  p.closeMissSheet();
  target(p, chest, { reps: 9 });
  feel(p, chest, 'heavy');
  confirm(p, chest);
  assert.equal(p.data.trialFeedback, null);
  assert.equal(p.data.qm.weight, '10');
  assert.deepEqual(p.entry(chest).groups, first.groups);
  p.openMissSheet(event(chest));
  assert.deepEqual(p.data.missSheet.rows.map((r) => r.weight), ['15', '10', '10']);
  p.closeMissSheet();
  p.onUnload();
  p = mount();
  assert.equal(p.data.trialFeedback, null);
  assert.equal(p.data.qm.slot, chest);
  dot(p, chest, 1);
  p.onQmAll(event(chest));
  assert.deepEqual(actual(p, chest), [[15, 8], [10, 9], [10, 12]]);
  assert.equal(p.entry(chest).effort, undefined);
  assert.deepEqual(store.load().days, plan);
  p.bw = '60';
  for (const it of p.data.vm.items) if (it.slotId !== chest) p.onSkip(event(it.slotId));
  ready(p);
  p.onSubmit();
  const db = store.load();
  const rec = db.records[0];
  assert.deepEqual(rec.entries[chest].groups.map((g) => [g.weight, g.reps]), [[15, 8], [10, 9], [10, 12]]);
  assert.equal(rec.entries[chest].effort, undefined);
  assert.equal(rec.entries[chest].trialDone, undefined);
  assert.equal(G.sessionResult(db, rec.id).items.find((it) => it.slotId === chest).volume, 330);
  assert.equal(db.params.bodyWeight, 60);
  db.params.bodyWeight = 68.5;
  store.save(db);
  p.dismissResult();
  p.recordId = rec.id;
  p.day = rec.day;
  p.bw = '59.5';
  p.draft = G.editDraftFromRecord(db, rec);
  p.data.vm = G.buildTrain(db, { day: p.day, recordId: p.recordId, draft: p.draft });
  p.onSubmit();
  assert.equal(store.load().records[0].bw, 59.5);
  assert.equal(store.load().params.bodyWeight, 68.5);
  p.onUnload();
}

// 现场试重：点当前组、未来组、批量补齐、补记、重开都不能把占位值当成重量。
{
  let p = start();
  assert.equal(p.data.qm.needsWeight, true);
  dot(p, leg, 1);
  assert.ok(!p.data.groupEditor, '跳点中间组不能打开记组编辑器');
  dot(p, leg, 2);
  assert.equal(p.data.groupEditor.i, 0, '直接点末组缺重量时，先填当前组重量');
  assert.deepEqual(actual(p, leg), []);
  p.closeGroupEditor();
  dot(p, leg, 0);
  assert.equal(p.data.groupEditor.slot, leg);
  assert.equal(p.data.groupEditor.i, 0);
  assert.equal(p.data.groupEditor.weight, '');
  p.onGroupSave();
  assert.deepEqual(actual(p, leg), []);
  p.closeGroupEditor();
  p.onQmAll(event(leg));
  assert.deepEqual(actual(p, leg), []);
  assert.equal(p.data.groupEditor.slot, leg);
  p.closeGroupEditor();
  p.openMissSheet(event(leg));
  for (let i = 0; i < 3; i++) p.onMissPick(event(leg, { i }, 8));
  p.onMissSave();
  assert.equal(p.data.missSheet.ready, false);
  p.closeMissSheet();
  p.openGroupEditor(event(leg, { i: 0 }));
  input(p, leg, 'weight', 0);
  p.onGroupTarget();
  p.onGroupSave();
  assert.deepEqual(actual(p, leg), []);
  assert.equal(p.data.qm.needsWeight, true);
  assert.equal(p.data.home.showFoot, false);
  p.closeGroupEditor();
  target(p, leg, { weight: 5, reps: 7 });
  assert.deepEqual(actual(p, leg), [], '只存目标不记组');
  p.onUnload();
  p = mount();
  assert.equal(p.data.qm.needsWeight, false);
  dot(p, leg, 0);
  feel(p, leg, 'light');
  assert.equal(p.data.trialFeedback.weight, null, '次数不足且无安全减重档');
  confirm(p, leg);
  assert.deepEqual(actual(p, leg), [[5, 7]]);
  assert.equal(p.data.qm.weight, '5');
  confirm(p, leg, 'edit');
  assert.equal(p.data.groupEditor.i, 1);
  input(p, leg, 'weight', 2.5);
  p.onGroupSave();
  assert.deepEqual(actual(p, leg), [[5, 7], [2.5, 12]]);
  assert.equal(p.data.qm.weight, '2.5', '试重手动改重自动沿用到后续组');
  more(p, leg, 'undo');
  assert.deepEqual(actual(p, leg), [[5, 7]]);
  more(p, leg, 'undo');
  assert.equal(p.data.trialFeedback, null);
  assert.deepEqual(actual(p, leg), []);
  p.openGroupEditor(event(leg, { i: 0 }));
  assert.equal(Number(p.data.groupEditor.weight), 5);
  assert.equal(Number(p.data.groupEditor.reps), 7);
  input(p, leg, 'weight', 10);
  input(p, leg, 'weight', '');
  p.onGroupSave();
  assert.deepEqual(actual(p, leg), [], '清空输入后不能取上一次渲染的重量');
  p.closeGroupEditor();
  target(p, leg, { weight: 10 });
  dot(p, leg, 1);
  assert.deepEqual(actual(p, leg), [], '有实际重量也不能点击中间组补记');
  dot(p, leg, 0);
  assert.equal(p.data.trialFeedback.firstWeight, 10);
  target(p, leg, { weight: 12.5 });
  dot(p, leg, 2);
  assert.deepEqual(actual(p, leg), [[10, 7], [12.5, 12], [12.5, 12]], '撤销回填原次数，改重只影响未做组');
  p.onUnload();
}

// 缺失重量的旧满草稿：恢复时不打断，点提交才核对；补齐后仍要手动提交。
{
  let p = start();
  for (const it of p.data.vm.items) if (it.slotId !== leg) p.entry(it.slotId).skip = true;
  Object.assign(p.entry(leg), {
    done: 3, sets: [8, 9, 10],
    groups: [{ weight: 10, reps: 8 }, { weight: 0, reps: 9 }, { weight: 5, reps: 10 }]
  });
  p.onUnload();
  p = mount();
  ready(p);
  p.onSubmit();
  assert.equal(store.load().records.length, 0);
  assert.equal(p.data.missSheet.slot, leg);
  assert.equal(p.data.missSheet.ready, false);
  p.onMissInput(event(leg, { k: 'weight', i: 1 }, '7.5'));
  p.onMissSave();
  ready(p);
  p.onSubmit();
  assert.equal(store.load().records.length, 1);
  const rec = store.load().records[0];
  assert.deepEqual(rec.entries[leg].groups.map((g) => [g.weight, g.reps]), [[10, 8], [7.5, 9], [5, 10]]);
  p.onUnload();
}

// 更正、切换、恢复和忽略，均以实际首组为准；不会把第一次点击变成末组 effort。
{
  const p = start();
  p.onRow(event(chest));
  target(p, chest, { reps: 7 });
  dot(p, chest, 0);
  feel(p, chest, 'light');
  assert.equal(p.data.trialFeedback.weight, 10, '少于最低次数先减重');
  correctFirst(p, chest, 8, 20);
  assert.equal(p.data.trialFeedback.feeling, '');
  feel(p, chest, 'ok');
  assert.equal(p.data.trialFeedback.weight, 20);
  feel(p, chest, 'light');
  assert.equal(p.data.trialFeedback.weight, 25);
  const beforeConfirm = structuredClone(p.entry(chest));
  const write = p.persistOpen;
  p.persistOpen = () => false;
  confirm(p, chest);
  p.persistOpen = write;
  assert.deepEqual(p.entry(chest), beforeConfirm, '试重确认落盘失败应回滚整个草稿');
  confirm(p, chest);
  assert.equal(p.data.qm.weight, '25');
  correctFirst(p, chest, 9);
  assert.deepEqual(actual(p, chest), [[20, 9]]);
  assert.equal(p.data.qm.weight, '25');
  more(p, chest, 'skip');
  dot(p, chest, 1);
  assert.deepEqual(actual(p, chest), [[20, 9]], '跳过后不能继续记组');
  assert.equal(p.data.trialFeedback, null);
  p.onRow(event(chest));
  p.onSkip(event(chest));
  p.swapState = { slotId: chest, scope: 'once', curName: '坐姿器械推胸', sel: '坐姿划船', weight: '10' };
  p.swapConfirm();
  assert.deepEqual(actual(p, chest), []);
  assert.equal(p.data.trialFeedback, null);
  p.swapState = { slotId: chest, curName: '坐姿划船', planName: '坐姿器械推胸' };
  p.swapRestore();
  assert.equal(p.data.trialFeedback, null);
  dot(p, chest, 1);
  assert.deepEqual(actual(p, chest), [[20, 9], [25, 12]]);
  p.onGroupUndo(event(chest));
  p.onGroupUndo(event(chest));
  p.swapState = { slotId: chest, scope: 'once', curName: '坐姿器械推胸', sel: '坐姿划船', weight: '10' };
  p.swapConfirm();
  p.swapState = { slotId: chest, curName: '坐姿划船', planName: '坐姿器械推胸' };
  p.swapRestore();
  assert.deepEqual(actual(p, chest), [], '不能换回已撤销的首组');
  target(p, chest, { weight: 20, reps: 9 });
  dot(p, chest, 0);
  feel(p, chest, 'heavy');
  dot(p, chest, 1);
  assert.deepEqual(actual(p, chest), [[20, 9], [20, 12]]);
  assert.equal(p.entry(chest).effort, undefined);
  p.onUnload();
}

// 末组余力使用引擎枚举，兼容旧草稿；最后一个动作也能在提交前独立选择。
for (const [label, code] of [['轻松', 'easy'], ['刚好', 'steady'], ['吃力', 'hard']]) {
  let p = start();
  for (const it of p.data.vm.items) if (it.slotId !== chest) p.onSkip(event(it.slotId));
  p.onRow(event(chest));
  dot(p, chest, 0);
  feel(p, chest, 'heavy');
  confirm(p, chest);
  assert.equal(p.data.qm.showEffort, false);
  assert.equal(p.entry(chest).effort, undefined);
  dot(p, chest, 1);
  assert.equal(p.data.qm.showEffort, true);
  p.entry(chest).effort = label;
  p.onUnload();
  p = mount();
  assert.equal(p.data.qm.effort, code);
  p.onQmEffort(event(chest, { v: code }));
  assert.equal(p.entry(chest).effort, undefined);
  assert.equal(p.data.qm.showEffort, true);
  p.onQmEffort(event(chest, { v: code }));
  assert.equal(p.data.qm.effort, code);
  dot(p, chest, 2);
  ready(p);
  p.onSubmit();
  const entry = store.load().records[0].entries[chest];
  assert.equal(entry.effort, code);
  assert.deepEqual(entry.groups.map((g) => g.weight), [15, 10, 10]);
  p.onUnload();
}

// 两组动作：刚记完首组就轮到末组，先处理试重，不能同时问两次体感。
for (const action of ['apply', 'keep']) {
  const p = start('db_two');
  const slot = 'db_two_B4';
  p.switchDay('B');
  p.onRow(event(slot));
  dot(p, slot, 0);
  assert.equal(p.data.vm.items.find((it) => it.slotId === slot).askEffort, true);
  assert.equal(p.data.trialFeedback.remaining, 1);
  assert.equal(p.data.qm.showEffort, false);
  if (action === 'apply') {
    feel(p, slot, 'light');
    assert.equal(p.data.qm.showEffort, false);
  }
  p.onQmEffort(event(slot, { v: 'hard' }));
  assert.equal(p.entry(slot).effort, undefined);
  confirm(p, slot, action);
  assert.equal(p.data.trialFeedback, null);
  assert.equal(p.data.qm.showEffort, true);
  p.onQmEffort(event(slot, { v: 'steady' }));
  assert.equal(p.entry(slot).effort, 'steady');
  p.onUnload();
}

// 创建后切换为固定哑铃，仍要现场填重，不再建议切档。
{
  const p = start('db_two');
  const db = store.load();
  assert.equal(G.setFixedDumbbells(db, true), true);
  store.save(db, { fromCloud: true });
  p.onShow();
  const slot = p.data.qm.slot;
  assert.equal(p.data.qm.needsWeight, true);
  p.onQmAll(event(slot));
  assert.deepEqual(actual(p, slot), []);
  p.closeGroupEditor();
  target(p, slot, { weight: 8 });
  dot(p, slot, 0);
  assert.deepEqual(actual(p, slot), [[8, 12]]);
  assert.equal(p.data.trialFeedback, null);
  p.onUnload();
}

// 单只哑铃档位、无试重的自重/旧计划、同模板不同计划互不串用。
{
  const p = start('db_two');
  const slot = 'db_two_A2';
  p.onRow(event(slot));
  target(p, slot, { weight: 20 });
  dot(p, slot, 0);
  assert.equal(p.data.trialFeedback.unit, 'kg 单只');
  feel(p, slot, 'light');
  assert.equal(p.data.trialFeedback.weight, 22.5);
  confirm(p, slot, 'keep');
  assert.equal(p.data.qm.weight, '20');
  p.onRow(event('db_two_A4'));
  dot(p, 'db_two_A4', 0);
  assert.equal(p.data.trialFeedback, null);
  assert.deepEqual(actual(p, 'db_two_A4'), [[0, 15]]);
  const db = store.load();
  G.startProgram(db, G.templateDef(db, 'db_two'));
  store.save(db, { fromCloud: true });
  p.onShow();
  assert.equal(p.entry(slot).w, undefined);
  p.onRow(event(slot));
  dot(p, slot, 0);
  assert.equal(p.data.trialFeedback, null);
  p.onUnload();
}
console.log('首组试重：单页记组、确认与忽略、现场保护、逐组重算、撤销更正、末组余力、固定哑铃、换动作与草稿隔离通过');
