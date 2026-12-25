// 只重排 buildTrain 的显示结果。训练状态、焦点和撤销都用 slotId，不用行号/动作名。
const SLOP = 8;
const UNDO_MS = 5000;

function slots(vm) { return vm.items.map((it) => it.slotId); }
function same(a, b) { return a.length === b.length && a.every((id, i) => id === b[i]); }
function editable(page) {
  const vm = page.data.vm;
  return vm && vm.day === page.day && !vm.locked && !vm.editing && !page.recordId &&
    !page.data.groupEditor && !page.data.guideSheet && !page.data.result && !page._hidden && vm.items.length > 1;
}
function current(page, op) {
  return editable(page) && op.pid === page.programId && op.day === page.day &&
    op.draft === page.draft && same(op.ids, slots(page.data.vm));
}
function dismissUndo(page) {
  clearTimeout(page._orderUndoTimer);
  page._orderUndo = null;
  if (page.data.orderUndo) page.setData({ orderUndo: false });
}
function release(page) {
  const p = page._orderPress;
  if (!p) return;
  clearTimeout(p.timer);
  page._orderPress = null;
  if (page.data.orderDrag) page.setData({ orderDrag: null });
}

// 行高随展开、换动作等变化。固定住长按时的布局，用实际滚动增量换算指尖位置；
// 拖动过程中不换 DOM 顺序，避免丢掉原触点和输入框状态。
function draw(page, p) {
  const dy = Math.round(p.y - p.startY + p.scroll - p.startScroll);
  if (p.dy === dy) return;
  p.dy = dy;
  const y = p.startY + dy;
  let to = p.from;
  while (to > 0 && y < p.centers[to - 1]) to--;
  while (to < p.ids.length - 1 && y > p.centers[to + 1]) to++;
  p.to = to;
  page.setData({ orderDrag: {
    slot: p.slot, dy,
    before: to < p.from ? p.ids[to] : '',
    after: to > p.from ? p.ids[to] : ''
  } });
}

function edgeScroll(page, p) {
  if (p.scrolling || !wx.pageScrollTo || !p.height) return;
  // 在边缘按住，或从边缘向屏内拖时，不要向反方向滚动。
  const up = p.y < p.top && p.y <= p.startY - SLOP;
  const down = p.y > p.bottom && p.y >= p.startY + SLOP;
  const step = up ? -16 : down ? 16 : 0;
  if (!step || (step < 0 && p.scroll <= 0)) return;
  p.scrolling = true;
  wx.pageScrollTo({
    scrollTop: Math.max(0, p.scroll + step), duration: 0,
    complete() {
      if (page._orderPress !== p) return;
      p.timer = setTimeout(() => {
        const query = wx.createSelectorQuery();
        query.selectViewport().scrollOffset();
        query.exec(([viewport]) => {
          if (page._orderPress !== p) return;
          p.scrolling = false;
          if (!viewport || viewport.scrollTop === p.scroll) return;
          p.scroll = viewport.scrollTop;
          draw(page, p);
          edgeScroll(page, p);
        });
      }, 32);
    }
  });
}

module.exports = {
  applyTrainOrder(vm) {
    if (!vm || !vm.items || vm.locked || vm.editing || this.recordId) return vm;
    const saved = this.orderByDay && this.orderByDay[vm.day];
    if (!Array.isArray(saved)) return vm;
    const base = slots(vm);
    // 去掉已删除的槽，新增槽按计划顺序补到末尾。保留原对象上的所有记组字段。
    const remaining = new Map(vm.items.map((it) => [it.slotId, it]));
    const ordered = [];
    saved.forEach((id) => {
      if (remaining.has(id)) {
        ordered.push(remaining.get(id));
        remaining.delete(id);
      }
    });
    remaining.forEach((it) => ordered.push(it));
    vm.items = ordered;
    const ids = slots(vm);
    if (same(ids, base)) delete this.orderByDay[vm.day];
    else this.orderByDay[vm.day] = ids;
    return vm;
  },

  clearOrderGesture() {
    release(this);
    dismissUndo(this);
    this._orderTap = null;
  },
  resetTrainOrder(day) {
    this.clearOrderGesture();
    if (!day) this.orderByDay = {};
    else if (this.orderByDay) delete this.orderByDay[day];
  },
  ignoreOrderTap(e) {
    const tap = this._orderTap;
    return !!(e && tap && tap.slot === e.currentTarget.dataset.slot && Date.now() < tap.until);
  },
  onOrderStart(e) {
    this._orderTap = null; // 新一次按下立即允许普通点击
    if (this._orderPress || e.touches.length !== 1) return this.onOrderCancel();
    if (!editable(this)) return;
    const t = e.touches[0], slot = e.currentTarget.dataset.slot;
    const ids = slots(this.data.vm), from = ids.indexOf(slot);
    if (from < 0) return;
    this._orderPress = {
      slot, from, ids, day: this.day, pid: this.programId, draft: this.draft,
      startX: t.clientX, startY: t.clientY, y: t.clientY
    };
  },
  onOrderHold(e) {
    const p = this._orderPress;
    if (!p || p.held || p.slot !== e.currentTarget.dataset.slot || !current(this, p)) return;
    p.held = true;
    dismissUndo(this);
    this.setData({ orderDrag: { slot: p.slot, dy: 0, before: '', after: '' } });
    const query = wx.createSelectorQuery();
    query.selectAll('.order-row').boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec(([rows, viewport]) => {
      if (this._orderPress !== p) return;
      if (!current(this, p) || !viewport || !rows || rows.length !== p.ids.length ||
          rows.some((row, i) => !row.dataset || row.dataset.slot !== p.ids[i])) return this.onOrderCancel();
      p.centers = rows.map((row) => row.top + row.height / 2);
      p.startScroll = p.scroll = viewport.scrollTop;
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      p.height = win.windowHeight;
      p.top = (this.data.topInset || 44) + 32;
      p.bottom = p.height - 96 - (win.safeArea ? win.screenHeight - win.safeArea.bottom : 0);
      this.haptic('light');
      draw(this, p);
      edgeScroll(this, p);
    });
  },
  onOrderMove(e) {
    const p = this._orderPress;
    if (!p) return;
    if (e.touches.length !== 1) return this.onOrderCancel();
    const t = e.touches[0];
    p.y = t.clientY;
    // 普通滑动全程交给页面，不用 catchtouchmove 拦截。
    if (!p.held && (Math.abs(t.clientX - p.startX) >= SLOP || Math.abs(p.y - p.startY) >= SLOP)) {
      return this.onOrderCancel();
    }
    if (!p.centers) return;
    draw(this, p);
    edgeScroll(this, p);
  },
  onOrderCancel() {
    const p = this._orderPress;
    if (p) this._orderTap = { slot: p.slot, until: Date.now() + 450 };
    release(this);
  },
  onOrderEnd(e) {
    const p = this._orderPress;
    if (!p || !p.held) return release(this);
    const last = e.changedTouches && e.changedTouches[0];
    if (p.centers && last && Number.isFinite(last.clientY)) {
      p.y = last.clientY;
      draw(this, p);
    }
    this.onOrderCancel();
    if (!p.centers || p.from === p.to || !current(this, p)) return;
    const ids = p.ids.slice();
    ids.splice(p.from, 1);
    ids.splice(p.to, 0, p.slot);
    if (!this.orderByDay) this.orderByDay = {};
    const previous = this.orderByDay[p.day];
    this.orderByDay[p.day] = ids;
    this._orderUndo = { pid: p.pid, day: p.day, draft: p.draft, ids, previous };
    this.setData({ orderUndo: true });
    this._orderUndoTimer = setTimeout(() => dismissUndo(this), UNDO_MS);
    this.refresh(); // 走今天页原有的 persistOpen，不修改计划或训练记录
  },
  onOrderUndo() {
    const undo = this._orderUndo;
    dismissUndo(this);
    if (!undo || !current(this, undo)) return;
    if (undo.previous) this.orderByDay[undo.day] = undo.previous;
    else delete this.orderByDay[undo.day];
    this.refresh();
  }
};
