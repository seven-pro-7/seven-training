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

check('双重进阶（dual）逐组提交、撤销、更正、换动作和统计口径一致', function () {
  var db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, GZ.templateDef(db, 'phul'));
  var it = item(db, 'UP', 'UP1');
  assert.strictEqual(it.inputType, 'sets');
  assert.strictEqual(SL.isAmrapIndex(it, it.sets - 1), false);
  var en = { v: null, done: 0 };
  for (var i = 0; i < it.sets - 1; i++) {
    en = SL.commitGroup(en, it, { reps: 5, weight: it.weight }, function () { return true; }).entry;
    assert.strictEqual(en.sets, null);
  }
  en = SL.commitGroup(en, it, { reps: 5, weight: it.weight }, function () { return true; }).entry;
  assert.deepStrictEqual(en.sets, [5, 5, 5, 5]);
  var vmDone = GZ.buildTrain(db, { day: 'UP', draft: { UP1: en } });
  assert.strictEqual(vmDone.items[0].logged, true);
  assert.strictEqual(vmDone.filled, 1);
  // 更正其中一组同步更新 en.sets
  var fixed = SL.correctGroup(en, it, 1, 4, it.weight);
  assert.deepStrictEqual(fixed.sets, [5, 4, 5, 5]);
  // 撤销最后一组清空 en.sets
  var undone = SL.undoLast(fixed, it);
  assert.strictEqual(undone.entry.sets, null);
  // 换动作暂存并清空 en.sets，切回原动作还原
  var held = SL.holdForSwap(fixed, it.name);
  assert.strictEqual(held.sets, null);
  var back = SL.restoreHeld(held, it.name);
  assert.deepStrictEqual(back.sets, [5, 4, 5, 5]);
  // 统计与分享、洞察不再出现 NaN 或丢记录
  var Share = require('../source/utils/share.js');
  var Insight = require('../source/utils/insight.js');
  var draft = GZ.blankDraft(db, 'UP');
  draft.UP1 = fixed;
  var rec = GZ.saveRecord(db, { date: '2026-11-01', day: 'UP', entries: draft, createdAt: 1 });
  var stats = GZ.buildStats(db);
  assert.strictEqual(stats.kpi.reps, 19);
  assert.strictEqual(Number.isNaN(stats.kpi.reps), false);
  var dayShare = Share.build(db, { id: rec.id });
  assert.ok(dayShare && dayShare.rows.length === 1);
  assert.strictEqual(dayShare.reps, 19);
  assert.strictEqual(dayShare.rows[0].result, '各组 5/4/5/5');
  var ins = Insight.detail(db, it.name);
  assert.ok(ins && ins.points.length === 1 && ins.points[0].reps === 19);
});

check('5/3/1 波浪组每组目标次数/重量、复盘涨幅与走势口径一致', function () {
  var db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, GZ.templateDef(db, '531'));
  // 跑完两整轮（第 1 周、第 2 周）后，第 3 周 F1M 为 75%×5, 85%×3, 95%×1+
  ['F1', 'F2', 'F3', 'F4'].forEach(function (d, i) {
    var dr = GZ.blankDraft(db, d); dr[d + 'M'].v = 5;
    GZ.saveRecord(db, { date: '2026-11-0' + (i + 1), day: d, entries: dr, createdAt: i + 1 });
  });
  var rev1 = GZ.buildReview(db);
  assert.strictEqual(rev1.liftTable[0].gain, '±0');
  var st1 = GZ.buildStats(db);
  assert.strictEqual(st1.kpi.roleRates.main, 100);
  ['F1', 'F2', 'F3', 'F4'].forEach(function (d, i) {
    var dr = GZ.blankDraft(db, d); dr[d + 'M'].v = 3;
    GZ.saveRecord(db, { date: '2026-11-1' + (i + 1), day: d, entries: dr, createdAt: 10 + i });
  });
  var it3 = item(db, 'F1', 'F1M');
  assert.strictEqual(SL.targetOf(it3, 0).reps, 5);
  assert.strictEqual(SL.targetOf(it3, 1).reps, 3);
  assert.strictEqual(SL.targetOf(it3, 2).reps, 1);
  assert.strictEqual(SL.targetOf(it3, 2).amrap, true);
  var p0 = SL.defaultPending({}, it3);
  assert.strictEqual(p0.reps, 5);
  assert.strictEqual(p0.weight, it3.loads[0].weight);
  var c0 = SL.commitGroup({}, it3, p0, function () { return true; });
  assert.strictEqual(c0.ok, true);
  assert.strictEqual(c0.entry.w, undefined);
});

check('T2 未完成状态更正：仍有不足组保持未完成，全部改达标才转完成', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_2');
  var batch = SL.commitActuals({ v: null, done: 0 }, it, [10, 8, 7], { miss: true }, function () { return true; });
  assert.strictEqual(batch.entry.v, '未完成');
  assert.strictEqual(batch.entry.reps, 25);
  var part = SL.correctGroup(batch.entry, it, 1, 10, it.weight);
  assert.strictEqual(part.v, '未完成');
  assert.strictEqual(part.reps, 27);
  var full = SL.correctGroup(part, it, 2, 10, it.weight);
  assert.strictEqual(full.v, '完成');
  assert.strictEqual(full.reps, undefined);
});

check('单动作页调重立即写回 en.w，还原计划重量清回默认，临时替换与波浪/双重进阶口径正确', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var it = item(db, 'A1', 'A1_1');
  var en = {};
  var bumped = it.autoWeight + 5;
  assert.strictEqual(SL.syncWeight(en, it, bumped), bumped);
  assert.strictEqual(en.w, bumped);
  var draft = GZ.blankDraft(db, 'A1');
  draft.A1_1 = en;
  var vm = GZ.buildTrain(db, { day: 'A1', draft: draft });
  var listItem = vm.items.filter(function (x) { return x.slotId === 'A1_1'; })[0];
  assert.strictEqual(listItem.weight, bumped);
  assert.strictEqual(listItem.manual, true);

  // 改回计划重量时清掉 en.w，不再标成手动覆盖
  assert.strictEqual(SL.syncWeight(en, it, it.autoWeight), it.autoWeight);
  assert.strictEqual(en.w, undefined);

  // 未手动碰过 pending.weight 时，外部改重（如减载/调重）后重开单动作页同步最新重量
  var en2 = { pending: { reps: 3, weight: it.autoWeight } };
  var deloadVm = GZ.buildTrain(db, { day: 'A1', draft: { A1_1: en2 }, deload: true });
  var deloadItem = deloadVm.items.filter(function (x) { return x.slotId === 'A1_1'; })[0];
  assert.strictEqual(SL.defaultPending(en2, deloadItem).weight, deloadItem.weight);

  // 临时替换（sub）必须保留数值型 en.w，哪怕等于 autoWeight
  var subEn = { ex: '前蹲', w: 50 };
  var subVm = GZ.buildTrain(db, { day: 'A1', draft: { A1_1: subEn } });
  var subIt = subVm.items.filter(function (x) { return x.slotId === 'A1_1'; })[0];
  SL.syncWeight(subEn, subIt, 55);
  assert.strictEqual(subEn.w, 55);
  SL.syncWeight(subEn, subIt, subIt.autoWeight);
  assert.strictEqual(subEn.w, subIt.autoWeight);

  // 更正最后一组重量会同步 en.w 和 pending.weight；撤销一组会把 en.w 退回该组重量
  var c1 = SL.commitGroup({}, it, { reps: 3, weight: bumped }, function () { return true; });
  assert.strictEqual(c1.entry.w, bumped);
  c1.entry.pending = { reps: 3, weight: bumped };
  var cor = SL.correctGroup(c1.entry, it, 0, 3, bumped + 2.5);
  assert.strictEqual(cor.w, bumped + 2.5);
  assert.strictEqual(cor.pending.weight, bumped + 2.5);
  var undone = SL.undoLast(cor, it);
  assert.strictEqual(undone.entry.w, bumped + 2.5);
  assert.strictEqual(undone.entry.pending.weight, bumped + 2.5);

  // 双重进阶（dual）有 loads 时仍优先读 en.w
  var dualDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dualDb, GZ.templateDef(dualDb, 'phul'));
  var dualIt = item(dualDb, 'UP', 'UP1');
  var dualEn = {};
  SL.syncWeight(dualEn, dualIt, dualIt.autoWeight + 5);
  assert.strictEqual(SL.setWeight(dualIt, dualEn, 0), dualIt.autoWeight + 5);

  // 5/3/1 波浪组不改 en.w，仍按每组 loads 取重量
  var wDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(wDb, GZ.templateDef(wDb, '531'));
  var wIt = item(wDb, 'F1', 'F1M');
  var wEn = {};
  assert.strictEqual(SL.syncWeight(wEn, wIt, 99), null);
  assert.strictEqual(wEn.w, undefined);
  assert.strictEqual(SL.setWeight(wIt, wEn, 0), wIt.loads[0].weight);

  // 同步计划后（autoWeight == 调整值，baseWeight == 原默认），syncWeight 对比 baseWeight：
  // 维持调整值仍保留 en.w，改回 baseWeight 清掉 en.w；而编辑历史记录仍对比 autoWeight
  var adjDb = GZ.normalize(GZ.defaults(false));
  var origW = item(adjDb, 'A1', 'A1_1').weight;
  GZ.adjustSlot(adjDb, 'A1', 'A1_1', origW + 5);
  var adjIt = item(adjDb, 'A1', 'A1_1');
  assert.strictEqual(adjIt.autoWeight, origW + 5);
  assert.strictEqual(adjIt.baseWeight, origW);
  var adjEn = {};
  SL.syncWeight(adjEn, adjIt, origW + 5);
  assert.strictEqual(adjEn.w, origW + 5, '实时态下与调整后 autoWeight 一致但异于 baseWeight 仍保留 en.w');
  SL.syncWeight(adjEn, adjIt, origW);
  assert.strictEqual(adjEn.w, undefined, '改回 baseWeight 应清掉 en.w');
  var editIt = Object.assign({}, adjIt, { editing: true });
  var editEn = {};
  SL.syncWeight(editEn, editIt, origW);
  assert.strictEqual(editEn.w, origW, '编辑历史记录时改回原重应保留 en.w 以覆盖历史 adjust');
});

check('完成后更正次数会重新计算进阶（T1/T2/T3/线性/531波浪/BBB/双重进阶）', function () {
  function previewOf(db, day, slotId, entry) {
    var draft = {}; draft[slotId] = entry;
    var vm = GZ.buildTrain(db, { day: day, draft: draft });
    var it = vm.items.filter(function (x) { return x.slotId === slotId; })[0];
    return it && it.preview;
  }

  // 1) GZCLP T2 (done): 全部完成后调低任意组次数 -> 立即转为未完成并重新计算为「退阶」，改回达标恢复「加重」
  var db = GZ.normalize(GZ.defaults(false));
  var t2 = item(db, 'A1', 'A1_2');
  var e2 = { v: null, done: 0, groups: [] };
  for (var i = 0; i < t2.sets; i++) e2 = SL.commitGroup(e2, t2, { reps: t2.reps, weight: t2.weight }, function () { return true; }).entry;
  assert.strictEqual(e2.v, '完成');
  assert.strictEqual(previewOf(db, 'A1', 'A1_2', e2).judgment, '加重');
  var e2Low = SL.correctGroup(e2, t2, 1, t2.reps - 4, t2.weight);
  assert.strictEqual(e2Low.v, '未完成');
  assert.strictEqual(e2Low.reps, t2.reps * t2.sets - 4);
  var p2Low = previewOf(db, 'A1', 'A1_2', e2Low);
  assert.strictEqual(p2Low.judgment, '退阶');
  assert.strictEqual(p2Low.nextStage, '3×8');
  assert.strictEqual(Number(p2Low.nextWeight), t2.weight);
  var e2Back = SL.correctGroup(e2Low, t2, 1, t2.reps, t2.weight);
  assert.strictEqual(e2Back.v, '完成');
  assert.strictEqual(previewOf(db, 'A1', 'A1_2', e2Back).judgment, '加重');

  // 1b) GZCLP T2: 完成前提前调低某组次数，全部记完后直接按实际次数判定「未完成/退阶」
  var e2Pre = { v: null, done: 0, groups: [] };
  e2Pre = SL.commitGroup(e2Pre, t2, { reps: t2.reps - 2, weight: t2.weight }, function () { return true; }).entry;
  for (var j = 1; j < t2.sets; j++) e2Pre = SL.commitGroup(e2Pre, t2, { reps: t2.reps, weight: t2.weight }, function () { return true; }).entry;
  assert.strictEqual(e2Pre.v, '未完成');
  assert.strictEqual(previewOf(db, 'A1', 'A1_2', e2Pre).judgment, '退阶');

  // 2) GZCLP T1 (amrap): 5×3+ 完成后调低任意组使总次数 < 15 -> 降阶，改回 >= 15 -> 加重
  var t1 = item(db, 'A1', 'A1_1');
  var e1 = { v: null, done: 0, groups: [] };
  for (var k = 0; k < t1.sets; k++) e1 = SL.commitGroup(e1, t1, { reps: 3, weight: t1.weight }, function () { return true; }).entry;
  assert.strictEqual(previewOf(db, 'A1', 'A1_1', e1).judgment, '加重');
  var e1Low = SL.correctGroup(e1, t1, 0, 1, t1.weight);
  assert.strictEqual(previewOf(db, 'A1', 'A1_1', e1Low).judgment, '降阶');
  var e1Back = SL.correctGroup(e1Low, t1, 0, 3, t1.weight);
  assert.strictEqual(previewOf(db, 'A1', 'A1_1', e1Back).judgment, '加重');

  // 3) GZCLP T3 (amrap): 末组从 25 改低到 20 -> 从加重改为保持，改回 25 恢复加重
  var t3 = item(db, 'A1', 'A1_4');
  var e3 = { v: null, done: 0, groups: [] };
  for (var m = 0; m < t3.sets - 1; m++) e3 = SL.commitGroup(e3, t3, { reps: 15, weight: t3.weight }, function () { return true; }).entry;
  e3 = SL.commitGroup(e3, t3, { reps: 25, weight: t3.weight }, function () { return true; }).entry;
  assert.strictEqual(previewOf(db, 'A1', 'A1_4', e3).judgment, '加重');
  var e3Low = SL.correctGroup(e3, t3, t3.sets - 1, 20, t3.weight);
  assert.strictEqual(previewOf(db, 'A1', 'A1_4', e3Low).judgment, '保持');

  // 4) StrongLifts 线性 (linear): 全部 5×5 加重 -> 调低第 2 组到 4 次 -> miss=true 且重新计算为「保持」，改回 5 清除 miss 恢复「加重」
  var slDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(slDb, GZ.templateDef(slDb, 'sl5x5'));
  var slDay = slDb.days[0].id, slId = slDb.days[0].slots[0].id;
  var sl = item(slDb, slDay, slId);
  var eSl = { v: null, done: 0, groups: [] };
  for (var sIdx = 0; sIdx < sl.sets; sIdx++) eSl = SL.commitGroup(eSl, sl, { reps: sl.reps, weight: sl.weight }, function () { return true; }).entry;
  assert.strictEqual(previewOf(slDb, slDay, slId, eSl).judgment, '加重');
  var eSlLow = SL.correctGroup(eSl, sl, 1, sl.reps - 1, sl.weight);
  assert.strictEqual(eSlLow.miss, true);
  assert.strictEqual(previewOf(slDb, slDay, slId, eSlLow).judgment, '保持');
  var eSlBack = SL.correctGroup(eSlLow, sl, 1, sl.reps, sl.weight);
  assert.strictEqual(eSlBack.miss, undefined);
  assert.strictEqual(previewOf(slDb, slDay, slId, eSlBack).judgment, '加重');

  // 5) 5/3/1 波浪 (wave) & BBB (fixed): 调低前面一组次数触发未完成，改回达标恢复完成/纪录
  var wDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(wDb, GZ.templateDef(wDb, '531'));
  var wSlot = item(wDb, 'F1', 'F1M');
  var eW = { v: null, done: 0, groups: [] };
  for (var wi = 0; wi < wSlot.sets; wi++) {
    var goalW = SL.prescribedReps(wSlot, wi);
    eW = SL.commitGroup(eW, wSlot, { reps: wi === wSlot.sets - 1 ? goalW + 2 : goalW, weight: wSlot.loads[wi].weight }, function () { return true; }).entry;
  }
  assert.strictEqual(previewOf(wDb, 'F1', 'F1M', eW).judgment, '纪录');
  var eWLow = SL.correctGroup(eW, wSlot, 0, SL.prescribedReps(wSlot, 0) - 2, wSlot.loads[0].weight);
  assert.strictEqual(eWLow.miss, true);
  assert.strictEqual(previewOf(wDb, 'F1', 'F1M', eWLow).judgment, '未完成');
  var eWBack = SL.correctGroup(eWLow, wSlot, 0, SL.prescribedReps(wSlot, 0), wSlot.loads[0].weight);
  assert.strictEqual(eWBack.miss, undefined);
  assert.strictEqual(previewOf(wDb, 'F1', 'F1M', eWBack).judgment, '纪录');

  var bbbId = wDb.days[0].slots[1].id;
  var bbbSlot = item(wDb, 'F1', bbbId);
  var eB = { v: null, done: 0, groups: [] };
  for (var bi = 0; bi < bbbSlot.sets; bi++) eB = SL.commitGroup(eB, bbbSlot, { reps: bbbSlot.reps, weight: bbbSlot.weight }, function () { return true; }).entry;
  assert.strictEqual(previewOf(wDb, 'F1', bbbId, eB).judgment, '完成');
  var eBLow = SL.correctGroup(eB, bbbSlot, 2, bbbSlot.reps - 3, bbbSlot.weight);
  assert.strictEqual(eBLow.v, '未完成');
  assert.strictEqual(previewOf(wDb, 'F1', bbbId, eBLow).judgment, '未完成');
  assert.strictEqual(eBLow.reps, bbbSlot.sets * bbbSlot.reps - 3);

  // 6) 双重进阶 (sets): 全达上限加重 -> 更正一组改低后重新计算为保持/减轻
  var dDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dDb, GZ.templateDef(dDb, 'phul'));
  var dSlot = item(dDb, 'UP', 'UP1');
  var repMax = dSlot.scheme.repMax, repMin = dSlot.scheme.repMin;
  var eD = { v: null, done: 0, groups: [] };
  for (var di = 0; di < dSlot.sets; di++) eD = SL.commitGroup(eD, dSlot, { reps: repMax, weight: dSlot.weight }, function () { return true; }).entry;
  assert.strictEqual(previewOf(dDb, 'UP', 'UP1', eD).judgment, '加重');
  var eDHold = SL.correctGroup(eD, dSlot, 0, repMin, dSlot.weight);
  assert.strictEqual(previewOf(dDb, 'UP', 'UP1', eDHold).judgment, '保持');
  var eDDrop = SL.correctGroup(eDHold, dSlot, 0, Math.max(1, repMin - 2), dSlot.weight);
  assert.strictEqual(previewOf(dDb, 'UP', 'UP1', eDDrop).judgment, '减轻');

  // 7) 已有脏草稿/旧记录（v='完成' 但 groups 某组次数不足，例如 T2 3×8 记成 8/6/6）：引擎回放与实时预览自动按 groups 重算为退阶
  var staleSlot = { id: 'T2X', role: 'assist', name: '上斜哑铃卧推', equip: '哑铃', step: 2.5 };
  var staleRes = GZ.PROGRESSIONS.gzclp.evaluate(
    staleSlot,
    { stage: '3×8', weight: 30, fail: 0, last3x10: 30 },
    { v: '完成', groups: [{ weight: 30, reps: 8 }, { weight: 30, reps: 6 }, { weight: 30, reps: 6 }] },
    db.params,
    false
  );
  assert.strictEqual(staleRes.judgment, '退阶');
  assert.strictEqual(staleRes.nextStage, '3×6');
  assert.strictEqual(staleRes.nextWeight, 30);
  assert.strictEqual(staleRes.workReps, 20);
});

if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
console.log('\nset-log ok');
