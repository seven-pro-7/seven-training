const GZ = require('../../utils/engine.js');
const Home = require('../../utils/home-copy.js');
const SL = require('../../utils/set-log.js');
const FirstSession = require('../../utils/first-session.js');
const FirstLoad = require('../../utils/first-load-reference.js');
const Recap = require('../../utils/recap.js');
const RecapCards = require('../../utils/recap-cards.js');
const CompanionHistory = require('../../utils/companion-history.js');
const Guide = require('../../utils/mini-exercise-guide');
const Layout = require('../../utils/layout.js');
const MiniCompanion = require('../../utils/mini-companion.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const app = getApp();

function fmtSec(s) { s = Math.max(0, s); const m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }

function positiveWeight(w) { return Number.isFinite(Number(w)) && Number(w) > 0; }

// 现场试重的 0 只是占位。编辑中的空值也不能回退到上一次渲染的重量。
function needsWeight(it, en) {
  if (!it.trial) return false;
  if (en.pending && en.pending.weightTouched && !positiveWeight(en.pending.weight)) return true;
  return !positiveWeight(en.w != null ? en.w : it.trial.weight);
}

function nudge(it, weight, direction) {
  return GZ.nudgeWeight(it.name, it.equip, weight, Number(direction), (it.trial && it.trial.step) || it.wStep);
}

const legacyEffort = { '轻松': 'easy', '刚好': 'steady', '吃力': 'hard' };

Page(authGate.withGuestPrompts(['onCompanionTap', 'onChooseFirstPlan'], {
  data: {
    trialFeedback: null,
    vm: null, emptyState: null, bootLoading: false, qm: null, missSheet: null, logMoreOpen: false, todayRecId: '',
    companionSrc: '', companionMood: 'idle', companionGrowth: 0, companionEnabled: true,
    topInset: 96, navTop: 50, navHeight: 32, menuRightInset: 100,
    date: '', dateText: '', bw: '', note: '', rest: { show: false }, celebrate: null, result: null, swap: { show: false },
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
      navTop: nav.navTop,
      navHeight: nav.navHeight,
      menuRightInset: nav.menuRightInset,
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
        this.logOn = false; this.logScreen = null; this.logHold = null; this.result = null;
        this.focus = null; this._qmGate = null; this._missBuffer = {}; this._autoOnboarded = false;
        this.bw = ''; this.note = ''; this.swapState = null; this.restUntil = 0;
        this.clearTimer();
        this.clearCelTimer();
        this.setData({
          bw: '', note: '', rest: { show: false }, swap: { show: false }, 'share.show': false,
          result: null, celebrate: null, missSheet: null, closeConfirm: false, logMoreOpen: false, bootLoading: false
        });
        this.refresh();
        return;
      }
      if (evt && evt.type === 'start' && evt.reason === 'launch' && !this.data.vm) this.refresh();
      if (evt && (evt.type === 'synced' || evt.type === 'error')) {
        if (this.data.bootLoading || evt.switchedAccount || (this.data.emptyState && this.data.emptyState.kind === 'sync_error')) {
          const remoteOpen = store.loadOpen();
          if (remoteOpen && GZ.sessionTouched(remoteOpen)) {
            this.restoreOpen();
          }
          this.refresh();
          return;
        }
        if (evt.dataChanged && !this.logOn && !(this.data && this.data.result) && store.loadOps().length === 0) {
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
    if (g.autoStartFirst) {
      g.autoStartFirst = false;
      if (this.data.home && this.data.home.slot && !this.logOn) {
        this.openLog(this.data.home.slot);
      }
    }
  },
  onHide() { this._hidden = true; this.persistOpen(); },
  onUnload() { if (this._unsubCloud) this._unsubCloud(); this.clearCompanionTap(); this.clearCelTimer(); this.persistOpen(); this.clearTimer(); },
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
    // setData 是异步的，体重和备注以页面字段为准，避免切后台时把刚输入的内容写成空的
    return {
      programId: this.programId, day: this.day, draft: this.draft, drafts: this.drafts, deloads: this.deloads,
      focus: this.focus || null,
      open: !!this.expanded,
      date: this.recordId ? (this.date || this.data.date) : GZ.today(),
      bw: this.bw != null ? this.bw : (this.data.bw || ''),
      note: this.note != null ? this.note : (this.data.note || ''),
      recordId: this.recordId, createdAt: this.editCreatedAt, deload: this.deload,
      log: this.logOn ? {
        slot: this.logSlot,
        screen: this.logScreen || 'work',
        hold: this.logHold != null ? this.logHold : null,
        holdReps: this.logHoldReps != null ? String(this.logHoldReps) : '',
        iconHint: !!this.logIconHint,
        correct: this.logCorrect != null ? this.logCorrect : null,
        fail: this.logFail || null,
        retryBatch: this.logRetry || null
      } : null,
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
      this.logOn = true;
      this.logSlot = log.slot;
      this.logScreen = log.screen || null;
      this.logHold = log.hold != null ? log.hold : null;
      this.logHoldReps = log.holdReps != null ? log.holdReps : '';
      this.logIconHint = !!log.iconHint;
      this.logCorrect = log.correct != null ? log.correct : null;
      this.logFail = log.fail || null;
      this.logRetry = log.retryBatch || null;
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
  foldLogInputs() {
    if (!this.draft || !this.logOn || this.logHold == null || this.logHoldReps == null || String(this.logHoldReps).trim() === '') return;
    const en = this.entry(this.logSlot);
    en.pending = Object.assign({}, en.pending || {}, { reps: this.logHoldReps, touched: true });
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
      this.focus = null; this.logOn = false; this.logSlot = null; this.logHold = null;
      this.swapState = null; this._missBuffer = {}; this._qmGate = null;
      this.pendingClose = null; this.restUntil = 0; this.clearTimer();
      this.setData({ missSheet: null, closeConfirm: false, trialFeedback: null });
    }
    if (pid) this.programId = pid;
    if (!db.days || !db.days.length || !GZ.canTrain(db)) {
      this.day = null;
      this.draft = null;
      this.logOn = false;
      const paused = active && active.status === 'paused';
      const ended = active && active.status === 'ended';
      if (!paused && !ended && cloud.isSignedIn() && cloud.isBootstrapping()) {
        this.setData({ vm: null, log: null, emptyState: null, bootLoading: true });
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
        log: null,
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
    const items = vm.items || [];
    const fkey = vm.day + '|' + (this.recordId || '');
    let focus = this.focus;
    if (this._focusKey !== fkey || !focus || !items.some((x) => x.slotId === focus)) {
      const open = items.find((x) => !x.skip && !x.logged);
      focus = open ? open.slotId : (items[0] && items[0].slotId);
      this._focusKey = fkey;
      this.expanded = !!focus;
      this.moreOpen = false;
      this._qmGate = null;
      this._qmEditW = false;
      this._qmEditR = false;
    }
    this.focus = focus;
    const started = Home.sessionStarted(vm);
    const curItem = items.find((x) => x.slotId === focus) || items[0] || null;
    const pos = Home.positionOf(vm, curItem && curItem.slotId);
    const ready = vm.total > 0 && vm.filled === vm.total && !vm.locked;
    let mode = 'log';
    if (this.saveFail && !vm.editing) mode = 'retry';
    else if (vm.editing && ready) mode = 'edit';
    else if (ready) mode = 'ready';
    items.forEach((it, i) => {
      it.schemeText = Home.listSchemeLine(it);
      it.headScheme = it.skip ? '已跳过' : (it.isCardio ? Home.schemeLine(it) : ((it.badge ? (it.badge + ' · ') : '') + (it.sets != null ? it.sets : '') + ' 组' + (Home.weightQualifier && Home.weightQualifier(it) ? (' · ' + Home.weightQualifier(it)) : '')));
      it.needsWeight = needsWeight(it, this.entry(it.slotId));
      it.weightUnit = it.needsWeight ? '' : Home.weightUnit(it);
      // 两组动作在首组后已进入末组。先确认或略过试重，再单独询问末组余力。
      it.showEffort = !it.skip && !it.sub && !vm.locked && !vm.deload &&
        (it.askEffort || (it.logged && (it.inputType === 'sets' || it.inputType === 'linear'))) &&
        !this.buildTrialFeedback(it);
      it.ord = (i < 9 ? '0' : '') + (i + 1);
      it.current = it.slotId === focus;
      it.doneLogged = !!(it.logged && it.value !== '未完成');
    });
    const exBlocks = items.map((it) => ({ key: it.slotId, item: it }));
    const loggedCur = !!(curItem && curItem.doneLogged);
    const restLeft = this.restUntil ? Math.max(0, Math.ceil((this.restUntil - Date.now()) / 1000)) : 0;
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
      showFoot: mode === 'retry' || mode === 'edit',
      cta: Home.ctaLabel({ ready: false, editing: vm.editing, started: started, name: curItem && curItem.name }),
      live: started && !vm.locked,
      skipLabel: curItem && curItem.skip ? '恢复' : '跳过',
      slot: curItem ? curItem.slotId : ''
    };
    const sp = (db.params && db.params.shareProfile) || {};
    let goalStatus = '可开练';
    if (vm.editing) goalStatus = '编辑记录';
    else if (vm.locked) goalStatus = '已完成';
    else if (vm.filled > 0) goalStatus = '进行中';
    else if (vm.day === vm.recommended) goalStatus = '待开练';
    const log = this.logOn ? this.viewLog(vm) : null;
    if (this.logOn && !log) this.logOn = false;
    const qm = !vm.locked && curItem ? this.buildQuickMenu(vm, curItem, restLeft) : null;
    const trialItem = log ? items.find((x) => x.slotId === log.slot) : curItem;
    const trialFeedback = !vm.locked && !vm.editing && (!log || log.screen === 'work')
      ? this.buildTrialFeedback(trialItem) : null;
    if (!trialFeedback || !trialFeedback.feeling) this._trialChoice = null;
    const patch = {
      vm, exBlocks, focus, goalStatus, home, log, qm, todayRecId, trialFeedback,
      companionGrowth: homeCue.growthTier,
      companionMood: this._companionTapTimer ? this.data.companionMood : homeCue.mood,
      companionSrc: this._companionTapTimer ? this.data.companionSrc : homeCue.src,
      companionEnabled: this.companionPrefs().enabled,
      saveFail: !!this.saveFail,
      profileName: (sp.name || '').trim() || 'Seven',
      profileAvatar: sp.avatar || '',
      expanded: !!this.expanded,
      moreOpen: !!this.moreOpen
    };
    // 图解只跟随当前工作组。调次数时不重复生成或传输图片，也不进训练草稿。
    if (log && log.screen === 'work') {
      if (!this.data.logGuide || this.data.logGuide.name !== log.name || this.data.log.slot !== log.slot) {
        patch.logGuide = Guide.detail(log.name, GZ.libFindIn(db, log.name));
        patch.tipsOpen = false;
      }
    } else if (this.data.logGuide) {
      patch.logGuide = null;
      patch.tipsOpen = false;
    }
    this.setData(patch);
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
      this.day = day;
      if (!this.drafts) this.drafts = {};
      this.draft = this.drafts[day] || GZ.blankDraft(this.db(), day);
      this.drafts[day] = this.draft;
      this.deload = this.deloads && this.deloads[day] ? true : undefined;
      this.focus = null; this._focusKey = ''; this.expanded = true; this.moreOpen = false;
      this._qmGate = null; this._qmEditW = false; this._qmEditR = false;
      this._missBuffer = {};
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
    this.logOn = false; this.logScreen = null; this.logHold = null; this.logHoldReps = ''; this.logIconHint = false;
    this.swapState = null;
    this.focus = null; this._focusKey = ''; this.expanded = true;
    this._qmGate = null; this._qmEditW = false; this._qmEditR = false;
    this.setDate(GZ.today()); this.setData({ bw: '', note: '' });
    this.refresh();
  },

  // ---- 交互 ----
  onDay(e) { this.switchDay(e.currentTarget.dataset.day); },
  onRow(e) {
    const slot = e.currentTarget.dataset.slot;
    if (!slot) return;
    this.focus = slot;
    this.expanded = true;
    this._qmGate = null;
    this._qmEditW = false;
    this._qmEditR = false;
    this.persistOpen();
    this.refresh();
  },
  onQmCollapse(e) {
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    if (slot === this.focus) {
      this.expanded = !this.expanded;
      this._qmGate = null;
      this._qmEditW = false;
      this._qmEditR = false;
      this.persistOpen();
      this.refresh();
    }
  },
  onOpenDetail(e) {
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    if (slot) this.openLog(slot);
  },
  // 首页和详情共用首组反馈。未确认的建议只绑定当前首组对象，不进草稿或末组体感。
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
    if (slot !== (this.logOn ? this.logSlot : this.focus) || !this.data.trialFeedback) return null;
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
    this._logQuickEdit = this.logOn && action === 'edit' ? 'weight' : '';
    this._qmEditW = !this.logOn && action === 'edit';
    this._qmEditR = false;
    this.refresh();
  },
  canLogWeight(it, additions) {
    if (!it || it.skip) return false;
    if (!it.trial || (!needsWeight(it, this.entry(it.slotId)) &&
        (!additions || additions.every((g) => positiveWeight(g.weight))))) return true;
    if (this.logOn) {
      this.logScreen = 'work';
      this._logQuickEdit = 'weight';
    } else {
      this.focus = it.slotId;
      this.expanded = true;
      this._qmEditW = true;
      this._qmEditR = false;
    }
    wx.showToast({ title: '请先填写实际重量', icon: 'none' });
    this.refresh();
    return false;
  },
  buildQuickMenu(vm, it, restLeft) {
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const groups = en.groups || [];
    const done = groups.length;
    const sets = it.sets || 1;
    const gate = this._qmGate && this._qmGate.slot === it.slotId ? this._qmGate : null;
    const currentIdx = done >= sets ? -1 : (gate ? gate.index : done);
    const dots = [];
    for (let i = 0; i < sets; i++) {
      const isDone = i < done;
      const isNow = !it.skip && i === currentIdx;
      const isAmrap = SL.isAmrapIndex(it, i);
      dots.push({
        i,
        done: isDone,
        now: isNow,
        amrap: isAmrap,
        lab: (i + 1) + (isAmrap ? '+' : '')
      });
    }
    const cap = SL.repCap(it.inputType);
    const repOptions = [];
    for (let n = 0; n <= cap; n++) repOptions.push(String(n));
    const idx = gate ? gate.index : Math.min(done, Math.max(0, sets - 1));
    const isCurAmrap = SL.isAmrapIndex(it, idx);
    const prescribed = SL.prescribedReps(it, idx);
    const targetObj = SL.targetOf(it, idx);
    const goalBase = prescribed != null ? (isCurAmrap ? (prescribed + '+') : String(prescribed)) : targetObj.text;
    const hasCustomReps = !it.skip && done < sets && !gate && !isCurAmrap && !!(en.pending && en.pending.touched && en.pending.reps !== '' && en.pending.reps != null && String(en.pending.reps) !== String(prescribed));
    const goalNum = hasCustomReps ? String(en.pending.reps) : goalBase;
    const curRepsVal = hasCustomReps ? String(en.pending.reps) : (prescribed != null ? String(prescribed) : String(targetObj.reps || ''));
    const curRepsIdx = curRepsVal !== '' ? Math.max(0, Math.min(cap, Number(curRepsVal) || 0)) : 0;
    const gateTarget = gate ? SL.targetOf(it, gate.index) : targetObj;
    const gateReps = gate ? String(gate.reps == null ? '' : gate.reps) : '';
    const gateIdx = gateReps !== '' ? Math.max(0, Math.min(cap, Number(gateReps) || 0)) : Math.max(0, Math.min(cap, Number(gateTarget.reps) || 0));
    const restActive = !!(restLeft > 0 && (!this.restSlot || this.restSlot === it.slotId));
    const allDone = !it.skip && done >= sets;
    let amrapPending = false;
    for (let i = done; i < sets; i++) {
      if (SL.isAmrapIndex(it, i)) { amrapPending = true; break; }
    }
    const hasAutoRemaining = !it.skip && !allDone && !it.isCardio && !amrapPending;
    const fillLabel = it.inputType === 'sets' ? ('按 ' + (prescribed != null ? prescribed : targetObj.reps) + ' 次补齐') : '全部完成';
    const loggedPct = sets <= 1 ? (done >= 1 ? 100 : 0) : Math.max(0, Math.min(100, Math.round((Math.min(done, sets - 1) / (sets - 1)) * 100)));
    return {
      slot: it.slotId,
      name: it.name,
      headScheme: it.headScheme || it.schemeText || '',
      collapsed: !this.expanded,
      skipped: !!it.skip,
      allDone,
      done,
      sets,
      dots,
      loggedPct,
      stageLabel: '第 ' + (idx + 1) + ' 组目标',
      goalNum,
      goalCustom: hasCustomReps,
      goalPickerIdx: curRepsIdx,
      canTapReps: !it.skip && !allDone,
      curRepsVal,
      curRepsIdx,
      isBW: !!it.isBW,
      isCardio: !!it.isCardio,
      canTapW: !it.skip && !allDone && !it.isCardio && !!it.canAdjust,
      editW: !!(this._qmEditW && this.focus === it.slotId && !allDone),
      editR: !!(this._qmEditR && this.focus === it.slotId && !allDone && !isCurAmrap),
      weight: it.weightText,
      needsWeight: it.needsWeight,
      trialHint: it.trial && !done ? it.trial.note : '',
      unit: it.unitText || 'kg',
      manual: !!it.manual,
      autoText: it.trial && it.trial.weight == null ? '现场试重' : (it.baseText || it.autoText || ''),
      gateOpen: !!gate,
      gateIndex: gate ? gate.index : -1,
      gateTitle: gate ? ('第 ' + (gate.index + 1) + ' 组 · 目标 ' + gateTarget.text + (it.isCardio ? ' 分钟' : ' 次')) : '',
      gateReps,
      gateIdx,
      repOptions,
      repsUnit: it.isCardio ? '分钟' : '次',
      restActive,
      restUrgent: restLeft > 0 && restLeft <= 10,
      restText: fmtSec(restLeft),
      amrapPending,
      hasAutoRemaining,
      fillLabel,
      effort: en.effort || '',
      showEffort: it.showEffort,
      preview: it.preview || null
    };
  },
  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  onQmDot(e) {
    if (this._writing || this._saving) return;
    const slot = e.currentTarget.dataset.slot || this.focus;
    const index = Number(e.currentTarget.dataset.i);
    if (!authGate.requireLogin(this, () => this.onQmDot({ currentTarget: { dataset: { slot, i: index } } }), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存'
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!this.canLogWeight(it)) return;
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const doneNow = (en.groups || []).length;
    const goalNow = SL.prescribedReps(it, doneNow);
    const hasCustomR = !!(en.pending && en.pending.touched && en.pending.reps !== '' && en.pending.reps != null && String(en.pending.reps) !== String(goalNow));
    const plan = SL.planIconTap(it, en, {
      index,
      stepperReps: hasCustomR ? en.pending.reps : '',
      stepperDirty: hasCustomR,
      closesSession: SL.iconWouldClose((this.data.vm && this.data.vm.items) || [], it, en, index)
    });
    if (plan.kind === 'select' || plan.kind === 'noop') return;
    if (plan.kind === 'gate') {
      this._qmGate = { slot: it.slotId, index: plan.index, reps: '' };
      this.refresh();
      return;
    }
    if (plan.kind === 'confirm') {
      this.pendingClose = plan.additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyHomeBatch(it, plan.additions);
  },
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
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const done = (en.groups || []).length;
    const additions = [];
    for (let i = done; i < this._qmGate.index; i++) {
      const target = SL.targetOf(it, i);
      additions.push({ index: i, reps: target.reps, weight: SL.setWeight(it, en, i) });
    }
    additions.push({ index: this._qmGate.index, reps: Number(raw), weight: SL.setWeight(it, en, this._qmGate.index) });
    this._qmGate = null;
    this.applyHomeBatch(it, additions);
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
    if (!this.canLogWeight(it)) return;
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const done = (en.groups || []).length;
    if (done >= it.sets) return;
    if (SL.isAmrapIndex(it, it.sets - 1)) {
      this._qmGate = { slot: it.slotId, index: it.sets - 1, reps: '' };
      this.refresh();
      return;
    }
    const additions = [];
    for (let i = done; i < it.sets; i++) {
      const target = SL.targetOf(it, i);
      additions.push({ index: i, reps: target.reps, weight: SL.setWeight(it, en, i) });
    }
    if (SL.iconWouldClose((this.data.vm && this.data.vm.items) || [], it, en, it.sets - 1)) {
      this.pendingClose = additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyHomeBatch(it, additions);
  },
  applyHomeBatch(it, additions) {
    if (this._writing || !additions || !additions.length || !this.canLogWeight(it, additions)) return;
    const en = this.entry(it.slotId);
    const prev = JSON.parse(JSON.stringify(en));
    this._writing = true;
    const result = SL.commitBatch(en, it, additions, (next) => {
      this.replaceEntry(it.slotId, next);
      const ok = this.persistOpen();
      if (!ok) this.replaceEntry(it.slotId, prev);
      return ok;
    });
    this._writing = false;
    if (!result.ok) {
      wx.showToast({ title: result.reason === 'empty' ? '填写本次次数' : '这次没能记下', icon: 'none' });
      this.refresh();
      return;
    }
    if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
    this._qmGate = null;
    this._qmEditW = false;
    this._qmEditR = false;
    if (result.last) {
      this.restUntil = 0;
      this.clearTimer();
      const db = this.db();
      const nextVm = GZ.buildTrain(db, { day: this.day, recordId: this.recordId, draft: this.draft, deload: this.deload, date: this.date || GZ.today() });
      const nextOpen = (nextVm.items || []).find((x) => !x.skip && !x.logged);
      if (nextOpen) {
        this.focus = nextOpen.slotId;
        this.expanded = true;
      }
      this.refresh();
      this.finishIfReady();
      return;
    }
    this.restUntil = Date.now() + (it.rest || 60) * 1000;
    this.restTotal = it.rest || 60;
    this.restSlot = it.slotId;
    this.armRest();
    this.refresh();
  },
  onQmWeightToggle() {
    this._qmEditW = !this._qmEditW;
    if (this._qmEditW) this._qmEditR = false;
    this.refresh();
  },
  onQmQuickEdit(e) {
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    const kind = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.k;
    if (!slot || !kind) return;
    if (slot !== this.focus) this.focus = slot;
    this.expanded = true;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it) return;
    if (kind === 'weight') {
      if (!it.canAdjust || it.isCardio) return;
      this._qmEditW = !this._qmEditW;
      this._qmEditR = false;
      this.refresh();
      return;
    }
    if (kind === 'reps') {
      const en = this.entry(slot);
      SL.migrate(en, it);
      const done = (en.groups || []).length;
      if (done >= (it.sets || 1)) return;
      if (SL.isAmrapIndex(it, done)) {
        this._qmGate = (this._qmGate && this._qmGate.slot === slot) ? null : { slot, index: done, reps: '' };
        this._qmEditW = false;
        this._qmEditR = false;
        this.refresh();
        return;
      }
      this._qmEditR = !this._qmEditR;
      this._qmEditW = false;
      this.refresh();
    }
  },
  onQmQuickDone() {
    this._qmEditW = false;
    this._qmEditR = false;
    this.refresh();
  },
  onQmRepsStep(e) {
    const slot = (e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    const d = Number(e.currentTarget.dataset && e.currentTarget.dataset.d) || 0;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it) return;
    const en = this.entry(slot);
    SL.migrate(en, it);
    const bag = en.pending || (en.pending = SL.defaultPending(en, it));
    const goal = SL.prescribedReps(it, (en.groups || []).length);
    const base = (bag.touched && bag.reps !== '' && bag.reps != null) ? Number(bag.reps) : (goal != null ? Number(goal) : 0);
    bag.reps = SL.clampReps(base + d, it.inputType);
    bag.touched = true;
    this.persistOpen();
    this.refresh();
  },
  onQmRepsPick(e) {
    const slot = (e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it) return;
    const en = this.entry(slot);
    SL.migrate(en, it);
    const bag = en.pending || (en.pending = SL.defaultPending(en, it));
    bag.reps = String(e.detail.value == null ? '' : e.detail.value);
    bag.touched = true;
    this.persistOpen();
    this.refresh();
  },
  onQmRepsReset(e) {
    const slot = (e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.focus;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === slot);
    if (!it) return;
    const en = this.entry(slot);
    if (en.pending) {
      const goal = SL.prescribedReps(it, Math.min((en.groups || []).length, Math.max(0, (it.sets || 1) - 1)));
      en.pending.reps = goal != null ? goal : '';
      en.pending.touched = false;
    }
    this.persistOpen();
    this.refresh();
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
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.logSlot || this.focus;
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
      const target = SL.targetOf(it, i);
      const repsStr = b ? String(b.reps == null ? '' : b.reps) : (g ? String(g.reps) : '');
      const defIdx = repsStr !== '' ? Math.max(0, Math.min(cap, Number(repsStr) || 0)) : Math.max(0, Math.min(cap, (Number(target.reps) || 1) - 1));
      const wStr = b && b.weight != null ? String(b.weight) : (g ? String(g.weight) : (it.needsWeight ? '' : String(SL.setWeight(it, en, i))));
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
    this._missBuffer[it.slotId] = rows.map((r) => ({ reps: r.reps, weight: r.weight }));
    const ready = this.missReady(rows, it.trial);
    this.setData({
      logMoreOpen: false,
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
    return rows.every((r) => String(r.reps).trim() !== '' && (!trial || positiveWeight(r.weight)));
  },
  syncMissBuffer(slot, rows) {
    if (!slot || !Array.isArray(rows)) return;
    if (!this._missBuffer) this._missBuffer = {};
    this._missBuffer[slot] = rows.map((r) => ({ reps: r.reps, weight: r.weight }));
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
  onMissStep(e) {
    const i = Number(e.currentTarget.dataset.i);
    const d = Number(e.currentTarget.dataset.d);
    const ms = this.data.missSheet;
    if (!ms || !ms.rows[i]) return;
    const cur = ms.rows[i].reps === '' ? Math.max(0, Number(ms.rows[i].repIdx) || 0) : (Number(ms.rows[i].reps) || 0);
    const next = Math.max(0, Math.min(ms.isCardio ? 300 : 60, cur + d));
    const rows = ms.rows.map((r, idx) => idx === i ? Object.assign({}, r, { reps: String(next), repIdx: next, pickerIdx: next }) : r);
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
    if (it.trial && !this.missReady(ms.rows, true)) {
      wx.showToast({ title: '请填写每组实际重量和次数', icon: 'none' });
      return;
    }
    const en = this.entry(it.slotId);
    const prev = JSON.parse(JSON.stringify(en));
    const nextGroups = ms.rows.map((r, i) => ({
      reps: Math.max(0, Math.min(SL.repCap(it.inputType), Math.round(Number(r.reps === '' ? r.repIdx : r.reps) || 0))),
      weight: ms.isBW || ms.isCardio ? SL.setWeight(it, en, i) : (isNaN(Number(r.weight)) ? SL.setWeight(it, en, i) : Number(r.weight))
    }));
    const next = Object.assign({}, en, { groups: nextGroups });
    if (it.trial) {
      SL.syncWeight(next, it, nextGroups[nextGroups.length - 1].weight);
      next.pending = null;
    }
    SL.syncEngine(next, it);
    this.replaceEntry(it.slotId, next);
    if (!this.persistOpen()) {
      this.replaceEntry(it.slotId, prev);
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      return;
    }
    if (this._missBuffer) delete this._missBuffer[it.slotId];
    this.setData({ missSheet: null });
    this.restUntil = 0;
    this.clearTimer();
    if (this.logOn && this.logSlot === it.slotId) this.logScreen = 'done';
    this.refresh();
    this.finishIfReady();
  },
  openTodayShare() {
    if (!this.data.todayRecId) return;
    this.setData({ share: { show: true, kind: 'day', recordId: this.data.todayRecId, week: 0, ym: '' } });
  },
  onStart() {
    if (this.data.home && this.data.home.slot) this.openLog(this.data.home.slot);
  },
  onFocus(e) {
    const slot = e.currentTarget.dataset.slot;
    if (!slot || slot === this.focus) return;
    this.focus = slot; this.expanded = true; this.moreOpen = false; this.refresh();
  },
  onExpand() { this.expanded = !this.expanded; this.moreOpen = false; this.refresh(); },
  onExpandOpen() { if (!this.expanded) { this.expanded = true; this.moreOpen = false; this.refresh(); } },
  onMore() { this.moreOpen = !this.moreOpen; this.setData({ moreOpen: this.moreOpen }); },
  goOverview() { wx.switchTab({ url: '/pages/plan/plan' }); },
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

  onStep(e) {
    const { slot, d } = e.currentTarget.dataset, en = this.entry(slot);
    const it = this.data.vm.items.find((x) => x.slotId === slot);
    const target = it.inputType === 'cardio' ? (it.amrapTarget || it.reps) : it.reps;
    let v = en.v === null || en.v === '' || en.v === undefined ? (Number(d) > 0 ? target : Math.max(0, target - 1)) : Number(en.v) + Number(d);
    en.v = Math.max(0, Math.min(it.inputType === 'cardio' ? 300 : 60, v));
    wx.vibrateShort && wx.vibrateShort({ type: 'light' });
    this.refresh();
  },
  onAmrap(e) {
    const en = this.entry(e.currentTarget.dataset.slot), raw = e.detail.value;
    const it = this.data.vm.items.find((x) => x.slotId === e.currentTarget.dataset.slot);
    en.v = raw === '' ? null : Math.max(0, Math.min(it && it.inputType === 'cardio' ? 300 : 60, parseInt(raw, 10) || 0));
    this.refresh();
  },
  on5RM(e) { this.entry(e.currentTarget.dataset.slot).new5RM = e.detail.value; this.refresh(); },
  onDone(e) {
    const { slot, v } = e.currentTarget.dataset, en = this.entry(slot);
    en.v = en.v === v ? null : v;
    this.refresh();
  },
  onCardioDone(e) {
    const slot = e.currentTarget.dataset.slot, en = this.entry(slot);
    const it = this.data.vm.items.find((x) => x.slotId === slot);
    const goalMin = Number(it && (it.amrapTarget || it.reps)) || 0;
    en.v = en.v !== null && en.v !== '' && Number(en.v) >= goalMin ? null : goalMin;
    this.refresh();
  },
  onReps(e) { this.entry(e.currentTarget.dataset.slot).reps = e.detail.value; this.refresh(); },
  // ---- 更换动作 ----
  openSwap(e) {
    if (this._navLock) return;
    this.moreOpen = false;
    const slot = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.slot) || this.logSlot;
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
    this.logHold = null;
    this.logScreen = null;
    this._logQuickEdit = '';
    this._qmEditW = false;
    this._qmEditR = false;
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

  // ---- 手动调整重量 ----
  syncWeightToPlan(it, en, weight, opts) {
    opts = opts || {};
    const vm = this.data.vm;
    // 首次试重只设本次未做组。不可通过 adjustSlot 改计划或同步到其他训练日。
    if (!vm || !it || !en || this.recordId || vm.editing || vm.deload || it.sub || it.trial || en.ex || !it.canAdjust || it.inputType === 'wave') return;
    const db = this.db();
    const res = opts.reset
      ? GZ.clearSlotAdjust(db, this.day, it.slotId)
      : GZ.adjustSlot(db, this.day, it.slotId, weight);
    if (!res || res.error) return;
    if (res.changed) store.save(db);
    if (res.synced && res.synced.length && this.drafts) {
      res.synced.forEach((target) => {
        const dayDraft = this.drafts[target.dayId];
        const de = dayDraft && dayDraft[target.slotId];
        if (!de || de.ex) return;
        delete de.w;
        if (de.pending) {
          if (target.weight != null) de.pending.weight = target.weight;
          de.pending.weightTouched = false;
        }
      });
    }
  },
  onEditW(e) { const en = this.entry(e.currentTarget.dataset.slot); en.editW = !en.editW; this.expanded = true; this.moreOpen = false; this.refresh(); },
  weightEdited(it, en) {
    if (this._missBuffer) delete this._missBuffer[it.slotId];
    if (it.trial && en.groups && en.groups.length === 1) {
      en.trialDone = true;
      this._trialChoice = null;
      this.setData({ trialFeedback: null });
    }
  },
  onWStep(e) {
    const { slot, d } = e.currentTarget.dataset, en = this.entry(slot);
    const it = this.data.vm.items.find((x) => x.slotId === slot);
    const next = nudge(it, it.weight, d);
    this.weightEdited(it, en);
    SL.syncWeight(en, it, next);
    this.syncWeightToPlan(it, en, next);
    if (en.pending) { en.pending.weight = next; en.pending.weightTouched = en.w != null; }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' });
    this.refresh();
  },
  applyWeight(e) {
    const en = this.entry(e.currentTarget.dataset.slot), raw = e.detail.value;
    const it = (this.data.vm.items || []).find((x) => x.slotId === e.currentTarget.dataset.slot);
    if (!it) return;
    this.weightEdited(it, en);
    const clean = SL.syncWeight(en, it, raw);
    if (clean != null) this.syncWeightToPlan(it, en, clean);
    if (en.pending) { en.pending.weight = clean != null ? clean : (it ? it.autoWeight : en.pending.weight); en.pending.weightTouched = en.w != null; }
  },
  onWTyping(e) { this.applyWeight(e); this.persistOpen(); },
  onWInput(e) { this.applyWeight(e); this.refresh(); },
  onWReset(e) {
    const slot = e.currentTarget.dataset.slot, en = this.entry(slot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === slot);
    this.weightEdited(it, en);
    delete en.w;
    this.syncWeightToPlan(it, en, null, { reset: true });
    if (en.pending) {
      en.pending.weight = it && it.baseWeight != null ? it.baseWeight : (it ? it.autoWeight : en.pending.weight);
      en.pending.weightTouched = false;
    }
    this.refresh();
  },
  onSkip(e) {
    const slot = e.currentTarget.dataset.slot;
    if (!authGate.requireLogin(this, () => this.onSkip({ currentTarget: { dataset: { slot } } }), {
      title: '调整本次训练前，请先微信登录',
      reason: '登录微信后即可记录跳过动作与本次训练状态'
    })) return;
    const en = this.entry(slot);
    this.moreOpen = false;
    const vm = this.data.vm;
    const skipIt = (vm.items || []).find((x) => x.slotId === slot);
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
        success: (r) => {
          if (!r.confirm) return;
          en.skip = true;
          this._qmGate = null;
          this.logOn = false;
          this.logScreen = null;
          this.logHold = null;
          this.refresh();
          this.finishIfReady();
        }
      });
      return;
    }
    en.skip = !en.skip;
    this._qmGate = null;
    if (en.skip && this.logSlot === slot) {
      this.logOn = false;
      this.logScreen = null;
      this.logHold = null;
    }
    this.refresh();
    this.finishIfReady();
  },

  onDot(e) {
    const { slot, i, rest, name } = e.currentTarget.dataset, en = this.entry(slot);
    const it = this.data.vm.items.find((x) => x.slotId === slot);
    if (!this.canLogWeight(it)) return;
    en.done = en.done === i + 1 ? i : i + 1;
    this.refresh();
    if (en.done === i + 1 && en.done < it.sets) this.beginRest(rest, name);
  },

  // ---- 组间休息 ----
  startRest(e) { this.beginRest(e.currentTarget.dataset.rest, e.currentTarget.dataset.name); },
  beginRest(sec, name) {
    this.clearTimer();
    this.restTotal = Number(sec); this.restLeft = Number(sec);
    this.setData({ rest: { show: true, name, text: fmtSec(this.restLeft), pct: 100 } });
    this.timer = setInterval(() => {
      this.restLeft -= 1;
      if (this.restLeft <= 0) {
        this.clearTimer(); wx.vibrateLong && wx.vibrateLong();
        this.setData({ rest: { show: false } });
        wx.showToast({ title: '休息结束，上！', icon: 'none' });
        return;
      }
      this.setData({ 'rest.text': fmtSec(this.restLeft), 'rest.pct': this.restLeft / this.restTotal * 100 });
    }, 1000);
  },
  adjRest(e) { this.restLeft = Math.max(5, this.restLeft + Number(e.currentTarget.dataset.d)); this.restTotal = Math.max(this.restTotal, this.restLeft); this.setData({ 'rest.text': fmtSec(this.restLeft) }); },
  stopRest() { this.clearTimer(); this.setData({ rest: { show: false } }); },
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
      this.logOn = false;
      this.logScreen = null;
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
      this.closeLog();
      return;
    }
    if (wx.vibrateShort) wx.vibrateShort({ type: 'medium' });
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
    if (this.drafts) delete this.drafts[doneDay];
    if (this.deloads) delete this.deloads[doneDay];
    this.recordId = null; this.deload = undefined; this.editCreatedAt = null;
    this.day = doneDay; this.draft = null;
    this.bw = ''; this.note = '';
    this._missBuffer = {};
    this.logOn = false; this.logScreen = null; this.logHold = null; this.logHoldReps = ''; this.logIconHint = false;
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
    this.setDate(GZ.today()); this.setData({ result, celebrate, bw: '', note: '', closeConfirm: false, logMoreOpen: false, 'swap.show': false });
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
  toggleTips() { this.setData({ tipsOpen: !this.data.tipsOpen }); },
  openLog(slot) {
    if (this.logSlot !== slot) {
      this.logHold = null;
      this.logHoldReps = '';
      this.logIconHint = false;
      this._logQuickEdit = '';
    }
    this.logOn = true;
    this.logSlot = slot;
    this.logScreen = null;
    this.logGateReps = '';
    this.focus = slot;
    this.moreOpen = false;
    this.setData({ logMoreOpen: false });
    this.refresh();
  },
  closeLog() {
    this.logOn = false;
    this.logSlot = null;
    this.logScreen = null;
    this.logGateReps = '';
    this.setData({ logMoreOpen: false });
    this.refresh();
  },
  viewLog(vm) {
    const it = (vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!it) return null;
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    en.pending = SL.defaultPending(en, it);
    const groups = en.groups || [];
    const index = groups.length;
    let screen = this.logScreen === 'rest' ? 'work' : this.logScreen;
    if (!screen) {
      screen = index >= it.sets ? 'done' : 'work';
      this.logScreen = screen;
    } else if (this.logScreen === 'rest') {
      this.logScreen = 'work';
    }
    const cur = this.logHold != null ? this.logHold : Math.min(index, Math.max(it.sets - 1, 0));
    const target = SL.targetOf(it, cur);
    const amrap = SL.isAmrapIndex(it, cur);
    const pending = en.pending || SL.defaultPending(en, it);
    const showReps = this.logHold != null ? (this.logHoldReps || '') : pending.reps;
    const iconHint = !!(this.logIconHint && amrap);
    const dots = [];
    for (let i = 0; i < it.sets; i++) {
      const done = i < groups.length;
      const now = i === cur && screen !== 'done';
      const amrapDot = SL.isAmrapIndex(it, i) && !done;
      dots.push({ i, cls: done ? 'done' : (now ? 'now' : ''), lab: (i + 1) + (amrapDot ? '+' : '') });
    }
    const same = index > 0 && groups.every((g) => g.reps === groups[0].reps && g.weight === groups[0].weight);
    const rows = (amrap && same && screen === 'work') ? [] : groups.map((g, i) => ({
      i, label: '第 ' + (i + 1) + ' 组', text: g.weight + ' kg × ' + g.reps,
      note: g.correctedFrom != null ? '已更正（原 ' + g.correctedFrom + ' 次）' : '更正'
    }));
    const nxt = Home.nextExercise(vm, it.slotId);
    const left = this.restUntil ? Math.max(0, Math.ceil((this.restUntil - Date.now()) / 1000)) : 0;
    const ci = this.logCorrect || 0;
    const g = groups[ci] || { reps: 0, weight: it.weight };
    const bag = en.correctPending || {};
    const fail = this.logFail || { index, reps: pending.reps, weight: pending.weight };
    const p = it.preview;
    const cap = SL.repCap(it.inputType);
    const repOptions = [];
    for (let n = 0; n <= cap; n++) repOptions.push(String(n));
    const corRepsVal = bag.reps != null ? bag.reps : g.reps;
    const repIdx = showReps !== '' && showReps != null ? Math.max(0, Math.min(cap, Number(showReps) || 0)) : Math.max(0, Math.min(cap, Number(target.reps) || 0));
    const corRepIdx = corRepsVal !== '' && corRepsVal != null ? Math.max(0, Math.min(cap, Number(corRepsVal) || 0)) : 0;
    const goalVal = target.reps != null && target.reps !== '' ? target.reps : (target.text || '');
    const hasCustomR = !!(pending.touched && showReps != null && String(showReps).trim() !== '');
    const displayReps = hasCustomR ? showReps : (goalVal !== '' ? goalVal : showReps);
    const repsCustom = hasCustomR && String(displayReps) !== String(goalVal);
    const canTapW = !it.isCardio && !!it.canAdjust;
    const quickEdit = this._logQuickEdit === 'weight' && canTapW ? 'weight' : (this._logQuickEdit === 'reps' && !amrap ? 'reps' : '');
    const listBackText = vm.isNextWeek ? '返回下周列表' : '返回今日列表';
    const isMiss = !!(en.v === '未完成' || en.miss || (p && (p.judgment === '降阶' || p.judgment === '退阶' || p.judgment === '重置' || p.judgment === '未完成' || p.judgment === '减轻')));
    const db = this.db();
    const restActive = !!(screen === 'work' && left > 0 && (!this.restSlot || this.restSlot === it.slotId));
    const exCue = screen === 'done'
      ? MiniCompanion.buildExerciseCue(db, vm, it, { screen: isMiss ? 'miss' : 'done', date: this.date || GZ.today() })
      : null;
    const restCue = restActive
      ? MiniCompanion.buildRestCue(db, vm, it, left, { date: this.date || GZ.today() })
      : null;
    let amrapPendingIdx = -1;
    for (let i = index; i < (it.sets || 0); i++) {
      if (SL.isAmrapIndex(it, i)) { amrapPendingIdx = i; break; }
    }
    const targetSub = amrapPendingIdx >= 0
      ? ('未记组按目标补齐，末组 ' + SL.targetOf(it, (it.sets || 1) - 1).text + ' 须填实际')
      : (it.inputType === 'sets' ? ('未记组按每组 ' + SL.prescribedReps(it, cur) + ' 次补齐') : '未记组按目标补齐');
    const gateIdxPos = amrapPendingIdx >= 0 ? amrapPendingIdx : Math.max(0, (it.sets || 1) - 1);
    const gateTargetObj = SL.targetOf(it, gateIdxPos);
    const gateRepsVal = this.logGateReps != null ? String(this.logGateReps) : '';
    const gatePickerIdx = gateRepsVal !== '' ? Math.max(0, Math.min(cap, Number(gateRepsVal) || 0)) : Math.max(0, Math.min(cap, Number(gateTargetObj.reps) || 0));
    return {
      screen, slot: it.slotId, name: it.name, scheme: Home.schemeLine(it), badge: it.badge || '',
      stamp: Home.sessionStamp(this.date || GZ.today(), vm.weekInCycle, vm.cycle, vm.day, { isNextWeek: !!vm.isNextWeek }),
      isNextWeek: !!vm.isNextWeek,
      showWeight: !it.isBW && !it.isCardio,
      effort: en.effort || '',
      showEffort: it.showEffort,
      needsWeight: it.needsWeight,
      trialHint: it.trial && !index ? it.trial.note : '',
      canTapW: canTapW,
      manual: !!it.manual,
      isBW: !!it.isBW,
      isCardio: !!it.isCardio,
      amrap: amrap,
      amrapPending: amrapPendingIdx >= 0,
      targetSub: targetSub,
      skipLabel: it.skip ? '恢复本动作' : '跳过本动作',
      skipSub: it.skip ? '恢复后可以继续记这一项' : '本节不做此动作，不计入完成；可再恢复',
      canUndo: groups.length > 0,
      gateLabel: '第 ' + (gateIdxPos + 1) + ' 组目标 ' + gateTargetObj.text + (it.isCardio ? ' 分钟' : ' 次'),
      gateReps: gateRepsVal,
      gatePickerIdx: gatePickerIdx,
      gateCanSave: gateRepsVal.trim() !== '',
      quickEdit: quickEdit,
      repsCustom: repsCustom,
      isMiss: isMiss,
      doneKicker: isMiss ? '未达到目标' : '本动作已记下',
      coachText: exCue ? exCue.text : '',
      coachMood: exCue ? exCue.mood : 'idle',
      coachSrc: exCue ? exCue.src : '',
      restCoachText: restCue ? restCue.text : '',
      restCoachMood: restCue ? restCue.mood : 'idle',
      restCoachSrc: restCue ? restCue.src : '',
      targetVal: displayReps,
      targetEm: amrap ? target.text : String(target.reps),
      weight: it.needsWeight && !pending.weightTouched ? '' : pending.weight, unit: it.unitText || 'kg',
      dots, pathCap: '第 ' + (cur + 1) + ' / ' + it.sets + ' 组' + (amrap ? ' · 末组' : ''),
      rows, collapsed: amrap && same && screen === 'work' ? ('第 1–' + index + ' 组均 ' + groups[0].weight + ' kg × ' + groups[0].reps) : '',
      collapsedIndex: index > 0 ? index - 1 : 0,
      backLabel: screen === 'correct' ? '取消更正，回到这一组' : (screen === 'gate' ? '取消，回到记组' : listBackText),
      listBackText: listBackText,
      target: iconHint ? '末组请填实际次数' : ('目标 ' + (amrap ? target.text : target.reps) + (it.isCardio ? ' 分钟' : ' 次')),
      hint: iconHint ? SL.ICON_HINT : (amrap ? ('至少 ' + target.reps + ' 次。按实际完成填写，多做如实记录。') : ''),
      iconHint: iconHint,
      reps: showReps, repOptions, repIdx, corRepIdx, repsUnit: it.isCardio ? '分钟' : '次', repsPh: it.isCardio ? '选择分钟' : '选择次数',
      canSave: it.needsWeight || !amrap || (showReps != null && String(showReps).trim() !== ''),
      cta: it.needsWeight ? '填写实际重量' : '记下第 ' + (cur + 1) + ' 组',
      restActive: restActive,
      restUrgent: left > 0 && left <= 10,
      restText: fmtSec(left),
      restPct: Math.max(0, Math.min(100, left / (this.restTotal || 1) * 100)),
      restKicker: '第 ' + index + ' 组已记在本机',
      restNext: '接着第 ' + (index + 1) + ' 组 · 目标 ' + target.text + (it.isCardio ? ' 分钟' : ' 次'),
      restMin: Math.round((it.rest || 0) / 60),
      origin: g.weight + ' kg × ' + (g.correctedFrom != null ? g.correctedFrom : g.reps) + ' 次',
      corTitle: '更正第 ' + (ci + 1) + ' 组',
      corReps: corRepsVal,
      corW: bag.weight != null ? bag.weight : g.weight,
      corCanSave: corRepsVal != null && String(corRepsVal).trim() !== '',
      showUndo: ci === groups.length - 1,
      failTitle: '第 ' + (fail.index + 1) + ' 组还没有记到本机',
      failKeep: (fail.weight != null ? fail.weight : '') + ' kg × ' + fail.reps + ' 次',
      nextLabel: nxt ? ('下一动作 · ' + Home.shortLift(nxt.name)) : listBackText,
      nextSlot: nxt ? nxt.slotId : '',
      engineJudgment: p ? p.judgment : '',
      engineNext: p ? ('下次 ' + p.nextWeight + ' kg · ' + p.nextStage) : '',
      engineNote: p ? ('由进阶引擎计算。界面不另算下次重量。' + (p.adaptNote || '')) : ''
    };
  },
  armRest() {
    this.clearTimer();
    if (!this.restUntil) return;
    this.timer = setInterval(() => this.tickRest(), 250);
  },
  tickRest() {
    if (!this.restUntil) return;
    const left = Math.ceil((this.restUntil - Date.now()) / 1000);
    // 向 null 写入 'log.*' 会隐式创建只有倒计时的详情，导致列表被空页面替换。
    const view = this.logOn ? this.data.log : this.data.qm;
    const matches = view && view.slot && (!this.restSlot || view.slot === this.restSlot)
      && (!this.logOn || (view.screen === 'work' && view.slot === this.logSlot));
    if (left <= 0) {
      this.restUntil = 0;
      this.clearTimer();
      wx.showToast({ title: '休息结束', icon: 'none' });
      if (matches) this.refresh();
      return;
    }
    if (!matches) return;
    const urgent = left <= 10;
    const text = fmtSec(left);
    if (!this.logOn) {
      this.setData({ 'qm.restActive': true, 'qm.restUrgent': urgent, 'qm.restText': text });
      return;
    }
    const patch = {
      'log.restActive': true,
      'log.restUrgent': urgent,
      'log.restText': text,
      'log.restPct': Math.max(0, Math.min(100, left / (this.restTotal || 1) * 100))
    };
    if (urgent && !view.restUrgent && this.data.vm) {
      const it = (this.data.vm.items || []).find((x) => x.slotId === view.slot);
      if (it) {
        const cue = MiniCompanion.buildRestCue(this.db(), this.data.vm, it, left, { date: this.date || GZ.today() });
        patch['log.restCoachText'] = cue.text;
        patch['log.restCoachMood'] = cue.mood;
        patch['log.restCoachSrc'] = cue.src;
      }
    }
    this.setData(patch);
  },
  logQuickEdit(e) {
    const k = e.currentTarget.dataset.k;
    this._logQuickEdit = this._logQuickEdit === k ? '' : k;
    this.refresh();
  },
  logQuickDone() {
    this._logQuickEdit = '';
    this.refresh();
  },
  onLogW(e) {
    const val = e.detail.value;
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!it) return;
    this.weightEdited(it, en);
    en.pending = en.pending || SL.defaultPending(en, it);
    en.pending.weight = val;
    en.pending.weightTouched = true;
    const clean = SL.syncWeight(en, it, val);
    if (clean != null) this.syncWeightToPlan(it, en, clean);
    if (it.trial) return this.refresh();
    this.setData({ 'log.weight': val });
    this.persistOpen();
  },
  logResetW() {
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!it) return;
    this.weightEdited(it, en);
    delete en.w;
    if (en.pending) { delete en.pending.weight; en.pending.weightTouched = false; }
    this.syncWeightToPlan(it, en, null, { reset: true });
    this.refresh();
  },
  logResetReps() {
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!it || !en.pending) return;
    const goal = SL.prescribedReps(it, Math.min((en.groups || []).length, Math.max(0, (it.sets || 1) - 1)));
    en.pending.reps = goal != null ? goal : '';
    en.pending.touched = false;
    this.refresh();
  },
  logBack() {
    if (this.logScreen === 'correct') {
      const en = this.entry(this.logSlot);
      en.correctPending = null;
      return this.logWork();
    }
    if (this.logScreen === 'gate') {
      this.logGateReps = '';
      return this.logWork();
    }
    this._logQuickEdit = '';
    this.setData({ logMoreOpen: false });
    this.foldLogInputs();
    this.persistOpen();
    this.closeLog();
  },
  logWork() {
    const en = this.entry(this.logSlot);
    en.correctPending = null;
    this._logQuickEdit = '';
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    this.logScreen = it && (en.groups || []).length >= it.sets ? 'done' : 'work';
    this.refresh();
  },
  logNext(e) { this._logQuickEdit = ''; this.openLog(e.currentTarget.dataset.slot); },
  logFix(e) {
    this._logQuickEdit = '';
    this.logScreen = 'correct';
    this.logCorrect = Number(e.currentTarget.dataset.i);
    this.entry(this.logSlot).correctPending = null;
    this.refresh();
  },
  onLogReps(e) {
    const val = String(e.detail.value == null ? '' : e.detail.value);
    const idx = val.trim() !== '' && !isNaN(Number(val)) ? Math.max(0, Math.round(Number(val))) : 0;
    if (this.logHold != null) {
      this.logHoldReps = val;
      this.setData({ 'log.reps': val, 'log.repIdx': idx, 'log.canSave': val.trim() !== '' });
      this.persistOpen();
      return;
    }
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    en.pending = en.pending || SL.defaultPending(en, it);
    en.pending.reps = val;
    en.pending.touched = true;
    this.setData({ 'log.reps': val, 'log.repIdx': idx, 'log.canSave': val.trim() !== '' });
    this.persistOpen();
  },
  onLogDot(e) {
    if (this._writing || this._saving) return;
    const index = Number(e.currentTarget.dataset.i);
    if (!authGate.requireLogin(this, () => this.onLogDot({ currentTarget: { dataset: { i: index } } }), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!this.canLogWeight(it)) return;
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const at = (en.groups || []).length;
    let dirty = this.logHold == null && !!(en.pending && en.pending.touched);
    if (!dirty && this.logHold == null && en.pending && !SL.isAmrapIndex(it, at)) {
      const goal = SL.prescribedReps(it, at);
      if (goal != null && String(en.pending.reps) !== String(goal) && String(en.pending.reps).trim() !== '') dirty = true;
    }
    const plan = SL.planIconTap(it, en, {
      index: index,
      stepperReps: en.pending ? en.pending.reps : '',
      stepperDirty: dirty,
      closesSession: SL.iconWouldClose((this.data.vm && this.data.vm.items) || [], it, en, index)
    });
    if (plan.kind === 'select' || plan.kind === 'noop') return;
    if (plan.kind === 'gate') {
      this.logHold = plan.index;
      this.logHoldReps = '';
      this.logIconHint = true;
      this.logScreen = 'work';
      this.refresh();
      return;
    }
    if (plan.kind === 'confirm') {
      this.pendingClose = plan.additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyBatch(it, plan.additions);
  },
  onCloseConfirmNo() { this.pendingClose = null; this.pendingCloseSlot = null; this.setData({ closeConfirm: false }); },
  onCloseConfirmYes() {
    const slot = this.pendingCloseSlot || this.logSlot || this.focus;
    const it = (this.data.vm.items || []).find((x) => x.slotId === slot);
    const additions = this.pendingClose;
    this.pendingClose = null;
    this.pendingCloseSlot = null;
    this.setData({ closeConfirm: false });
    if (!it || !additions) return;
    if (this.logOn && this.logSlot === slot) this.applyBatch(it, additions);
    else this.applyHomeBatch(it, additions);
  },
  applyBatch(it, additions) {
    if (this._writing || !additions || !this.canLogWeight(it, additions)) return;
    const en = this.entry(it.slotId);
    const prev = JSON.parse(JSON.stringify(en));
    this._writing = true;
    const result = SL.commitBatch(en, it, additions, (next) => {
      this.replaceEntry(it.slotId, next);
      const ok = this.persistOpen();
      if (!ok) this.replaceEntry(it.slotId, prev);
      return ok;
    });
    this._writing = false;
    if (!result.ok) {
      wx.showToast({ title: result.reason === 'empty' ? '填写本次次数' : '这次没能记下', icon: 'none' });
      this.refresh();
      return;
    }
    this.logHold = null;
    this.logHoldReps = '';
    this.logIconHint = false;
    this._logQuickEdit = '';
    if (result.last) {
      this.logScreen = 'done';
      this.restUntil = 0;
      this.clearTimer();
      this.refresh();
      this.finishIfReady();
      return;
    }
    this.restUntil = Date.now() + (it.rest || 60) * 1000;
    this.restTotal = it.rest || 60;
    this.restSlot = it.slotId;
    this.logScreen = 'work';
    this.armRest();
    this.refresh();
  },
  logStep(e) {
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const key = e.currentTarget.dataset.k === 'w' ? 'weight' : 'reps';
    if (key === 'reps' && this.logHold != null) {
      const cur = this.logHoldReps === '' || this.logHoldReps == null ? 0 : Number(this.logHoldReps);
      this.logHoldReps = SL.clampReps((isNaN(cur) ? 0 : cur) + Number(e.currentTarget.dataset.d), it.inputType);
      this.refresh();
      return;
    }
    const bag = en.pending || (en.pending = SL.defaultPending(en, it));
    if (key === 'reps') { bag.reps = SL.clampReps((Number(bag.reps) || 0) + Number(e.currentTarget.dataset.d), it.inputType); bag.touched = true; }
    else {
      const curW = bag.weight === '' || bag.weight == null || isNaN(Number(bag.weight)) ? it.weight : Number(bag.weight);
      this.weightEdited(it, en);
      bag.weight = nudge(it, curW, e.currentTarget.dataset.d);
      SL.syncWeight(en, it, bag.weight);
      this.syncWeightToPlan(it, en, bag.weight);
      bag.weightTouched = it.inputType === 'wave' ? true : (en.w != null);
    }
    this.refresh();
  },
  corStep(e) {
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const g = (en.groups || [])[this.logCorrect || 0] || { reps: 0, weight: it.weight };
    const bag = en.correctPending || (en.correctPending = { reps: g.reps, weight: g.weight });
    if (e.currentTarget.dataset.k === 'w') { bag.weight = nudge(it, Number(bag.weight) || 0, e.currentTarget.dataset.d); bag.weightTouched = true; }
    else { bag.reps = SL.clampReps((Number(bag.reps) || 0) + Number(e.currentTarget.dataset.d), it.inputType); bag.touched = true; }
    this.refresh();
  },
  onCorReps(e) {
    const val = String(e.detail.value == null ? '' : e.detail.value);
    const idx = val.trim() !== '' && !isNaN(Number(val)) ? Math.max(0, Math.round(Number(val))) : 0;
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const g = (en.groups || [])[this.logCorrect || 0] || { reps: 0, weight: it.weight };
    const bag = en.correctPending || (en.correctPending = { reps: g.reps, weight: g.weight });
    bag.reps = val;
    bag.touched = true;
    this.setData({ 'log.corReps': val, 'log.corRepIdx': idx, 'log.corCanSave': val.trim() !== '' });
  },
  onCorW(e) {
    const en = this.entry(this.logSlot);
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const g = (en.groups || [])[this.logCorrect || 0] || { reps: 0, weight: it.weight };
    const bag = en.correctPending || (en.correctPending = { reps: g.reps, weight: g.weight });
    bag.weight = e.detail.value;
    bag.weightTouched = true;
    this.setData({ 'log.corW': e.detail.value });
  },
  logSave() {
    if (this._writing) return;
    if (!authGate.requireLogin(this, () => this.logSave(), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!this.canLogWeight(it)) return;
    const en = this.entry(this.logSlot);
    if (this.logHold != null) {
      const raw = this.logHoldReps;
      if (String(raw == null ? '' : raw).trim() === '') { wx.showToast({ title: '填写本次次数', icon: 'none' }); return; }
      const reps = SL.clampReps(raw, it.inputType);
      if (reps == null) { wx.showToast({ title: '填写本次次数', icon: 'none' }); return; }
      const additions = [];
      const start = (en.groups || []).length;
      for (let i = start; i <= this.logHold; i++) {
        additions.push({ index: i, reps: i === this.logHold ? reps : SL.prescribedReps(it, i), weight: SL.setWeight(it, en, i) });
      }
      this.applyBatch(it, additions);
      return;
    }
    const pending = en.pending || SL.defaultPending(en, it);
    if (!this.canLogWeight(it, [pending])) return;
    this._writing = true;
    const result = SL.commitGroup(en, it, pending, (next) => {
      const prev = JSON.parse(JSON.stringify(en));
      this.replaceEntry(this.logSlot, next);
      const ok = this.persistOpen();
      if (!ok) this.replaceEntry(this.logSlot, prev);
      return ok;
    });
    this._writing = false;
    if (!result.ok && result.reason === 'empty') { wx.showToast({ title: '填写本次次数', icon: 'none' }); return; }
    if (!result.ok && result.reason === 'write') {
      this.logScreen = 'fail';
      this.logFail = { index: (this.entry(this.logSlot).groups || []).length, reps: pending.reps, weight: pending.weight };
      this.refresh();
      return;
    }
    if (!result.ok) return;
    this._logQuickEdit = '';
    if (result.entry && result.entry.groups && result.entry.groups[result.index]) {
      this.syncWeightToPlan(it, result.entry, result.entry.groups[result.index].weight);
    }
    if (result.last) { this.logScreen = 'done'; this.restUntil = 0; this.clearTimer(); }
    else {
      this.restUntil = Date.now() + (it.rest || 60) * 1000;
      this.restTotal = it.rest || 60;
      this.restSlot = it.slotId;
      this.logScreen = 'work';
      this.armRest();
    }
    this.refresh();
    if (result.last) this.finishIfReady();
  },
  logUndo() {
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const en = this.entry(this.logSlot);
    const undone = SL.undoLast(en, it);
    if (!undone) return;
    if (!undone.entry.groups.length) delete undone.entry.trialDone;
    const prev = JSON.parse(JSON.stringify(en));
    this.replaceEntry(this.logSlot, undone.entry);
    if (!this.persistOpen()) { this.replaceEntry(this.logSlot, prev); wx.showToast({ title: '这一组还没从本机撤下', icon: 'none' }); return; }
    if (undone.removed && undone.removed.weight != null) {
      this.syncWeightToPlan(it, undone.entry, undone.removed.weight);
    }
    this.restUntil = 0;
    this.clearTimer();
    this.logScreen = 'work';
    this.refresh();
  },
  logCorrectSave() {
    if (this._writing) return;
    const it = (this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    const en = this.entry(this.logSlot);
    const bag = en.correctPending || {};
    const corIdx = this.logCorrect || 0;
    const g = (en.groups || [])[corIdx] || {};
    if (it.trial && !positiveWeight(bag.weight != null ? bag.weight : g.weight)) {
      wx.showToast({ title: '请填写实际重量', icon: 'none' });
      return;
    }
    const next = SL.correctGroup(en, it, corIdx, bag.reps != null ? bag.reps : g.reps, bag.weight != null ? bag.weight : g.weight);
    if (!next) { wx.showToast({ title: '填写本次次数', icon: 'none' }); return; }
    // 更正首组不应撤销已为后续组确认的不同重量。
    if (it.trial && corIdx === 0 && en.trialDone && en.groups.length === 1 && SL.setWeight(it, en, 1) !== g.weight) {
      next.w = en.w;
      next.pending = en.pending;
    }
    this._writing = true;
    const prev = JSON.parse(JSON.stringify(en));
    this.replaceEntry(this.logSlot, next);
    const ok = this.persistOpen();
    this._writing = false;
    if (!ok) {
      this.replaceEntry(this.logSlot, prev);
      this.logScreen = 'fail';
      this.logFail = { index: corIdx, reps: bag.reps, weight: bag.weight };
      this.refresh();
      return;
    }
    if (corIdx === (next.groups || []).length - 1 && next.groups[corIdx]) {
      this.syncWeightToPlan(it, next, next.groups[corIdx].weight);
    }
    this.logScreen = (next.groups || []).length >= it.sets ? 'done' : 'work';
    this.refresh();
  },
  logRest(e) {
    if (!this.restUntil) return;
    const left = Math.max(5, Math.ceil((this.restUntil - Date.now()) / 1000) + Number(e.currentTarget.dataset.d));
    this.restUntil = Date.now() + left * 1000;
    this.restTotal = Math.max(this.restTotal || 0, left);
    this.tickRest();
  },
  logSkipRest() {
    this.restUntil = 0;
    this.clearTimer();
    this.refresh();
  },
  openLogMore() {
    this.setData({ logMoreOpen: true });
  },
  closeLogMore() {
    this.setData({ logMoreOpen: false });
  },
  onLogTargetComplete() {
    this.setData({ logMoreOpen: false });
    if (this._writing || this._saving) return;
    if (!authGate.requireLogin(this, () => this.onLogTargetComplete(), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!this.canLogWeight(it)) return;
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const done = (en.groups || []).length;
    if (done >= (it.sets || 1)) return;
    let amrapIdx = -1;
    for (let i = done; i < it.sets; i++) {
      if (SL.isAmrapIndex(it, i)) { amrapIdx = i; break; }
    }
    if (amrapIdx >= 0) {
      this.logGateReps = '';
      this.logScreen = 'gate';
      this.refresh();
      return;
    }
    const additions = [];
    for (let i = done; i < it.sets; i++) {
      const target = SL.targetOf(it, i);
      additions.push({ index: i, reps: target.reps, weight: SL.setWeight(it, en, i) });
    }
    if (SL.iconWouldClose((this.data.vm && this.data.vm.items) || [], it, en, it.sets - 1)) {
      this.pendingClose = additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyBatch(it, additions);
  },
  onLogGateReps(e) {
    const val = String(e.detail.value == null ? '' : e.detail.value);
    this.logGateReps = val;
    const idx = val.trim() !== '' && !isNaN(Number(val)) ? Math.max(0, Math.round(Number(val))) : 0;
    this.setData({ 'log.gateReps': val, 'log.gatePickerIdx': idx, 'log.gateCanSave': val.trim() !== '' });
  },
  onLogGateConfirm() {
    if (this._writing || this._saving) return;
    if (!authGate.requireLogin(this, () => this.onLogGateConfirm(), {
      title: '记录训练组前，请先微信登录',
      reason: '登录微信后，每次训练组与加重进度都会自动保存',
      skipRefreshBeforeResume: true
    })) return;
    const it = (this.data.vm && this.data.vm.items || []).find((x) => x.slotId === this.logSlot);
    if (!this.canLogWeight(it)) return;
    const raw = String(this.logGateReps == null ? '' : this.logGateReps).trim();
    if (raw === '') {
      wx.showToast({ title: it.isCardio ? '请选择实际分钟' : '请选择末组实际次数', icon: 'none' });
      return;
    }
    const en = this.entry(it.slotId);
    SL.migrate(en, it);
    const done = (en.groups || []).length;
    const additions = [];
    for (let i = done; i < it.sets - 1; i++) {
      const target = SL.targetOf(it, i);
      additions.push({ index: i, reps: target.reps, weight: SL.setWeight(it, en, i) });
    }
    additions.push({ index: it.sets - 1, reps: SL.clampReps(raw, it.inputType), weight: SL.setWeight(it, en, it.sets - 1) });
    this.logGateReps = '';
    if (SL.iconWouldClose((this.data.vm && this.data.vm.items) || [], it, en, it.sets - 1)) {
      this.pendingClose = additions;
      this.pendingCloseSlot = it.slotId;
      this.setData({ closeConfirm: true });
      return;
    }
    this.applyBatch(it, additions);
  },
  onLogGateCancel() {
    this.logGateReps = '';
    this.logWork();
  },
  onLogMoreIncomplete() {
    this.setData({ logMoreOpen: false });
    this.openMissSheet({ currentTarget: { dataset: { slot: this.logSlot } } });
  },
  onLogMoreSwap() {
    this.setData({ logMoreOpen: false });
    this.openSwap({ currentTarget: { dataset: { slot: this.logSlot } } });
  },
  onLogMoreSkip() {
    this.setData({ logMoreOpen: false });
    this.onSkip({ currentTarget: { dataset: { slot: this.logSlot } } });
  },
  onLogMoreUndo() {
    this.setData({ logMoreOpen: false });
    this.logUndo();
  },

  noop() {}
}));
