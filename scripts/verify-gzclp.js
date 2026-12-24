/**
 * GZCLP 进阶与四天编排的回归检查。
 * 运行：node scripts/verify-gzclp.js
 */
var assert = require('assert');
var GZ = require('../source/utils/engine.js');

var failed = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function slotOf(db, id) {
  var found = null;
  db.days.forEach(function (d) { d.slots.forEach(function (s) { if (s.id === id) found = s; }); });
  return found;
}
function P(extra) { return Object.assign(GZ.defaultParams(), extra || {}); }
function ev(slot, st, e, params) { return GZ.evaluate(slot, st, e, P(params), false); }

check('T1 full：做到目标次数就加重，4～5 次不再保持', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A2_1');
  [3, 4, 5].forEach(function (a) {
    var r = ev(s, { stage: '5×3+', weight: 50, fail: 2 }, { v: a });
    assert.strictEqual(r.judgment, '加重');
    assert.strictEqual(r.nextStage, '5×3+');
    assert.ok(r.nextWeight >= 52.5, a + ' → ' + r.nextWeight);
    assert.strictEqual(r.nextFail, 0);
  });
  var miss = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, { v: 2 }, { t1FailLimit: 2 });
  assert.strictEqual(miss.judgment, '降阶');
  assert.strictEqual(miss.nextStage, '6×2+');
  assert.strictEqual(miss.nextWeight, 50);
  var six = ev(s, { stage: '6×2+', weight: 50, fail: 0 }, { v: 2 });
  assert.strictEqual(six.judgment, '加重');
  assert.strictEqual(six.nextStage, '6×2+');
  var drop = ev(s, { stage: '6×2+', weight: 50, fail: 0 }, { v: 1 });
  assert.strictEqual(drop.judgment, '降阶');
  assert.strictEqual(drop.nextStage, '10×1+');
  assert.strictEqual(drop.nextWeight, 50);
  var hit1 = ev(s, { stage: '10×1+', weight: 50, fail: 0 }, { v: 1 });
  assert.strictEqual(hit1.judgment, '加重');
  assert.strictEqual(hit1.nextStage, '10×1+');
  var reset = ev(s, { stage: '10×1+', weight: 40, fail: 0 }, { v: 0 });
  assert.strictEqual(reset.judgment, '重置');
  assert.strictEqual(reset.nextStage, '5×3+');
  assert.strictEqual(reset.nextWeight, 35);
});

check('T1 full：新 5RM 只乘 85%，不再乘 TM', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A2_1');
  var r = ev(s, { stage: '10×1+', weight: 40, fail: 0 }, { v: 0, new5RM: 80 });
  assert.strictEqual(r.judgment, '重置');
  assert.strictEqual(r.nextWeight, 67.5);
  assert.notStrictEqual(r.nextWeight, 60);
});

check('T1 原版：默认固定步幅；开启 adaptive 时高次数 AMRAP 会多加', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A2_1');
  assert.strictEqual(db.params.adaptive, false);
  var fixed = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, { v: 12 });
  assert.strictEqual(fixed.judgment, '加重');
  assert.strictEqual(fixed.nextWeight, 52.5);
  assert.ok(!fixed.boost);
  var boosted = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, { v: 12 }, { adaptive: true });
  assert.strictEqual(boosted.judgment, '加重');
  assert.strictEqual(boosted.boost, true);
  assert.ok(boosted.nextWeight > 52.5 && boosted.nextWeight <= 57.5, String(boosted.nextWeight));
});

check('T1 原版：按基础总次数（15/12/10）判定，逐组漏次与旧档案 ruleMode 字段均按原版执行', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A2_1');
  var missEarly = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, {
    v: 3,
    groups: [{ reps: 3 }, { reps: 3 }, { reps: 2 }, { reps: 2 }, { reps: 3 }]
  });
  assert.strictEqual(missEarly.workReps, 13);
  assert.strictEqual(missEarly.judgment, '降阶');
  assert.strictEqual(missEarly.nextStage, '6×2+');
  assert.strictEqual(missEarly.nextWeight, 50);

  var hitVol = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, {
    v: 5,
    groups: [{ reps: 3 }, { reps: 3 }, { reps: 3 }, { reps: 2 }, { reps: 5 }]
  });
  assert.strictEqual(hitVol.workReps, 16);
  assert.strictEqual(hitVol.judgment, '加重');
  assert.strictEqual(hitVol.nextStage, '5×3+');
  assert.strictEqual(hitVol.nextWeight, 52.5);

  var missFlag = ev(s, { stage: '6×2+', weight: 50, fail: 0 }, { v: 2, miss: true });
  assert.strictEqual(missFlag.judgment, '降阶');
  assert.strictEqual(missFlag.nextStage, '10×1+');

  // 旧档案残留 ruleMode: 'excel' 不再触发原 Excel 公式，统一按原版 GZCLP 执行
  var legacy = ev(s, { stage: '5×3+', weight: 50, fail: 0 }, { v: 3 }, { ruleMode: 'excel' });
  assert.strictEqual(legacy.judgment, '加重');
  assert.strictEqual(legacy.nextStage, '5×3+');
  assert.strictEqual(legacy.nextWeight, 52.5);
});

check('T2 full：完成留在当前组次并加重', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A1_2');
  ['3×10', '3×8', '3×6'].forEach(function (stage) {
    var r = ev(s, { stage: stage, weight: 40, fail: 0, last3x10: 40 }, { v: '完成' });
    assert.strictEqual(r.judgment, '加重', stage);
    assert.strictEqual(r.nextStage, stage);
    assert.strictEqual(r.nextWeight, 45);
  });
  var to8 = ev(s, { stage: '3×10', weight: 40, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(to8.judgment, '退阶');
  assert.strictEqual(to8.nextStage, '3×8');
  assert.strictEqual(to8.nextWeight, 40);
  var to6 = ev(s, { stage: '3×8', weight: 40, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(to6.nextStage, '3×6');
  assert.strictEqual(to6.nextWeight, 40);
});

check('T2 原版 Cody 口径：3×6 失败以本轮首次完成的 3×10 为基准重置（杠铃 ≤9kg、哑铃 +1 档、无记录 80%、封顶 85%）', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A1_2');
  // 杠铃下肢（步幅 5、档位 2.5）：加幅受原版 9 kg 上限约束（向下取 2.5 档 = +7.5 kg），42.5 + 7.5 = 50 <= 62.5*0.85(52.5)
  var two = ev(s, { stage: '3×6', weight: 62.5, fail: 0, last3x10: 42.5 }, { v: '未完成' });
  assert.strictEqual(two.judgment, '重置');
  assert.strictEqual(two.nextStage, '3×10');
  assert.strictEqual(two.nextWeight, 50);
  assert.strictEqual(two.nextLast3x10, 0);
  // 杠铃下肢：40 + 5 = 45 > cap(50*0.85=42.5)，退回基准 40 <= 42.5
  var cappedBar = ev(s, { stage: '3×6', weight: 50, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(cappedBar.nextWeight, 40);
  // 杠铃上肢（步幅 2.5、档位 2.5）：+2 档 = +5 kg（≤9 kg），且受 85% 封顶保护
  var upper = { id: 'u1', role: 'assist', name: '上斜卧推', equip: '杠铃', step: 't2u' };
  var upTwo = ev(upper, { stage: '3×6', weight: 57.5, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(upTwo.nextWeight, 45);
  var upOne = ev(upper, { stage: '3×6', weight: 50, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(upOne.nextWeight, 42.5);
  // 基准等于失败重量：强制回落到 85% 封顶以下
  var same = ev(s, { stage: '3×6', weight: 42.5, fail: 0, last3x10: 42.5 }, { v: '未完成' });
  assert.strictEqual(same.nextWeight, 35);
  assert.ok(same.nextWeight < 42.5, String(same.nextWeight));
  // 手动填写 new10RM 优先采纳
  var manual = ev(s, { stage: '3×6', weight: 60, fail: 0, last3x10: 40 }, { v: '未完成', new10RM: 50 });
  assert.strictEqual(manual.nextWeight, 50);
  // 本轮从未完成过 3×10：回落到失败重量的 80%（向下取档）
  var none = ev(s, { stage: '3×6', weight: 60, fail: 0, last3x10: 0 }, { v: '未完成' });
  assert.strictEqual(none.nextWeight, 47.5);
  assert.ok(none.nextWeight < 60);
  // 哑铃单只：+1 档即对应双手 +4~5 kg（≈+9~11 lb），不叠加 2 档；封顶 ≤ 85%；无完成记录回落 80%
  var dbPress = slotOf(db, 'A2_2'); // 坐姿哑铃推肩
  assert.strictEqual(dbPress.name, '坐姿哑铃推肩');
  var dbNoBase = ev(dbPress, { stage: '3×6', weight: 27.5, fail: 0, last3x10: 0 }, { v: '未完成' });
  assert.strictEqual(dbNoBase.nextWeight, 20);
  assert.strictEqual(dbNoBase.nextLast3x10, 0);
  var dbPlus1 = ev(dbPress, { stage: '3×6', weight: 30, fail: 0, last3x10: 20 }, { v: '未完成' });
  assert.strictEqual(dbPlus1.nextWeight, 22.5);
  var dbCapped = ev(dbPress, { stage: '3×6', weight: 27.5, fail: 0, last3x10: 22.5 }, { v: '未完成' });
  assert.strictEqual(dbCapped.nextWeight, 22.5);
  var dbManual = ev(dbPress, { stage: '3×6', weight: 27.5, fail: 0, last3x10: 0 }, { v: '未完成', new10RM: 22.5 });
  assert.strictEqual(dbManual.nextWeight, 22.5);
});

check('T2 自重完成 3×10 建议负重', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'B1_3');
  var r = ev(s, { stage: '3×10', weight: 0, fail: 0, last3x10: 0 }, { v: '完成' });
  assert.strictEqual(r.judgment, '建议负重');
  assert.strictEqual(r.nextStage, '3×10');
  assert.strictEqual(r.nextWeight, 0);
  var mid = ev(s, { stage: '3×8', weight: 0, fail: 0, last3x10: 0 }, { v: '完成' });
  assert.strictEqual(mid.judgment, '加重');
  assert.strictEqual(mid.nextStage, '3×8');
});

check('T3 原版：未达阈值保持原重（不自动减轻），达到阈值加重', function () {
  var db = GZ.defaults(false), s = slotOf(db, 'A1_4');
  var low = ev(s, { stage: '3×15+', weight: 20, fail: 0 }, { v: 14 });
  assert.strictEqual(low.judgment, '保持');
  assert.strictEqual(low.nextWeight, 20);
  var mid = ev(s, { stage: '3×15+', weight: 20, fail: 0 }, { v: 18 });
  assert.strictEqual(mid.judgment, '保持');
  assert.strictEqual(mid.nextWeight, 20);
  var up = ev(s, { stage: '3×15+', weight: 20, fail: 0 }, { v: 25 });
  assert.strictEqual(up.judgment, '加重');
  assert.strictEqual(up.nextWeight, 22.5);
  var bw = ev(slotOf(db, 'A1_4'), { stage: '3×15+', weight: 0, fail: 0 }, { v: 30 });
  assert.notStrictEqual(bw.judgment, '建议负重');
  var curl = db.days[1].slots.filter(function (x) { return x.name === '面拉'; })[0];
  assert.ok(curl);
});

check('回放只记本轮首次完成的 3×10，未完成起步重与重置起点都不污染 last3x10', function () {
  var db = GZ.defaults(false);
  var steps = ['完成', '未完成', '完成', '完成', '未完成', '完成', '未完成'];
  db.records = steps.map(function (v, i) {
    return { id: 't' + i, date: '2026-02-' + String(i + 1).padStart(2, '0'), day: 'B2', createdAt: i + 1,
      entries: { B2_2: { v: v }, B2_1: { v: 3 }, B2_3: { v: '完成' }, B2_4: { v: 20 }, B2_5: { v: 20 } } };
  });
  var rp = GZ.replay(GZ.normalize(db));
  var st = rp.states.B2_2;
  assert.strictEqual(st.stage, '3×10');
  assert.strictEqual(st.weight, 50);
  assert.strictEqual(st.last3x10, 0);
  var last = rp.sessions[rp.sessions.length - 1].items.filter(function (it) { return it.slotId === 'B2_2'; })[0];
  assert.strictEqual(last.judgment, '重置');
  assert.strictEqual(last.nextWeight, 50);

  // 哑铃 T2：首周 3×10 @ 22.5 直接失败 → 3×8 @ 22.5 完成 → 3×8 @ 25 失败 → 3×6 @ 25 完成 → 3×6 @ 27.5 失败
  // 全程未完成过 3×10，不得把 22.5 当成已完成基准推到 25；应按 80% 向下取哑铃档重置为 20 kg
  var db2 = GZ.normalize(GZ.defaults(false));
  slotOf(db2, 'A2_2').init = { type: 'fixed', value: 22.5 };
  var a2Steps = ['未完成', '完成', '未完成', '完成', '未完成'];
  db2.records = a2Steps.map(function (v, i) {
    return { id: 'a2_' + i, date: '2026-03-' + String(i + 1).padStart(2, '0'), day: 'A2', createdAt: i + 1,
      entries: { A2_1: { v: 3 }, A2_2: { v: v }, A2_3: { v: '完成' }, A2_4: { v: 20 }, A2_5: { v: 20 } } };
  });
  var rp2 = GZ.replay(db2);
  assert.strictEqual(rp2.states.A2_2.stage, '3×10');
  assert.strictEqual(rp2.states.A2_2.weight, 20);
  assert.strictEqual(rp2.states.A2_2.last3x10, 0);

  // 哑铃 T2：多次完成 3×10（20 → 22.5 → 25）后退阶并在 3×6 @ 30 失败 → 保留首次完成的 20 kg 为基准，+1 档重置到 22.5 kg
  var db3 = GZ.normalize(GZ.defaults(false));
  slotOf(db3, 'B1_2').init = { type: 'fixed', value: 20 };
  var b1Steps = ['完成', '完成', '完成', '未完成', '完成', '未完成', '未完成'];
  db3.records = b1Steps.map(function (v, i) {
    return { id: 'b1_' + i, date: '2026-04-' + String(i + 1).padStart(2, '0'), day: 'B1', createdAt: i + 1,
      entries: { B1_1: { v: 3 }, B1_2: { v: v }, B1_3: { v: '完成' }, B1_4: { v: 20 }, B1_5: { v: 20 } } };
  });
  var rp3 = GZ.replay(db3);
  assert.strictEqual(rp3.sessions[2].items.filter(function (it) { return it.slotId === 'B1_2'; })[0].nextLast3x10, 20);
  assert.strictEqual(rp3.states.B1_2.stage, '3×10');
  assert.strictEqual(rp3.states.B1_2.weight, 22.5);
  assert.strictEqual(rp3.states.B1_2.last3x10, 0);
});

check('去除 8 周自动轮换：满 8 周进入第 9 周仍按原版 GZCLP 延续原动作与阶段（含旧档案 autoRotate=true）', function () {
  var db = GZ.normalize(GZ.defaults(false));
  assert.strictEqual(db.params.autoRotate, false);
  db.records = [];
  var seq = 1;
  for (var w = 1; w <= 8; w++) {
    var dStr = '2026-03-' + String(w).padStart(2, '0');
    db.records.push({ id: 'rot_a1_' + w, date: dStr, day: 'A1', createdAt: seq++,
      entries: { A1_1: { v: 4 }, A1_2: { v: '完成' }, A1_3: { v: '完成' }, A1_4: { v: 16 }, A1_5: { v: 16 } } });
    db.records.push({ id: 'rot_b1_' + w, date: dStr, day: 'B1', createdAt: seq++,
      entries: { B1_1: { v: 4 }, B1_2: { v: '完成' }, B1_3: { v: '完成' }, B1_4: { v: 16 }, B1_5: { v: 16 } } });
    db.records.push({ id: 'rot_a2_' + w, date: dStr, day: 'A2', createdAt: seq++,
      entries: { A2_1: { v: 4 }, A2_2: { v: '完成' }, A2_3: { v: w === 1 ? '未完成' : '完成' }, A2_4: { v: 16 }, A2_5: { v: 16 } } });
    db.records.push({ id: 'rot_b2_' + w, date: dStr, day: 'B2', createdAt: seq++,
      entries: { B2_1: { v: 4 }, B2_2: { v: '完成' }, B2_3: { v: '完成' }, B2_4: { v: 16 }, B2_5: { v: 16 } } });
  }
  var rp = GZ.replay(db);
  assert.strictEqual(rp.states.A2_3.stage, '3×8');
  var w8Weight = rp.states.A2_3.weight;
  var firstA2 = rp.sessions.filter(function (x) { return x.rec.day === 'A2'; })[0];
  assert.ok(w8Weight > firstA2.items.filter(function (it) { return it.slotId === 'A2_3'; })[0].weight);
  var s = slotOf(db, 'A2_3');
  assert.strictEqual(GZ.rotationOn(db.params, s), false);
  var ef = GZ.effectiveSlot(db, s, 9, rp.hist);
  var st = GZ.startState(s, rp.states.A2_3, ef, 9, GZ.progressionOf(db, s));
  assert.strictEqual(ef.slot.name, '坐姿划船');
  assert.strictEqual(ef.resetNow, false);
  assert.ok(!ef.auto);
  assert.strictEqual(st.stage, '3×8');
  assert.strictEqual(st.weight, w8Weight);

  // 旧档案即使保存了 autoRotate: true，也不会在第 9 周触发自动轮换或重置阶段
  db.params.autoRotate = true;
  assert.strictEqual(GZ.rotationOn(db.params, s), false);
  var rpLegacy = GZ.replay(db);
  var efLegacy = GZ.effectiveSlot(db, s, 9, rpLegacy.hist);
  var stLegacy = GZ.startState(s, rpLegacy.states.A2_3, efLegacy, 9, GZ.progressionOf(db, s));
  assert.strictEqual(efLegacy.slot.name, '坐姿划船');
  assert.strictEqual(efLegacy.resetNow, false);
  assert.strictEqual(stLegacy.stage, '3×8');
  assert.strictEqual(stLegacy.weight, w8Weight);

  // 第 9 周（连续计周，无第 1 轮/第 2 轮）所有训练日的 T1/T2/T3 都保持原动作、无自动轮换标记
  ['A1', 'B1', 'A2', 'B2'].forEach(function (dayId) {
    var vm9 = GZ.buildTrain(db, { day: dayId });
    assert.strictEqual(vm9.week, 9);
    assert.strictEqual(vm9.continuous, true);
    assert.strictEqual(vm9.cycle, 1);
    assert.strictEqual(vm9.weekInCycle, 9);
    assert.strictEqual(vm9.weekText, '第 9 周');
    vm9.items.forEach(function (it) {
      assert.strictEqual(it.autoNew, false, it.slotId + ' should not auto-rotate at week 9');
      assert.strictEqual(it.name, slotOf(db, it.slotId).name, it.slotId + ' should keep original exercise at week 9');
    });
  });
  var plan9 = GZ.buildPlan(db);
  assert.strictEqual(plan9.continuous, true);
  assert.strictEqual(plan9.cycleText, '第 9–16 周');
  assert.strictEqual(plan9.rows[0].week, 9);
  assert.strictEqual(plan9.canPrev, true);
  assert.strictEqual(plan9.canNext, false);
  assert.strictEqual(plan9.next.weekText, '第 9 周');
  assert.strictEqual(GZ.isDeloadWeek(6, db.params), true);
  assert.strictEqual(GZ.isDeloadWeek(12, db.params), true);
  assert.strictEqual(GZ.isDeloadWeek(14, db.params), false);

  // 首周空白 GZCLP 计划页不展示第 1 轮/第 2 轮切换，也不展示未来轮次预览
  var freshDb = GZ.normalize(GZ.defaults(false));
  var plan1 = GZ.buildPlan(freshDb);
  assert.strictEqual(plan1.continuous, true);
  assert.strictEqual(plan1.cycleText, '第 1–8 周');
  assert.strictEqual(plan1.maxCycle, 1);
  assert.strictEqual(plan1.canPrev, false);
  assert.strictEqual(plan1.canNext, false);
  assert.strictEqual(plan1.weekDone, 0);
  assert.strictEqual(plan1.weekPlanned, 4);

  // 新 5/3/1 展示波浪内的四轮；旧档保留原来的四周一轮。
  var w531Db = GZ.normalize(GZ.defaults(false));
  var waveDef = GZ.templateDef(w531Db, '531');
  GZ.startProgram(w531Db, waveDef);
  var w531Plan = GZ.buildPlan(w531Db);
  assert.strictEqual(w531Plan.continuous, false);
  assert.strictEqual(w531Plan.cycleText, '第 1–4 轮');
  assert.deepStrictEqual(w531Plan.rows.map(row => row.week), [1, 2, 3, 4]);
  assert.strictEqual(w531Plan.canNext, true);
  delete waveDef.trainingModel;
  waveDef.params.totalWeeks = 16;
  GZ.startProgram(w531Db, waveDef);
  assert.strictEqual(GZ.buildPlan(w531Db).cycleText, '第 1 轮');
  assert.strictEqual(GZ.buildPlan(w531Db).canNext, true);

  var a2vm9 = GZ.buildTrain(db, { day: 'A2' });
  var a23 = a2vm9.items.filter(function (it) { return it.slotId === 'A2_3'; })[0];
  assert.strictEqual(a23.name, '坐姿划船');
  assert.strictEqual(a23.stage, '3×8');
  assert.strictEqual(a23.weight, w8Weight);

  // 手动永久换动作后，跨到第 9 周仍保持手动所选动作，不被自动覆盖
  GZ.swapSlot(db, 'A2', 'A2_4', '过头绳索臂屈伸', 20);
  var s4 = slotOf(db, 'A2_4');
  var ef4 = GZ.effectiveSlot(db, s4, 9, GZ.replay(db).hist);
  assert.strictEqual(ef4.slot.name, '过头绳索臂屈伸');
  assert.ok(!ef4.auto);
});

check('四天都有背部拉动，16 个 T2/T3 不重复，候选池和槽位一致且跨轮不自动轮换', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var aux = [], pulls = { A1: 0, B1: 0, A2: 0, B2: 0 }, squatT2 = 0, hingeT2 = 0;
  db.days.forEach(function (d) {
    d.slots.forEach(function (s) {
      var lb = GZ.libFindIn(db, s.name);
      assert.ok(lb, s.name);
      if (s.role !== 'main') aux.push(s.name);
      if (lb.part === '上肢·水平拉' || lb.part === '上肢·垂直拉') pulls[d.id] += 1;
      if (s.role === 'assist' && lb.part === '下肢·蹲') squatT2 += 1;
      if (s.role === 'assist' && lb.part === '下肢·髋铰链') hingeT2 += 1;
      if (s.role !== 'main') {
        var pool = GZ.ROTATION[s.id];
        assert.ok(pool, 'missing rotation ' + s.id);
        assert.strictEqual(pool.pool[0], s.name, s.id + ' pool should start at ' + s.name);
      }
    });
  });
  assert.strictEqual(new Set(aux).size, 16);
  assert.deepStrictEqual(pulls, { A1: 1, B1: 1, A2: 1, B2: 1 });
  assert.strictEqual(squatT2, 1);
  assert.strictEqual(hingeT2, 1);
  assert.strictEqual(slotOf(db, 'A1_2').name, '罗马尼亚硬拉');
  assert.strictEqual(slotOf(db, 'A1_2').init.type, 'model');
  assert.strictEqual(GZ.initWeight(slotOf(db, 'A1_2'), db.params), GZ.modelWeight(db.params, GZ.libFindIn(db, '罗马尼亚硬拉'), 'assist').weight);
  assert.strictEqual(GZ.initWeight(slotOf(db, 'A1_2'), db.params), 50);
  assert.strictEqual(slotOf(db, 'A1_2').step, 't2l');
  assert.strictEqual(slotOf(db, 'B1_2').name, '上斜哑铃卧推');
  assert.strictEqual(slotOf(db, 'B1_2').init.type, 'model');
  assert.strictEqual(slotOf(db, 'A2_2').name, '坐姿哑铃推肩');
  assert.strictEqual(slotOf(db, 'A2_3').name, '坐姿划船');
  assert.strictEqual(slotOf(db, 'B2_2').name, '前蹲');
  assert.strictEqual(slotOf(db, 'B2_2').init.type, 'model');
  assert.strictEqual(slotOf(db, 'B2_2').step, 't2l');
  assert.strictEqual(slotOf(db, 'B2_3').name, '单臂哑铃划船');
  assert.strictEqual(slotOf(db, 'B2_3').init.type, 'model');
  assert.strictEqual(GZ.initWeight(slotOf(db, 'B2_3'), db.params), 16);
  assert.strictEqual(slotOf(db, 'B2_3').step, 't2u');
  ['A1', 'B1', 'A2', 'B2'].forEach(function (id) {
    var day = db.days.filter(function (d) { return d.id === id; })[0];
    var t1 = day.slots[0], t2 = day.slots[1];
    var p1 = GZ.libFindIn(db, t1.name).part, p2 = GZ.libFindIn(db, t2.name).part;
    assert.notStrictEqual(p1, p2, id + ' stacks ' + p1);
  });
  var plan1 = GZ.planCycles(db, 1).actual[1];
  for (var c = 1; c <= 3; c++) {
    var plan = GZ.planCycles(db, c).actual[c], seen = {};
    Object.keys(plan).forEach(function (id) {
      assert.ok(!seen[plan[id]], 'cycle ' + c + ' repeats ' + plan[id]);
      assert.strictEqual(plan[id], plan1[id], 'cycle ' + c + ' should not auto-rotate ' + id);
      seen[plan[id]] = 1;
    });
  }
  var info = GZ.slotInfo(db, 'A1', 'A1_2');
  assert.strictEqual(info.rotTier, false);
  assert.strictEqual(info.autoRotate, false);
  assert.strictEqual(info.nextName, '');
  assert.strictEqual(GZ.templateDef(db, 'gzclp').params.autoRotate, false);
});

check('旧模板升级：没练过直接换；练过则从下次训练起换', function () {
  var fresh = GZ.defaults(false);
  fresh.daysVersion = 4;
  var s = slotOf(fresh, 'A2_3');
  s.name = '箱式深蹲'; s.equip = '杠铃'; s.step = 't2l'; s.init = { type: 'pct', base: 'squat', pct: 0.65 };
  GZ.normalize(fresh);
  assert.strictEqual(fresh.daysVersion, 8);
  assert.strictEqual(slotOf(fresh, 'A2_3').name, '坐姿划船');

  var used = GZ.defaults(false);
  used.daysVersion = 4;
  var u = slotOf(used, 'A2_3');
  u.name = '箱式深蹲'; u.equip = '杠铃'; u.step = 't2l'; u.init = { type: 'pct', base: 'squat', pct: 0.65 };
  used.records = [{ id: 'old', date: '2026-10-01', day: 'A2', createdAt: 1, entries: { A2_1: { v: 5 } } }];
  GZ.normalize(used);
  assert.strictEqual(slotOf(used, 'A2_3').name, '箱式深蹲');
  assert.strictEqual(slotOf(used, 'A2_3').changes[0].fromWeek, 2);
  assert.strictEqual(slotOf(used, 'A2_3').changes[0].name, '坐姿划船');
});

function putSlot(db, id, fields) {
  var s = slotOf(db, id);
  Object.keys(fields).forEach(function (k) {
    if (fields[k] === undefined) delete s[k];
    else s[k] = fields[k];
  });
  return s;
}
function sess(id, date, day, entries) {
  return { id: id, date: date, day: day, createdAt: Date.parse(date), entries: entries };
}

check('模板 changes 不再挡住升级，两周历史照旧，第 3 周按统一编排', function () {
  var db = GZ.defaults(false);
  db.daysVersion = 5;
  db.cfgAt = 1000;
  db.params.oneRM.bench = 80;
  db.params.adaptive = true;
  putSlot(db, 'A1_1', { init: { type: 'fixed', value: 62.5 } });
  putSlot(db, 'A1_2', { name: '前蹲', equip: '杠铃', tier: 'T2', step: 't2l', init: { type: 'fixed', value: 37.5 }, lift: null });
  putSlot(db, 'A1_3', { name: '上斜卧推', equip: '杠铃', tier: 'T2', step: 't2u', init: { type: 'pct', base: 'bench', pct: 0.55 },
    changes: [{ fromWeek: 3, name: '高位下拉', equip: '器械', weight: 50, tier: 'T2', step: 't2u' }] });
  putSlot(db, 'A1_4', { name: '高位下拉', equip: '器械', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 30 }, roundProg: true,
    changes: [{ fromWeek: 3, name: '坐姿腿屈伸', equip: '器械', weight: 25, tier: 'T3', step: 't3l' }] });
  putSlot(db, 'A1_5', { name: '俯卧腿弯举', equip: '器械', tier: 'T3', step: 't3l', init: { type: 'fixed', value: 10 }, roundProg: false });
  putSlot(db, 'B1_1', { init: { type: 'fixed', value: 30 } });
  putSlot(db, 'B1_2', { name: '坐姿哑铃推肩', equip: '哑铃', tier: 'T2', step: 't2u', init: { type: 'fixed', value: 22.5 } });
  putSlot(db, 'B1_3', { name: '罗马尼亚硬拉', equip: '杠铃', tier: 'T2', step: 't2l', init: { type: 'pct', base: 'deadlift', pct: 0.6 },
    changes: [{ fromWeek: 2, name: '引体向上', equip: '自重', weight: 0, tier: 'T2', step: 't2u' }] });
  putSlot(db, 'B1_4', { name: '引体向上', equip: '自重', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 0 }, roundProg: true,
    changes: [{ fromWeek: 2, name: '面拉', equip: '器械', weight: 15, tier: 'T3', step: 't3u' }] });
  putSlot(db, 'B1_5', { name: '哑铃侧平举', equip: '哑铃', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 8 }, roundProg: true });
  putSlot(db, 'A2_1', { init: { type: 'fixed', value: 62.5 } });
  putSlot(db, 'A2_2', { name: '窄距卧推', equip: '杠铃', tier: 'T2', step: 't2u', init: { type: 'fixed', value: 40 } });
  putSlot(db, 'A2_3', { name: '杠铃深蹲', equip: '杠铃', tier: 'T2', step: 't2l', init: { type: 'pct', base: 'squat', pct: 0.7 },
    changes: [{ fromWeek: 2, name: '箱式深蹲', equip: '杠铃', weight: 40 }] });
  putSlot(db, 'A2_4', { name: '杠铃弯举', equip: '杠铃', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 20 }, roundProg: true });
  putSlot(db, 'A2_5', { name: '绳索三头屈伸', equip: '器械', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 10 }, roundProg: true });
  putSlot(db, 'B2_1', { init: { type: 'fixed', value: 87.5 } });
  putSlot(db, 'B2_2', { name: '潘德雷划船', equip: '杠铃', tier: 'T2', step: 't2u', init: { type: 'fixed', value: 50 }, lift: null });
  putSlot(db, 'B2_3', { name: '坐姿划船', equip: '器械', tier: 'T2', step: 't2u', init: { type: 'fixed', value: 35 },
    changes: [{ fromWeek: 2, name: '罗马尼亚硬拉', equip: '杠铃', weight: 60, tier: 'T2', step: 't2l' }] });
  putSlot(db, 'B2_4', { name: '面拉', equip: '器械', tier: 'T3', step: 't3u', init: { type: 'fixed', value: 15 }, roundProg: true,
    changes: [{ fromWeek: 2, name: '坐姿腿弯举', equip: '器械', weight: 25, tier: 'T3', step: 't3l' }] });
  putSlot(db, 'B2_5', { init: { type: 'fixed', value: 8 } });
  db.records = [
    sess('a1w1', '2026-10-13', 'A1', { A1_1: { v: 3 }, A1_2: { v: '完成' }, A1_3: { v: '完成' } }),
    sess('b1w1', '2026-10-14', 'B1', { B1_1: { v: 3 }, B1_2: { v: '未完成' }, B1_3: { v: '完成' }, B1_5: { v: '完成', w: 35, ex: '上斜哑铃卧推' } }),
    sess('a2w1', '2026-10-15', 'A2', { A2_1: { v: 3 }, A2_2: { v: '完成' }, A2_3: { v: '完成' } }),
    sess('b2w1', '2026-10-16', 'B2', { B2_1: { v: 3 }, B2_2: { v: '完成' }, B2_3: { v: '完成' }, B2_5: { v: 25 } }),
    sess('a1w2', '2026-10-20', 'A1', { A1_1: { v: 3 }, A1_2: { v: '完成' }, A1_3: { v: '完成' } }),
    sess('b1w2', '2026-10-21', 'B1', { B1_1: { v: 3 }, B1_2: { v: '未完成' }, B1_3: { v: '完成' }, B1_4: { v: 25 } }),
    sess('a2w2', '2026-10-22', 'A2', { A2_1: { v: 3 }, A2_2: { v: '完成' }, A2_3: { v: '完成' } }),
    sess('b2w2', '2026-10-23', 'B2', { B2_1: { v: 3 }, B2_2: { v: '完成' }, B2_3: { v: '完成' }, B2_5: { v: 18 } })
  ];
  var before = GZ.replay(db).sessions.map(function (s) {
    return s.week + ' ' + s.rec.day + ' ' + s.items.map(function (it) { return it.name; }).join('/');
  });
  var pausedDays = JSON.parse(JSON.stringify(db.days));
  var otherDays = [{ id: 'X', name: '保持不动', slots: [{ id: 'X1', name: '跑步机匀速', tier: 'C' }] }];
  db.programs = [
    { id: 'p-gzclp-1', template: 'gzclp-8w', name: 'GZCLP', progression: 'gzclp', status: 'active', snap: null },
    { id: 'paused-gz', template: 'gzclp-8w', name: '暂停', progression: 'gzclp', status: 'paused', snap: { days: pausedDays, daysVersion: 5, params: {} } },
    { id: 'other', template: 'ppl', name: '其他', progression: 'dual', status: 'paused', snap: { days: otherDays, daysVersion: 1, params: {} } }
  ];
  db.activeProgramId = 'p-gzclp-1';
  GZ.normalize(db);
  assert.strictEqual(db.daysVersion, 8);
  assert.ok(db.cfgAt > 1000);
  var after = GZ.replay(db).sessions.filter(function (s) { return s.week <= 2; }).map(function (s) {
    return s.week + ' ' + s.rec.day + ' ' + s.items.map(function (it) { return it.name; }).join('/');
  });
  assert.deepStrictEqual(after, before);
  assert.strictEqual(slotOf(db, 'A2_3').name, '杠铃深蹲');
  assert.strictEqual(slotOf(db, 'A2_3').step, 't2l');
  assert.strictEqual(slotOf(db, 'A2_3').changes[0].name, '箱式深蹲');
  assert.strictEqual(slotOf(db, 'A2_3').changes[0].fromWeek, 2);
  assert.strictEqual(slotOf(db, 'A2_3').changes[1].name, '坐姿划船');
  assert.strictEqual(slotOf(db, 'A2_3').changes[1].fromWeek, 3);
  assert.strictEqual(slotOf(db, 'A2_3').changes[1].weight, 35);
  assert.strictEqual(slotOf(db, 'A2_3').changes[1].tpl, true);
  assert.strictEqual(slotOf(db, 'A1_2').name, '前蹲');
  assert.strictEqual(slotOf(db, 'A1_2').changes[0].name, '罗马尼亚硬拉');
  assert.strictEqual(slotOf(db, 'A1_2').changes[0].weight, 65);
  assert.strictEqual(slotOf(db, 'B2_2').name, '潘德雷划船');
  assert.strictEqual(slotOf(db, 'B2_2').changes[0].name, '前蹲');
  assert.strictEqual(slotOf(db, 'B2_2').changes[0].weight, 47.5);
  assert.strictEqual(slotOf(db, 'B2_3').name, '坐姿划船');
  assert.strictEqual(slotOf(db, 'B2_3').changes.filter(function (c) { return c.fromWeek === 2; })[0].name, '罗马尼亚硬拉');
  assert.strictEqual(slotOf(db, 'B2_3').changes.filter(function (c) { return c.fromWeek === 3; })[0].name, '单臂哑铃划船');
  assert.notStrictEqual(slotOf(db, 'B2_3').changes.filter(function (c) { return c.fromWeek === 3; })[0].weight, 35);
  var expect = {
    A1: [['杠铃深蹲', 72.5], ['罗马尼亚硬拉', 65], ['高位下拉', 50], ['坐姿腿屈伸', 25], ['哑铃侧平举', 6]],
    B1: [['站姿实力推', 35], ['上斜哑铃卧推', 16], ['引体向上', 0], ['绳索夹胸', 5], ['面拉', 17.5]],
    A2: [['平板卧推', 67.5], ['坐姿哑铃推肩', 22.5], ['坐姿划船', 35], ['绳索三头屈伸', 10], ['杠铃弯举', 15]],
    B2: [['传统硬拉', 97.5], ['前蹲', 47.5], ['单臂哑铃划船', 18], ['坐姿腿弯举', 25], ['哑铃弯举', 9]]
  };
  var plan = GZ.buildPlan(db);
  Object.keys(expect).forEach(function (day) {
    var train = GZ.buildTrain(db, { day: day }).items.map(function (it) { return [it.name, it.weight]; });
    assert.deepStrictEqual(train, expect[day], day + ' train ' + JSON.stringify(train));
    var ov = plan.overview.filter(function (d) { return d.day === day; })[0].slots.map(function (s) { return [s.name, s.weight]; });
    var ovExp = expect[day].map(function (x) { return [x[0], String(x[1])]; });
    assert.deepStrictEqual(ov, ovExp, day + ' plan ' + JSON.stringify(ov));
  });
  var paused = db.programs.filter(function (p) { return p.id === 'paused-gz'; })[0];
  assert.strictEqual(paused.snap.daysVersion, 8);
  var pausedA2 = null;
  paused.snap.days.forEach(function (d) { d.slots.forEach(function (s) { if (s.id === 'A2_3') pausedA2 = s; }); });
  assert.strictEqual(pausedA2.name, '坐姿划船');
  var other = db.programs.filter(function (p) { return p.id === 'other'; })[0];
  assert.strictEqual(other.snap.daysVersion, 1);
  assert.strictEqual(other.snap.days[0].name, '保持不动');
  var keep = slotOf(db, 'A2_3').changes.length;
  db.daysVersion = 5;
  GZ.normalize(db);
  assert.strictEqual(slotOf(db, 'A2_3').changes.length, keep);
  assert.strictEqual(GZ.buildTrain(db, { day: 'A2' }).items[2].name, '坐姿划船');
});

check('升级后的 daysVersion 会被认成新配置，同步不能把它和旧文件看成同一份', function () {
  var old = GZ.defaults(false);
  old.daysVersion = 5;
  old.cfgAt = 50;
  var rawRemote = JSON.parse(JSON.stringify(old));
  var remoteVer = rawRemote.daysVersion;
  var remote = GZ.normalize(rawRemote);
  var rawLocal = JSON.parse(JSON.stringify(old));
  var localVer = rawLocal.daysVersion;
  var local = GZ.normalize(rawLocal);
  assert.notStrictEqual(remoteVer, remote.daysVersion);
  assert.notStrictEqual(localVer, local.daysVersion);
  assert.strictEqual(remote.daysVersion, 8);
  assert.ok(remote.cfgAt > 50 && local.cfgAt > 50);
  var merged = GZ.mergeDb(local, remote);
  assert.strictEqual(merged.daysVersion, 8);
  assert.strictEqual(slotOf(merged, 'B2_2').name, '前蹲');
});

check('一次性替换的重量不会变成新模板槽位的起点', function () {
  var db = GZ.defaults(false);
  db.daysVersion = 6;
  function rename(id, name, init, step) {
    var s = slotOf(db, id), lb = GZ.libFindIn(db, name);
    s.name = name; s.equip = lb.equip; s.init = init; s.step = step; delete s.changes;
  }
  rename('A1_2', '前蹲', { type: 'pct', base: 'squat', pct: 0.6 }, 't2l');
  rename('A1_5', '俯卧腿弯举', { type: 'pct', base: 'squat', pct: 0.3 }, 't3l');
  rename('B1_2', '坐姿哑铃推肩', { type: 'pct', base: 'ohp', pct: 0.6 }, 't2u');
  rename('B1_4', '面拉', { type: 'fixed', value: 15 }, 't3u');
  rename('B1_5', '哑铃侧平举', { type: 'fixed', value: 8 }, 't3u');
  rename('A2_2', '窄距卧推', { type: 'pct', base: 'bench', pct: 0.65 }, 't2u');
  rename('A2_4', '杠铃弯举', { type: 'fixed', value: 20 }, 't3u');
  rename('A2_5', '绳索三头屈伸', { type: 'pct', base: 'bench', pct: 0.25 }, 't3u');
  rename('B2_2', '罗马尼亚硬拉', { type: 'pct', base: 'deadlift', pct: 0.6 }, 't2l');
  rename('B2_3', '潘德雷划船', { type: 'pct', base: 'deadlift', pct: 0.55 }, 't2u');
  db.records = [{ id: 'rmvaj5j6l5hq3', date: '2026-10-16', day: 'B2', deload: false, createdAt: 4,
    entries: { B2_1: { v: 11 }, B2_2: { v: '完成' }, B2_3: { v: '完成', w: 35, ex: '上斜哑铃卧推' }, B2_4: { v: 25 }, B2_5: { v: 25, w: 6 } } }];
  GZ.normalize(db);
  var fresh = GZ.buildTrain(GZ.defaults(false), { day: 'B1' }).items.filter(function (it) { return it.slotId === 'B1_2'; })[0];
  var incline = GZ.buildTrain(db, { day: 'B1' }).items.filter(function (it) { return it.slotId === 'B1_2'; })[0];
  var row = slotOf(db, 'B2_3').changes.filter(function (c) { return c.fromWeek === 2; })[0];
  assert.strictEqual(incline.name, '上斜哑铃卧推');
  assert.strictEqual(incline.weight, fresh.weight);
  assert.strictEqual(fresh.weight, 14);
  assert.notStrictEqual(incline.weight, 35);
  assert.strictEqual(row.name, '单臂哑铃划船');
  assert.strictEqual(row.weight, 16);
  assert.notStrictEqual(row.weight, 35);
  var fly = GZ.buildTrain(db, { day: 'B1' }).items.filter(function (it) { return it.slotId === 'B1_4'; })[0];
  assert.strictEqual(fly.name, '绳索夹胸');
  assert.strictEqual(fly.weight, 5);
  assert.strictEqual(GZ.buildTrain(db, { day: 'A1' }).items.filter(function (it) { return it.slotId === 'A1_2'; })[0].name, '罗马尼亚硬拉');
});

check('手动更换不因模板升级被盖掉', function () {
  var db = GZ.defaults(false);
  db.daysVersion = 5;
  var s = slotOf(db, 'A1_2');
  s.changes = [{ fromWeek: 2, name: '泽奇深蹲', equip: '杠铃', weight: 40 }];
  db.records = [sess('a1', '2026-10-13', 'A1', { A1_1: { v: 5 } }), sess('a1b', '2026-10-20', 'A1', { A1_1: { v: 5 } })];
  GZ.normalize(db);
  var ef = GZ.effectiveSlot(db, slotOf(db, 'A1_2'), 3, null);
  assert.strictEqual(ef.slot.name, '泽奇深蹲');
  assert.ok(!(slotOf(db, 'A1_2').changes || []).some(function (c) { return c.tpl && c.name === '前蹲'; }));
});

check('哑铃容量按单只 ×2，高脚杯不翻倍；自重看当次体重；T2 没填次数不计容量', function () {
  var db = GZ.defaults(false);
  var incline = ev(slotOf(db, 'B1_2'), { stage: '3×10', weight: 20, fail: 0, last3x10: 20 }, { v: '完成' });
  assert.strictEqual(incline.volume, 1200);
  assert.strictEqual(incline.loadFactor, 2);
  var row = ev(slotOf(db, 'B2_3'), { stage: '3×10', weight: 20, fail: 0, last3x10: 20 }, { v: '完成' });
  assert.strictEqual(row.volume, 1200);
  assert.strictEqual(row.loadFactor, 2);
  var goblet = ev({ id: 'x', role: 'assist', name: '高脚杯深蹲', equip: '哑铃', step: 't2l' }, { stage: '3×10', weight: 24, fail: 0, last3x10: 24 }, { v: '完成' });
  assert.strictEqual(goblet.volume, 720);
  assert.strictEqual(goblet.loadFactor, 1);
  var bar = ev(slotOf(db, 'A1_2'), { stage: '3×10', weight: 40, fail: 0, last3x10: 40 }, { v: '完成' });
  assert.strictEqual(bar.volume, 1200);
  var miss = ev(slotOf(db, 'A1_2'), { stage: '3×10', weight: 40, fail: 0, last3x10: 40 }, { v: '未完成' });
  assert.strictEqual(miss.volume, 0);
  assert.strictEqual(miss.actualReps, null);
  var some = ev(slotOf(db, 'A1_2'), { stage: '3×10', weight: 40, fail: 0, last3x10: 40 }, { v: '未完成', reps: 22 });
  assert.strictEqual(some.volume, 880);
  db.records = [{ id: 'bw1', date: '2026-10-01', day: 'B1', bw: 75, createdAt: 1, entries: { B1_1: { v: 3 }, B1_3: { v: '完成' } } }];
  var withBw = GZ.replay(GZ.normalize(db)).sessions[0].items.filter(function (it) { return it.slotId === 'B1_3'; })[0];
  assert.strictEqual(withBw.name, '引体向上');
  assert.strictEqual(withBw.volume, 2250);
  assert.strictEqual(withBw.bodyweightUsed, true);
  var bwLine = GZ.logView(GZ.replay(db).sessions[0], db.params).items.filter(function (it) { return it.slotId === 'B1_3'; })[0];
  assert.ok(bwLine.detail.indexOf('自重') === 0, bwLine.detail);
  assert.ok(bwLine.detail.indexOf('0 ×') < 0, bwLine.detail);
  assert.ok(bwLine.detail.indexOf('容量 2250 kg') >= 0, bwLine.detail);
  assert.ok(bwLine.next.indexOf('0 kg') < 0, bwLine.next);
  var sideDb = GZ.defaults(false);
  sideDb.records = [{ id: 'db1', date: '2026-10-02', day: 'B2', createdAt: 1, entries: { B2_1: { v: 3 }, B2_3: { v: '完成', w: 20 } } }];
  var side = GZ.logView(GZ.replay(GZ.normalize(sideDb)).sessions[0], sideDb.params).items.filter(function (it) { return it.slotId === 'B2_3'; })[0];
  assert.strictEqual(side.name, '单臂哑铃划船');
  assert.ok(side.detail.indexOf('kg 单只') >= 0 && side.detail.indexOf('两侧') >= 0, side.detail);
  assert.ok(side.detail.indexOf('容量 1200 kg') >= 0, side.detail);
  assert.ok(side.next.indexOf('kg 单只') >= 0, side.next);
  db.records[0].bw = null;
  var noBw = GZ.replay(GZ.normalize(db)).sessions[0].items.filter(function (it) { return it.slotId === 'B1_3'; })[0];
  assert.strictEqual(noBw.volume, 0);
  assert.notStrictEqual(noBw.bodyweightUsed, true);
});

check('第 1 周样例按当时的动作回放，不把旧重量写成新槽位的手动重量', function () {
  var seeded = GZ.normalize(GZ.defaults(true));
  var fresh = GZ.normalize(GZ.defaults(false));
  // 这些槽位在第 1 周样例里练的是另一个动作。下次重量必须仍是新模板的起点。
  ['A1_2', 'A1_3', 'A1_4', 'A1_5', 'B1_2', 'B1_3', 'B1_4', 'B1_5', 'A2_2', 'A2_3', 'A2_4', 'A2_5', 'B2_2', 'B2_3', 'B2_4'].forEach(function (id) {
    function pick(db) {
      var day = id.split('_')[0];
      return GZ.buildTrain(db, { day: day }).items.filter(function (it) { return it.slotId === id; })[0];
    }
    var got = pick(seeded), base = pick(fresh);
    assert.strictEqual(got.name, base.name, id);
    assert.strictEqual(got.weight, base.weight, id + ' ' + got.weight + ' vs ' + base.weight);
  });
  var curl = GZ.buildTrain(seeded, { day: 'B2' }).items.filter(function (it) { return it.slotId === 'B2_5'; })[0];
  assert.strictEqual(curl.name, '哑铃弯举');
  assert.notStrictEqual(curl.weight, 6);
  var logs = GZ.buildReview(seeded).logs;
  var a1 = logs.filter(function (l) { return l.id === 'xls_A1_w1'; })[0];
  assert.strictEqual(a1.weekText, '第 1 周');
  assert.ok(a1.weekText.indexOf('次') < 0);
  assert.strictEqual(a1.items[1].name, '泽奇深蹲');
  assert.ok(a1.items[1].context.indexOf('前蹲') >= 0);
  assert.ok(a1.items[1].context.indexOf('替换') >= 0);
  assert.notStrictEqual(a1.items[1].name, '罗马尼亚硬拉');
  assert.strictEqual(a1.items[3].name, '高位下拉');
  assert.ok(a1.items[3].detail.indexOf('50 kg') >= 0);
  assert.ok(a1.items[3].detail.indexOf('3×15+') >= 0);
  assert.ok(a1.items[3].detail.indexOf('末组 15 次') >= 0);
  assert.ok(a1.items[3].context.indexOf('手动') >= 0);
  assert.notStrictEqual(a1.items[3].name, '坐姿腿屈伸');
  assert.strictEqual(a1.items[0].detail.indexOf(' × '), -1);
  var b1 = logs.filter(function (l) { return l.id === 'xls_B1_w1'; })[0];
  assert.strictEqual(b1.items[2].name, '罗马尼亚硬拉');
  assert.ok(b1.items[2].detail.indexOf('自重') < 0);
  var pull = logs.filter(function (l) { return l.id === 'xls_B1_w1'; })[0].items[3];
  assert.strictEqual(pull.name, '俯身划船');
  assert.ok(pull.context.indexOf('引体向上') >= 0);
  var dbBw = GZ.normalize(GZ.defaults(true));
  dbBw.records.forEach(function (r) { if (r.id === 'xls_B1_w1') r.bw = 70; });
  var bwPull = GZ.buildReview(dbBw).logs.filter(function (l) { return l.id === 'xls_B1_w1'; })[0];
  assert.ok(bwPull.items.some(function (it) { return it.detail.indexOf('kg 单只') >= 0 && it.detail.indexOf('双手') >= 0; }));
});

check('规则文案和训练提示跟引擎一致', function () {
  var text = JSON.stringify(GZ.PROGRESSION_RULES.gzclp);
  assert.ok(text.indexOf('总次数 ≥ 15') >= 0);
  assert.ok(text.indexOf('留在当前组次') >= 0);
  assert.ok(text.indexOf('重量保持不变') >= 0);
  assert.ok(text.indexOf('减轻一档') < 0);
  assert.ok(text.indexOf('连续 2 次') < 0);
  assert.ok(text.indexOf('表格公式') < 0);
  assert.ok(text.indexOf('严格按表格') < 0);
  assert.ok(GZ.ruleModeNote(P()).indexOf('85%') >= 0);
  assert.ok(GZ.ruleModeNote(P()).indexOf('Excel') < 0);
  assert.ok(GZ.ruleModeNote(P({ ruleMode: 'excel' })).indexOf('Excel') < 0);
  var db = GZ.normalize(GZ.defaults(false));
  var card = GZ.buildTrain(db, { day: 'A1' }).items.filter(function (it) { return it.slotId === 'A1_1'; })[0];
  assert.ok(card.amrapHint.indexOf('总次数 ≥15') >= 0);
  assert.ok(card.amrapHint.indexOf('降阶') >= 0);
  var t3 = GZ.buildTrain(db, { day: 'A1' }).items.filter(function (it) { return it.slotId === 'A1_5'; })[0];
  assert.ok(t3.amrapHint.indexOf('不足保持') >= 0);
  assert.ok(t3.amrapHint.indexOf('减轻') < 0);
  var pull = GZ.buildTrain(db, { day: 'B1' }).items.filter(function (it) { return it.slotId === 'B1_3'; })[0];
  assert.ok(pull.amrapHint.indexOf('负重') >= 0);
});

check('零记录动作仍返回同一份趋势详情', function () {
  var Insight = require('../source/utils/insight.js');
  var db = GZ.normalize(GZ.defaults(true));
  var squat = Insight.detail(db, '杠铃深蹲');
  assert.ok(squat && squat.n > 0);
  assert.ok(squat.bestWeight && squat.series.labels.length === squat.n);
  assert.strictEqual(squat.sessions.length, squat.n);
  assert.strictEqual(GZ.exerciseDetail, Insight.detail);
  var row = Insight.detail(db, '单臂哑铃划船');
  assert.ok(row);
  assert.strictEqual(row.n, 0);
  assert.strictEqual(row.bestE1rm, null);
  assert.strictEqual(row.bestWeight, null);
  assert.strictEqual(row.bestVolume, null);
  assert.strictEqual(row.delta, null);
  assert.strictEqual(row.slope, null);
  assert.strictEqual(row.r2, null);
  assert.deepStrictEqual(row.sessions, []);
  assert.deepStrictEqual(row.labels, []);
  assert.deepStrictEqual(row.weights, []);
  assert.deepStrictEqual(row.e1rms, []);
  assert.deepStrictEqual(row.volumes, []);
  assert.ok(row.roles.indexOf('assist') >= 0);
  assert.strictEqual(row.bw, false);
  assert.strictEqual(row.isCardio, false);
  assert.ok(row.series.byRole.assist);
  assert.strictEqual(Insight.detail(db, ''), null);
  assert.strictEqual(GZ.exerciseDetail(db, '单臂哑铃划船').n, 0);
});

check('个人基线：瀑布、回写、播种、旧客户端合并', function () {
  var db = GZ.normalize(GZ.defaults(false));
  assert.deepStrictEqual(db.exerciseBaselines, {});
  var model = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: false });
  assert.strictEqual(model.source, 'model');
  assert.strictEqual(model.sourceLabel, '公式');
  var cardio = GZ.recommendWeight(db, '跑步机坡走', 'accessory');
  assert.strictEqual(cardio.source, 'cardio');
  var bw = GZ.recommendWeight(db, '引体向上', 'assist');
  assert.strictEqual(bw.source, 'bodyweight');
  assert.ok(GZ.setBaseline(db, '引体向上', 10).error);
  assert.ok(GZ.setBaseline(db, '跑步机坡走', 10).error);

  GZ.setBaseline(db, '平板卧推', 82.5, { source: 'manual', date: '2026-10-01' });
  var base = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: false });
  assert.strictEqual(base.source, 'baseline');
  assert.strictEqual(base.sourceLabel, '个人基线');
  assert.strictEqual(base.weight, 82.5);

  GZ.saveRecord(db, { date: '2026-10-20', day: 'A2', entries: { A2_1: { v: 5, w: 70 } } });
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastWeight, 70);
  assert.strictEqual(db.exerciseBaselines['平板卧推'].source, 'trained');
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastRole, 'main');
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastDate, '2026-10-20');
  var last = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: true });
  assert.strictEqual(last.source, 'last');
  assert.strictEqual(last.sourceLabel, '上次');
  assert.strictEqual(last.weight, 70);
  var seeded = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: false });
  assert.strictEqual(seeded.source, 'baseline');
  assert.strictEqual(seeded.weight, 70);

  GZ.saveRecord(db, { date: '2026-10-02', day: 'A2', entries: { A2_1: { v: 3, w: 40 } } });
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastWeight, 70);
  GZ.saveRecord(db, { date: '2026-11-01', day: 'A2', deload: true, entries: { A2_1: { v: 5, w: 90 } } });
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastWeight, 70);
  GZ.saveRecord(db, { date: '2026-11-02', day: 'A2', entries: { A2_5: { v: 12, skip: true, w: 30 } } });
  assert.ok(!db.exerciseBaselines['杠铃弯举']);
  GZ.saveRecord(db, { date: '2026-11-02', day: 'B1', entries: { B1_3: { v: 8 } } });
  assert.ok(!db.exerciseBaselines['引体向上']);

  // 已训练回写的四大项峰值（source=trained）与 GZCLP e1RM 均不覆盖新计划第 1 周，严格按共享 1RM 底座 × 周期公式起步；
  // 手动录入的辅助器械基线（source=manual）在新计划辅助槽位正常播种并标「个人基线」。
  GZ.setBaseline(db, '高位下拉', 55, { source: 'manual', date: '2026-10-21' });
  var phul = GZ.templateDef(db, 'phul');
  var bench = null, latSlot = null;
  phul.days.forEach(function (d) { d.slots.forEach(function (s) {
    if (s.name === '平板卧推') bench = s;
    if (s.name === '高位下拉') latSlot = s;
  }); });
  assert.ok(bench && latSlot);
  assert.strictEqual(bench.init.value, 50); // 纯底座 70 × 70% = 49 -> 50，不受 GZCLP 训练记录反推影响
  assert.strictEqual(latSlot.init.value, 55);
  GZ.startProgram(db, phul);
  var latCard = GZ.buildTrain(db).items.filter(function (it) { return it.name === '高位下拉'; })[0];
  assert.ok(latCard);
  assert.strictEqual(latCard.weight, 55);
  assert.strictEqual(latCard.recSourceLabel, '个人基线');

  db.exerciseBaselines['卷腹'] = { lastWeight: 20, lastTier: 'T3', equip: '自重', source: 'trained', lastDate: '2026-10-01', updatedAt: 1 };
  db = GZ.normalize(db);
  assert.ok(!db.exerciseBaselines['卷腹']);
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastWeight, 70);

  var old = JSON.parse(JSON.stringify(db));
  delete old.exerciseBaselines;
  old.cfgAt = (db.cfgAt || 0) + 10;
  old.params.bodyWeight = 71;
  var merged = GZ.mergeDb(db, old);
  assert.strictEqual(merged.exerciseBaselines['平板卧推'].lastWeight, 70);
  assert.strictEqual(merged.params.bodyWeight, 71);
  assert.ok(GZ.cfgPart(db).indexOf('平板卧推') >= 0);
});

check('个人基线不改 GZCLP 模型周；新计划主项按周期公式计算，不直接照搬上套计划峰值重量', function () {
  var db = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(db, { date: '2026-10-20', day: 'A2', entries: { A2_1: { v: 5, w: 60 } } });
  assert.strictEqual(db.exerciseBaselines['平板卧推'].lastWeight, 60);
  GZ.setBaseline(db, '平板卧推', 82.5, { source: 'manual', date: '2026-10-21' });
  var last = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: true });
  assert.strictEqual(last.source, 'last');
  assert.strictEqual(last.weight, 60);
  var seeded = GZ.recommendWeight(db, '平板卧推', 'main', { preferLast: false });
  assert.strictEqual(seeded.source, 'baseline');
  assert.strictEqual(seeded.weight, 82.5);
  var benchNow = GZ.buildTrain(db, { day: 'A2' }).items.filter(function (it) { return it.name === '平板卧推'; })[0];
  assert.notStrictEqual(benchNow.weight, 82.5);

  GZ.setBaseline(db, '罗马尼亚硬拉', 90, { source: 'manual', date: '2026-10-21' });
  GZ.setBaseline(db, '哑铃侧平举', 12, { source: 'manual', date: '2026-10-21' });
  var gz = GZ.templateDef(db, 'gzclp');
  gz.days.forEach(function (d) {
    d.slots.forEach(function (s) {
      if (s.role === 'main') {
        assert.strictEqual(s.init.type, 'pct', s.id);
        return;
      }
      assert.strictEqual(s.init.type, 'model', s.id);
      assert.strictEqual(GZ.initWeight(s, db.params), GZ.modelWeight(db.params, GZ.libFindIn(db, s.name), s.role).weight, s.name);
    });
  });
  var rdl = GZ.buildTrain(db, { day: 'A1' }).items.filter(function (it) { return it.name === '罗马尼亚硬拉'; })[0];
  var rdlModel = GZ.modelWeight(db.params, GZ.libFindIn(db, '罗马尼亚硬拉'), 'assist').weight;
  assert.strictEqual(rdl.weight, rdlModel);
  assert.notStrictEqual(rdl.weight, 90);
  assert.strictEqual(rdl.recSourceLabel, '');

  // 主项平板卧推即使有基线，新计划 PHUL 仍按 1RM × 70% 周期公式起步，不直接照搬 82.5；
  // 未录入手动基线的辅助动作走公式；手动录入的辅助器械基线（高位下拉=55）在辅助槽位优先沿用。
  var phul = GZ.templateDef(db, 'phul');
  var bench = null, incline = null;
  phul.days.forEach(function (d) { d.slots.forEach(function (s) {
    if (s.name === '平板卧推' && s.role === 'main') bench = s;
    if (s.name === '上斜哑铃卧推') incline = s;
  }); });
  assert.strictEqual(bench.init.value, 50); // 70 * 70% = 49 -> 50，不误用 82.5
  assert.strictEqual(incline.init.value, GZ.modelWeight(db.params, GZ.libFindIn(db, '上斜哑铃卧推'), 'assist', null, GZ.repRangePct(incline.scheme.repMin, incline.scheme.repMax)).weight);

  GZ.setBaseline(db, '站姿实力推', 40, { source: 'manual', date: '2026-10-21' });
  GZ.setBaseline(db, '高位下拉', 55, { source: 'manual', date: '2026-10-21' });
  var five = GZ.templateDef(db, '531');
  var ohp = five.days[0].slots[0];
  var lat = five.days[0].slots.filter(function (s) { return s.name === '高位下拉'; })[0];
  assert.strictEqual(ohp.name, '站姿实力推');
  assert.strictEqual(ohp.init.value, 25);
  assert.notStrictEqual(ohp.init.value, 40);
  assert.strictEqual(lat.init.value, 55);

  // 真实 7 周 GZCLP 回归：练到第 7 周深蹲 80 kg 后，预览所有新计划第 1 周均严格按共享底座 1RM × 各计划周期公式算，绝不被 80 kg 或 GZCLP e1RM 劫持
  var db7 = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(db7, { date: '2026-10-25', day: 'A1', entries: { A1_1: { v: 4, w: 80 }, A1_2: { v: '完成', w: 65 }, A1_3: { v: '完成', w: 50 } } });
  assert.strictEqual(db7.exerciseBaselines['杠铃深蹲'].lastWeight, 80);
  assert.strictEqual(db7.exerciseBaselines['杠铃深蹲'].source, 'trained');
  assert.strictEqual(db7.exerciseBaselines['高位下拉'].lastWeight, 50);
  assert.strictEqual(db7.exerciseBaselines['高位下拉'].source, 'trained');
  var pvSl = GZ.templatePreview(db7, 'sl5x5');
  var pvF5 = GZ.templatePreview(db7, 'fierce5');
  var pvSc = GZ.templatePreview(db7, 'strongcurves');
  assert.strictEqual(pvSl.days[0].slots[0].weight, '40 kg 总重'); // 底座 80 × 50% = 40 kg
  assert.strictEqual(pvF5.days[0].slots[0].weight, '47.5 kg 总重'); // 底座 80 × 60% = 48 -> 47.5 kg
  assert.strictEqual(pvSc.days[0].slots[2].name, '箱式深蹲');
  assert.strictEqual(pvSc.days[0].slots[2].weight, '45 kg 总重');
  assert.strictEqual(pvSc.days[1].slots[0].weight, '自重');
  assert.strictEqual(pvF5.days[1].slots[3].weight, '35 kg'); // 高位下拉 trained=50 不覆盖新周期第 1 周 35kg
});

check('多计划完全剥离 GZCLP 与共享 1RM 底座：切计划保留 1RM、GZCLP 记录不反推其他计划、非 GZCLP 换动作走通用底座换算', function () {
  // 1) BASE_KEYS 包含 oneRM；任何计划的 planKeysFor 均不再私有化 oneRM
  assert.ok(GZ.BASE_KEYS.indexOf('oneRM') >= 0);
  ['gzclp', 'w531', 'linear', 'dual', 'cardio'].forEach(function (prog) {
    assert.strictEqual(GZ.planKeysFor(prog).indexOf('oneRM'), -1, prog + ' 不应把 oneRM 放进计划私有参数');
  });

  // 2) 切换计划时，用户共享的 1RM 底座保持不变（即使旧存档暂停快照曾留过旧 oneRM）
  var db = GZ.normalize(GZ.defaults(false));
  db.params.oneRM.squat = 100;
  var f5 = GZ.startProgram(db, GZ.templateDef(db, 'fierce5'));
  assert.strictEqual(db.params.oneRM.squat, 100);
  assert.strictEqual(db.days[0].slots[0].init.value, 60); // 100 × 60% = 60 kg
  // 模拟旧存档暂停 GZCLP 里曾存过过期 oneRM=75
  db.programs[0].snap.params.oneRM = { bench: 60, squat: 75, deadlift: 90, ohp: 25 };
  db.params.oneRM.squat = 110;
  GZ.switchProgram(db, db.programs[0].id);
  assert.strictEqual(db.params.oneRM.squat, 110); // 切回旧计划绝不倒退底座 1RM
  GZ.switchProgram(db, f5.id);
  assert.strictEqual(db.params.oneRM.squat, 110);
  // 已开始的 Fierce 5 冻结起步重量不受改 1RM 影响，未开始的计划按最新底座 110 实时换算
  assert.strictEqual(GZ.buildTrain(db).items[0].weight, 60);
  assert.strictEqual(GZ.templatePreview(db, 'sl5x5').days[0].slots[0].weight, '55 kg 总重'); // 110 × 50%
  assert.strictEqual(GZ.templatePreview(db, '531').days[3].slots[0].weight, 'TM 97.5 kg'); // floor(110 × 0.9, 2.5) = 97.5

  // 3) GZCLP 高次 AMRAP 记录绝不偷改/覆盖共享 1RM 底座去推导其他计划
  var db2 = GZ.normalize(GZ.defaults(false));
  db2.params.oneRM.squat = 80;
  GZ.saveRecord(db2, { date: '2026-10-25', day: 'A1', entries: { A1_1: { v: 10, w: 80 } } }); // e1RM=106.7
  assert.strictEqual(GZ.baseOneRM(db2, 'squat'), 80);
  assert.strictEqual(GZ.templatePreview(db2, 'sl5x5').days[0].slots[0].weight, '40 kg 总重');
  assert.strictEqual(GZ.templatePreview(db2, 'fierce5').days[0].slots[0].weight, '47.5 kg 总重');
  assert.strictEqual(GZ.templatePreview(db2, 'phul').days[1].slots[0].weight, '55 kg 总重'); // 80 × 70% = 56 -> 55 kg
  assert.strictEqual(GZ.templatePreview(db2, '531').days[3].slots[0].weight, 'TM 70 kg'); // floor(80 × 0.9, 2.5) = 70 kg

  // 4) 非 GZCLP 计划内换动作走 weightFromBase(slotTargetPct)，不走 GZCLP GZCLP_ROLE_PCT(76.5%) 或 GZCLP e1rm
  var phulDb = GZ.normalize(GZ.defaults(false));
  phulDb.params.oneRM.squat = 100;
  GZ.startProgram(phulDb, GZ.templateDef(phulDb, 'phul'));
  var sqSlot = phulDb.days[1].slots[0]; // 4x3-5 (70%)
  var swapRec = GZ.recommendWeight(phulDb, '前蹲', sqSlot.role, { preferLast: false, baselineMode: 'none', slot: sqSlot, e1rm: { squat: 150 } });
  var expectedFront = GZ.weightFromBase(phulDb.params, GZ.libFindIn(phulDb, '前蹲'), 0.70).weight;
  assert.strictEqual(swapRec.weight, expectedFront); // 100 × 0.82 × 0.70 = 57.4 -> 57.5，忽略 GZCLP e1rm=150 与 TIER_PCT=76.5%
  assert.strictEqual(expectedFront, 57.5);
});

check('进行中的训练：空白草稿不算已填写', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var blank = GZ.packOpenSession({ day: 'A1', draft: GZ.blankDraft(db, 'A1'), drafts: {}, date: GZ.today(), bw: '', note: '' });
  assert.strictEqual(GZ.sessionTouched(blank), false);
  assert.strictEqual(GZ.applyOpenSession({}, blank), false);
});

check('进行中的训练：次数、体重、备注、非今天的日期都会保留', function () {
  var t = { day: 'A1', draft: { A1_1: { v: 5, done: 1 } }, drafts: {}, date: GZ.today(), bw: '', note: '' };
  var snap = GZ.packOpenSession(t);
  assert.strictEqual(GZ.sessionTouched(snap), true);
  var back = {};
  assert.strictEqual(GZ.applyOpenSession(back, snap), true);
  assert.strictEqual(back.day, 'A1');
  assert.strictEqual(back.draft.A1_1.v, 5);
  assert.strictEqual(back.draft.A1_1.done, 1);
  assert.notStrictEqual(back.draft, t.draft);
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession({ day: 'A1', draft: { A1_1: { v: 0, done: 0 } }, date: GZ.today() })), true);
  assert.strictEqual(GZ.sessionTouched({ bw: '70', date: GZ.today(), drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ note: '睡得少', date: GZ.today(), drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ date: '2000-01-01', drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ recordId: 'abc', date: GZ.today(), drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ deload: true, date: GZ.today(), drafts: {} }), true);
});

check('进行中的训练：本机和备份里留较新的一份', function () {
  var older = { day: 'A1', drafts: { A1: { A1_1: { v: 3, done: 0 } } }, date: GZ.today(), savedAt: 10 };
  var newer = { day: 'B1', drafts: { B1: { B1_1: { v: 8, done: 0 } } }, date: GZ.today(), savedAt: 20 };
  assert.strictEqual(GZ.pickOpenSession(older, newer).day, 'B1');
  assert.strictEqual(GZ.pickOpenSession(newer, null).day, 'B1');
  assert.strictEqual(GZ.pickOpenSession(null, { date: GZ.today(), drafts: {} }), null);
});

check('启动不把空档案写到已有数据上', function () {
  var full = GZ.normalize(GZ.defaults(false));
  full.records = [{ id: 'r1', date: '2026-10-01', day: 'A1', entries: {}, createdAt: 50, updatedAt: 50 }];
  var empty = GZ.normalize(GZ.defaults(false));
  assert.ok(GZ.dbStamp(full) > GZ.dbStamp(empty));
  assert.strictEqual(GZ.pickStoredDb(empty, full), full);
  assert.strictEqual(GZ.pickStoredDb(full, empty), full);
  var missing = GZ.storageDecision('missing', null, null);
  assert.strictEqual(missing.writeDefault, true);
  assert.strictEqual(missing.db, null);
  var wiped = GZ.storageDecision('missing', null, full);
  assert.strictEqual(wiped.writeDefault, false);
  assert.strictEqual(wiped.writeBack, true);
  assert.strictEqual(wiped.db, full);
  var unreadable = GZ.storageDecision('error', null, full);
  assert.strictEqual(unreadable.writeDefault, false);
  assert.strictEqual(unreadable.writeBack, true);
  var corruptOnly = GZ.storageDecision('corrupt', null, null);
  assert.strictEqual(corruptOnly.writeDefault, false);
  assert.strictEqual(corruptOnly.db, null);
  var keepLocal = GZ.storageDecision('ok', full, empty);
  assert.strictEqual(keepLocal.writeBack, false);
  assert.strictEqual(keepLocal.db, full);
  GZ.deleteRecord(full, 'r1');
  var afterDelete = GZ.storageDecision('ok', full, { params: empty.params, days: empty.days, records: [{ id: 'r1', createdAt: 50, updatedAt: 50 }] });
  assert.strictEqual(afterDelete.db, full);
  assert.strictEqual(afterDelete.writeBack, false);
});

check('计划模板：动作都在库里，起始重量走推荐模型', function () {
  var db = GZ.normalize(GZ.defaults(false));
  GZ.templateCatalog().forEach(function (c) {
    var def = GZ.templateDef(db, c.id);
    assert.ok(def && def.days && def.days.length, c.id);
    def.days.forEach(function (d) {
      var names = {};
      d.slots.forEach(function (s) {
        var key = s.name + ':' + (s.prog || s.role);
        assert.ok(!names[key], c.id + ' ' + d.id + ' repeats ' + s.name);
        names[key] = 1;
        var lb = GZ.libFindIn(db, s.name);
        assert.ok(lb, c.id + ' missing ' + s.name);
        if (s.prog === 'cardio' || s.prog === 'fixed') return;
        if (lb.equip === '自重' || lb.equip === '有氧' || !(lb.ratio > 0) || (s.scheme && s.scheme.chinUp)) {
          assert.strictEqual(Number(s.init && s.init.value) || 0, 0, s.name);
          return;
        }
        assert.ok(s.init && s.init.type === 'fixed' ? s.init.value > 0 : s.init.type === 'pct' || s.init.type === 'model', c.id + ' ' + s.name);
        if (s.init.type === 'fixed') assert.ok(s.init.value > 0, c.id + ' ' + s.name + ' ' + s.init.value);
      });
    });
  });
  var gz = GZ.templateDef(db, 'gzclp');
  gz.days.forEach(function (d) {
    d.slots.forEach(function (s) {
      if (s.role === 'main') {
        assert.strictEqual(s.init.type, 'pct');
        assert.strictEqual(s.init.pct, 0.85);
      } else {
        assert.strictEqual(s.init.type, 'model', s.id);
        assert.strictEqual(GZ.initWeight(s, db.params), GZ.modelWeight(db.params, GZ.libFindIn(db, s.name), s.role).weight);
      }
    });
  });
  var phul = GZ.templateDef(db, 'phul');
  var incDb = null, rdl = null, calf = null;
  phul.days.forEach(function (d) { d.slots.forEach(function (s) {
    if (s.name === '上斜哑铃卧推') incDb = s;
    if (s.name === '罗马尼亚硬拉') rdl = s;
    if (s.name === '提踵') calf = s;
  }); });
  assert.ok(incDb && incDb.init.value > 0 && rdl && rdl.init.value > 0 && calf && calf.init.value > 0);
  var ppl = GZ.templateDef(db, 'ppl');
  assert.deepStrictEqual(ppl.days.map(function (d) { return d.id; }), ['LA', 'PA', 'GA', 'LB', 'PB', 'GB']);
  ppl.days.forEach(function (d) {
    if (d.name.indexOf('推') !== 0) return;
    assert.strictEqual(d.slots.filter(function (s) { return s.name === '哑铃侧平举'; }).length, 1, d.id);
  });
  var gbr = GZ.templateDef(db, 'gbr');
  var gbrSq = gbr.days[0].slots[0];
  assert.strictEqual(gbrSq.name, '杠铃深蹲');
  assert.strictEqual(gbrSq.scheme.repMin, 6);
  assert.strictEqual(gbrSq.scheme.repMax, 8);
  assert.strictEqual(gbrSq.scheme.blockTarget, GZ.modelWeight(db.params, GZ.libFindIn(db, '杠铃深蹲'), 'T1', null, GZ.repRangePct(6, 8)).weight);
  assert.strictEqual(gbrSq.init.value, 42.5); // 首轮按 50 kg 的 85% 起步
  assert.notStrictEqual(gbrSq.init.value, GZ.modelWeight(db.params, GZ.libFindIn(db, '杠铃深蹲'), 'T1').weight);
});

check('5/3/1：训练最大重量向下取整，工作组向上取整，两轮失败再 ×0.9', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var def = GZ.templateDef(db, '531');
  var ohp = def.days[0].slots[0], bbb = def.days[0].slots[1];
  assert.strictEqual(ohp.name, '站姿实力推');
  assert.strictEqual(ohp.init.value, 25);
  assert.notStrictEqual(ohp.init.value, 27.5);
  GZ.startProgram(db, def);
  var card = GZ.buildTrain(db, { day: 'F1' });
  var main = card.items[0], supp = card.items[1];
  assert.deepStrictEqual(main.loads.map(function (ld) { return [ld.pct, ld.reps, ld.weight, ld.amrap]; }), [
    [0.65, 5, 17.5, false], [0.75, 5, 20, false], [0.85, 5, 22.5, true]
  ]);
  assert.strictEqual(main.weight, 22.5);
  assert.strictEqual(supp.name, '站姿实力推');
  assert.strictEqual(supp.weight, 12.5);
  assert.strictEqual(supp.sets, 5);
  assert.strictEqual(card.items[0].dots[2].amrap, true);
  assert.strictEqual(card.items[0].dots[0].amrap, false);
  var wave = GZ.PROGRESSIONS.w531.evaluate;
  var slot = { id: 'F1M', role: 'main', name: '站姿实力推', equip: '杠铃', prog: 'w531', scheme: { step: 2.5, inc: 2.5 }, lift: 'ohp' };
  var held = wave(slot, { stage: '第4周', weight: 87.5, fail: 0, cycleMiss: 0 }, { v: 4 }, db.params, false, 4);
  assert.strictEqual(held.judgment, '保持');
  assert.strictEqual(held.nextWeight, 87.5);
  var reset = wave(slot, { stage: '第4周', weight: 87.5, fail: 1, cycleMiss: 0 }, { v: 4 }, db.params, false, 4);
  assert.strictEqual(reset.judgment, '重置');
  assert.strictEqual(reset.nextWeight, 77.5);
  assert.notStrictEqual(reset.nextWeight, 80);
  var up = wave(slot, { stage: '第4周', weight: 100, fail: 0, cycleMiss: 0 }, { v: 5 }, db.params, false, 4);
  assert.strictEqual(up.judgment, '加重');
  assert.strictEqual(up.nextWeight, 102.5);
  var week4 = wave(slot, { stage: '第4周', weight: 25, fail: 0, cycleMiss: 0 }, { v: 5 }, db.params, false, 4);
  assert.strictEqual(week4.loads[2].amrap, false);
  assert.strictEqual(week4.loads.map(function (ld) { return ld.weight; }).join(','), '10,12.5,15');
});

check('双重进阶：自重做满上限建议负重，不再显示加重', function () {
  var s = { id: 'x', role: 'assist', name: '引体向上', equip: '自重', prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 10, step: 0 } };
  var r = GZ.PROGRESSIONS.dual.evaluate(s, { stage: '6–10', weight: 0, fail: 0 }, { sets: [10, 10, 10] }, P(), false);
  assert.strictEqual(r.judgment, '建议负重');
  assert.strictEqual(r.nextWeight, 0);
  var mid = GZ.PROGRESSIONS.dual.evaluate(s, { stage: '6–10', weight: 0, fail: 0 }, { sets: [8, 8, 7] }, P(), false);
  assert.strictEqual(mid.judgment, '保持');
  var loaded = Object.assign({}, s, { name: '高位下拉', equip: '器械', scheme: { sets: 3, repMin: 8, repMax: 12, step: 2.5 } });
  var up = GZ.PROGRESSIONS.dual.evaluate(loaded, { stage: '8–12', weight: 40, fail: 0 }, { sets: [12, 12, 12] }, P(), false);
  assert.strictEqual(up.judgment, '加重');
  assert.strictEqual(up.nextWeight, 42.5);
});

check('没练过的出厂重量会换成模型，手改过的固定重量留着', function () {
  var db = GZ.defaults(false);
  db.daysVersion = 7;
  slotOf(db, 'A1_2').init = { type: 'pct', base: 'deadlift', pct: 0.6 };
  slotOf(db, 'A1_5').init = { type: 'fixed', value: 6 };
  slotOf(db, 'B1_5').init = { type: 'fixed', value: 15 };
  GZ.normalize(db);
  assert.strictEqual(db.daysVersion, 8);
  assert.strictEqual(slotOf(db, 'A1_2').init.type, 'model');
  assert.strictEqual(GZ.initWeight(slotOf(db, 'A1_2'), db.params), 50);
  assert.strictEqual(slotOf(db, 'A1_5').init.type, 'fixed');
  assert.strictEqual(slotOf(db, 'A1_5').init.value, 6);
  assert.strictEqual(slotOf(db, 'B1_5').init.type, 'model');
  var trained = GZ.defaults(false);
  trained.daysVersion = 7;
  slotOf(trained, 'A1_2').init = { type: 'pct', base: 'deadlift', pct: 0.6 };
  slotOf(trained, 'B1_5').init = { type: 'fixed', value: 15 };
  trained.records = [{ id: 'a1', date: '2026-10-13', day: 'A1', createdAt: 1, entries: { A1_1: { v: 3 }, A1_2: { v: '完成' } } }];
  GZ.normalize(trained);
  assert.strictEqual(slotOf(trained, 'A1_2').init.type, 'pct');
  assert.strictEqual(slotOf(trained, 'A1_2').init.pct, 0.6);
  assert.strictEqual(slotOf(trained, 'B1_5').init.type, 'model');
});

check('哑铃阶梯：10 kg 及以下保留细档，10–20 每 2 kg，20 kg 起每 2.5 kg', function () {
  function seq(fine, max) {
    return GZ.dumbbellWeights(fine, max).filter(function (w) { return w > 0 && w <= max + 1e-9; });
  }
  assert.deepStrictEqual(seq(1, 30), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22.5, 25, 27.5, 30]);
  assert.deepStrictEqual(seq(2, 30), [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22.5, 25, 27.5, 30]);
  assert.strictEqual(GZ.dumbbellFineInc('哑铃弯举', '哑铃'), 1);
  assert.strictEqual(GZ.dumbbellFineInc('坐姿哑铃推肩', '哑铃'), 2);
  assert.strictEqual(GZ.dumbbellFineInc('哑铃侧平举', '哑铃'), 1);
  assert.strictEqual(GZ.dumbbellFineInc('上斜哑铃卧推', '哑铃'), 2);
  function climb(name, from, dir) { return GZ.nudgeWeight(name, '哑铃', from, dir, GZ.dumbbellFineInc(name, '哑铃')); }
  assert.strictEqual(climb('哑铃弯举', 8, 1), 9);
  assert.strictEqual(climb('哑铃弯举', 9, 1), 10);
  assert.strictEqual(climb('哑铃弯举', 10, 1), 12);
  assert.strictEqual(climb('哑铃弯举', 10, -1), 9);
  assert.strictEqual(climb('哑铃弯举', 12, -1), 10);
  assert.strictEqual(climb('坐姿哑铃推肩', 8, 1), 10);
  assert.strictEqual(climb('坐姿哑铃推肩', 10, -1), 8);
  assert.strictEqual(climb('坐姿哑铃推肩', 18, 1), 20);
  assert.strictEqual(climb('坐姿哑铃推肩', 20, 1), 22.5);
  assert.strictEqual(climb('坐姿哑铃推肩', 20, -1), 18);
  assert.strictEqual(climb('坐姿哑铃推肩', 22.5, 1), 25);
  assert.strictEqual(climb('坐姿哑铃推肩', 25, -1), 22.5);
  assert.strictEqual(climb('哑铃弯举', 11, 1), 12);
  assert.strictEqual(climb('哑铃弯举', 11, -1), 10);
  assert.strictEqual(climb('坐姿哑铃推肩', 21, 1), 22.5);
  assert.strictEqual(climb('坐姿哑铃推肩', 23, -1), 22.5);
  assert.strictEqual(GZ.dumbbellSnap(24.7, 2, 'round'), 25);
  assert.strictEqual(GZ.dumbbellSnap(13, 2, 'round'), 14);
  assert.strictEqual(GZ.dumbbellSnap(5.25, 1, 'round'), 5);

  var db = GZ.defaults(false);
  var shoulder = slotOf(db, 'A2_2');
  assert.strictEqual(shoulder.name, '坐姿哑铃推肩');
  var up20 = ev(shoulder, { stage: '3×10', weight: 20, fail: 0, last3x10: 20 }, { v: '完成' });
  assert.strictEqual(up20.nextWeight, 22.5);
  var up18 = ev(shoulder, { stage: '3×10', weight: 18, fail: 0, last3x10: 18 }, { v: '完成' });
  assert.strictEqual(up18.nextWeight, 20);
  var up22 = ev(shoulder, { stage: '3×10', weight: 22.5, fail: 0, last3x10: 22.5 }, { v: '完成' });
  assert.strictEqual(up22.nextWeight, 25);
  var curl = slotOf(db, 'B2_5');
  assert.strictEqual(curl.name, '哑铃弯举');
  assert.strictEqual(ev(curl, { stage: '3×15+', weight: 9, fail: 0 }, { v: 25 }).nextWeight, 10);
  assert.strictEqual(ev(curl, { stage: '3×15+', weight: 10, fail: 0 }, { v: 25 }).nextWeight, 12);
  assert.strictEqual(ev(curl, { stage: '3×15+', weight: 8, fail: 0 }, { v: 25 }).nextWeight, 9);
  assert.strictEqual(ev(curl, { stage: '3×15+', weight: 22.5, fail: 0 }, { v: 10 }).nextWeight, 22.5);
  var row = { id: 'x', role: 'assist', name: '单臂哑铃划船', equip: '哑铃', prog: 'dual', scheme: { sets: 3, repMin: 8, repMax: 12, step: 2 } };
  var dualUp = GZ.PROGRESSIONS.dual.evaluate(row, { stage: '8–12', weight: 20, fail: 0 }, { sets: [12, 12, 12] });
  assert.strictEqual(dualUp.nextWeight, 22.5);
  var dualDown = GZ.PROGRESSIONS.dual.evaluate(row, { stage: '8–12', weight: 22.5, fail: 0 }, { sets: [6, 8, 8] });
  assert.strictEqual(dualDown.nextWeight, 20);
  var card = GZ.buildTrain(db, { day: 'A2' }).items.filter(function (it) { return it.slotId === 'A2_2'; })[0];
  var shown = GZ.nudgeWeight(card.name, card.equip, card.weight, 1, card.wStep);
  assert.strictEqual(card.wStep, Math.round((shown - card.weight) * 100) / 100);
  assert.ok(card.wStepText);
});

check('杠铃孤立按双侧配片：总重一档 2.5，加减和进阶都不留 0.625', function () {
  var names = ['杠铃弯举', 'EZ杆弯举', '仰卧臂屈伸'];
  var params = P();
  assert.strictEqual(params.steps.t3u, 1.25);
  assert.deepStrictEqual(GZ.EQUIP_RULE['杠铃'], { inc: 2.5, step: 2.5, incL: 2.5, stepL: 5 });
  names.forEach(function (name) {
    var row = GZ.LIB.filter(function (x) { return x.name === name; })[0];
    var slot = { name: name, equip: '杠铃', role: 'accessory', step: 't3u' };
    assert.strictEqual(row.inc, 2.5, name);
    assert.strictEqual(GZ.incOf(slot, params), 2.5, name);
    assert.strictEqual(GZ.stepOf(slot, params), 2.5, name);
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 20, 1, 1.25), 22.5, name + ' +');
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 20, -1, 1.25), 17.5, name + ' -');
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 21.25, 1, 2.5), 22.5, name + ' off +');
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 21.25, -1, 2.5), 20, name + ' off -');
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 21.3, 1, 2.5), 22.5, name + ' typed +');
    assert.strictEqual(GZ.nudgeWeight(name, '杠铃', 21.3, -1, 2.5), 20, name + ' typed -');
    [20, 22.5, 25, 27.5].forEach(function (w) {
      assert.ok(GZ.platesFor(w, params, '杠铃').indexOf('差') < 0, name + ' ' + w + ' ' + GZ.platesFor(w, params, '杠铃'));
    });
    assert.ok(GZ.platesFor(21.25, params, '杠铃').indexOf('差') >= 0, name);
    var up = ev(slot, { stage: '3×15+', weight: 20, fail: 0 }, { v: 25 });
    var hold = ev(slot, { stage: '3×15+', weight: 22.5, fail: 0 }, { v: 10 });
    var off = ev(slot, { stage: '3×15+', weight: 21.25, fail: 0 }, { v: 25 });
    assert.strictEqual(up.nextWeight, 22.5, name);
    assert.strictEqual(hold.judgment, '保持');
    assert.strictEqual(hold.nextWeight, 22.5, name);
    assert.strictEqual(off.nextWeight, 25, name);
    [up.nextWeight, hold.nextWeight, off.nextWeight].forEach(function (w) {
      assert.ok(GZ.platesFor(w, params, '杠铃').indexOf('差') < 0, name + ' prog ' + w);
    });
  });

  var cable = { name: '绳索侧平举', equip: '器械', role: 'accessory', step: 't3u' };
  assert.strictEqual(GZ.LIB.filter(function (x) { return x.name === '绳索侧平举'; })[0].inc, 1.25);
  assert.strictEqual(GZ.incOf(cable, params), 1.25);
  assert.strictEqual(GZ.stepOf(cable, params), 1.25);
  assert.strictEqual(GZ.nudgeWeight('绳索侧平举', '器械', 10, 1, 1.25), 11.25);
  assert.strictEqual(GZ.nudgeWeight('绳索侧平举', '器械', 10.4, 1, 1.25), 11.65);
  assert.strictEqual(GZ.nudgeWeight('负重引体向上', '负重', 10.3, 1, 1.25), 11.55);
  assert.strictEqual(GZ.nudgeWeight('平板卧推', '杠铃', 50, 1, 2.5), 52.5);
  assert.strictEqual(GZ.nudgeWeight('平板卧推', '杠铃', 50, -1, 2.5), 47.5);
  assert.strictEqual(GZ.nudgeWeight('平板卧推', '杠铃', 51.25, 1, 2.5), 52.5);
  assert.strictEqual(GZ.nudgeWeight('平板卧推', '杠铃', 51.25, -1, 2.5), 50);

  var db = GZ.defaults(false);
  var draft = GZ.blankDraft(db, 'A2');
  draft.A2_5.w = 21.25;
  var curl = GZ.buildTrain(db, { day: 'A2', draft: draft }).items.filter(function (it) { return it.slotId === 'A2_5'; })[0];
  assert.strictEqual(curl.name, '杠铃弯举');
  assert.strictEqual(curl.weight, 21.25);
  assert.strictEqual(curl.wStep, 2.5);
  assert.strictEqual(curl.wStepText, '2.5');
  assert.ok(curl.plates.indexOf('差') >= 0);
  assert.strictEqual(GZ.nudgeWeight(curl.name, curl.equip, curl.weight, 1, curl.wStep), 22.5);
  assert.strictEqual(GZ.nudgeWeight(curl.name, curl.equip, curl.weight, -1, curl.wStep), 20);
  var info = GZ.slotInfo(db, 'A2', 'A2_5');
  assert.strictEqual(info.wStep, 2.5);
  assert.strictEqual(info.wStepText, '2.5');
  assert.strictEqual(GZ.nudgeWeight(info.name, info.equip, 21.25, 1, info.wStep), 22.5);
  assert.strictEqual(GZ.nudgeWeight(info.name, info.equip, 21.25, -1, info.wStep), 20);
  var stepSlot = { name: '杠铃弯举', equip: '杠铃', role: 'accessory', step: 't3u' };
  assert.strictEqual('每次 +' + GZ.stepOf(stepSlot, db.params) + ' kg · 按 ' + GZ.incOf(stepSlot, db.params) + ' kg 档', '每次 +2.5 kg · 按 2.5 kg 档');

  var seen = 0;
  GZ.templateCatalog().forEach(function (cat) {
    GZ.templateDef(db, cat.id).days.forEach(function (d) {
      d.slots.forEach(function (s) {
        if (names.indexOf(s.name) < 0) return;
        seen++;
        if (s.scheme) assert.strictEqual(s.scheme.step, 2.5, cat.id + ' ' + s.id);
      });
    });
  });
  assert.strictEqual(seen, 7); // Fierce 5 三次 B 练也按双侧配片记录杠铃弯举
  function named(id, name) {
    var out = [];
    GZ.templateDef(db, id).days.forEach(function (d) {
      d.slots.forEach(function (s) { if (s.name === name) out.push(s); });
    });
    return out;
  }
  named('ppl', '面拉').forEach(function (s) { assert.strictEqual(s.scheme.step, 1.25); });
  named('fierce5', '面拉').forEach(function (s) {
    assert.strictEqual(s.scheme.step, 2.5);
    assert.strictEqual(s.scheme.weekly, true);
  });
  assert.ok(named('ppl', '面拉').length >= 1);
  assert.ok(named('fierce5', '面拉').length >= 1);

  var dual = { id: 'x', role: 'accessory', name: 'EZ杆弯举', equip: '杠铃', prog: 'dual', scheme: { sets: 3, repMin: 8, repMax: 12, step: 1.25 } };
  var dualUp = GZ.PROGRESSIONS.dual.evaluate(dual, { stage: '8–12', weight: 20, fail: 0 }, { sets: [12, 12, 12] });
  var dualDown = GZ.PROGRESSIONS.dual.evaluate(dual, { stage: '8–12', weight: 22.5, fail: 0 }, { sets: [6, 8, 8] });
  var dualOff = GZ.PROGRESSIONS.dual.evaluate(dual, { stage: '8–12', weight: 21.25, fail: 0 }, { sets: [12, 12, 12] });
  assert.strictEqual(dualUp.nextWeight, 22.5);
  assert.strictEqual(dualDown.nextWeight, 20);
  assert.strictEqual(dualOff.nextWeight, 25);
  var face = { id: 'f', role: 'accessory', name: '面拉', equip: '器械', prog: 'dual', scheme: { sets: 3, repMin: 12, repMax: 15, step: 1.25 } };
  var faceUp = GZ.PROGRESSIONS.dual.evaluate(face, { stage: '12–15', weight: 20, fail: 0 }, { sets: [15, 15, 15] });
  assert.strictEqual(faceUp.nextWeight, 21.25);

  var lin = { id: 'l', role: 'accessory', name: '仰卧臂屈伸', equip: '杠铃', prog: 'linear', scheme: { sets: 3, reps: 8, step: 1.25, inc: 1.25 } };
  var linUp = GZ.PROGRESSIONS.linear.evaluate(lin, { weight: 20, fail: 0 }, { v: 8 });
  var linCut = GZ.PROGRESSIONS.linear.evaluate(lin, { weight: 20, fail: 2 }, { v: 5 });
  assert.strictEqual(linUp.nextWeight, 22.5);
  assert.strictEqual(linCut.judgment, '减载');
  assert.strictEqual(linCut.nextWeight, 17.5);
  assert.ok(GZ.platesFor(linUp.nextWeight, params, '杠铃').indexOf('差') < 0);
});

check('复盘 recap：零记录、预警口径、多周进行中负荷趋势与非 GZCLP 文案隔离', function () {
  // 1) 零记录：结构完整、无无意义指标、保留小程序既有字段
  var empty = GZ.normalize(GZ.defaults(false));
  var rv0 = GZ.buildReview(empty);
  assert.strictEqual(rv0.recap.status.key, 'empty');
  assert.strictEqual(rv0.recap.metrics.length, 0);
  assert.strictEqual(rv0.recap.actions.length, 0);
  assert.strictEqual(rv0.recap.weekGroups.length, 0);
  assert.strictEqual(rv0.recap.hasWarn, false);
  assert.ok(Array.isArray(rv0.insights) && Array.isArray(rv0.liftTable) && Array.isArray(rv0.weeks) && Array.isArray(rv0.logs));

  // 2) 多周进行中 + 退阶预警：周预警、单次预警、hasWarn 口径一致；第 2 周进行中不误标“首周基准”
  var db = GZ.normalize(GZ.defaults(true));
  GZ.saveRecord(db, {
    id: 'w2_a1', date: '2026-10-20', day: 'A1', deload: false,
    entries: { A1_1: { v: 5 }, A1_2: { v: '完成' }, A1_3: { v: '未完成' }, A1_4: { v: 18 }, A1_5: { v: 18 } }
  });
  var rv = GZ.buildReview(db);
  assert.strictEqual(rv.recap.weekGroups.length, 2);
  assert.strictEqual(rv.recap.weekGroups[0].week, 2);
  assert.ok(rv.recap.weekGroups[0].warns >= 1, 'T2 退阶应计入周预警');
  assert.strictEqual(rv.recap.hasWarn, true);
  assert.strictEqual(rv.recap.weekGroups[0].logs[0].summary.type, 'warn');
  var loadM = rv.recap.metrics.find(function (m) { return m.label === (db.params.__rounds ? '本轮负荷' : '本周负荷'); });
  assert.ok(loadM && loadM.sub.indexOf('首周基准') < 0, '第 2 周进行中不得误标首周基准');
  // actions 剔除了累计 KPI 与 e1RM 回归复读
  rv.recap.actions.forEach(function (a) {
    assert.ok(!/^已完成 \d+\//.test(a.text), '不应复读总完成次数');
    assert.ok(a.text.indexOf('回归斜率') < 0, '不应复读 e1RM 回归斜率');
  });

  // 3) 非 GZCLP 计划（双重进阶 PPL）：不泄漏 T1/T2/T3 文案，减轻预警能进下步关注
  var db2 = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db2, GZ.templateDef(db2, 'ppl'));
  var d0 = db2.days[0], ents = {};
  d0.slots.forEach(function (s, idx) {
    if (s.prog === 'dual') {
      var min = (s.scheme && s.scheme.repMin) || 8;
      var max = (s.scheme && s.scheme.repMax) || 12;
      var sets = (s.scheme && s.scheme.sets) || 3;
      var arr = [];
      for (var k = 0; k < sets; k++) arr.push(idx === 0 ? max : min - 2);
      ents[s.id] = { sets: arr };
    } else if (s.prog === 'cardio') {
      ents[s.id] = { v: 20 };
    } else {
      ents[s.id] = { v: 5 };
    }
  });
  GZ.saveRecord(db2, { id: 'ppl_1', date: '2026-10-21', day: d0.id, deload: false, entries: ents });
  var rv2 = GZ.buildReview(db2);
  assert.strictEqual(rv2.recap.mainLabel, '主项');
  assert.strictEqual(rv2.recap.hasWarn, true);
  assert.ok(rv2.recap.actions.some(function (a) { return a.type === 'warn'; }), '非 GZCLP 减轻预警应进入下步关注');
  var allText = rv2.recap.status.text + ' ' + rv2.recap.actions.map(function (a) { return a.text; }).join(' ');
  assert.ok(!/\bT[123]\b/.test(allText), '非 GZCLP 复盘文案不得包含 T1/T2/T3');
});

check('重量全盘同步：计划矩阵、总览、详情预览、同计划同刺激跨日同步、边界与多计划隔离', function () {
  // 1) GZCLP 调重后：buildPlan 矩阵(next + 推演)、overview、slotInfo、templatePreview(live) 全部同步
  var db = GZ.normalize(GZ.defaults(false));
  var baseW = GZ.slotInfo(db, 'A1', 'A1_1').weight;
  var newW = baseW + 7.5;
  var r1 = GZ.adjustSlot(db, 'A1', 'A1_1', newW);
  assert.strictEqual(r1.changed, true);
  assert.strictEqual(r1.weight, newW);
  assert.strictEqual(r1.baseWeight, baseW);
  assert.strictEqual(r1.synced.length, 0, 'GZCLP T1 深蹲与 T2 深蹲不同刺激，不能互相覆盖');

  var pl = GZ.buildPlan(db);
  var w1A1 = pl.rows[0].cells.filter(function (c) { return c.day === 'A1'; })[0];
  var w2A1 = pl.rows[1].cells.filter(function (c) { return c.day === 'A1'; })[0];
  assert.strictEqual(w1A1.w, GZ.fmtW(newW), '计划矩阵下一次单元格应同步新重量');
  assert.strictEqual(w2A1.w, GZ.fmtW(newW + GZ.stepOf(db.days[0].slots[0], db.params)), '未来周推演应从调整后的新重量起算');

  var ovA1 = pl.overview.filter(function (o) { return o.day === 'A1'; })[0];
  var ovSq = ovA1.slots.filter(function (s) { return s.id === 'A1_1'; })[0];
  assert.strictEqual(ovSq.weight, GZ.fmtW(newW), '当前状态总览应同步新重量');
  assert.strictEqual(ovSq.adjusted, true);
  assert.strictEqual(ovSq.gain, '', '未练过的新手调整重量不应误显示训练涨幅');

  // B2 的 T2 深蹲不能被 T1 深蹲改重污染
  var b2Sq = GZ.slotInfo(db, 'B2', 'B2_2');
  assert.notStrictEqual(b2Sq.weight, newW, 'GZCLP T2 深蹲（3x10）不得被 T1 深蹲（5x3+）覆盖');

  // 计划详情预览(templatePreview)对进行中计划应反映真实调整重量
  var prevLive = GZ.templatePreview(db, 'gzclp');
  assert.strictEqual(prevLive.live, true);
  assert.strictEqual(prevLive.days[0].slots[0].weight, GZ.fmtW(newW) + ' kg 总重');

  // 调回默认重量或 clearSlotAdjust 应清理冗余 adjusts
  var rReset = GZ.adjustSlot(db, 'A1', 'A1_1', baseW);
  assert.strictEqual(rReset.cleared, true);
  assert.strictEqual((db.days[0].slots[0].adjusts || []).length, 0);
  assert.strictEqual(GZ.buildPlan(db).rows[0].cells[0].w, GZ.fmtW(baseW));

  GZ.adjustSlot(db, 'A1', 'A1_1', newW);
  var rClr = GZ.clearSlotAdjust(db, 'A1', 'A1_1');
  assert.strictEqual(rClr.cleared, true);
  assert.strictEqual(GZ.slotInfo(db, 'A1', 'A1_1').weight, baseW);

  // 减载周下 slotInfo 仍返回正常计划工作重量，不返回减载 50%
  var delDb = GZ.normalize(GZ.defaults(false));
  delDb.params.deloadEnabled = true;
  delDb.params.deloadEvery = 2;
  ['A1', 'B1', 'A2', 'B2'].forEach(function (dayId, idx) {
    var dObj = delDb.days.filter(function (x) { return x.id === dayId; })[0];
    var e = {};
    dObj.slots.forEach(function (s) { e[s.id] = s.role === 'assist' ? { v: '完成' } : { v: s.role === 'main' ? 5 : 18 }; });
    GZ.saveRecord(delDb, { id: 'r_d' + idx, date: '2026-10-0' + (idx + 1), day: dayId, deload: false, entries: e });
  });
  var delVm = GZ.buildTrain(delDb, { day: 'A1' });
  assert.strictEqual(delVm.deload, true);
  var delInfo = GZ.slotInfo(delDb, 'A1', 'A1_1');
  assert.ok(delInfo.weight > delVm.items[0].weight, '减载周打开槽位面板应显示正常计划重量而非减载重量');

  // 2) PPL 同计划同刺激跨日同步 vs 不同刺激隔离 vs 多计划隔离
  GZ.adjustSlot(db, 'A1', 'A1_1', newW); // 先在 GZCLP 留一个调整值
  var gzBefore = GZ.slotInfo(db, 'A1', 'A1_1').weight;
  GZ.startProgram(db, GZ.templateDef(db, 'ppl')); // GZCLP 暂停，PPL 激活

  // GA1 与 GB1 都是 杠铃深蹲 linear 3x5+（同动作+同进阶+同刺激），应同步
  var gaBase = GZ.slotInfo(db, 'GA', 'GA1').weight;
  var rPplSq = GZ.adjustSlot(db, 'GA', 'GA1', gaBase + 5);
  assert.strictEqual(rPplSq.synced.length, 1, 'PPL 腿A 深蹲应自动同步到腿B 同刺激深蹲');
  assert.strictEqual(rPplSq.synced[0].dayId, 'GB');
  assert.strictEqual(rPplSq.synced[0].slotId, 'GB1');
  assert.strictEqual(GZ.slotInfo(db, 'GB', 'GB1').weight, gaBase + 5);

  // PA1（平板卧推 linear 5x5+）与 PBL（平板卧推 dual 3x8-12）不同刺激，不得互相覆盖
  var pa1Base = GZ.slotInfo(db, 'PA', 'PA1').weight;
  var pblBefore = GZ.slotInfo(db, 'PB', 'PBL').weight;
  var rPplBench = GZ.adjustSlot(db, 'PA', 'PA1', pa1Base + 5);
  assert.strictEqual(rPplBench.synced.length, 0, 'PPL 推A 5x5+ 卧推不得同步到推B 3x8-12 卧推');
  assert.strictEqual(GZ.slotInfo(db, 'PB', 'PBL').weight, pblBefore);

  // PAA1 与 PBA1 都是 哑铃侧平举 dual 3x15-20（同刺激），应同步
  var paa1Base = GZ.slotInfo(db, 'PA', 'PAA1').weight;
  var rPplLat = GZ.adjustSlot(db, 'PA', 'PAA1', paa1Base + 2);
  assert.ok(rPplLat.synced.some(function (x) { return x.dayId === 'PB' && x.slotId === 'PBA1'; }), '推A/推B 同刺激哑铃侧平举应同步');
  assert.strictEqual(GZ.slotInfo(db, 'PB', 'PBA1').weight, paa1Base + 2);

  // 多计划隔离：已暂停的 GZCLP 仍保留自己的调整值，且 templatePreview('gzclp') 显示它暂停时的真实重量
  var prevPaused = GZ.templatePreview(db, 'gzclp');
  assert.strictEqual(prevPaused.live, true);
  assert.strictEqual(prevPaused.status, 'paused');
  assert.strictEqual(prevPaused.days[0].slots[0].weight, GZ.fmtW(gzBefore) + ' kg 总重');
  // 未开始的模板（phul）走预估，live=false
  var prevUnstarted = GZ.templatePreview(db, 'phul');
  assert.strictEqual(prevUnstarted.live, false);

  // 3) 5/3/1 第 4 周波浪减载保存时不得用 60% 减载重覆盖 exerciseBaselines
  var wDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(wDb, GZ.templateDef(wDb, '531'));
  GZ.setBaseline(wDb, '平板卧推', 75, { source: 'manual' });
  // 跑完前 3 周的 F1（卧推日）
  ['2026-10-01', '2026-10-08', '2026-10-15'].forEach(function (dt, i) {
    GZ.saveRecord(wDb, { id: 'w531_' + i, date: dt, day: 'F1', deload: false, entries: { F1M: { v: 6 }, F1B: { v: '完成' }, F1A1: { sets: [10, 10, 10] }, F1A2: { sets: [12, 12, 12] } } });
  });
  var w4Vm = GZ.buildTrain(wDb, { day: 'F1' });
  assert.strictEqual(w4Vm.items[0].stage, '第4周');
  var w3Base = wDb.exerciseBaselines['平板卧推'].weight;
  GZ.saveRecord(wDb, { id: 'w531_3', date: '2026-10-22', day: 'F1', deload: false, entries: { F1M: { v: 5 }, F1B: { v: '完成' }, F1A1: { sets: [10, 10, 10] }, F1A2: { sets: [12, 12, 12] } } });
  assert.strictEqual(wDb.exerciseBaselines['平板卧推'].weight, w3Base, '5/3/1 第4周 60% 减载不得覆盖卧推基线');
});

check('计划页完成格短月日 M/D：去前导零，仅已完成格展示，下一次与推演格不带日期', function () {
  assert.strictEqual(GZ.shortMonthDay('2026-11-09'), '11/9');
  assert.strictEqual(GZ.shortMonthDay('2026-10-13'), '10/13');
  assert.strictEqual(GZ.shortMonthDay('2026-01-05'), '1/5');
  assert.strictEqual(GZ.shortMonthDay('2026-12-01'), '12/1');
  assert.strictEqual(GZ.shortMonthDay('11-09'), '11/9');
  assert.strictEqual(GZ.shortMonthDay(''), '');

  var db = GZ.normalize(GZ.defaults(false));
  db.records = [];
  GZ.saveRecord(db, { id: 'md_1', date: '2026-11-09', day: 'A1', entries: { A1_1: { v: 7, w: 82.5 } } });
  GZ.saveRecord(db, { id: 'md_2', date: '2026-10-13', day: 'B1', entries: { B1_1: { v: 5, w: 22.5 } } });
  var plan = GZ.buildPlan(db);
  var w1 = plan.rows[0].cells;
  var a1 = w1.filter(function (c) { return c.day === 'A1'; })[0];
  var b1 = w1.filter(function (c) { return c.day === 'B1'; })[0];
  var a2 = w1.filter(function (c) { return c.day === 'A2'; })[0];
  assert.strictEqual(a1.status, 'done');
  assert.strictEqual(a1.date, '11-09');
  assert.strictEqual(a1.dateShort, '11/9');
  assert.strictEqual(b1.status, 'done');
  assert.strictEqual(b1.dateShort, '10/13');
  assert.strictEqual(a2.status, 'next');
  assert.strictEqual(a2.dateShort, undefined);
  assert.strictEqual(a2.date, undefined);
  plan.rows.forEach(function (row) {
    row.cells.forEach(function (c) {
      if (c.status !== 'done') {
        assert.strictEqual(c.dateShort, undefined);
        assert.strictEqual(c.date, undefined);
      }
    });
  });
});

check('历史记录编辑草稿水合：无 done/groups 的旧记录与完成记录都能拉出完整重量与次数，不污染原记录', function () {
  var SL = require('../source/utils/set-log.js');
  var db = GZ.normalize(GZ.defaults(true));
  var rec = db.records[0];
  assert.ok(rec, '样例档案应有第 1 条记录');
  assert.ok(!rec.entries.A1_1.groups && !rec.entries.A1_1.done, '样例旧记录不含 groups/done');

  var draft = GZ.editDraftFromRecord(db, rec);
  assert.ok(draft && draft.A1_1, '应生成编辑草稿');
  assert.strictEqual(draft.A1_1.v, rec.entries.A1_1.v, 'T1 末组次数应完整还原');
  assert.ok(draft.A1_1.done >= 5 && Array.isArray(draft.A1_1.groups) && draft.A1_1.groups.length === 5, 'T1 done 与 groups 应按实际组数补全');
  assert.strictEqual(draft.A1_1.groups[4].reps, rec.entries.A1_1.v, 'T1 末组 groups reps 应与原记录一致');
  assert.strictEqual(draft.A1_2.v, '完成', 'T2 完成状态应完整还原');
  assert.strictEqual(draft.A1_2.done, 3, 'T2 done 应补全为 3');
  assert.strictEqual(draft.A1_3.v, rec.entries.A1_3.v, 'T3 次数应完整还原');

  // 修改草稿不得原地污染 db.records
  draft.A1_1.v = 9;
  draft.A1_1.groups[4].reps = 9;
  assert.notStrictEqual(rec.entries.A1_1.v, 9, '编辑草稿应为深拷贝，不污染原记录');

  // SetLog.migrate 兜底：即使 done === 0 但已有完成值 v，也不应返回空 groups
  var vm = GZ.buildTrain(db, { day: rec.day, recordId: rec.id, draft: GZ.blankDraft(db, rec.day) });
  var t1Item = vm.items[0];
  var legacyEn = { v: 7, done: 0 };
  SL.migrate(legacyEn, t1Item);
  assert.strictEqual(legacyEn.done, 5, 'SL.migrate 应对有 v 无 done 的旧记录补全组数');
  assert.strictEqual(legacyEn.groups[4].reps, 7, 'SL.migrate 末组次数应等于原 v');

  // syncEditEntry 覆盖跳过与未完成
  var t2Item = vm.items[1];
  var t2En = { v: '未完成', reps: 22 };
  GZ.syncEditEntry(t2En, t2Item);
  assert.strictEqual(t2En.done, 0);
  assert.strictEqual(t2En.groups.length, 0);
  var skipEn = { v: 7, skip: true, groups: [{ reps: 3, weight: 80 }] };
  GZ.syncEditEntry(skipEn, t1Item);
  assert.strictEqual(skipEn.done, 0);
  assert.strictEqual(skipEn.groups, undefined);
});

check('力量计划库：目录完整、每轮练数与训练日匹配、每日动作数与起始重量合理', function () {
  var db = GZ.normalize(GZ.defaults(false));
  var ids = GZ.templateCatalog().map(function (c) { return c.id; });
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const id of ['gzclp', 'sl5x5', 'greyskull', '531', 'fierce5', 'gbr', 'phul', 'phat', 'ppl', 'strongcurves', 'machine_two', 'db_two']) {
    assert.ok(ids.includes(id), id);
  }
  var CANONICAL = { squat: '杠铃深蹲', bench: '平板卧推', deadlift: '传统硬拉', ohp: '站姿实力推' };
  GZ.templateCatalog().forEach(function (cat) {
    var def = GZ.templateDef(db, cat.id);
    var m = /每轮\s*(\d+)\s*练/.exec(cat.days);
    assert.ok(m, cat.id + ' 应标明每轮 N 练');
    assert.strictEqual(def.days.length, Number(m[1]), cat.id + ' 实际天数必须等于 ' + cat.days);
    def.days.forEach(function (d) {
      var limit = { fierce5: 6, ppl: 6, strongcurves: 8 }[cat.id] || 5;
      assert.ok(d.slots.length >= 1 && d.slots.length <= limit, cat.id + ' ' + d.id + ' 动作数应≤' + limit + '，实际=' + d.slots.length);
      d.slots.forEach(function (s) {
        if (s.lift) assert.strictEqual(s.name, CANONICAL[s.lift], cat.id + ' ' + s.id + ' 非四大项错挂 lift=' + s.lift);
        if (cat.id !== 'gzclp' && cat.id !== '531' && s.prog !== 'cardio') {
          var lb = GZ.libFindIn(db, s.name);
          if (lb && lb.equip !== '自重' && lb.ratio > 0) {
            var est = db.params.oneRM[lb.base] * lb.ratio;
            var w = GZ.initWeight(s, db.params);
            var minFloor = lb.equip === '杠铃' ? 20 : 0;
            if (w > minFloor) assert.ok(w / est <= 0.75, cat.id + ' ' + s.id + ' ' + s.name + ' 起始占比过高: ' + w + '/' + est);
          }
        }
      });
    });
  });
  var press = GZ.libFindIn(db, '坐姿哑铃推肩'), arnold = GZ.libFindIn(db, '阿诺德推举'), hyper = GZ.libFindIn(db, '山羊挺身');
  assert.strictEqual(press.base, 'ohp');
  assert.strictEqual(arnold.base, 'ohp');
  assert.strictEqual(hyper.equip, '自重');
  var skull = GZ.modelWeight(db.params, GZ.libFindIn(db, '仰卧臂屈伸'), 'T3', null, GZ.repRangePct(8, 12));
  assert.ok(skull.weight >= 10 && skull.weight < 20, '仰卧臂屈伸不应强卡 20kg 奥杆: ' + skull.weight);
  var pull = GZ.modelWeight(db.params, GZ.libFindIn(db, '高位下拉'), 'T2', null, GZ.repRangePct(8, 12));
  assert.ok(pull.weight >= 27.5, '高位下拉不应过轻: ' + pull.weight);
});

check('StrongLifts 5×5 / Greyskull LP / Fierce 5 原版线性规则与非 GZCLP 参数隔离', function () {
  var db = GZ.normalize(GZ.defaults(false));
  // 1. StrongLifts 5×5：两练 A/B 交替，50% 1RM 保守起步，纯组次无 AMRAP，连败 3 次 -10%
  var slDef = GZ.templateDef(db, 'sl5x5');
  assert.strictEqual(slDef.days.length, 2);
  var slSq = slDef.days[0].slots[0], slDl = slDef.days[1].slots[2];
  assert.strictEqual(slSq.init.value, 40); // 默认深蹲 1RM=80 → 50% = 40
  assert.strictEqual(slDl.init.value, 50); // 默认硬拉 1RM=100 → 50% = 50
  assert.strictEqual(slSq.scheme.amrap, false);
  assert.strictEqual(slSq.scheme.failLimit, 3);
  GZ.startProgram(db, slDef);
  assert.strictEqual(db.params.steps, undefined);
  assert.strictEqual(db.params.ruleMode, undefined);
  assert.strictEqual(db.params.t3Threshold, undefined);
  assert.strictEqual(db.params.deloadEnabled, undefined);
  assert.strictEqual(db.params.tmRatio, undefined);
  var slVm = GZ.buildTrain(db, { day: 'SL1' });
  assert.strictEqual(slVm.items[0].dots[4].amrap, false);
  assert.strictEqual(slVm.items[0].rest, 180);
  var linEv = GZ.PROGRESSIONS.linear.evaluate;
  var slHit = linEv(slSq, { stage: '5×5', weight: 60, fail: 2 }, { v: 5 }, db.params);
  assert.strictEqual(slHit.judgment, '加重');
  assert.strictEqual(slHit.nextWeight, 62.5);
  assert.strictEqual(slHit.nextFail, 0);
  var slMiss1 = linEv(slSq, { stage: '5×5', weight: 60, fail: 0 }, { v: 4 }, db.params);
  assert.strictEqual(slMiss1.judgment, '保持');
  assert.strictEqual(slMiss1.nextFail, 1);
  var slMiss3 = linEv(slSq, { stage: '5×5', weight: 60, fail: 2 }, { v: 3 }, db.params);
  assert.strictEqual(slMiss3.judgment, '减载');
  assert.strictEqual(slMiss3.nextWeight, 55); // roundTo(54, 2.5) = 55
  assert.strictEqual(slMiss3.nextFail, 0);
  // groups 中间组未达标也能识别
  var slMidMiss = linEv(slSq, { stage: '5×5', weight: 60, fail: 0 }, { v: 5, groups: [{ reps: 5 }, { reps: 5 }, { reps: 4 }, { reps: 5 }, { reps: 5 }] }, db.params);
  assert.strictEqual(slMidMiss.judgment, '保持');
  assert.strictEqual(slMidMiss.nextFail, 1);

  // 2. Greyskull LP：六练轮换，3×5+ AMRAP，60% 起步，末组失败即 -10%，≥10 次双倍加重
  var gsDef = GZ.templateDef(db, 'greyskull');
  assert.strictEqual(gsDef.days.length, 6);
  var gsBp = gsDef.days[0].slots[0];
  assert.strictEqual(gsBp.init.value, 42.5); // 70 * 60% = 42 -> 42.5
  assert.strictEqual(gsBp.scheme.amrap, true);
  assert.strictEqual(gsBp.scheme.failLimit, 1);
  assert.strictEqual(gsBp.scheme.doubleAt, 10);
  var gsFail = linEv(gsBp, { stage: '3×5+', weight: 50, fail: 0 }, { v: 4 }, db.params);
  assert.strictEqual(gsFail.judgment, '减载');
  assert.strictEqual(gsFail.nextWeight, 45);
  var gsDouble = linEv(gsBp, { stage: '3×5+', weight: 50, fail: 0 }, { v: 10 }, db.params);
  assert.strictEqual(gsDouble.judgment, '加重');
  assert.strictEqual(gsDouble.nextWeight, 55); // +2 * 2.5

  // 3. Fierce 5：六练包含两个训练周，下肢每训练周 +5kg，3×5 纯组次连败 2 次 -15%
  var f5Def = GZ.templateDef(db, 'fierce5');
  assert.strictEqual(f5Def.days.length, 6);
  var f5Sq = f5Def.days[0].slots[0];
  assert.strictEqual(f5Sq.init.value, 47.5); // 80 * 60% = 48 -> 47.5
  assert.strictEqual(f5Sq.scheme.step, 5);
  assert.strictEqual(f5Sq.scheme.failLimit, 2);
  assert.strictEqual(f5Sq.scheme.deloadRatio, 0.85);
  var f5Deload = linEv(f5Sq, { stage: '3×5', weight: 70, fail: 1 }, { v: 4 }, db.params);
  assert.strictEqual(f5Deload.judgment, '减载');
  assert.strictEqual(f5Deload.nextWeight, 60); // roundTo(59.5, 2.5) = 60

  // PROGRESSION_RULES.linear 不残留 GZCLP 自适应多加文案
  var linRule = GZ.progressionRules('linear');
  assert.ok(JSON.stringify(linRule).indexOf('自适应') < 0);
  assert.ok(JSON.stringify(linRule).indexOf('GZCLP') < 0);
});

check('5/3/1 BBB Forever 编排、纯有氧日矩阵、PPL 双深蹲聚合与自重双进边界', function () {
  var db = GZ.normalize(GZ.defaults(false));
  // 5/3/1 BBB：BBB 组间 105s，含 tmRatio 但不含 GZCLP steps/ruleMode
  var wDef = GZ.templateDef(db, '531');
  assert.strictEqual(wDef.days[0].slots[1].scheme.rest, 105);
  GZ.startProgram(db, wDef);
  assert.strictEqual(db.params.tmRatio, 0.9);
  assert.strictEqual(db.params.steps, undefined);
  assert.strictEqual(db.params.ruleMode, undefined);
  assert.strictEqual(GZ.buildTrain(db, { day: 'F1' }).items[1].rest, 105);

  // hybrid4 纯有氧日 buildPlan 显示 40 分钟而非 0
  var hDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(hDb, require('./legacy-program')('hybrid4'));
  var hPlan = GZ.buildPlan(hDb);
  var z1Cell = hPlan.rows[0].cells[1];
  assert.strictEqual(z1Cell.day, 'HZ1');
  assert.strictEqual(z1Cell.w, '40 分钟');
  assert.strictEqual(z1Cell.isCardio, true);

  // ppl 同周双深蹲（GA1 + GB1）在 liftSlots 与 buildStats / buildReview 中聚合
  var pDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(pDb, GZ.templateDef(pDb, 'ppl'));
  var pid = GZ.activeProgram(pDb).id;
  pDb.records.push({ id: 'p_ga', programId: pid, date: '2026-04-01', day: 'GA', createdAt: 1, entries: { GA1: { v: 5, w: 80 } } });
  pDb.records.push({ id: 'p_gb', programId: pid, date: '2026-04-04', day: 'GB', createdAt: 2, entries: { GB1: { v: 6, w: 82.5 } } });
  var st = GZ.buildStats(pDb);
  var sqE1 = st.e1rm.filter(function (x) { return x.key === 'squat'; })[0];
  assert.ok(sqE1 && sqE1.n === 2, 'GA1 和 GB1 深蹲记录都应计入 e1RM');
  var rev = GZ.buildReview(pDb);
  var sqRow = rev.liftTable.filter(function (x) { return x.key === 'squat'; })[0];
  assert.strictEqual(sqRow.n, 2);

  // dualEvaluate 自重动作 0kg 未达下限不反增成 2.5kg
  var bwSlot = { id: 'SC_BW', role: 'accessory', name: '山羊挺身', equip: '自重', prog: 'dual', scheme: { sets: 3, repMin: 12, repMax: 15, step: 0 } };
  var bwFail = GZ.PROGRESSIONS.dual.evaluate(bwSlot, { stage: '12–15', weight: 0, fail: 0 }, { sets: [6, 6, 6] });
  assert.strictEqual(bwFail.judgment, '未完成');
  assert.strictEqual(bwFail.nextWeight, 0);

  // 旧版已移除模板（例如已暂停的 pp4）在已有档案里仍可安全预览与切换
  var legDb = GZ.normalize(GZ.defaults(false));
  legDb.programs.push({
    id: 'leg-pp4', template: 'pp4', name: '推拉 4 天', progression: 'dual', status: 'paused', startedAt: '2026-01-01', endedAt: '',
    snap: { days: [{ id: 'P1', name: '推 A', slots: [{ id: 'P1_1', role: 'main', name: '平板卧推', equip: '杠铃', prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 8, step: 2.5 }, init: { type: 'fixed', value: 50 } }] }], params: { oneRM: legDb.params.oneRM, totalWeeks: 8, weeksPerCycle: 8, progression: 'dual' }, daysVersion: 8 }
  });
  var legPreview = GZ.templatePreview(legDb, 'pp4');
  assert.ok(legPreview && legPreview.days.length === 1 && legPreview.days[0].id === 'P1');
});

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall passed');
