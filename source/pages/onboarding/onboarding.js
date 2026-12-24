const GZ = require('../../utils/engine.js');
const Catalog = require('../../utils/plan-catalog.js');
const Guide = require('../../utils/mini-exercise-guide.js');
const Layout = require('../../utils/layout.js');
const MiniCompanion = require('../../utils/mini-companion.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const app = getApp();

const GOAL_NOTES = {
  muscle: '增加肌肉，让身体更有型',
  fat: '减脂期间，保持肌肉和力量',
  strength: '练好主要动作，逐渐举得更重',
  hips: '重点训练臀部和腿部',
  upper: '增强上肢力量，练出上半身轮廓'
};

const GOAL_LIST = Object.keys(GOAL_NOTES).map((key) => ({
  key,
  label: (Catalog.intents[key] && Catalog.intents[key].label) || key,
  note: GOAL_NOTES[key]
}));

const PLACES = [
  { v: '健身房', label: '健身房' },
  { v: '在家', label: '家庭' }
];

const FREQS = [
  { v: 2, label: '2 次' },
  { v: 3, label: '3 次' },
  { v: 4, label: '4 次' },
  { v: 5, label: '5 次以上' },
  { v: 1, label: '通常只有 1 次' },
  { v: 0, label: '还不确定' }
];

const EXPS = [
  { v: '零基础', label: '刚刚开始', note: '还不熟悉基本动作' },
  { v: '初学者', label: '有一些基础', note: '能独立完成常见动作' },
  { v: '有经验', label: '持续训练中', note: '熟悉负重和进阶' }
];

const TITLES = {
  goals: '训练目标',
  conditions: '训练安排',
  weights: '起始重量',
  result: '首练安排',
  related: '全身训练',
  preview: '计划详情',
  week: '一轮安排',
  empty: '调整条件',
  list: '全部 18 套计划',
  filters: '筛选计划'
};

function metadataOf(c) {
  const range = c.frequencyMin + (c.frequencyMin === c.frequencyMax ? '' : '–' + c.frequencyMax);
  return '每轮 ' + c.frequency + ' 练　·　每周 ' + range + ' 次' + (c.minutes ? '　·　约 ' + c.minutes + ' 分钟' : '');
}

function validWeight(value) {
  return Number(value) >= 30 && Number(value) <= 300;
}

function storedProfile(db) {
  const p = db.params;
  const g = p.shareProfile && p.shareProfile.gender;
  return {
    bodyWeight: validWeight(p.bodyWeight) ? Number(p.bodyWeight) : null,
    gender: g === 'male' || g === 'female' || g === 'undisclosed' ? g : ''
  };
}

function weightPatch(text) {
  const valid = /^\d{2,3}(\.\d?)?$/.test(text) && validWeight(text);
  // 空白时 60 只是刻度尺的中心，不是用户的体重。只渲染视窗附近的刻度。
  const center = valid ? Number(text) : 60;
  const major = Math.floor(center / 5) * 5;
  const ticks = [major - 10, major - 5, major, major + 5, major + 10]
    .filter(kg => kg >= 30 && kg <= 300);
  return { weightText: text, weightValid: valid, ticks, center };
}

function hasHistory(db) {
  return !GZ.needsOnboarding(db) || !!store.loadOpen();
}

function previewLoads(db, id, trialProfile) {
  const plan = trialProfile ? GZ.templatePreview(db, id, { trialProfile }) : GZ.templatePreview(db, id);
  // 登录恢复的基线或 1RM 可以改变任一训练日的首重；同公斤数也可能从试重变为个人基线。
  const loads = plan && plan.days.map(day => day.slots.map(slot =>
    [slot.name, slot.weight, slot.trial && slot.trial.kind]));
  return { plan, key: JSON.stringify([id, trialProfile, plan && plan.needsMax, loads]) };
}

Page(authGate.withGuestPrompts([
  'onPickGoal', 'onGoalNext', 'onGoalUnsure', 'onAnswer', 'onMatch', 'onAdjustFreq',
  'onOpenRelated', 'onAnother', 'onToggleWeek', 'onOpenList', 'onOpenFilters',
  'onToggleFilter', 'onResetFilters', 'onPreviewCatalog', 'onOpenGuide', 'onOpenTrial'
], {
  data: {
    topInset: 96,
    navTop: 50,
    navHeight: 32,
    menuRightInset: 100,
    screen: 'goals',
    title: TITLES.goals,
    canBack: false,
    goals: GOAL_LIST,
    places: PLACES,
    freqs: FREQS,
    exps: EXPS,
    goal: '',
    goalLabel: '基础力量',
    place: '',
    frequency: null,
    experience: '',
    missingText: '场地',
    summaryText: '',
    companionSrc: '',
    saved: {},
    weightText: '',
    weightValid: false,
    gender: '',
    ticks: [],
    center: 60,
    personalized: false,
    hasEstimate: false,
    relatedNote: '',
    plan: null,
    planMeta: '',
    planRequirement: '',
    planDays: [],
    planNeedsMax: false,
    oneRM: { squat: '', bench: '', deadlift: '', ohp: '' },
    authSheet: authGate.defaultData(),
    hasAnother: false,
    fromLibrary: false,
    gapAdjustments: [],
    gapRelated: null,
    gapExplain: '',
    q: '',
    filterFields: Catalog.filters || [],
    selectedFilters: {},
    activeFilterCount: 0,
    catalog: [],
    catalogTotal: 0,
    guideSheet: null
  },

  onLoad(options) {
    const isListMode = !!(options && options.screen === 'list');
    const nav = Layout.getCustomNavMetrics();
    this._stack = [isListMode ? 'list' : 'goals'];
    this._matches = [];
    this._matchIndex = 0;
    this._gap = null;
    this._directId = '';
    this._source = 'recommendation';
    this._account = store.getAccountId();
    this._session = cloud.getSessionVersion();
    const db = store.load();
    // 主动进入计划库的新建操作不能跨账号、跨计划续行。
    this._listProgram = isListMode && this._account ? GZ.activePid(db) : undefined;
    if (!isListMode && db && db.days && db.days.length && GZ.canTrain(db)) {
      if (app.globalData) app.globalData.onboardingDismissed = true;
      wx.switchTab({ url: '/pages/train/train' });
      return;
    }
    const orm = (db.params && db.params.oneRM) || {};
    this.setData({
      topInset: nav.topInset,
      navTop: nav.navTop,
      navHeight: nav.navHeight,
      menuRightInset: nav.menuRightInset,
      companionSrc: MiniCompanion.svgDataUri('happy', { size: 'M', growthTier: 0 }),
      oneRM: {
        squat: orm.squat ? String(orm.squat) : '',
        bench: orm.bench ? String(orm.bench) : '',
        deadlift: orm.deadlift ? String(orm.deadlift) : '',
        ohp: orm.ohp ? String(orm.ohp) : ''
      }
    });
    this.refreshCatalog();
    this.syncScreen();
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (evt && (evt.type === 'logout' || evt.switchedAccount)) this.checkSession();
      if (!evt || evt.type !== 'synced' || !evt.dataChanged) return;
      if (isListMode || (this.data && this.data.authSheet && this.data.authSheet.show)) return;
      if (evt.reason !== 'launch' && evt.reason !== 'show') return;
      const latest = store.load();
      if (latest && latest.days && latest.days.length && GZ.canTrain(latest)) {
        if (app.globalData) app.globalData.onboardingDismissed = true;
        wx.switchTab({ url: '/pages/train/train' });
      }
    });
  },

  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
    this._authPending = null;
  },

  checkSession() {
    const id = store.getAccountId(), version = cloud.getSessionVersion();
    if (this._account === id && this._session === version) return true;
    // 只有本页发起并由同一会话完成的游客登录可携带临时输入。
    const resume = !this._account && id && this._session === version &&
      this._authPending && this._authPending.version === version;
    this._account = id;
    this._session = version;
    if (resume) return true;
    this._drag = null;
    this._listProgram = undefined;
    this._trial = null;
    this._previewKey = null;
    authGate.handleClose(this);
    this.setData({
      saved: {}, gender: '', weightText: '', weightValid: false, center: 60, ticks: [], planDays: [],
      guideSheet: null, personalized: false, oneRM: { squat: '', bench: '', deadlift: '', ohp: '' }
    });
    if (this.data.screen === 'weights') this.onBack();
    else if (this.data.plan) this.syncScreen();
    return false;
  },

  pushScreen(next) {
    this._stack.push(next);
    this.syncScreen();
  },

  onBack() {
    if (this.data.guideSheet) return this.onCloseGuide();
    if (this._stack.length > 1) {
      if (this._stack.pop() === 'list') this._source = this._previousSource;
      this.syncScreen();
      return;
    }
    if (app.globalData) app.globalData.onboardingDismissed = true;
    wx.navigateBack({ fail() { wx.switchTab({ url: '/pages/train/train' }); } });
  },

  syncScreen() {
    const screen = this._stack[this._stack.length - 1] || 'goals';
    const patch = {
      screen,
      title: TITLES[screen] || '选择训练计划',
      canBack: this._stack.length > 1,
      missingText: this.missingText(),
      summaryText: this.summaryText()
    };
    if (screen === 'result' || screen === 'related' || screen === 'preview' || screen === 'week') {
      Object.assign(patch, this.buildPlanScreenPatch(screen));
    }
    if (screen === 'weights') {
      // 从预览返回时可能已经登录并恢复资料，不能再显示过时的游客输入。
      const saved = storedProfile(store.load());
      if (saved.gender === 'undisclosed' || (saved.gender && saved.bodyWeight)) return this.onBack();
      Object.assign(patch, { saved }, weightPatch(this.data.weightText));
    }
    this.setData(patch);
  },

  missingText() {
    if (!this.data.place) return '场地';
    if (this.data.frequency === null || this.data.frequency === undefined) return '每周频次';
    if (!this.data.experience) return '力量训练经验';
    return '';
  },

  summaryText() {
    const label = this.data.goal && Catalog.intents[this.data.goal] ? Catalog.intents[this.data.goal].label : '基础力量';
    const place = this.data.place || '';
    const f = this.data.frequency;
    const freqText = f === 5 ? '每周 5 次及以上' : f ? ('每周约 ' + f + ' 次') : '';
    return [label, place, freqText].filter(Boolean).join(' · ');
  },

  onPickGoal(e) {
    const key = e.currentTarget.dataset.v;
    const label = (Catalog.intents[key] && Catalog.intents[key].label) || '基础力量';
    this.setData({ goal: key, goalLabel: label });
  },

  onGoalNext() {
    if (!this.data.goal) return;
    this.pushScreen('conditions');
  },

  onGoalUnsure() {
    this.setData({ goal: '', goalLabel: '基础力量' }, () => this.pushScreen('conditions'));
  },

  onAnswer(e) {
    const key = e.currentTarget.dataset.k;
    let val = e.currentTarget.dataset.v;
    if (key === 'frequency') val = Number(val);
    const patch = {};
    patch[key] = val;
    this.setData(patch, () => {
      this.setData({ missingText: this.missingText(), summaryText: this.summaryText() });
    });
  },

  onMatch() {
    this.matchPlans();
  },

  matchPlans() {
    if (this.missingText()) return;
    const all = GZ.templateCatalog();
    const goal = this.data.goal;
    const main = Catalog.intents[goal] || {};
    const gap = Catalog.match(all, {
      intent: goal,
      goal: main.goal,
      part: main.part,
      place: this.data.place,
      frequency: this.data.frequency,
      experience: this.data.experience
    });
    this._gap = gap;
    this._matches = gap.matches || [];
    this._matchIndex = 0;
    this._source = 'recommendation';
    if (!this._matches.length) {
      const explain = this.data.frequency === 1
        ? '目前没有适合每周只练一次的完整计划，可以返回调整每周频次或自行浏览计划库。'
        : '现有计划无法同时满足当前目标与条件，可以返回微调或浏览全部计划。';
      this.setData({
        gapAdjustments: gap.adjustments || [],
        gapRelated: gap.related || null,
        relatedNote: gap.related
          ? ('这套全身训练包含' + gap.related.evidence + '，但不是' + (goal === 'hips' ? '臀腿' : '胸肩背') + '专项。')
          : '',
        gapExplain: explain
      });
      this.pushScreen('empty');
      return;
    }
    this.prepareTrial();
  },

  prepareTrial() {
    this.checkSession();
    this._trial = null;
    const saved = storedProfile(store.load());
    if (this.data.experience === '有经验' || saved.gender === 'undisclosed') {
      this.showResult();
      return;
    }
    if (saved.bodyWeight && saved.gender) {
      this._trial = saved;
      this.showResult();
      return;
    }
    this.pushScreen('weights');
  },

  onWeightInput(e) {
    this.setData(weightPatch(e.detail.value));
  },

  onWeightBlur() {
    if (this.data.weightValid) this.setData({ weightText: Number(this.data.weightText).toFixed(1) });
  },

  onRulerStart(e) {
    this._drag = { x: e.touches[0].clientX, kg: this.data.center };
  },

  onRulerMove(e) {
    if (!this._drag) return;
    const delta = this._drag.x - e.touches[0].clientX;
    if (Math.abs(delta) < 2 && !this._drag.moved) return;
    this._drag.moved = true;
    const kg = Math.min(300, Math.max(30, this._drag.kg + delta / 20)).toFixed(1);
    if (kg !== this.data.weightText) this.setData(weightPatch(kg));
  },

  onRulerEnd() {
    this._drag = null;
  },

  onPickGender(e) {
    const gender = e.currentTarget.dataset.v;
    if (gender === 'female' || gender === 'male') this.setData({ gender });
  },

  showResult() {
    this.pushScreen(this._source === 'related' ? 'related' : 'result');
  },

  onPreviewTrial() {
    if (this.data.screen !== 'weights' || !this.checkSession()) return;
    const { saved, gender, weightValid, weightText } = this.data;
    const bodyWeight = saved.bodyWeight || (weightValid && Number(weightText));
    if (!bodyWeight || !(saved.gender || gender)) return;
    this._trial = { bodyWeight, gender: saved.gender || gender };
    this.showResult();
  },

  onManualLoad() {
    this._trial = null;
    if (this.data.screen === 'weights') this.showResult();
    else if (this.data.personalized) this.syncScreen();
  },

  trialFor(db) {
    if (!this._trial || this._source === 'library') return null;
    const saved = storedProfile(db);
    if (saved.gender === 'undisclosed') return null;
    return {
      bodyWeight: saved.bodyWeight || this._trial.bodyWeight,
      gender: saved.gender || this._trial.gender
    };
  },

  onOpenTrial(e) {
    const day = this.data.planDays[e.currentTarget.dataset.day];
    if (!day) return;
    const options = day.slots.filter(s => s.trial);
    const index = options.findIndex(s => s.trial.kind !== 'onsite');
    this.showTrial(options, Math.max(0, index));
  },

  onChangeTrial(e) {
    const sheet = this.data.guideSheet;
    if (sheet && sheet.trial) this.showTrial(sheet.options, Number(e.detail.value));
  },

  showTrial(options, index) {
    const slot = options[index];
    if (!slot) return;
    const t = slot.trial;
    const guide = Guide.detail(slot.name, GZ.libFindIn(store.load(), slot.name));
    this.setData({
      guideSheet: {
        trial: t, name: slot.name, text: slot.text, src: guide.src, options, index,
        title: t.kind === 'onsite' ? '为什么要现场试重？' :
          t.kind === 'estimate' ? '试重是怎么估算的？' : '为什么先试 ' + slot.weight + '？'
      }
    });
  },

  onAdjustFreq(e) {
    const val = Number(e.currentTarget.dataset.v) || 3;
    this.setData({ frequency: val }, () => this.matchPlans());
  },

  onOpenRelated() {
    if (!this._gap || !this._gap.related) return;
    this._source = 'related';
    this.prepareTrial();
  },

  onAnother() {
    if (this._matches.length <= 1) return;
    this._matchIndex = (this._matchIndex + 1) % this._matches.length;
    this.syncScreen();
  },

  onToggleWeek() {
    const cur = this._stack[this._stack.length - 1];
    if (cur === 'week') {
      this.onBack();
    } else {
      this.pushScreen('week');
    }
  },

  currentCandidate() {
    const all = GZ.templateCatalog();
    if (this._source === 'library') {
      return all.find((c) => c.id === this._directId) || null;
    }
    if (this._source === 'related') {
      return this._gap && this._gap.related ? this._gap.related.plan : null;
    }
    return this._matches[this._matchIndex] || null;
  },

  buildPlanScreenPatch(screen) {
    const c = this.currentCandidate();
    if (!c) return { plan: null };
    const db = store.load();
    const trialProfile = this.trialFor(db);
    const { plan: pv, key } = previewLoads(db, c.id, trialProfile);
    this._previewKey = key;
    if (!pv) return { plan: null };
    const days = (pv.days || []).map((d, i) => ({
      id: d.id,
      badge: '第' + ('一二三四五六七'[i] || (i + 1)) + '练',
      name: d.name,
      hasTrial: d.slots.some(s => s.trial),
      slots: (d.slots || []).map((s) => ({
        name: s.name,
        role: s.role,
        badge: s.badge || GZ.roleLabel(pv.progression || 'dual', s.role),
        text: (s.text || '').replace(/^(\d+)×([\d–-]+)$/, '$1 组 × $2 次'),
        rest: s.rest || 0,
        trial: s.trial || null,
        weight: s.trial && s.trial.kind === 'onsite' ? '现场试重' : s.weight || ''
      }))
    }));
    return {
      plan: { id: c.id, name: pv.name, blurb: pv.blurb, gearNote: pv.gearNote || '', restNote: pv.restNote || c.recovery || '' },
      planMeta: metadataOf(c),
      planRequirement: c.requirement || '',
      planDays: screen === 'week' ? days : days.slice(0, 1),
      planTotalDays: days.length,
      planNeedsMax: !!pv.needsMax,
      personalized: !!trialProfile,
      hasEstimate: days.some(d => d.slots.some(s => s.trial && s.trial.kind === 'estimate')),
      relatedNote: this._source === 'related' && this._gap && this._gap.related
        ? ('这套全身训练包含' + this._gap.related.evidence + '，但不是' + (this.data.goal === 'hips' ? '臀腿' : '胸肩背') + '专项。')
        : '',
      hasAnother: this._source === 'recommendation' && this._matches.length > 1,
      fromLibrary: this._source === 'library',
      companionSrc: MiniCompanion.svgDataUri('idle', { size: 'S', growthTier: 0 })
    };
  },

  onOneRMInput(e) {
    const k = e.currentTarget.dataset.k;
    const val = e.detail.value;
    const patch = {};
    patch['oneRM.' + k] = val;
    this.setData(patch);
    authGate.suggestOnInput(this, k);
  },

  onAuthSuccess(e) {
    // 游客可能是换机或退出后回来的老用户。优先恢复，不能用游客选择覆盖已有计划和草稿。
    if (!this.checkSession()) return;
    if (hasHistory(store.load())) {
      authGate.handleClose(this);
      wx.switchTab({ url: '/pages/train/train' });
      return;
    }
    authGate.handleSuccess(this, e && e.detail);
  },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  onStartPlan() {
    if (!this.checkSession() && cloud.isSignedIn()) return;
    if (!authGate.requireLogin(this, () => this.onStartPlan(), {
      title: '开启训练计划前，请先微信登录',
      reason: '登录后自动保存计划和训练记录，换设备也能接着练。'
    })) return;
    const c = this.currentCandidate();
    if (!c) return;
    const db = store.load();
    const explicitNew = this._listProgram !== undefined && this._listProgram === GZ.activePid(db) && this._source === 'library';
    if (hasHistory(db) && !explicitNew) {
      wx.switchTab({ url: '/pages/train/train' });
      return;
    }
    if (explicitNew && store.loadOpen()) {
      wx.showToast({ title: '请先完成当前训练再新建计划', icon: 'none' });
      return;
    }
    if (store.isReadFailed() || cloud.isBootstrapping() || (!cloud.hasSyncedInSession() && cloud.restoreError())) {
      wx.showToast({ title: '请先恢复账号数据再开练', icon: 'none' });
      return;
    }
    const trialProfile = this.trialFor(db);
    if (previewLoads(db, c.id, trialProfile).key !== this._previewKey) {
      if (this._source !== 'library') this._trial = trialProfile;
      this.syncScreen();
      wx.showToast({ title: '已按原档案更新重量，请再次确认', icon: 'none', duration: 2500 });
      return;
    }
    if (this.data.planNeedsMax) {
      const o = this.data.oneRM || {};
      const sq = Number(o.squat), bp = Number(o.bench), dl = Number(o.deadlift), oh = Number(o.ohp);
      if (!(sq > 0 && bp > 0 && dl > 0 && oh > 0)) {
        wx.showToast({ title: '请填全四项 1RM 再开始', icon: 'none' });
        return;
      }
      db.params.oneRM = { squat: sq, bench: bp, deadlift: dl, ohp: oh };
      db.params.oneRMProfile = Object.assign({}, db.params.oneRMProfile || {}, { squat: sq, bench: bp, deadlift: dl, ohp: oh });
    }
    try {
      const def = trialProfile ? GZ.templateDef(db, c.id, { trialProfile }) : GZ.templateDef(db, c.id);
      GZ.startProgram(db, def);
      if (trialProfile) {
        const saved = storedProfile(db);
        if (!saved.bodyWeight) db.params.bodyWeight = trialProfile.bodyWeight;
        if (!saved.gender) db.params.shareProfile = Object.assign({}, db.params.shareProfile, { gender: trialProfile.gender });
      }
      if (!store.save(db)) throw new Error('保存失败，请稍后重试');
      if (app.globalData) {
        app.globalData.onboardingDismissed = false;
        app.globalData.autoStartFirst = true;
      }
      wx.showToast({ title: '已开启 ' + c.name, icon: 'success' });
      wx.switchTab({ url: '/pages/train/train' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '开启失败', icon: 'none' });
    }
  },

  onOpenList() {
    this._previousSource = this._source;
    this.refreshCatalog();
    this.pushScreen('list');
  },

  onOpenFilters() {
    this.pushScreen('filters');
  },

  onQuery(e) {
    this.setData({ q: e.detail.value || '' }, () => this.refreshCatalog());
    authGate.suggestOnInput(this, 'search');
  },

  onToggleFilter(e) {
    const key = e.currentTarget.dataset.k;
    let val = e.currentTarget.dataset.v;
    if (key === 'frequency' || key === 'minutes') val = Number(val);
    const next = Object.assign({}, this.data.selectedFilters);
    if (next[key] === val) delete next[key];
    else next[key] = val;
    this.setData({ selectedFilters: next }, () => this.refreshCatalog());
  },

  onResetFilters() {
    this.setData({ selectedFilters: {}, q: '' }, () => this.refreshCatalog());
  },

  refreshCatalog() {
    const all = GZ.templateCatalog();
    const sel = this.data.selectedFilters || {};
    const matched = Catalog.search(all, this.data.q || '', sel);
    const activeFilterCount = Object.keys(sel).filter((k) => sel[k] !== undefined && sel[k] !== '').length;
    const rows = matched.map((c) => ({
      id: c.id,
      name: c.name,
      blurb: c.blurb,
      days: c.days,
      minutes: c.minutes ? (c.minutes + ' 分钟') : '',
      placeText: (c.place || []).join(' / '),
      equipText: (c.equipment || []).map((e) => (e === '器械' ? '固定器械' : e)).join(' · ')
    }));
    this.setData({ catalog: rows, catalogTotal: all.length, activeFilterCount });
  },

  onPreviewCatalog(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this._directId = id;
    this._source = 'library';
    this.pushScreen('preview');
  },

  onOpenGuide(e) {
    const name = e.currentTarget.dataset.name;
    if (!name) return;
    const db = store.load();
    const detail = Guide.detail(name, GZ.libFindIn(db, name));
    this.setData({ guideSheet: detail });
  },

  onCloseGuide() {
    this.setData({ guideSheet: null });
  },

  onRestore() {
    // 登录本身已拉取历史，只有已登录用户手动恢复时才需要额外同步。
    if (!authGate.requireLogin(this, () => {
      wx.showToast({ title: '当前账号暂无历史计划，请新建一套', icon: 'none' });
    }, {
      title: '登录后恢复训练记录',
      reason: '使用原来的微信账号登录，找回训练计划和历史记录。'
    })) return;
    wx.showToast({ title: '正在获取历史记录…', icon: 'none' });
    cloud.syncNow({ reason: 'manual' }).then((res) => {
      const db = store.load();
      if (db && db.days && db.days.length) {
        if (app.globalData) app.globalData.onboardingDismissed = true;
        wx.showToast({ title: '已恢复训练计划', icon: 'success' });
        wx.switchTab({ url: '/pages/train/train' });
      } else if (res && res.ok) {
        wx.showToast({ title: '当前账号暂无历史计划，请新建一套', icon: 'none' });
      } else {
        const msg = (res && res.error && res.error.text) || '同步暂时不可用';
        wx.showToast({ title: msg, icon: 'none', duration: 2400 });
      }
    });
  },

  noop() {}
}));
