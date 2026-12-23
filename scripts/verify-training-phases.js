'use strict';

// node scripts/verify-training-phases.js
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const clone = x => JSON.parse(JSON.stringify(x));

function start(id, options) {
  const db = G.emptyProfile();
  db.params.oneRM = { bench: 80, squat: 100, deadlift: 120, ohp: 50 };
  G.startProgram(db, G.templateDef(db, id, options));
  return db;
}

// 每次只记该日的第一个动作，避免其他位置碰巧也停滞。日期固定以验证不依赖日历。
function log(db, day, entry, date = '2026-12-01') {
  const s = day.slots[0];
  return G.saveRecord(db, {
    day: day.id, date, createdAt: db.records.length + 1,
    entries: { [s.id]: entry }
  });
}
function round(db, entry) {
  return db.days.map(day => log(db, day, typeof entry === 'function' ? entry(day.slots[0]) : entry));
}
const sets = (s, n) => ({ sets: Array(s.scheme.sets).fill(n) });
const min = s => sets(s, s.scheme.repMin);
const max = s => sets(s, s.scheme.repMax);

// 目录负责定义新模板采用哪个模型；保存阶段查询本身不产生任何状态。
assert.equal(G.trainingPhase(G.emptyProfile()), null);
for (const plan of G.templateCatalog()) {
  const db = start(plan.id);
  const program = G.activeProgram(db);
  const before = JSON.stringify(db);
  const phase = G.trainingPhase(db);
  assert.equal(phase.model, plan.trainingModel, plan.id);
  assert.equal(program.trainingModel, phase.model);
  assert.equal(phase.round, 1);
  assert.equal(phase.cycle, 1);
  assert.ok(phase.label && phase.summary && phase.advice);
  assert.doesNotMatch(JSON.stringify(phase), /NaN|undefined|Infinity/);
  if (plan.id !== 'gzclp') assert.doesNotMatch(JSON.stringify(phase), /\bT[123]\b/);
  assert.equal(db.params.totalWeeks, undefined);
  assert.equal(db.params.weeksPerCycle, { 531: 4, gbr: 8, phul: 12, strongcurves: 12 }[plan.id]);
  assert.deepEqual(G.trainingPhase(db, G.replay(db)), phase);
  assert.equal(JSON.stringify(db), before);
  assert.doesNotMatch(before, /__rounds/);
  const restored = G.normalize(clone(db));
  assert.deepEqual(G.trainingPhase(restored), phase);
  assert.equal(G.buildTrain(restored).weekText, '第 1 轮');
  assert.equal(G.buildPlan(restored).next.weekText, '第 1 轮');
  const { kpi } = G.buildStats(restored);
  assert.ok(!('planned' in kpi) && !('progress' in kpi));
  assert.equal(kpi.cards[0].unit, '次');
}

// 上一练可跨月；练完立即开下一轮，无通用 8/12 周边界。编辑或删记录后重算。
{
  const db = start('machine_two');
  const [a, b] = db.days;
  assert.equal(G.trainingPhase(db).stage, 'learn');
  const first = log(db, a, min(a.slots[0]), '2026-01-01');
  const plan = G.buildPlan(db, { date: '2026-12-01' });
  assert.deepEqual([plan.weekDone, plan.weekPlanned, plan.weekProgress], [1, 2, 50]);
  assert.equal(G.buildTrain(db, { date: '2026-12-01' }).week, 1);
  const second = log(db, b, min(b.slots[0]));
  const next = G.buildTrain(db, { date: '2026-12-01' });
  assert.equal(next.isNextWeek, false);
  assert.equal(next.weekText, '第 2 轮');
  assert.equal(G.buildPlan(db, { date: '2026-12-01' }).next.isNextWeek, false);
  assert.equal(G.trainingPhase(db).stage, 'volume');
  G.saveRecord(db, { ...first, entries: { [a.slots[0].id]: max(a.slots[0]) } });
  assert.equal(G.trainingPhase(db).stage, 'reload');
  assert.ok(G.buildTrain(db).items[0].weight > next.items[0].weight);
  G.deleteRecord(db, second.id);
  assert.equal(G.trainingPhase(db).round, 1);
  log(db, b, min(b.slots[0]));
  for (let i = 2; i <= 12; i++) round(db, max);
  const vm = G.buildPlan(db);
  assert.equal(vm.cycleText, '第 13 轮');
  assert.equal(vm.rows[0].week, 13);
  assert.equal(vm.weekDone, 0);
  assert.equal(G.trainingPhase(db).round, 13);
  assert.ok(G.buildTrain(db).items[0].weight > next.items[0].weight);
  assert.equal(G.buildPlan(db, { cycle: 8 }).rows[0].cells[0].status, 'done');
}

// 同一计划的强度取决于下一练的编排；连续停滞给出可选建议，不自动改写重量。
{
  const db = start('phul');
  assert.equal(G.trainingPhase(db).stage, 'strength');
  db.days.slice(0, 2).forEach(day => log(db, day, min(day.slots[0])));
  assert.equal(G.trainingPhase(db).stage, 'establish');
}
{
  const db = start('machine_build');
  assert.equal(G.trainingPhase(db).stage, 'establish');
  round(db, min);
  assert.equal(G.trainingPhase(db).stage, 'volume');
  round(db, s => sets(s, s.scheme.repMax - 1));
  assert.equal(G.trainingPhase(db).stage, 'intensify');
  round(db, s => sets(s, s.scheme.repMin - 2));
  assert.equal(G.trainingPhase(db).stage, 'recovery');
  round(db, min);
  assert.equal(G.trainingPhase(db).stage, 'review');
}
{
  const db = start('db_two');
  G.setFixedDumbbells(db, true);
  round(db, max);
  assert.equal(G.trainingPhase(db).stage, 'control');
  const day = db.days[0], slot = day.slots[0];
  const draft = { [slot.id]: { groups: [{ reps: 8, weight: 5 }, { reps: 9, weight: 5 }] } };
  assert.equal(G.buildTrain(db, { draft }).items[0].askEffort, false);
}
{
  const db = start('db_two', { fixedDumbbells: true });
  const initial = G.buildTrain(db).items[0].weight;
  round(db, min);
  round(db, min);
  assert.notEqual(G.trainingPhase(db).stage, 'recovery');
  round(db, min);
  const phase = G.trainingPhase(db);
  assert.equal(phase.stage, 'recovery');
  assert.match(phase.advice, /变式|休息/);
  assert.doesNotMatch(phase.advice, /加重|调轻/);
  assert.equal(G.buildTrain(db).items[0].weight, initial);
  round(db, max);
  assert.equal(G.trainingPhase(db).stage, 'control');
  assert.equal(G.buildTrain(db).items[0].weight, initial);
}
{
  const db = start('machine_two');
  const [a, b] = db.days;
  const s = a.slots[0];
  round(db, min);
  round(db, min);
  // 临时替换不为原动作累计第三次；永久换动作也不能继承旧停滞。
  log(db, a, { ...min(s), ex: '坐姿腿屈伸' });
  log(db, b, min(b.slots[0]));
  assert.notEqual(G.trainingPhase(db).stage, 'recovery');
  round(db, min);
  assert.equal(G.trainingPhase(db).stage, 'recovery');
  const history = clone(db.records);
  G.swapSlot(db, a.id, s.id, '坐姿腿屈伸', 20);
  assert.equal(G.trainingPhase(db).stage, 'learn');
  assert.match(G.trainingPhase(db).summary, /坐姿腿屈伸/);
  assert.deepEqual(db.records, history);
}

// 线性计划沿用各自的连续失败门槛；加重、回退和恢复使用已有回放的实际工作重量。
for (const [id, threshold] of [['sl5x5', 3], ['fierce5', 2], ['greyskull', 1]]) {
  const db = start(id);
  const initial = G.buildTrain(db).items[0].weight;
  // 阈值按同处方实际尝试次数算，不是轮数；其余训练日不记这一项。
  for (let i = 1; i <= threshold; i++) {
    log(db, db.days[0], { v: 2, miss: true });
    for (const day of db.days.slice(1)) log(db, day, { skip: true });
    const phase = G.trainingPhase(db);
    assert.equal(phase.stage, i < threshold ? 'retry' : 'recovery', id);
    const weight = G.buildTrain(db).items[0].weight;
    assert.ok(i < threshold ? weight === initial : weight < initial, id);
    assert.ok(phase.summary.includes(G.fmtW(weight) + ' kg'));
  }
  round(db, { v: 5 });
  assert.equal(G.trainingPhase(db).stage, 'linear');
}
{
  const db = start('sl5x5');
  const initial = G.buildTrain(db).items[0].weight;
  for (let i = 0; i < 3; i++) {
    const day = db.days[i % db.days.length];
    log(db, day, { v: 2, miss: true });
    assert.equal(G.trainingPhase(db).stage, i < 2 ? 'retry' : 'recovery');
  }
  assert.ok(G.buildTrain(db).items[0].weight < initial);
}

// 5/3/1 保留四周波浪、减载和 TM；一个项目的失败不波及其他项目。
{
  const db = start('531');
  const first = db.days[0].slots[0];
  const tm = G.replay(db).states[first.id].weight;
  for (let cycle = 1; cycle <= 2; cycle++) {
    for (let week = 1; week <= 4; week++) {
      const phase = G.trainingPhase(db);
      assert.deepEqual([phase.cycle, phase.weekInCycle], [cycle, week]);
      const items = G.buildTrain(db).items;
      assert.ok(phase.summary.includes(G.fmtW(items[0].weight) + ' kg'));
      if (week === 4) {
        assert.equal(phase.stage, 'recovery');
        assert.equal(items[1].sets, 3);
        assert.match(phase.advice, cycle === 1 ? /保持/ : /下调/);
      }
      round(db, s => ({ v: s.id === first.id && week === 1 ? 1 : 5 }));
    }
    const states = G.replay(db).states;
    assert.equal(states[first.id].weight, cycle === 1 ? tm : G.floorTo(tm * 0.9, 2.5));
    const other = db.days[1].slots[0];
    assert.ok(states[other.id].weight > other.init.value);
  }
}

// GZCLP 的主项阶梯、计划内减载和个性化参数不被滚动轮次覆盖。
{
  const db = start('gzclp');
  const id = db.activeProgramId;
  db.params.steps.t1l = 7.5;
  round(db, { v: 0, miss: true });
  assert.match(G.trainingPhase(db).summary, /6×2\+/);
  round(db, { v: 0, miss: true });
  assert.match(G.trainingPhase(db).summary, /10×1\+/);
  round(db, { v: 0, miss: true, new5RM: 70 });
  assert.equal(G.trainingPhase(db).stage, 'rebuild');
  round(db, { v: 5 });
  round(db, { v: 5 });
  assert.equal(G.trainingPhase(db).round, 6);
  assert.equal(G.buildTrain(db).deloadSuggest, false);
  assert.notEqual(G.trainingPhase(db).stage, 'recovery');
  db.params.deloadEnabled = true; // 旧版或用户主动启用的减载仍然生效
  assert.equal(G.trainingPhase(db).stage, 'recovery');
  assert.equal(G.buildTrain(db).deloadSuggest, true);
  G.startProgram(db, G.templateDef(db, 'machine_two'));
  assert.equal(db.params.steps, undefined);
  assert.equal(G.trainingPhase(G.planView(db, id)).stage, 'recovery');
  G.resumeProgram(db, id);
  assert.equal(db.params.steps.t1l, 7.5);
  assert.equal(db.params.totalWeeks, undefined);
}

// 同名老档保留自定义周期。旧 GZCLP 的快照、记录、参数及回放也不因查看/切换而改变。
{
  const db = G.normalize(G.defaults(true));
  const original = db.activeProgramId;
  const history = clone(db.records);
  const states = G.replay(db).states;
  assert.equal(G.trainingPhase(db), null);
  const def = G.templateDef(db, 'machine_two');
  delete def.trainingModel;
  def.params = { progression: 'dual', totalWeeks: 12, weeksPerCycle: 6 };
  const legacy = G.startProgram(db, def);
  assert.equal(G.trainingPhase(db), null);
  const fresh = G.startProgram(db, G.templateDef(db, 'machine_two'));
  const snap = clone(legacy.snap);
  const oldView = G.planView(db, legacy.id);
  assert.equal(G.trainingPhase(oldView), null);
  assert.equal(G.weekText(7, oldView.params), '第 2 轮 · 第 1 周');
  assert.deepEqual(legacy.snap, snap);
  assert.equal(G.trainingPhase(db).round, 1);
  assert.equal(G.trainingPhase(G.planView(db, original)), null);
  G.resumeProgram(db, legacy.id);
  assert.equal(db.params.__rounds, undefined);
  assert.equal(db.params.totalWeeks, 12);
  assert.equal(G.buildTrain(db).weekText, '第 1 周');
  assert.equal(G.trainingPhase(G.planView(db, fresh.id)).round, 1);
  G.resumeProgram(db, original);
  assert.equal(db.params.__rounds, undefined);
  assert.deepEqual(db.records, history);
  assert.deepEqual(G.replay(db).states, states);
  const restored = G.normalize(clone(db));
  assert.equal(G.trainingPhase(restored), null);
  assert.equal(G.programById(restored, legacy.id).trainingModel, undefined);
  assert.deepEqual(G.programById(restored, legacy.id).snap, snap);
}

console.log('ok  新实例滚动轮次、按表现进阶与恢复、独立波浪和阶梯、旧档隔离');
