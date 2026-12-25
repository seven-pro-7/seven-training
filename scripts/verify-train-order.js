// node scripts/verify-train-order.js
const assert = require('assert').strict;
const GZ = require('../source/utils/engine');
const Home = require('../source/utils/home-copy');
const order = require('../source/pages/train/order-actions');

const db = GZ.normalize(GZ.defaults(false));
const plan = JSON.stringify(db.days);
const original = db.days[0].slots.map((s) => s.id);
const [a, b, c, d, e] = original;
const ids = (vm) => vm.items.map((it) => it.slotId);
function page(snap) {
  const p = Object.assign({
    programId: GZ.activePid(db), day: 'A1', draft: GZ.blankDraft(db, 'A1'),
    focus: a, data: { orderUndo: false, orderDrag: null },
    setData(patch) { Object.assign(this.data, patch); },
    haptic() {},
    refresh() {
      this.data.vm = this.applyTrainOrder(GZ.buildTrain(db, { day: this.day, draft: this.draft }));
      this.snap = GZ.packOpenSession(this);
    }
  }, order);
  if (snap) assert.ok(GZ.applyOpenSession(p, JSON.parse(JSON.stringify(snap))));
  p.refresh();
  return p;
}
function touch(slot, y) {
  const point = { clientX: 80, clientY: y };
  return { currentTarget: { dataset: { slot } }, touches: [point], changedTouches: [point] };
}
function hold(p, slot, y) {
  p.onOrderStart(touch(slot, y));
  p.onOrderHold(touch(slot, y));
}
function move(p, slot, y, end) {
  hold(p, slot, y);
  p.onOrderMove(touch(slot, end));
  p.onOrderEnd(touch(slot, end));
}

// 模拟已经滚过一屏、首行展开、其余行高 80px 的原生列表。测量用视口坐标。
let active, scroll = 430, defer = false, lateResult;
const timers = new Map();
const saved = { wx: global.wx, setTimeout, clearTimeout };
global.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn; };
global.clearTimeout = (fn) => timers.delete(fn);
function tick(ms) {
  for (const [fn, delay] of Array.from(timers)) {
    if (delay <= ms) { timers.delete(fn); fn(); }
  }
}
global.wx = {
  getWindowInfo: () => ({ windowHeight: 546 }),
  pageScrollTo({ scrollTop, complete }) { scroll = Math.min(scrollTop, 446); complete(); },
  createSelectorQuery() {
    const results = [];
    return {
      selectAll(selector) {
        assert.equal(selector, '.order-row');
        return { boundingClientRect: () => results.push(ids(active.data.vm).map((slot, i) => ({
          dataset: { slot }, top: (i ? 110 + i * 80 : 70) + 430 - scroll, height: i ? 80 : 120
        }))) };
      },
      selectViewport() { return { scrollOffset: () => results.push({ scrollTop: scroll }) }; },
      exec(cb) { if (defer) lateResult = () => cb(results); else cb(results); }
    };
  }
};

try {
  const p = active = page();
  const first = touch(a, 130);
  p.onOrderStart(first);
  p.onOrderEnd(first);
  assert.equal(p.ignoreOrderTap(first), false);
  p.onOrderStart(first);
  p.onOrderMove(touch(a, 148));
  p.onOrderHold(first);
  assert.equal(p.data.orderDrag, null, '普通滚动不接管');
  hold(p, a, 130);
  p.onOrderEnd(first);
  assert.ok(p.ignoreOrderTap(first));
  assert.equal(p.data.orderUndo, false);
  assert.equal(GZ.sessionTouched(p.snap), false);
  defer = true;
  hold(p, a, 130);
  p.onOrderCancel();
  lateResult();
  defer = false;
  assert.equal(p.data.orderDrag, null, '取消后异步测量不能重新起拖');
  hold(p, a, 130);
  p.onOrderMove({ touches: [first.touches[0], first.touches[0]] });
  p.onOrderEnd(touch(a, 410));
  assert.deepEqual(ids(p.data.vm), original, '多指不能提交');
  hold(p, e, 470);
  p.onOrderMove(touch(e, 455));
  assert.equal(scroll, 430, '从底部向上拖不应向下滚');
  p.onOrderMove(touch(e, 60));
  assert.equal(p.data.orderDrag.before, a);
  assert.equal(scroll, 414);
  p.onOrderCancel();
  assert.equal(timers.size, 0, '取消拖动立即停止边缘滚动');
  scroll = 430;

  hold(p, b, 230);
  p.onOrderMove(touch(b, 410));
  assert.equal(p.data.orderDrag.after, d);
  assert.deepEqual(ids(p.data.vm), original, '松手前不改变列表或草稿');
  p.onOrderEnd(touch(b, 410));
  const ordered = [a, c, d, b, e];
  assert.deepEqual(ids(p.data.vm), ordered);
  assert.equal(p.focus, a);
  assert.ok(p.ignoreOrderTap(touch(b, 410)));
  p.onOrderStart(touch(b, 390));
  p.onOrderEnd(touch(b, 390));
  assert.equal(p.ignoreOrderTap(touch(b, 390)), false, '拖完立刻再点仍能选择');
  p.refresh();
  assert.equal(Home.nextExercise(p.data.vm, a).slotId, c);
  assert.ok(GZ.sessionTouched(p.snap), '只改顺序也能恢复草稿');
  const snap = p.snap;
  assert.deepEqual(snap.orderByDay, { A1: ordered });
  p.onOrderUndo();
  assert.deepEqual(ids(p.data.vm), original);
  assert.equal(GZ.sessionTouched(p.snap), false, '撤回唯一改动后仍是空草稿');

  const q = active = page(snap);
  assert.deepEqual(ids(q.data.vm), ordered);
  assert.equal(q.data.orderUndo, false, '撤销提示不进档案');
  q.draft[a].v = 5;
  q.draft[d].w = 42;
  q.refresh();
  assert.equal(q.data.vm.items.find((it) => !it.skip && !it.logged).slotId, c);
  move(q, b, 390, 100);
  assert.deepEqual(ids(q.data.vm), [b, a, c, d, e]);
  q.onOrderUndo();
  assert.deepEqual(ids(q.data.vm), ordered);
  assert.equal(q.draft[d].w, 42);
  assert.equal(q.draft[a].v, 5);
  assert.deepEqual(snap.orderByDay.A1, ordered);
  q.orderByDay.B1 = ['B1_2', 'B1_1'];
  q.resetTrainOrder('A1');
  q.refresh();
  assert.deepEqual(ids(q.data.vm), original, '新课回到计划顺序');
  assert.deepEqual(q.orderByDay.B1, ['B1_2', 'B1_1']);

  hold(q, a, 130);
  q.onOrderMove(touch(a, 462));
  assert.equal(q.data.orderDrag.after, d);
  tick(32);
  assert.equal(q.data.orderDrag.after, e, '停在边缘也会继续滚动并更新落点');
  q.onOrderEnd(touch(a, 462));
  assert.deepEqual(ids(q.data.vm), [b, c, d, e, a]);
  tick(5000);
  assert.equal(q.data.orderUndo, false);
  q.onOrderUndo();
  assert.deepEqual(ids(q.data.vm), [b, c, d, e, a], '超时后不再撤销');
  scroll = 430;
  hold(q, c, 230);
  q.programId = 'another-plan';
  q.resetTrainOrder();
  q.onOrderEnd(touch(c, 410));
  q.onOrderUndo();
  q.refresh();
  assert.deepEqual(ids(q.data.vm), original, '同槽位新计划不接收旧手势、顺序或撤销');
  assert.deepEqual(q.orderByDay, {});
  assert.equal(timers.size, 0);

  assert.equal(GZ.sessionTouched({ orderByDay: { A1: [null, a, a, ''] } }), false);
  q.orderByDay.A1 = [c, c, 'gone', b];
  const items = [a, b, c, 'new'].map((slotId) => ({ slotId, name: '同名动作' }));
  assert.deepEqual(q.applyTrainOrder({ day: 'A1', items }).items, [items[2], items[1], items[0], items[3]]);
  assert.deepEqual(q.applyTrainOrder({ day: 'A1', items, locked: true }).items, items);
  assert.deepEqual(q.applyTrainOrder({ day: 'A1', items, editing: true }).items, items);
  assert.equal(JSON.stringify(db.days), plan);
  assert.equal(db.records.length, 0);
  console.log('ok  长按排序、滚动/点击防误触、撤销、推进、草稿恢复和计划隔离');
} finally {
  Object.assign(global, saved);
}
