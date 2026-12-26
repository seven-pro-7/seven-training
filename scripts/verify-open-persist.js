/**
 * 进行中的训练草稿：未提交的次数、重量、末组、快速菜单和换动作选择要能写进 training_open_v1 再读回来。
 * 空白草稿仍然不能盖住上一次没写完的内容。
 * 运行：node scripts/verify-open-persist.js
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var GZ = require('../source/utils/engine.js');

var failed = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function blank(day) {
  var db = GZ.normalize(GZ.defaults(false));
  return {
    day: day || 'A1',
    draft: GZ.blankDraft(db, day || 'A1'),
    drafts: {},
    date: GZ.today(),
    bw: '',
    note: ''
  };
}
function roundTrip(t) {
  var snap = GZ.packOpenSession(t);
  assert.strictEqual(GZ.sessionTouched(snap), true, 'should be touched');
  var back = { result: { title: '不应恢复' }, celebrate: { line: '不应庆祝' } };
  assert.strictEqual(GZ.applyOpenSession(back, snap), true);
  assert.strictEqual(back.result, null);
  assert.strictEqual(back.celebrate, null);
  return back;
}

check('空白草稿、只选中末组、只打开弹层和未改动默认预填都不算填写', function () {
  var t = blank();
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession(t)), false);
  assert.strictEqual(GZ.applyOpenSession({}, GZ.packOpenSession(t)), false);
  t.draft.A1_1 = { v: null, done: 0, pending: { reps: 3, weight: 60 } };
  t.log = { slot: 'A1_1', screen: 'work', hold: 4, holdReps: '', iconHint: true };
  t.gate = { slot: 'A1_1', index: 4 };
  t.gates = { A1_1: '   ' };
  t.miss = { slot: 'A1_1', values: ['', ''] };
  t.missBuffer = { A1_1: ['', ''] };
  t.open = true;
  t.menu = true;
  t.focus = 'A1_1';
  t.swap = { show: true, slotId: 'A1_1', sel: '', q: '', weight: '100' };
  t.rest = { until: Date.now() + 60000, total: 60, slot: 'A1_1' };
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession(t)), false);
  assert.strictEqual(GZ.applyOpenSession({ day: 'keep' }, GZ.packOpenSession(t)), false);
});

check('编辑历史记录与进行中同日草稿隔离，且保留 programId 与更正失败类型', function () {
  var t = blank('A1');
  t.programId = 'p1';
  t.drafts = { A1: { A1_1: { v: null, done: 1, groups: [{ reps: 3, weight: 60 }] } } };
  t.recordId = 'rec_old';
  t.draft = { A1_1: { v: 10, done: 5 }, A1_2: { v: '完成', done: 3 } };
  t.log = { slot: 'A1_1', screen: 'fail', fail: { kind: 'correct', index: 0, reps: 4, weight: 60 } };
  var back = roundTrip(t);
  assert.strictEqual(back.programId, 'p1');
  assert.strictEqual(back.recordId, 'rec_old');
  assert.strictEqual(back.draft.A1_1.v, 10);
  assert.strictEqual(back.drafts.A1.A1_1.v, null);
  assert.strictEqual(back.drafts.A1.A1_1.groups.length, 1);
  assert.strictEqual(back.log.fail.kind, 'correct');
});

check('点末组图标后填的实际次数会留下，刷新后还在这一组', function () {
  var t = blank();
  t.log = { slot: 'A1_1', screen: 'work', hold: 4, holdReps: '12', iconHint: true };
  var back = roundTrip(t);
  assert.strictEqual(back.log.slot, 'A1_1');
  assert.strictEqual(back.log.screen, 'work');
  assert.strictEqual(back.log.hold, 4);
  assert.strictEqual(back.log.holdReps, '12');
  assert.strictEqual(back.log.iconHint, true);
  assert.strictEqual(back.day, 'A1');
});

check('实际次数 0 也要留下', function () {
  var t = blank();
  t.log = { slot: 'A1_1', hold: 4, holdReps: 0, screen: 'work' };
  var back = roundTrip(t);
  assert.strictEqual(back.log.holdReps, '0');
  t.log.holdReps = '0';
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession(t)), true);
});

check('列表末组输入、未完成各组和详情门禁次数会留下', function () {
  var t = blank();
  t.gate = { slot: 'A1_1', index: 4 };
  t.gates = { A1_1: '15' };
  var back = roundTrip(t);
  assert.strictEqual(back.gates.A1_1, '15');
  assert.strictEqual(back.gate.index, 4);
  var miss = blank();
  miss.miss = { slot: 'A1_2', values: ['10', '0', ''] };
  miss.missBuffer = { A1_2: ['10', '0', ''] };
  back = roundTrip(miss);
  assert.deepStrictEqual(back.miss.values, ['10', '0', '']);
  assert.deepStrictEqual(back.missBuffer.A1_2, ['10', '0', '']);
  var gate = blank();
  gate.log = { slot: 'A1_1', screen: 'gate', gateReps: '9' };
  back = roundTrip(gate);
  assert.strictEqual(back.log.screen, 'gate');
  assert.strictEqual(back.log.gateReps, '9');
});

check('未提交的重量、更正和已记下的组会留下', function () {
  var t = blank();
  t.draft.A1_1 = { v: null, done: 0, pending: { reps: '', weight: 62.5, weightTouched: true } };
  var back = roundTrip(t);
  assert.strictEqual(back.draft.A1_1.pending.weight, 62.5);
  assert.strictEqual(back.draft.A1_1.pending.weightTouched, true);
  var logged = blank();
  logged.draft.A1_1 = {
    v: null, done: 1,
    groups: [{ reps: 3, weight: 60 }],
    pending: { reps: 4, weight: 60, touched: true },
    correctPending: { reps: 2, weight: 60, touched: true }
  };
  back = roundTrip(logged);
  assert.strictEqual(back.draft.A1_1.groups[0].reps, 3);
  assert.strictEqual(back.draft.A1_1.pending.reps, 4);
  assert.strictEqual(back.draft.A1_1.correctPending.reps, 2);
  logged.log = { slot: 'A1_1', screen: 'correct', correct: 0 };
  back = roundTrip(logged);
  assert.strictEqual(back.log.screen, 'correct');
  assert.strictEqual(back.log.correct, 0);
});

check('清空了的次数只要用户改过，就不算空白', function () {
  var t = blank();
  t.draft.A1_1 = { v: null, done: 0, pending: { reps: '', touched: true } };
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession(t)), true);
});

check('换动作时选中的动作、搜索和改过的起始重量会留下', function () {
  var t = blank();
  t.swap = { show: true, slotId: 'A1_1', sel: '前蹲', q: '蹲', scope: 'once', weight: '70', weightTouched: true, fit: 'plan' };
  var back = roundTrip(t);
  assert.strictEqual(back.swap.show, true);
  assert.strictEqual(back.swap.sel, '前蹲');
  assert.strictEqual(back.swap.q, '蹲');
  assert.strictEqual(back.swap.weight, '70');
  assert.strictEqual(back.swap.weightTouched, true);
});

check('写入失败时要重试的次数会留下', function () {
  var t = blank();
  t.log = { slot: 'A1_1', screen: 'fail', holdReps: '', fail: { index: 4, reps: 8, weight: 100 }, retryBatch: { batch: [{ index: 4, reps: 8, weight: 100 }] } };
  var back = roundTrip(t);
  assert.strictEqual(back.log.fail.reps, 8);
  assert.strictEqual(back.log.retryBatch.batch[0].reps, 8);
  var list = blank();
  list.quickRetry = { slot: 'A1_2', actuals: ['6', '6', '5'] };
  back = roundTrip(list);
  assert.deepStrictEqual(back.quickRetry.actuals, ['6', '6', '5']);
});

check('体重、备注、非今天的日期、已记组仍然算填写', function () {
  assert.strictEqual(GZ.sessionTouched(GZ.packOpenSession({ day: 'A1', draft: { A1_1: { v: 5, done: 1 } }, date: GZ.today(), bw: '', note: '' })), true);
  assert.strictEqual(GZ.sessionTouched({ bw: '70', date: GZ.today(), drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ note: '睡得少', date: GZ.today(), drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ date: '2000-01-01', drafts: {} }), true);
  assert.strictEqual(GZ.sessionTouched({ recordId: 'abc', date: GZ.today(), drafts: {} }), true);
  var t = blank();
  t.bw = '71.5';
  t.note = '肩紧';
  t.menu = true;
  t.open = true;
  t.focus = 'A1_2';
  var back = roundTrip(t);
  assert.strictEqual(back.bw, '71.5');
  assert.strictEqual(back.note, '肩紧');
  assert.strictEqual(back.menu, true);
  assert.strictEqual(back.open, true);
  assert.strictEqual(back.focus, 'A1_2');
});

check('空白快照不会盖住已经填过的那一份', function () {
  var kept = GZ.packOpenSession(Object.assign(blank(), { log: { slot: 'A1_1', hold: 4, holdReps: '12', screen: 'work' } }));
  kept.savedAt = 10;
  var newerBlank = GZ.packOpenSession(blank());
  newerBlank.savedAt = 99;
  assert.strictEqual(GZ.pickOpenSession(newerBlank, kept).log.holdReps, '12');
  assert.strictEqual(GZ.pickOpenSession(kept, newerBlank).log.holdReps, '12');
  assert.strictEqual(GZ.pickOpenSession(null, newerBlank), null);
});

check('小程序离开训练页和隐藏前会先收下输入', function () {
  var host = require('./verify-inline-training');
  var page = host.mount('sl5x5'), slot = page.focus;
  page.onQmDot(host.event(slot, { i: 0 }));
  page.openGroupEditor(host.event(slot, { i: 0 }));
  page.onGroupInput(host.event(slot, { k: 'reps' }, '0'));
  page.onGroupInput(host.event(slot, { k: 'weight' }, '42.5'));
  page.onHide();
  var saved = require('../source/utils/store').loadOpen().drafts[page.day][slot];
  assert.strictEqual(saved.correctPending.reps, '0');
  page.onUnload();
  page = host.mount();
  assert.strictEqual(page.data.groupEditor.weight, '42.5');
  assert.strictEqual(page.data.groupEditor.reps, '0');
  assert.strictEqual(page.data.groupEditor.i, 0);
  assert.strictEqual(page.data.groupEditor.correcting, true);
  assert.strictEqual(page.entry(slot).groups.length, 1);
  page.closeGroupEditor();
  page.onUnload();
  page = host.mount();
  assert.strictEqual(page.data.groupEditor, null);
  page.onUnload();
});

check('旧版批量补齐未提交的末组次数能恢复，取消后不补记', function () {
  var host = require('./verify-inline-training');
  var store = require('../source/utils/store');
  var page = host.mount('gzclp');
  var slot = page.focus;
  var last = page.data.qm.sets - 1;
  page.onQmDot(host.event(slot, { i: 0 }));
  page.onUnload();
  var snap = store.loadOpen();
  snap.open = false;
  snap.gate = { slot: slot, index: last };
  snap.gates = { [slot]: '0' };
  store.saveOpen(snap);
  page = host.mount();
  assert.strictEqual(page.data.lastSet.index, last);
  assert.strictEqual(page.data.lastSet.reps, '0');
  assert.strictEqual(page.data.groupEditor, null);
  page.onQmGateCancel();
  assert.strictEqual(page.entry(slot).groups.length, 1);
  assert.ok(page.data.exBlocks.every(row => row.qm.dots.length === row.item.sets));
  page.onUnload();
  page = host.mount();
  assert.strictEqual(page.data.lastSet, null);
  page.onQmAll(host.event(slot));
  page.onQmGateReps(host.event(slot, {}, '8'));
  page.onUnload();
  page = host.mount();
  assert.strictEqual(page.data.lastSet.reps, '8');
  assert.strictEqual(page.entry(slot).groups.length, 1);
  page.onQmGateSave(host.event(slot));
  assert.strictEqual(page.entry(slot).groups[last].reps, 8);
  assert.strictEqual(store.loadOpen().gate, null);
  page.onUnload();
});

check('批量补齐后满草稿重开仍待提交，可撤销末组并重新记录', function () {
  var host = require('./verify-inline-training');
  var store = require('../source/utils/store');
  var page = host.mount('sl5x5');
  var items = page.data.vm.items;
  var last = items[items.length - 1];
  var dot = host.event(last.slotId, { i: last.sets - 1 });
  function ready() {
    assert.strictEqual(page.data.home.mode, 'ready');
    assert.strictEqual(page.data.home.showFoot, true);
    assert.ok(!page.data.result && !page.data.celebrate && !page.data.groupEditor);
    assert.strictEqual(store.load().records.length, 0);
    var saved = store.loadOpen().drafts[page.day];
    items.forEach(function (it, i) {
      assert.strictEqual(saved[it.slotId].groups.length, it.sets);
      assert.deepStrictEqual(page.entry(it.slotId).groups, saved[it.slotId].groups);
      assert.strictEqual(page.data.exBlocks[i].qm.dots.filter(d => d.done).length, it.sets);
    });
  }
  items.forEach(it => page.onQmAll(host.event(it.slotId)));
  ready();
  page.onUnload();
  page = host.mount();
  page.onShow();
  ready();
  page.onQmDot(dot);
  assert.strictEqual(page.entry(last.slotId).groups.length, last.sets - 1);
  assert.strictEqual(page.data.home.showFoot, false);
  assert.notStrictEqual(page.data.home.mode, 'ready');
  page.onSubmit();
  assert.strictEqual(store.load().records.length, 0, '撤销后不能提交未满草稿');
  page.onQmDot(dot);
  ready();
  page.onSubmit();
  assert.ok(page.data.result);
  assert.strictEqual(store.load().records.length, 1);
  assert.ok(!store.loadOpen());
  page.onUnload();
});

check('跨天完成训练必须按实际完成当天日期落库，不沿用隔夜内存或草稿中的旧日期', function () {
  var mini = fs.readFileSync(path.join(__dirname, '../source/pages/train/train.js'), 'utf8');

  // 小程序：新建训练保存取 GZ.today()，仅编辑历史沿用原日期；onShow 与 refresh 同步当天日期
  var miniSave = mini.slice(mini.indexOf('\n  save() {'), mini.indexOf('\n  dismissResult()'));
  assert.ok(miniSave.indexOf('const saveDate = this.recordId ? (this.date || this.data.date || GZ.today()) : GZ.today();') > 0);
  assert.ok(miniSave.indexOf('date: saveDate') > 0);
  var miniShow = mini.slice(mini.indexOf('onShow() {'), mini.indexOf('onHide()'));
  assert.ok(miniShow.indexOf('this.syncToday()') > 0);

  // 端到端校验：2026-12-10 完成的记录在计划页进度格中严格显示 12/10
  var db = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(db, { date: '2026-12-10', day: 'A1', entries: { A1_1: { v: 5, w: 60 }, A1_2: { v: '完成', w: 50 }, A1_3: { v: '完成', w: 35 }, A1_4: { v: 18, w: 15 }, A1_5: { v: 18, w: 5 } } });
  var plan = GZ.buildPlan(db);
  var cell = plan.rows[0].cells[0];
  assert.strictEqual(cell.status, 'done');
  assert.strictEqual(cell.date, '12-10');
  assert.strictEqual(cell.dateShort, '12/10');
});

if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
console.log('\nopen persist ok');
