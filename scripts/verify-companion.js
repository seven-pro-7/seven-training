/**
 * 训练伙伴一期状态机。
 * 运行：node scripts/verify-companion.js
 */
var assert = require('assert');
var C = require('../source/utils/companion-core.js');

var failed = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function clocked(extra) {
  var t = 0, bag = {};
  var m = C.createMachine(Object.assign({
    now: function () { return t; },
    shanghai: function () { return { hour: 12, minute: 0 }; },
    store: { get: function () { return bag; }, set: function (v) { bag = v; } }
  }, extra || {}));
  return { m: m, at: function (ms) { t = ms; return m.tick(); }, add: function (ms) { t += ms; return m.tick(); }, bag: function () { return bag; } };
}

check('六态可进入，think/reply 禁止', function () {
  assert.deepStrictEqual(Object.keys(C.ALLOWED).sort(), ['comfort', 'happy', 'idle', 'listen', 'sleep', 'surprise']);
  var c = clocked();
  assert.strictEqual(c.m.dispatch('think').reason, 'forbidden');
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.dispatch('reply').reason, 'forbidden');
  ['listen', 'comfort', 'sleep'].forEach(function (s) {
    if (s === 'comfort') c.m.dispatch('support', { on: true });
    else if (s === 'sleep') { c.m.dispatch('support', { on: false }); c.m.dispatch('activity'); c.add(5 * 60 * 1000 + 1); }
    else c.m.dispatch('input');
    assert.strictEqual(c.m.snapshot().state, s, s);
    c.m.dispatch('activity');
  });
});

check('真实输入 listen，记组不听且立刻打断', function () {
  var c = clocked();
  c.m.dispatch('input');
  assert.strictEqual(c.m.snapshot().state, 'listen');
  c.m.dispatch('set');
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.snapshot().listening, false);
});

check('600ms 内的记组立刻回 idle，不拖住业务', function () {
  var c = clocked();
  c.m.dispatch('complete', { persisted: true, eventId: 'a', levelUp: false });
  assert.strictEqual(c.m.snapshot().state, 'happy');
  c.at(100);
  var snap = c.m.dispatch('set');
  assert.strictEqual(snap.state, 'idle');
});

check('完成落盘播 happy；去重、撤销补录、失败不播', function () {
  var c = clocked();
  var ok = c.m.dispatch('complete', { persisted: true, eventId: 's1' });
  assert.strictEqual(ok.state, 'happy');
  c.m.dispatch('activity');
  var again = c.m.dispatch('complete', { persisted: true, eventId: 's1' });
  assert.strictEqual(again.reason, 'dedupe');
  assert.strictEqual(c.m.snapshot().state, 'idle');
  var redo = c.m.dispatch('complete', { persisted: true, eventId: 's2', redo: true });
  assert.strictEqual(redo.reason, 'not-live');
  var back = c.m.dispatch('complete', { persisted: true, eventId: 's3', backfill: true });
  assert.strictEqual(back.reason, 'not-live');
  var bad = c.m.dispatch('complete', { persisted: false, eventId: 's4' });
  assert.strictEqual(bad.reason, 'persist');
  assert.strictEqual(c.m.snapshot().state, 'idle');
});

check('完成并升级只播一次 surprise', function () {
  var c = clocked();
  var r = c.m.dispatch('complete', { persisted: true, eventId: 'up1', levelUp: true });
  assert.strictEqual(r.state, 'surprise');
  c.at(1700);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.notStrictEqual(c.m.snapshot().state, 'happy');
});

check('听的时候完成先排队，超过 3s 丢弃', function () {
  var c = clocked();
  c.m.dispatch('input');
  c.m.dispatch('complete', { persisted: true, eventId: 'q1' });
  assert.strictEqual(c.m.snapshot().state, 'listen');
  assert.strictEqual(c.m.snapshot().queued, 'happy');
  c.m.dispatch('inputEnd');
  c.add(3001);
  assert.strictEqual(c.m.snapshot().queued, null);
  assert.strictEqual(c.m.snapshot().state, 'idle');
});

check('组间休息和训练操作不会睡；空闲 5 分钟才睡', function () {
  var c = clocked();
  c.m.dispatch('rest', { on: true });
  c.at(6 * 60 * 1000);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.m.dispatch('rest', { on: false });
  c.m.dispatch('activity');
  c.add(5 * 60 * 1000 - 1);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.add(2);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
  c.m.dispatch('activity');
  assert.strictEqual(c.m.snapshot().state, 'idle');
});

check('上海深夜空闲 1 分钟睡，后台不睡也不补播', function () {
  var c = clocked({ shanghai: function () { return { hour: 23, minute: 40 }; } });
  c.at(60 * 1000);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
  var d = clocked({ shanghai: function () { return { hour: 23, minute: 40 }; } });
  d.m.dispatch('hide');
  d.at(10 * 60 * 1000);
  assert.notStrictEqual(d.m.snapshot().state, 'sleep');
  d.m.dispatch('complete', { persisted: true, eventId: 'hid1' });
  assert.strictEqual(d.m.snapshot().queued, 'happy');
  d.m.dispatch('show');
  assert.strictEqual(d.m.snapshot().queued, null);
  assert.strictEqual(d.m.snapshot().state, 'idle');
});

check('敏感标记挡住庆祝；安慰开关关掉就不进 comfort', function () {
  var c = clocked();
  c.m.dispatch('sensitive', { on: true });
  var r = c.m.dispatch('complete', { persisted: true, eventId: 'pain' });
  assert.strictEqual(r.reason, 'sensitive');
  var off = clocked({ comfortEnabled: false });
  var s = off.m.dispatch('support', { on: true });
  assert.strictEqual(s.reason, 'comfort-off');
  assert.strictEqual(off.m.snapshot().state, 'idle');
});

check('减弱动态标记为静帧，状态仍可切换', function () {
  var c = clocked({ reduceMotion: true });
  c.m.dispatch('input');
  var snap = c.m.snapshot();
  assert.strictEqual(snap.state, 'listen');
  assert.strictEqual(snap.frozen, true);
  var svg = C.staticInner('idle', 'M');
  assert.ok(svg.indexOf('#6CB6A0') >= 0);
  assert.ok(svg.indexOf('sparkle') < 0);
});

check('M 档静态帧不含回复文字行', function () {
  var svg = C.staticInner('happy', 'M');
  assert.ok(svg.indexOf('<rect') < 0);
});

check('点按预览不重复，到点回 idle，不写庆祝', function () {
  var c = clocked();
  var prev = '';
  for (var i = 0; i < 12; i++) {
    c.at(i * 500);
    var r = c.m.dispatch('preview', { random: Math.random });
    assert.strictEqual(r.ok, true, r.reason);
    assert.notStrictEqual(r.state, 'idle');
    assert.notStrictEqual(r.state, prev);
    assert.ok(C.ALLOWED[r.state]);
    prev = r.state;
  }
  assert.deepStrictEqual(c.bag(), {});
  var early = c.m.dispatch('preview', { random: function () { return 0; } });
  assert.strictEqual(early.reason, 'throttle');
  c.at(11 * 500 + 2000);
  assert.strictEqual(c.m.snapshot().preview, false);
  assert.strictEqual(c.m.snapshot().state, 'idle');
});

check('预览 happy / surprise 用原来的单次时长', function () {
  var c = clocked();
  assert.strictEqual(c.m.dispatch('preview', { random: function () { return 0.6; } }).state, 'happy');
  c.at(1999);
  assert.strictEqual(c.m.snapshot().state, 'happy');
  c.at(2000);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.at(2400);
  assert.strictEqual(c.m.dispatch('preview', { random: function () { return 0.8; } }).state, 'surprise');
  c.at(2400 + 1699);
  assert.strictEqual(c.m.snapshot().state, 'surprise');
  c.at(2400 + 1700);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.deepStrictEqual(c.bag(), {});
});

check('记组、输入、保存打断预览，且不消耗去重', function () {
  var c = clocked();
  c.m.dispatch('preview', { random: function () { return 0.6; } });
  assert.strictEqual(c.m.snapshot().state, 'happy');
  c.m.dispatch('set');
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.snapshot().preview, false);
  c.at(400);
  c.m.dispatch('preview', { random: function () { return 0; } });
  c.m.dispatch('input');
  assert.strictEqual(c.m.snapshot().listening, true);
  assert.strictEqual(c.m.snapshot().preview, false);
  var blocked = c.m.dispatch('preview', { random: function () { return 0.2; } });
  assert.strictEqual(blocked.reason, 'busy');
  c.m.dispatch('activity');
  var done = c.m.dispatch('complete', { persisted: true, eventId: 'live-1' });
  assert.strictEqual(done.state, 'happy');
  c.m.dispatch('activity');
  assert.strictEqual(c.m.dispatch('complete', { persisted: true, eventId: 'live-1' }).reason, 'dedupe');
  c.at(1000);
  c.m.dispatch('preview', { random: function () { return 0.6; } });
  var failedSave = c.m.dispatch('complete', { persisted: false, eventId: 'nope' });
  assert.strictEqual(failedSave.reason, 'persist');
  assert.notStrictEqual(c.m.snapshot().state, 'happy');
});

check('关掉情绪陪伴不抽 comfort，敏感不播庆祝预览', function () {
  var off = clocked({ comfortEnabled: false });
  var got = {};
  for (var i = 0; i < 8; i++) {
    off.at(i * 500);
    var r = off.m.dispatch('preview', { random: function () { return (i % 4) / 4; } });
    if (r.ok) got[r.state] = 1;
  }
  assert.ok(!got.comfort);
  assert.ok(got.listen || got.sleep);
  var sens = clocked();
  sens.m.dispatch('sensitive', { on: true });
  var mood = {};
  for (var j = 0; j < 10; j++) {
    sens.at(j * 500);
    var s = sens.m.dispatch('preview', { random: function () { return j / 10; } });
    if (s.ok) mood[s.state] = 1;
  }
  assert.ok(!mood.happy);
  assert.ok(!mood.surprise);
  sens.at(10 * 500);
  sens.m.dispatch('preview', { random: function () { return 0.6; } });
  assert.notStrictEqual(sens.m.snapshot().state, 'happy');
  sens.m.dispatch('hide');
  assert.strictEqual(sens.m.snapshot().preview, false);
  sens.m.dispatch('show');
  sens.at(10 * 500 + 50);
  assert.notStrictEqual(sens.m.snapshot().state, 'happy');
});

check('预览会叫醒睡眠，到点后空闲规则仍在', function () {
  var c = clocked();
  c.at(5 * 60 * 1000);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
  c.m.dispatch('preview', { random: function () { return 0; } });
  assert.strictEqual(c.m.snapshot().state, 'listen');
  c.at(5 * 60 * 1000 + C.PREVIEW_LOOP_MS);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.at(10 * 60 * 1000 - 1);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.at(10 * 60 * 1000);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
});

check('空闲时偶尔自主跳一下，到点回 idle 再等一整段', function () {
  var c = clocked({ random: function () { return 0; } });
  assert.strictEqual(c.m.dispatch('home', { on: true }).home, true);
  c.at(C.AUTO_MIN_MS - 1);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.snapshot().auto, false);
  c.at(C.AUTO_MIN_MS);
  var playing = c.m.snapshot();
  assert.strictEqual(playing.auto, true);
  assert.ok(playing.state === 'happy' || playing.state === 'surprise');
  assert.notStrictEqual(playing.state, 'listen');
  assert.deepStrictEqual(c.bag(), {});
  c.at(C.AUTO_MIN_MS + C.AUTO_PLAY_MS - 1);
  assert.strictEqual(c.m.snapshot().auto, true);
  c.at(C.AUTO_MIN_MS + C.AUTO_PLAY_MS);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.snapshot().auto, false);
  c.at(C.AUTO_MIN_MS + C.AUTO_PLAY_MS + C.AUTO_MIN_MS - 1);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  c.at(C.AUTO_MIN_MS + C.AUTO_PLAY_MS + C.AUTO_MIN_MS);
  assert.strictEqual(c.m.snapshot().auto, true);
  assert.ok(c.m.snapshot().state === 'happy' || c.m.snapshot().state === 'surprise');
});

check('自主间隔落在 15 到 30 秒，最长不会提前', function () {
  var late = clocked({ random: function () { return 1; } });
  late.m.dispatch('home', { on: true });
  late.at(C.AUTO_MAX_MS - 1);
  assert.strictEqual(late.m.snapshot().auto, false);
  late.at(C.AUTO_MAX_MS);
  assert.strictEqual(late.m.snapshot().auto, true);
  assert.ok(C.AUTO_MIN_MS === 15000 && C.AUTO_MAX_MS === 30000);
  assert.ok(C.AUTO_PLAY_MS >= 1000 && C.AUTO_PLAY_MS <= 2000);
});

check('记组、后台和关动画打断自主表演，回来不补播', function () {
  var c = clocked({ random: function () { return 0; } });
  c.m.dispatch('home', { on: true });
  c.at(C.AUTO_MIN_MS);
  assert.strictEqual(c.m.snapshot().auto, true);
  c.m.dispatch('set');
  assert.strictEqual(c.m.snapshot().state, 'idle');
  assert.strictEqual(c.m.snapshot().auto, false);
  c.at(C.AUTO_MIN_MS + C.AUTO_PLAY_MS);
  assert.strictEqual(c.m.snapshot().auto, false);
  c.m.dispatch('home', { on: false });
  c.at(C.AUTO_MIN_MS * 4);
  c.m.dispatch('home', { on: true });
  assert.strictEqual(c.m.snapshot().auto, false);
  assert.strictEqual(c.m.snapshot().state, 'idle');
  var off = clocked({ random: function () { return 0; }, motionEnabled: false });
  off.m.dispatch('home', { on: true });
  off.at(C.AUTO_MIN_MS);
  assert.strictEqual(off.m.snapshot().auto, false);
  var quiet = clocked({ random: function () { return 0; } });
  quiet.m.setFlags({ reduceMotion: true });
  quiet.m.dispatch('home', { on: true });
  quiet.at(C.AUTO_MIN_MS);
  assert.strictEqual(quiet.m.snapshot().auto, false);
  var sens = clocked({ random: function () { return 0; } });
  sens.m.dispatch('sensitive', { on: true });
  sens.m.dispatch('home', { on: true });
  sens.at(C.AUTO_MIN_MS);
  assert.strictEqual(sens.m.snapshot().auto, false);
});

check('自主表演不重置睡眠，也不占用真实庆祝', function () {
  var c = clocked({ random: function () { return 0; } });
  c.m.dispatch('home', { on: true });
  c.at(C.AUTO_MIN_MS);
  assert.strictEqual(c.m.snapshot().auto, true);
  c.at(5 * 60 * 1000);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
  assert.strictEqual(c.m.snapshot().auto, false);
  c.at(5 * 60 * 1000 + C.AUTO_MAX_MS);
  assert.strictEqual(c.m.snapshot().state, 'sleep');
  c.m.dispatch('activity');
  var done = c.m.dispatch('complete', { persisted: true, eventId: 'real-1' });
  assert.strictEqual(done.state, 'happy');
  assert.strictEqual(c.m.snapshot().auto, false);
  c.m.dispatch('activity');
  assert.strictEqual(c.m.dispatch('complete', { persisted: true, eventId: 'real-1' }).reason, 'dedupe');
  assert.ok(c.bag()['real-1'] === 0 || c.bag()['real-1'] > 0);
});

check('教练文案库：丰富度、无 T1/T2/T3 硬编码、同上下文锁定不闪烁且跨天避重', function () {
  var fs = require('fs');
  var path = require('path');
  var Coach = require('../source/utils/companion-coach.js');
  var totalTpl = 0;
  var globalIds = {};
  var shapes = new Set();
  Object.keys(Coach.POOLS).forEach(function (k) {
    assert.doesNotMatch(k, /(Lower|Push|Pull|Core)$/);
    Coach.POOLS[k].forEach(function (item) {
      totalTpl += 1;
      assert.ok(!globalIds[item.id], '模板 ID 必须全局唯一，发现重复: ' + item.id);
      globalIds[item.id] = k;
      assert.ok(!/\bT[123]\b/.test(item.text), '模板不应硬编码 T1/T2/T3: ' + item.text);
      assert.doesNotMatch(item.text, /离心|沉肩|核心收紧|发力点|动作轨迹|心率|关节|动作质量|回满血|练到力竭/);
      assert.ok(item.topic && ['normal', 'buddy', 'egg'].includes(item.tone));
      if (/Urgent|Deload|^ex(Miss|StageChange|Reset)/.test(k)) assert.strictEqual(item.tone, 'normal');
      var shape = item.text.replace(/\{\w+\}/g, '').replace(/[\p{P}\p{S}\s]/gu, '');
      assert.ok(!shapes.has(shape), '仅标点或变量不同：' + item.text);
      shapes.add(shape);
      var renderedLen = item.text.replace(/\{\w+\}/g, '深蹲').length;
      assert.ok(renderedLen >= 6 && renderedLen <= 32, '渲染后长度应适中: ' + item.text + ' (' + renderedLen + ')');
    });
  });
  assert.ok(totalTpl >= 2000, '全计划文案预算不足，实际 ' + totalTpl);

  var mem = {};
  var picker = Coach.createPicker({ store: { get: function () { return mem; }, set: function (v) { mem = v; } } });
  var vars = { lift: '卧推', done: 1, sets: 5, leftSets: 4, nextSet: 2, target: '5 次' };
  var first = picker.pick('restNormal', '2026-12-10|A1|S1|1|normal', Coach.POOLS.restNormal, vars);
  var same = picker.pick('restNormal', '2026-12-10|A1|S1|1|normal', Coach.POOLS.restNormal, vars);
  assert.ok(first.id && first.text);
  assert.strictEqual(first.id, same.id, '同上下文重绘必须锁定同一条文案');

  // 全牌堆零重复：模拟连续 35 组常规休息、35 组列表点亮、20 组末 10 秒催上场，均应 0 重复
  var memDeck = {};
  var deckPicker = Coach.createPicker({ store: { get: function () { return memDeck; }, set: function (v) { memDeck = v; } } });
  var lifts = ['杠铃深蹲', '杠铃卧推', '杠铃划船', '站姿推举', '引体向上', '罗马尼亚硬拉', '悬垂举腿'];
  var seenRest = {}, seenHome = {}, seenUrg = {};
  for (var idx = 0; idx < 35; idx++) {
    var lift = lifts[idx % lifts.length];
    var setDone = (idx % 3) + 1;
    var rLine = Coach.restLine({
      date: '2026-12-11', day: 'A1', slotId: 'S' + idx, doneIndex: setDone, nextSet: setDone + 1,
      totalSets: 5, liftName: lift, targetText: '5', unitWord: '次', urgent: false, picker: deckPicker
    });
    assert.ok(!seenRest[rLine.id], '连续 35 组 restNormal 不应重复: ' + rLine.id + ' (' + rLine.text + ')');
    seenRest[rLine.id] = 1;

    var vmSim = {
      day: 'A1', dayName: '下肢主导', total: 4, filled: 0, deload: false, locked: false, editing: false,
      items: [{ slotId: 'H' + idx, name: lift, weightText: '80', equip: '杠铃', done: setDone, sets: 5, logged: false, skip: false }]
    };
    var hLine = Coach.homeLine({
      vm: vmSim, focusItem: vmSim.items[0], started: true, date: '2026-12-11',
      totalRecords: 5, progRecords: 5, picker: deckPicker
    });
    assert.ok(!seenHome[hLine.id], '连续 35 组 homeStartedPartial 不应重复: ' + hLine.id + ' (' + hLine.text + ')');
    seenHome[hLine.id] = 1;

    if (idx < 20) {
      var uLine = Coach.restLine({
        date: '2026-12-11', day: 'A1', slotId: 'U' + idx, doneIndex: setDone, nextSet: setDone + 1,
        totalSets: 5, liftName: lift, targetText: '5', unitWord: '次', urgent: true, picker: deckPicker
      });
      assert.ok(!seenUrg[uLine.id], '连续 20 组 restUrgent 不应重复: ' + uLine.id);
      seenUrg[uLine.id] = 1;
    }
  }

  // 末组 / AMRAP / 切回应用专属路由校验
  var rLast = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'S_LAST', doneIndex: 4, nextSet: 5, totalSets: 5,
    liftName: '杠铃深蹲', targetText: '5', unitWord: '次', isAmrapNext: false, urgent: false, picker: deckPicker
  });
  assert.strictEqual(rLast.bucket, 'restNormalBeforeLast');
  var rAmrap = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'S_AMP', doneIndex: 4, nextSet: 5, totalSets: 5,
    liftName: '杠铃深蹲', targetText: '3+', unitWord: '次', isAmrapNext: true, urgent: false, picker: deckPicker
  });
  assert.strictEqual(rAmrap.bucket, 'restNormalBeforeAmrap');
  var uAmrap = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'S_AMP', doneIndex: 4, nextSet: 5, totalSets: 5,
    liftName: '杠铃深蹲', targetText: '3+', unitWord: '次', isAmrapNext: true, urgent: true, picker: deckPicker
  });
  assert.strictEqual(uAmrap.bucket, 'restUrgentAmrap');
  var rRet1 = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'S_RET', doneIndex: 1, nextSet: 2, totalSets: 5,
    liftName: '杠铃卧推', targetText: '5', unitWord: '次', urgent: false, returning: true, returnSeq: 1, picker: deckPicker
  });
  var rRet2 = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'S_RET', doneIndex: 1, nextSet: 2, totalSets: 5,
    liftName: '杠铃卧推', targetText: '5', unitWord: '次', urgent: false, returning: true, returnSeq: 2, picker: deckPicker
  });
  assert.strictEqual(rRet1.bucket, 'restReturn');
  assert.strictEqual(rRet1.id, rRet2.id, '休息阶段未变，切回不应换句');

  var vmRet = {
    day: 'A1', dayName: '下肢主导', total: 4, filled: 0, deload: false, locked: false, editing: false,
    items: [{ slotId: 'A1_1', name: '杠铃深蹲', weightText: '80', equip: '杠铃', done: 2, sets: 5, amrap: true, logged: false, skip: false }]
  };
  var hRet1 = Coach.homeLine({ vm: vmRet, focusItem: vmRet.items[0], started: true, returning: true, returnSeq: 1, date: '2026-12-11', totalRecords: 5, progRecords: 5, picker: deckPicker });
  var hRet2 = Coach.homeLine({ vm: vmRet, focusItem: vmRet.items[0], started: true, returning: true, returnSeq: 2, date: '2026-12-11', totalRecords: 5, progRecords: 5, picker: deckPicker });
  assert.strictEqual(hRet1.bucket, 'homeReturn');
  assert.strictEqual(hRet1.id, hRet2.id, '列表同阶段多次切回不换句');
  var hAmrap = Coach.homeLine({ vm: vmRet, focusItem: Object.assign({}, vmRet.items[0], { done: 4 }), started: true, date: '2026-12-11', totalRecords: 5, progRecords: 5, picker: deckPicker });
  assert.strictEqual(hAmrap.bucket, 'homeStartedPartialAmrap');
  var hLast = Coach.homeLine({ vm: vmRet, focusItem: Object.assign({}, vmRet.items[0], { done: 4, amrap: false }), started: true, date: '2026-12-11', totalRecords: 5, progRecords: 5, picker: deckPicker });
  assert.strictEqual(hLast.bucket, 'homeStartedPartialLast');

  // 减载周不触发过激冲刺
  var memIso = {};
  var isoPicker = Coach.createPicker({ store: { get: function () { return memIso; }, set: function (v) { memIso = v; } } });
  var dlRest = Coach.restLine({
    date: '2026-12-11', day: 'A1', slotId: 'DL_1', doneIndex: 4, nextSet: 5, totalSets: 5,
    liftName: '杠铃深蹲', targetText: '5', unitWord: '次', isAmrapNext: true, deload: true, urgent: false, picker: isoPicker
  });
  assert.notStrictEqual(dlRest.bucket, 'restNormalBeforeAmrap', '减载周不应触发冲刺组文案');
  var dlHome = Coach.homeLine({
    vm: Object.assign({}, vmRet, { deload: true }),
    focusItem: Object.assign({}, vmRet.items[0], { done: 4 }),
    started: true, date: '2026-12-11', totalRecords: 5, progRecords: 5, picker: isoPicker
  });
  assert.notStrictEqual(dlHome.bucket, 'homeStartedPartialAmrap', '减载周列表不应触发冲刺组文案');

  // 器材边界：自重 / 有氧绝不拼 kg，哑铃带单只
  assert.strictEqual(Coach.loadPhrase({ isBW: true, weightText: '自重' }), '');
  assert.strictEqual(Coach.loadPhrase({ isCardio: true, weightText: '30' }), '');
  assert.strictEqual(Coach.loadPhrase({ equip: '哑铃', weightText: '20', unitText: 'kg 单只' }), ' 单只 20 kg');
  assert.strictEqual(Coach.loadPhrase({ equip: '杠铃', weightText: '80', unitText: 'kg' }), ' 80 kg');

  // 今日页的开场、进行中及练后预告
  var vmBase = {
    day: 'A1', dayName: '下肢主导', total: 4, filled: 0, deload: false, locked: false, editing: false,
    items: [{ slotId: 'A1_1', name: '杠铃深蹲', weightText: '80', equip: '杠铃', done: 0, sets: 5, logged: false, skip: false }]
  };
  var c0 = Coach.homeLine({ vm: vmBase, date: '2026-12-10', totalRecords: 0, progRecords: 0, picker: picker });
  assert.strictEqual(c0.text, '练完一组，再点亮对应组。');
  var cBack = Coach.homeLine({ vm: vmBase, date: '2026-12-10', totalRecords: 3, progRecords: 3, lastDate: '2026-12-01', picker: picker });
  assert.strictEqual(cBack.mood, 'comfort');
  assert.strictEqual(cBack.bucket, 'homeComeback');
  var cDl = Coach.homeLine({ vm: Object.assign({}, vmBase, { deload: true }), date: '2026-12-10', totalRecords: 5, progRecords: 5, lastDate: '2026-12-08', picker: picker });
  assert.strictEqual(cDl.bucket, 'homeDeload');
  var cPart = Coach.homeLine({ vm: vmBase, focusItem: Object.assign({}, vmBase.items[0], { done: 2 }), started: true, date: '2026-12-10', totalRecords: 5, progRecords: 5, picker: picker });
  assert.strictEqual(cPart.bucket, 'homeStartedPartial');
  var cTrained = Coach.homeLine({ vm: vmBase, date: '2026-12-10', totalRecords: 5, progRecords: 5, trainedToday: true, started: false, picker: picker });
  assert.strictEqual(cTrained.bucket, 'homeTrainedToday');
  assert.strictEqual(cTrained.mood, 'idle');
  var cTrainedDl = Coach.homeLine({ vm: Object.assign({}, vmBase, { deload: true }), date: '2026-12-10', totalRecords: 5, progRecords: 5, trainedToday: true, started: false, picker: picker });
  assert.strictEqual(cTrainedDl.bucket, 'homeTrainedTodayDeload');
  var cBonus = Coach.homeLine({ vm: vmBase, focusItem: Object.assign({}, vmBase.items[0], { done: 1 }), started: true, trainedToday: true, date: '2026-12-10', totalRecords: 5, progRecords: 5, picker: picker });
  assert.strictEqual(cBonus.bucket, 'homeStartedPartial', '今日已练后若主动点亮加练，应切回进行中陪伴');
  var vmBW = Object.assign({}, vmBase, { items: [{ slotId: 'B1', name: '引体向上', weightText: '自重', isBW: true, done: 0, sets: 3, logged: false, skip: false }] });
  var cTrainedBW = Coach.homeLine({ vm: vmBW, date: '2026-12-11', totalRecords: 5, progRecords: 5, trainedToday: true, started: false, picker: picker });
  assert.ok(cTrainedBW.text.indexOf('kg') < 0, '自重预告不应拼出 kg: ' + cTrainedBW.text);

  // 休息页两段式 + 单动作页方案 A（仅加重 happy，未完成/降阶 comfort，其余 idle）
  var rCalm = Coach.restLine({ date: '2026-12-10', day: 'A1', slotId: 'A1_1', doneIndex: 1, nextSet: 2, targetText: '3+', unitWord: '次', urgent: false, picker: picker });
  assert.strictEqual(rCalm.mood, 'idle');
  var rWake = Coach.restLine({ date: '2026-12-10', day: 'A1', slotId: 'A1_1', doneIndex: 1, nextSet: 2, targetText: '3+', unitWord: '次', urgent: true, picker: picker });
  assert.strictEqual(rWake.mood, 'listen');
  var rWakeC = Coach.restLine({ date: '2026-12-10', day: 'D1', slotId: 'C1', doneIndex: 1, nextSet: 2, targetText: '20', unitWord: '分钟', isCardio: true, urgent: true, picker: picker });
  assert.strictEqual(rWakeC.bucket, 'restUrgentCardio');

  var eUp = Coach.exerciseLine({ date: '2026-12-10', day: 'A1', item: { slotId: 'A1_1', name: '杠铃深蹲', preview: { delta: '+2.5', nextWeight: '82.5', stageChanged: false } }, screen: 'done', picker: picker });
  assert.strictEqual(eUp.mood, 'happy');
  var eSt = Coach.exerciseLine({ date: '2026-12-10', day: 'A1', item: { slotId: 'A1_2', name: '杠铃卧推', preview: { delta: '±0', nextWeight: '60', stageChanged: false } }, screen: 'done', picker: picker });
  assert.strictEqual(eSt.mood, 'idle');
  var eMiss = Coach.exerciseLine({ date: '2026-12-10', day: 'A1', item: { slotId: 'A1_1', name: '杠铃深蹲', preview: { delta: '±0', nextStage: '6×2+', stageChanged: true } }, screen: 'miss', picker: picker });
  assert.strictEqual(eMiss.mood, 'comfort');
  assert.strictEqual(eMiss.bucket, 'exStageChange');

  // 庆祝页高光判定：徽章 / PR / 周期收官 -> surprise (levelUp=true)，常规/加重/周全勤 -> happy
  var celBadge = Coach.celebrateLine({ recordId: 'r1', result: { recap: { highlights: { newBadges: [{ id: 'vol-5000', title: '一头非洲象' }], prs: [] } } }, picker: picker });
  assert.strictEqual(celBadge.levelUp, true);
  assert.strictEqual(celBadge.mood, 'surprise');
  var celPR = Coach.celebrateLine({ recordId: 'r2', result: { recap: { highlights: { newBadges: [], prs: [{ name: '杠铃卧推' }] } } }, picker: picker });
  assert.strictEqual(celPR.levelUp, true);
  assert.strictEqual(celPR.mood, 'surprise');
  var celAdds = Coach.celebrateLine({ recordId: 'r3', result: { adds: 2, recap: { highlights: { newBadges: [], prs: [] } } }, picker: picker });
  assert.strictEqual(celAdds.levelUp, false);
  assert.strictEqual(celAdds.mood, 'happy');

  // Web 端接线检查
  var appJs = fs.readFileSync(path.join(__dirname, '../source/preview/app-h5.js'), 'utf8');
  var viewJs = fs.readFileSync(path.join(__dirname, '../source/preview/companion-view.js'), 'utf8');
  assert.ok(appJs.indexOf('Coach.homeLine(') >= 0 && appJs.indexOf('Coach.exerciseLine(') >= 0 && appJs.indexOf('Coach.celebrateLine(') >= 0);
  // 行内休息通过伙伴状态事件驱动；切入页复用同一个伙伴，不启动训练计时。
  assert.match(appJs, /function beginRest\([\s\S]*?companionBus\('rest', \{ on: true \}\)/);
  assert.match(appJs, /companionBus\('rest', \{ on: false \}\)/);
  assert.match(appJs, /partner: function \(\)[\s\S]*?CompanionCore\.frameInner\('happy'/);
  assert.ok(appJs.indexOf('data-act="celskip"') >= 0 && appJs.indexOf('data-comp-size="L"') >= 0);
  assert.ok(appJs.indexOf('nextDayPreview') >= 0 && appJs.indexOf('preview-pill') >= 0 && appJs.indexOf('下次预告 · ') >= 0);
  assert.ok(appJs.includes('refreshCoachOnReturn') && appJs.includes('Coach.restLine(rest.coach)'));
  assert.ok(viewJs.indexOf('setRestUrgent') >= 0 && viewJs.indexOf("if (viewScene !== 'home') return;") >= 0);
});

// 穷举实际参与抽选的模板，避免某个随机种子掩盖错误文案。
function checkPool(line, ctx, bucket, verify) {
  var size = 0;
  for (var i = 0; i === 0 || i < size; i++) {
    var cue = line(Object.assign({}, ctx, { picker: {
      pick: function (_, key, pool) { size = pool.length; return pool[i]; }
    } }));
    assert.strictEqual(cue.bucket, bucket, cue.text);
    assert.ok(size && cue.text && !/[{}]|undefined|NaN/.test(cue.text), cue.text);
    verify(cue.text);
  }
}

check('A2 开场：按当日主项和重量筛选，不能让跨计划推举徽章遮住卧推', function () {
  var Coach = require('../source/utils/companion-coach');
  var GZ = require('../source/utils/engine');
  var Badges = require('../source/utils/badges');
  var db = GZ.defaults(false);
  var vm = GZ.buildTrain(db, { day: 'A2', draft: { A2_1: { w: 75 }, A2_2: { w: 27.5 } } });
  assert.strictEqual(vm.items[0].lift, 'bench');
  function history(bench) {
    return Badges.compute([{ id: 'history', order: 1, date: '2026-12-16', lifts: { ohp: 47.5, bench: bench } }]);
  }
  var ctx = { vm: vm, date: '2026-12-17', totalRecords: 1, progRecords: 1, badges: history(72.5) };
  assert.strictEqual(ctx.badges.nextGoals[0].id, 'lift-ohp-50');
  assert.strictEqual(ctx.badges.nextGoals[0].pct, 0.95);
  assert.ok(!ctx.badges.nextGoals.some(function (g) { return g.id === 'lift-bench-80'; }));
  [7, 10, 12, 19, 23].forEach(function (hour) {
    ctx.shanghai = function () { return { hour: hour, minute: 0 }; };
    checkPool(Coach.homeLine, ctx, 'homeRegular', function (text) {
      assert.match(text, /平板卧推 75 kg，首组 3 次/);
      assert.doesNotMatch(text, /推举|冲线|80 kg|95%/);
    });
  });
  vm.items[0] = Object.assign({}, vm.items[0], { weight: 80, weightText: '80' });
  checkPool(Coach.homeLine, ctx, 'homeNearGoal', function (text) {
    assert.match(text, /平板卧推.*(有望|有机会).*卧推 80 kg/);
    assert.doesNotMatch(text, /推举|冲线|加重/);
  });
  function scene(change) { return Coach.homeLine(Object.assign({}, ctx, change)).bucket; }
  assert.strictEqual(scene({ progRecords: 0 }), 'homeFirstPlan');
  assert.strictEqual(scene({ gapDays: 7 }), 'homeComeback');
  assert.strictEqual(scene({ trainedToday: true }), 'homeTrainedToday');
  assert.strictEqual(scene({ vm: Object.assign({}, vm, { deload: true }) }), 'homeDeload');
  assert.strictEqual(scene({ badges: history(67.9) }), 'homeRegular', '84.875% 不能四舍五入');
  assert.strictEqual(scene({ badges: history(68) }), 'homeNearGoal');
  assert.strictEqual(scene({ badges: history(80) }), 'homeRegular');
  [{ sub: true }, { skip: true }, { logged: true }, { isBW: true }, { role: 'assist' },
    { inputType: 'fixed' }, { inputType: 'wave' }, { lift: null }].forEach(function (change) {
    var first = Object.assign({}, vm.items[0], change);
    assert.strictEqual(scene({ vm: { items: [first, vm.items[1]] } }), 'homeRegular', JSON.stringify(change));
  });
});

check('次数徽章只提示差一练的目标，容量、加重和往月进度不替代今日任务', function () {
  var Coach = require('../source/utils/companion-coach');
  var Badges = require('../source/utils/badges');
  function opening(n, date) {
    var sessions = Array.from({ length: n }, function (_, i) {
      return { id: String(i), order: i, date: date, volume: i ? 0 : 4900, adds: i ? 0 : 9 };
    });
    return { vm: { items: [{ name: '平板卧推', reps: 3, sets: 5 }] }, date: '2026-12-17', totalRecords: n, progRecords: n,
      badges: Badges.compute(sessions, { today: '2026-12-17' }) };
  }
  assert.strictEqual(Coach.homeLine(opening(23, '2026-11-01')).bucket, 'homeRegular');
  assert.strictEqual(Coach.homeLine(opening(7, '2026-11-01')).bucket, 'homeRegular');
  checkPool(Coach.homeLine, opening(7, '2026-12-01'), 'homeNearCount', function (text) {
    assert.match(text, /平板卧推.*单月 8 练/);
  });
  checkPool(Coach.homeLine, opening(9, '2026-12-01'), 'homeNearCount', function (text) {
    assert.match(text, /平板卧推.*第 10 次训练/);
  });
});

check('首组目标遵循逐组处方及器材单位', function () {
  var Coach = require('../source/utils/companion-coach');
  [
    [{ name: '平板卧推', inputType: 'wave', loads: [{ weight: 55, reps: 5 }], weightText: '80', reps: 1, sets: 3 }, '平板卧推 55 kg，首组 5 次'],
    [{ name: '坐姿哑铃推肩', equip: '哑铃', weightText: '27.5', reps: 6, sets: 3 }, '坐姿哑铃推肩 单只 27.5 kg，首组 6 次'],
    [{ name: '引体向上', equip: '负重', weightText: '5', reps: 4, sets: 3 }, '引体向上 外加 5 kg，首组 4 次'],
    [{ name: '引体向上', isBW: true, weightText: '0', reps: 8, sets: 3 }, '引体向上，首组 8 次'],
    [{ name: '单车', isCardio: true, inputType: 'cardio', sets: 1, reps: 20 }, '单车 20 分钟']
  ].forEach(function (row) {
    var ctx = { vm: { items: [row[0]] }, totalRecords: 1, progRecords: 1 };
    checkPool(Coach.homeLine, ctx, 'homeRegular', function (text) { assert.ok(text.includes(row[1]), text); });
  });
});

check('切回应用：计时器、末组、减载和有氧优先，所有候选都不猜测恢复状态', function () {
  var Coach = require('../source/utils/companion-coach');
  function safe(text) { assert.doesNotMatch(text, /回满血|心率回稳|歇得差不多|消息|刷完|呼吸已平|随时开干|直接开/); }
  function resume(it, deload, seconds, expected) {
    var item = Object.assign({ slotId: 'A2_1', name: '平板卧推', done: 1, sets: 5, reps: 3 }, it);
    var ctx = { vm: { items: [item], deload: deload }, returning: true, started: true, restSeconds: seconds };
    checkPool(Coach.homeLine, ctx, expected, safe);
    if (seconds) checkPool(Coach.restLine, {
      returning: true, doneIndex: item.done, totalSets: item.sets, liftName: item.name,
      deload: deload, isCardio: item.isCardio, isAmrapNext: item.amrap, urgent: seconds <= 10,
      targetText: '3', unitWord: '次'
    }, expected, safe);
  }
  resume({}, false, 0, 'homeReturn');
  resume({}, false, 45, 'restReturn');
  resume({}, false, 10, 'restUrgent');
  resume({ done: 4 }, false, 0, 'homeReturn');
  resume({ done: 4 }, false, 45, 'restReturn');
  resume({ done: 4, amrap: true }, false, 0, 'homeReturn');
  resume({ done: 4, amrap: true }, false, 45, 'restReturn');
  resume({ done: 4, amrap: true }, false, 8, 'restUrgentAmrap');
  resume({ done: 4, amrap: true }, true, 45, 'restNormalDeload');
  resume({ done: 4, amrap: true }, true, 8, 'restUrgentDeload');
  resume({ isCardio: true }, false, 0, 'homeStartedPartialCardio');
  resume({ isCardio: true }, false, 45, 'restNormalCardio');
  resume({ isCardio: true }, false, 8, 'restUrgentCardio');
  var next = { vm: { items: [{ name: '单车', isCardio: true, reps: 20, sets: 1 }] }, started: true, returning: true };
  checkPool(Coach.homeLine, next, 'homeNextCardio', function (text) {
    assert.match(text, /单车 20 分钟/);
    assert.doesNotMatch(text, /kg|重量/);
  });
  next.vm = { deload: true, items: [{ name: '平板卧推', weightText: '40', sets: 3, reps: 5 }] };
  checkPool(Coach.homeLine, next, 'homeNextDeload', function (text) {
    assert.match(text, /减载.*平板卧推 40 kg，首组 5 次/);
  });
});

check('只在前台计曝光：预览不推进训练日，同状态刷新复用，切计划仍避重', function () {
  var Coach = require('../source/utils/companion-coach');
  var saved = { recent: { restNormal: ['rn1'] } };
  var store = { get: () => JSON.parse(JSON.stringify(saved)), set: v => { saved = v; } };
  var ctx = { date: '2026-12-17', programId: 'a', day: 'day', slotId: '1', doneIndex: 1,
    totalSets: 5, targetText: '6', liftName: '卧推', picker: Coach.createPicker({ store }) };
  Coach.restLine({ ...ctx, hidden: true });
  Coach.restLine({ ...ctx, editing: true });
  assert.ok(!saved.days);
  Coach.homeLine({ ...ctx, progRecords: 2, totalRecords: 2, vm: { items: [{ name: '卧推', reps: 6, sets: 5 }] } });
  assert.strictEqual(saved.days.length, 0);
  var cue = Coach.restLine(ctx);
  assert.strictEqual(saved.days.length, 1);
  assert.strictEqual(saved.days[0].events.length, 2);
  ctx.picker = Coach.createPicker({ store });
  assert.strictEqual(Coach.restLine(ctx).text, cue.text);
  assert.notStrictEqual(Coach.restLine({ ...ctx, programId: 'b' }).id, cue.id);
  assert.strictEqual(saved.days[0].events.length, 3);
  assert.ok(!JSON.stringify(saved).includes('卧推'));
  var denied = () => { throw new Error('存储不可用'); };
  ctx.picker = Coach.createPicker({ store: { get: denied, set: denied } });
  assert.strictEqual(Coach.restLine(ctx).text, Coach.restLine(ctx).text);
});

check('彩蛋至少隔 52 练，语义优先轮换，相同整句跨池避重', function () {
  var Coach = require('../source/utils/companion-coach');
  var picker = Coach.createPicker({ store: { get() {}, set() {} }, random: () => 0 });
  var pool = [{ id: 'egg', topic: 'fun', tone: 'egg', text: '记数我来' }];
  for (var i = 0; i < 60; i++) pool.push({ id: 'i' + i, topic: 't' + (i % 4), tone: 'normal', text: '普通' + i });
  var last;
  for (var d = 1; d <= 53; d++) {
    var line = picker.pick('test', d + '|slot', pool);
    assert.strictEqual(line.tone === 'egg', d === 1 || d === 53);
    assert.notStrictEqual(line.topic, last);
    last = line.topic;
  }
  assert.strictEqual(picker.snapshot().days.length, 26);
  var alt = picker.pick('other', '53|next', [
    { id: 'same', text: '记数{who}', topic: 'test', tone: 'normal' },
    { id: 'other', text: '我帮你记数', topic: 'test', tone: 'normal' }
  ], { who: '我来' });
  assert.strictEqual(alt.id, 'other');
});

check('开场与换项：同计划历史只填有证据的分句，区间、单只、自重、波浪和有氧不串单位', function () {
  var Coach = require('../source/utils/companion-coach');
  var ctx = { totalRecords: 3, progRecords: 3, date: '2026-12-15', vm: { day: 'A', items: [
    { name: '哑铃卧推', equip: '哑铃', weightText: '12', inputType: 'sets', scheme: { repMin: 8, repMax: 12 } }
  ] }, history: { monthCount: 2, progRecords: 3, forItem: () => ['上次实记 10 kg 单只'] } };
  assert.strictEqual(Coach.targetText(ctx.vm.items[0], 1), '8–12');
  var facts = 0;
  checkPool(Coach.homeLine, ctx, 'homeRegular', function (text) {
    if (text.includes('上次实记')) { facts++; assert.match(text, /单只 12 kg/); }
    else assert.match(text, /卧推 单只 12 kg，首组 8–12 次/);
  });
  assert.ok(facts);
  var bbb = { slotId: 'b', name: '卧推', badge: 'BBB', inputType: 'fixed', sets: 5, reps: 10, weightText: '30' };
  checkPool(Coach.homeLine, { vm: { items: [bbb] }, started: true }, 'homeStartedNext',
    text => assert.match(text, /卧推 BBB 30 kg，首组 10 次/));
  var cardio = { name: '单车', inputType: 'cardio', reps: 40, sets: 1, isCardio: true };
  assert.match(Coach.homeLine({ vm: { items: [cardio] } }).text, /单车 40 分钟/);
  checkPool(Coach.exerciseLine, { item: { ...cardio, preview: { judgment: '未完成' } } }, 'exMiss',
    text => assert.doesNotMatch(text, /次数|公斤|kg|下一组/));
  var wave = { name: '卧推', inputType: 'wave', loads: [{ amrap: false }], preview: { delta: '+2.5', nextWeight: '65' } };
  assert.ok(Coach.quietDay({ items: [wave, bbb] }));
  checkPool(Coach.exerciseLine, { item: wave }, 'exUpgrade', text => assert.match(text, /顶组.*65 kg/));
});

if (failed) { console.error(failed + ' failed'); process.exit(1); }
console.log('companion ok');
