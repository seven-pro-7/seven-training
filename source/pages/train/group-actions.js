// 今天页顺序记组。调重同步计划，次数只改本组，已记组的实做数据只通过更正修改。
const SL = require('../../utils/set-log.js');
const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const authGate = require('../../utils/auth-gate.js');

function toast(title) { wx.showToast({ title, icon: 'none' }); }

function ready(page, resume) {
  if (page._writing || page._saving) return false;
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
    !it.trial && !it.sub && !en.ex && !it.isBW && !it.isCardio &&
    it.inputType !== 'wave' && it.inputType !== 'deload' &&
    !(it.scheme && (it.scheme.link || it.scheme.powerLink));
}

// 保存前核对活动计划及处方，避免同模板的另一个计划复用 slotId。
// db 是 store.load 返回的副本，只有草稿落盘成功才允许写回。
function preparePlan(page, editor, weight) {
  const db = page.db();
  if (!GZ.canTrain(db) || GZ.activePid(db) !== editor.programId || !GZ.dayById(db, editor.day)) return null;
  const vm = GZ.buildTrain(db, { day: editor.day, deload: page.deload });
  const it = vm.items.find((item) => item.slotId === editor.slot);
  if (!it || vm.locked || vm.week !== editor.week || it.name !== editor.name ||
      !canChangePlan(page, vm, it, page.entry(editor.slot))) return null;
  const result = GZ.adjustSlot(db, editor.day, editor.slot, weight);
  return result.error ? null : () => !result.changed || store.save(db);
}

// replaceEntry 原地替换，必须先留一份旧值。先存草稿，再写计划。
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

function usesWeight(it) {
  return !it.isBW && !it.isCardio && (it.canAdjust || it.inputType === 'wave');
}

function validWeight(it, weight) {
  // 负重引体等可以先不挂片；现场试重的 0 则是占位值。
  return Number.isFinite(weight) && (weight > 0 || (weight === 0 && it.equip === '负重' && !it.trial));
}

function missingMinutes(it, en, target) {
  // 无处方时 groupTarget 会回退到 0；用户明确填写的 0 分钟仍可记下。
  const pending = en.pending;
  return it.isCardio && !(target.reps > 0) && !(pending && pending.touched && String(pending.reps) === '0');
}

function open(page, ctx, i) {
  const { it, en, done, vm } = ctx;
  if (!Number.isInteger(i) || i < 0 || i >= it.sets) return;
  const target = SL.groupTarget(it, en, i);
  const logged = en.groups[i];
  const weight = logged ? logged.weight : target.weight;
  const noMinutes = !logged && missingMinutes(it, en, target);
  const actual = !it.isCardio && i === done && i === it.sets - 1 && target.amrap;
  const gate = page.data.lastSet;
  const selected = gate && gate.slot === it.slotId && gate.index === i ? gate.reps : '';
  const labels = [];
  for (let n = 0; n < it.sets; n++) {
    labels.push('第 ' + (n + 1) + ' 组 · ' + (n < done ? '已记' : n === done ? '当前' : '待练'));
  }
  const changedFocus = page.focus !== it.slotId;
  page.focus = it.slotId;
  page.setData({ lastSet: null, groupEditor: {
    slot: it.slotId, name: it.name, i, done, labels, day: vm.day, week: vm.week,
    programId: page.programId, recordId: page.recordId || '', correcting: !!logged, future: i > done,
    weight: usesWeight(it) && !validWeight(it, weight) ? '' : String(weight),
    actual, reps: actual ? selected : noMinutes ? '' : String(logged ? logged.reps : target.reps),
    goal: noMinutes ? '' : target.text, unit: it.unitText || 'kg', repsUnit: it.isCardio ? '分钟' : '次',
    canWeight: usesWeight(it), canPlan: !logged && canChangePlan(page, vm, it, en),
    targetWeight: target.weight,
    onsite: !!(it.trial && !it.trial.weight && !en.w && i === done),
    error: ''
  } });
  if (changedFocus) page.refresh();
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

function submit(page, log) {
  const ed = page.data.groupEditor;
  if (!ed || (ed.future && log) || (ed.correcting && !log)) return;
  if (!ready(page, () => submit(page, log))) return;
  const ctx = editorContext(page, ed);
  if (!ctx) return;
  const { it, en, vm } = ctx;
  const weight = Number(ed.weight);
  const rawReps = !log && ed.actual && ed.reps === '' ? String(SL.groupTarget(it, en, ed.i).reps) : ed.reps;
  const reps = Number(rawReps);
  const cap = SL.repCap(it.inputType);
  if (ed.canWeight && (!/^\d+(\.\d{1,2})?$/.test(ed.weight) || !validWeight(it, weight))) {
    return page.setData({ 'groupEditor.error': '请填写有效重量，最多两位小数' });
  }
  if (!/^\d+$/.test(rawReps) || reps > cap) {
    return page.setData({ 'groupEditor.error': '请填写 0–' + cap + ' 之间的整数（' + ed.repsUnit + '）' });
  }
  const changed = !ed.correcting && ed.canWeight && weight !== ed.targetWeight;
  const plan = changed && ed.canPlan;
  const afterPersist = plan && canChangePlan(page, vm, it, en) && preparePlan(page, ed, weight);
  if (plan && !afterPersist) {
    page.closeGroupEditor();
    page.refresh();
    return toast('计划已变化，请重新选择');
  }
  // 连续撤销后，本组回填重量可能不同于后续试重。重新手填它才沿用，只改次数则不动。
  const trial = it.trial && ed.i === ed.done &&
    (changed || (ed.weightEdited && weight !== SL.setWeight(it, en, ed.i)));
  const group = { index: ed.i, reps, weight, scope: plan ? 'plan' : trial ? 'remaining' : 'one' };
  if (log && !ed.correcting) {
    if (page.applyHomeBatch(it, [group], afterPersist)) page.closeGroupEditor();
    return;
  }
  const next = ed.correcting
    ? SL.correctGroup(en, it, ed.i, reps, weight, { oneOnly: true })
    : SL.setGroupTarget(en, it, ed.i, { ...group, keepWeight: ed.canPlan && !changed });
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
    const { it, en, done } = ctx;
    // 只有点末组才表示前面漏记的组都按各自目标完成；带 + 的末组仍等实做次数。
    if (index > done && index === it.sets - 1) return this.onQmAll(e);
    if (index > done) return toast(`请先记第 ${done + 1} 组`);
    if (index === done - 1) return this.onGroupUndo(e);
    if (index < done) return open(this, ctx, index);
    const target = SL.groupTarget(it, en, index);
    if ((usesWeight(it) && !validWeight(it, target.weight)) || missingMinutes(it, en, target)) {
      return open(this, ctx, index);
    }
    if (!it.isCardio && index === it.sets - 1 && target.amrap) return this.openLastSet(it, en);
    this.applyHomeBatch(it, [{ index, reps: target.reps, weight: target.weight, scope: 'one' }]);
  },
  openGroupEditor(e) {
    if (!ready(this, () => this.openGroupEditor(e))) return;
    const { slot, i } = e.currentTarget.dataset;
    const ctx = current(this, slot || this.focus);
    if (ctx) open(this, ctx, i == null ? Math.min(ctx.done, ctx.it.sets - 1) : Number(i));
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
    const patch = { ['groupEditor.' + k]: String(e.detail.value), 'groupEditor.error': '', 'groupEditor.dirty': true };
    if (k === 'weight') patch['groupEditor.weightEdited'] = true;
    this.setData(patch);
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
  onGroupTarget() { submit(this, false); },
  onGroupSave() { submit(this, true); },
  onGroupUndo(e) {
    if (!ready(this, () => this.onGroupUndo(e))) return;
    const slot = e.currentTarget.dataset.slot || this.focus;
    const ctx = current(this, slot);
    if (!ctx) return;
    const undone = SL.undoLast(ctx.en, ctx.it, { oneOnly: true });
    if (!undone || !persist(this, slot, undone.entry)) return;
    if (!this.restSlot || this.restSlot === slot) {
      this.restUntil = 0;
      this.clearTimer();
    }
    this.focus = slot;
    this.closeGroupEditor();
    this.refresh();
    toast(`已撤销第 ${ctx.done} 组`);
  }
};
