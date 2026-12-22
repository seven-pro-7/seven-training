const GZ = require('../../utils/engine.js');
const SL = require('../../utils/set-log.js');
const store = require('../../utils/store.js');
const authGate = require('../../utils/auth-gate.js');

function buildPreviewLine(it) {
  if (!it || !it.preview || it.skip) return '';
  const parts = [];
  if (it.preview.volume > 0) parts.push('容量 ' + Math.round(it.preview.volume) + ' kg');
  if (it.preview.nextWeight != null && !it.isBW && !it.isCardio) {
    parts.push('下次 ' + GZ.fmtW(it.preview.nextWeight) + ' ' + (it.unitText || 'kg') + (it.preview.nextStage ? ' · ' + it.preview.nextStage : ''));
  } else if (it.preview.nextStage) {
    parts.push('下次 ' + it.preview.nextStage);
  }
  return parts.join(' · ');
}

Page({
  data: {
    vm: null,
    items: [],
    date: '',
    dateText: '',
    bw: '',
    note: '',
    deload: false,
    authSheet: authGate.defaultData(),
    showDeload: false,
    weekText: ''
  },

  onLoad(opts) {
    const id = opts && opts.id ? decodeURIComponent(opts.id) : '';
    const db = store.load();
    const rec = id ? GZ.getRecord(db, id) : null;
    if (!rec) {
      wx.showToast({ title: '未找到该条记录', icon: 'none' });
      wx.navigateBack();
      return;
    }
    const activePid = GZ.activePid(db);
    const activeProg = (db.programs || []).find((p) => p.id === activePid);
    if (GZ.recPid(rec) !== activePid || (activeProg && activeProg.status === 'ended')) {
      wx.showToast({ title: '非当前计划记录仅支持查看', icon: 'none' });
      wx.navigateBack();
      return;
    }
    this.recordId = id;
    this.day = rec.day;
    this.deload = !!rec.deload;
    this.date = rec.date || GZ.today();
    this.bw = rec.bw != null ? String(rec.bw) : '';
    this.note = rec.note || '';
    this.createdAt = rec.createdAt;
    this.draft = GZ.editDraftFromRecord(db, rec);
    this.dirty = {};
    this.refresh();
  },

  refresh() {
    if (!this.recordId || !this.draft) return;
    const db = store.load();
    const vm = GZ.buildTrain(db, { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload });
    const items = (vm.items || []).map((it) => Object.assign({}, it, {
      judgeText: it.skip ? '跳过' : (it.preview ? it.preview.judgment : '未填'),
      judgeColor: it.skip ? '#6B7280' : (it.preview ? it.preview.color : '#6B7280'),
      previewLine: buildPreviewLine(it),
      valueStr: it.value != null ? String(it.value) : '',
      setRows: it.inputType === 'sets' ? Array.from({ length: it.sets }, (_, i) => ({
        i,
        label: '第 ' + (i + 1) + ' 组',
        val: it.setsIn && it.setsIn[i] != null ? String(it.setsIn[i]) : ''
      })) : []
    }));
    const showDeload = GZ.progressionOf(db).id === 'gzclp' || this.deload;
    this.setData({
      vm,
      items,
      date: this.date,
      dateText: GZ.dateLabel(this.date),
      bw: this.bw,
      note: this.note,
      deload: vm.deload,
      showDeload,
      weekText: GZ.weekText(vm.week, db.params)
    });
  },

  slotItem(slot) {
    return (this.data.items || []).find((x) => x.slotId === slot) || null;
  },

  entry(slot) {
    if (!this.draft[slot]) this.draft[slot] = { v: null, done: 0 };
    return this.draft[slot];
  },

  onDate(e) {
    this.date = e.detail.value || this.date;
    this.refresh();
  },

  onBw(e) {
    this.bw = e.detail.value;
  },

  onNote(e) {
    this.note = e.detail.value;
  },

  onDeload(e) {
    this.deload = !!e.detail.value;
    this.refresh();
  },

  onSkip(e) {
    const slot = e.currentTarget.dataset.slot;
    const en = this.entry(slot);
    en.skip = !en.skip;
    this.dirty[slot] = true;
    this.refresh();
  },

  onWStep(e) {
    const slot = e.currentTarget.dataset.slot;
    const d = Number(e.currentTarget.dataset.d);
    const it = this.slotItem(slot);
    if (!it) return;
    const en = this.entry(slot);
    const nw = GZ.nudgeWeight(it.name, it.equip, it.weight, d, it.wStep);
    SL.syncWeight(en, it, nw);
    this.dirty[slot] = true;
    this.refresh();
  },

  onWInput(e) {
    const slot = e.currentTarget.dataset.slot;
    const it = this.slotItem(slot);
    if (!it) return;
    const en = this.entry(slot);
    SL.syncWeight(en, it, e.detail.value);
    this.dirty[slot] = true;
    this.refresh();
  },

  onWReset(e) {
    const slot = e.currentTarget.dataset.slot;
    const en = this.entry(slot);
    delete en.w;
    this.dirty[slot] = true;
    this.refresh();
  },

  onStep(e) {
    const slot = e.currentTarget.dataset.slot;
    const d = Number(e.currentTarget.dataset.d);
    const it = this.slotItem(slot);
    if (!it) return;
    const en = this.entry(slot);
    const tg = it.amrapTarget || it.reps || 0;
    const cap = it.inputType === 'cardio' ? 300 : 60;
    const v = en.v === null || en.v === '' || en.v === undefined ? (d > 0 ? tg : Math.max(0, tg - 1)) : Number(en.v) + d;
    en.v = Math.max(0, Math.min(cap, v));
    this.dirty[slot] = true;
    this.refresh();
  },

  onAmrap(e) {
    const slot = e.currentTarget.dataset.slot;
    const it = this.slotItem(slot);
    const en = this.entry(slot);
    const cap = it && it.inputType === 'cardio' ? 300 : 60;
    const val = e.detail.value;
    en.v = val === '' ? null : Math.max(0, Math.min(cap, parseInt(val, 10) || 0));
    this.dirty[slot] = true;
    this.refresh();
  },

  onDone(e) {
    const slot = e.currentTarget.dataset.slot;
    const v = e.currentTarget.dataset.v;
    const en = this.entry(slot);
    en.v = en.v === v ? null : v;
    if (en.v !== '未完成') delete en.reps;
    this.dirty[slot] = true;
    this.refresh();
  },

  onReps(e) {
    const slot = e.currentTarget.dataset.slot;
    this.entry(slot).reps = e.detail.value;
    this.dirty[slot] = true;
  },

  onMiss(e) {
    const slot = e.currentTarget.dataset.slot;
    this.entry(slot).miss = !!e.detail.value;
    this.dirty[slot] = true;
    this.refresh();
  },

  on5RM(e) {
    const slot = e.currentTarget.dataset.slot;
    this.entry(slot).new5RM = e.detail.value;
    this.dirty[slot] = true;
  },

  onSetStep(e) {
    const slot = e.currentTarget.dataset.slot;
    const ix = Number(e.currentTarget.dataset.i);
    const d = Number(e.currentTarget.dataset.d);
    const it = this.slotItem(slot);
    if (!it) return;
    const en = this.entry(slot);
    if (!Array.isArray(en.sets)) en.sets = [];
    const base = (it.scheme && it.scheme.repMin) || it.reps || 8;
    const cur = en.sets[ix];
    const nv = cur === null || cur === undefined || cur === '' ? (d > 0 ? base : Math.max(0, base - 1)) : Number(cur) + d;
    en.sets[ix] = Math.max(0, Math.min(60, nv));
    this.dirty[slot] = true;
    this.refresh();
  },

  onSetInput(e) {
    const slot = e.currentTarget.dataset.slot;
    const ix = Number(e.currentTarget.dataset.i);
    const en = this.entry(slot);
    if (!Array.isArray(en.sets)) en.sets = [];
    const val = e.detail.value;
    en.sets[ix] = val === '' ? null : Math.max(0, Math.min(60, parseInt(val, 10) || 0));
    this.dirty[slot] = true;
    this.refresh();
  },

  onCancel() {
    wx.navigateBack();
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose() { authGate.handleClose(this); },

  onSave() {
    if (!authGate.requireLogin(this, () => this.onSave(), {
      title: '保存历史记录修改前，请先微信登录',
      reason: '需要验证微信账号身份后才能将修改同步至云端',
      skipRefreshBeforeResume: true
    })) return;
    const db = store.load();
    const orig = GZ.getRecord(db, this.recordId);
    const activePid = GZ.activePid(db);
    const activeProg = (db.programs || []).find((p) => p.id === activePid);
    if (!orig || GZ.recPid(orig) !== activePid || (activeProg && activeProg.status === 'ended')) {
      wx.showToast({ title: '非当前计划记录无法修改', icon: 'none' });
      return;
    }
    const vm = GZ.buildTrain(db, { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload });
    if (vm.filled === 0) {
      wx.showToast({ title: '至少保留一项记录', icon: 'none' });
      return;
    }
    const bw = this.bw === '' ? null : Number(this.bw);
    if (bw !== null && (isNaN(bw) || bw <= 20 || bw >= 300)) {
      wx.showToast({ title: '体重请在 20–300 kg 之间', icon: 'none' });
      return;
    }
    (vm.items || []).forEach((it) => {
      const en = this.draft[it.slotId];
      if (!en) return;
      if (this.dirty[it.slotId] || !Array.isArray(en.groups) || !en.groups.length || en.skip) {
        GZ.syncEditEntry(en, it);
      }
    });
    GZ.saveRecord(db, {
      id: this.recordId,
      date: this.date || GZ.today(),
      day: this.day,
      deload: vm.deload,
      note: this.note || '',
      bw,
      entries: this.draft,
      createdAt: this.createdAt
    });
    store.save(db);
    wx.showToast({ title: '已保存修改', icon: 'none' });
    wx.navigateBack();
  }
});
