'use strict';

const assert = require('node:assert/strict');
const GZ = require('../source/utils/engine');
const SetLog = require('../source/utils/set-log');
const clone = x => JSON.parse(JSON.stringify(x));

function plan(id, fixed = false, legacy = false) {
  const db = GZ.emptyProfile();
  if (id === '531') db.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
  const p = GZ.startProgram(db, GZ.templateDef(db, id, { fixedDumbbells: fixed }));
  // 独立覆盖有标记的新实例与无标记的旧档案，不依赖建计划时的默认选择。
  if (legacy) delete p.trainingModel;
  else if (!p.trainingModel) p.trainingModel = 3;
  return db;
}

function record(db, day, slot, entry) {
  const rec = GZ.saveRecord(db, { day: day.id, entries: { [slot.id]: entry }, createdAt: db.records.length + 1 });
  return GZ.sessionResult(db, rec.id).items.find(it => it.slotId === slot.id);
}

// 变式只推荐，不轮换。条件不满足时宁可为空，也不把活动准备当成力量划船。
assert.equal(GZ.LIB.length, 113);
assert(GZ.LIB.every(x => x.purpose && x.pattern && [1, 2, 3].includes(x.level) && Array.isArray(x.requires)));
for (const id of ['db_two', 'db_strength', 'hips_db', 'posture_db']) {
  const db = plan(id);
  assert.equal(GZ.fixedDumbbellMode(db), false);
  for (const day of db.days) for (const slot of day.slots) {
    const before = JSON.stringify(db);
    const options = GZ.exerciseOptions(db, slot.id);
    assert.deepEqual(GZ.exerciseOptions(db, slot.id), options);
    assert.equal(JSON.stringify(db), before);
    for (const x of options) {
      assert(x.reason && x.name !== slot.name);
      assert.equal(x.part, GZ.libFindIn(db, slot.name).part);
      assert(['自重', '哑铃'].includes(x.equip));
      assert(x.requires.every(r => ['墙面', '稳固椅子'].includes(r)));
      assert(!day.slots.some(s => s.name === x.name));
    }
  }
}
{
  const db = plan('db_two');
  const [a, b] = db.days;
  const [squat, press, row] = a.slots;
  const options = s => GZ.exerciseOptions(db, s.id);
  GZ.activeProgram(db).trainingPlace = '在家';
  assert.equal(options(squat)[0].name, '徒手深蹲');
  assert.equal(options(squat)[0].weight, 0);
  assert.deepEqual(options(press), []);
  assert.deepEqual(options(row), []);
  assert.equal(options(b.slots[3])[0].name, '哑铃弯举');
  GZ.activeProgram(db).trainingPlace = '健身房';
  assert(options(row).some(x => x.name === '单臂哑铃划船' && x.requires.includes('训练凳')));
  assert(options(press).some(x => x.name === '坐姿哑铃推肩'));
  assert.deepEqual(GZ.exerciseOptions(db, 'missing'), []);
  GZ.adjustSlot(db, a.id, squat.id, 20);
  const sub = record(db, a, squat, { ex: '徒手深蹲', sets: [12, 12, 12], effort: 'hard' });
  assert.equal(sub.judgment, '替换');
  assert.equal(sub.weight, 0);
  assert.equal(sub.nextWeight, 20);
  assert.equal(sub.effort, undefined);
  GZ.swapSlot(db, a.id, squat.id, '徒手深蹲');
  assert.equal(GZ.slotInfo(db, a.id, squat.id).weight, 0);
  assert.equal(GZ.slotInfo(db, a.id, squat.id).name, '徒手深蹲');
  assert(GZ.buildTrain(db, { day: a.id }).locked);
  assert.equal(GZ.swapContext(db, a.id, squat.id).weight, 0);
  assert.equal(options(squat)[0].name, '椅子起坐');
  assert.equal(GZ.effectiveSlot(db, squat, 2).slot.scheme.step, 0);
  assert.equal(GZ.effectiveSlot(db, squat, 1).slot.scheme.step, 2);
  record(db, a, squat, { sets: [12, 12, 12] });
  GZ.swapSlot(db, a.id, squat.id, '高脚杯深蹲');
  assert.equal(GZ.effectiveSlot(db, squat, 3).slot.scheme.step, 2);
  assert.notEqual(GZ.swapContext(db, a.id, squat.id).weight, 20);
  GZ.swapSlot(db, a.id, squat.id, '腿举');
  assert.equal(GZ.setFixedDumbbells(db, true), false);
  GZ.swapSlot(db, a.id, squat.id, '高脚杯深蹲');
  assert(GZ.setFixedDumbbells(db, true));
}
{
  const db = plan('machine_two'), [a, b] = db.days;
  const leg = a.slots[0], other = b.slots[2];
  const upper = GZ.exerciseOptions(db, b.slots[0].id).map(x => x.name);
  assert(upper.includes('对握高位下拉'));
  assert(!upper.includes('直臂下压') && !upper.includes('助力引体向上'));
  record(db, a, leg, { sets: [12, 12, 12], w: 77.5 });
  assert.equal(GZ.recommendWeight(db, leg.name, leg.role, { slot: leg }).weight, 77.5);
  assert.notEqual(GZ.recommendWeight(db, leg.name, other.role, { slot: other }).weight, 77.5);
  assert.equal(GZ.swapContext(db, b.id, other.id).lastW[leg.name], undefined);
  assert.equal(GZ.adjustSlot(db, b.id, other.id, 12.5).synced.length, 0);
  assert.equal(GZ.replay(db).states[leg.id].weight, 82.5);
  GZ.swapSlot(db, b.id, other.id, '哈克深蹲');
  assert.notEqual(GZ.exerciseOptions(db, other.id).find(x => x.name === '腿举').weight, 77.5);
}

// 逐组录入：最后一组感受只影响符合规则的下一档，预览、保存、编辑和重载一致。
for (const effort of ['hard', 'easy', 'steady', undefined, 'unknown']) {
  const db = plan('db_two'), [a, b] = db.days, row = a.slots[2];
  const item = GZ.buildTrain(db).items[2];
  let entry = {};
  for (let i = 0; i < item.sets; i++) entry = SetLog.commitGroup(entry, item, { reps: 12, weight: 20 }).entry;
  entry.effort = effort;
  const preview = GZ.buildTrain(db, { draft: { [row.id]: entry } }).items[2].preview;
  const result = record(db, a, row, entry);
  const next = effort === 'hard' ? 20 : 22.5;
  assert.equal(result.judgment, effort === 'hard' ? '保持' : '加重');
  assert.equal(result.nextWeight, next);
  assert.equal(Number(preview.nextWeight), next);
  assert.equal(result.nextFail, 0);
  assert.equal(GZ.buildTrain(db, { day: b.id }).items[1].weight, next);
  const copy = GZ.normalize(clone(db));
  assert.equal(GZ.replay(copy).states[row.id].weight, next);
  const draft = GZ.editDraftFromRecord(copy, copy.records[0]);
  assert.equal(draft[row.id].effort, effort === 'unknown' ? undefined : effort);
  if (effort === 'hard') assert.match(preview.adaptNote, /吃力/);
}
{
  const db = plan('greyskull'), day = db.days[0], slot = day.slots[0];
  const log = entry => record(db, day, slot, { w: 50, v: 10, ...entry });
  assert.equal(log({ effort: 'hard' }).nextWeight, 55);
  assert.equal(log({ effort: 'easy' }).nextWeight, 55);
  assert.equal(log({}).nextWeight, 55);
  assert.equal(log({ effort: 'easy', v: 4 }).judgment, '减载');
  assert.equal(log({ effort: 'easy', skip: true }).effort, undefined);
}
{
  const db = plan('sl5x5');
  for (let i = 0; i < 3; i++) {
    const day = db.days[i % db.days.length];
    record(db, day, day.slots[0], { w: 50, v: 4, effort: 'hard' });
  }
  assert.equal(GZ.replay(db).sessions[2].items[0].judgment, '减载');
  assert.equal(GZ.replay(db).states[db.days[0].slots[0].id].weight, 45);
}
{
  const db = plan('machine_two'), day = db.days[0], s = day.slots[0];
  const log = sets => record(db, day, s, { w: 7.5, sets, effort: 'easy' });
  assert.equal(log([12, 12, 11]).judgment, '保持');
  assert.equal(log([12, 12, 12]).nextWeight, 12.5);
  assert.equal(log([12, 12, 6]).nextWeight, 2.5);
  assert.equal(log([12, 12]).effort, undefined);
}

// 同动作但组数不同，即使次数区间相同也不能联动；旧实例继续按原规则回放。
for (const legacy of [false, true]) {
  const db = plan('db_two', true, legacy);
  const [a, b] = db.days;
  const row = a.slots.find(s => s.name === '哑铃俯身划船');
  const other = b.slots.find(s => s.name === row.name);
  other.scheme.sets = row.scheme.sets + 1;
  assert.equal(row.name, other.name);
  assert.equal(row.scheme.repMax, other.scheme.repMax);
  assert.notEqual(row.scheme.sets, other.scheme.sets);
  assert.equal(GZ.sameStimulusSlot(db, row, other), legacy);
  record(db, a, row, { w: 6.5, sets: Array(row.scheme.sets).fill(row.scheme.repMax) });
  assert.equal(GZ.replay(db).states[other.id].weight, legacy ? 6.5 : other.init.value);
  assert.equal(GZ.adjustSlot(db, a.id, row.id, 10).synced.length, legacy ? 1 : 0);
}

// 每次保存冻结当时的模式；模式来回切换、修改旧记录、暂停计划都不能重判旧进阶。
for (const fixed of [true, false]) {
  let db = plan('db_two', fixed);
  const a = db.days[0], s = a.slots[0], pid = GZ.activePid(db);
  const entry = { w: 6, sets: [12, 12, 12], effort: 'easy' };
  const first = record(db, a, s, entry);
  assert.equal(first.nextWeight, fixed ? 6 : 8);
  const before = JSON.stringify(db.records);
  assert.equal(GZ.setFixedDumbbells(db, !fixed), true);
  assert.equal(GZ.fixedDumbbellMode(db), !fixed);
  assert.equal(GZ.templatePreview(db, 'db_two').fixedDumbbells, !fixed);
  assert.equal(JSON.stringify(db.records), before);
  const second = record(db, a, s, entry);
  assert.equal(second.nextWeight, fixed ? 8 : 6);
  db = GZ.normalize(clone(db));
  assert.equal(GZ.fixedDumbbellMode(db), !fixed);
  const draft = GZ.editDraftFromRecord(db, db.records[0]);
  const item = GZ.buildTrain(db, { day: a.id, recordId: db.records[0].id, draft }).items[0];
  assert.equal(Number(item.preview.nextWeight), first.nextWeight);
  GZ.saveRecord(db, { ...db.records[0], entries: draft });
  assert(GZ.setFixedDumbbells(db, fixed));
  assert.deepEqual(GZ.replay(db).sessions.map(x => x.items[0].nextWeight), [first.nextWeight, second.nextWeight]);
  GZ.pauseProgram(db);
  assert.equal(GZ.setFixedDumbbells(db, !fixed), false);
  const active = GZ.startProgram(db, GZ.templateDef(db, 'db_two'));
  active.trainingModel = 3;
  const paused = JSON.stringify(GZ.programById(db, pid));
  assert.equal(GZ.setFixedDumbbells(GZ.planView(db, pid), false), false);
  assert(GZ.setFixedDumbbells(db, true));
  assert.equal(JSON.stringify(GZ.programById(db, pid)), paused);
  GZ.resumeProgram(db, pid);
  assert.equal(GZ.fixedDumbbellMode(db), fixed);
}
for (const id of ['gzclp', '531', 'sl5x5', 'machine_two', 'db_two']) {
  const db = plan(id, false, id === 'db_two');
  const before = JSON.stringify(db);
  assert.equal(GZ.fixedDumbbellMode(db), null);
  assert.equal(GZ.setFixedDumbbells(db, true), false);
  assert.equal(JSON.stringify(db), before);
  if (id === 'sl5x5' || id === 'machine_two') continue;
  const a = db.days[0], s = a.slots[0];
  const r = record(db, a, s, { v: 5, sets: [12, 12, 12], effort: 'hard' });
  assert.equal(db.records[0].entries[s.id].effort, undefined);
  assert.deepEqual(GZ.exerciseOptions(db, s.id), []);
  if (id === 'db_two') assert.equal(r.judgment, '加重');
}

console.log('训练负荷通过：113 个动作属性、场地和用途、变式、感受、跨日处方、固定模式、回放与旧档隔离');
