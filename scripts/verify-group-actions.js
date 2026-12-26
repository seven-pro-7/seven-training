// node scripts/verify-group-actions.js
// 用真实今天页、计划和存储验证。只模拟微信 API，记组、调重、撤销都不允许二次确认。
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const storage = new Map();
let page;
global.Page = (def) => { page = def; };
global.getApp = () => ({ globalData: {} });
global.wx = {
  getStorageSync: (k) => structuredClone(storage.get(k)),
  setStorageSync: (k, v) => storage.set(k, structuredClone(v)),
  removeStorageSync: (k) => storage.delete(k),
  arrayBufferToBase64: (buf) => Buffer.from(buf).toString('base64'),
  showModal: ({ title }) => assert.fail(`意外的确认弹窗：${title}`),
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
function edit(p, slot, values, i) {
  p.openGroupEditor(event(slot, { i }));
  assert.equal(p.data.groupEditor.slot, slot);
  assert.equal(p.focus, slot);
  assert.equal(p.data.focus, slot);
  for (const [k, v] of Object.entries(values)) p.onGroupInput(event(slot, { k }, String(v)));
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
  storage.clear();
  store.setSignedIn('group-test');
  const db = template === 'machine_two' ? G.emptyProfile() : G.normalize(G.defaults(false));
  if (template) G.startProgram(db, template === 'liss3' ? require('./legacy-program')(template) :
    G.templateDef(db, template, { trialProfile: { bodyWeight: 60, gender: 'female' } }));
  assert.ok(store.save(db, { fromCloud: true }));
  return mount();
}

// 非当前行直接编辑；取消或切后台不写计划，恢复后保存仍只需一次。
{
  let p = start();
  const original = store.load().days;
  dot(p, slot, 1);
  assert.deepEqual(groups(p, slot), []);
  edit(p, slot, { weight: 30 });
  p.closeGroupEditor();
  edit(p, slot, { weight: 45, reps: 8 });
  p.onUnload();
  p = mount();
  assert.equal(p.data.groupEditor.slot, slot);
  assert.equal(p.data.groupEditor.weight, '45');
  assert.equal(p.data.groupEditor.reps, '8');
  assert.deepEqual(store.load().days, original);
  assert.deepEqual(groups(p, slot), []);
  p.onGroupTarget();
  assert.equal(item(p, slot).autoWeight, 45);
  edit(p, slot, {});
  p.onGroupSelect(event(slot, {}, '2'));
  p.onGroupInput(event(slot, { k: 'weight' }, '42.5'));
  p.onGroupSave();
  assert.ok(p.data.groupEditor.future);
  assert.equal(item(p, slot).autoWeight, 45);
  p.onGroupTarget();
  assert.equal(item(p, slot).autoWeight, 42.5);
  assert.deepEqual(groups(p, slot), []);
  p.onUnload();
  p = mount();
  const adjusted = store.load().days;
  dot(p, slot, 0);
  assert.deepEqual(groups(p, slot), [[42.5, 8]]);
  assert.equal(p.entry(slot).w, undefined);
  dot(p, slot, 2);
  assert.deepEqual(groups(p, slot), [[42.5, 8], [42.5, 10], [42.5, 10]]);
  assert.equal(p.entry(slot).v, '未完成');
  dot(p, slot, 0);
  assert.ok(p.data.groupEditor.correcting);
  assert.equal(p.focus, slot);
  p.onGroupInput(event(slot, { k: 'weight' }, '45'));
  p.onGroupInput(event(slot, { k: 'reps' }, '10'));
  p.onGroupSave();
  assert.equal(p.entry(slot).v, '完成');
  assert.equal(item(p, slot).preview.judgment, '加重');
  assert.equal(p.entry(slot).groups[0].correctedFrom, 8);
  assert.deepEqual(groups(p, slot), [[45, 10], [42.5, 10], [42.5, 10]]);
  assert.deepEqual(store.load().days, adjusted);
  p.onUnload();
}

// 最后一个已亮点长按更正、点按撤销；原次数、实做重量和下一组输入都能恢复。
{
  const p = start();
  edit(p, slot, { weight: 40, reps: 7 });
  p.onGroupSave();
  edit(p, slot, { weight: 47.5, reps: 9 });
  p.onGroupTarget();
  const before = structuredClone(p.entry(slot));
  edit(p, slot, { weight: 35 }, 0);
  p.onGroupSave();
  assert.deepEqual(p.entry(slot).pending, before.pending);
  edit(p, main, {});
  p.closeGroupEditor();
  dot(p, slot, 0);
  assert.equal(p.data.groupEditor, null);
  assert.equal(p.data.focus, slot);
  assert.equal(p.restUntil, 0);
  assert.equal(p.entry(slot).pending.weight, 35);
  p.onQmAll(event(slot));
  assert.deepEqual(groups(p, slot), [[35, 7], [47.5, 9], [47.5, 10]]);
  assert.equal(p.entry(slot).w, undefined);
  assert.equal(item(p, slot).autoWeight, 47.5);
  p.onUnload();
}

// 同动作同刺激跨日同步，历史实做和暂停的计划不改；只改次数不触发调重。
{
  const p = start('ppl');
  p.switchDay('GB');
  edit(p, 'GB1', { reps: 2 }, 1);
  p.onGroupTarget();
  p.switchDay('GA');
  const original = store.load();
  const weight = item(p, 'GA1').weight;
  dot(p, 'GA1', 0);
  edit(p, 'GA1', { weight: weight + 5, reps: 4 });
  p.onGroupSave();
  assert.deepEqual(groups(p, 'GA1'), [[weight, 5], [weight + 5, 4]]);
  assert.equal(G.slotInfo(store.load(), 'GB', 'GB1').weight, weight + 5);
  assert.deepEqual(store.load().programs, original.programs);
  p.switchDay('GB');
  assert.equal(item(p, 'GB1').weight, weight + 5);
  const target = SL.groupTarget(item(p, 'GB1'), p.entry('GB1'), 1);
  assert.equal(target.weight, weight + 5, '预设次数不能把旧重量一起锁住');
  assert.equal(target.reps, 2);
  p.entry('GB1').w = weight;
  p.refresh();
  const adjusted = store.load().days;
  edit(p, 'GB1', { reps: 3 });
  p.onGroupTarget();
  dot(p, 'GB1', 0);
  assert.deepEqual(groups(p, 'GB1'), [[weight, 3]]);
  assert.deepEqual(store.load().days, adjusted);
  p.onUnload();
}

// 两个本地写入任一失败均不推进、保留弹层可重试。
for (const log of [false, true]) {
  const p = start();
  dot(p, slot, 0);
  const prev = structuredClone(p.entry(slot));
  const original = store.load();
  const save = () => log ? p.onGroupSave() : p.onGroupTarget();
  edit(p, slot, { weight: 40, reps: 8 });
  const persist = p.persistOpen;
  p.persistOpen = () => false;
  save();
  p.persistOpen = persist;
  assert.deepEqual(p.entry(slot), prev);
  assert.deepEqual(store.load().days, original.days);
  const saveDB = store.save;
  store.save = () => false;
  save();
  store.save = saveDB;
  assert.deepEqual(store.load().days, original.days);
  assert.deepEqual(p.entry(slot), prev);
  assert.deepEqual(store.loadOpen().drafts.A1[slot], prev);
  assert.equal(p.data.groupEditor.weight, '40');
  save();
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

// 同模板的新计划可复用 slotId，但不能接收旧抽屉的调重。
{
  const p = start();
  edit(p, slot, { weight: 37.5 });
  const db = store.load();
  G.startProgram(db, G.templateDef(db, 'gzclp'));
  store.save(db);
  const other = store.load();
  p.onGroupTarget();
  assert.equal(p.data.groupEditor, null);
  assert.deepEqual(store.load().days, other.days);
  assert.deepEqual(store.load().programs, other.programs);
  p.onUnload();
}

// 仅带 + 的末组选择实做次数，有氧仍按显示的分钟数直接记录。
for (const cardio of [false, true]) {
  const p = start(cardio ? 'liss3' : null);
  const it = cardio ? p.data.vm.items.find((x) => x.isCardio) : item(p, main);
  const last = it.sets - 1;
  for (let i = 0; i <= last; i++) dot(p, it.slotId, i);
  assert.equal(p.data.groupEditor, null);
  if (!cardio) {
    assert.equal(p.data.lastSet.reps, '');
    assert.equal(p.data.lastSet.value, 3);
    for (const invalid of ['', null, -1, 61, '2.5']) {
      p.onQmGateReps(event(main, {}, invalid));
      p.onQmGateSave(event(main));
      assert.equal(groups(p, main).length, last);
    }
    p.onQmGateReps(event(main, {}, '7'));
    assert.equal(groups(p, main).length, last);
    p.onQmGateSave(event(main));
  }
  assert.equal(p.data.lastSet, null);
  assert.equal(p.entry(it.slotId).v, cardio ? 25 : 7);
  dot(p, it.slotId, last);
  edit(p, it.slotId, {});
  assert.equal(p.data.groupEditor.reps, cardio ? '25' : '');
  if (!cardio) {
    p.onGroupSave();
    assert.equal(groups(p, main).length, last, '长按编辑也不能用默认值完成末组');
  }
  p.onGroupInput(event(it.slotId, { k: 'reps' }, '0'));
  p.onGroupTarget();
  dot(p, it.slotId, last);
  if (!cardio) {
    assert.equal(p.data.lastSet.reps, '');
    p.onQmGateReps(event(main, {}, 0));
    p.onQmGateSave(event(main));
  }
  assert.equal(p.entry(it.slotId).v, 0);
  p.onUnload();
}

// 没有时长目标时不能写入默认 0；手动填写后仍允许直接记组。
{
  const p = start('liss3');
  const it = p.data.vm.items.find((x) => x.isCardio);
  it.reps = null;
  dot(p, it.slotId, 0);
  assert.equal(p.data.groupEditor.reps, '');
  p.onGroupSave();
  assert.deepEqual(groups(p, it.slotId), []);
  p.onGroupInput(event(it.slotId, { k: 'reps' }, '15'));
  p.onGroupSave();
  assert.equal(p.entry(it.slotId).v, 15);
  p.onUnload();
}

// 永久换入的动作按实际名称跨日同步调重，不重写换入前的记录。
{
  const p = start();
  const db = G.normalize(G.defaults(true));
  assert.equal(G.swapSlot(db, 'A1', slot, '前蹲', 30).fromWeek, 2);
  assert.equal(G.swapSlot(db, 'A2', 'A2_2', '前蹲', 30).fromWeek, 2);
  assert.ok(store.save(db, { fromCloud: true }));
  p.refresh();
  assert.equal(item(p, slot).changed, true);
  assert.equal(item(p, slot).name, '前蹲');
  edit(p, slot, { weight: 35 });
  p.onGroupTarget();
  assert.equal(item(p, slot).autoWeight, 35);
  assert.equal(G.slotInfo(store.load(), 'A2', 'A2_2').weight, 35);
  assert.deepEqual(store.load().records, db.records);
  p.onUnload();
}

// 直接点固定次数末组，一次补齐所有漏记组，不提交整节；失败时整批回滚。
{
  const p = start();
  const persist = p.persistOpen;
  p.persistOpen = () => false;
  dot(p, slot, 2);
  assert.deepEqual(groups(p, slot), []);
  p.persistOpen = persist;
  dot(p, slot, 2);
  assert.deepEqual(groups(p, slot), [[50, 10], [50, 10], [50, 10]]);
  assert.equal(p.data.groupEditor, null);
  assert.equal(p.data.lastSet, null);
  assert.deepEqual(store.load().records, []);
  dot(p, slot, 2);
  assert.deepEqual(groups(p, slot), [[50, 10], [50, 10]]);
  p.onUnload();
}

// 直接点带 + 的末组也要明确选择次数；取消及写入失败不先记前面的组。
{
  const p = start();
  edit(p, main, { weight: 55, reps: 2 });
  p.onGroupSave();
  dot(p, main, 4);
  assert.equal(p.data.lastSet.done, 1);
  p.onQmGateReps(event(main, {}, '8'));
  p.onQmGateCancel();
  p.onQmGateSave(event(main));
  assert.deepEqual(groups(p, main), [[55, 2]]);
  dot(p, main, 4);
  assert.equal(p.data.lastSet.reps, '');
  p.onQmGateReps(event(main, {}, '4'));
  const persist = p.persistOpen;
  p.persistOpen = () => false;
  p.onQmGateSave(event(main));
  assert.equal(p.data.lastSet.reps, '4');
  assert.deepEqual(groups(p, main), [[55, 2]]);
  p.persistOpen = persist;
  p.onQmGateSave(event(main));
  assert.deepEqual(groups(p, main), [[55, 2], [55, 3], [55, 3], [55, 3], [55, 4]]);
  edit(p, main, { reps: 6 }, 4);
  p.onGroupSave();
  assert.deepEqual(groups(p, main), [[55, 2], [55, 3], [55, 3], [55, 3], [55, 6]]);
  assert.equal(p.entry(main).v, 6);
  assert.equal(p.entry(main).w, undefined);
  p.onUnload();
}

// 现场试重从空值开始，允许手填和恢复；批量补齐不写占位重量或计划。
{
  let p = start('machine_two');
  const trial = p.data.vm.items.find((it) => it.trial && !it.trial.weight);
  const plan = store.load().days;
  dot(p, trial.slotId, trial.sets - 1);
  assert.equal(p.data.groupEditor.i, 0);
  assert.equal(p.data.groupEditor.weight, '');
  p.onGroupSave();
  assert.deepEqual(groups(p, trial.slotId), []);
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
  edit(p, trial, { weight: 20 });
  p.onGroupSave();
  assert.equal(p.data.trialFeedback.firstWeight, 20);
  p.onTrialConfirm(event(trial, { action: 'edit' }));
  p.onGroupInput(event(trial, { k: 'weight' }, '15'));
  p.onGroupSave();
  assert.equal(SL.groupTarget(item(p, trial), p.entry(trial), 2).weight, 15);
  dot(p, trial, 1);
  assert.equal(p.data.trialFeedback, null);
  assert.equal(p.data.qm.weight, '15');
  p.onUnload();
}

// 参考试重已有建议重量，改重后也沿用新重量，但只改次数不能跳过体感反馈。
{
  const p = start('machine_two');
  const plan = store.load().days;
  const trial = p.data.vm.items.find((it) => it.trial && it.trial.weight).slotId;
  edit(p, trial, { weight: 20 });
  p.onGroupTarget();
  dot(p, trial, 0);
  edit(p, trial, { reps: 9 });
  p.onGroupTarget();
  assert.equal(p.data.trialFeedback.firstWeight, 20);
  p.onQmAll(event(trial));
  assert.deepEqual(groups(p, trial), [[20, 12], [20, 9], [20, 12]]);
  assert.deepEqual(store.load().days, plan);
  p.onUnload();
}

// 连撤两组后，第一组回填 20、第二组回填 25。仅改次数保留 25，明确重填 20 才延续到下一组。
for (const retype of [false, true]) {
  let p = start('machine_two');
  const trial = p.focus;
  edit(p, trial, { weight: 20 });
  p.onGroupSave();
  edit(p, trial, { weight: 25 });
  p.onGroupSave();
  dot(p, trial, 1);
  dot(p, trial, 0);
  edit(p, trial, retype ? { weight: 20, reps: 9 } : { reps: 9 });
  p.onUnload();
  p = mount();
  assert.equal(p.data.groupEditor.weight, '20');
  p.onGroupTarget();
  dot(p, trial, 0);
  dot(p, trial, 1);
  assert.deepEqual(groups(p, trial), [[20, 9], [retype ? 20 : 25, 12]]);
  p.onUnload();
}

// 点最后一组只记组，随时可撤销、编辑再记。撤销、更正、目标落盘失败均保留原状态。
{
  const p = start();
  for (const it of p.data.vm.items) if (it.slotId !== slot) p.entry(it.slotId).skip = true;
  dot(p, slot, 0);
  dot(p, slot, 1);
  dot(p, slot, 2);
  assert.equal(groups(p, slot).length, 3);
  assert.deepEqual(store.load().records, []);
  dot(p, slot, 2);
  assert.equal(groups(p, slot).length, 2);
  const prev = structuredClone(p.entry(slot));
  const persist = p.persistOpen;
  p.persistOpen = () => false;
  dot(p, slot, 1);
  assert.deepEqual(p.entry(slot), prev);
  edit(p, slot, { reps: 3 }, 1);
  p.onGroupSave();
  assert.equal(p.data.groupEditor.reps, '3');
  p.closeGroupEditor();
  edit(p, slot, { reps: 6 });
  p.onGroupTarget();
  p.onGroupSave();
  assert.deepEqual(p.entry(slot), prev);
  assert.equal(p.data.groupEditor.reps, '6');
  p.persistOpen = persist;
  p.onGroupSave();
  assert.deepEqual(groups(p, slot), [[50, 10], [50, 10], [50, 6]]);
  assert.deepEqual(store.load().records, []);
  p.onUnload();
}

// 波浪不打平，关联动作不改计划；自重不要求填写重量。
{
  const p = start('531');
  const plan = store.load().days;
  const wave = p.data.vm.items.find((it) => it.inputType === 'wave');
  edit(p, wave.slotId, { weight: 20, reps: 1 });
  p.onGroupSave();
  assert.deepEqual(groups(p, wave.slotId), [[20, 1]]);
  assert.equal(p.entry(wave.slotId).w, undefined);
  assert.equal(SL.groupTarget(wave, p.entry(wave.slotId), 1).weight, wave.loads[1].weight);
  dot(p, wave.slotId, wave.sets - 1);
  assert.equal(p.data.lastSet.done, 1);
  p.onQmGateReps(event(wave.slotId, {}, '0'));
  p.onQmGateSave(event(wave.slotId));
  assert.deepEqual(groups(p, wave.slotId), [[20, 1], [wave.loads[1].weight, wave.loads[1].reps], [wave.loads[2].weight, 0]]);
  const linked = p.data.vm.items.find((it) => it.scheme && it.scheme.link);
  edit(p, linked.slotId, { weight: 15 });
  p.onGroupSave();
  assert.deepEqual(groups(p, linked.slotId), [[15, 10]]);
  const bw = p.data.vm.items.find((it) => it.isBW);
  dot(p, bw.slotId, 0);
  assert.equal(groups(p, bw.slotId).length, 1);
  assert.deepEqual(store.load().days, plan);
  p.onUnload();
}

// PHAT 速度组由力量日关联计算，不把单组实做重量写成计划覆盖。
{
  const p = start('phat');
  p.switchDay('D3');
  const plan = store.load().days;
  const speed = item(p, 'D31');
  assert.ok(speed.scheme.powerLink);
  edit(p, speed.slotId, { weight: speed.weight - 5 });
  p.onGroupSave();
  assert.deepEqual(groups(p, speed.slotId), [[speed.weight - 5, 3]]);
  assert.deepEqual(store.load().days, plan);
  p.onUnload();
}

// 临时替换、减载只记录实际重量，不写回计划。
for (const deload of [false, true]) {
  const p = start();
  const plan = store.load().days;
  if (deload) p.deload = true;
  else p.entry(slot).ex = '前蹲';
  p.refresh();
  edit(p, slot, { weight: 27.5, reps: 8 });
  p.onGroupSave();
  assert.deepEqual(groups(p, slot), [[27.5, 8]]);
  assert.deepEqual(store.load().days, plan);
  p.onUnload();
}

// 负重引体的 0 是真实处方，不等同于现场试重缺少重量。
{
  const p = start('greyskull');
  p.switchDay('GS2');
  dot(p, 'GS22', 0);
  assert.deepEqual(groups(p, 'GS22'), [[0, 5]]);
  edit(p, 'GS22', { reps: 4 });
  assert.equal(p.data.groupEditor.weight, '0');
  p.onGroupSave();
  assert.deepEqual(groups(p, 'GS22'), [[0, 5], [0, 4]]);
  p.onUnload();
}

// 无效输入、登录门禁不记组。
{
  const p = start();
  edit(p, slot, { weight: 0 });
  p.onGroupTarget();
  assert.ok(p.data.groupEditor.error);
  p.onGroupInput(event(slot, { k: 'weight' }, '45.123'));
  p.onGroupSave();
  assert.ok(p.data.groupEditor.error);
  p.onGroupInput(event(slot, { k: 'weight' }, '45'));
  p.onGroupInput(event(slot, { k: 'reps' }, '61'));
  p.onGroupSave();
  assert.ok(p.data.groupEditor.error);
  p.closeGroupEditor();
  store.clearSignedIn();
  dot(p, slot, 0);
  assert.equal(p.data.authSheet.show, true);
  assert.deepEqual(groups(p, slot), []);
  p.onUnload();
}
console.log('今天页逐组快记、预调与恢复、更正、撤销、计划同步及失败回滚通过');
