// node scripts/verify-group-actions.js
// 用真实今天页、计划和存储验证。只模拟微信 API，并手动决定确认弹窗的结果。
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const storage = new Map();
let page, modal;
global.Page = (def) => { page = def; };
global.getApp = () => ({ globalData: {} });
global.wx = {
  getStorageSync: (k) => structuredClone(storage.get(k)),
  setStorageSync: (k, v) => storage.set(k, structuredClone(v)),
  removeStorageSync: (k) => storage.delete(k),
  arrayBufferToBase64: (buf) => Buffer.from(buf).toString('base64'),
  showModal: (opts) => { modal = opts; },
  showToast() {}
};
const store = require('../source/utils/store');
require('../source/utils/cloud').flushPending = () => {};
require('../source/pages/train/train');

const main = 'A1_1', slot = 'A1_2';
const event = (slot, extra, value) => ({ currentTarget: { dataset: { slot, ...extra } }, detail: { value } });
const dot = (p, slot, i) => p.onQmDot(event(slot, { i }));
const groups = (p, slot) => p.entry(slot).groups.map((g) => [g.weight, g.reps]);
const item = (p, slot) => p.data.vm.items.find((it) => it.slotId === slot);
function edit(p, slot, values, scope = 'one', i) {
  p.openGroupEditor(event(slot, { i }));
  assert.equal(p.data.groupEditor.scope, 'one');
  for (const [k, v] of Object.entries(values)) p.onGroupInput(event(slot, { k }, String(v)));
  p.onGroupScope(event(slot, { scope }));
  assert.equal(p.data.groupEditor.scope, scope);
}
function answer(confirm) {
  const m = modal;
  assert.ok(m);
  modal = null;
  m.success({ confirm });
}
function mount() {
  const p = Object.create(page);
  p.data = structuredClone(page.data);
  p.setData = (patch) => {
    for (const [key, value] of Object.entries(patch)) {
      const path = key.split('.');
      const field = path.pop();
      path.reduce((obj, k) => obj[k], p.data)[field] = structuredClone(value);
    }
  };
  p.armRest = () => {};
  p.onLoad();
  return p;
}
function start(template) {
  modal = null;
  storage.clear();
  store.setSignedIn('group-test');
  const db = template === 'machine_two' ? G.emptyProfile() : G.normalize(G.defaults(false));
  if (template) G.startProgram(db, template === 'liss3' ? require('./legacy-program')(template) :
    G.templateDef(db, template, { trialProfile: { bodyWeight: 60, gender: 'female' } }));
  assert.ok(store.save(db, { fromCloud: true }));
  return mount();
}

// 普通圆点不可跨组。预调、切后台恢复、当前组快记、批量补齐、历史更正均不串重量。
{
  let p = start();
  const original = store.load().days;
  dot(p, slot, 2);
  assert.deepEqual(groups(p, slot), []);
  edit(p, slot, { weight: 45, reps: 8 });
  p.onGroupTarget();
  edit(p, slot, { weight: 42.5 }, 'one', 2);
  p.onGroupSave();
  assert.ok(p.data.groupEditor.future);
  p.onGroupTarget();
  assert.deepEqual(groups(p, slot), []);
  p.onUnload();
  p = mount();
  dot(p, slot, 0);
  assert.deepEqual(groups(p, slot), [[45, 8]]);
  assert.equal(p.entry(slot).w, undefined);
  assert.equal(SL.groupTarget(item(p, slot), p.entry(slot), 1).weight, 50);
  p.onQmAll(event(slot));
  assert.deepEqual(groups(p, slot), [[45, 8], [50, 10], [42.5, 10]]);
  assert.equal(p.entry(slot).v, '未完成');
  dot(p, slot, 0);
  assert.ok(p.data.groupEditor.correcting);
  assert.ok(!p.data.groupEditor.canPlan);
  p.onGroupInput(event(slot, { k: 'reps' }, '10'));
  p.onGroupSave();
  assert.equal(p.entry(slot).v, '完成');
  assert.equal(item(p, slot).preview.judgment, '加重');
  assert.equal(p.entry(slot).groups[0].correctedFrom, 8);
  assert.deepEqual(groups(p, slot), [[45, 10], [50, 10], [42.5, 10]]);
  assert.deepEqual(store.load().days, original);
  p.onUnload();
}

// 仅本组、剩余组和撤销，分别保留其它组与进行中的输入。
{
  const p = start();
  edit(p, slot, { weight: 40, reps: 7 });
  p.onGroupSave();
  edit(p, slot, { weight: 47.5, reps: 9 }, 'remaining');
  p.onGroupTarget();
  const before = structuredClone(p.entry(slot));
  edit(p, slot, { weight: 35 }, 'one', 0);
  p.onGroupSave();
  assert.deepEqual(p.entry(slot).pending, before.pending);
  p.onGroupUndo(event(slot));
  assert.equal(p.restUntil, 0);
  assert.equal(p.entry(slot).pending.weight, 35);
  p.onQmAll(event(slot));
  assert.deepEqual(groups(p, slot), [[35, 7], [47.5, 9], [47.5, 10]]);
  assert.equal(p.entry(slot).w, undefined);
  assert.equal(item(p, slot).autoWeight, 50);
  p.onUnload();
}

// 计划必须单独确认。两个本地写入任一失败均不推进、保留弹层可重试。
for (const log of [false, true]) {
  const p = start();
  dot(p, slot, 0);
  const prev = structuredClone(p.entry(slot));
  const original = store.load();
  const save = () => log ? p.onGroupSave() : p.onGroupTarget();
  edit(p, slot, { weight: 40, reps: 8 }, 'plan');
  save();
  answer(false);
  assert.deepEqual(p.entry(slot), prev);
  const persist = p.persistOpen;
  p.persistOpen = () => false;
  save();
  answer(true);
  p.persistOpen = persist;
  assert.deepEqual(store.load().days, original.days);
  const saveDB = store.save;
  store.save = () => false;
  save();
  answer(true);
  store.save = saveDB;
  assert.deepEqual(p.entry(slot), prev);
  assert.deepEqual(store.loadOpen().drafts.A1[slot], prev);
  assert.equal(p.data.groupEditor.weight, '40');
  save();
  answer(true);
  assert.equal(p.data.groupEditor, null);
  assert.equal(item(p, slot).autoWeight, 40);
  assert.deepEqual(groups(p, slot), log ? [[50, 10], [40, 8]] : [[50, 10]]);
  p.onQmAll(event(slot));
  assert.deepEqual(groups(p, slot), [[50, 10], [40, 8], [40, 10]]);
  const db = store.load();
  assert.deepEqual(db.days.slice(1), original.days.slice(1));
  assert.deepEqual(db.records, original.records);
  assert.deepEqual(db.programs, original.programs);
  p.onUnload();
}

// 同模板的新计划可复用 slotId，但不能接收旧弹窗的调重。
{
  const p = start();
  edit(p, slot, { weight: 37.5 }, 'plan');
  p.onGroupTarget();
  const db = store.load();
  G.startProgram(db, G.templateDef(db, 'gzclp'));
  store.save(db);
  const other = store.load();
  answer(true);
  assert.deepEqual(store.load().days, other.days);
  assert.deepEqual(store.load().programs, other.programs);
  p.onUnload();
}

// AMRAP 和有氧不能拿目标当实际，但明确输入的 0 是有效记录。
for (const cardio of [false, true]) {
  const p = start(cardio ? 'liss3' : null);
  const it = cardio ? p.data.vm.items.find((x) => x.isCardio) : item(p, main);
  for (let i = 0; i < it.sets; i++) dot(p, it.slotId, i);
  assert.equal(p.data.groupEditor.reps, '');
  p.onGroupSave();
  assert.equal(groups(p, it.slotId).length, it.sets - 1);
  p.onGroupInput(event(it.slotId, { k: 'reps' }, '0'));
  p.onGroupSave();
  if (modal) answer(true);
  assert.equal(p.entry(it.slotId).v, 0);
  p.onUnload();
}

// 手动调重后批量记组：末组必须补实际次数，重量不回退，也不误改工作重量。
{
  const p = start();
  edit(p, main, { weight: 55, reps: 2 }, 'remaining');
  p.onGroupSave();
  p.onQmAll(event(main));
  assert.deepEqual(groups(p, main), [[55, 2]]);
  p.onQmGateReps({ detail: { value: '6' } });
  p.onQmGateSave();
  assert.deepEqual(groups(p, main), [[55, 2], [55, 3], [55, 3], [55, 3], [55, 6]]);
  assert.equal(p.entry(main).w, undefined);
  p.onUnload();
}

// 现场试重从空值开始，允许手填和恢复；批量补齐不写占位重量或计划。
{
  let p = start('machine_two');
  const trial = p.data.vm.items.find((it) => it.trial && !it.trial.weight);
  const plan = store.load().days;
  dot(p, trial.slotId, 0);
  assert.equal(p.data.groupEditor.weight, '');
  assert.equal(p.data.groupEditor.canPlan, false);
  p.onGroupInput(event(trial.slotId, { k: 'weight' }, '20'));
  p.onGroupTarget();
  p.onUnload();
  p = mount();
  p.onQmAll(event(trial.slotId));
  assert.deepEqual(groups(p, trial.slotId), [[20, 12], [20, 12], [20, 12]]);
  assert.deepEqual(store.load().days, plan);
  p.onUnload();
}

// 第一组手填后仍可按体感试重；改完剩余组、撤销第二组不再弹同一轮反馈。
{
  const p = start('machine_two');
  const trial = p.data.qm.slot;
  edit(p, trial, { weight: 20 }, 'remaining');
  p.onGroupSave();
  assert.equal(p.data.trialFeedback.firstWeight, 20);
  p.onTrialConfirm(event(trial, { action: 'edit' }));
  assert.equal(p.data.groupEditor.scope, 'remaining');
  p.onGroupInput(event(trial, { k: 'weight' }, '15'));
  p.onGroupSave();
  p.onGroupUndo(event(trial));
  assert.equal(p.data.trialFeedback, null);
  assert.equal(p.data.qm.weight, '15');
  p.onUnload();
}

// 点最后一组二次确认；撤销、更正、目标落盘失败均保留原状态。
{
  const p = start();
  for (const it of p.data.vm.items) if (it.slotId !== slot) p.entry(it.slotId).skip = true;
  dot(p, slot, 0);
  dot(p, slot, 1);
  dot(p, slot, 2);
  assert.equal(p.data.closeConfirm, true);
  assert.equal(p.pendingClose.length, 1);
  p.onCloseConfirmNo();
  const prev = structuredClone(p.entry(slot));
  p.persistOpen = () => false;
  p.onGroupUndo(event(slot));
  assert.deepEqual(p.entry(slot), prev);
  edit(p, slot, { reps: 3 }, 'one', 1);
  p.onGroupSave();
  assert.equal(p.data.groupEditor.reps, '3');
  p.closeGroupEditor();
  edit(p, slot, { reps: 6 });
  p.onGroupTarget();
  p.onGroupSave();
  answer(true);
  assert.deepEqual(p.entry(slot), prev);
  assert.equal(p.data.groupEditor.reps, '6');
  p.onUnload();
}

// 登录门禁与不可改计划的动作。
{
  const p = start('531');
  const wave = p.data.vm.items.find((it) => it.inputType === 'wave');
  edit(p, wave.slotId, { reps: 1 });
  assert.equal(p.data.groupEditor.canPlan, false);
  assert.equal(p.data.groupEditor.canRemaining, false);
  p.onGroupSave();
  assert.equal(p.entry(wave.slotId).w, undefined);
  assert.equal(SL.groupTarget(wave, p.entry(wave.slotId), 1).weight, wave.loads[1].weight);
  p.onUnload();
}
{
  const p = start();
  p.entry(slot).ex = '前蹲';
  p.refresh();
  p.openGroupEditor(event(slot));
  assert.equal(p.data.groupEditor.canPlan, false);
  p.closeGroupEditor();
  store.clearSignedIn();
  dot(p, slot, 0);
  assert.equal(p.data.authSheet.show, true);
  assert.deepEqual(groups(p, slot), []);
  p.onUnload();
}
console.log('今天页逐组记、预调与恢复、更正、撤销、计划确认及失败回滚通过');
