const GZ = require('../../utils/engine.js');
const Home = require('../../utils/home-copy.js');
const SL = require('../../utils/set-log.js');
const FirstSession = require('../../utils/first-session.js');
const FirstLoad = require('../../utils/first-load-reference.js');
const Recap = require('../../utils/recap.js');
const RecapCards = require('../../utils/recap-cards.js');
const CompanionHistory = require('../../utils/companion-history.js');
const Layout = require('../../utils/layout.js');
const MiniCompanion = require('../../utils/mini-companion.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const groupActions = require('./group-actions.js');
const guideActions = require('./guide-actions.js');
const orderActions = require('./order-actions.js');
const app = getApp();

function fmtSec(s) { s = Math.max(0, s); const m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }

function positiveWeight(w) { return Number.isFinite(Number(w)) && Number(w) > 0; }

// 现场试重的 0 只是占位。编辑中的空值也不能回退到上一次渲染的重量。
function needsWeight(it, en) {
  if (!it.trial) return false;
  if (en.pending && en.pending.weightTouched) return !positiveWeight(en.pending.weight);
  return !positiveWeight(en.w != null ? en.w : it.trial.weight);
}

function nudge(it, weight, direction) {
  return GZ.nudgeWeight(it.name, it.equip, weight, Number(direction), (it.trial && it.trial.step) || it.wStep);
}

const legacyEffort = { '轻松': 'easy', '刚好': 'steady', '吃力': 'hard' };

// 组号只表示顺序，实际次数在更正抽屉里查看。区间组达到下限就不算缺次。
function describeSets(it, en) {
  const groups = en.groups;
  const misses = [];
  const loads = [];
  for (let i = 0; i < it.sets; i++) {
    const g = groups[i];
    const goal = it.inputType === 'sets' && it.scheme && it.scheme.repMin != null
      ? it.scheme.repMin : SL.prescribedReps(it, i);
    if (g && goal != null && g.reps < goal) misses.push(i + 1);
    if (!it.isBW && !it.isCardio) {
      const weight = g ? g.weight : SL.groupTarget(it, en, i).weight;
      loads.push(it.trial && !positiveWeight(weight) ? '待定' : GZ.fmtW(weight));
    }
  }
  it.misses = misses;
  it.hasMiss = !!misses.length || it.value === '未完成' || it.miss;
  it.loadSummary = '';
  if (loads.length) {
    // 变重动作不能把压轴组当作全程重量。相同重量只展示一次。
    it.weightText = loads[Math.min(groups.length, loads.length - 1)];
    if (it.inputType === 'wave') {
      it.loadSummary = loads.map((w, i) => w + ' × ' + SL.groupTarget(it, en, i).text).join('  /  ') + '（kg × 次）';
    } else if (loads.some((w) => w !== loads[0])) {
      it.loadSummary = loads.join(' / ') + ' kg';
    }
  }
  it.statusText = '';
  if (it.skip) return;
  if (it.logged) it.statusText = it.hasMiss ? '已记录 · 未达标' : '已完成';
  else if (groups.length) it.statusText = '已记 ' + groups.length + '/' + it.sets + ' 组';
  if (misses.length) it.statusText = (it.logged ? '已记录' : it.statusText) + ' · ' + misses.length + ' 组未达标';
}

Page(authGate.withGuestPrompts(['onCompanionTap', 'onChooseFirstPlan'], {
  ...groupActions,
  ...guideActions,
  ...orderActions,
  data: {
    groupEditor: null, guideSheet: null, orderDrag: null, orderUndo: false,
    trialFeedback: null,
    vm: null, emptyState: null, bootLoading: false, qm: null, missSheet: null, moreOpen: false, todayRecId: '',
    companionSrc: '', companionMood: 'idle', companionGrowth: 0, companionEnabled: true,
    topInset: 96,
    date: '', dateText: '', bw: '', note: '', celebrate: null, result: null,
    share: { show: false, kind: 'day', recordId: '', week: 0, ym: '' },
    authSheet: authGate.defaultData()
  },

  onLoad() {
    this.day = null; this.draft = null; this.drafts = {}; this.deloads = {}; this.recordId = null; this.deload = undefined;
    this._missBuffer = {};
    this._celTimer = null;
    this._autoOnboarded = false;
    const nav = Layout.getCustomNavMetrics();
    const g = MiniCompanion.growthInfo(this.db());
    this.setData({
      topInset: nav.topInset,
      companionGrowth: g.tier,
      companionMood: 'idle',
      companionSrc: MiniCompanion.svgDataUri('idle', { size: 'M', growthTier: g.tier })
    });
    this.setDate(GZ.today());
    this.restoreOpen();
    this._openReady = true;
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (evt && evt.type === 'logout') {
        this.day = null; this.draft = null; this.drafts = {}; this.deloads = {};
        this.recordId = null; this.deload = undefined;
        this.result = null;
        this.focus = null; this._autoOnboarded = false;
        this.bw = ''; this.note = '';
        this.resetTrainOrder();
        this.resetTrainingUI();
        this.clearCelTimer();
        this.setData({
          bw: '', note: '', 'share.show': false,
          result: null, celebrate: null, bootLoading: false
        });
        this.refresh();
        return;
      }
      if (evt && evt.type === 'start' && evt.reason === 'launch' && !this.data.vm) this.refresh();
      if (evt && (evt.type === 'synced' || evt.type === 'error')) {
        if (evt.switchedAccount) {
          this.clearCelTimer();
          this.resetTrainOrder();
          this.resetTrainingUI();
          this.drafts = {}; this.draft = null; this.day = null; this.focus = null; this.deloads = {}; this.deload = undefined;
          this.bw = ''; this.note = '';
          this.setData({ bw: '', note: '', result: null, celebrate: null, 'share.show': false });
        }
        if (this.data.bootLoading || evt.switchedAccount || (this.data.emptyState && this.data.emptyState.kind === 'sync_error')) {
          const remoteOpen = store.loadOpen();
          if (remoteOpen && GZ.sessionTouched(remoteOpen)) {
            this.restoreOpen();
          }
          this.refresh();
          return;
        }
        if (evt.dataChanged && !this.data.groupEditor && !this.data.closeConfirm && !this.data.missSheet &&
            !this.data.orderDrag && !this.data.result && store.loadOps().length === 0) {
          const remoteOpen = store.loadOpen();
          if (remoteOpen && GZ.sessionTouched(remoteOpen)) {
            this.restoreOpen();
          }
          this.refresh();
        }
      }
    });
    this.refresh();
  },
  setDate(d) { this.date = d; this.setData({ date: d, dateText: GZ.dateLabel(d) }); },
  syncToday() {
    if (this.recordId) return;
    const nowDay = GZ.today();
    if (this.date !== nowDay || (this.data && this.data.date !== nowDay)) this.setDate(nowDay);
  },

  onShow() {
    this._hidden = false;
    if (this.restUntil) this.armRest();
    if (!this._openReady) { this.restoreOpen(); this._openReady = true; }
    this.syncToday();
    const g = app.globalData;
    if (g.editRecordId) { this.startEdit(g.editRecordId); g.editRecordId = null; return; }
    if (g.gotoDay) { this.switchDay(g.gotoDay); g.gotoDay = null; return; }
    this.refresh();
    if (g.autoStartFirst) g.autoStartFirst = false;
  },
  onHide() { this._hidden = true; this.clearOrderGesture(); this.clearTimer(); this.persistOpen(); },
  onUnload() { if (this._unsubCloud) this._unsubCloud(); this.clearCompanionTap(); this.clearCelTimer(); this.onHide(); },
  resetTrainingUI() {
    this.clearTimer();
    this.clearOrderGesture();
    this.restUntil = 0;
    this.swapState = null;
    this.pendingClose = null;
    this.pendingCloseSlot = null;
    this._groupConfirm = false;
    this._missBuffer = {};
    this._qmGate = null;
    this._trialChoice = null;
    this.saveFail = false;
    this.setData({ groupEditor: null, guideSheet: null, missSheet: null, moreOpen: false, closeConfirm: false, trialFeedback: null, qm: null });
  },
  clearCelTimer() {
    if (this._celTimer) {
      clearTimeout(this._celTimer);
      this._celTimer = null;
    }
  },
  onCelebrateSkip() {
    this.clearCelTimer();
    if (this.data && this.data.celebrate) this.setData({ celebrate: null });
  },
  clearCompanionTap() {
    if (this._companionTapTimer) {
      clearTimeout(this._companionTapTimer);
      this._companionTapTimer = null;
    }
  },
  companionPrefs() {
    try {
      const raw = wx.getStorageSync('seven_companion_prefs');
      if (raw && typeof raw === 'object') return { enabled: raw.enabled !== false, haptic: raw.haptic !== false };
    } catch (e) {}
    return { enabled: true, haptic: true };
  },
  haptic(type) {
    if (!this.companionPrefs().haptic) return;
    if (wx.vibrateShort) wx.vibrateShort({ type: type || 'light' });
  },
  onCompanionTap() {
    if (!this.companionPrefs().enabled) return;
    this.clearCompanionTap();
    const tier = this.data.companionGrowth || 0;
    const baseMood = this._baseCompanionMood || 'idle';
    const baseSrc = this._baseCompanionSrc || MiniCompanion.svgDataUri(baseMood, { size: 'M', growthTier: tier });
    const tapped = MiniCompanion.nextTapMood(this.data.companionMood || 'idle', tier);
    this.setData({ companionMood: tapped.mood, companionSrc: tapped.src });
    this.haptic('light');
    this._companionTapTimer = setTimeout(() => {
      this._companionTapTimer = null;
      this.setData({ companionMood: baseMood, companionSrc: baseSrc });
    }, 1600);
  },

  openSnap() {
    // 未确认的输入只附到离开时的副本，不覆盖实际组或待练目标，也不恢复「调整计划」授权。
    let draft = this.draft;
    const editor = this.data.groupEditor;
    if (this._hidden && editor && editor.dirty && draft && draft[editor.slot]) {
      const { slot, i, name, done, reps, weight } = editor;
      draft = { ...draft, [slot]: { ...draft[slot], correctPending: { i, name, done, reps, weight, touched: true } } };
    }
    return {
      programId: this.programId, day: this.day, draft, drafts: this.drafts, deloads: this.deloads,
      focus: this.focus || null,
      orderByDay: this.orderByDay,
      missBuffer: this._missBuffer,
      gate: this._qmGate,
      gates: this._qmGate ? { [this._qmGate.slot]: this._qmGate.reps } : null,
      open: !!this.expanded,
      date: this.recordId ? (this.date || this.data.date) : GZ.today(),
      bw: this.bw != null ? this.bw : (this.data.bw || ''),
      note: this.note != null ? this.note : (this.data.note || ''),
      recordId: this.recordId, createdAt: this.editCreatedAt, deload: this.deload,
      swap: this.swapState && (this.swapState.show || this.swapState.sel || this.swapState.q || this.swapState.weightTouched) ? this.swapState : null,
      rest: this.restUntil > Date.now() ? { until: this.restUntil, total: this.restTotal || 0, slot: this.restSlot || '', name: '' } : null
    };
  },
  persistOpen() {
    if (!this._openReady || !cloud.isSignedIn()) return false;
    return store.saveOpen(GZ.packOpenSession(this.openSnap())) !== false;
  },
  restoreOpen() {
    const snap = store.loadOpen();
    if (!GZ.applyOpenSession(this, snap)) return;
    this.clearOrderGesture();
    this._missBuffer = this.missBuffer || {};
    this._qmGate = this.gate && { ...this.gate, reps: this.gates[this.gate.slot] || '' };
    if (this.recordId) {
      this.recordId = null; this.editCreatedAt = null;
      this.day = null; this.draft = null; this.deload = undefined;
      this.bw = ''; this.note = ''; this.setDate(GZ.today());
      this.log = null; this.swap = null; this.rest = null;
    } else this.editCreatedAt = this.createdAt;
    this.expanded = (snap && typeof snap.open === 'boolean') ? !!snap.open : true;
    this._focusKey = this.day ? (this.day + '|' + (this.recordId || '')) : '';
    const log = this.log;
    if (log && log.slot) {
      // 兼容旧的单动作页草稿；恢复到列表原动作，不自动提交待填次数。
      this.focus = log.slot;
      this.expanded = true;
      const en = this.draft && this.draft[log.slot];
      if (en && log.hold != null && log.holdReps !== '') this._legacyInput = { slot: log.slot, i: log.hold, reps: log.holdReps };
      if (log.screen === 'gate') this._qmGate = { slot: log.slot, reps: log.gateReps || '' };
      this.log = null;
    }
    if (this.swap && this.swap.slotId) this.swapState = this.swap;
    if (this.rest && this.rest.until > Date.now()) {
      this.restUntil = this.rest.until;
      this.restTotal = this.rest.total || Math.max(1, Math.ceil((this.rest.until - Date.now()) / 1000));
      this.restSlot = this.rest.slot || '';
    }
    this.setDate(this.recordId ? (this.date || GZ.today()) : GZ.today());
    this.setData({ bw: this.bw || '', note: this.note || '' });
    this._restored = true;
  },
  rehydrateSwap() {
    const s = this.swapState;
    if (!s || !s.show || !s.slotId || s.curName) return;
    const db = this.db();
    const vm = GZ.buildTrain(db, { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload, date: this.date || GZ.today() });
    const it = (vm.items || []).find((x) => x.slotId === s.slotId);
    if (!it) { this.swapState = null; return; }
    const ctx = GZ.swapContext(db, this.day, s.slotId);
    this.swapState = {
      show: true, slotId: s.slotId, dayId: this.day, slotRole: it.role, category: ctx.category, fit: s.fit || 'plan',
      badgeLabel: it.badge || GZ.roleLabel(GZ.progressionOf(db).id, it.role),
      q: s.q || '', sel: s.sel || '', scope: s.scope || 'once', weightTouched: !!s.weightTouched,
      curName: it.name, planName: it.planName, isSub: it.sub, editing: !!this.recordId,
      week: ctx.week, weight: s.weightTouched ? s.weight : ctx.weightText
    };
    if (s.sel) {
      const rec = GZ.recommendWeight(db, s.sel, it.role, { preferLast: true });
      if (!s.weightTouched) this.swapState.weight = String(rec.weight);
      this.swapState.recText = rec.text;
      this.swapState.recUnit = rec.unit;
      this.swapState.recNote = rec.note;
      this.swapState.recSourceLabel = rec.sourceLabel || '';
      this.swapState.selEquip = rec.equip;
    }
  },
  db() { return store.load(); },

  refresh() {
    this.syncToday();
    const db = this.db();
    const active = GZ.activeProgram(db);
    const pid = GZ.activePid(db);
    // 计划切换后，常驻的 tab 仍可能持有同模板、同 slotId 的旧训练。
    if (pid && this.programId && this.programId !== pid) {
      this.day = null; this.draft = null; this.drafts = {}; this.deloads = {}; this.deload = undefined;
      this.focus = null;
      this.resetTrainOrder();
      this.resetTrainingUI();
    }
    if (pid) this.programId = pid;
    if (!db.days || !db.days.length || !GZ.canTrain(db)) {
      if (this.data.vm) this.resetTrainingUI();
      this.day = null;
      this.draft = null;

      const paused = active && active.status === 'paused';
      const ended = active && active.status === 'ended';
      if (!paused && !ended && cloud.isSignedIn() && cloud.isBootstrapping()) {
        this.setData({ vm: null, emptyState: null, bootLoading: true });
        return;
      }
      const syncFailed = !paused && !ended && cloud.restoreError();
      const g = MiniCompanion.growthInfo(db);
      const emptyMood = paused ? 'comfort' : 'idle';
      const emptySrc = MiniCompanion.svgDataUri(emptyMood, { size: 'M', growthTier: g.tier });
      this._baseCompanionMood = emptyMood;
      this._baseCompanionSrc = emptySrc;
      this.setData({
        vm: null,
        bootLoading: false,
        companionGrowth: g.tier,
        companionMood: emptyMood,
        companionSrc: emptySrc,
        emptyState: paused ? {
          kind: 'paused',
          programId: active.id,
          title: '「' + active.name + '」已暂停',
          sub: '历史记录和进度已完整保留，随时可以继续训练，或挑选一套新计划。',
          cta: '继续训练',
          subAction: '浏览全部计划'
        } : ended ? {
          kind: 'ended',
          title: '「' + active.name + '」已结束',
          sub: '这套计划的历史记录已归档，挑选下一套计划即可开始新阶段。',
          cta: '挑选下一套计划',
          subAction: '查看训练数据'
        } : syncFailed ? {
          kind: 'sync_error',
          title: '暂时无法加载你的计划',
          sub: syncFailed,
          cta: '重新加载'
        } : {
          kind: 'none',
          title: '先选一套训练计划',
          sub: '两步按目标、场地与每周频次匹配，或自由浏览 18 套训练计划。' + (cloud.isSignedIn() ? '' : '登录微信后数据自动保存。'),
          cta: '两步帮我选计划',
          subAction: cloud.isSignedIn() ? '同步训练记录' : '恢复已有记录'
        }
      });
      const confirmedNoPlan = !paused && !ended && !syncFailed && (!cloud.isSignedIn() || cloud.hasSyncedInSession());
      if (confirmedNoPlan && !this._hidden && !this.data.authSheet.show && !this._autoOnboarded && GZ.needsOnboarding && GZ.needsOnboarding(db) && app.globalData && !app.globalData.onboardingDismissed) {
        this._autoOnboarded = true;
        this.goOnboarding();
      }
      return;
    }
    this._autoOnboarded = false;
    if (this.data.emptyState || this.data.bootLoading) this.setData({ emptyState: null, bootLoading: false });
    if (!this.day || !GZ.dayById(db, this.day)) {
      this.day = GZ.recommend(db).day;
      if (!GZ.dayById(db, this.day)) this.day = db.days[0].id;
      this.draft = null;
      this.focus = null;
    }
    if (!this.drafts) this.drafts = {};
    if (!this.draft) this.draft = this.drafts[this.day] || GZ.blankDraft(db, this.day);
    this.drafts[this.day] = this.draft;
    // 旧版在草稿中存了界面中文，进阶引擎只接受末组余力枚举。
    Object.values(this.draft).forEach((en) => {
      if (en && Object.prototype.hasOwnProperty.call(legacyEffort, en.effort)) en.effort = legacyEffort[en.effort];
    });
    if (this.deload === undefined && this.deloads && this.deloads[this.day]) this.deload = true;
    const vm = GZ.buildTrain(db, { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload, date: this.date || GZ.today() });
    this.applyTrainOrder(vm);
    const items = vm.items || [];
    const fkey = vm.day + '|' + (this.recordId || '');
    let focus = this.focus;
    if (this._focusKey !== fkey || !focus || !items.some((x) => x.slotId === focus)) {
      const open = items.find((x) => !x.skip && !x.logged);
      focus = open ? open.slotId : (items[0] && items[0].slotId);
      this._focusKey = fkey;
      this.expanded = !!focus;
      this._qmGate = null;
    }
    this.focus = focus;
    const started = Home.sessionStarted(vm);
    const curItem = items.find((x) => x.slotId === focus) || items[0] || null;
    const pos = Home.positionOf(vm, curItem && curItem.slotId);
    const ready = vm.total > 0 && vm.filled === vm.total && !vm.locked;
    let mode = 'log';
    if (this.saveFail && !vm.editing && ready) mode = 'retry';
    else if (vm.editing && ready) mode = 'edit';
    else if (ready) mode = 'ready';
    items.forEach((it, i) => {
      const en = SL.migrate(this.entry(it.slotId), it);
      describeSets(it, en);
      it.schemeText = it.inputType === 'wave' ? it.sets + ' 组' : Home.listSchemeLine({ ...it, badge: '' });
      it.needsWeight = needsWeight(it, en);
      it.weightUnit = it.needsWeight ? '' : Home.weightUnit(it);
      // 两组动作在首组后已进入末组。先确认或略过试重，再单独询问末组余力。
      it.showEffort = !it.skip && !it.sub && !vm.locked && !vm.deload &&
        (it.askEffort || (it.logged && (it.inputType === 'sets' || it.inputType === 'linear'))) &&
        !this.buildTrialFeedback(it);
      it.ord = (i < 9 ? '0' : '') + (i + 1);
      it.current = it.slotId === focus;
      it.doneLogged = !!(it.logged && !it.hasMiss);
    });
    const exBlocks = items.map((it) => ({ key: it.slotId, item: it }));
    const loggedCur = !!(curItem && curItem.doneLogged);
    const restLeft = this.restUntil && (!this.restSlot || this.restSlot === focus) ? Math.max(0, Math.ceil((this.restUntil - Date.now()) / 1000)) : 0;
    const homeCue = MiniCompanion.buildHomeCue(db, vm, {
      date: this.date || GZ.today(),
      focusItem: curItem,
      started: started,
      ready: ready,
      restSeconds: restLeft
    });
    const fallbackPrompt = Home.guidePrompt({
      dayName: vm.dayName, name: curItem && curItem.name, done: curItem && curItem.done, sets: curItem && curItem.sets,
      logged: loggedCur, skipped: curItem && curItem.skip, ready: ready, started: started, editing: vm.editing,
      isNextWeek: !!vm.isNextWeek
    });
    this._baseCompanionMood = homeCue.mood;
    this._baseCompanionSrc = homeCue.src;
    const histToday = CompanionHistory.build(db, this.date || GZ.today());
    const todayRecId = !vm.editing && !vm.locked && histToday.trainedToday ? (histToday.todayRecId || '') : '';
    const nextDayPreview = !!(todayRecId && !vm.isNextWeek && !vm.locked && !vm.editing && !started);
    let stampText = Home.sessionStamp(this.date || GZ.today(), vm.weekInCycle, vm.cycle, vm.day, { isNextWeek: !!vm.isNextWeek });
    if (nextDayPreview) {
      const parts = stampText.split(' · ');
      stampText = '下次预告 · ' + (parts.length > 1 ? parts.slice(1).join(' · ') : stampText);
    }
    if (vm.dayName && GZ.activePid(db) !== GZ.LEGACY_PID) stampText += ' · ' + vm.dayName;
    const home = {
      prompt: homeCue.text || fallbackPrompt,
      stamp: stampText,
      isNextWeek: !!vm.isNextWeek,
      nextDayPreview,
      index: pos.index, total: pos.total, started: started, ready: ready,
      mode: mode,
      showFoot: mode === 'retry' || mode === 'edit'
    };
    const qm = !vm.locked && curItem ? this.buildQuickMenu(vm, curItem, restLeft) : null;
    const trialFeedback = !vm.locked && !vm.editing ? this.buildTrialFeedback(curItem) : null;
    if (!trialFeedback || !trialFeedback.feeling) this._trialChoice = null;
    const patch = {
      vm, exBlocks, focus, home, qm, todayRecId, trialFeedback,
      companionGrowth: homeCue.growthTier,
      companionMood: this._companionTapTimer ? this.data.companionMood : homeCue.mood,
      companionSrc: this._companionTapTimer ? this.data.companionSrc : homeCue.src,
      companionEnabled: this.companionPrefs().enabled,
      expanded: !!this.expanded
    };
    this.setData(patch);
    if (this._restored && curItem && !vm.locked) {
      const en = this.entry(curItem.slotId);
      let saved = en.correctPending;
      delete en.correctPending;
      if (this._legacyInput && this._legacyInput.slot === focus) {
        saved = { ...this._legacyInput, name: curItem.name, done: en.groups.length, weight: qm.weight };
      }
      this._legacyInput = null;
      if (saved && saved.name === curItem.name && saved.done === en.groups.length && saved.i >= 0 && saved.i < curItem.sets) {
        this.openGroupEditor({ currentTarget: { dataset: { slot: focus, i: saved.i } } });
        if (this.data.groupEditor) {
          this.setData({ 'groupEditor.reps': saved.reps, 'groupEditor.weight': saved.weight, 'groupEditor.dirty': true });
        }
      }
    }
    this.persistOpen();
    this.rehydrateSwap();
    if (this._restored) {
      this._restored = false;
      this.finishIfReady();
      if (!this.data.result && typeof getCurrentPages === 'function' && getCurrentPages().length === 1) {
        if (this.swapState && this.swapState.show) {
          app.globalData.trainHost = this;
          wx.navigateTo({ url: '/pages/exercise-swap/exercise-swap' });
        }
      }
    }
  },

  rememberDay() {
    if (!this.day || this.recordId) return;
    if (!this.drafts) this.drafts = {};
    if (this.draft) this.drafts[this.day] = this.draft;
    if (!this.deloads) this.deloads = {};
    if (this.deload) this.deloads[this.day] = true; else delete this.deloads[this.day];
  },
  switchDay(day) {
    if (this.recordId) return;
    if (day && day !== this.day) {
      this.rememberDay();
      this.resetTrainingUI();
      this.day = day;
      if (!this.drafts) this.drafts = {};
      this.draft = this.drafts[day] || GZ.blankDraft(this.db(), day);
      this.drafts[day] = this.draft;
      this.deload = this.deloads && this.deloads[day] ? true : undefined;
      this.focus = null; this._focusKey = ''; this.expanded = true;
    }
    this.refresh();
  },

  startEdit(id) {
    if (!id) return this.refresh();
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },
  cancelEdit() {
    this.recordId = null; this.day = null; this.draft = null; this.deload = undefined;
    this.bw = ''; this.note = '';

    this.swapState = null;
    this.focus = null; this._focusKey = ''; this.expanded = true;
    this._qmGate = null;
    this.setDate(GZ.today()); this.setData({ bw: '', note: '' });
    this.refresh();
  },

  // ---- 交互 ----
  onDay(e) { this.switchDay(e.currentTarget.dataset.day); },
  onRow(e) {
    if (this.ignoreOrderTap(e)) return;
    const slot = e.currentTarget.dataset.slot;
    if (!slot) return;
    this.focus = slot;
    this.expanded = true;
    this._qmGate = null;
    this.refresh();
  },
  onQmCollapse(e) {
    if (this.ignoreOrderTap(e)) return;
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    if (slot === this.focus) {
      this.expanded = !this.expanded;
      this._qmGate = null;
      this.refresh();
    }
  },
  // 未确认的建议只绑定当前首组对象，不进草稿或末组体感。
  buildTrialFeedback(it) {
    if (!it || !it.trial || it.trial.fixed || !it.canAdjust || it.skip || it.sets < 2) return null;
    const en = this.entry(it.slotId);
    if (en.trialDone || !en.groups || en.groups.length !== 1 || needsWeight(it, en)) return null;
    const first = en.groups[0];
    if (!positiveWeight(first.weight)) return null;
    const choice = this._trialChoice && this._trialChoice.first === first ? this._trialChoice : null;
    return {
      slot: it.slotId, unit: it.trial.unit || it.unitText, remaining: it.sets - 1,
      firstWeight: first.weight, reps: first.reps, current: SL.setWeight(it, en, 1),
      feeling: choice ? choice.feeling : '', weight: choice ? choice.weight : null,
      note: choice ? choice.note : '还能规范做 2–3 次就好，不用做到力竭。'
    };
  },
  trialItem(slot) {
    const vm = this.data.vm;
    if (!vm || vm.locked || vm.editing || this._writing || this._saving || !cloud.isSignedIn()) return null;
    if (slot !== this.focus || !this.data.trialFeedback) return null;
    const it = vm.items.find((x) => x.slotId === slot);
    return this.buildTrialFeedback(it) ? it : null;
  },
  onTrialChoose(e) {
    const { slot, feeling, d } = e.currentTarget.dataset;
    const it = this.trialItem(slot);
    if (!it) return;
    const first = this.entry(slot).groups[0];
    if (feeling) {
      const min = (it.scheme && it.scheme.repMin) || SL.prescribedReps(it, 0);
      const rec = FirstLoad.suggest(it.trial, first.weight, feeling, first.reps, min, GZ.dumbbellNudge);
      this._trialChoice = { first, feeling, note: rec.note, weight: positiveWeight(rec.weight) ? rec.weight : null };
    } else {
      const choice = this._trialChoice;
      if (!choice || choice.first !== first || choice.weight == null) return;
      const next = nudge(it, choice.weight, d);
      if (!positiveWeight(next)) return;
      choice.weight = next;
      choice.note = '已手动调整，确认后只用于剩余组。';
    }
    this.setData({ trialFeedback: this.buildTrialFeedback(it) });
  },
  onTrialConfirm(e) {
    const { slot, action } = e.currentTarget.dataset;
    const it = this.trialItem(slot);
    if (!it || !['apply', 'keep', 'edit'].includes(action)) return;
    if (action === 'edit') return this.openGroupEditor({ currentTarget: { dataset: { slot, scope: 'remaining' } } });
    const en = this.entry(slot);
    const feedback = this.buildTrialFeedback(it);
    if (action === 'apply' && !positiveWeight(feedback.weight)) return;
    const next = Object.assign({}, en, { trialDone: true });
    if (action === 'apply') {
      SL.syncWeight(next, it, feedback.weight);
      next.pending = Object.assign({}, en.pending || SL.defaultPending(en, it), {
        weight: feedback.weight, weightTouched: true
      });
    }
    const prev = Object.assign({}, en);
    this.replaceEntry(slot, next);
    if (!this.persistOpen()) {
      this.replaceEntry(slot, prev);
      wx.showToast({ title: '调整未保存，请重试', icon: 'none' });
      return;
    }
    this.refresh();
  },
  canLogWeight(it, additions) {
    if (!it || it.skip) return false;
    if (!it.trial || (additions ? additions.every((g) => positiveWeight(g.weight)) : !needsWeight(it, this.entry(it.slotId)))) return true;
    wx.showToast({ title: '请先填写实际重量', icon: 'none' });
    if (!this.data.groupEditor) this.openGroupEditor({ currentTarget: { dataset: { slot: it.slotId } } });
    return false;
  },
  buildQuickMenu(vm, it, restLeft) {
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const groups = en.groups || [];
    const done = groups.length;
    const sets = it.sets || 1;
    const gate = this._qmGate && this._qmGate.slot === it.slotId ? this._qmGate : null;
    if (gate) gate.index = sets - 1;
    const currentIdx = done >= sets ? -1 : (gate ? gate.index : done);
    const dots = [];
    for (let i = 0; i < sets; i++) {
      const isDone = i < done;
      const isNow = !it.skip && i === currentIdx;
      const isAmrap = SL.isAmrapIndex(it, i);
      dots.push({
        i,
        done: isDone,
        miss: it.misses.includes(i + 1),
        now: isNow,
        amrap: isAmrap,
        lab: (i + 1) + (isAmrap ? '+' : '')
      });
    }
    const cap = SL.repCap(it.inputType);
    const repOptions = [];
    if (gate) for (let n = 0; n <= cap; n++) repOptions.push(String(n));
    const idx = gate ? gate.index : Math.min(done, Math.max(0, sets - 1));
    const target = SL.groupTarget(it, en, idx);
    const gateReps = gate ? String(gate.reps == null ? '' : gate.reps) : '';
    const gateIdx = Math.max(0, Math.min(cap, Number(gateReps !== '' ? gateReps : target.reps) || 0));
    const restActive = !!(restLeft > 0 && (!this.restSlot || this.restSlot === it.slotId));
    const allDone = !it.skip && done >= sets;
    const amrapPending = !allDone && SL.isAmrapIndex(it, sets - 1);
    return {
      slot: it.slotId,
      name: it.name,
      missText: it.misses.length ? '第 ' + it.misses.join('、') + ' 组未达标' : (it.hasMiss ? '未达标' : ''),
      skipped: !!it.skip,
      allDone,
      done,
      sets,
      dots,
      goalNum: target.text,
      isBW: !!it.isBW,
      isCardio: !!it.isCardio,
      weight: GZ.fmtW(target.weight),
      needsWeight: it.needsWeight,
      trialHint: it.trial && !done ? it.trial.note : '',
      unit: Home.weightQualifier(it) ? 'kg ' + Home.weightQualifier(it) : 'kg',
      gateOpen: !!gate,
      gateIndex: gate ? gate.index : -1,
      gateTitle: gate ? ('第 ' + (gate.index + 1) + ' 组 · 目标 ' + target.text + (it.isCardio ? ' 分钟' : ' 次')) : '',
      gateReps,
      gateIdx,
      repOptions,
      repsUnit: it.isCardio ? '分钟' : '次',
      restActive,
      restUrgent: restLeft > 0 && restLeft <= 10,
      restText: fmtSec(restLeft),
      targetSub: amrapPending ? '按目标补齐未记组，末组需填实际次数' : '只补齐未记的组，保留已记数据',
      effort: en.effort || '',
      showEffort: it.showEffort,
      preview: it.preview || null
    };
  },
  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  onQmGateReps(e) {
    if (!this._qmGate) return;
    this._qmGate.reps = String(e.detail.value == null ? '' : e.detail.value);
    this.refresh();
  },
  onQmGateSave() {
    if (!this._qmGate || this._writing || this._saving) return;
    if (!authGate.requireLogin(this, () => this.onQmGateSave(), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === this._qmGate.slot);
    if (!this.canLogWeight(it)) return;
    const raw = String(this._qmGate.reps == null ? '' : this._qmGate.reps).trim();
    if (raw === '') {
      wx.showToast({ title: it.isCardio ? '请选择实际分钟' : '请选择末组实际次数', icon: 'none' });
      return;
    }
    this.completeRemaining(it, Number(raw));
  },
  onQmGateCancel() {
    this._qmGate = null;
    this.refresh();
  },
  onQmAll(e) {
    if (this._writing || this._saving) return;
    const slot = e.currentTarget.dataset.slot || this.focus;
    if (!authGate.requireLogin(this, () => this.onQmAll({ currentTarget: { dataset: { slot } } }), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存'
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!this.canLogWeight(it) || it.isCardio) return;
    this.completeRemaining(it);
  },
  completeRemaining(it, lastReps) {
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const done = (en.groups || []).length;
    if (done >= it.sets) return;
    if (lastReps == null && SL.isAmrapIndex(it, it.sets - 1)) {
      this._qmGate = { slot: it.slotId, index: it.sets - 1, reps: '' };
      this.refresh();
      return;
    }
    const additions = [];
    for (let i = done; i < it.sets; i++) {
      const target = SL.groupTarget(it, en, i);
      additions.push({ index: i, reps: target.amrap ? lastReps : target.reps, weight: target.weight });
    }
    if (SL.othersSettled(this.data.vm.items, it.slotId)) {
      this.pendingClose = additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyHomeBatch(it, additions);
  },
  applyHomeBatch(it, additions, afterPersist) {
    if (this._writing || !additions || !additions.length || !this.canLogWeight(it, additions)) return false;
    const en = this.entry(it.slotId);
    const prev = JSON.parse(JSON.stringify(en));
    const actuals = this._missBuffer && this._missBuffer[it.slotId];
    const gate = this._qmGate;
    this._qmGate = null;
    this._writing = true;
    const result = SL.commitBatch(en, it, additions, (next) => {
      this.replaceEntry(it.slotId, next);
      const ok = this.persistOpen();
      if (!ok || (afterPersist && !afterPersist())) {
        this._qmGate = gate;
        this.replaceEntry(it.slotId, prev);
        if (actuals) this._missBuffer[it.slotId] = actuals;
        if (ok) this.persistOpen();
        return false;
      }
      return true;
    });
    this._writing = false;
    if (!result.ok) {
      this._qmGate = gate;
      wx.showToast({ title: result.reason === 'empty' ? '填写本次次数' : '这次没能记下', icon: 'none' });
      this.refresh();
      return false;
    }
    this.haptic('light');
    if (result.last) {
      this.advanceExercise(it);
      return true;
    }
    this.restUntil = Date.now() + (it.rest || 60) * 1000;
    this.restTotal = it.rest || 60;
    this.restSlot = it.slotId;
    this.armRest();
    this.refresh();
    return true;
  },
  advanceExercise(it) {
    this._qmGate = null;
    this.restUntil = 0;
    this.clearTimer();
    // 当前项之外的状态未变化，按用户刚排好的顺序向后找，末尾回绕。
    const next = Home.nextExercise(this.data.vm, it.slotId);
    this.focus = next ? next.slotId : it.slotId;
    this.expanded = true;
    this.refresh();
    if (!next) return this.finishIfReady();
    if (!wx.createSelectorQuery || !wx.pageScrollTo || !wx.nextTick) return;
    wx.nextTick(() => {
      wx.createSelectorQuery().select('.ex.is-open').boundingClientRect((rect) => {
        if (!rect || this._hidden || this.focus !== next.slotId || this.data.orderDrag) return;
        const height = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowHeight;
        if (rect.top < this.data.topInset || rect.top + Math.min(rect.height, 156) > height - 100) {
          wx.pageScrollTo({ selector: '.ex.is-open', offsetTop: -this.data.topInset, duration: 220 });
        }
      }).exec();
    });
  },
  onQmEffort(e) {
    const slot = e.currentTarget.dataset.slot || this.focus;
    const val = e.currentTarget.dataset.v;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it || !it.showEffort || !['easy', 'steady', 'hard'].includes(val)) return;
    const en = this.entry(slot);
    en.effort = en.effort === val ? '' : val;
    if (!en.effort) delete en.effort;
    this.persistOpen();
    this.refresh();
  },
  openMissSheet(e) {
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it || it.skip) return;
    if (!this._missBuffer) this._missBuffer = {};
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const groups = en.groups || [];
    const sets = it.sets || 1;
    const buffered = this._missBuffer[it.slotId];
    const useBuf = !!(buffered && Array.isArray(buffered) && buffered.length === sets);
    const cap = SL.repCap(it.inputType);
    const repOptions = [];
    for (let n = 0; n <= cap; n++) repOptions.push(String(n));
    const rows = [];
    for (let i = 0; i < sets; i++) {
      const g = groups[i];
      const b = useBuf ? buffered[i] : null;
      const target = SL.groupTarget(it, en, i);
      const repsStr = b ? String(b.reps == null ? '' : b.reps) : (g ? String(g.reps) : '');
      const defIdx = repsStr !== '' ? Math.max(0, Math.min(cap, Number(repsStr) || 0)) : Math.max(0, Math.min(cap, (Number(target.reps) || 1) - 1));
      const wStr = b && b.weight != null ? String(b.weight) : (g ? String(g.weight) : (it.needsWeight ? '' : String(target.weight)));
      rows.push({
        i,
        label: '第 ' + (i + 1) + ' 组',
        targetText: '目标 ' + target.text,
        recorded: !!g,
        reps: repsStr,
        repIdx: defIdx,
        pickerIdx: defIdx,
        weight: wStr
      });
    }
    const ready = this.missReady(rows, it.trial);
    this.setData({
      moreOpen: false,
      missSheet: {
        slot: it.slotId,
        name: it.name,
        trial: !!it.trial,
        isBW: !!it.isBW,
        isCardio: !!it.isCardio,
        unit: it.unitText || 'kg',
        repsUnit: it.isCardio ? '分钟' : '次',
        repOptions,
        ready,
        rows
      }
    });
  },
  closeMissSheet() {
    // 保留 _missBuffer 草稿，重新打开时自动恢复，直到保存或切换训练日
    this.setData({ missSheet: null });
  },
  missReady(rows, trial) {
    return rows.every((r) => /^\d+$/.test(r.reps) && String(r.weight).trim() !== '' &&
      Number.isFinite(Number(r.weight)) && Number(r.weight) >= 0 && (!trial || positiveWeight(r.weight)));
  },
  syncMissBuffer(slot, rows) {
    if (!slot || !Array.isArray(rows)) return;
    if (!this._missBuffer) this._missBuffer = {};
    this._missBuffer[slot] = rows.map((r) => ({ reps: r.reps, weight: r.weight }));
    this.persistOpen();
  },
  onMissPick(e) {
    const i = Number(e.currentTarget.dataset.i);
    const ms = this.data.missSheet;
    if (!ms || !ms.rows[i]) return;
    const val = String(e.detail.value == null ? '' : e.detail.value);
    const idxVal = Math.max(0, Number(val) || 0);
    const rows = ms.rows.map((r, idx) => idx === i ? Object.assign({}, r, { reps: val, repIdx: idxVal, pickerIdx: idxVal }) : r);
    this.syncMissBuffer(ms.slot, rows);
    const ready = this.missReady(rows, ms.trial);
    this.setData({ 'missSheet.rows': rows, 'missSheet.ready': ready });
  },
  onMissInput(e) {
    const i = Number(e.currentTarget.dataset.i);
    const k = e.currentTarget.dataset.k || 'reps';
    const ms = this.data.missSheet;
    if (!ms || !ms.rows[i]) return;
    const rows = ms.rows.map((r, idx) => idx === i ? Object.assign({}, r, { [k]: e.detail.value }) : r);
    this.syncMissBuffer(ms.slot, rows);
    const ready = this.missReady(rows, ms.trial);
    this.setData({ 'missSheet.rows': rows, 'missSheet.ready': ready });
  },
  onMissSave() {
    const ms = this.data.missSheet;
    if (!ms) return;
    if (!authGate.requireLogin(this, () => this.onMissSave(), {
      title: '保存实际完成前，请先微信登录',
      reason: '登录微信后即可保存实际完成次数',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === ms.slot);
    if (!it || it.skip || it.name !== ms.name) return this.closeMissSheet();
    if (!this.missReady(ms.rows, it.trial)) {
      wx.showToast({ title: '请填写每组实际重量和次数', icon: 'none' });
      return;
    }
    if (!it.logged && SL.othersSettled(this.data.vm.items, it.slotId)) {
      wx.showModal({
        title: '保存并完成本次训练？', content: '确认后会按每组实际数据生成战报。',
        success: (res) => {
          if (res.confirm && this.data.missSheet === ms) this.saveActualGroups(it, ms);
        }
      });
      return;
    }
    this.saveActualGroups(it, ms);
  },
  saveActualGroups(it, ms) {
    const en = this.entry(it.slotId);
    const prev = JSON.parse(JSON.stringify(en));
    const nextGroups = ms.rows.map((r, i) => {
      const g = en.groups[i];
      const actual = { reps: SL.clampReps(r.reps, it.inputType), weight: Number(r.weight) };
      if (g && g.reps !== actual.reps) actual.correctedFrom = g.correctedFrom != null ? g.correctedFrom : g.reps;
      else if (g && g.correctedFrom != null) actual.correctedFrom = g.correctedFrom;
      return actual;
    });
    const next = Object.assign({}, en, { groups: nextGroups, pending: null });
    if (it.trial) {
      SL.syncWeight(next, it, nextGroups[nextGroups.length - 1].weight);
    }
    SL.syncEngine(next, it);
    this.replaceEntry(it.slotId, next);
    if (!this.persistOpen()) {
      this.replaceEntry(it.slotId, prev);
      this.syncMissBuffer(it.slotId, ms.rows);
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      return;
    }
    this.setData({ missSheet: null });
    this.haptic('light');
    if (!it.logged) return this.advanceExercise(it);
    this.refresh();
    this.finishIfReady();
  },
  openTodayShare() {
    if (!this.data.todayRecId) return;
    this.setData({ share: { show: true, kind: 'day', recordId: this.data.todayRecId, week: 0, ym: '' } });
  },
  onChooseFirstPlan() {
    if (GZ.needsOnboarding(this.db())) this.goOnboarding();
  },
  goOnboarding() {
    if (this._navigatingOnboard) return;
    this._navigatingOnboard = true;
    wx.navigateTo({
      url: '/pages/onboarding/onboarding',
      complete: () => { this._navigatingOnboard = false; }
    });
  },
  goChoosePlan() { app.globalData.openPlanPicker = true; wx.switchTab({ url: '/pages/plan/plan' }); },
  onRestoreRecords() {
    if (!authGate.requireLogin(this, () => {
      if (!this.db().days.length) wx.showToast({ title: '当前账号暂无历史计划', icon: 'none' });
    }, { title: '登录后恢复训练记录' })) return;
    return this.onRetrySync();
  },
  onRetrySync() {
    return cloud.pullOnLaunch();
  },
  onResumePaused() {
    const st = this.data.emptyState;
    if (!st || !st.programId) return this.goChoosePlan();
    if (!authGate.requireLogin(this, () => this.onResumePaused(), {
      title: '恢复训练计划前，请先微信登录',
      reason: '登录微信后即可同步恢复你的训练计划'
    })) return;
    const db = this.db();
    try {
      GZ.resumeProgram(db, st.programId);
      store.save(db);
      this.refresh();
      wx.showToast({ title: '已恢复训练', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '恢复失败', icon: 'none' });
    }
  },
  onEditLocked(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },
  entry(slot) { return this.draft[slot] || (this.draft[slot] = { v: null, done: 0 }); },

  // ---- 更换动作 ----
  openSwap(e) {
    if (this._navLock) return;

    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    if (!authGate.requireLogin(this, () => this.openSwap({ currentTarget: { dataset: { slot } } }), {
      title: '更换训练动作前，请先微信登录',
      reason: '登录微信后即可调整并保存你的训练动作'
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it) return;
    const db = this.db(), ctx = GZ.swapContext(db, this.day, slot);
    this.swapState = {
      show: true, slotId: slot, dayId: this.day, slotRole: it.role, category: ctx.category, fit: 'plan', q: '', sel: '', scope: 'once',
      badgeLabel: it.badge || GZ.roleLabel(GZ.progressionOf(db).id, it.role),
      curName: it.name, planName: it.planName, isSub: it.sub, editing: !!this.recordId, week: ctx.week, weight: ctx.weightText
    };
    this.setData({ moreOpen: false });
    this.persistOpen();
    this._navLock = true;
    app.globalData.trainHost = this;
    wx.navigateTo({
      url: '/pages/exercise-swap/exercise-swap',
      complete: () => { this._navLock = false; }
    });
  },
  closeSwap() {
    if (this.swapState) {
      this.swapState.show = false;
      this.swapState.sel = '';
      this.swapState.q = '';
      this.swapState.weightTouched = false;
    }
    this.persistOpen();
  },
  swapPick(e) {
    const s = this.swapState, name = e.currentTarget.dataset.name;
    if (name === s.curName) return this.closeSwap();
    s.sel = name;
    const rec = GZ.recommendWeight(this.db(), name, s.slotRole, { preferLast: true });
    s.weight = String(rec.weight);
    s.weightTouched = false;
    s.recText = rec.text; s.recUnit = rec.unit; s.recNote = rec.note; s.recSourceLabel = rec.sourceLabel || ''; s.selEquip = rec.equip;
    this.persistOpen();
  },
  swapScope(e) { this.swapState.scope = e.currentTarget.dataset.s; this.persistOpen(); },
  swapWeight(e) { this.swapState.weight = e.detail.value; this.swapState.weightTouched = true; this.persistOpen(); },
  swapRestore(onDone) {
    const s = this.swapState;
    if (!s || !s.slotId) return;
    const en = this.entry(s.slotId);
    const had = !!((en.groups && en.groups.length) || en.done || (en.v != null && en.v !== ''));
    const go = () => {
      const hadHeld = !!(en.held && en.held[s.planName]);
      this.retargetLogged(en, s.curName, s.planName);
      delete en.ex;
      if (!hadHeld) en.w = null;
      this.closeSwap(); this.refresh();
      if (typeof onDone === 'function') onDone();
    };
    if (had) {
      wx.showModal({
        title: '恢复原动作？',
        content: '已记下的组留在原来的动作上，不会算进「' + s.planName + '」。',
        success: (r) => { if (r.confirm) go(); }
      });
      return;
    }
    go();
  },
  retargetLogged(en, fromName, toName) {
    if (this.swapState && this.restSlot === this.swapState.slotId) {
      this.restUntil = 0;
      this.clearTimer();
    }
    const stashed = SL.holdForSwap(en, fromName);
    const back = SL.restoreHeld(stashed, toName);
    const keep = stashed.held;
    if (keep[fromName] && en.trialDone) keep[fromName].trialDone = true;
    if (keep[toName] && keep[toName].trialDone) back.trialDone = true;
    else delete back.trialDone;
    // 取回后以当前草稿为准，避免撤销首组后再次换回时复活旧记录。
    delete keep[toName];
    if (this._missBuffer && this.swapState) delete this._missBuffer[this.swapState.slotId];
    this._qmGate = null;
    Object.keys(en).forEach((k) => { delete en[k]; });
    Object.assign(en, back, { held: keep });
  },
  applySwap(en, s) {
    if (s.scope === 'once' || s.editing) {
      this.retargetLogged(en, s.curName, s.sel);
      en.ex = s.sel; en.w = Number(s.weight) || 0;
      wx.showToast({ title: '本次改为 ' + s.sel, icon: 'none' });
      return true;
    }
    const w = parseFloat(s.weight);
    if (isNaN(w) || w < 0) { wx.showToast({ title: '请填写起始重量', icon: 'none' }); return false; }
    const db = this.db(), r = GZ.swapSlot(db, s.dayId, s.slotId, s.sel, w);
    if (r && r.error) { wx.showToast({ title: r.error, icon: 'none' }); return false; }
    if (!store.save(db)) { wx.showToast({ title: '这次更换还没记到本机', icon: 'none' }); return false; }
    this.retargetLogged(en, s.curName, s.sel);
    delete en.ex; en.w = null; en.editW = false;
    wx.showToast({ title: r && r.base ? '已更换为 ' + s.sel : '第 ' + r.fromWeek + ' 周起改为 ' + s.sel, icon: 'none' });
    return true;
  },
  swapConfirm(onDone) {
    const s = this.swapState, en = this.entry(s.slotId);
    const had = !!((en.groups && en.groups.length) || en.done || (en.v != null && en.v !== '') || (en.held && Object.keys(en.held).length));
    const go = () => {
      if (this.applySwap(en, s)) {
        this.closeSwap(); this.refresh();
        if (typeof onDone === 'function') onDone();
      }
    };
    if (had) {
      wx.showModal({
        title: '更换这个动作？',
        content: '已记下的组留在「' + s.curName + '」上，不会算进「' + s.sel + '」。换过去从它自己的组开始，换回来还能看到。',
        success: (r) => { if (r.confirm) go(); }
      });
      return;
    }
    go();
  },

  onSkip(e) {
    const slot = e.currentTarget.dataset.slot;
    if (!authGate.requireLogin(this, () => this.onSkip({ currentTarget: { dataset: { slot } } }), {
      title: '调整本次训练前，请先微信登录',
      reason: '登录微信后即可记录跳过动作与本次训练状态'
    })) return;
    const en = this.entry(slot);

    const vm = this.data.vm;
    const skipIt = (vm.items || []).find((x) => x.slotId === slot);
    if (!skipIt || vm.locked) return;
    const toggle = () => {
      if (!this.draft || this.draft[slot] !== en) return;
      en.skip = !en.skip;
      if (!this.persistOpen()) {
        en.skip = !en.skip;
        wx.showToast({ title: '调整未保存，请重试', icon: 'none' });
        return;
      }
      if (en.skip) return this.advanceExercise(skipIt);
      this.focus = slot;
      this.expanded = true;
      this.refresh();
      this.finishIfReady();
    };
    const nLogged = (en.groups && en.groups.length) || en.done || 0;
    const closes = !!(skipIt && !en.skip && SL.skipWouldClose(vm.items, skipIt));
    if (!en.skip && (nLogged || closes)) {
      let content = nLogged
        ? ('已记下 ' + nLogged + ' 组，跳过后本动作不计入完成，稍后可恢复。')
        : '跳过后本动作不计入完成，稍后可恢复。';
      if (closes) content += '跳过后将完成本次训练。';
      wx.showModal({
        title: '跳过这个动作？',
        content: content,
        success: (r) => { if (r.confirm) toggle(); }
      });
      return;
    }
    toggle();
  },

  clearTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } },

  // ---- 提交结算 ----
  onSubmit() {
    const vm = this.data.vm;
    if (!vm || vm.locked) return;
    if (this.recordId) return this.save({ edit: true });
    if (!(vm.total > 0 && vm.filled === vm.total)) return;
    this.save();
  },

  save() {
    if (!authGate.requireLogin(this, () => this.save(), {
      title: '保存本次训练前，请先微信登录',
      reason: '登录微信后将本次训练永久保存至你的历史记录',
      skipRefreshBeforeResume: true
    })) return;
    const db = this.db();
    // 旧草稿可能只有 done 前缀或占位重量，不能在恢复/跳过其他动作时自动结算。
    const invalid = this.data.vm.items.find((it) => {
      if (!it.trial || it.skip) return false;
      const groups = this.entry(it.slotId).groups || [];
      return groups.length < it.sets || groups.some((g) => !positiveWeight(g.weight));
    });
    if (invalid) {
      this.openMissSheet({ currentTarget: { dataset: { slot: invalid.slotId } } });
      wx.showToast({ title: '请核对每组实际重量和次数', icon: 'none' });
      return;
    }
    const bwRaw = this.bw != null ? this.bw : this.data.bw;
    const bw = bwRaw ? Number(bwRaw) : null;
    // 新建训练严格按用户实际完成保存时的当天日期落库；仅编辑历史记录时沿用原记录日期
    const saveDate = this.recordId ? (this.date || this.data.date || GZ.today()) : GZ.today();
    const rec = GZ.saveRecord(db, {
      id: this.recordId, date: saveDate, day: this.day, deload: this.data.vm.deload,
      note: this.note != null ? this.note : this.data.note, bw, entries: this.draft,
      createdAt: this.recordId ? this.editCreatedAt : Date.now()
    });
    if (!this.recordId && bw > 0) db.params.bodyWeight = bw; // 编辑历史训练不回滚当前档案体重
    if (!store.save(db)) {
      if (this.recordId) {
        wx.showToast({ title: '这次修改还没记到本机', icon: 'none' });
        this.refresh();
        return;
      }
      this.saveFail = true;

      this.result = null;
      wx.showToast({ title: '这次训练还没记到本机', icon: 'none' });
      this.refresh();
      return;
    }
    this.saveFail = false;
    if (this.recordId) {
      const edited = this.day;
      if (this.drafts) delete this.drafts[edited];
      this.recordId = null; this.deload = undefined; this.editCreatedAt = null;
      this.day = edited; this.draft = null;
      this.bw = ''; this.note = '';
      this.setData({ result: null, bw: '', note: '' });
      wx.showToast({ title: '已保存', icon: 'none' });
      this.refresh();
      return;
    }
    this.haptic('medium');
    const s = GZ.sessionResult(db, rec.id), rd = GZ.roundInfo(db);
    const weekDone = s && rd.week > s.week;
    const isCont = GZ.progressionOf(db).id === 'gzclp';
    const doneCyc = s ? GZ.cycleOf(s.week, db.params).cycle : 1;
    const nextCyc = GZ.cycleOf(rd.week, db.params).cycle;
    const cycleDone = !isCont && weekDone && nextCyc > doneCyc;
    const cyc = s ? GZ.cycleOf(s.week, db.params) : { wc: 1, cycle: 1 };
    const model = s ? Home.completionModel(s, { cycleDone: cycleDone, weekDone: weekDone, cycle: doneCyc }) : null;
    const rc = s ? Recap.buildSessionRecap(db, rec.id) : null;
    const hl = rc && rc.highlights && rc.highlights.primary ? rc.highlights.primary : null;
    const lead = rc && rc.curves && rc.curves[0] ? rc.curves[0] : null;
    const celCue = model ? MiniCompanion.buildCelebrateCue(db, {
      logId: rec.id,
      recap: rc,
      cycleDone: cycleDone,
      weekDone: weekDone,
      roundProgress: isCont,
      cycle: doneCyc,
      adds: model.adds
    }, { recordId: rec.id }) : null;
    const anatomySrc = rc && rc.muscles && RecapCards && RecapCards.anatomySvg
      ? MiniCompanion.svgStringToDataUri(RecapCards.anatomySvg(rc.muscles, 'dark'))
      : '';
    const result = model ? Object.assign(model, {
      context: Home.sessionStamp(s.rec.date, isCont ? s.week : cyc.wc, isCont ? 1 : cyc.cycle, s.rec.day),
      logId: rec.id,
      coachSrc: celCue ? celCue.src : '',
      coachMood: celCue ? celCue.mood : 'happy',
      coachHeadline: celCue ? celCue.headline : '',
      anatomySrc,
      adviceText: s ? FirstSession.advice(s) : '',
      volumeText: String(model.volume).replace(/\B(?=(\d{3})+(?!\d))/g, ','),
      planTag: rc ? (rc.identity.name + ' · #' + rc.seq + ' 练') : '',
      weekTag: rc ? ('本周 ' + rc.matrix.weekDone + '/' + Math.max(1, rc.matrix.weekTotal)) : '',
      hlTag: hl ? hl.tag : '',
      hlRust: !!(hl && (hl.kind === 'pr' || hl.kind === 'upgrade')),
      hlHead: hl ? hl.headline : '',
      hlSub: hl ? hl.detail : '',
      vsShort: rc && rc.highlights && rc.highlights.vsSameDay ? rc.highlights.vsSameDay.shortText : '',
      vsUp: !!(rc && rc.highlights && rc.highlights.vsSameDay && rc.highlights.vsSameDay.up),
      sets: rc ? rc.sets : 0,
      topMuscles: rc && rc.muscles ? rc.muscles.ranked.slice(0, 4) : [],
      leadName: lead ? lead.name : '',
      leadBadge: lead ? (lead.badge || '主项') : '',
      leadWeight: lead ? GZ.fmtW(lead.currentWeight) : '',
      leadHint: lead ? (lead.added && lead.nextWeight && lead.nextWeight > lead.currentWeight ? ('加重 → 下次 ' + GZ.fmtW(lead.nextWeight) + ' kg') : (lead.deltaFromStart > 0 ? ('较起点 +' + GZ.fmtW(lead.deltaFromStart) + ' kg') : '已记入走势')) : '',
      leadAdded: !!(lead && lead.added),
      socialStamp: rc && rc.highlights ? rc.highlights.socialStamp : null,
      activePeriod: (function () {
        const pc = rc && rc.highlights ? rc.highlights.periodChallenges : null;
        if (!pc) return null;
        return (pc.week && !pc.week.achieved) ? pc.week : (pc.month || pc.week || null);
      })(),
      challenge: rc && rc.highlights && rc.highlights.challenge && rc.highlights.challenge.target > 0 ? rc.highlights.challenge : null,
      newBadge: rc && rc.highlights && rc.highlights.newBadges && rc.highlights.newBadges[0] ? rc.highlights.newBadges[0] : null,
      nextGoal: rc && rc.highlights && rc.highlights.nextGoal && rc.highlights.nextGoal.pct >= 85 ? rc.highlights.nextGoal : null,
      rows: model.rows.map((row) => Object.assign({}, row, {
        nextText: !row.next ? '' : (row.next.kind === 'kg' ? (GZ.fmtW(row.next.value) + ' ' + (row.next.unit || 'kg')) : row.next.text)
      }))
    }) : null;
    const doneDay = this.day;
    this.resetTrainOrder(doneDay);
    this.resetTrainingUI();
    this.focus = null;
    if (this.drafts) delete this.drafts[doneDay];
    if (this.deloads) delete this.deloads[doneDay];
    this.recordId = null; this.deload = undefined; this.editCreatedAt = null;
    this.day = doneDay; this.draft = null;
    this.bw = ''; this.note = '';
    this._missBuffer = {};

    this.swapState = null;
    // 新增记录的 record.save 已附带 clearDraft: true 在服务端原子清草稿；这里静默清本地草稿，避免并发 draft.clear 队列竞态
    store.saveOpen(null, { fromCloud: true, savedAt: Date.now() });
    const celParticles = [
      { dx: -72, dy: -88, d: 0 }, { dx: -42, dy: -118, d: 60 }, { dx: -12, dy: -96, d: 110 },
      { dx: 22, dy: -124, d: 40 }, { dx: 58, dy: -92, d: 90 }, { dx: 84, dy: -62, d: 130 },
      { dx: -88, dy: -44, d: 80 }, { dx: 38, dy: -70, d: 150 }, { dx: -58, dy: -66, d: 170 }, { dx: 8, dy: -140, d: 120 }
    ];
    const celebrate = result ? {
      headline: (celCue && celCue.headline) || '这一练稳稳拿下！',
      subline: (hl && hl.headline) || ('已记入 · 本次容量 ' + result.volumeText + ' kg'),
      coachSrc: (celCue && celCue.src) || MiniCompanion.svgDataUri('happy', { size: 'L', growthTier: MiniCompanion.growthInfo(db).tier }),
      particles: celParticles
    } : null;
    this.clearCelTimer();
    this.setDate(GZ.today()); this.setData({ result, celebrate, bw: '', note: '' });
    if (celebrate) {
      this._celTimer = setTimeout(() => {
        this._celTimer = null;
        if (this.data && this.data.celebrate) this.setData({ celebrate: null });
      }, 1600);
    }
    this.refresh();
    // 完成整节训练后立刻刷入云端，不等待 600ms 防抖
    cloud.flushPending();
  },
  finishIfReady() {
    if (this.recordId || this._saving || this.saveFail || (this.data && this.data.result)) return;
    const vm = GZ.buildTrain(this.db(), { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload, date: this.date || GZ.today() });
    if (vm.locked || !(vm.total > 0 && vm.filled === vm.total)) return;
    if (!FirstSession.summary({ entries: this.draft || {} }).valid) return;
    this.save();
  },
  dismissResult() {
    this.clearCelTimer();
    this.setData({ result: null, celebrate: null });
  },
  closeResult() {
    this.dismissResult();
    this.refresh();
  },
  gotoStats() {
    this.dismissResult();
    wx.switchTab({ url: '/pages/stats/stats' });
  },
  gotoGoals(e) {
    const gtab = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.gtab) === 1 ? 1 : 0;
    this.dismissResult();
    wx.navigateTo({ url: `/pages/stats-goals/stats-goals?gtab=${gtab}` });
  },
  openShare(e) {
    const id = e.currentTarget.dataset.id;
    this.clearCelTimer();
    this.setData({ celebrate: null, share: { show: true, kind: 'day', recordId: id, week: 0, ym: '' } });
  },
  closeShare() { this.setData({ 'share.show': false }); },

  replaceEntry(slot, next) {
    // 旧的整组补记草稿不能覆盖这次新记/更正的实际组。
    if (this._missBuffer) delete this._missBuffer[slot];
    const en = this.entry(slot);
    Object.keys(en).forEach((k) => { delete en[k]; });
    Object.assign(en, next);
  },
  armRest() {
    this.clearTimer();
    if (!this.restUntil) return;
    this.timer = setInterval(() => this.tickRest(), 250);
  },
  tickRest() {
    if (!this.restUntil) return;
    const left = Math.ceil((this.restUntil - Date.now()) / 1000);
    const qm = this.data.qm;
    const matches = qm && (!this.restSlot || this.restSlot === qm.slot);
    if (left <= 0) {
      this.restUntil = 0;
      this.clearTimer();
      if (matches) {
        wx.showToast({ title: '休息结束', icon: 'none' });
        this.refresh();
      }
      return;
    }
    if (!matches) return;
    const urgent = left <= 10;
    const text = fmtSec(left);
    if (urgent !== qm.restUrgent) this.refresh();
    else if (text !== qm.restText) this.setData({ 'qm.restText': text });
  },
  onCloseConfirmNo() { this.pendingClose = null; this.pendingCloseSlot = null; this.setData({ closeConfirm: false }); },
  onCloseConfirmYes() {
    const slot = this.pendingCloseSlot || this.focus;
    const it = (this.data.vm.items || []).find((x) => x.slotId === slot);
    const additions = this.pendingClose;
    this.pendingClose = null;
    this.pendingCloseSlot = null;
    this.setData({ closeConfirm: false });
    if (!it || !additions) return;
    this.applyHomeBatch(it, additions);
  },
  logRest(e) {
    if (!this.restUntil) return;
    const left = Math.max(5, Math.ceil((this.restUntil - Date.now()) / 1000) + Number(e.currentTarget.dataset.d));
    this.restUntil = Date.now() + left * 1000;
    this.restTotal = Math.max(this.restTotal || 0, left);
    this.tickRest();
    this.persistOpen();
  },
  logSkipRest() {
    this.restUntil = 0;
    this.clearTimer();
    this.refresh();
  },
  openMore(e) {
    if (this.ignoreOrderTap(e) || !this.data.qm || e.currentTarget.dataset.slot !== this.focus) return;
    this.setData({ moreOpen: true });
  },
  closeMore() { this.setData({ moreOpen: false }); },
  onMoreAction(e) {
    if (!this.data.moreOpen || !this.data.qm) return;
    this.closeMore();
    const event = { currentTarget: { dataset: { slot: this.data.qm.slot } } };
    switch (e.currentTarget.dataset.action) {
      case 'all': return this.onQmAll(event);
      case 'actual': return this.openMissSheet(event);
      case 'swap': return this.openSwap(event);
      case 'skip': return this.onSkip(event);
      case 'undo': return this.onGroupUndo(event);
    }
  },
  noop() {}
}));
