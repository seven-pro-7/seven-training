const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const Trial = require('../source/utils/first-load-reference');
const SL = require('../source/utils/set-log');
const opts = { trialProfile: { bodyWeight: 60, gender: 'female' } };
const restore = db => G.normalize(JSON.parse(JSON.stringify(db)));
const start = id => {
  const db = G.emptyProfile();
  G.startProgram(db, G.templateDef(db, id, opts));
  return restore(db);
};

// 试重只替代场景计划中缺乏个人依据的最低档，不改变编排、经典处方或旧档。
const assisted = new Set(['machine_two', 'db_two', 'machine_build', 'upper_db', 'db_strength', 'hips_db', 'hips_gym', 'posture_db']);
assert.equal(G.templateCatalog().length, 18);
for (const { id } of G.templateCatalog()) {
  const db = G.emptyProfile();
  const before = structuredClone(db);
  const def = G.templateDef(db, id, opts);
  const preview = G.templatePreview(db, id, opts);
  assert.deepEqual(db, before);
  assert.doesNotMatch(JSON.stringify(def), /trialProfile|bodyWeight|gender|heightCm|calculation/);
  if (!assisted.has(id)) {
    assert.deepEqual(def, G.templateDef(db, id), id);
    assert.deepEqual(preview, G.templatePreview(db, id), id);
    if (id === '531') assert.throws(() => G.startProgram(db, def), /最大重量/);
    continue;
  }
  G.startProgram(db, def);
  const saved = restore(db);
  const overview = G.buildPlan(saved).overview;
  const live = G.templatePreview(saved, id, { trialProfile: { gender: 'male', bodyWeight: 95 } });
  assert.deepEqual(saved.exerciseBaselines, before.exerciseBaselines);
  assert.deepEqual(saved.params.oneRM, before.params.oneRM);
  preview.days.forEach((day, i) => {
    const items = G.buildTrain(saved, { day: day.id }).items;
    day.slots.forEach((slot, j) => {
      const it = items[j];
      assert.equal(it.name, slot.name);
      assert.equal(live.days[i].slots[j].weight, slot.weight, `${id}: ${slot.name}`);
      assert.equal(it.trial?.kind, slot.trial?.kind);
      assert.equal(overview[i].slots[j].trial?.kind, slot.trial?.kind);
      if (!slot.trial) return;
      assert.equal(it.weight, slot.trial.weight ?? 0);
      assert.equal(it.trial.step, slot.trial.step);
      if (!it.weight) assert.equal(it.weightText, '现场试重');
      else assert.equal(slot.weight, (slot.trial.kind === 'estimate' ? '约 ' : '') + it.weightText + ' ' + it.trial.unit);
    });
  });
}

const chest = (bodyWeight, gender, heightCm) => G.templatePreview(G.emptyProfile(), 'machine_two',
  { trialProfile: { bodyWeight, gender, heightCm } }).days[0].slots[1].trial;
assert.equal(chest(60, 'female').weight, 15);
assert.match(chest(60, 'female').calculation, /60 × 0\.27 = 16\.2/);
assert.deepEqual(chest(60, 'female', 140), chest(60, 'female', 185));
assert.equal(chest(60, 'male').weight, 30);
assert.equal(chest(300, 'male').weight, 40);
assert.equal(chest(300, 'female').weight, 15);
assert.equal(chest(30, 'female').weight, 5);
for (const [kg, sex] of [[0, 'female'], [29.9, 'male'], [301, 'male'], [Infinity, 'female'], [60, 'undisclosed'], [60, undefined]]) {
  assert.equal(chest(kg, sex).kind, 'onsite');
  assert.equal(chest(kg, sex).weight, null);
}
{
  const db = G.emptyProfile();
  const press = G.templateDef(db, 'machine_two').days[0].slots[1];
  assert.equal(Trial.estimate(press, opts.trialProfile, 20, G.dumbbellSnap).kind, 'onsite');
  assert.equal(Trial.estimate({ ...press, scheme: { ...press.scheme, nativeLoad: true } }, opts.trialProfile, 5), null);
  assert.deepEqual(G.buildTrain(start('machine_two')).items.map(i => i.weight), [0, 15, 10, 0]);
  assert.deepEqual(G.buildTrain(start('db_two')).items.map(i => i.weight), [0, 4, 8, 0]);
  assert.equal(G.templatePreview(db, 'db_two', opts).days[1].slots[3].weight, '约 5 kg 单只');
  assert.equal(G.templatePreview(db, 'db_strength', opts).days[0].slots[1].weight, '现场试重');
  const fixed = { fixedDumbbells: true };
  assert.deepEqual(G.templateDef(db, 'db_two', { ...fixed, ...opts }), G.templateDef(db, 'db_two', fixed));
  G.setBaseline(db, press.name, 35, { role: press.role });
  assert.equal(G.templatePreview(db, 'machine_two', opts).days[0].slots[1].weight, '35 kg');
  assert.equal(G.templatePreview(db, 'machine_two', opts).days[0].slots[1].trial, null);
  db.params.oneRM = { squat: 100, bench: 65, deadlift: 110, ohp: 45 };
  assert.deepEqual(G.templateDef(db, 'machine_two', opts), G.templateDef(db, 'machine_two'));
}

{
  const db = start('machine_two');
  const { day, items } = G.buildTrain(db);
  const { slotId, trial } = items[1];
  const suggest = (f, n, w = 15) => Trial.suggest(trial, w, f, n, 8, G.dumbbellNudge).weight;
  assert.equal(suggest('light', 10), 20);
  assert.equal(suggest('ok', 8), 15);
  assert.equal(suggest('heavy', 8), 10);
  assert.equal(suggest('light', 7), 10);
  assert.equal(suggest('heavy', 3, 5), null);
  assert.equal(suggest('light', null), null);
  const draft = { [slotId]: { ex: '坐姿器械推肩' } };
  assert.equal(G.buildTrain(db, { draft }).items[1].trial, null);
  G.adjustSlot(db, day, slotId, 25);
  assert.equal(G.buildTrain(db).items[1].trial, null);
  G.swapSlot(db, day, slotId, '坐姿器械推肩', 10);
  assert.equal(G.buildTrain(db).items[1].trial, null);
}
for (const [id, weights, volume] of [['machine_two', [15, 10, 10], 320], ['db_two', [4, 6, 6], 304]]) {
  const db = start(id);
  const { day, items } = G.buildTrain(db);
  const it = items[1];
  let entry = {};
  weights.forEach((weight, i) => {
    entry = SL.commitGroup(entry, it, { weight, reps: i ? 10 : 8 }).entry;
  });
  entry.trialDone = true;
  const rec = G.saveRecord(db, { day, entries: { [it.slotId]: entry } });
  const saved = restore(db);
  const result = G.sessionResult(saved, rec.id).items[1];
  assert.deepEqual(result.loads.map(l => l.weight), weights);
  assert.equal(result.volume, volume);
  assert.equal(result.nextWeight, weights[2]);
  assert.equal(saved.exerciseBaselines[it.name].lastWeight, weights[2]);
  assert.doesNotMatch(JSON.stringify(rec), /trialDone|trialKind|effort/);
  assert.equal(G.buildPlan(saved).overview[0].slots[1].trial, null);
  const old = G.activeProgram(saved);
  G.startProgram(saved, G.templateDef(saved, 'sl5x5'));
  const snap = structuredClone(old.snap);
  G.templatePreview(saved, id, opts);
  assert.deepEqual(old.snap, snap);
  G.resumeProgram(saved, old.id);
  assert.equal(G.sessionResult(saved, rec.id).items[1].volume, volume);
}

for (const plan of G.templateCatalog()) {
  const db = G.emptyProfile();
  db.params.barWeight = 7.5;
  const before = structuredClone(db);
  const preview = G.templatePreview(db, plan.id);
  assert.deepEqual(db, before);
  const def = G.templateDef(db, plan.id);
  if (plan.id === '531') {
    assert.ok(preview.needsMax);
    assert.throws(() => G.startProgram(db, def), /最大重量/);
    assert.deepEqual(db, before);
    continue;
  }
  G.startProgram(db, def);
  G.normalize(db);
  assert.equal(db.records.length, 0);
  for (const day of db.days) {
    for (const item of G.buildTrain(db, { day: day.id }).items) {
      const minimum = { 自重: 0, 杠铃: 7.5, 器械: 2.5, 负重: 0, 哑铃: 1, 有氧: 0 };
      assert.equal(item.weight, minimum[item.equip], `${plan.id}: ${item.name}`);
    }
  }
}
const db = G.emptyProfile();
const p = G.startProgram(db, G.templateDef(db, 'sl5x5'));
const target = () => G.buildTrain(db, { day: 'SL1' }).items[0].weight;
assert.equal(target(), 10);
G.adjustSlot(db, 'SL1', 'SL11', 15);
assert.equal(target(), 15);
assert.equal(db.records.length, 0);
const record = G.saveRecord(db, { date: G.today(), day: 'SL1', entries: { SL11: { v: 5, w: 15 } } });
assert.equal(G.replay(db).states.SL11.weight, 17.5);
// 已完成的日仍显示这周实际重量，整轮结束才展示下周。
for (const day of db.days.slice(1)) {
  G.saveRecord(db, { date: G.today(), day: day.id, entries: { [day.slots[0].id]: { v: 5, w: 15 } } });
}
assert.equal(target(), 17.5);
const history = structuredClone(record);
assert.throws(() => G.startProgram(db, G.templateDef(db, '531')));
assert.equal(p.status, 'active');
db.params.oneRM = { squat: 110, bench: 55, deadlift: 100, ohp: 35 };
G.startProgram(db, G.templateDef(db, '531'));
assert.equal(db.days[3].slots[0].scheme.weight, 97.5);
assert.equal(p.status, 'paused');
G.resumeProgram(db, p.id);
assert.equal(target(), 17.5);
assert.deepEqual(db.records[0], history);
G.endProgram(db, p.id);
assert.throws(() => G.resumeProgram(db, p.id));
const again = G.startProgram(db, G.templateDef(db, 'sl5x5'));
assert.notEqual(again.id, p.id);
assert.equal(db.records[0].programId, p.id);
assert.equal(G.roundInfo(db).done, 0);
console.log('First loads, manual initialization, progression, 5/3/1 and history isolation OK');
