const assert = require('node:assert/strict');
const G = require('../source/utils/engine');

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
