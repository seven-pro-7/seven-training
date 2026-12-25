// 原生记组 → 保存 → 回放。单组实际重量只参与统计，整项处方仍由原进阶决定。
'use strict';
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const Log = require('../source/utils/set-log');

function plan(template) {
  const db = G.normalize(G.defaults(false));
  if (template) G.startProgram(db, G.templateDef(db, template));
  return db;
}

function groups(...rows) {
  return rows.map(([weight, reps]) => ({ weight, reps }));
}

// 最后一组更正最容易误写成整项手动调重。对照相同次数、未改重的预览。
for (const [template, index] of [[null, 0], [null, 1], [null, 4], ['sl5x5', 0], ['phul', 0], ['531', 1]]) {
  const db = plan(template);
  const day = db.days[0].id;
  const it = G.buildTrain(db, { day }).items[index];
  const id = it.slotId;
  const reps = Log.prescribedReps(it, 0);
  const before = Log.commitActuals({}, it, Array(it.sets).fill(reps)).entry;
  const preview = entry => G.buildTrain(db, { day, draft: { [id]: entry } }).items[index].preview;
  const expectedNext = preview(before).nextWeight;
  const changed = Log.correctGroup(before, it, it.sets - 1, reps, it.weight + 5, { oneOnly: true });
  assert.equal(changed.w, undefined);
  const factor = it.equip === '哑铃' ? 2 : 1;
  const volume = (it.weight * it.sets + 5) * reps * factor;
  assert.equal(preview(changed).volume, Math.round(volume), id);
  const rec = G.saveRecord(db, { day, entries: { [id]: changed } });
  assert.equal(rec.entries[id].w, undefined);
  const session = G.sessionResult(db, rec.id);
  const row = session.items[index];
  assert.deepEqual([row.volume, session.volume, row.workReps], [volume, volume, reps * it.sets], id);
  assert.equal(G.buildStats(db).kpi.volumeKg, Math.round(volume));
  assert.equal(row.weight, it.weight);
  assert.equal(row.nextWeight, Number(expectedNext));
  assert.equal(G.recommendWeight(db, it.name, it.role).weight, it.weight);
  assert.equal(db.exerciseBaselines[it.name].lastWeight, it.weight);
}

// 明确校准后的计划重量是进阶基准，末组单独调轻不会撤销校准。
{
  const db = plan();
  G.adjustSlot(db, 'A1', 'A1_1', 70);
  const entry = { v: 3, groups: groups([70, 3], [70, 3], [70, 3], [70, 3], [65, 3]) };
  const rec = G.saveRecord(db, { day: 'A1', entries: { A1_1: entry } });
  const row = G.sessionResult(db, rec.id).items[0];
  assert.deepEqual([row.volume, row.weight, row.nextWeight], [1035, 70, 75]);
  assert.equal(db.exerciseBaselines[row.name].lastWeight, 70);
}

{
  const db = plan();
  const entries = {
    A1_1: { v: 3, groups: groups([60, 3], [60, 3], [60, 3], [60, 3], [80, 3]) },
    A1_2: { v: '未完成', groups: groups([50, 10], [40, 7], [45, 0]) },
    A1_3: { v: '完成', skip: true, groups: groups([30, 10], [30, 10], [30, 10]) },
    A1_4: { ex: '椭圆机', v: 20, groups: groups([0, 20]) },
    A1_5: { ex: '高脚杯深蹲', v: 15, groups: groups([12, 15], [10, 12], [10, 15]) }
  };
  const rec = G.saveRecord(db, { day: 'A1', entries });
  const session = G.sessionResult(db, rec.id);
  assert.deepEqual(session.items.map(x => x.volume), [960, 780, 0, 0, 450]);
  assert.deepEqual(session.items.map(x => x.workReps), [15, 17, 0, undefined, 42]);
  assert.equal(session.items[1].judgment, '退阶');
  const stats = G.buildStats(db).kpi;
  assert.deepEqual([session.volume, stats.volumeKg, stats.reps, stats.cardioMinutes], [2190, 2190, 74, 20]);
}

{
  const db = plan();
  const entries = {
    A1_1: { skip: true }, A1_2: { skip: true }, A1_3: { skip: true }, A1_4: { skip: true },
    A1_5: { v: '未完成', groups: groups([5, 15], [4, 9]) }
  };
  const rec = G.saveRecord(db, { day: 'A1', deload: true, entries });
  const row = G.sessionResult(db, rec.id).items[4];
  assert.deepEqual([row.workReps, row.volume, row.nextWeight], [24, 222, row.planned]);
}

for (const bw of [null, 70]) {
  const db = plan('531');
  const entries = {
    F1M: { v: 6, groups: groups([15, 5], [20, 5], [25, 6]) },
    F1B: { v: '未完成', groups: groups([15, 10], [15, 10], [15, 10], [10, 7], [10, 0]) },
    F1A2: { sets: [12, 10, 8], groups: groups([0, 12], [0, 10], [0, 8]) }
  };
  const rec = G.saveRecord(db, { day: 'F1', bw, entries });
  const [wave, fixed, , body] = G.sessionResult(db, rec.id).items;
  assert.deepEqual([wave.volume, fixed.volume, body.volume], [325, 520, bw ? 2100 : 0]);
  assert.deepEqual([wave.workReps, fixed.workReps, body.workReps], [16, 37, 30]);
}

{
  const db = plan('phul');
  const slot = db.days[0].slots[0];
  const evaluate = extra => G.PROGRESSIONS.dual.evaluate(slot, { weight: 50 }, { sets: [5, 5, 5, 5], ...extra });
  const actual = evaluate({ groups: groups([50, 5], [45, 4], [50, 5], [55, 5]) });
  assert.deepEqual([actual.workReps, actual.volume], [19, 955]);
  // 老记录只有次数、只有部分组或缺重量时，不能误用不完整的组明细。
  const incomplete = [undefined, [], groups([40, 4])];
  for (const bad of [[null, 4], [-1, 4], ['  ', 4], [40, ''], [40, -1], [40, 2.5]]) {
    incomplete.push(groups([40, 4], [40, 4], [40, 4], bad));
  }
  for (const rows of incomplete) {
    const old = evaluate({ groups: rows });
    assert.deepEqual([old.workReps, old.volume], [20, 1000]);
  }
  const old = { sets: [5, 5, 5, 5], w: 55 };
  const rec = G.saveRecord(db, { day: 'UP', entries: { UP1: old } });
  assert.equal(G.sessionResult(db, rec.id).items[0].volume, 1100);
  assert.equal(rec.entries.UP1.groups, undefined);
}

console.log('group volume ok');
