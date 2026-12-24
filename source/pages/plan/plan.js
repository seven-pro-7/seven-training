const GZ = require('../../utils/engine.js');
const Catalog = require('../../utils/plan-catalog.js');
const FirstSession = require('../../utils/first-session.js');
const Guide = require('../../utils/mini-exercise-guide.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const app = getApp();

const PLACE_TABS = [
  { key: '', label: '全部' },
  { key: '健身房', label: '健身房' },
  { key: '在家', label: '在家' }
];

const EXTRA_FILTER_KEYS = ['goal', 'experience', 'equipment', 'days', 'duration', 'focus'];
const EXTRA_FILTERS = (Catalog.filters || []).filter((f) => EXTRA_FILTER_KEYS.indexOf(f.key) >= 0);

const WIZARD_INTENTS = Object.keys(Catalog.intents || {}).map((key) => ({
  key,
  label: Catalog.intents[key].label,
  why: Catalog.intents[key].why
}));
const WIZARD_PLACES = ['健身房', '在家'];
const WIZARD_FREQS = [
  { v: 2, label: '2 练' },
  { v: 3, label: '3 练' },
  { v: 4, label: '4 练' },
  { v: 5, label: '5+ 练' }
];
const WIZARD_EXPS = ['零基础', '初学者', '有经验'];

function openDraftDay(db) {
  const snap = store.loadOpen();
  if (!snap || !snap.day) return '';
  const pid = GZ.activePid(db);
  if (snap.programId && pid && snap.programId !== pid) return '';
  const draft = snap.draft || (snap.drafts && snap.drafts[snap.day]);
  if (!draft || typeof draft !== 'object') return '';
  const touched = Object.keys(draft).some((k) => {
    const en = draft[k];
    if (!en) return false;
    if (en.skip || (en.groups && en.groups.length)) return true;
    if (en.v !== null && en.v !== undefined && en.v !== '') return true;
    if (Array.isArray(en.sets) && en.sets.some((n) => n !== null && n !== undefined && n !== '')) return true;
    return false;
  });
  return touched ? snap.day : '';
}

function libRoleNames(db, role) {
  const out = [];
  GZ.libAll(db).forEach((x) => {
    const rk = GZ.normalizeRole ? GZ.normalizeRole(x.role, x.equip) : (x.role || 'accessory');
    if (rk === role && out.indexOf(x.name) < 0) out.push(x.name);
  });
  return out;
}

function decoratePlanRows(vm, phase, doingDay) {
  if (!vm || !Array.isArray(vm.rows)) return false;
  let marked = false;
  const donePos = [];
  vm.rows.forEach((row, rIdx) => {
    row.wkLabel = phase ? (row.week + '轮') : ('W' + (vm.continuous ? row.week : row.wc));
    (row.cells || []).forEach((c, cIdx) => {
      const isDone = c.status === 'done';
      let isDoing = false;
      if (!isDone && doingDay && !marked && c.day === doingDay && (c.status === 'next' || c.status === 'ready')) {
        isDoing = true;
        marked = true;
      }
      const isNext = !isDone && !isDoing && c.status === 'next';
      c.isDoing = isDoing;
      c.dotCls = isDone ? 'is-done' : (isDoing ? 'is-doing' : (isNext ? 'is-next' : 'is-todo'));
      c.waveDelay = 0;
      c.dotDelay = 0;
      if (isDone) donePos.push({ c, diag: rIdx * 0.9 + cIdx });
    });
  });
  if (donePos.length) {
    let maxDiag = 1;
    donePos.forEach((it) => { if (it.diag > maxDiag) maxDiag = it.diag; });
    const step = Math.min(72, Math.max(42, Math.round(620 / Math.max(1, maxDiag))));
    donePos.forEach((it) => {
      it.c.waveDelay = Math.round(50 + it.diag * step);
      it.c.dotDelay = it.c.waveDelay + 70;
    });
  }
  return donePos.length > 0;
}

Page(authGate.withGuestPrompts([
  'toggleWizard', 'onWizIntent', 'onWizPlace', 'onWizFreq', 'onWizExp',
  'onPlace', 'toggleExtraFilters', 'onExtraFilter', 'clearExtraFilters',
  'showPreview', 'onPreviewDay', 'openPreviewGuide', 'goSetOneRM'
], {
  data: {
    ready: false,
    bootLoading: false,
    restoreError: '',
    mode: 'current',
    hasPlan: false,
    activeProgram: null,
    activeName: '',
    isLive: true,
    isHolding: false,
    programs: [],
    legacyPrograms: [],
    phase: null,
    phaseIntentLabel: '',
    phaseRecovery: '',
    cadenceTip: '',
    fixedDumbbellMode: null,
    vm: null,
    gridWide: false,
    gridLabel: '主项 重量 kg',
    waveActive: false,
    ovIdx: 0,
    placeTabs: PLACE_TABS,
    place: '',
    q: '',
    extraFilterOpen: false,
    extraFilters: EXTRA_FILTERS,
    extraSelected: {},
    extraCount: 0,
    catalog: [],
    catalogTotal: 0,
    wizardOpen: false,
    authSheet: authGate.defaultData(),
    wizardIntents: WIZARD_INTENTS,
    wizardPlaces: WIZARD_PLACES,
    wizardFreqs: WIZARD_FREQS,
    wizardExps: WIZARD_EXPS,
    wizIntent: 'muscle',
    wizPlace: '健身房',
    wizFreq: 3,
    wizExp: '零基础',
    wizWhy: Catalog.intents && Catalog.intents.muscle ? Catalog.intents.muscle.why : '',
    wizResult: null,
    preview: null,
    previewDayIdx: 0,
    guideSheet: null,
    slotSheet: null,
    slotGuideOpen: false,
    share: { show: false, kind: 'day', recordId: '', week: 0, ym: '' }
  },
  onLoad() {
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (!evt) return;
      if (evt.dataChanged || evt.switchedAccount || this.data.bootLoading || this.data.restoreError || (!this.data.hasPlan && evt.reason === 'launch')) {
        this.refresh();
      }
    });
    this.refresh();
  },
  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
    if (this._waveTimer) {
      clearTimeout(this._waveTimer);
      this._waveTimer = null;
    }
  },
  onHide() {
    if (this._waveTimer) {
      clearTimeout(this._waveTimer);
      this._waveTimer = null;
    }
    if (this.data.waveActive) this.setData({ waveActive: false });
  },
  triggerMatrixWave(hasDone) {
    if (this._waveTimer) {
      clearTimeout(this._waveTimer);
      this._waveTimer = null;
    }
    if (!hasDone) {
      if (this.data.waveActive) this.setData({ waveActive: false });
      return;
    }
    if (this.data.waveActive) this.setData({ waveActive: false });
    this._waveTimer = setTimeout(() => {
      this._waveTimer = null;
      this.setData({ waveActive: true });
    }, 30);
  },
  onShow() {
    const g = app.globalData;
    if (g && g.openPlanPicker) {
      g.openPlanPicker = false;
      this._forceCatalog = true;
    }
    this._replayWave = true;
    this.refresh();
    if (g && g.shareRecordId) {
      const id = g.shareRecordId;
      g.shareRecordId = null;
      this.setData({ share: { show: true, kind: 'day', recordId: id, week: 0, ym: '' } });
    }
  },
  buildCatalogRows(db, q, place, extraSelected) {
    const all = GZ.templateCatalog();
    const selected = Object.assign({}, extraSelected || {});
    if (place) selected.place = place;
    const matched = Catalog && Catalog.search ? Catalog.search(all, q || '', selected) : all;
    const byTpl = {};
    (db.programs || []).forEach((p) => {
      const k = GZ.templateKey(p.template);
      if (!byTpl[k] || p.status === 'active') byTpl[k] = p;
    });
    return {
      total: all.length,
      rows: matched.map((c) => {
        const inst = byTpl[c.id];
        return {
          id: c.id,
          name: c.name,
          blurb: c.blurb,
          days: c.days,
          minutes: c.minutes ? (c.minutes + ' 分钟') : '',
          placeText: (c.place || []).join(' / '),
          expText: (c.experience || []).join(' · '),
          equipText: (c.equipment || []).map((e) => (e === '器械' ? '固定器械' : e)).join(' · '),
          statusTag: inst ? (inst.status === 'active' ? '进行中' : inst.status === 'paused' ? '已暂停' : '') : ''
        };
      })
    };
  },
  onRetrySync() { return cloud.pullOnLaunch(); },
  refresh() {
    const db = store.load();
    const hasPlan = !!(db.days && db.days.length);
    const bootLoading = !hasPlan && cloud.isBootstrapping();
    const restoreError = hasPlan ? '' : cloud.restoreError();
    if (bootLoading || restoreError) {
      if (this.data.preview) this.closePreview();
      this.setData({ ready: true, bootLoading, restoreError, hasPlan: false, vm: null, wizardOpen: false });
      return;
    }
    if (this.data.preview) this.refreshPreview(db);
    const active = GZ.activeProgram(db);
    const programs = GZ.programList(db);
    const publishedIds = {};
    GZ.templateCatalog().forEach((c) => { publishedIds[c.id] = true; });
    const legacyPrograms = programs.filter((p) => p.status !== 'ended' && !publishedIds[GZ.templateKey(p.template)]);

    const vm = hasPlan ? GZ.buildPlan(db, { cycle: this.cycle }) : null;
    const doingDay = hasPlan ? openDraftDay(db) : '';
    const phase = hasPlan && GZ.trainingPhase ? GZ.trainingPhase(db) : null;
    const hasDone = vm ? decoratePlanRows(vm, phase, doingDay) : false;

    const gridWide = !!(vm && Array.isArray(vm.days) && vm.days.length > 4);
    const mixed = hasPlan && (db.days || []).some((d) => d.slots && d.slots[0] && ['有氧', '自重'].indexOf(d.slots[0].equip) >= 0);
    const gridLabel = mixed ? '首项安排' : (vm && vm.progression === 'w531' ? '顶组 kg' : ((vm && vm.mainLabel) || '主项') + ' 重量 kg');

    const meta = active ? (GZ.templateCatalog().find((c) => c.id === GZ.templateKey(active.template)) || null) : null;
    const minFreq = meta && (meta.frequencyMin || meta.daysCount) ? (meta.frequencyMin || meta.daysCount) : (db.days ? db.days.length : 0);
    const cadenceTip = hasPlan && FirstSession.cadenceAdvice ? FirstSession.cadenceAdvice(db, minFreq, GZ.today()) : '';
    const phaseIntentLabel = active && active.trainingIntent && Catalog.intents && Catalog.intents[active.trainingIntent]
      ? Catalog.intents[active.trainingIntent].label : '';
    const phaseRecovery = meta && meta.recovery ? meta.recovery : '';
    const fixedDumbbellMode = hasPlan && GZ.fixedDumbbellMode ? GZ.fixedDumbbellMode(db) : null;

    if (hasPlan) this.logs = (GZ.buildReview(db).logs) || [];
    else this.logs = [];
    const ovIdx = vm && vm.overview && vm.overview.length ? Math.min(this.data.ovIdx || 0, vm.overview.length - 1) : 0;
    const cat = this.buildCatalogRows(db, this.data.q, this.data.place, this.data.extraSelected);
    const wizResult = this.buildWizardResult(this.data.wizIntent, this.data.wizPlace, this.data.wizFreq, this.data.wizExp);
    let mode = this.data.mode;
    let wizardOpen = this.data.wizardOpen;
    if (!hasPlan || this._forceCatalog) {
      mode = 'catalog';
      if (!hasPlan && !this._wizardTouched) wizardOpen = true;
      this._forceCatalog = false;
    } else if (!this._hadPlan || mode !== 'catalog') {
      mode = 'current';
    }
    this._hadPlan = hasPlan;
    const rawName = active ? (active.name || '当前计划') : '当前计划';
    const activeName = rawName === 'GZCLP · 8 周' ? 'GZCLP' : rawName;
    const isLive = !active || active.status === 'active';
    const isHolding = !!(active && active.status === 'paused');

    this.setData({
      ready: true,
      bootLoading: false,
      restoreError: '',
      mode,
      hasPlan,
      activeProgram: active,
      activeName,
      isLive,
      isHolding,
      programs,
      legacyPrograms,
      phase,
      phaseIntentLabel,
      phaseRecovery,
      cadenceTip,
      fixedDumbbellMode,
      vm,
      gridWide,
      gridLabel,
      ovIdx,
      wizardOpen,
      wizResult,
      catalog: cat.rows,
      catalogTotal: cat.total
    });
    if (mode === 'current' && (this._replayWave || !this.data.waveActive)) {
      this._replayWave = false;
      this.triggerMatrixWave(hasDone);
    }
  },
  buildWizardResult(intent, place, frequency, experience) {
    const all = GZ.templateCatalog();
    const res = Catalog.match(all, { intent, place, frequency, experience });
    const fmt = (c) => ({
      id: c.id,
      name: c.name,
      blurb: c.blurb,
      days: c.days,
      minutes: c.minutes ? (c.minutes + ' 分钟') : '',
      equipText: (c.equipment || []).map((e) => (e === '器械' ? '固定器械' : e)).join(' · ')
    });
    return {
      matches: (res.matches || []).slice(0, 3).map(fmt),
      related: res.related ? { plan: fmt(res.related.plan), evidence: res.related.evidence } : null,
      minFreq: res.adjustments && res.adjustments[0] ? res.adjustments[0].value : 0
    };
  },
  toggleWizard() {
    this._wizardTouched = true;
    this.setData({ wizardOpen: !this.data.wizardOpen });
  },
  onWizIntent(e) {
    const wizIntent = e.currentTarget.dataset.v;
    const wizWhy = (Catalog.intents[wizIntent] && Catalog.intents[wizIntent].why) || '';
    const wizResult = this.buildWizardResult(wizIntent, this.data.wizPlace, this.data.wizFreq, this.data.wizExp);
    this.setData({ wizIntent, wizWhy, wizResult });
  },
  onWizPlace(e) {
    const wizPlace = e.currentTarget.dataset.v;
    const wizResult = this.buildWizardResult(this.data.wizIntent, wizPlace, this.data.wizFreq, this.data.wizExp);
    this.setData({ wizPlace, wizResult });
  },
  onWizFreq(e) {
    const wizFreq = Number(e.currentTarget.dataset.v) || 3;
    const wizResult = this.buildWizardResult(this.data.wizIntent, this.data.wizPlace, wizFreq, this.data.wizExp);
    this.setData({ wizFreq, wizResult });
  },
  onWizExp(e) {
    const wizExp = e.currentTarget.dataset.v;
    const wizResult = this.buildWizardResult(this.data.wizIntent, this.data.wizPlace, this.data.wizFreq, wizExp);
    this.setData({ wizExp, wizResult });
  },
  onMode(e) {
    const m = e.currentTarget.dataset.m;
    if (m === 'current' && !this.data.hasPlan) return;
    this.setData({ mode: m });
  },
  openPlanLib() {
    this.setData({ mode: 'catalog' });
  },
  closePlanLib() {
    if (!this.data.hasPlan) return;
    this._replayWave = true;
    this.setData({ mode: 'current' });
    this.refresh();
  },
  onToggleFixedDumbbells() {
    if (!authGate.requireLogin(this, () => this.onToggleFixedDumbbells(), {
      title: '修改哑铃重量模式前，请先微信登录',
      reason: '登录微信后即可同步保存这套计划的哑铃设置'
    })) return;
    const db = store.load();
    const prev = GZ.fixedDumbbellMode ? GZ.fixedDumbbellMode(db) : null;
    if (prev === null) return;
    const next = !prev;
    if (!GZ.setFixedDumbbells(db, next) || !store.save(db)) {
      wx.showToast({ title: '未能保存哑铃设置，请重试', icon: 'none' });
      return;
    }
    this.refresh();
    wx.showToast({ title: next ? '保持单只重量，先练次数和控制' : '各组达标后再建议加重', icon: 'none' });
  },
  onPlace(e) {
    const place = e.currentTarget.dataset.v || '';
    const cat = this.buildCatalogRows(store.load(), this.data.q, place, this.data.extraSelected);
    this.setData({ place, catalog: cat.rows, catalogTotal: cat.total });
  },
  onQuery(e) {
    const q = e.detail.value || '';
    const cat = this.buildCatalogRows(store.load(), q, this.data.place, this.data.extraSelected);
    this.setData({ q, catalog: cat.rows, catalogTotal: cat.total });
    authGate.suggestOnInput(this, 'search');
  },
  toggleExtraFilters() {
    this.setData({ extraFilterOpen: !this.data.extraFilterOpen });
  },
  onExtraFilter(e) {
    const k = e.currentTarget.dataset.k;
    const v = e.currentTarget.dataset.v;
    const extraSelected = Object.assign({}, this.data.extraSelected || {});
    if (extraSelected[k] === v) delete extraSelected[k];
    else extraSelected[k] = v;
    const extraCount = Object.keys(extraSelected).length;
    const cat = this.buildCatalogRows(store.load(), this.data.q, this.data.place, extraSelected);
    this.setData({ extraSelected, extraCount, catalog: cat.rows, catalogTotal: cat.total });
  },
  clearExtraFilters() {
    const cat = this.buildCatalogRows(store.load(), this.data.q, this.data.place, {});
    this.setData({ extraSelected: {}, extraCount: 0, catalog: cat.rows, catalogTotal: cat.total });
  },

  // ---------- 当前状态：主路径点动作看趋势，右侧轻量入口调重/换动作 ----------
  openExerciseTrend(e) {
    const name = e.currentTarget.dataset.name;
    if (!name) return;
    const pid = this.data.activeProgram && this.data.activeProgram.id ? ('&pid=' + encodeURIComponent(this.data.activeProgram.id)) : '';
    wx.navigateTo({ url: '/pages/exercise-detail/exercise-detail?name=' + encodeURIComponent(name) + pid });
  },

  openSlotSheet(e) {
    const si = Number(e.currentTarget.dataset.si);
    const vm = this.data.vm;
    const dayObj = vm && vm.overview && vm.overview[this.data.ovIdx];
    const slot = dayObj && dayObj.slots && dayObj.slots[si];
    if (!slot) return;
    const db = store.load();
    const opts = libRoleNames(db, slot.role || 'accessory');
    if (opts.indexOf(slot.name) < 0) opts.unshift(slot.name);
    const guide = Guide.detail(slot.name, GZ.libFindIn(db, slot.name));
    const canAdjust = !slot.isCardio && !slot.isBW && !(this.data.activeProgram && this.data.activeProgram.status === 'ended');
    this.setData({
      slotGuideOpen: false,
      slotSheet: {
        dayId: dayObj.day,
        slotId: slot.id,
        name: slot.name,
        role: slot.role,
        badge: slot.badge || slot.role,
        stage: slot.stage || '',
        weight: slot.weight,
        weightStr: slot.weight == null || (slot.trial && slot.trial.kind === 'onsite') ? '' : String(slot.weight),
        unitText: slot.unitText,
        trial: slot.trial,
        canAdjust,
        opts,
        optIdx: opts.indexOf(slot.name),
        guide
      }
    });
  },
  closeSlotSheet() {
    this.setData({ slotSheet: null, slotGuideOpen: false });
  },
  toggleSlotGuide() {
    this.setData({ slotGuideOpen: !this.data.slotGuideOpen });
  },
  onSlotWeightStep(e) {
    const sh = this.data.slotSheet;
    if (!sh || !sh.canAdjust) return;
    const d = Number(e.currentTarget.dataset.d);
    const eq = GZ.equipOf(sh.name);
    const nw = GZ.nudgeWeight(sh.name, eq, Number(sh.weightStr) || Number(sh.weight) || 0, d, sh.trial && sh.trial.step);
    if (sh.trial && !nw) return;
    this.setData({ 'slotSheet.weight': nw, 'slotSheet.weightStr': String(nw) });
  },
  onSlotWeightInput(e) {
    this.setData({ 'slotSheet.weightStr': e.detail.value });
  },
  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  saveSlotWeight() {
    if (!authGate.requireLogin(this, () => this.saveSlotWeight(), {
      title: '调整训练重量前，请先微信登录',
      reason: '登录微信后即可保存你的计划调整',
      skipRefreshBeforeResume: true
    })) return;
    const sh = this.data.slotSheet;
    if (!sh || !sh.canAdjust) return;
    const w = parseFloat(sh.weightStr);
    if (!Number.isFinite(w) || w < 0 || (sh.trial && !w)) {
      wx.showToast({ title: '请输入有效重量', icon: 'none' });
      return;
    }
    const db = store.load();
    GZ.adjustSlot(db, sh.dayId, sh.slotId, w);
    store.save(db);
    this.setData({ slotSheet: null });
    this.refresh();
    wx.showToast({ title: '下次重量已改为 ' + GZ.fmtW(w) + ' kg', icon: 'none' });
  },
  onSlotSwap(e) {
    const sh = this.data.slotSheet;
    if (!sh) return;
    const idx = Number(e.detail.value);
    const name = sh.opts[idx];
    if (!name || name === sh.name) return;
    if (!authGate.requireLogin(this, () => this.onSlotSwap({ detail: { value: idx } }), {
      title: '更换训练动作前，请先微信登录',
      reason: '登录微信后即可保存你的动作编排',
      skipRefreshBeforeResume: true
    })) return;
    const db = store.load();
    const r = GZ.swapSlot(db, sh.dayId, sh.slotId, name, null);
    if (r && r.error) {
      wx.showToast({ title: r.error, icon: 'none' });
      return;
    }
    store.save(db);
    this.setData({ slotSheet: null });
    this.refresh();
    wx.showToast({ title: '已更换为 ' + name, icon: 'none' });
  },
  openSlotTrend() {
    const sh = this.data.slotSheet;
    if (!sh) return;
    const name = sh.name;
    const pid = this.data.activeProgram && this.data.activeProgram.id ? ('&pid=' + encodeURIComponent(this.data.activeProgram.id)) : '';
    this.setData({ slotSheet: null });
    wx.navigateTo({ url: '/pages/exercise-detail/exercise-detail?name=' + encodeURIComponent(name) + pid });
  },

  // ---------- 预览动作图解与计划详情 ----------
  openPreviewGuide(e) {
    const name = e.currentTarget.dataset.name;
    const day = this.data.preview && this.data.preview.days[this.data.previewDayIdx];
    if (!day || !day.slots.some((slot) => slot.name === name)) return;
    const db = store.load();
    const guide = Guide.detail(name, GZ.libFindIn(db, name));
    this.setData({ guideSheet: { name, guide } });
  },
  closeGuideSheet() {
    this.setData({ guideSheet: null });
  },

  openPreview(e) {
    // 在登录提示前记录选择时的上下文；登录、同步和设置页返回只更新展示，不替用户确认切换。
    this.showPreview({
      id: e.currentTarget.dataset.id,
      accountId: store.getAccountId(),
      pid: this.data.activeProgram && this.data.activeProgram.id
    });
  },
  showPreview(selection) {
    this._previewSelection = selection;
    this.refreshPreview(store.load(), 0);
  },
  refreshPreview(db, dayIdx = this.data.previewDayIdx) {
    const id = this._previewSelection.id;
    const preview = GZ.templatePreview(db, id);
    if (!preview) return this.closePreview();
    const meta = GZ.templateCatalog().find((c) => c.id === preview.id) || {};
    const inst = this.previewProgram(db, preview.id);
    preview.gearNote = meta.gear || '';
    preview.restNote = meta.rest || '';
    preview.minutesText = meta.minutes ? (meta.minutes + ' 分钟/练') : '';
    preview.easier = meta.easier || '';
    preview.requirement = meta.requirement || '';
    preview.recovery = meta.recovery || '';
    preview.guidance = meta.guidance || '';
    preview.reference = meta.reference || '';
    preview.inst = inst ? GZ.programList(db).find((p) => p.id === inst.id) : null;
    const previewDayIdx = preview.days[dayIdx] ? dayIdx : 0;
    const guide = this.data.guideSheet;
    const day = preview.days[previewDayIdx];
    this.setData({
      preview, previewDayIdx,
      guideSheet: guide && day && day.slots.some((slot) => slot.name === guide.name) ? guide : null
    });
  },
  previewProgram(db, id) {
    // 与引擎 templatePreview 一致：同模板有多个实例时，优先当前实例。
    const matches = (db.programs || []).filter((p) => GZ.templateKey(p.template) === id && p.status !== 'ended');
    return matches.find((p) => p.id === GZ.activePid(db)) || matches[0] || null;
  },
  closePreview() {
    this._previewSelection = null;
    this.setData({ preview: null, guideSheet: null });
  },
  onPreviewDay(e) {
    const i = Number(e.currentTarget.dataset.i);
    if (this.data.preview && this.data.preview.days[i]) this.setData({ previewDayIdx: i });
  },
  goSetOneRM() {
    if (!this.data.preview || !this.data.preview.needsMax) return;
    wx.navigateTo({ url: '/pages/settings/settings' });
  },
  startSelectedPlan() {
    const selection = this._previewSelection;
    if (!selection || !this.data.preview) return;
    if (!authGate.requireLogin(this, () => this.startSelectedPlan(), {
      title: '开启训练计划前，请先微信登录',
      reason: '登录后自动保存计划和训练进度。'
    })) return;
    const db = store.load();
    if (cloud.isBootstrapping() || store.isReadFailed()) return;
    const pid = GZ.activePid(db);
    if (selection.pid !== pid || (selection.accountId && selection.accountId !== store.getAccountId())) {
      this.closePreview();
      this.setData({ mode: 'current' });
      this.refresh();
      if (pid) wx.showToast({ title: '已恢复原有计划', icon: 'none' });
      return;
    }
    const target = this.previewProgram(db, GZ.templateKey(selection.id));
    try {
      if (!target || target.id !== pid || target.status === 'paused') {
        if (target) GZ.resumeProgram(db, target.id);
        else GZ.startProgram(db, GZ.templateDef(db, selection.id));
        if (!store.save(db)) throw new Error('未能保存计划，请重试');
        if (GZ.activePid(db) !== pid) store.saveOpen(null);
      }
      this.cycle = undefined;
      this.closePreview();
      this.setData({ mode: 'current' });
      this.refresh();
      wx.showToast({ title: (target ? '已切换到 ' : '已开始 ') + GZ.activeProgram(db).name, icon: 'success' });
      wx.switchTab({ url: '/pages/train/train' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || (target ? '切换失败' : '创建计划失败'), icon: 'none', duration: 2400 });
    }
  },
  onSwitchProgram(e) {
    const pid = e.currentTarget.dataset.id;
    if (!authGate.requireLogin(this, () => this.onSwitchProgram({ currentTarget: { dataset: { id: pid } } }), {
      title: '切换训练计划前，请先微信登录',
      reason: '登录微信后即可同步管理多套训练计划'
    })) return;
    const db = store.load();
    if (pid === GZ.activePid(db)) return;
    try {
      GZ.switchProgram(db, pid);
      if (!store.save(db)) throw new Error('未能保存计划，请重试');
      store.saveOpen(null);
      this.cycle = undefined;
      this.setData({ preview: null, mode: 'current' });
      this.refresh();
      wx.showToast({ title: '已切换计划', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '切换失败', icon: 'none' });
    }
  },
  onTogglePause(e) {
    const pid = e.currentTarget.dataset.id;
    const status = e.currentTarget.dataset.status;
    if (!authGate.requireLogin(this, () => this.onTogglePause({ currentTarget: { dataset: { id: pid, status } } }), {
      title: '修改计划状态前，请先微信登录',
      reason: '登录微信后即可同步暂停或恢复训练计划'
    })) return;
    const db = store.load();
    try {
      if (status === 'paused') GZ.resumeProgram(db, pid);
      else GZ.pauseProgram(db, pid);
      store.save(db);
      this.setData({ preview: null });
      this.refresh();
      wx.showToast({ title: status === 'paused' ? '已恢复计划' : '已暂停计划', icon: 'none' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },
  onEndProgram(e) {
    const pid = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '当前计划';
    if (!authGate.requireLogin(this, () => this.onEndProgram({ currentTarget: { dataset: { id: pid, name } } }), {
      title: '结束训练计划前，请先微信登录',
      reason: '登录微信后才能安全归档当前计划状态'
    })) return;
    wx.showModal({
      title: '结束「' + name + '」？',
      content: '历史训练记录会完整保留，结束后该计划变为只读，可随时开启新计划。',
      confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        const db = store.load();
        try {
          GZ.endProgram(db, pid);
          store.save(db);
          store.saveOpen(null);
          this.setData({ preview: null });
          this.refresh();
          wx.showToast({ title: '已结束计划', icon: 'none' });
        } catch (err) {
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
        }
      }
    });
  },
  onCycle(e) {
    const d = Number(e.currentTarget.dataset.d), vm = this.data.vm;
    if (!vm) return;
    const next = vm.cycle + d;
    if (next < 1 || next > vm.maxCycle) return;
    this.cycle = next;
    const db = store.load();
    const nextVm = GZ.buildPlan(db, { cycle: next });
    const hasDone = decoratePlanRows(nextVm, this.data.phase, openDraftDay(db));
    this.setData({ vm: nextVm });
    this.triggerMatrixWave(hasDone);
  },
  goNext(e) {
    const day = e.currentTarget.dataset.day;
    const active = this.data.activeProgram;
    if (active && active.status === 'paused') {
      if (!authGate.requireLogin(this, () => this.goNext({ currentTarget: { dataset: { day } } }), {
        title: '恢复训练计划前，请先微信登录',
        reason: '登录微信后即可恢复计划并同步本次训练进度'
      })) return;
      const db = store.load();
      GZ.resumeProgram(db, active.id);
      store.save(db);
    }
    app.globalData.gotoDay = day;
    wx.switchTab({ url: '/pages/train/train' });
  },
  onOv(e) { this.setData({ ovIdx: Number(e.currentTarget.dataset.i) }); },
  onCell(e) {
    const c = e.currentTarget.dataset.c;
    if (!c) return;
    if (c.status === 'done') {
      if (c.recordId) {
        this.setData({ 'share.show': false });
        wx.navigateTo({ url: '/pages/session-detail/session-detail?id=' + encodeURIComponent(c.recordId) });
      }
      return;
    }
    if (c.isDoing || c.status === 'next' || c.status === 'ready') {
      app.globalData.gotoDay = c.day;
      wx.switchTab({ url: '/pages/train/train' });
    } else {
      wx.showToast({ title: '理想推演：假设每次都加重', icon: 'none' });
    }
  },
  openShare(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ share: { show: true, kind: 'day', recordId: id, week: 0, ym: '' } });
  },
  closeShare() { this.setData({ 'share.show': false }); },
  editRecord(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },
  noop() {}
}));
