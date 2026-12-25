// 今天页只顺序记组。目标留在草稿里；已做组的实际数据只通过更正修改。
const SL = require('../../utils/set-log.js');
const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const authGate = require('../../utils/auth-gate.js');

function toast(title) { wx.showToast({ title, icon: 'none' }); }

function ready(page, resume) {
  if (page._writing || page._saving || page._groupConfirm || page.data.closeConfirm) return false;
  const { programId, day } = page;
  return authGate.requireLogin(page, () => {
    if (page.programId === programId && page.day === day) resume();
  }, {
    title: '记录训练组前，请先微信登录',
    reason: '登录微信后，每次训练组与加重进度都会自动保存'
  });
}

function current(page, slot) {
  const vm = page.data.vm;
  if (!vm || vm.locked || page.data.result) return null;
  const it = vm.items.find((item) => item.slotId === slot);
  if (!it || it.skip) return null;
  const en = SL.migrate(page.entry(slot), it);
  return { it, en, done: en.groups.length, vm };
}

function canChangePlan(page, vm, it, en) {
  return !!it.canAdjust && !page.recordId && !vm.editing && !vm.deload && !it.editing &&
    !it.trial && !it.sub && !en.ex && !it.changed && !it.isBW && !it.isCardio &&
    it.inputType !== 'wave' && it.inputType !== 'deload' && !(it.scheme && it.scheme.link);
}

// 确认后先核对活动计划及处方，避免同模板的另一个计划复用 slotId。
// db 是 store.load 返回的副本，只有草稿落盘成功才允许写回。
function preparePlan(page, editor, weight) {
  const db = page.db();
  if (!GZ.canTrain(db) || GZ.activePid(db) !== editor.programId || !GZ.dayById(db, editor.day)) return null;
  const vm = GZ.buildTrain(db, { day: editor.day, deload: page.deload });
  const it = vm.items.find((item) => item.slotId === editor.slot);
  if (!it || vm.locked || vm.week !== editor.week || it.name !== editor.name ||
      !canChangePlan(page, vm, it, page.entry(editor.slot))) return null;
  const result = GZ.adjustSlot(db, editor.day, editor.slot, weight, { syncSiblings: false });
  return result.error ? null : () => !result.changed || store.save(db);
}

// replaceEntry 原地替换，必须先留一份旧值。先存草稿，再写已确认的计划。
function persist(page, slot, next, afterPersist) {
  const before = Object.assign({}, page.entry(slot));
  const actuals = page._missBuffer && page._missBuffer[slot];
  page.replaceEntry(slot, next);
  const saved = page.persistOpen();
  if (saved && (!afterPersist || afterPersist())) return true;
  page.replaceEntry(slot, before);
  if (actuals) page._missBuffer[slot] = actuals;
  if (saved) page.persistOpen();
  toast('未能保存，请重试');
  return false;
}

function open(page, ctx, i, scope) {
  const { it, en, done, vm } = ctx;
  if (!Number.isInteger(i) || i < 0 || i >= it.sets) return;
  const target = SL.groupTarget(it, en, i);
  const logged = en.groups[i];
  const actual = !logged && i === done && (it.isCardio || target.amrap);
  const weight = logged ? logged.weight : target.weight;
  const canRemaining = i === done && (i + 1 < it.sets || (!!it.trial && scope === 'remaining')) &&
    !!it.canAdjust && it.inputType !== 'wave';
  const canPlan = i === done && canChangePlan(page, vm, it, en);
  const labels = [];
  for (let n = 0; n < it.sets; n++) {
    labels.push('第 ' + (n + 1) + ' 组 · ' + (n < done ? '已记' : n === done ? '当前' : '待练'));
  }
  page.setData({ groupEditor: {
    slot: it.slotId, name: it.name, i, done, labels, day: vm.day, week: vm.week,
    programId: page.programId, recordId: page.recordId || '', correcting: !!logged, future: i > done,
    weight: it.trial && !(weight > 0) ? '' : String(weight),
    reps: logged ? String(logged.reps) : actual ? '' : String(target.reps),
    actual, goal: target.text, unit: it.unitText || 'kg', repsUnit: it.isCardio ? '分钟' : '次',
    canWeight: !it.isCardio && !it.isBW && (it.canAdjust || it.inputType === 'wave'),
    canRemaining, canPlan, scope: canRemaining && scope === 'remaining' ? 'remaining' : 'one',
    onsite: !!(it.trial && !it.trial.weight && !en.w && i === done),
    error: ''
  } });
}

function editorContext(page, editor) {
  const ctx = current(page, editor.slot);
  if (ctx && page.programId === editor.programId && (page.recordId || '') === editor.recordId &&
      ctx.vm.day === editor.day && ctx.vm.week === editor.week &&
      ctx.it.name === editor.name && ctx.done === editor.done && editor.i < ctx.it.sets) return ctx;
  page.closeGroupEditor();
  toast('训练已变化，请重新选择');
  return null;
}

function submit(page, log, confirmed) {
  const ed = page.data.groupEditor;
  if (!ed || (ed.future && log) || (ed.correcting && !log)) return;
  if (!ready(page, () => submit(page, log, false))) return;
  const ctx = editorContext(page, ed);
  if (!ctx) return;
  const { it, en, vm } = ctx;
  const plan = ed.scope === 'plan';
  if (plan && (!ed.canPlan || !canChangePlan(page, vm, it, en))) return;
  const weight = Number(ed.weight);
  const reps = Number(ed.reps);
  const cap = SL.repCap(it.inputType);
  if (ed.canWeight && (!/^\d+(\.\d{1,2})?$/.test(ed.weight) || !Number.isFinite(weight) ||
      ((it.trial || plan) && weight <= 0))) {
    return page.setData({ 'groupEditor.error': '请填写有效重量，最多两位小数' });
  }
  const weightOnly = !log && ed.actual && ed.canWeight && ed.reps === '';
  if (!weightOnly && (!/^\d+$/.test(ed.reps) || reps > cap)) {
    return page.setData({ 'groupEditor.error': '请填写 0–' + cap + ' 之间的整数（' + ed.repsUnit + '）' });
  }
  const closes = log && !ed.correcting && !vm.editing && ed.i === it.sets - 1 && SL.othersSettled(vm.items, ed.slot);
  if ((plan || closes) && !confirmed) {
    page._groupConfirm = true;
    const change = plan ? `${ed.name}本次剩余组和当前训练日的计划重量将改为 ${weight} ${ed.unit}，已记组不变。` : '';
    wx.showModal({
      title: plan ? '调整计划重量？' : '完成本次训练？',
      content: change + (closes ? '记下这组后将完成本次训练。' : ''),
      confirmText: plan ? '确认调整' : '确认记下',
      success: (res) => {
        page._groupConfirm = false;
        if (res.confirm && page.data.groupEditor === ed) submit(page, log, true);
      },
      fail: () => { page._groupConfirm = false; }
    });
    return;
  }
  const afterPersist = plan ? preparePlan(page, ed, weight) : null;
  if (plan && !afterPersist) {
    page.closeGroupEditor();
    page.refresh();
    return toast('计划已变化，请重新选择');
  }
  const group = {
    index: ed.i, reps: weightOnly ? SL.groupTarget(it, en, ed.i).reps : reps, weight, scope: ed.scope
  };
  if (log && !ed.correcting) {
    if (page.applyHomeBatch(it, [group], afterPersist)) page.closeGroupEditor();
    return;
  }
  const next = ed.correcting
    ? SL.correctGroup(en, it, ed.i, reps, weight, { oneOnly: true })
    : SL.setGroupTarget(en, it, ed.i, group);
  if (!next || !persist(page, ed.slot, next, afterPersist)) return;
  page.closeGroupEditor();
  page.refresh();
  toast(ed.correcting ? '已更正本组' : plan ? '已调整计划重量' : '已更新目标，尚未记组');
}

module.exports = {
  onQmDot(e) {
    if (this.data.groupEditor || !ready(this, () => this.onQmDot(e))) return;
    const { slot, i } = e.currentTarget.dataset;
    const ctx = current(this, slot || this.focus);
    const index = Number(i);
    if (!ctx || i == null || i === '' || !Number.isInteger(index) || index < 0 || index >= ctx.it.sets) return;
    const { it, en, done, vm } = ctx;
    if (index > done) return toast(`请先记第 ${done + 1} 组`);
    if (index < done) return open(this, ctx, index);
    const target = SL.groupTarget(it, en, index);
    if (it.isCardio || target.amrap || (it.trial && !(target.weight > 0))) return open(this, ctx, index);
    const additions = [{ index, reps: target.reps, weight: target.weight, scope: 'one' }];
    if (!vm.editing && SL.iconWouldClose(vm.items, it, en, index)) {
      this.pendingClose = additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyHomeBatch(it, additions);
  },
  openGroupEditor(e) {
    if (!ready(this, () => this.openGroupEditor(e))) return;
    const { slot, i, scope } = e.currentTarget.dataset;
    const ctx = current(this, slot || this.focus);
    if (ctx) open(this, ctx, i == null ? Math.min(ctx.done, ctx.it.sets - 1) : Number(i), scope);
  },
  closeGroupEditor() {
    this.setData({ groupEditor: null });
  },
  onGroupSelect(e) {
    const ed = this.data.groupEditor;
    const ctx = ed && editorContext(this, ed);
    if (ctx && Number(e.detail.value) !== ed.i) open(this, ctx, Number(e.detail.value));
  },
  onGroupInput(e) {
    const { k } = e.currentTarget.dataset;
    const ed = this.data.groupEditor;
    if (!ed || (k !== 'reps' && !(k === 'weight' && ed.canWeight))) return;
    this.setData({ ['groupEditor.' + k]: String(e.detail.value), 'groupEditor.error': '', 'groupEditor.dirty': true });
  },
  onGroupStep(e) {
    const ed = this.data.groupEditor;
    const ctx = ed && editorContext(this, ed);
    if (!ctx) return;
    const { it } = ctx;
    const { k, d } = e.currentTarget.dataset;
    const dir = Number(d) < 0 ? -1 : 1;
    const n = Number(ed[k]) || 0;
    const value = k === 'weight'
      ? GZ.nudgeWeight(it.name, it.equip, n, dir, (it.trial && it.trial.step) || it.wStep)
      : Math.min(SL.repCap(it.inputType), Math.max(0, n + dir));
    this.onGroupInput({ currentTarget: e.currentTarget, detail: { value } });
  },
  onGroupScope(e) {
    const ed = this.data.groupEditor;
    const { scope } = e.currentTarget.dataset;
    if (!ed || !(scope === 'one' || (scope === 'remaining' && ed.canRemaining) || (scope === 'plan' && ed.canPlan))) return;
    this.setData({ 'groupEditor.scope': scope, 'groupEditor.error': '' });
  },
  onGroupTarget() { submit(this, false); },
  onGroupSave() { submit(this, true); },
  onGroupUndo(e) {
    if (!ready(this, () => this.onGroupUndo(e))) return;
    const slot = e.currentTarget.dataset.slot || this.focus;
    const ctx = current(this, slot);
    if (!ctx) return;
    const undone = SL.undoLast(ctx.en, ctx.it, { oneOnly: true });
    if (!undone || !persist(this, slot, undone.entry)) return;
    this._qmGate = null;
    if (!this.restSlot || this.restSlot === slot) {
      this.restUntil = 0;
      this.clearTimer();
    }
    this.focus = slot;
    this.expanded = true;
    this.closeGroupEditor();
    this.refresh();
    toast(`已撤销第 ${ctx.done} 组`);
  }
};
