/** node scripts/verify-companion-history.js */
'use strict';
var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var GZ = require('../source/utils/engine');
var SetLog = require('../source/utils/set-log');
var H = require('../source/utils/companion-history');
var legacyProgram = require('./legacy-program');
var TODAY = '2026-12-17';

function plan(id) {
  var db = GZ.emptyProfile();
  var def = GZ.templateDef(db, id);
  assert(def, id);
  if (def.needsMax) {
    db.params.oneRM = { bench: 70, deadlift: 100, squat: 80, ohp: 30 };
    def = GZ.templateDef(db, id);
  }
  GZ.startProgram(db, def);
  assert.strictEqual(db.programs.length, 1);
  return db;
}
function legacyPlan(id) {
  var db = GZ.emptyProfile();
  GZ.startProgram(db, legacyProgram(id));
  return db;
}
function train(db, day, draft) { return GZ.buildTrain(db, { day: day, draft: draft, deload: false }); }
function save(db, day, entries, date) {
  return GZ.saveRecord(db, { date: date || '2026-12-10', day: day, entries: entries, createdAt: db.records.length + 1 });
}
function record(db, t, it, e, date) {
  var entries = {};
  entries[it.slotId] = e;
  return save(db, t.day, entries, date);
}
function logged(it, weight) {
  var actual = it.dots.map(function (dot, i) {
    if (it.isCardio) return it.reps - 3;
    if (it.inputType === 'sets') return it.scheme.repMin + (i % 2);
    return SetLog.prescribedReps(it, i) + (dot.amrap ? 2 : 0);
  });
  var entry = it.sub ? { ex: it.name, w: it.weight } : {};
  if (weight != null) SetLog.syncWeight(entry, it, weight);
  var result = SetLog.commitActuals(entry, it, actual);
  assert(result.ok);
  return result.entry;
}
function facts(db, t, it) { return H.build(db, TODAY).forItem(it, t.day); }
function summary(h) {
  return [h.totalRecords, h.progRecords, h.trainedToday, h.todayRecId, h.lastDate, h.monthCount];
}

// 浏览器按实际加载顺序，不能依赖 Node 的 module 或 global。
var browser = { window: {} };
['plan-catalog', 'engine', 'companion-history'].forEach(function (name) {
  vm.runInNewContext(fs.readFileSync(require.resolve('../source/utils/' + name), 'utf8'), browser);
});
assert(browser.window.GZ);
var empty = browser.window.CompanionHistory.build(browser.window.GZ.emptyProfile(), TODAY);
assert.deepStrictEqual(summary(empty), [0, 0, false, '', '', 0]);
assert.strictEqual(empty.forItem(null, '').length, 0);
assert.deepStrictEqual(summary(browser.window.CompanionHistory.build(browser.window.GZ.defaults(true), TODAY)), summary(empty));
assert.deepStrictEqual(H.build(null, TODAY).forItem({}, 'A'), []);

// 同一模板的不同实例不能串成绩；旧归属、乱序、同日多练、跨月、编辑和无效场次。
var db = GZ.normalize(GZ.defaults()), t = train(db), item = t.items[0];
record(db, t, item, logged(item, 50), '2026-11-30');
var past = record(db, t, item, logged(item, 55), '2026-12-01');
assert(!past.programId);
var original = H.build(db, TODAY);
assert.deepStrictEqual(original.forItem(item, t.day), ['上次实记 55 kg 总重', '上次末组实记 5 次']);
GZ.startProgram(db, GZ.templateDef(db, 'gzclp'));
var fresh = train(db);
assert.deepStrictEqual(original.forItem(fresh.items[0], fresh.day), []);
assert.deepStrictEqual(facts(db, fresh, fresh.items[0]), []);
var other = record(db, fresh, fresh.items[0], logged(fresh.items[0], 90), TODAY);
GZ.switchProgram(db, GZ.LEGACY_PID);
record(db, t, item, { v: 5, w: 66, skip: true }, '2026-11-29');
record(db, t, item, { w: 80 }, '2026-11-29').deload = true;
record(db, t, item, { v: 0 }, '2026-11-29');
record(db, t, item, { v: 5 }, '2026-11-31');
record(db, t, item, { v: 5, w: 88 }, '2026-12-18');
record(db, t, item, { v: 5, w: 88 }, TODAY).isSample = true;
var editing = record(db, t, item, logged(item, 70), TODAY);
assert.deepStrictEqual(summary(H.build(db, TODAY, editing.id)), [3, 2, false, '', past.date, 1]);
var latest = record(db, t, item, logged(item, 75), TODAY);
db.records.reverse();
assert.deepStrictEqual(summary(H.build(db, TODAY)), [5, 4, true, latest.id, TODAY, 3]);
assert.deepStrictEqual(summary(H.build(db, '2026-12-01')), [2, 2, true, past.id, past.date, 1]);
assert.deepStrictEqual(summary(H.build(db, 'bad')), [0, 0, false, '', '', 0]);
GZ.switchProgram(db, other.programId);
assert.deepStrictEqual(summary(H.build(db, TODAY)), [5, 1, true, other.id, TODAY, 1]);
assert.deepStrictEqual(facts(db, fresh, fresh.items[0]), ['上次实记 90 kg 总重', '上次末组实记 5 次']);

// 逐计划、逐训练日、逐槽位走真实记组、保存、再开场。未覆盖的新输入类型必须报错。
var days = 0, slots = 0, catalog = GZ.templateCatalog();
assert(catalog.length);
assert.strictEqual(browser.window.GZ.templateCatalog().length, catalog.length);
catalog.concat([{ id: 'liss3', legacy: true }, { id: 'hybrid4', legacy: true }]).forEach(function (tpl) {
  var db = tpl.legacy ? legacyPlan(tpl.id) : plan(tpl.id);
  assert(db.days.length, tpl.id);
  db.days.forEach(function (d) {
    var t = train(db, d.id), entries = {};
    assert(t.items.length && t.items.length === d.slots.length, tpl.id + '/' + d.id);
    t.items.forEach(function (it) { entries[it.slotId] = logged(it); });
    save(db, d.id, entries);
    days++;
  });
  var before = JSON.stringify(db), h = H.build(db, TODAY);
  assert.strictEqual(h.monthCount, db.days.length, tpl.id);
  db.days.forEach(function (d) {
    var t = train(db, d.id);
    var r = db.records.find(function (rec) { return rec.day === d.id; });
    t.items.forEach(function (it) {
      var label = tpl.id + '/' + d.id + '/' + it.slotId;
      var arr = h.forItem(it, d.id), e = r.entries[it.slotId], expected = [];
      assert(it.role && e.slotRole === it.role, label);
      assert.strictEqual(e.groups.length, it.sets, label);
      if (!it.isCardio && !it.isBW && it.inputType !== 'wave') {
        expected.push('上次实记 ' + e.groups[0].weight + ' ' + it.unitText);
      }
      switch (it.inputType) {
        case 'wave': break;
        case 'cardio': expected.push('上次实记 ' + e.v + ' 分钟'); break;
        case 'amrap': case 'linear': expected.push('上次末组实记 ' + e.v + ' 次'); break;
        case 'sets': case 'fixed': case 'done':
          expected.push('上次共记 ' + e.groups.reduce(function (sum, g) { return sum + g.reps; }, 0) + ' 次');
          break;
        default: assert.fail('未验证输入类型 ' + it.inputType + ' ' + label);
      }
      assert.deepStrictEqual(arr, expected, label);
      slots++;
    });
  });
  assert.strictEqual(JSON.stringify(db), before, '历史查询不可改写档案 ' + tpl.id);
});

// 同名、同角色、同重量的分段槽位：换区间时隔断，新阶段内仍能比较。
db = plan('strongcurves');
db.days = db.days.slice(0, 1);
for (var round = 1; round <= 6; round++) {
  t = train(db);
  item = t.items[0];
  assert.strictEqual(item.name, '臀推');
  assert.strictEqual(item.reps, round <= 4 ? '12–15' : '6–8');
  if (round === 5) assert.deepStrictEqual(facts(db, t, item), []);
  if (round === 6) assert.deepStrictEqual(facts(db, t, item), ['上次实记 30 kg 总重', '上次共记 19 次']);
  record(db, t, item, logged(item, 30));
}
assert.deepStrictEqual(facts(db, t, item), ['上次实记 30 kg 总重', '用 30 kg 总重 已连续完成 2 次', '上次共记 19 次']);

// 逐组更正取当前值，不引用更正前的次数；组次与摘要冲突时不报成绩。
db = plan('db_two');
t = train(db);
item = t.items[0];
var corrected = SetLog.correctGroup(logged(item, 8), item, 0, 11, 8);
assert.strictEqual(corrected.groups[0].correctedFrom, 8);
var saved = record(db, t, item, corrected).entries[item.slotId];
assert.deepStrictEqual(facts(db, t, item), ['上次实记 8 kg 单只', '上次共记 28 次']);
saved.sets[0] = 8;
assert.deepStrictEqual(facts(db, t, item), []);
saved.sets[0] = 11;
saved.groups[0].weight = null;
assert.deepStrictEqual(facts(db, t, item), []);

db = plan('sl5x5');
t = train(db);
item = t.items[0];
var first = record(db, t, item, logged(item, 45));
var second = record(db, t, item, logged(item, 50));
var third = record(db, t, item, logged(item, 50));
assert.deepStrictEqual(facts(db, t, item), ['上次实记 50 kg 总重', '用 50 kg 总重 已连续完成 2 次', '上次末组实记 5 次']);
assert.deepStrictEqual(H.build(db, TODAY, third.id).forItem(item, t.day), ['上次实记 50 kg 总重', '上次末组实记 5 次']);
assert.deepStrictEqual(H.build(db, TODAY).forItem(item, db.days[1].id), []);
var middle = second.entries[item.slotId];
middle.groups[0].reps = 4;
assert(!facts(db, t, item).join().includes('连续'));
middle.groups[0].reps = 5;
middle.miss = true;
assert(!facts(db, t, item).join().includes('连续'));
middle.miss = false;
middle.skip = true;
first.entries[item.slotId].w = 50;
first.entries[item.slotId].groups.forEach(function (g) { g.weight = 50; });
assert(!facts(db, t, item).join().includes('连续'));
var e = third.entries[item.slotId];
e.groups[0].weight = 45;
e.w = 50;
assert.deepStrictEqual(facts(db, t, item), []);
e.groups[0].weight = 50;
e.groups.pop();
assert.deepStrictEqual(facts(db, t, item), []);
delete e.groups;
delete e.w;
assert.deepStrictEqual(facts(db, t, item), ['上次末组实记 5 次']); // 不从课表补重量和前几组
third.deload = true;
assert.deepStrictEqual(facts(db, t, item), []);
third.deload = false;
var h = H.build(db, TODAY);
[{ role: 'assist' }, { equip: '器械' }, { unitText: 'lb' }, { inputType: 'amrap' }, { inputType: 'deload' },
  { sets: 1 }, { reps: 3 }, { scheme: { amrap: true } }, { skip: true },
  { loads: [{ weight: 30 }, { weight: 40 }] }].forEach(function (patch) {
  assert.deepStrictEqual(h.forItem(Object.assign({}, item, patch), t.day), [], JSON.stringify(patch));
});
e.slotRole = 'assist';
assert.deepStrictEqual(facts(db, t, item), []);
delete e.slotRole;
assert.deepStrictEqual(facts(db, t, item), []);
e.slotRole = item.role;
delete e.slotName;
assert.deepStrictEqual(facts(db, t, item), []);

// 完成标记并不是实记次数；只记手动重量可引用。临时替换的预填 w 则不可用。
db = plan('gzclp');
db.days = db.days.slice(0, 1); // 单日自定义课表，每次保存后进入下一周。
t = train(db);
item = t.items[1];
var done = record(db, t, item, { v: '完成', w: 52.5 });
assert.deepStrictEqual(facts(db, t, item), ['上次实记 52.5 kg 总重']);
done = record(db, t, item, { v: '完成', w: 52.5 });
assert.deepStrictEqual(facts(db, t, item), ['上次实记 52.5 kg 总重', '用 52.5 kg 总重 已连续完成 2 次']);
delete done.entries[item.slotId].w;
assert.deepStrictEqual(facts(db, t, item), []);
var draft = {};
draft[item.slotId] = { ex: '负重引体向上' };
var sub = train(db, t.day, draft).items[1];
record(db, t, sub, { v: '完成', ex: sub.name, w: 5 });
assert.deepStrictEqual(facts(db, t, sub), []);
record(db, t, sub, logged(sub, 6.25));
assert.deepStrictEqual(facts(db, t, sub), ['上次实记 6.25 kg 外加', '上次共记 30 次']);
assert.deepStrictEqual(facts(db, t, item), []);
GZ.swapSlot(db, t.day, item.slotId, sub.name, 10);
var swapped = train(db, t.day).items[1];
assert.strictEqual(swapped.name, sub.name);
assert.deepStrictEqual(facts(db, t, swapped), []);
record(db, t, swapped, logged(swapped, 8.75));
assert.deepStrictEqual(facts(db, t, swapped), ['上次实记 8.75 kg 外加', '上次共记 30 次']);
GZ.addCustomEx(db, { name: '自选拉力', equip: '器械' });
GZ.swapSlot(db, t.day, item.slotId, '自选拉力', 15);
var custom = train(db, t.day).items[1];
record(db, t, custom, logged(custom, 15));
assert.deepStrictEqual(facts(db, t, custom), []); // 可被同名重建，缺少历史器材快照
record(db, t, t.items[0], { v: 1, w: 45 });
var next = train(db, t.day).items[0];
assert.notStrictEqual(next.stage, t.items[0].stage);
assert.deepStrictEqual(facts(db, t, next), []); // 同名、同槽位但已降阶

db = plan('531');
t = train(db);
var fixed = t.items.find(function (it) { return it.inputType === 'fixed'; });
var wave = t.items.find(function (it) { return it.inputType === 'wave'; });
assert.strictEqual(fixed.name, wave.name);
record(db, t, wave, logged(wave, 80));
assert.deepStrictEqual(facts(db, t, fixed), []);
assert.deepStrictEqual(facts(db, t, wave), []);
record(db, t, fixed, { v: '未完成', w: 40, reps: 37 });
assert.deepStrictEqual(facts(db, t, fixed), ['上次实记 40 kg 总重', '上次共记 37 次']);

item = t.items.find(function (it) { return it.isBW; });
var bw = record(db, t, item, { sets: item.dots.map(function () { return 8; }), w: 70 });
bw.bw = 70;
assert.deepStrictEqual(facts(db, t, item), ['上次共记 ' + (8 * item.sets) + ' 次']);
bw.entries[item.slotId].sets[0] = null;
assert.deepStrictEqual(facts(db, t, item), []);

db = legacyPlan('hybrid4');
var timed = db.days.map(function (d) { return train(db, d.id); }).find(function (t) {
  return t.items.length && t.items.every(function (it) { return it.isCardio; });
});
var cardio = timed.items[0];
record(db, timed, cardio, { v: 22 });
assert.deepStrictEqual(facts(db, timed, cardio), ['上次实记 22 分钟']);
record(db, timed, cardio, { v: 22, groups: [{ reps: 30, weight: 0 }] });
assert.deepStrictEqual(facts(db, timed, cardio), []);
record(db, timed, cardio, { v: null, w: cardio.reps });
assert.deepStrictEqual(facts(db, timed, cardio), []);

// 力量槽位临时换成有氧，只能引用同一替换动作的实记分钟。
db = plan('machine_two');
t = train(db);
item = t.items[0];
draft = {};
draft[item.slotId] = { ex: '单车' };
sub = train(db, t.day, draft).items[0];
assert(sub.sub && sub.isCardio && sub.role === item.role);
record(db, t, sub, logged(sub));
assert.deepStrictEqual(facts(db, t, sub), ['上次实记 17 分钟']);
assert.deepStrictEqual(facts(db, t, item), []);
draft[item.slotId] = { ex: '跑步机坡走' };
assert.deepStrictEqual(facts(db, t, train(db, t.day, draft).items[0]), []);

console.log('伙伴历史验证通过：' + catalog.length + ' 套在架计划及 2 套历史计划、' + days + ' 个训练日、' + slots + ' 个槽位及隔离/缺证/连续性边界');
