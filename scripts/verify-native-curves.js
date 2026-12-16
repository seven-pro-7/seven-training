'use strict';

// node scripts/verify-native-curves.js
const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const clone = x => JSON.parse(JSON.stringify(x));

const db = G.emptyProfile();
db.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
G.setBaseline(db, '杠铃深蹲', 67.5);
const def = G.templateDef(db, 'strongcurves');
const [a, b, repeat, c] = def.days;
assert.deepEqual(def.days.map(d => d.name.match(/[ABC]/)[0]), ['A', 'B', 'A', 'C']);
assert.equal(new Set(def.days.flatMap(d => d.slots.map(s => s.id))).size, 32);
assert.deepEqual(a.slots.map(s => s.blocks), repeat.slots.map(s => s.blocks));
assert.notEqual(a.slots[0].blocks[0].scheme, repeat.slots[0].blocks[0].scheme);
assert.deepEqual(a.slots[0].blocks.map(({ scheme: sc }) => [sc.sets, sc.repMin, sc.repMax]),
  [[3, 12, 15], [3, 6, 8], [4, 4, 6]]);
assert.deepEqual(b.slots[0].blocks.map(x => x.equip), ['自重', '器械', '杠铃']);
assert.deepEqual(c.slots[3].blocks.map(x => x.equip), ['哑铃', '自重', '哑铃']);

// 所有阶段的组次都能直接训练；主项变式不能冒充四大项参与 1RM 估算。
for (const day of def.days) {
  assert.equal(day.slots.length, 8);
  for (const s of day.slots) {
    assert.equal(s.prog, 'dual');
    assert.equal(s.blocks.length, 3);
    for (const block of s.blocks) {
      const slot = { ...s, ...block };
      const lb = G.libFindIn(db, slot.name);
      const sc = slot.scheme;
      assert.equal(slot.equip, lb.equip);
      assert.equal(slot.lift, G.LIFTS[lb.base] === slot.name ? lb.base : null);
      assert.equal(sc.step, lb.inc);
      assert.equal(sc.weight, slot.init.value);
      assert.equal(sc.weight === 0, slot.equip === '自重');
      assert.ok(sc.sets >= 1 && sc.repMin > 0 && sc.repMax > sc.repMin && sc.rest > 0);
      const prog = G.PROGRESSIONS.dual;
      const result = prog.evaluate(slot, prog.initState(slot), { sets: Array(sc.sets).fill(sc.repMax) });
      assert.equal(result.judgment, sc.step ? '加重' : '建议负重', slot.name);
    }
  }
}

// 按同一日期连续记完 48 练，不依赖现实日期推进。第 5 轮换入深蹲时应使用建档时的基线。
G.startProgram(db, def);
assert.equal(G.activeProgram(db).ruleVersion, 1);
const grid = G.buildPlan(db).rows;
assert.equal(grid[0].cells[1].w, '自重');
assert.equal(grid[4].cells[1].w, G.fmtW(b.slots[0].blocks[1].scheme.weight));
assert.equal(grid[8].cells[1].w, G.fmtW(b.slots[0].blocks[2].scheme.weight));
G.setBaseline(db, '杠铃深蹲', 30);
const original = clone(db.days);
for (let week = 1; week <= 12; week++) {
  const index = week <= 4 ? 0 : week <= 8 ? 1 : 2;
  for (const day of db.days) {
    const train = G.buildTrain(db);
    assert.deepEqual([train.week, train.day], [week, day.id]);
    const entries = {};
    day.slots.forEach((s, i) => {
      const { name, scheme: sc } = s.blocks[index];
      const item = train.items[i];
      assert.deepEqual([item.slotId, item.name, item.sets, item.stage, item.rest],
        [s.id, name, sc.sets, `${sc.repMin}–${sc.repMax}`, sc.rest], `${week} / ${s.id}`);
      entries[s.id] = { sets: Array(sc.sets).fill(sc.repMin) };
    });
    if (day.id === a.id) {
      if (week === 4) entries.SC11.w = 72.5;
      if (week === 5) {
        assert.equal(train.items[0].weight, 72.5, '同动作变组次保留进阶重量');
        assert.equal(train.items[2].weight, 67.5, '换入新动作使用静态起点');
      }
      if (week === 9) {
        const partial = G.buildTrain(db, { draft: { SC11: { sets: [6, 6, 6] } } });
        assert.equal(partial.items[0].logged, false, '四组处方只填三组不算完成');
      }
    }
    const rec = G.saveRecord(db, { day: day.id, date: '2026-01-01', createdAt: db.records.length + 1, entries });
    for (const item of train.items) assert.equal(rec.entries[item.slotId].slotName, item.name);
  }
}
assert.deepEqual(db.days, original);
const restored = G.normalize(clone(db));
const sessions = G.replay(restored).sessions;
assert.equal(sessions.length, 48);
for (const sess of sessions) {
  const day = G.dayById(restored, sess.rec.day);
  sess.items.forEach((item, i) => {
    const block = day.slots[i].blocks[Math.floor((sess.week - 1) / 4)];
    assert.deepEqual([item.name, item.sets, item.judgment], [block.name, block.scheme.sets, '保持']);
  });
}
const next = G.buildTrain(restored);
assert.equal(next.week, 13);
assert.deepEqual(next.items.map(x => x.repsText), a.slots.map(s => `${s.scheme.sets}×${s.scheme.repMin}–${s.scheme.repMax}`));
assert.deepEqual(next.items.map(x => x.name), a.slots.map(s => s.name));

// 删除第一练后，原第 5 轮的臀推不能因为变成第 4 轮就按高次数判失败。
const shifted = clone(db);
shifted.records.shift();
const moved = G.replay(G.normalize(shifted)).sessions.find(s => s.week === 4 && s.rec.day === a.id);
assert.equal(moved.items[0].detach, true);
assert.equal(moved.items[0].reps, 8);
assert.equal(moved.items[0].judgment, '保持');

// 未标版本的旧固定日不从新模板补动作或分段。
const old = G.emptyProfile();
const legacy = clone(def);
delete legacy.ruleVersion;
for (const day of legacy.days) {
  day.slots = day.slots.slice(0, 5);
  for (const slot of day.slots) delete slot.blocks;
}
G.startProgram(old, legacy);
const reopened = G.normalize(clone(old));
assert.equal(reopened.days[0].slots.length, 5);
const fixed = reopened.days[0].slots[2];
assert.deepEqual(G.effectiveSlot(reopened, fixed, 9).slot, fixed);
console.log('Strong Curves: ABAC · 3 blocks · 48 sessions · rollover · legacy OK');
