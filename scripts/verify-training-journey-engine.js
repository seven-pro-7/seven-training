'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const GZ = require('../source/utils/engine');
const fixed = { fixedDumbbells: true };
const copy = value => JSON.parse(JSON.stringify(value));

// 上架限制只适用于目录和模板定义；自定义计划和历史实例不依赖目录。
function verifyPublication() {
  const catalog = { plans: [], enrich: plan => plan };
  const window = { PlanCatalog: catalog };
  vm.runInNewContext(fs.readFileSync(require.resolve('../source/utils/engine'), 'utf8'), { window });
  const G = window.GZ;
  const db = G.emptyProfile();
  const def = G.templateDef(db, 'sl5x5');
  const old = G.startProgram(db, def);
  old.name = '保留我原来的名称';
  assert.equal(G.templatePreview(db, 'sl5x5').name, old.name);
  const day = db.days[0];
  const record = G.saveRecord(db, { day: day.id, entries: { [day.slots[0].id]: { w: 25, v: 5 } } });
  G.pauseProgram(db);
  G.startProgram(db, G.templateDef(db, 'gzclp'));
  catalog.isPublished = id => id === 'gzclp';
  assert.deepEqual(Array.from(G.templateCatalog(), p => p.id), ['gzclp']);
  assert.equal(G.templateDef(db, 'sl5x5'), null);
  const custom = G.startProgram(G.emptyProfile(), { ...def, template: 'custom', name: '我的计划' });
  assert.equal(custom.template, 'custom');
  const paused = G.templatePreview(db, 'sl5x5');
  assert.equal(paused.status, 'paused');
  assert.equal(paused.days[0].slots[0].weight, '27.5 kg 总重');
  G.resumeProgram(db, old.id);
  assert.equal(G.sessionResult(db, record.id).rec.programId, old.id);
  assert.equal(G.recommend(db).day, db.days[1].id);
  G.endProgram(db);
  assert.throws(() => G.resumeProgram(db, old.id), /已结束/);
  assert.equal(G.sessionResult(db, record.id).items[0].weight, 25);

  const legacy = G.normalize(G.defaults(true));
  assert.equal(G.activeProgram(legacy).template, 'gzclp-8w');
  assert(G.templatePreview(legacy, 'gzclp').live);
  assert(G.templatePreview(legacy, 'gzclp-8w').live);
  assert.equal(G.templateDef(legacy, 'gzclp-8w').template, 'gzclp');
  for (const id of ['liss3', 'hybrid4']) {
    assert(!GZ.templateCatalog().some(plan => plan.id === id));
    assert.equal(GZ.templateDef(db, id), null);
    assert.equal(GZ.templatePreview(db, id), null);
  }
}

function startAndCompare(db, id, options) {
  const before = JSON.stringify(db);
  const preview = GZ.templatePreview(db, id, options);
  const def = GZ.templateDef(db, id, options);
  assert.equal(JSON.stringify(db), before);
  GZ.startProgram(db, def);
  for (const day of preview.days) {
    const train = GZ.buildTrain(db, { day: day.id });
    assert.deepEqual(day.slots.map(s => [s.name, s.text, s.weight]), train.items.map(item => [
      item.name, item.repsText, item.isBW ? '自重' : `${item.weightText} ${item.unitText}`
    ]));
  }
  assert.equal(GZ.templatePreview(db, id).fixedDumbbells, preview.fixedDumbbells);
  return preview;
}

function verifyFixedDumbbells(id) {
  let db = GZ.emptyProfile();
  const ordinary = GZ.templateDef(db, id);
  assert(startAndCompare(db, id, fixed).fixedDumbbells);
  assert.deepEqual(GZ.templateDef(db, id), ordinary);
  const days = db.days.map(day => day.id);
  const trained = new Set();
  for (let week = 1; week <= 2; week++) {
    for (const day of days) {
      const train = GZ.buildTrain(db);
      assert.equal(train.day, day);
      assert.equal(train.week, week);
      const entries = {};
      for (const item of train.items) {
        const sc = item.scheme;
        assert.equal(sc.step, 0);
        assert.doesNotMatch(item.amrapHint, /加重|减轻|负重/);
        if (!item.isBW) {
          assert(item.canAdjust);
          assert.equal(item.weight, trained.has([item.name, sc.sets, sc.repMin, sc.repMax].join(':')) ? 6.5 : 1);
        }
        const entry = { sets: Array(item.sets).fill(week === 1 ? sc.repMax : sc.repMin - 2) };
        if (!item.isBW && week === 1) entry.w = 6.5;
        entries[item.slotId] = entry;
      }
      const rec = GZ.saveRecord(db, { day, entries, createdAt: db.records.length + 1 });
      for (const item of GZ.sessionResult(db, rec.id).items) {
        const sc = train.items.find(i => i.slotId === item.slotId).scheme;
        trained.add([item.name, sc.sets, sc.repMin, sc.repMax].join(':'));
        assert.equal(item.judgment, week === 1 ? '保持' : '未完成');
        assert.equal(item.nextWeight, item.equip === '自重' ? 0 : 6.5);
        assert.equal(item.delta, 0);
      }
      db = GZ.normalize(copy(db));
    }
  }
  assert.deepEqual(GZ.recommend(db), { day: days[0], week: 3 });
  const pid = GZ.activePid(db);
  const records = copy(db.records);
  GZ.startProgram(db, GZ.templateDef(db, 'machine_two'));
  assert(GZ.templatePreview(db, id).fixedDumbbells);
  GZ.resumeProgram(db, pid);
  assert.deepEqual(copy(db.records), records);
  assert.equal(GZ.buildTrain(db).week, 3);
}

function verifyWeights() {
  const db = GZ.emptyProfile();
  db.params.oneRM.squat = 100;
  const byModel = GZ.templateDef(db, 'db_two', fixed).days[0].slots[0];
  assert(byModel.init.value > 1);
  GZ.setBaseline(db, byModel.name, 7.5);
  startAndCompare(db, 'db_two', fixed);
  assert.equal(GZ.buildTrain(db).items[0].weight, 7.5);
  const [a, b] = db.days;
  const row = a.slots.find(s => s.name === '哑铃俯身划船');
  GZ.saveRecord(db, { day: a.id, entries: { [row.id]: { w: 5.5, sets: [12, 11, 10] } } });
  const train = GZ.buildTrain(db);
  const other = train.items.find(item => item.name === row.name);
  assert.equal(other.weight, 5.5);
  GZ.adjustSlot(db, b.id, other.slotId, 8);
  assert.equal(GZ.buildTrain(db).items.find(item => item.name === row.name).weight, 8);
  assert.equal(GZ.templatePreview(db, 'db_two').days[1].slots.find(s => s.name === row.name).weight, '8 kg 单只');
  assert.equal(GZ.replay(db).sessions[0].items.find(item => item.name === row.name).weight, 5.5);

  const machine = GZ.emptyProfile();
  assert(!startAndCompare(machine, 'machine_two', fixed).fixedDumbbells);
  const press = machine.days[0].slots[0];
  const evaluate = (weight, sets) => GZ.PROGRESSIONS.dual.evaluate(press, { weight }, { sets });
  assert.equal(press.init.value, 2.5);
  assert.equal(evaluate(2.5, [12, 11, 10]).nextWeight, 2.5);
  assert.equal(evaluate(2.5, [12, 12, 12]).nextWeight, 7.5);
  assert.equal(evaluate(7.5, [12, 11, 6]).nextWeight, 2.5);
  const rec = GZ.saveRecord(machine, { day: machine.days[0].id, entries: { [press.id]: { w: 17.5, sets: [12, 12, 12] } } });
  assert.equal(GZ.sessionResult(machine, rec.id).items[0].nextWeight, 22.5);
  assert.equal(GZ.templatePreview(machine, 'machine_two').days[0].slots[0].weight, '22.5 kg');
  assert.equal(GZ.buildTrain(machine).day, machine.days[1].id);
  assert.equal(machine.exerciseBaselines[press.name].lastWeight, 17.5);

  const adjustable = GZ.emptyProfile();
  assert(!startAndCompare(adjustable, 'db_two').fixedDumbbells);
  const slot = adjustable.days[0].slots[0];
  assert(GZ.PROGRESSIONS.dual.evaluate(slot, { weight: 6 }, { sets: [12, 12, 12] }).nextWeight > 6);
  assert(!GZ.templatePreview(adjustable, 'db_two', fixed).fixedDumbbells);
  for (const id of ['gzclp', '531', 'sl5x5', 'gbr', 'machine_two']) {
    assert.deepEqual(GZ.templateDef(db, id, fixed), GZ.templateDef(db, id));
  }
}

verifyPublication();
for (const id of ['db_two', 'hips_db', 'posture_db', 'db_strength', 'upper_db']) verifyFixedDumbbells(id);
verifyWeights();
console.log('训练引擎通过：上架边界、旧计划续练、固定哑铃两周回放、器械档位和预览一致性');
