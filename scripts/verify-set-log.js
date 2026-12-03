/**
 * 单动作草稿：写入失败不推进、撤销只退最近一组、更正不删后续、换动作不把旧组算到新动作上。
 * 运行：node scripts/verify-set-log.js
 */
var assert = require('assert');
var GZ = require('../source/utils/engine.js');
var SL = require('../source/utils/set-log.js');

var failed = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function item(db, day, slot) { return GZ.buildTrain(db, { day: day }).items.filter(function (it) { return it.slotId === slot; })[0]; }

check('记下失败不推进，空次数不能记', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var en = { v: null, done: 0 };
  var empty = SL.commitGroup(en, it, { reps: '', weight: it.weight }, function () { return true; });
  assert.strictEqual(empty.ok, false);
  assert.strictEqual(empty.reason, 'empty');
  var blocked = SL.commitGroup(en, it, { reps: 3, weight: it.weight }, function () { return false; });
  assert.strictEqual(blocked.reason, 'write');
  assert.strictEqual(blocked.entry.done || 0, 0);
  assert.strictEqual((blocked.entry.groups || []).length, 0);
  var ok = SL.commitGroup(en, it, { reps: 3, weight: it.weight }, function () { return true; });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.index, 0);
  assert.strictEqual(ok.last, false);
  assert.strictEqual(ok.entry.v, null);
  assert.strictEqual(ok.entry.groups[0].reps, 3);
});

check('末组才把次数交给引擎，撤销只退最近一组', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var en = { v: null, done: 0, groups: [] };
  for (var i = 0; i < it.sets - 1; i++) en = SL.commitGroup(en, it, { reps: it.reps, weight: it.weight }, function () { return true; }).entry;
  assert.strictEqual(en.v, null);
  var last = SL.commitGroup(en, it, { reps: 5, weight: it.weight }, function () { return true; });
  assert.strictEqual(last.last, true);
  assert.strictEqual(last.entry.v, 5);
  var undone = SL.undoLast(last.entry, it);
  assert.strictEqual(undone.entry.groups.length, it.sets - 1);
  assert.strictEqual(undone.entry.v, null);
  assert.strictEqual(undone.entry.pending.reps, 5);
  assert.strictEqual(undone.entry.groups[0].reps, it.reps);
});

check('更正前面的组不删后面的组，也不改进行中的次数上限', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var en = { v: null, done: 0, groups: [] };
  en = SL.commitGroup(en, it, { reps: 3, weight: 60 }, function () { return true; }).entry;
  en = SL.commitGroup(en, it, { reps: 3, weight: 60 }, function () { return true; }).entry;
  en = SL.commitGroup(en, it, { reps: 3, weight: 60 }, function () { return true; }).entry;
  var fixed = SL.correctGroup(en, it, 0, 4, 60);
  assert.strictEqual(fixed.groups.length, 3);
  assert.strictEqual(fixed.groups[0].reps, 4);
  assert.strictEqual(fixed.groups[0].correctedFrom, 3);
  assert.strictEqual(fixed.groups[2].reps, 3);
  assert.strictEqual(fixed.v, null);
  assert.strictEqual(SL.clampReps(99, 'amrap'), 60);
  assert.strictEqual(SL.clampReps(400, 'cardio'), 300);
  assert.strictEqual(SL.repCap('amrap'), 60);
});

check('换动作把已记组留在原名下，不写到新动作', function () {
  var en = { v: 5, done: 5, groups: [{ reps: 5, weight: 60 }], ex: null };
  var held = SL.holdForSwap(en, '杠铃深蹲');
  held.ex = '前蹲';
  assert.strictEqual(held.groups.length, 0);
  assert.strictEqual(held.v, null);
  assert.strictEqual(held.held['杠铃深蹲'].groups.length, 1);
  var back = SL.restoreHeld(held, '杠铃深蹲');
  assert.strictEqual(back.groups[0].reps, 5);
  assert.strictEqual(back.v, 5);
  var away = SL.holdForSwap({ groups: [{ reps: 3, weight: 60 }], done: 1, v: null, held: {} }, '杠铃深蹲');
  var other = SL.restoreHeld(away, '前蹲');
  other.ex = '前蹲';
  var backAgain = SL.holdForSwap(other, '前蹲');
  var home = SL.restoreHeld(backAgain, '杠铃深蹲');
  assert.strictEqual(home.groups[0].reps, 3);
  assert.strictEqual(home.groups.length, 1);
});

check('T2 完成前不把 v 写成完成，T3 末组才写入实际次数', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var t2 = item(db, 'A1', 'A1_2');
  assert.strictEqual(t2.inputType, 'done');
  assert.strictEqual(SL.isAmrapIndex(t2, 0), false);
  assert.strictEqual(SL.isAmrapIndex(t2, t2.sets - 1), false);
  var en = { v: null, done: 0, groups: [] };
  en = SL.commitGroup(en, t2, { reps: t2.reps, weight: t2.weight }, function () { return true; }).entry;
  assert.strictEqual(en.v, null);
  while (en.groups.length < t2.sets) en = SL.commitGroup(en, t2, { reps: t2.reps, weight: t2.weight }, function () { return true; }).entry;
  assert.strictEqual(en.v, '完成');
  var t3 = item(db, 'A1', 'A1_4');
  assert.strictEqual(SL.isAmrapIndex(t3, t3.sets - 1), true);
  var e3 = { v: null, done: 0, groups: [] };
  while (e3.groups.length < t3.sets - 1) e3 = SL.commitGroup(e3, t3, { reps: t3.reps, weight: t3.weight }, function () { return true; }).entry;
  assert.strictEqual(e3.v, null);
  e3 = SL.commitGroup(e3, t3, { reps: 20, weight: t3.weight }, function () { return true; }).entry;
  assert.strictEqual(e3.v, 20);
});

check('批量补记一次写入，失败则一组都不增加，已记组不改', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var en = { v: null, done: 0, groups: [{ reps: 4, weight: it.weight }] };
  var blocked = SL.commitBatch(en, it, [
    { index: 1, reps: it.reps, weight: it.weight },
    { index: 2, reps: it.reps, weight: it.weight }
  ], function () { return false; });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.reason, 'write');
  assert.strictEqual(blocked.entry.groups.length, 1);
  assert.strictEqual(blocked.entry.groups[0].reps, 4);
  var ok = SL.commitBatch(en, it, [
    { index: 1, reps: it.reps, weight: it.weight },
    { index: 2, reps: it.reps, weight: it.weight }
  ], function () { return true; });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.entry.groups.length, 3);
  assert.strictEqual(ok.entry.groups[0].reps, 4);
  assert.strictEqual(ok.last, false);
  assert.strictEqual(ok.entry.v, null);
});

check('T2 按目标补齐才写成完成，未完成路径不写成完成', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var t2 = item(db, 'A1', 'A1_2');
  assert.strictEqual(SL.isAmrapIndex(t2, t2.sets - 1), false);
  var en = { v: null, done: 0, groups: [] };
  var adds = [];
  for (var i = 0; i < t2.sets; i++) adds.push({ index: i, reps: SL.prescribedReps(t2, i), weight: t2.weight });
  en = SL.commitBatch(en, t2, adds, function () { return true; }).entry;
  assert.strictEqual(en.v, '完成');
  assert.strictEqual(en.groups.length, t2.sets);
  var miss = SL.commitActuals({ v: null, done: 0, groups: [] }, t2, [8, 8, 0], { miss: true }, function () { return true; });
  assert.strictEqual(miss.ok, true);
  assert.strictEqual(miss.entry.v, '未完成');
  assert.strictEqual(miss.entry.reps, 16);
  assert.notStrictEqual(miss.entry.v, '完成');
  var judged = GZ.evaluate(GZ.dayById(db, 'A1').slots[1], { stage: t2.stage, weight: t2.weight, fail: 0, last3x10: 0 }, miss.entry, db.params, false);
  assert.notStrictEqual(judged.judgment, '加重');
});

check('未完成实际次数空值整批不写，0 可以记下且不当成完成', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var empty = SL.commitActuals({ groups: [] }, it, ['', 3, 3, 3, 2], { miss: true }, function () { return true; });
  assert.strictEqual(empty.ok, false);
  var zero = SL.commitActuals({ groups: [{ reps: 3, weight: it.weight }] }, it, [3, 3, 3, 3, 0], { miss: true }, function () { return true; });
  assert.strictEqual(zero.ok, true);
  assert.strictEqual(zero.entry.groups[0].reps, 3);
  assert.strictEqual(zero.entry.groups[4].reps, 0);
  assert.strictEqual(zero.entry.v, 0);
  assert.strictEqual(zero.entry.groups[0].correctedFrom, undefined);
});

check('末组不预填规定次数，空白和空格都不能记下，0 可以', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var early = SL.defaultPending({ groups: [] }, it);
  assert.strictEqual(early.reps, it.reps);
  var last = SL.defaultPending({ groups: new Array(it.sets - 1) }, it);
  assert.strictEqual(SL.isAmrapIndex(it, it.sets - 1), true);
  assert.strictEqual(last.reps, '');
  var kept = SL.defaultPending({ groups: new Array(it.sets - 1), pending: { reps: 8, weight: it.weight } }, it);
  assert.strictEqual(kept.reps, 8);
  var blank = SL.commitGroup({ groups: new Array(it.sets - 1) }, it, { reps: '', weight: it.weight }, function () { return true; });
  assert.strictEqual(blank.ok, false);
  assert.strictEqual(blank.reason, 'empty');
  var spaces = SL.commitGroup({ groups: new Array(it.sets - 1) }, it, { reps: '   ', weight: it.weight }, function () { return true; });
  assert.strictEqual(spaces.reason, 'empty');
  var zero = SL.commitGroup({ groups: new Array(it.sets - 1) }, it, { reps: 0, weight: it.weight }, function () { return true; });
  assert.strictEqual(zero.ok, true);
  assert.strictEqual(zero.entry.groups[it.sets - 1].reps, 0);
});

check('组图标：当前组用步进器，前缀用各组目标，已记只选中', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var squat = item(db, 'A1', 'A1_1');
  var en = { groups: [] };
  var touched = SL.planIconTap(squat, en, { index: 0, stepperDirty: true, stepperReps: 4, closesSession: false });
  assert.strictEqual(touched.kind, 'write');
  assert.strictEqual(touched.additions.length, 1);
  assert.strictEqual(touched.additions[0].reps, 4);
  var plain = SL.planIconTap(squat, en, { index: 0, stepperDirty: false, stepperReps: 4, closesSession: false });
  assert.strictEqual(plain.additions[0].reps, SL.prescribedReps(squat, 0));
  var mid = { groups: [{ reps: 4, weight: squat.weight }] };
  var prefix = SL.planIconTap(squat, mid, { index: 2, stepperDirty: true, stepperReps: 9, closesSession: false });
  assert.strictEqual(prefix.kind, 'write');
  assert.strictEqual(prefix.additions.length, 2);
  assert.strictEqual(prefix.additions[0].index, 1);
  assert.strictEqual(prefix.additions[0].reps, 9);
  assert.strictEqual(prefix.additions[1].reps, SL.prescribedReps(squat, 2));
  assert.strictEqual(mid.groups[0].reps, 4);
  assert.strictEqual(SL.planIconTap(squat, mid, { index: 0 }).kind, 'select');
});

check('组图标点 AMRAP 只开门禁，主按钮明确提交也不按目标写末组', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var squat = item(db, 'A1', 'A1_1');
  assert.strictEqual(SL.isAmrapIndex(squat, squat.sets - 1), true);
  var gate = SL.planIconTap(squat, { groups: [] }, { index: squat.sets - 1, stepperDirty: true, stepperReps: 8, explicit: true, closesSession: true });
  assert.strictEqual(gate.kind, 'gate');
  assert.ok(!gate.additions);
  assert.strictEqual(gate.hint, '点组图标只选中末组，不按目标记下。');
  var early = SL.planIconTap(squat, { groups: [{ reps: 3, weight: squat.weight }] }, { index: squat.sets - 1 });
  assert.strictEqual(early.kind, 'gate');
  assert.strictEqual(SL.iconWouldClose([{ slotId: 'A1_1', logged: false }, { slotId: 'A1_2', logged: true }], squat, { groups: [] }, squat.sets - 1), false);
});

check('会收口整节的非 AMRAP 组图标要确认，主按钮不再确认', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var rdl = item(db, 'A1', 'A1_2');
  assert.strictEqual(SL.isAmrapIndex(rdl, rdl.sets - 1), false);
  var items = [
    { slotId: 'A1_1', logged: true, skip: false },
    { slotId: 'A1_2', logged: false, skip: false },
    { slotId: 'A1_3', logged: true, skip: false }
  ];
  assert.strictEqual(SL.iconWouldClose(items, rdl, { groups: [] }, rdl.sets - 1), true);
  assert.strictEqual(SL.iconWouldClose(items, rdl, { groups: [] }, 0), false);
  var ask = SL.planIconTap(rdl, { groups: [] }, { index: rdl.sets - 1, closesSession: true });
  assert.strictEqual(ask.kind, 'confirm');
  assert.strictEqual(ask.additions.length, rdl.sets);
  var cta = SL.planIconTap(rdl, { groups: [] }, { index: rdl.sets - 1, closesSession: true, explicit: true });
  assert.strictEqual(cta.kind, 'write');
  assert.strictEqual(SL.skipWouldClose(items, { slotId: 'A1_2', skip: false }), true);
  assert.strictEqual(SL.skipWouldClose(items, { slotId: 'A1_2', skip: true }), false);
});

check('happy 只在第一次真正保存时播，改历史和写入失败不播', function () {
  assert.strictEqual(SL.shouldCelebrate({ persisted: true }), true);
  assert.strictEqual(SL.shouldCelebrate({ persisted: true, editing: true }), false);
  assert.strictEqual(SL.shouldCelebrate({ persisted: true, redo: true }), false);
  assert.strictEqual(SL.shouldCelebrate({ persisted: true, backfill: true }), false);
  assert.strictEqual(SL.shouldCelebrate({ persisted: false }), false);
  assert.strictEqual(SL.shouldCelebrate({ persisted: false, editing: true }), false);
});

check('草稿组次能让未完成训练在重开后被认出来，但不是一条训练记录', function () {
  var draft = { A1_1: { v: null, done: 0, groups: [{ reps: 3, weight: 60 }], pending: { reps: 3, weight: 60 } } };
  assert.strictEqual(GZ.sessionTouched({ day: 'A1', draft: draft, drafts: { A1: draft } }), true);
});

if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
console.log('\nset-log ok');
