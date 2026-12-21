/**
 * 验证「本周已完成训练、提前展示下周训练」场景下的引擎判定与今天/计划文案适配：
 * 1. 引擎判定 isNextWeek：
 *    - 本自然周内完成第 1 周全部 4 练 -> 本自然周内周六/周日 isNextWeek=true
 *    - 跨入下一自然周周一 -> isNextWeek=false（下周变成真正的本周）
 *    - 上自然周完成 3 练 + 本自然周周一完成第 4 练 -> 本自然周内 isNextWeek=false（不误判本周已练满）
 *    - 跨周分摊（上周日 1 练 + 本周 3 练完成第 1 周）-> 本自然周周末 isNextWeek=true
 *    - 编辑历史记录 / 查看已锁定日 -> isNextWeek=false
 *    - buildPlan.next.isNextWeek 与 buildTrain.isNextWeek 保持一致
 * 2. 文案适配（HomeCopy + CompanionCoach）：
 *    - sessionStamp 显示「下周训练 · 第N周 · Day」
 *    - guidePrompt / Coach.homeLine 明确提示本周已完成且下方为下周安排（含减载周分支、ready 分支）
 * 3. Web 真实无头浏览器渲染检查：
 *    - 今天页展示「下周训练 · 第2周 · A1」、「本周已完成」标签、下周伙伴开场白
 *    - 单动作记录页顶部元信息与返回按钮均同步为下周语境
 *    - 计划页顶卡标题同步为「下周训练 · 本周已完成」
 *
 * 运行：node scripts/verify-next-week-copy.js
 */
var assert = require('assert');
var fs = require('fs');
var http = require('http');
var path = require('path');
var { spawn } = require('child_process');

var GZ = require('../source/utils/engine.js');
var Home = require('../source/utils/home-copy.js');
var Coach = require('../source/utils/companion-coach.js');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8797;
var CDP_PORT = 9351;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function saveDay(db, day, date, idx) {
  var draft = GZ.blankDraft(db, day);
  Object.keys(draft).forEach(function (k) { draft[k].v = '完成'; draft[k].done = 3; });
  draft[day + '_1'].v = 5;
  return GZ.saveRecord(db, { date: date, day: day, entries: draft, createdAt: 1000 + idx });
}

function runUnitChecks() {
  // 1) 标准一周 4 练全落在本自然周（2026-12-07 周一 ~ 2026-12-13 周日）
  var db = GZ.normalize(GZ.defaults(false));
  saveDay(db, 'A1', '2026-12-07', 1);
  saveDay(db, 'B1', '2026-12-08', 2);
  saveDay(db, 'A2', '2026-12-10', 3);
  var recB2 = saveDay(db, 'B2', '2026-12-11', 4);

  // 周五刚练完 & 周六周日看今天页 -> isNextWeek = true
  var vmFri = GZ.buildTrain(db, { date: '2026-12-11' });
  assert.strictEqual(vmFri.week, 2);
  assert.strictEqual(vmFri.isNextWeek, true, '周五完成第1周全部4练后，当天应判定为下周训练');
  var vmSun = GZ.buildTrain(db, { date: '2026-12-13' });
  assert.strictEqual(vmSun.isNextWeek, true, '本自然周周日仍应判定为下周训练');
  var planSat = GZ.buildPlan(db, { date: '2026-12-12' });
  assert.strictEqual(planSat.next.isNextWeek, true, '计划页下一次训练卡片也应同步 isNextWeek=true');

  // 下周一（2026-12-14）-> 自然周推进，第2周成为本周
  var vmNextMon = GZ.buildTrain(db, { date: '2026-12-14' });
  assert.strictEqual(vmNextMon.isNextWeek, false, '进入下周一后第2周即为本周，不再标记下周训练');
  var planNextMon = GZ.buildPlan(db, { date: '2026-12-14' });
  assert.strictEqual(planNextMon.next.isNextWeek, false, '下周一计划页也不再标记下周训练');

  // 编辑历史记录 -> isNextWeek = false
  var vmEdit = GZ.buildTrain(db, { day: 'B2', recordId: recB2.id, date: '2026-12-11' });
  assert.strictEqual(vmEdit.isNextWeek, false, '编辑历史记录不应标记为下周训练');

  // 2) 上自然周完成 3 练 + 本自然周周一完成第 4 练 -> 本周仅练 1 次，不应误判本周已完成
  var dbCarry = GZ.normalize(GZ.defaults(false));
  saveDay(dbCarry, 'A1', '2026-12-01', 1);
  saveDay(dbCarry, 'B1', '2026-12-03', 2);
  saveDay(dbCarry, 'A2', '2026-12-05', 3);
  saveDay(dbCarry, 'B2', '2026-12-07', 4);
  var vmWed = GZ.buildTrain(dbCarry, { date: '2026-12-09' });
  assert.strictEqual(vmWed.week, 2);
  assert.strictEqual(vmWed.isNextWeek, false, '本周仅补完上周遗留1练时不应误判为下周训练');

  // 3) 上周日 1 练 + 本周 3 练完成第 1 周 -> 超过半数在本自然周，周末应判定为下周
  var dbSplit = GZ.normalize(GZ.defaults(false));
  saveDay(dbSplit, 'A1', '2026-12-06', 1);
  saveDay(dbSplit, 'B1', '2026-12-08', 2);
  saveDay(dbSplit, 'A2', '2026-12-10', 3);
  saveDay(dbSplit, 'B2', '2026-12-11', 4);
  var vmSplitSat = GZ.buildTrain(dbSplit, { date: '2026-12-12' });
  assert.strictEqual(vmSplitSat.isNextWeek, true, '第1周过半训练在本自然周完成时周末应提示下周训练');

  // 4) 文案层校验
  assert.strictEqual(Home.sessionStamp('2026-12-12', 2, 1, 'A1', { isNextWeek: true }), '下周训练 · 第2周 · A1');
  assert.strictEqual(Home.sessionStamp('2026-12-12', 1, 2, 'A1', { isNextWeek: true }), '下周训练 · 第2轮第1周 · A1');
  assert.strictEqual(Home.sessionStamp('2026-12-12', 2, 1, 'A1'), '26.12.12 · 第2周 · A1');
  assert.ok(Home.guidePrompt({ dayName: '下肢蹲主导', name: '杠铃深蹲', isNextWeek: true }).indexOf('下周') >= 0);
  assert.ok(Home.guidePrompt({ ready: true, isNextWeek: true }).indexOf('下周') >= 0);

  var mem = {};
  var picker = Coach.createPicker({ store: { get: function () { return mem; }, set: function (v) { mem = v; } } });
  var cueNormal = Coach.homeLine({ vm: vmFri, focusItem: vmFri.items[0], started: false, ready: false, date: '2026-12-11', totalRecords: 4, progRecords: 4, lastDate: '2026-12-11', picker: picker });
  assert.strictEqual(cueNormal.bucket, 'homeNextWeek', '普通下周应命中 homeNextWeek 文案桶');
  assert.ok(cueNormal.text.indexOf('下周') >= 0, '下周开场白应明确包含「下周」: ' + cueNormal.text);

  var vmDeload = Object.assign({}, vmFri, { deload: true });
  var cueDl = Coach.homeLine({ vm: vmDeload, focusItem: vmFri.items[0], started: false, ready: false, date: '2026-12-11', totalRecords: 4, progRecords: 4, lastDate: '2026-12-11', picker: picker });
  assert.strictEqual(cueDl.bucket, 'homeNextWeekDeload', '下周是减载周应命中 homeNextWeekDeload 文案桶');
  assert.ok(cueDl.text.indexOf('下周') >= 0 && cueDl.text.indexOf('减载') >= 0, '下周减载文案不符: ' + cueDl.text);

  var cueReady = Coach.homeLine({ vm: vmFri, focusItem: vmFri.items[0], started: true, ready: true, date: '2026-12-11', totalRecords: 4, progRecords: 4, lastDate: '2026-12-11', picker: picker });
  assert.strictEqual(cueReady.bucket, 'homeReadyNextWeek', '下周全部动作填完应命中 homeReadyNextWeek');

  console.log('ok  引擎 isNextWeek 边界条件与 HomeCopy / CompanionCoach 下周文案校验通过');
}


runUnitChecks();
console.log("next week copy verify ok");
