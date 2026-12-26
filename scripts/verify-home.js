/**
 * 首页文案、真实训练状态、记组落盘、换动作 / 跳过 / 撤销 / 完成。
 * 运行：node scripts/verify-home.js
 * 不读、不写浏览器里的用户档案。
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var GZ = require('../source/utils/engine.js');
var Home = require('../source/utils/home-copy.js');

var failed = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}

function fresh() { return GZ.normalize(GZ.defaults(false)); }
function item(vm, id) { return vm.items.filter(function (it) { return it.slotId === id; })[0]; }

check('空白档案的 A1 来自引擎，不采用示例外观里的重量', function () {
  var vm = GZ.buildTrain(fresh(), { day: 'A1' });
  assert.deepStrictEqual(vm.items.map(function (it) { return it.name; }), ['杠铃深蹲', '罗马尼亚硬拉', '高位下拉', '坐姿腿屈伸', '哑铃侧平举']);
  assert.strictEqual(Home.schemeLine(vm.items[0]), 'T1 · 5 组 × 3+');
  assert.strictEqual(Home.schemeLine(vm.items[1]), 'T2 · 3 组 × 10');
  assert.strictEqual(Home.schemeLine(vm.items[2]), 'T2 · 3 组 × 10');
  assert.strictEqual(Home.schemeLine(vm.items[3]), 'T3 · 3 组 × 15+');
  assert.strictEqual(Home.schemeLine(vm.items[4]), 'T3 · 3 组 × 15+');
  assert.notStrictEqual(vm.items[0].weightText, '62.5');
  assert.strictEqual(vm.weekInCycle, 1);
  assert.strictEqual(vm.day, 'A1');
  assert.strictEqual(Home.sessionStamp('2026-11-13', vm.weekInCycle, vm.cycle, vm.day), '26.11.13 · 第1周 · A1');
});

check('日期行用计划周：GZCLP 连续计周不拆轮，周期计划第二轮仍标轮次', function () {
  assert.strictEqual(Home.sessionStamp('2026-11-13', 3, 1, 'B2'), '26.11.13 · 第3周 · B2');
  assert.strictEqual(Home.sessionStamp('2026-11-13', 3, 2, 'A1'), '26.11.13 · 第2轮第3周 · A1');
  var db = fresh();
  for (var w = 0; w < 8; w++) {
    ['A1', 'B1', 'A2', 'B2'].forEach(function (day) {
      var draft = GZ.blankDraft(db, day);
      Object.keys(draft).forEach(function (k) { draft[k].v = '完成'; draft[k].done = 3; });
      draft[day + '_1'].v = 5;
      GZ.saveRecord(db, { date: '2026-01-' + String(10 + w).padStart(2, '0'), day: day, entries: draft, createdAt: w * 10 });
    });
  }
  var vm = GZ.buildTrain(db, { day: 'A1' });
  assert.strictEqual(vm.continuous, true);
  assert.strictEqual(vm.week, 9);
  assert.strictEqual(vm.cycle, 1);
  assert.strictEqual(vm.weekInCycle, 9);
  var stamp = Home.sessionStamp('2026-11-13', vm.weekInCycle, vm.cycle, vm.day);
  assert.strictEqual(stamp, '26.11.13 · 第9周 · A1');
  assert.ok(stamp.indexOf('W') < 0);

  // 周期计划（如 5/3/1，4 周一轮）满 4 周后仍进入第 2 轮第 1 周
  var db531 = fresh();
  GZ.startProgram(db531, GZ.templateDef(db531, '531'));
  for (var w2 = 0; w2 < 4; w2++) {
    db531.days.forEach(function (d) {
      var dr = GZ.blankDraft(db531, d.id);
      Object.keys(dr).forEach(function (k) { dr[k].v = 5; dr[k].done = 3; });
      GZ.saveRecord(db531, { date: '2026-02-' + String(10 + w2).padStart(2, '0'), day: d.id, entries: dr, createdAt: w2 * 10 });
    });
  }
  var vm531 = GZ.buildTrain(db531, { day: db531.days[0].id });
  assert.strictEqual(vm531.continuous, false);
  assert.strictEqual(vm531.cycle, 2);
  assert.strictEqual(vm531.weekInCycle, 1);
  assert.strictEqual(Home.sessionStamp('2026-11-13', vm531.weekInCycle, vm531.cycle, vm531.day), '26.11.13 · 第2轮第1周 · ' + vm531.day);
});

check('当前序号、开始前和训练中的一句话都跟焦点动作走', function () {
  var db = fresh();
  var vm = GZ.buildTrain(db, { day: 'A1' });
  var pos = Home.positionOf(vm, 'A1_1');
  assert.deepStrictEqual(pos, { index: 1, total: 5 });
  assert.strictEqual(Home.ctaLabel({ started: false, name: vm.items[0].name }), '开始深蹲');
  assert.strictEqual(Home.guidePrompt({ dayName: vm.dayName, name: vm.items[0].name }), '今天练下肢，先从深蹲开始。');
  var draft = GZ.blankDraft(db, 'A1');
  draft.A1_1.done = 2;
  var live = GZ.buildTrain(db, { day: 'A1', draft: draft });
  var squat = item(live, 'A1_1');
  assert.strictEqual(Home.sessionStarted(live), true);
  assert.strictEqual(Home.guidePrompt({
    dayName: live.dayName, name: squat.name, done: squat.done, sets: squat.sets, started: true
  }), '深蹲已记下 2 组，接着第 3 组。');
  assert.strictEqual(Home.ctaLabel({ started: true, name: squat.name }), '继续深蹲');
  assert.strictEqual(Home.positionOf(live, 'A1_3').index, 3);
  assert.strictEqual(Home.ctaLabel({ ready: true, name: squat.name }), '完成训练');
  assert.strictEqual(Home.ctaLabel({ ready: true, editing: true, name: squat.name }), '保存修改');
  assert.strictEqual(Home.guidePrompt({ ready: true, name: squat.name }), '今天的动作都记好了。');
});

check('记组落盘、跳过不加重、删除后重量回到记之前', function () {
  var db = fresh();
  var before = GZ.buildTrain(db, { day: 'A1' });
  var w0 = item(before, 'A1_1').weight;
  var skipped = GZ.blankDraft(db, 'A1');
  Object.keys(skipped).forEach(function (k) { skipped[k].skip = true; });
  var skipRec = GZ.saveRecord(db, { date: '2026-11-01', day: 'A1', entries: skipped, createdAt: 1 });
  var afterSkip = GZ.buildTrain(db, { day: 'A1' });
  assert.strictEqual(afterSkip.locked, true);
  GZ.deleteRecord(db, skipRec.id);
  var cleared = GZ.buildTrain(db, { day: 'A1' });
  assert.strictEqual(cleared.locked, false);
  assert.strictEqual(item(cleared, 'A1_1').weight, w0);
  var done = GZ.blankDraft(db, 'A1');
  Object.keys(done).forEach(function (k) { done[k].v = k === 'A1_1' ? 8 : (k.indexOf('_4') >= 0 || k.indexOf('_5') >= 0 ? 20 : '完成'); done[k].done = 5; });
  var rec = GZ.saveRecord(db, { date: '2026-11-02', day: 'A1', entries: done, createdAt: 2 });
  assert.ok(GZ.getRecord(db, rec.id));
  var replay = GZ.replay(db);
  var squat = replay.sessions[0].items.filter(function (it) { return it.slotId === 'A1_1'; })[0];
  assert.strictEqual(squat.judgment, '加重');
  assert.ok(squat.nextWeight > w0);
  GZ.deleteRecord(db, rec.id);
  var undone = GZ.buildTrain(db, { day: 'A1' });
  assert.strictEqual(item(undone, 'A1_1').weight, w0);
  assert.strictEqual(undone.filled, 0);
});

check('本次替换不改计划槽位，跳过判定不改下次重量', function () {
  var db = fresh();
  var base = item(GZ.buildTrain(db, { day: 'A1' }), 'A1_2');
  var once = GZ.blankDraft(db, 'A1');
  once.A1_2.ex = '前蹲';
  once.A1_2.w = base.weight;
  once.A1_2.v = '完成';
  Object.keys(once).forEach(function (k) { if (k !== 'A1_2') once[k].skip = true; });
  var rec = GZ.saveRecord(db, { date: '2026-11-03', day: 'A1', entries: once, createdAt: 3 });
  var viewed = GZ.buildReview(db).logs.filter(function (l) { return l.id === rec.id; })[0];
  assert.strictEqual(viewed.items.filter(function (it) { return it.slotId === 'A1_2'; })[0].name, '前蹲');
  GZ.deleteRecord(db, rec.id);
  assert.strictEqual(item(GZ.buildTrain(db, { day: 'A1' }), 'A1_2').name, '罗马尼亚硬拉');
  var skipDraft = GZ.blankDraft(db, 'A1');
  skipDraft.A1_1.skip = true;
  var res = GZ.buildTrain(db, { day: 'A1', draft: skipDraft });
  var sk = item(res, 'A1_1');
  assert.strictEqual(sk.skip, true);
  assert.strictEqual(sk.preview, null);
  var saved = GZ.saveRecord(db, { date: '2026-11-04', day: 'A1', entries: Object.assign(skipDraft, (function () {
    var d = GZ.blankDraft(db, 'A1');
    Object.keys(d).forEach(function (k) { d[k].skip = true; });
    return d;
  })()), createdAt: 4 });
  var row = GZ.replay(db).sessions[0].items.filter(function (it) { return it.slotId === 'A1_1'; })[0];
  assert.strictEqual(row.judgment, '跳过');
  assert.strictEqual(row.nextWeight, row.weight);
  GZ.deleteRecord(db, saved.id);
});

check('哑铃仍走阶梯，20kg 之后不是每档加 2kg', function () {
  var up = GZ.nudgeWeight('哑铃侧平举', '哑铃', 20, 1, 2);
  assert.strictEqual(up, 22.5);
  assert.notStrictEqual(up, 22);
});

check('小程序首页设计令牌与 3 Tab 导航配置完整', function () {
  var wxss = fs.readFileSync(path.join(__dirname, '../source/app.wxss'), 'utf8');
  var appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../source/app.json'), 'utf8'));
  ['#F8F8F8', '#141414', '#5BB887', '#E06A3C'].forEach(function (token) {
    assert.ok(wxss.indexOf(token) >= 0, token);
  });
  assert.deepStrictEqual(appJson.tabBar.list.map(function (t) { return t.text; }), ['今天', '计划', '数据']);
  for (const route of ['stats-review', 'stats-goals']) assert.ok(appJson.pages.includes(`pages/${route}/${route}`));
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../source/pages/stats/stats.wxml'), 'utf8'), /onSeg|st-seg/);
});

check('完成页用引擎容量和下次重量，末组不留 3+', function () {
  var model = Home.completionModel({
    volume: 4170,
    items: [
      { name: '杠铃深蹲', judgment: '加重', input: 5, sets: 5, reps: 3, stage: '5×3+', nextWeight: 70, equip: '杠铃' },
      { name: '罗马尼亚硬拉', judgment: '加重', input: '完成', sets: 3, reps: 10, stage: '3×10', nextWeight: 52.5, equip: '杠铃' },
      { name: '哑铃侧平举', judgment: '保持', input: 15, sets: 3, reps: 15, stage: '3×15+', nextWeight: 5, equip: '哑铃' },
      { name: '跳过项', judgment: '跳过', input: null, nextWeight: 99, equip: '杠铃' },
      { name: '没有下次', judgment: '保持', input: 12, sets: 3, reps: 15, stage: '3×15+', equip: '杠铃' },
      { name: '临时替换项', judgment: '替换', sub: true, input: 2, nextWeight: 70, nextStage: '5×3+' }
    ]
  }, { weekDone: false, cycleDone: false });
  assert.strictEqual(model.title, '训练完成');
  assert.strictEqual(model.volume, 4170);
  assert.strictEqual(model.adds, 2);
  assert.ok(model.rows[0].result.indexOf('末组 5') >= 0, model.rows[0].result);
  assert.ok(model.rows[0].result.indexOf('+') < 0, model.rows[0].result);
  assert.strictEqual(model.rows[0].next.value, 70);
  assert.ok(model.rows[1].result.indexOf('3 × 10') >= 0, model.rows[1].result);
  assert.ok(model.rows[2].result.indexOf('+') < 0);
  assert.ok(model.rows[2].result.indexOf('单只') >= 0);
  assert.strictEqual(model.rows[2].next.unit, 'kg 单只');
  assert.strictEqual(model.rows[3].next, null);
  assert.strictEqual(model.rows[3].result, '已跳过');
  assert.strictEqual(model.rows[4].next, null);
  assert.strictEqual(model.rows[5].next, null, '原动作的重量不展示在临时替换项上');
  assert.strictEqual(Home.completionTitle({ weekDone: true, cycleDone: false }), '本周完成');
  assert.strictEqual(Home.completionTitle({ weekDone: true, cycleDone: true, cycle: 2 }), '第 2 轮完成');
  var live = GZ.normalize(GZ.defaults(false));
  var draft = GZ.blankDraft(live, 'A1');
  Object.keys(draft).forEach(function (k) {
    draft[k].v = k === 'A1_1' ? 5 : (k === 'A1_4' || k === 'A1_5' ? 16 : '完成');
    draft[k].done = 5;
  });
  var rec = GZ.saveRecord(live, { date: '2026-12-03', day: 'A1', entries: draft, createdAt: 1 });
  var session = GZ.sessionResult(live, rec.id);
  var shown = Home.completionModel(session, {});
  assert.strictEqual(shown.volume, Math.round(session.volume));
  assert.strictEqual(shown.rows[0].next.value, session.items[0].nextWeight);
  assert.ok(shown.rows[0].result.indexOf('+') < 0, shown.rows[0].result);
});

check('今日列表：区分自重、单只、外加和分钟，小程序每行独立显示记组圆点与目标', function () {
  var vmB1 = GZ.buildTrain(fresh(), { day: 'B1' });
  // B1: 站姿实力推(杠铃), 上斜哑铃卧推(哑铃), 引体向上(自重), 绳索夹胸(器械), 面拉(器械)
  assert.strictEqual(Home.weightUnit(vmB1.items[0]), 'kg');
  assert.strictEqual(Home.listSchemeLine(vmB1.items[0]), 'T1 · 5 组 × 3+');

  assert.strictEqual(Home.weightUnit(vmB1.items[1]), 'kg');
  assert.strictEqual(Home.weightQualifier(vmB1.items[1]), '单只');
  assert.strictEqual(Home.listSchemeLine(vmB1.items[1]), 'T2 · 3 组 × 10 · 单只');

  assert.strictEqual(Home.weightUnit(vmB1.items[2]), '');
  assert.strictEqual(Home.weightQualifier(vmB1.items[2]), '');
  assert.strictEqual(Home.listSchemeLine(vmB1.items[2]), 'T2 · 3 组 × 10');

  assert.strictEqual(Home.weightUnit({ equip: '负重', unitText: 'kg 外加', badge: 'T2', sets: 3, reps: 8, repsText: '3×8' }), 'kg');
  assert.strictEqual(Home.listSchemeLine({ equip: '负重', unitText: 'kg 外加', badge: 'T2', sets: 3, reps: 8, repsText: '3×8' }), 'T2 · 3 组 × 8 · 外加');
  assert.strictEqual(Home.weightUnit({ isCardio: true, equip: '有氧', unitText: '分钟' }), '分钟');

  var mpJs = fs.readFileSync(path.join(__dirname, '../source/pages/train/train.js'), 'utf8');
  var page = fs.readFileSync(path.join(__dirname, '../source/pages/train/train.wxml'), 'utf8');
  assert.match(page, /<include src="\.\/exercise-list\.wxml"/);
  assert.match(page, /home\.showFoot[\s\S]*bindtap="onSubmit">完成训练<\/button>/);
  var mpWxml = fs.readFileSync(path.join(__dirname, '../source/pages/train/exercise-list.wxml'), 'utf8');
  var appWxss = fs.readFileSync(path.join(__dirname, '../source/app.wxss'), 'utf8');
  assert.ok(mpJs.includes('Home.listSchemeLine(') && mpWxml.includes('block.item.schemeText'));
  assert.ok(mpWxml.includes('{{block.item.badge}}'), '层级标签与方案分开显示');
  assert.ok(mpJs.includes('Home.weightQualifier(it)'));
  var target = mpWxml.match(/<view wx:if="{{d\.i === block\.qm\.targetIndex}}" class="ex-target">([\s\S]*?)<\/view>/)[1];
  assert.match(target, /wx:if="{{!block\.qm\.isCardio}}"/);
  assert.match(target, /wx:if="{{block\.qm\.isBW}}"[^>]*>自重<\/text>/);
  assert.match(target, /<block wx:else>[\s\S]*{{block\.qm\.weight}}[\s\S]*{{block\.qm\.unit}}[\s\S]*<\/block>/,
    '自重和缺少试重时不渲染 kg，其余动作展示本行重量与单位');
  assert.match(target, /{{block\.qm\.goalNum}}[\s\S]*{{block\.qm\.repsUnit}}/);
  assert.match(appWxss, /\.num\s*\{[^}]*tabular-nums/);
  assert.match(mpWxml, /wx:for="{{exBlocks}}"/);
  var setButton = mpWxml.match(/<view wx:for="{{block\.qm\.dots}}"[^>]*>/)[0];
  assert.match(setButton, /class="ex-set [^"]*with-target/);
  assert.match(setButton, /data-slot="{{block\.key}}" data-i="{{d\.i}}"/);
  assert.match(setButton, /bindtap="onQmDot" bindlongpress="openGroupEditor"/, '整个胶囊短按记组、长按编辑');
  var contents = mpWxml.slice(mpWxml.indexOf(setButton) + setButton.length, mpWxml.indexOf('<text class="ex-miss"'));
  assert.match(contents, /class="ex-dot-hit"[\s\S]*class="ex-target"/);
  assert.doesNotMatch(contents, /(?:bind|catch):?(?:tap|longpress)=|aria-role="button"/, '组号、重量和次数不单独拦截手势');
  assert.match(mpWxml, /{{d\.lab}}{{d\.amrap \? '\+' : ''}}/, '可多做的组号保留加号');
  assert.doesNotMatch(mpWxml, /expanded|onQmCollapse|wx:for="{{qm\.dots}}"/);
});

check('推荐下一动作：按列表顺序向后推荐，不误跳前项或已记未完成项', function () {
  var vm = {
    items: [
      { slotId: 'S1', name: '杠铃深蹲', skip: false, logged: false },
      { slotId: 'S2', name: '罗马尼亚硬拉', skip: false, logged: false },
      { slotId: 'S3', name: '高位下拉', skip: false, logged: false },
      { slotId: 'S4', name: '面拉', skip: false, logged: false }
    ]
  };
  // 顺序完成第 1 项 -> 推荐第 2 项
  vm.items[0].logged = true;
  assert.strictEqual(Home.nextExercise(vm, 'S1').slotId, 'S2');
  // 第 1 项未记、先完成第 2 项 -> 应顺着列表推荐第 3 项，而不是倒回第 1 项
  vm.items[0].logged = false;
  vm.items[1].logged = true;
  assert.strictEqual(Home.nextExercise(vm, 'S2').slotId, 'S3');
  // 第 1 项已记「未完成」(logged=true, value='未完成')，完成第 2 项 -> 推荐第 3 项，不再重复回弹到第 1 项
  vm.items[0].logged = true;
  vm.items[0].value = '未完成';
  assert.strictEqual(Home.nextExercise(vm, 'S2').slotId, 'S3');
  // 第 3 项已完成、第 4 项已完成、第 1 项未记 -> 从第 4 项回绕到第 1 项
  vm.items[0].logged = false;
  vm.items[0].value = null;
  vm.items[2].logged = true;
  vm.items[3].logged = true;
  assert.strictEqual(Home.nextExercise(vm, 'S4').slotId, 'S1');
  // 全部已完成或跳过 -> 返回 null
  vm.items[0].skip = true;
  assert.strictEqual(Home.nextExercise(vm, 'S4'), null);
  var mpJs = fs.readFileSync(path.join(__dirname, '../source/pages/train/train.js'), 'utf8');
  assert.ok(mpJs.includes('Home.nextExercise(this.data.vm, it.slotId)'), '单页记完动作后按当前列表顺序推荐');
});

check('撤回有氧最后一组后，动作重新进入待练列表', function () {
  var SL = require('../source/utils/set-log.js');
  // 有氧撤回最后一组后 en.v 必须清空，避免 buildTrain 误判 logged=true 跳过该动作
  var dbC = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbC, require('./legacy-program')('liss3'));
  var dC = GZ.blankDraft(dbC, dbC.days[0].id);
  var vmC = GZ.buildTrain(dbC, { day: dbC.days[0].id, draft: dC });
  var cardioIt = vmC.items.filter(function (x) { return x.inputType === 'cardio'; })[0];
  assert.ok(cardioIt, 'liss3 应含 cardio 槽位');
  var cEn = SL.migrate(dC[cardioIt.slotId], cardioIt);
  var committed = SL.commitBatch(cEn, cardioIt, [{ index: 0, reps: cardioIt.reps || 25, weight: cardioIt.weight }]);
  var undone = SL.undoLast(committed.entry, cardioIt);
  dC[cardioIt.slotId] = undone.entry;
  var vmC2 = GZ.buildTrain(dbC, { day: dbC.days[0].id, draft: dC });
  var cardioAfter = vmC2.items.filter(function (x) { return x.slotId === cardioIt.slotId; })[0];
  assert.strictEqual(cardioAfter.logged, false, '有氧撤回后不应仍标记为 logged');
  assert.strictEqual(Home.nextExercise({ items: [cardioAfter] }, null).slotId, cardioIt.slotId);
});

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall home checks passed');
