/**
 * 验证目标与成就第一期（零负反馈、无期限挑战标杆、隐藏惊喜、周期通关印章）：
 * - 档案级 db.goals 与多计划 snap 隔离、同步合并兼容
 * - 严格单调历史最高纪录（减载/状态起伏永不倒退）、无截止日期/无预计周数
 * - 8 类隐藏意外惊喜（未解锁完全不可见；长休回归与减载反转成正向惊喜；seed createdAt=1 不误触发）
 * - 周期通关印章（周期计划与连续计划）
 * - 全部 12 套计划模板推荐、评估与非 GZCLP 术语隔离
 * - 事件溯源重算（删除高光记录后状态精确回退）
 * - Recap / P1 战报社交印章 / CompanionCoach / Web 构建产物与小程序契约
 *
 * 运行：node scripts/verify-goals.js
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(__dirname, '..');
var GZ = require(path.join(ROOT, 'source/utils/engine.js'));
var Badges = require(path.join(ROOT, 'source/utils/badges.js'));
var Share = require(path.join(ROOT, 'source/utils/share.js'));
var Goals = require(path.join(ROOT, 'source/utils/goals.js'));
var Recap = require(path.join(ROOT, 'source/utils/recap.js'));
var RecapCards = require(path.join(ROOT, 'source/utils/recap-cards.js'));
var Coach = require(path.join(ROOT, 'source/utils/companion-coach.js'));
var CompanionCore = require(path.join(ROOT, 'source/utils/companion-core.js'));

function ok(msg) { console.log('ok  ' + msg); }

function makeMockCanvas() {
  var texts = [];
  var ctx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
    lineCap: 'butt', lineJoin: 'miter', textBaseline: 'top', textAlign: 'left',
    fillRect: function () {},
    fillText: function (s) { texts.push(String(s)); },
    measureText: function (s) {
      var m = /(\d+(?:\.\d+)?)px/.exec(this.font || '');
      var sz = m ? Number(m[1]) : 24;
      return { width: String(s || '').length * sz * 0.7 };
    },
    createLinearGradient: function () { return { addColorStop: function () {} }; },
    createRadialGradient: function () { return { addColorStop: function () {} }; },
    setLineDash: function () {}, beginPath: function () {}, moveTo: function () {},
    lineTo: function () {}, quadraticCurveTo: function () {}, bezierCurveTo: function () {},
    arc: function () {}, arcTo: function () {}, ellipse: function () {}, closePath: function () {}, fill: function () {}, stroke: function () {},
    save: function () {}, restore: function () {}, clip: function () {}, translate: function () {},
    rotate: function () {}, scale: function () {}, clearRect: function () {}
  };
  return {
    width: 0, height: 0,
    getContext: function () { return ctx; },
    _texts: texts
  };
}

function makePassEntries(db, dayId, overrides) {
  var vm = GZ.buildTrain(db, { day: dayId });
  var entries = {};
  (vm.items || []).forEach(function (it) {
    var ov = overrides && overrides[it.slotId] ? overrides[it.slotId] : null;
    if (it.isCardio || it.inputType === 'cardio') {
      entries[it.slotId] = { v: (ov && ov.mins) || 30 };
      return;
    }
    var w = ov && ov.w != null ? ov.w : it.weight;
    var sets = it.sets || 3;
    var targetReps = it.reps || 5;
    if (it.inputType === 'amrap') {
      var lastR = ov && ov.v != null ? ov.v : Math.max(targetReps, it.amrapTarget || 5);
      entries[it.slotId] = { v: lastR, w: w };
    } else if (it.inputType === 'done') {
      entries[it.slotId] = { v: ov && ov.v != null ? ov.v : true, w: w };
    } else if (it.inputType === 'reps') {
      var r = ov && ov.v != null ? ov.v : 25;
      entries[it.slotId] = { v: r, w: w };
    } else if (it.inputType === 'sets' || it.inputType === 'dual') {
      var rep = ov && ov.v != null ? ov.v : 12;
      var sArr = [];
      for (var m = 0; m < sets; m++) sArr.push(rep);
      entries[it.slotId] = { v: rep, sets: sArr, w: w };
    } else if (it.inputType === 'wave') {
      entries[it.slotId] = { v: ov && ov.v != null ? ov.v : 5, w: w };
    } else {
      entries[it.slotId] = { v: true, w: w };
    }
  });
  return entries;
}

// 1. 档案级 db.goals 规范化、多计划隔离与同步合并
(function () {
  var db = GZ.normalize(GZ.defaults());
  assert.deepStrictEqual(db.goals, { pinned: [], periodOverrides: { week: null, month: null } }, '默认档案不强塞任何挑战标杆');

  var g1 = GZ.setPinnedGoal(db, { type: 'bw_ratio', lift: 'squat', ratio: 1.5 });
  assert.ok(g1 && g1.id === 'bw_ratio:squat:1.5', '相对体重标杆规范化');
  assert.strictEqual(db.goals.pinned.length, 1);

  assert.strictEqual(GZ.setPinnedGoal(db, { type: 'exercise_weight', name: '平板卧推', target: -10 }), null, '非法负数目标被拒绝');
  assert.strictEqual(db.goals.pinned.length, 1, '拒绝非法目标时不覆盖已有标杆');

  var g2 = GZ.setPinnedGoal(db, { type: 'exercise_weight', name: '平板卧推', target: 100 });
  assert.ok(g2 && g2.target === 100);
  assert.strictEqual(db.goals.pinned.length, 1, '默认单标杆替换');

  // 切换/新建计划时，goals 留在档案级且不进入任何 snap
  var resP = GZ.startProgram(db, GZ.templateDef(db, 'ppl'));
  assert.ok(resP && resP.id);
  db.programs.forEach(function (p) {
    assert.ok(!p.snap || !('goals' in p.snap), 'db.goals 严禁进入 programs[].snap');
  });
  assert.strictEqual(db.goals.pinned[0].id, 'exercise_weight:平板卧推:100', '切计划后档案级标杆保留');

  // 同步合并：远端是老版本无 goals 字段时，保留本机 goals
  var local = JSON.parse(JSON.stringify(db));
  local.updatedAt = 200;
  var remoteLegacy = JSON.parse(JSON.stringify(db));
  delete remoteLegacy.goals;
  remoteLegacy.updatedAt = 300;
  var merged1 = GZ.mergeDb(local, remoteLegacy);
  assert.strictEqual(merged1.goals.pinned[0].id, 'exercise_weight:平板卧推:100', '旧版远端无 goals 时不覆盖本机标杆');

  // 远端新版主动清空 goals 时，新版本生效
  var remoteNew = JSON.parse(JSON.stringify(db));
  GZ.clearPinnedGoals(remoteNew);
  remoteNew.updatedAt = 400;
  var merged2 = GZ.mergeDb(local, remoteNew);
  assert.strictEqual(merged2.goals.pinned.length, 0, '新版远端清空标杆可正常同步');

  ok('档案级 db.goals 规范化、多计划 snap 隔离与同步合并兼容');
})();

// 2. 严格单调历史最高纪录 + 绝对零负反馈（减载/回调不退步、无 ETA/无截止日期）
(function () {
  var db = GZ.normalize(GZ.defaults());
  db.params.bodyWeight = 70;
  GZ.setPinnedGoal(db, { type: 'exercise_weight', name: '杠铃深蹲', target: 100 });

  // 第 1 练：深蹲 80 kg
  var e1 = makePassEntries(db, 'A1', { A1_1: { w: 80, v: 5 } });
  var r1 = GZ.saveRecord(db, { date: '2026-04-01', day: 'A1', entries: e1, createdAt: 1775000000000 });
  var c1 = Goals.getPinnedChallenge(db, null, { recordId: r1.id });
  assert.strictEqual(c1.current, 80);
  assert.strictEqual(c1.pct, 80);
  assert.strictEqual(c1.achieved, false);
  assert.strictEqual('eta' in c1 || 'deadline' in c1 || 'overdue' in c1, false, '绝不出现 ETA/截止日期/逾期字段');

  // 第 2 练：主动减载深蹲降到 60 kg -> 进度必须严格保持 80 kg / 80%，绝不倒退！
  var e2 = makePassEntries(db, 'A1', { A1_1: { w: 60, v: 5 } });
  var r2 = GZ.saveRecord(db, { date: '2026-04-05', day: 'A1', deload: true, entries: e2, createdAt: 1775345600000 });
  var c2 = Goals.getPinnedChallenge(db, null, { recordId: r2.id });
  assert.strictEqual(c2.current, 80, '减载后挑战标杆进度严格单调不倒退');
  assert.strictEqual(c2.pct, 80);
  assert.strictEqual(c2.deltaInSession, 0);

  // 第 3 练：深蹲 100 kg -> 当次冲线达成！
  var e3 = makePassEntries(db, 'A1', { A1_1: { w: 100, v: 5 } });
  var r3 = GZ.saveRecord(db, { date: '2026-04-10', day: 'A1', entries: e3, createdAt: 1775777600000 });
  var c3 = Goals.getPinnedChallenge(db, null, { recordId: r3.id });
  assert.strictEqual(c3.current, 100);
  assert.strictEqual(c3.pct, 100);
  assert.strictEqual(c3.achieved, true);
  assert.strictEqual(c3.unlockedInSession, true);
  assert.strictEqual(c3.deltaInSession, 20);

  // 第 4 练：状态起伏深蹲 90 kg -> 已达成永不取消
  var e4 = makePassEntries(db, 'A1', { A1_1: { w: 90, v: 5 } });
  var r4 = GZ.saveRecord(db, { date: '2026-04-14', day: 'A1', entries: e4, createdAt: 1776123200000 });
  var c4 = Goals.getPinnedChallenge(db, null, { recordId: r4.id });
  assert.strictEqual(c4.achieved, true, '冲线后后续较轻训练绝不取消已达成');
  assert.strictEqual(c4.unlockedInSession, false, '非冲线当次不重复播报 unlockedInSession');

  // 删除第 3 练（事件溯源重算）：最高纪录精确回退到 90 kg，不再误标达成
  GZ.deleteRecord(db, r3.id);
  var cAfterDel = Goals.getPinnedChallenge(db);
  assert.strictEqual(cAfterDel.current, 90, '删除冲线记录后按事件溯源精确重算为 90 kg');
  assert.strictEqual(cAfterDel.achieved, false);

  ok('挑战标杆严格单调历史最高、零负反馈与事件溯源重算');
})();

// 3. 隐藏意外惊喜：未解锁完全不可见 + 负向场景正向反转 + 时区/seed 校验
(function () {
  var db = GZ.normalize(GZ.defaults());
  var s0 = Goals.computeSurprises(db);
  assert.strictEqual(s0.count, 0);
  assert.strictEqual(s0.list.length, 0, '空白档案零剧透、不暴露任何未解锁惊喜');

  // seed createdAt = 1 不误判早鸟/夜练
  var e1 = makePassEntries(db, 'A1');
  GZ.saveRecord(db, { date: '2026-03-01', day: 'A1', entries: e1, createdAt: 1 });
  var sSeed = Goals.computeSurprises(db);
  assert.ok(!sSeed.earned['surp-early'] && !sSeed.earned['surp-night'], 'createdAt<=1e11 的样例数据不误判晨练/夜练');

  // 上海时间 06:15（UTC 2026-03-03T22:15:00Z -> 上海 2026-03-04 06:15）+ 全部 3 项加重 -> 破晓开练 + 全线推进
  var earlyTs = Date.parse('2026-03-03T22:15:00Z');
  var e2 = makePassEntries(db, 'B1');
  var r2 = GZ.saveRecord(db, { date: '2026-03-04', day: 'B1', entries: e2, createdAt: earlyTs });
  var s2 = Goals.computeSurprises(db);
  assert.ok(s2.earned['surp-early'], '上海 06:15 触发「破晓开练」');
  assert.ok(s2.earned['surp-all-add'], '单次 ≥3 项加重触发「全线推进」');

  // 休整 18 天后回归（2026-03-22）且做一次主动减载（上海 22:30 -> UTC 14:30）-> 回到轨道 + 懂得留白 + 夜幕收工
  var nightTs = Date.parse('2026-03-22T14:30:00Z');
  var e3 = makePassEntries(db, 'A2');
  var r3 = GZ.saveRecord(db, { date: '2026-03-22', day: 'A2', deload: true, entries: e3, createdAt: nightTs });
  var s3 = Goals.computeSurprises(db);
  assert.ok(s3.earned['surp-comeback'], '间隔 ≥14 天回归反转成正向惊喜「回到轨道」');
  assert.ok(s3.earned['surp-deload'], '主动减载反转成正向惊喜「懂得留白」');
  assert.ok(s3.earned['surp-night'], '上海 22:30 触发「夜幕收工」');
  assert.strictEqual(s3.earned['surp-comeback'].recordId, r3.id);

  // 跨计划训练 -> 计划探索者
  GZ.startProgram(db, GZ.templateDef(db, 'ppl'));
  var pplDay = db.days[0].id;
  var e4 = makePassEntries(db, pplDay);
  GZ.saveRecord(db, { date: '2026-03-24', day: pplDay, entries: e4, createdAt: nightTs + 86400000 });
  var s4 = Goals.computeSurprises(db);
  assert.ok(s4.earned['surp-explorer'], '跨 2 套计划训练触发「跨计划探索」');

  ok('隐藏意外惊喜：零剧透、长休回归/减载正向反转、时区与 seed 隔离');
})();

// 4. 周期通关印章（5/3/1 4 周 16 练通关）+ Recap & P1 战报社交印章
async function testCycleAndRecap() {
  var db = GZ.normalize(GZ.defaults());
  GZ.startProgram(db, GZ.templateDef(db, '531'));
  var days = db.days.map(function (x) { return x.id; });
  var lastRec = null;
  var baseMs = Date.parse('2026-01-01T10:00:00Z');
  for (var i = 0; i < 16; i++) {
    var d = days[i % days.length];
    var dt = new Date(baseMs + i * 2 * 86400000).toISOString().slice(0, 10);
    var entries = makePassEntries(db, d);
    lastRec = GZ.saveRecord(db, { date: dt, day: d, entries: entries, createdAt: baseMs + i * 2 * 86400000 });
  }
  var cyc = Goals.computeCycleStamps(db);
  assert.strictEqual(cyc.count, 1, '5/3/1 完成第 4 周全部 4 天（共 16 练）生成 1 枚周期通关印章');
  assert.strictEqual(cyc.stamps[0].recordId, lastRec.id);

  var rc = Recap.buildSessionRecap(db, lastRec.id);
  assert.ok(rc && rc.highlights.newCycleStamp, '第 16 练 Recap 挂出 newCycleStamp');
  assert.ok(rc.highlights.socialStamp && rc.highlights.socialStamp.kind === 'cycle', '无更高优先级冲线/惊喜时，社交印章聚焦周期通关');

  // 渲染 P1 战报卡片，确认社交印章文本被绘制到 P1 封面
  var canvas = makeMockCanvas();
  await RecapCards.drawRecapCard(canvas, rc, 'cover', 'dark');
  var joined = canvas._texts.join(' ');
  assert.ok(joined.indexOf('周期通关') >= 0, 'P1 封面战报绘制了周期通关社交印章');
  assert.ok(rc.captions && rc.captions.concise && rc.captions.concise.indexOf('周期通关') >= 0, '小红书配文带出周期通关高光');

  ok('周期通关印章、Recap 单一焦点挂载与 P1 战报社交印章绘制');
}

// 5. 首页极轻提示（平日静默，仅冲线临门/本周收官/徽章临门轻声提一句）+ Coach 联动
(function () {
  var db = GZ.normalize(GZ.defaults());
  db.params.bodyWeight = 70;
  // 空白/平日：静默返回 null
  var vm0 = GZ.buildTrain(db);
  assert.strictEqual(Goals.computeHomeHint(db, vm0, null), null, '平日无临门高光时首页完全静默');

  // 设定杠铃深蹲 100kg 标杆，先练完第 1 周（A1 95kg -> B1 -> A2 -> B2）
  GZ.setPinnedGoal(db, { type: 'exercise_weight', name: '杠铃深蹲', target: 100 });
  GZ.saveRecord(db, { date: '2026-05-01', day: 'A1', entries: makePassEntries(db, 'A1', { A1_1: { w: 95, v: 5 } }), createdAt: Date.parse('2026-05-01T10:00:00Z') });
  // 第 1 周只练了 A1，今日是 B1（无杠铃深蹲，且本周还剩 3 天）-> 绝不硬推深蹲标杆，保持静默
  var vmB1 = GZ.buildTrain(db, { day: 'B1' });
  assert.strictEqual(Goals.computeHomeHint(db, vmB1, null), null, '今日课表不含标杆动作时不误推');

  // 再完成 B1 和 A2，本周已 3/4，只剩 B2 收官 -> week_final
  GZ.saveRecord(db, { date: '2026-05-02', day: 'B1', entries: makePassEntries(db, 'B1'), createdAt: Date.parse('2026-05-02T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-05-04', day: 'A2', entries: makePassEntries(db, 'A2'), createdAt: Date.parse('2026-05-04T10:00:00Z') });
  var vmB2 = GZ.buildTrain(db, { day: 'B2' });
  var hintFinal = Goals.computeHomeHint(db, vmB2, null);
  assert.ok(hintFinal && hintFinal.kind === 'week_final', '本周最后 1 练返回 week_final');

  // 完成 B2 进入第 2 周，今日解锁 A1（含杠铃深蹲，且历史最高 95/100 kg = 95%）-> challenge_near
  GZ.saveRecord(db, { date: '2026-05-06', day: 'B2', entries: makePassEntries(db, 'B2'), createdAt: Date.parse('2026-05-06T10:00:00Z') });
  var vmA1w2 = GZ.buildTrain(db, { day: 'A1' });
  var hintNear = Goals.computeHomeHint(db, vmA1w2, null);
  assert.ok(hintNear && hintNear.kind === 'challenge_near', '进入新一周且今日主项与 95% 挑战标杆相关时返回 challenge_near');
  var lineNear = Coach.homeLine({ vm: vmA1w2, started: false, ready: false, date: '2026-05-08', totalRecords: 4, progRecords: 4, homeHint: hintNear });
  var lineText = typeof lineNear === 'string' ? lineNear : String((lineNear && lineNear.text) || '');
  assert.ok(lineText.indexOf('杠铃深蹲') >= 0 && lineText.indexOf('5') >= 0, 'Coach.homeLine 温和提示距标杆只差 5 kg');

  // Coach.celebrateLine 在挑战冲线和隐藏惊喜时均触发 levelUp + surprise 情绪
  var celCh = Coach.celebrateLine({ recordId: 'r-ch', result: { adds: 1 }, challengeDone: { title: '深蹲 100 kg' } });
  assert.strictEqual(celCh.levelUp, true);
  assert.strictEqual(celCh.mood, 'surprise');
  var celSu = Coach.celebrateLine({ recordId: 'r-su', result: { adds: 0 }, newSurprises: [{ title: '重回训练场' }] });
  assert.strictEqual(celSu.levelUp, true);
  assert.strictEqual(celSu.mood, 'surprise');

  ok('首页极轻提示（平日静默 / 冲线临门 / 本周收官）与伙伴庆祝联动');
})();

// 6. 全部计划模板推荐、评估与非 GZCLP 术语防泄露
(function () {
  var catalog = GZ.templateCatalog();
  assert.ok(catalog.some(t => t.id === 'machine_two') && catalog.some(t => t.id === 'db_two'), '两种场景均有基础计划');
  catalog.forEach(function (tpl) {
    var db = GZ.normalize(GZ.defaults());
    db.params.bodyWeight = 68;
    if (tpl.id !== 'gzclp') {
      GZ.startProgram(db, GZ.templateDef(db, tpl.id));
    }
    var recs = Goals.recommendChallenges(db);
    assert.ok(Array.isArray(recs) && recs.length >= 1 && recs.length <= 3, tpl.id + ' 生成 1~3 个不重复推荐标杆');
    var seen = {};
    recs.forEach(function (c) {
      assert.ok(c.title && c.progressText && c.spec, tpl.id + ' 推荐标杆结构完整');
      assert.ok(!seen[c.id], tpl.id + ' 推荐标杆不重复');
      seen[c.id] = true;
      if (tpl.id !== 'gzclp') {
        assert.strictEqual(/\bT[123]\b/.test(c.title + ' ' + c.progressText), false, tpl.id + ' 推荐文案不泄露 T1/T2/T3');
      }
      var ev = Goals.evaluateGoal(db, c.spec);
      assert.ok(ev && typeof ev.pct === 'number' && ev.pct >= 0 && ev.pct <= 100);
    });
  });
  ok('全部公开计划模板推荐与评估通过，非 GZCLP 零 T1/T2/T3 泄露');
})();

// 7. 构建产物与 Web / 小程序契约检查
(function () {
  var html = fs.readFileSync(path.join(ROOT, 'training-web/index.html'), 'utf8');
  var idxBadges = html.indexOf('GZBadges');
  var idxGoals = html.indexOf('GZGoals');
  var idxRecap = html.indexOf('GZRecap');
  assert.ok(idxBadges > 0 && idxGoals > idxBadges && idxRecap > idxGoals, 'Web 打包顺序：badges.js -> goals.js -> recap.js');

  var appJs = fs.readFileSync(path.join(ROOT, 'source/preview/app-h5.js'), 'utf8');
  assert.ok(appJs.indexOf('renderGoalsHub') >= 0 && appJs.indexOf('目标挑战') >= 0 && appJs.indexOf('已点亮') >= 0, 'Web 已升级为目标挑战优先的双 Tab 目标页');
  assert.ok(appJs.indexOf("html: '目标'") >= 0 && appJs.indexOf('gotoGoals') >= 0, 'Web 已前置为数据一级分段且练后完成页直达');
  assert.ok(appJs.indexOf('pc-track is-dual') >= 0 && appJs.indexOf('pc-tiers') >= 0, 'Web 已升级为周/月双节点主次目标进度条');
  assert.strictEqual(appJs.indexOf('完不成无损失'), -1, 'Web 已彻底清除 AI 味解释文案');
  assert.strictEqual(appJs.indexOf('长期标杆'), -1, 'Web 已移除手动长期标杆卡片');

  var mpReview = fs.readFileSync(path.join(ROOT, 'source/pages/review/review.wxml'), 'utf8');
  assert.strictEqual(mpReview.indexOf('{{bento.badges}}'), -1, '小程序成就卡已去除分母压迫感');
  assert.ok(mpReview.indexOf('目标挑战') >= 0 && mpReview.indexOf('已点亮') >= 0 && mpReview.indexOf('gb-tick') >= 0, '小程序已同步双 Tab 与双节点主次目标');
  assert.strictEqual(mpReview.indexOf('长期标杆'), -1, '小程序已移除手动长期标杆卡片');

  var mpTrain = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxml'), 'utf8');
  assert.ok(mpTrain.indexOf('result.socialStamp') >= 0 && mpTrain.indexOf('gotoGoals') >= 0, '小程序完成页已接入单一焦点纪念/目标卡直达');

  ok('Web 构建产物与小程序一期界面契约检查通过');
})();

// 8. 二期：成就陈列馆重构（兼容既有 54 ID + 相对体重/三项总和/周期/有氧/自重 + 分阶揭示 + 单卡海报）
async function testPhase2BadgesAndPoster() {
  var allDefs = Badges.defs({});
  var idMap = {};
  allDefs.forEach(function (d) { idMap[d.id] = d; });

  // 既有 54 枚徽章 ID 100% 完整保留
  var legacyIds = [
    'count-1', 'count-5', 'count-10', 'count-25', 'count-50', 'count-75', 'count-100', 'count-150', 'count-200', 'count-300',
    'adds-10', 'adds-25', 'adds-50', 'adds-100', 'adds-200', 'adds-300',
    'vol-5000', 'vol-12000', 'vol-25000', 'vol-41000', 'vol-75000', 'vol-150000', 'vol-280000', 'vol-500000', 'vol-1000000', 'vol-7300000',
    'sess-3000', 'sess-5000', 'sess-8000', 'sess-10000', 'sess-15000',
    'lift-squat-80', 'lift-squat-100', 'lift-squat-120', 'lift-squat-140', 'lift-squat-160',
    'lift-bench-60', 'lift-bench-80', 'lift-bench-100', 'lift-bench-120',
    'lift-deadlift-100', 'lift-deadlift-120', 'lift-deadlift-140', 'lift-deadlift-160', 'lift-deadlift-180', 'lift-deadlift-200',
    'lift-ohp-30', 'lift-ohp-40', 'lift-ohp-50', 'lift-ohp-60', 'lift-ohp-70',
    'month-8', 'month-12', 'month-16'
  ];
  assert.strictEqual(legacyIds.length, 54);
  legacyIds.forEach(function (id) {
    assert.ok(idMap[id], '既有徽章 ID 必须保留：' + id);
  });

  // 模拟跨计划训练：体重 70 kg，深蹲 105 kg (1.5×BW) + 卧推 70 kg (1.0×BW) + 硬拉 140 kg (2.0×BW) -> 三项总和 315 kg（club-200 & club-300）
  // 再叠加有氧计划 70 分钟（cardio-60）与自重动作累计 >= 100 次（bwreps-100）
  var db = GZ.normalize(GZ.defaults());
  db.params.bodyWeight = 70;
  GZ.saveRecord(db, { date: '2026-06-01', day: 'A1', bw: 70, entries: makePassEntries(db, 'A1', { A1_1: { w: 105, v: 5 } }), createdAt: Date.parse('2026-06-01T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-06-03', day: 'A2', bw: 70, entries: makePassEntries(db, 'A2', { A2_1: { w: 70, v: 5 } }), createdAt: Date.parse('2026-06-03T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-06-05', day: 'B2', bw: 70, entries: makePassEntries(db, 'B2', { B2_1: { w: 140, v: 5 } }), createdAt: Date.parse('2026-06-05T10:00:00Z') });

  // 切入有氧计划记 2 次 35 分钟 -> 70 分钟解锁 cardio-60
  GZ.startProgram(db, require('./legacy-program')('liss3'));
  var cDay0 = db.days[0].id;
  var cDay1 = db.days[1].id;
  GZ.saveRecord(db, { date: '2026-06-07', day: cDay0, entries: makePassEntries(db, cDay0, { [db.days[0].slots[0].id]: { mins: 35 } }), createdAt: Date.parse('2026-06-07T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-06-09', day: cDay1, entries: makePassEntries(db, cDay1, { [db.days[1].slots[0].id]: { mins: 35 } }), createdAt: Date.parse('2026-06-09T10:00:00Z') });

  // 切入 5/3/1 计划练含自重动作的 F1/F2/F4（悬垂举腿/卷腹/引体向上）-> 累计自重发力 >= 100 次解锁 bwreps-100
  GZ.startProgram(db, GZ.templateDef(db, '531'));
  GZ.saveRecord(db, { date: '2026-06-11', day: 'F1', entries: makePassEntries(db, 'F1', { F1A2: { v: 15 } }), createdAt: Date.parse('2026-06-11T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-06-13', day: 'F2', entries: makePassEntries(db, 'F2', { F2A2: { v: 20 } }), createdAt: Date.parse('2026-06-13T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-06-15', day: 'F4', entries: makePassEntries(db, 'F4', { F4A1: { v: 15 } }), createdAt: Date.parse('2026-06-15T10:00:00Z') });

  var st = Share.badgeState(db);
  assert.ok(st.earned['bw-squat-1.5'], '深蹲 105 kg @ 70 kg 体重解锁 1.5× BW');
  assert.ok(st.earned['bw-bench-1'], '卧推 70 kg @ 70 kg 体重解锁 1.0× BW');
  assert.ok(st.earned['bw-deadlift-2'], '硬拉 140 kg @ 70 kg 体重解锁 2.0× BW');
  assert.ok(st.earned['club-200'] && st.earned['club-300'] && !st.earned['club-400'], '三项合计 315 kg 精确解锁 200/300 俱乐部且未误解锁 400');
  assert.ok(st.earned['cardio-60'], '跨计划累计有氧 70 分钟解锁 cardio-60');
  assert.ok(st.earned['bwreps-100'], '跨计划累计自重发力解锁 bwreps-100');
  assert.ok(st.earned['bw-squat-1.5'].fact && st.earned['bw-squat-1.5'].fact.indexOf('105') >= 0, '已解锁成就记录真实事实 fact');

  // 分阶揭示：visibleNext 每个系列只出现 1 枚，且不包含已解锁项或任何隐藏惊喜
  var seriesSeen = {};
  st.visibleNext.forEach(function (d) {
    assert.ok(!st.earned[d.id], 'visibleNext 不含已解锁成就');
    assert.ok(!/^surp-/.test(d.id), 'visibleNext 绝不剧透隐藏惊喜');
    assert.ok(!seriesSeen[d.series], '每个系列只展示下一档未解锁挑战：' + d.series);
    seriesSeen[d.series] = true;
  });

  // 单枚成就纪念卡绘制（明暗双主题，1080×1440，含真实事实，零产品名泄露）
  var cDark = makeMockCanvas();
  var badgeMeta = {
    kind: 'badge', tag: '成就纪念', e: '🦵', title: '深蹲 1.5× 体重',
    desc: '深蹲工作重量达到 1.5× 体重并完成目标', date: '2026-06-01', seq: 1,
    fact: st.earned['bw-squat-1.5'].fact, profile: { name: '测试训练者' }
  };
  var resDark = await RecapCards.drawBadgeCard(cDark, badgeMeta, 'dark');
  assert.strictEqual(resDark.w, 1080);
  assert.strictEqual(resDark.h, 1440);
  var txtDark = cDark._texts.join(' ');
  assert.ok(txtDark.indexOf('深蹲 1.5× 体重') >= 0 && txtDark.indexOf('105') >= 0, '暗色单卡绘制标题与真实纪录');
  assert.strictEqual(txtDark.indexOf('训练手记'), -1, '单卡不印产品名称');

  var cLight = makeMockCanvas();
  var resLight = await RecapCards.drawBadgeCard(cLight, badgeMeta, 'light');
  assert.strictEqual(resLight.theme, 'light');

  ok('二期成就陈列馆（54 枚兼容 + 相对体重/三项/周期/有氧/自重 + 分阶揭示 + 单卡海报）通过');
}

// 9. 二期：伙伴静默跨阶成长（1-365 练 levelUp、克制视觉纪念与减弱动态回退）
function testPhase2CompanionGrowth() {
  assert.deepStrictEqual(CompanionCore.GROWTH_STAGES, [1, 3, 7, 14, 30, 60, 100, 150, 200, 365]);
  assert.strictEqual(CompanionCore.didLevelUp(0, 1), 1);
  assert.strictEqual(CompanionCore.didLevelUp(1, 2), 0);
  assert.strictEqual(CompanionCore.didLevelUp(6, 7), 7);
  assert.strictEqual(CompanionCore.didLevelUp(29, 30), 30);
  assert.strictEqual(CompanionCore.didLevelUp(99, 100), 100);
  assert.strictEqual(CompanionCore.didLevelUp(364, 365), 365);
  assert.strictEqual(CompanionCore.didLevelUp(30, 29), 0, '删除记录导致次数减少绝不触发升级');

  assert.strictEqual(CompanionCore.growthStage(0).tier, 0);
  assert.strictEqual(CompanionCore.growthStage(7).tier, 1);
  assert.strictEqual(CompanionCore.growthStage(30).tier, 2);
  assert.strictEqual(CompanionCore.growthStage(100).tier, 3);

  // 克制视觉纪念：tier 0 无星芒底光；tier 2 在 M 档有柔和底光与星芒；S 档保持干净不渲染；静止/减弱动态同样可稳定渲染且无文字
  var svg0 = CompanionCore.frameInner('idle', 0, null, { frozen: true, size: 'M', growthTier: 0 });
  var svg2 = CompanionCore.frameInner('idle', 0, null, { frozen: true, size: 'M', growthTier: 2 });
  var svgS = CompanionCore.frameInner('idle', 0, null, { frozen: true, size: 'S', growthTier: 3 });
  assert.ok(svg2.length > svg0.length, 'tier 2 在 M 档渲染柔和底光与轻量星芒');
  assert.strictEqual(svg2.indexOf('<text'), -1, '视觉纪念不含任何等级文字行');
  assert.strictEqual(svgS.indexOf('opacity="0.240"'), -1, 'S 档不渲染背景纪念底光');

  // Coach.celebrateLine 在跨阶时输出 surprise + levelUp: true，状态机按 eventId 去重只播一次
  var celG = Coach.celebrateLine({ recordId: 'r-g30', result: { adds: 0 }, growthMilestone: 30 });
  assert.strictEqual(celG.levelUp, true);
  assert.strictEqual(celG.mood, 'surprise');
  assert.ok(celG.headline.indexOf('30') >= 0);

  var t = 0, bag = {};
  var m = CompanionCore.createMachine({
    now: function () { return t; },
    store: { get: function () { return bag; }, set: function (v) { bag = v; } }
  });
  var first = m.dispatch('complete', { persisted: true, eventId: 'session:r-g30', levelUp: celG.levelUp });
  assert.strictEqual(first.state, 'surprise');
  m.dispatch('activity');
  var second = m.dispatch('complete', { persisted: true, eventId: 'session:r-g30', levelUp: celG.levelUp });
  assert.strictEqual(second.reason, 'dedupe', '跨阶庆祝按 eventId 严格去重，不重复播放');

  ok('二期伙伴静默跨阶（1-365 练 levelUp 去重 + 视觉纪念分层 + 教练文案）通过');
}

// 10. 主次双档周/月挑战 + 多维终身事件下一步解锁
function testPeriodChallengesAndCuration() {
  // 10a) 新手：默认 4 练计划（GZCLP），周主目标=4、次目标=3；月主目标=16、次目标=12；月末 28 号按剩余天数合理封顶；零 AI 味文案
  var dbNew = GZ.normalize(GZ.defaults());
  var perStartMonth = Goals.computePeriodChallenges(dbNew, null, '2026-12-01');
  assert.strictEqual(perStartMonth.week.primary.target, 4, '4 练计划周主目标为满勤 4 练');
  assert.strictEqual(perStartMonth.week.secondary.target, 3, '4 练计划周次目标为约 3/4（3 练）');
  assert.strictEqual(perStartMonth.month.primary.target, 16, '4 练计划月主目标为满勤 16 练');
  assert.strictEqual(perStartMonth.month.secondary.target, 12, '4 练计划月次目标为约 3/4（12 练）');

  var perEndMonth = Goals.computePeriodChallenges(dbNew, null, '2026-12-28');
  assert.ok(perEndMonth.month.primary.target <= 3, '月末 28 号新开用户，本月主目标按剩余天数合理封顶');
  assert.ok(perEndMonth.month.secondary.target < perEndMonth.month.primary.target, '月次目标严格低于主目标');
  assert.strictEqual(perEndMonth.week.progressText.indexOf('完不成'), -1, '绝不输出 AI 味免责解释文案');
  assert.strictEqual(perEndMonth.week.progressText.indexOf('失败'), -1, '绝不输出失败文案');

  // 3 练计划（SL 5x5）验证：周主=3、次=2；月主=12、次=9
  var db3 = GZ.normalize(GZ.defaults());
  GZ.startProgram(db3, GZ.templateDef(db3, 'sl5x5'));
  var per3 = Goals.computePeriodChallenges(db3, null, '2026-12-01');
  assert.strictEqual(per3.week.primary.target, 3, '3 练计划周主目标为满勤 3 练');
  assert.strictEqual(per3.week.secondary.target, 2, '3 练计划周次目标为 2/3（2 练）');
  assert.strictEqual(per3.month.primary.target, 12, '3 练计划月主目标为 12 练');
  assert.strictEqual(per3.month.secondary.target, 9, '3 练计划月次目标为 9 练');

  // 10b) 双档达标验证：4 练计划中，第 3 练达次目标，第 4 练达主目标（满勤）；多周训练激活多维徽章
  var db = GZ.normalize(GZ.defaults());
  db.params.bodyWeight = 70;
  var days = ['A1', 'B1', 'A2', 'B2'];
  var histDates = [
    '2026-10-05', '2026-10-07', '2026-10-09', '2026-10-11',
    '2026-10-12', '2026-10-14', '2026-10-16',
    '2026-11-02', '2026-11-04', '2026-11-06',
    '2026-11-09', '2026-11-11', '2026-11-13',
    '2026-11-16', '2026-11-18', '2026-11-20',
    '2026-11-23', '2026-11-25', '2026-11-27'
  ];
  histDates.forEach(function (dt, idx) {
    var d = days[idx % 4];
    GZ.saveRecord(db, { date: dt, day: d, entries: makePassEntries(db, d), createdAt: Date.parse(dt + 'T10:00:00Z') });
  });

  // 12 月第 1 周完成 3 练 -> 恰好达成周次目标（未满勤）
  GZ.saveRecord(db, { date: '2026-12-07', day: 'A1', entries: makePassEntries(db, 'A1'), createdAt: Date.parse('2026-12-07T10:00:00Z') });
  GZ.saveRecord(db, { date: '2026-12-08', day: 'B1', entries: makePassEntries(db, 'B1'), createdAt: Date.parse('2026-12-08T10:00:00Z') });
  var rec3 = GZ.saveRecord(db, { date: '2026-12-10', day: 'A2', entries: makePassEntries(db, 'A2'), createdAt: Date.parse('2026-12-10T10:00:00Z') });
  var pSec = Goals.computePeriodChallenges(db, null, '2026-12-10', { recordId: rec3.id });
  assert.strictEqual(pSec.week.secondaryAchieved, true, '第 3 练达成周次目标');
  assert.strictEqual(pSec.week.achieved, false, '第 3 练尚未达到 4 练主目标');
  assert.strictEqual(pSec.week.tier, 'secondary');
  assert.strictEqual(pSec.week.unlockedTier, 'secondary', '准确识别本次训练冲过次目标线');

  // 第 4 练 -> 达成周主目标（满勤）
  var rec4 = GZ.saveRecord(db, { date: '2026-12-12', day: 'B2', entries: makePassEntries(db, 'B2'), createdAt: Date.parse('2026-12-12T10:00:00Z') });
  var pFull = Goals.computePeriodChallenges(db, null, '2026-12-12', { recordId: rec4.id });
  assert.strictEqual(pFull.week.achieved, true, '第 4 练达成周主目标（满勤）');
  assert.strictEqual(pFull.week.tier, 'primary');
  assert.strictEqual(pFull.week.unlockedTier, 'primary', '准确识别本次训练冲过主目标线');

  // 跨周自动归零开启新一轮
  var pNextWeek = Goals.computePeriodChallenges(db, null, '2026-12-14');
  assert.strictEqual(pNextWeek.week.current, 0, '新一周从 0 干净开始');
  assert.strictEqual(pNextWeek.week.primary.target, 4);
  assert.strictEqual(pNextWeek.week.secondary.target, 3);

  // 历史月度印章：11 月 12 练达成 16 练计划的次目标（12 练），产出「11月达标」印章
  var pStamps = Goals.computePeriodStamps(db);
  var novStamp = pStamps.stamps.filter(function (s) { return s.key === '2026-11'; })[0];
  assert.ok(novStamp && novStamp.tier === 'secondary', '历史 11 月 12 练准确沉淀为月度达标印章');

  // 10c) 多维成就引擎与按计划智能精选 curateWall
  var st = Share.badgeState(db);
  assert.ok(st.earned['muscle-push-50'] || st.prog['muscle-push-50'].v > 0, '统计上肢推有效组数');
  assert.ok(st.earned['muscle-pull-50'] || st.prog['muscle-pull-50'].v > 0, '统计上肢拉有效组数');
  assert.ok(st.earned['muscle-lower-50'] || st.prog['muscle-lower-50'].v > 0, '统计下肢有效组数');
  assert.ok(st.earned['balance-30'], '推拉腿各满 30 组解锁均衡发展');
  assert.ok(st.earned['addstreak-3'], '连续 3 次加重解锁连胜势头');
  assert.ok(st.earned['activewk-4'], '累计 4 个活跃训练周解锁四周成习');
  assert.ok(st.earned['exadd-5'], '单动作累计 5 次加重解锁专项精进');
  assert.ok(st.earned['equipdiv-3'] || st.prog['equipdiv-3'].v >= 2, '统计涉猎器械种类');
  assert.ok(st.prog['exdiv-8'].v >= 6, '统计涉猎动作数量');

  var curated = Badges.curateWall(st);
  assert.ok(curated.volumeTrivia && curated.volumeTrivia.text.indexOf('吨') >= 0, '趣味吨位降级为顶部单行点缀');
  assert.ok(curated.litPeak.length > 0 && curated.litPeak.length < st.earnedCount, '精选后已点亮数量显著少于原始全量');
  var seenSeries = {};
  curated.litPeak.forEach(function (c) {
    assert.ok(!seenSeries[c.series], '同一系列在已点亮墙只保留最高一档：' + c.series);
    seenSeries[c.series] = 1;
    assert.strictEqual(['volume', 'session', 'progress', 'streak'].indexOf(c.group), -1, '趣味吨位与琐碎过程噪音已移出主荣誉网格：' + c.group);
  });
  assert.ok(curated.nextTargets.length >= 5 && curated.nextTargets.length <= 7, '下一步解锁精选 5~7 枚多维目标');
  var nextGroups = {};
  curated.nextTargets.forEach(function (d) {
    nextGroups[d.group] = (nextGroups[d.group] || 0) + 1;
    assert.strictEqual(['volume', 'session', 'progress', 'streak'].indexOf(d.group), -1, '下一步解锁不含噪音组');
  });
  assert.ok(Object.keys(nextGroups).length >= 4, '下一步解锁覆盖至少 4 个不同维度（力量/肌群/精进/探索/节律等）');

  ok('主次双档周/月挑战 + 多维终身事件与智能精选全部通过');
}

testPhase2CompanionGrowth();
testPeriodChallengesAndCuration();
Promise.all([testCycleAndRecap(), testPhase2BadgesAndPoster()]).then(function () {
  console.log('\nall goals phase-1 + phase-2 + v3-ux checks passed');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
