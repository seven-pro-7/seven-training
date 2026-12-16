const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const Log = require('../source/utils/set-log');

// Norton, 2011: the sample opens all three hypertrophy days with 6×3, 65–70%, ≤90s.
// https://simplyshredded.com/mega-feature-layne-norton-training-series-full-powerhypertrophy-routine-updated-2011.html
const db = G.emptyProfile();
db.params.oneRM = { squat: 150, deadlift: 150, ohp: 70, bench: 100 };
const before = G.templatePreview(db, 'phat');
const program = G.startProgram(db, G.templateDef(db, 'phat'));
const card = (day, opts) => G.buildTrain(db, { day, ...opts }).items[0];
let seq = 0;
function record(day, entries, deload = false) {
  return G.saveRecord(db, { day, entries, deload, date: '2026-01-01', createdAt: ++seq });
}
function checkWeight(day, kg) {
  const index = db.days.findIndex(d => d.id === day);
  const plan = G.buildPlan(db);
  assert.equal(card(day).weight, kg);
  assert.equal(G.slotInfo(db, day, day + '1').weight, kg);
  assert.equal(parseFloat(G.templatePreview(db, 'phat').days[index].slots[0].weight), kg);
  assert.equal(Number(plan.overview[index].slots[0].weight), kg);
  assert.equal(Number(plan.rows[0].cells[index].w), kg);
  assert.equal(G.buildStats(db).weightTrend[index].cols[0].data[0], kg);
}

for (const [i, link, name] of [[2, 'D11', '杠铃划船'], [3, 'D21', '杠铃深蹲'], [4, 'D12', '哑铃卧推']]) {
  const day = db.days[i], s = day.slots[0], it = card(day.id);
  const source = db.days.flatMap(d => d.slots).find(x => x.id === link);
  assert.equal(source.scheme.phatPower, true);
  assert.equal(source.name, name);
  assert.equal(s.scheme.powerLink, link);
  assert.equal(s.scheme.pct, 0.65);
  assert.equal(s.scheme.phatSpeed, true);
  assert.equal(s.prog, 'fixed');
  assert.deepEqual([it.name, it.badge, it.inputType, it.repsText, it.rest], [name, '速度组', 'fixed', '6×3', 90]);
  assert.match(it.amrapHint, /力量日.*65%/);
  const rotation = G.buildRotation(db, 1).days[i].slots[0];
  assert.doesNotMatch([it.amrapHint, before.days[i].slots[0].text, rotation.roleDesc, G.slotInfo(db, day.id, s.id).roleDesc].join(' '), /BBB|训练最大重量|50%/);
  checkWeight(day.id, parseFloat(before.days[i].slots[0].weight));
  assert.equal(G.PROGRESSIONS.fixed.evaluate(s, { weight: 20 }, { v: '完成' }, db.params, false, 4).sets, 6);
}

// D11 用 85 算出 55，而非进阶后的 87.5 算出的 57.5。D21 只取真正完成 3–5 次的最重组。
record('D1', { D11: { sets: [5, 5, 5], w: 85 }, D12: { sets: [5, 5, 5], w: 25 } });
record('D2', { D21: { sets: [5, 3, 2], w: 120, groups: [
  { reps: 5, weight: 95 }, { reps: 3, weight: 100 }, { reps: 2, weight: 120 }
] } });
assert.equal(G.replay(db).states.D11.weight, 87.5);
checkWeight('D3', 55);
checkWeight('D4', 65);
checkWeight('D5', 16);
assert.equal(G.adjustSlot(db, 'D3', 'D31', 45).baseWeight, 55);
checkWeight('D3', 45);
G.clearSlotAdjust(db, 'D3', 'D31');
checkWeight('D3', 55);

const logged = Log.commitActuals({}, card('D3'), [3, 3, 3, 3, 3, 3]).entry;
const speed = record('D3', { D31: logged });
const short = Log.commitActuals({}, card('D4'), [3, 3, 3, 3, 3, 1], { miss: true }).entry;
short.groups[5].weight = 60;
const preview = card('D4', { draft: { D41: short } });
assert.equal(preview.logged, true);
assert.equal(preview.preview.volume, 65 * 15 + 60);
record('D4', { D41: short });
record('D5', { D51: { v: '完成', w: 14 } });
const replay = G.replay(db);
const [row, squat, press] = replay.sessions.slice(2).map(s => s.items[0]);
assert.deepEqual([row.weight, row.volume, row.judgment], [55, 990, '完成']);
assert.deepEqual([squat.weight, squat.volume, squat.judgment], [60, preview.preview.volume, '未完成']);
assert.deepEqual([press.weight, press.volume, press.nextWeight], [14, 14 * 18 * 2, 16]);
assert.equal(replay.states.D11.weight, 87.5);
assert.equal(card('D5').weight, 16);

// 只在本计划、同槽位、同动作下接续。修改或删除记录后按当时的时间顺序重算。
for (const entry of [{ skip: true }, { sets: [2, 2, 1] }, { sets: [6, 6, 6] }, { ex: '潘德雷划船', sets: [5, 5, 5] }]) {
  record('D1', { D11: { ...entry, w: 150 } });
  assert.equal(card('D3').weight, 55);
}
record('D1', { D11: { sets: [4, 4, 4], w: 150 } }, true);
assert.equal(card('D3').weight, 55);
const later = record('D1', { D11: { sets: [4, 4, 4], w: 100 } });
assert.equal(card('D3').weight, 65);
const edit = card('D3', { recordId: speed.id, draft: G.editDraftFromRecord(db, speed) });
assert.deepEqual([edit.autoWeight, edit.weight], [55, 55]);
G.deleteRecord(db, later.id);
assert.equal(card('D3').weight, 55);
const frozen = structuredClone(db.days);
G.startProgram(db, G.templateDef(db, '531'));
const bbb = G.buildTrain(db, { day: 'F1' }).items[1];
assert.deepEqual([bbb.badge, bbb.sets, bbb.reps, bbb.weight], ['BBB', 5, 10, 32.5]);
assert.match(bbb.amrapHint, /训练最大重量的 50%/);
assert.equal(parseFloat(G.templatePreview(db, 'phat').days[2].slots[0].weight), 55);
assert.deepEqual(program.snap.days, frozen);
G.resumeProgram(db, program.id);
assert.equal(card('D3').weight, 55);

// 存量同名实例仍按旧版双重进阶，不按模板名迁移。
const legacy = G.emptyProfile();
const oldSlot = { id: 'D51', role: 'main', name: '平板卧推', equip: '杠铃', prog: 'dual',
  scheme: { sets: 3, repMin: 8, repMax: 12, step: 2.5, weight: 50 }, init: { type: 'fixed', value: 50 } };
G.startProgram(legacy, { template: 'phat', name: 'PHAT', progression: 'dual', trainingModel: 'volume',
  days: [{ id: 'D5', name: '胸与手臂肌肥大', slots: [oldSlot] }] });
G.saveRecord(legacy, { day: 'D5', entries: { D51: { sets: [12, 12, 12] } } });
const old = G.normalize(structuredClone(legacy));
assert.deepEqual(G.buildTrain(old, { day: 'D5' }).items.map(x => [x.name, x.repsText, x.weight]), [['平板卧推', '3×8–12', 52.5]]);
console.log('PHAT speed work: preview, logging, replay, isolation and legacy prescriptions OK');
