const assert = require('node:assert/strict');
const G = require('../source/utils/engine');

function start(template) {
  const db = G.normalize(G.defaults(false));
  G.startProgram(db, G.templateDef(db, template));
  return db;
}

// 按真实训练顺序保存，故意穿插长时间缺席。未提供的动作视为跳过。
function train(db, day, entries) {
  const n = db.records.length;
  const date = new Date(Date.UTC(2026, 0, n * 2 + (n >= 2 ? 40 : 1))).toISOString().slice(0, 10);
  return G.saveRecord(db, { day, entries, date, createdAt: n + 1 });
}

function pass(db) {
  const t = G.buildTrain(db);
  const entries = {};
  for (const it of t.items) {
    entries[it.slotId] = it.inputType === 'sets' ? { sets: Array(it.sets).fill(it.scheme.repMax) } : { v: it.reps };
  }
  train(db, t.day, entries);
  return t;
}

// StrongLifts：第三练后的 B 不被重置成 A；深蹲重量和连续失败计数都跨日。
{
  const db = start('sl5x5');
  const sessions = Array.from({ length: 6 }, () => pass(db));
  assert.deepEqual(sessions.map(t => t.day), ['SL1', 'SL2', 'SL1', 'SL2', 'SL1', 'SL2']);
  assert.deepEqual(sessions[1].items.map(i => i.repsText), ['5×5', '5×5', '1×5']);
  assert.deepEqual(sessions.map(t => t.items[0].weight), [40, 42.5, 45, 47.5, 50, 52.5]);
  assert.equal(sessions[3].items[2].weight - sessions[1].items[2].weight, 5);
  for (const day of ['SL1', 'SL2', 'SL1']) train(db, day, { [day + '1']: { w: 100, v: 4 } });
  assert.equal(G.buildTrain(db).items[0].weight, 90);
}

// Phrak：上肢每练交替；蹲、拉、蹲每三练一轮，末组到 10 次才翻倍。
{
  const db = start('greyskull');
  const sessions = Array.from({ length: 6 }, () => pass(db));
  assert.deepEqual(sessions.map(t => t.day), ['GS1', 'GS2', 'GS3', 'GS4', 'GS5', 'GS6']);
  assert.deepEqual(sessions.map(t => t.items[0].name), ['平板卧推', '站姿实力推', '平板卧推', '站姿实力推', '平板卧推', '站姿实力推']);
  assert.deepEqual(sessions.map(t => t.items[1].name), ['潘德雷划船', '负重引体向上', '潘德雷划船', '负重引体向上', '潘德雷划船', '负重引体向上']);
  assert.deepEqual(sessions.map(t => t.items[2].repsText), ['3×5+', '1×5+', '3×5+', '3×5+', '1×5+', '3×5+']);
  assert.deepEqual(sessions.filter(t => t.items[1].scheme.chinUp).map(t => t.items[1].weight), [0, 2.5, 5]);
  assert.equal(sessions[2].items[0].weight - sessions[0].items[0].weight, 2.5);
  assert.equal(sessions[4].items[2].weight - sessions[1].items[2].weight, 5);
  train(db, 'GS1', { GS11: { v: 10, w: 50 }, GS12: { v: 9, w: 50 }, GS13: { v: 10, w: 100 } });
  let states = G.replay(db).states;
  assert.deepEqual([states.GS31.weight, states.GS32.weight, states.GS33.weight], [55, 52.5, 110]);
  train(db, 'GS3', { GS31: { v: 4, w: 50 }, GS32: { v: 10, groups: [{ reps: 4 }, { reps: 5 }, { reps: 10 }] } });
  states = G.replay(db).states;
  assert.deepEqual([states.GS51.weight, states.GS52.weight], [45, 52.5]);
}
{
  const db = G.normalize(G.defaults(false));
  db.params.plates.push(0.625);
  G.startProgram(db, G.templateDef(db, 'greyskull'));
  db.params.plates = [20, 10, 5, 2.5, 1.25];
  train(db, 'GS1', { GS11: { v: 5, w: 50 }, GS12: { v: 10, w: 50 }, GS13: { v: 5, w: 100 } });
  const states = G.replay(db).states;
  assert.deepEqual([states.GS31.weight, states.GS32.weight, states.GS33.weight], [51.25, 52.5, 102.5]);
  assert.equal(G.templateDef(db, 'greyskull').days[0].slots[0].scheme.step, 2.5);
}

// Fierce 5：两周六练跨轮重复。仅凭日期间隔不增加负荷，周内重复的动作不加重。
{
  const db = start('fierce5');
  const sessions = Array.from({ length: 12 }, () => pass(db));
  const order = ['F51', 'F52', 'F53', 'F54', 'F55', 'F56'];
  assert.deepEqual(sessions.map(t => t.day), order.concat(order));
  const initial = {};
  sessions.forEach((t, i) => {
    assert.equal(t.items[0].name, i % 2 ? '前蹲' : '杠铃深蹲');
    assert.equal(t.items.length, 6);
    for (const it of t.items) {
      initial[it.name] ??= it.weight;
      const step = it.isBW ? 0 : ['杠铃深蹲', '前蹲', '罗马尼亚硬拉', '提踵'].includes(it.name) ? 5 : 2.5;
      assert.equal(it.weight, initial[it.name] + Math.floor(i / 3) * step, t.day + it.name);
      if (!it.isBW) assert.match(it.amrapHint, /每 3 练/);
    }
  });
}
{
  const db = start('fierce5');
  train(db, 'F51', { F511: { w: 100, v: 4 }, F512: { w: 50, v: 5 } });
  pass(db);
  assert.equal(G.buildTrain(db).items[0].fail, 1);
  train(db, 'F53', { F531: { v: 4 }, F532: { skip: true } });
  const states = G.replay(db).states;
  assert.equal(states.F551.weight, 85);
  assert.equal(states.F551.fail, 0);
  assert.equal(states.F552.weight, 50);
}
{
  const db = start('fierce5');
  // 乱序、全跳过和长假均不提前跨周；历史更正、删除要能撤回周末的进阶。
  train(db, 'F53', { F531: { v: 5, w: 60 } });
  train(db, 'F54', { F541: { skip: true } });
  train(db, 'F52', { F521: { v: 5, w: 50 } });
  assert.equal(G.replay(db).states.F541.weight, 50);
  const third = G.buildTrain(db, { day: 'F51', draft: { F511: { v: 5 } } });
  assert.equal(third.items[0].weight, 60);
  assert.equal(third.items[0].preview.nextWeight, '65');
  const rec = train(db, 'F51', { F511: { v: 5 } });
  let states = G.replay(db).states;
  assert.deepEqual([states.F551.weight, states.F561.weight], [65, 55]);
  G.saveRecord(db, { ...rec, entries: { F511: { v: 3 } } });
  assert.equal(G.replay(db).states.F551.weight, 60);
  G.deleteRecord(db, rec.id);
  states = G.replay(db).states;
  assert.deepEqual([states.F551.weight, states.F561.weight], [60, 50]);
}

// Reddit PPL：主项末组包含在总组数中；轻重两种处方各自进阶。
{
  const db = start('ppl');
  const sessions = Array.from({ length: 6 }, () => pass(db));
  assert.deepEqual(sessions.map(t => t.day), ['LA', 'PA', 'GA', 'LB', 'PB', 'GB']);
  assert.deepEqual(sessions.map(t => t.items[0].repsText), ['1×5+', '5×5+', '3×5+', '5×5+', '5×5+', '3×5+']);
  assert.deepEqual(sessions.map(t => t.items.reduce((sum, it) => sum + it.sets, 0)), [20, 23, 17, 24, 23, 17]);
  const states = G.replay(db).states;
  assert.equal(states.LA1.weight, sessions[0].items[0].weight + 5);
  assert.equal(states.PA1.weight, sessions[1].items[0].weight + 2.5);
  assert.equal(states.PBL.weight, sessions[4].items[1].weight + 2.5);
  assert.notEqual(states.PA1.weight, states.PBL.weight);
  assert.equal(states.GA1.weight, sessions[2].items[0].weight + 5);
  for (const day of ['GA', 'GB', 'GA']) train(db, day, { [day + '1']: { w: 100, v: 4 } });
  assert.equal(G.replay(db).states.GB1.weight, 90);
}
{
  const db = start('ppl');
  const item = G.buildTrain(db).items[2];
  assert.match(item.amrapHint, /少于 8 次/);
  train(db, 'LA', { LAA1: { w: 50, sets: [8, 7, 8] } });
  assert.equal(G.replay(db).states.LBA1.weight, 47.5);
  train(db, 'LB', { LBA1: { sets: [8, 12, 12] } });
  assert.equal(G.replay(db).states.LAA1.weight, 47.5);
  train(db, 'LA', { LAA1: { sets: [12, 12, 12] } });
  assert.equal(G.replay(db).states.LBA1.weight, 50);
  const old = structuredClone(db.days[0].slots[2]);
  delete old.scheme.strictMin;
  assert.equal(G.PROGRESSIONS.dual.evaluate(old, { weight: 50 }, { sets: [8, 7, 8] }).judgment, '保持');
}

// 存量实例未标周进阶，即使同模板另开新计划，也应按快照每次加重。
{
  const db = G.normalize(G.defaults(false));
  const legacy = G.templateDef(db, 'fierce5');
  legacy.days = legacy.days.slice(0, 3);
  for (const day of legacy.days) {
    day.slots = day.slots.slice(0, 2);
    for (const slot of day.slots) {
      delete slot.scheme.weekly;
      slot.scheme.step = 2.5;
    }
  }
  const old = G.startProgram(db, legacy);
  const rec = train(db, 'F51', { F511: { w: 60, v: 5 } });
  const fresh = G.startProgram(db, G.templateDef(db, 'fierce5'));
  const frozen = structuredClone(old.snap);
  assert.equal(G.replay(db).sessions.length, 0);
  assert.notEqual(fresh.id, old.id);
  pass(db);
  const restored = G.normalize(structuredClone(db));
  assert.deepEqual(G.programById(restored, old.id).snap, frozen);
  assert.deepEqual(G.getRecord(restored, rec.id), rec);
  G.resumeProgram(restored, old.id);
  assert.equal(restored.days.length, 3);
  assert.equal(G.replay(restored).states.F511.weight, 62.5);
}

console.log('StrongLifts, Phrak, Fierce 5, Reddit PPL and legacy replay OK');
