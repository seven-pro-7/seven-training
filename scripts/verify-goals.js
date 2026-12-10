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
var Goals = require(path.join(ROOT, 'source/utils/goals.js'));
var Recap = require(path.join(ROOT, 'source/utils/recap.js'));
var RecapCards = require(path.join(ROOT, 'source/utils/recap-cards.js'));
var Coach = require(path.join(ROOT, 'source/utils/companion-coach.js'));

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
    } else if (it.inputType === 'dual') {
      var rep = ov && ov.v != null ? ov.v : 10;
      var sArr = [];
      for (var m = 0; m < sets; m++) sArr.push(rep);
      entries[it.slotId] = { v: rep, sets: sArr, w: w };
    } else {
      entries[it.slotId] = { v: true, w: w };
    }
  });
  return entries;
}

// 1. 档案级 db.goals 规范化、多计划隔离与同步合并
(function () {
  var db = GZ.normalize(GZ.defaults());
  assert.deepStrictEqual(db.goals, { pinned: [] }, '默认档案不强塞任何挑战标杆');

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

// 6. 全部 12 套计划模板推荐、评估与非 GZCLP 术语防泄露
(function () {
  var catalog = GZ.templateCatalog();
  assert.ok(Array.isArray(catalog) && catalog.length === 12, '12 套模板完整');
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
  ok('全部 12 套计划模板推荐与评估通过，非 GZCLP 零 T1/T2/T3 泄露');
})();

// 7. 构建产物与 Web / 小程序契约检查
(function () {
  var html = fs.readFileSync(path.join(ROOT, 'training-web/index.html'), 'utf8');
  var idxBadges = html.indexOf('GZBadges');
  var idxGoals = html.indexOf('GZGoals');
  var idxRecap = html.indexOf('GZRecap');
  assert.ok(idxBadges > 0 && idxGoals > idxBadges && idxRecap > idxGoals, 'Web 打包顺序：badges.js -> goals.js -> recap.js');

  var appJs = fs.readFileSync(path.join(ROOT, 'source/preview/app-h5.js'), 'utf8');
  assert.ok(appJs.indexOf('已点亮 <b class="num">') >= 0, 'Web 成就墙已去除分母压迫感');
  assert.ok(appJs.indexOf('renderGoalSheet') >= 0 && appJs.indexOf('goalopen') >= 0, 'Web 已接入挑战标杆选择面板');

  var mpReview = fs.readFileSync(path.join(ROOT, 'source/pages/review/review.wxml'), 'utf8');
  assert.strictEqual(mpReview.indexOf('{{bento.badges}}'), -1, '小程序成就卡已去除分母压迫感');
  assert.ok(mpReview.indexOf('pickChallenge') >= 0, '小程序已接入挑战标杆选择');

  var mpTrain = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxml'), 'utf8');
  assert.ok(mpTrain.indexOf('result.socialStamp') >= 0 && mpTrain.indexOf('result.challenge') >= 0, '小程序完成页已接入单一焦点纪念/标杆卡');

  ok('Web 构建产物与小程序一期界面契约检查通过');
})();

testCycleAndRecap().then(function () {
  console.log('\nall goals phase-1 checks passed');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
