'use strict';
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const restore = db => G.normalize(JSON.parse(JSON.stringify(db)));

function start(id, options) {
  const db = G.emptyProfile();
  db.params.oneRM = { squat: 150, bench: 100, deadlift: 180, ohp: 60 };
  G.startProgram(db, G.templateDef(db, id, options));
  return db;
}

function save(db, entry, index = 0) {
  const t = G.buildTrain(db);
  const slot = t.items[index].slotId;
  const rec = G.saveRecord(db, { day: t.day, entries: { [slot]: entry }, createdAt: db.records.length + 1 });
  return G.sessionResult(db, rec.id).items[index];
}

// 同一组次的预览、提交和重载遵守计划步幅；主观轻松不能截断双倍加重或硬拉步幅。
for (const [id, reps, next] of [['greyskull', 10, 55], ['ppl', 5, 55], ['sl5x5', 5, 52.5]]) {
  for (const effort of ['easy', 'steady', 'hard', undefined]) {
    const db = start(id);
    const item = G.buildTrain(db).items[0];
    let entry = {};
    for (let n = 1; n <= item.sets; n++) {
      entry = SL.commitGroup(entry, item, { reps: n === item.sets ? reps : 5, weight: 50 }).entry;
    }
    entry.effort = effort;
    const preview = G.buildTrain(db, { draft: { [item.slotId]: entry } }).items[0].preview;
    assert.equal(Number(preview.nextWeight), next);
    const result = save(db, entry);
    assert.equal(result.nextWeight, next);
    assert.equal(result.effort, effort);
    assert.equal(G.replay(restore(db)).states[item.slotId].weight, next);
  }
}

// 旧版滚动计划没有专属规则标记，不能因升级、切换计划或编辑其他记录而重算。
{
  const db = start('greyskull');
  const old = G.activeProgram(db);
  delete old.ruleVersion;
  for (const day of db.days) for (const s of day.slots) delete s.scheme.nativeLoad;
  assert.equal(save(db, { v: 10, w: 50, effort: 'easy' }).nextWeight, 52.5);
  const history = JSON.stringify(db.records);
  G.startProgram(db, G.templateDef(db, 'greyskull'));
  const snapshot = JSON.stringify(old.snap);
  assert.equal(save(db, { v: 10, w: 50, effort: 'easy' }).nextWeight, 55);
  const restored = restore(db);
  assert.equal(JSON.stringify(G.programById(restored, old.id).snap), snapshot);
  G.resumeProgram(restored, old.id);
  assert.equal(JSON.stringify(restored.records.slice(0, 1)), history);
  assert.equal(G.replay(restored).sessions[0].items[0].nextWeight, 52.5);
}

// 显式周期不是默认八周。保存、查看暂停计划、恢复后仍保留。
{
  const db = G.emptyProfile();
  const def = G.templateDef(db, 'machine_two');
  Object.assign(def.params, { weeksPerCycle: 3, totalWeeks: 15 });
  const p = G.startProgram(db, def);
  G.startProgram(db, G.templateDef(db, 'db_two'));
  assert.equal(db.params.totalWeeks, undefined);
  const copy = restore(db);
  assert.equal(G.buildPlan(G.planView(copy, p.id)).rows.length, 3);
  G.resumeProgram(copy, p.id);
  assert.equal(copy.params.totalWeeks, 15);
  assert.equal(copy.params.weeksPerCycle, 3);
}
console.log('独立规则通过：专属加重、旧版回放、显式周期与计划隔离');
