'use strict';
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const Goals = require('../source/utils/goals');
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

// 自然周目标不按轮长推测。两练轮换和六练轮换均按建议三练设置挑战。
for (const id of ['sl5x5', 'greyskull', 'fierce5']) {
  const db = restore(start(id));
  assert.equal(Goals.computePeriodChallenges(db, null, '2026-12-01').week.primary.target, 3);
}

// 主项漏组或前组未达标不能被末组超额抵消；独立辅助动作没有波浪规则，可以按余力保持。
{
  const db = start('531');
  const initial = G.replay(db).states;
  for (let round = 1; round <= 4; round++) {
    for (const day of db.days) {
      const slot = day.slots[0];
      const entry = { v: 5 };
      if (round === 1 && day.id === 'F1') entry.groups = [3, 5, 5].map(reps => ({ reps }));
      if (round === 1 && day.id === 'F2') entry.skip = true;
      G.saveRecord(db, { day: day.id, createdAt: db.records.length + 1, entries: {
        [slot.id]: entry, [day.slots[2].id]: { w: 30, sets: [12, 12, 12], effort: 'hard' }
      } });
    }
  }
  const rp = G.replay(restore(db));
  assert.equal(rp.sessions[0].items[0].judgment, '未完成');
  assert.equal(rp.sessions[0].items[2].judgment, '保持');
  assert.equal(rp.states.F1M.weight, initial.F1M.weight);
  assert.equal(rp.states.F2M.weight, initial.F2M.weight);
  assert.equal(rp.states.F2M.fail, 0);
  assert.equal(rp.states.F3M.weight, initial.F3M.weight + 2.5);
  assert.equal(rp.states.F4M.weight, initial.F4M.weight + 5);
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
// GBR 用实际训练轮推进。轻量阶段有明确百分比，工作阶段才按完成的次数补充进阶。
for (const length of [6, 7, 8]) {
  let db = start('gbr', { weeksPerCycle: length });
  const pid = G.activePid(db);
  for (let round = 1; round <= length + 2; round++) {
    const phase = G.trainingPhase(db);
    assert.equal(phase.cycle, round > length ? 2 : 1);
    assert.equal(phase.weekInCycle, (round - 1) % length + 1);
    assert.equal(G.buildPlan(db).rows.length, length);
    if (phase.weekInCycle <= 2) assert.equal(phase.stage, 'ramp');
    if (round === length) assert.equal(phase.stage, 'review');
    for (const day of db.days) {
      const slot = day.slots[0];
      const entry = { sets: Array(slot.scheme.sets).fill(slot.scheme.repMax), effort: 'hard' };
      if (day.id === 'L1') {
        if (round === 1) entry.w = 85;
        if (round !== 1) assert.equal(G.buildTrain(db).items[0].weight, phase.weekInCycle === 1 ? 85 : phase.weekInCycle === 2 ? 95 : 100);
      }
      save(db, entry);
    }
    if (round === 1) {
      const rows = G.buildPlan(db).rows;
      assert.deepEqual(rows.slice(0, 3).map(r => Number(r.cells[0].w)), [85, 95, 100]);
      G.startProgram(db, G.templateDef(db, 'phul'));
      assert.equal(G.trainingPhase(G.planView(db, pid)).weekInCycle, 2);
      db = restore(db);
      G.resumeProgram(db, pid);
    }
  }
}
{
  const db = start('gbr');
  assert.ok(save(db, { w: 85, sets: [6, 6, 4, 6] }).nextWeight < 85);
}
{
  const db = start('phul');
  for (let i = 1; i <= 12; i++) {
    if (i === 12) assert.equal(G.trainingPhase(db).stage, 'review');
    for (const day of db.days) {
      const { sets, repMax } = day.slots[0].scheme;
      save(db, { sets: Array(sets).fill(repMax) });
    }
  }
  assert.equal(G.trainingPhase(db).cycle, 2);
  assert.equal(G.trainingPhase(db).weekInCycle, 1);
  assert.ok(G.buildTrain(db).items[0].weight > db.days[0].slots[0].init.value);
}
console.log('独立规则通过：专属加重、旧版回放、显式周期、GBR 起步与 PHUL 复盘');
