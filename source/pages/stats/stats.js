const GZ = require('../../utils/engine.js');
const Character = require('../../utils/character.js');
const Radar = require('../../utils/radar-art.js');
const { recordThumbnail } = require('../../utils/mini-exercise-guide');
const Share = require('../../utils/share.js');
const Badges = require('../../utils/badges.js');
const Goals = require('../../utils/goals.js');
const Monthly = require('../../utils/monthly.js');
const RecapCards = require('../../utils/recap-cards.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const { getCtx, animateCanvas, cancelCanvasAnim } = require('../../utils/canvas.js');
const RADAR_ANIM = 'stats_radar';

const THEME_OPT = [
  { id: 'dark', label: '深黑' },
  { id: 'light', label: '浅白' }
];

function comma(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fmtProg(p) {
  const v = Number(p && p.v) || 0;
  const t = Number(p && p.t) || 0;
  const vStr = Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1).replace(/\.?0+$/, '');
  return vStr + ' / ' + comma(t) + (p && p.u ? ' ' + p.u : '');
}

function buildPeriodCard(p, scope) {
  if (!p) return null;
  const primary = p.primary || {};
  const secondary = p.secondary || null;
  const secPos = secondary && secondary.pctPos != null ? Math.max(0, Math.min(100, Math.round(Number(secondary.pctPos) || 0))) : null;
  const secLabel = secondary ? secondary.targetText : '';
  const priLabel = primary.targetText || p.targetText || (p.target != null ? (p.target + ' 练') : '');
  const curNum = Number(p.current) || 0;
  const tgtNum = Number(p.target) || 0;
  // Goals.evaluatePeriodSpec 的 p.pct 已是 0..100 整数，禁止再次乘 100
  const rawPct = Math.max(0, Math.min(100, Math.round(Number(p.pct) || 0)));
  const barPct = curNum > 0 ? Math.max(6, rawPct) : 0;
  const valueText = p.kind === 'sessions'
    ? (Math.round(curNum) + ' / ' + Math.round(tgtNum) + ' 练')
    : ((p.valueText || '0') + (priLabel ? (' / ' + priLabel) : ''));
  return {
    scope,
    key: p.key || '',
    e: p.e || (scope === 'week' ? '🎯' : '🗓️'),
    label: p.label || (scope === 'week' ? '本周挑战' : '本月挑战'),
    title: p.title || (scope === 'week' ? '本周训练目标' : '本月训练目标'),
    periodText: p.rangeText || p.periodText || '',
    current: curNum,
    target: tgtNum,
    valueText,
    rawPct,
    pct: barPct,
    achieved: !!p.achieved,
    secondaryAchieved: !!p.secondaryAchieved,
    hasSecondary: !!(secondary && secPos != null && secPos < 100 && Number(secondary.target) < tgtNum),
    secPos: secPos || 0,
    secLabel,
    priLabel,
    statusText: p.progressText || p.statusText || (p.achieved ? '主目标已达成' : (p.secondaryAchieved ? '已过基础线，冲主目标' : '进行中')),
    isCustom: !!p.isCustom,
    alternatives: Array.isArray(p.alternatives) ? p.alternatives : []
  };
}

function buildGoalsHub(db, lt) {
  const bs = Share.badgeState(db);
  const curated = Badges.curateWall(bs);
  const periods = Goals.computePeriodChallenges(db, lt);
  const pStamps = Goals.computePeriodStamps(db, lt);
  const surp = Goals.computeSurprises(db, lt);
  const cyc = Goals.computeCycleStamps(db, lt);
  const mths = Monthly.months(db);
  const monthRecap = mths.length ? Monthly.build(db, mths[0], {}) : null;

  const honors = [];
  (curated.litPeak || []).forEach((c) => {
    honors.push({
      id: c.id,
      kind: 'badge',
      tag: c.warm ? '巅峰突破' : '成就纪念',
      e: c.e,
      title: c.title,
      desc: c.desc,
      date: c.date || '',
      sub: (c.tiersCleared > 1 ? ('已跃 ' + c.tiersCleared + ' 阶 · ') : '') + (c.date ? c.date.slice(5).replace('-', '月') + '日' : '已点亮')
    });
  });
  (pStamps.stamps || []).forEach((p) => {
    honors.push({
      id: p.id,
      kind: 'challenge',
      tag: p.tier === 'primary' ? '月度满贯' : '月度达标',
      e: p.e,
      title: p.title,
      desc: p.desc,
      date: p.date || '',
      sub: (p.tier === 'primary' ? '月度满贯' : '月度达标') + (p.date ? ' · ' + p.date.slice(5).replace('-', '月') + '日' : '')
    });
  });
  (surp.list || []).forEach((s) => {
    honors.push({
      id: s.id,
      kind: 'surprise',
      tag: '意外惊喜',
      e: s.e,
      title: s.title,
      desc: s.desc,
      date: s.date || '',
      sub: '惊喜' + (s.date ? ' · ' + s.date.slice(5).replace('-', '月') + '日' : '')
    });
  });
  (cyc.stamps || []).forEach((c) => {
    honors.push({
      id: c.id,
      kind: 'cycle',
      tag: '周期通关',
      e: c.e,
      title: c.title,
      desc: c.desc,
      date: c.endDate || '',
      sub: '周期通关' + (c.endDate ? ' · ' + c.endDate.slice(5).replace('-', '月') + '日' : '')
    });
  });

  const nextTargets = (curated.nextTargets || []).map((d) => {
    const p = bs.prog[d.id];
    const pct = p ? Math.max(0, Math.min(100, Math.round((Number(p.pct) || 0) * 100))) : 0;
    const barPct = pct > 0 ? Math.max(4, pct) : 0;
    const sub = p && p.v > 0 ? fmtProg(p) : d.desc;
    return { id: d.id, e: d.e, title: d.title, sub, pct, barPct, pctText: pct > 0 ? (pct + '%') : '待开启' };
  });

  const weekCard = buildPeriodCard(periods.week, 'week');
  const monthCard = buildPeriodCard(periods.month, 'month');

  return {
    week: periods.week,
    month: periods.month,
    weekCard,
    monthCard,
    periodCards: [weekCard, monthCard].filter(Boolean),
    monthYm: monthRecap ? monthRecap.ym : '',
    monthTitle: monthRecap ? monthRecap.title : '',
    monthSessions: monthRecap ? monthRecap.days : 0,
    nextTargets,
    trivia: curated.volumeTrivia ? { text: curated.volumeTrivia } : null,
    honors: honors.map((h, i) => Object.assign({}, h, { _idx: i })),
    litCount: honors.length
  };
}

Page(authGate.withGuestPrompts(['goMe', 'goPlan', 'onSeg'], {
  data: {
    authSheet: authGate.defaultData(),
    ready: false,
    bootLoading: false,
    hasPlan: false,
    seg: 0,
    gtab: 0, // 0 = 目标挑战, 1 = 已点亮荣誉
    programs: [],
    viewPid: '',
    viewPlanName: '',
    readOnly: false,
    isRounds: false,
    profile: {},
    lifetime: null,
    training: null,
    selectedAxis: null,
    characterOpen: false,
    planCards: [],
    records: [],
    // seg 1: recap
    rev: null,
    recap: null,
    dayFilter: '全部',
    dayChips: ['全部'],
    warnOnly: false,
    weekGroups: [],
    expandedLogId: '',
    rulesOpen: false,
    // seg 2: goals & badge card & period sheet
    goals: null,
    periodCards: [],
    periodGoals: [],
    nextTargets: [],
    honors: [],
    periodSheetOpen: false,
    periodSheetScope: 'week',
    periodSheetTitle: '',
    periodSheetIsCustom: false,
    periodSheetOptions: [],
    badgeOpen: false,
    badgeItem: null,
    badgeTheme: 'dark',
    badgeThemes: THEME_OPT,
    badgeDrawing: false,
    // share
    shareOpen: false,
    shareKind: 'week',
    shareRecordId: '',
    shareWeek: 0,
    shareYm: ''
  },

  onLoad() {
    this._firstShow = true;
    this._hidden = true;
    this._drawSeq = 0;
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (!evt) return;
      if (evt.dataChanged || (this.data.bootLoading && (evt.type === 'synced' || evt.type === 'error' || evt.type === 'logout'))) {
        this.refresh();
      }
    });
    this.refresh();
  },

  onShow() {
    this._hidden = false;
    const app = getApp();
    if (app && app.globalData) {
      if (app.globalData.statsSeg != null) {
        this.setData({ seg: Number(app.globalData.statsSeg) || 0 });
        app.globalData.statsSeg = null;
      }
      if (app.globalData.statsGtab != null) {
        const g = app.globalData.statsGtab;
        const gtab = (g === 1 || g === 'honors' || g === 'lit') ? 1 : 0;
        this.setData({ gtab });
        app.globalData.statsGtab = null;
      }
    }
    if (this._firstShow) {
      this._firstShow = false;
      this.drawRadar();
    } else this.refresh();
  },

  onHide() {
    this._hidden = true;
    this.stopRadar();
  },

  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
    this.onHide();
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  goMe() {
    wx.navigateTo({ url: '/pages/settings/settings' });
  },

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onSeg(e) {
    const seg = Number(e.currentTarget.dataset.s);
    if (seg === this.data.seg) return;
    this.stopRadar();
    this.setData({ seg }, () => {
      if (seg === 0) this.drawRadar();
    });
  },

  goGoalsFromRecap() {
    this.setData({ seg: 2, gtab: 0 });
  },

  showHonors() {
    this.stopRadar();
    this.setData({ seg: 2, gtab: 1 });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },

  onAvatarError() {
    this.setData({ 'profile.avatar': '' });
  },

  openCharacter() {
    if (!this.data.lifetime || !this.data.lifetime.sessions) return;
    this.stopRadar();
    this.setData({ characterOpen: true });
  },

  closeCharacter() {
    this.setData({ characterOpen: false }, () => this.drawRadar());
  },

  onAxis(e) {
    const id = e.currentTarget.dataset.id;
    const { training, selectedAxis } = this.data;
    const axis = training.axes.find(a => a.id === id);
    this.setData({ selectedAxis: axis && (!selectedAxis || selectedAxis.id !== id) ? axis : null });
  },

  onTrait(e) {
    const trait = this.data.training.traits[e.currentTarget.dataset.index];
    if (trait) wx.showModal({ title: trait.title, content: trait.desc, showCancel: false });
  },

  stopRadar() {
    this._drawSeq++;
    cancelCanvasAnim(RADAR_ANIM);
  },

  replayRadar() {
    this.setData({ selectedAxis: null }, () => this.drawRadar());
  },

  async drawRadar() {
    this.stopRadar();
    const seq = this._drawSeq;
    const { seg, characterOpen, training } = this.data;
    if (this._hidden || seg !== 0 || characterOpen || !training || !training.comparable) return;
    const c = await getCtx(this, 'c_radar');
    if (!c || seq !== this._drawSeq) return;
    animateCanvas(c.node, p => Radar.draw(c.ctx, c.w, c.h, training.axes, p), { key: RADAR_ANIM, duration: 950 });
  },

  openTrend(e) {
    const { tab } = e.currentTarget.dataset;
    wx.navigateTo({ url: `/pages/trend-detail/trend-detail?tab=${tab}&pid=${encodeURIComponent(this.data.viewPid)}` });
  },

  openExDetail(e) {
    const data = e.currentTarget.dataset;
    if (data.name) wx.navigateTo({ url: Character.exerciseUrl(data, this.data.viewPid) });
  },

  onSwitchProgram(e) {
    const choice = this.data.programs[Number(e.detail.value)];
    const pid = choice && choice.id;
    if (!pid || pid === this.data.viewPid) return;
    this.viewPid = pid;
    this.expandedWeeks = {};
    this.setData({ dayFilter: '全部', warnOnly: false, expandedLogId: '' });
    this.setData(this.planData(this._db));
  },

  refresh() {
    this.stopRadar();
    const rawDb = store.load();
    this._db = rawDb;
    const signedIn = cloud.isSignedIn();
    const user = signedIn ? (cloud.getUser() || {}) : {};
    const saved = signedIn ? Share.profile(rawDb.params && rawDb.params.shareProfile) : {};
    const nickname = (saved.name || user.nickName || '').trim();
    const profile = {
      name: nickname || '我的训练档案',
      initial: Array.from(nickname)[0] || '',
      avatar: saved.avatar || user.avatarFileId || ''
    };
    const hasPlan = !!(rawDb.days && rawDb.days.length);
    if (!hasPlan) {
      this._recap = null;
      this._goals = null;
      const bootLoading = !!(cloud.isSignedIn() && cloud.isBootstrapping());
      this.setData({
        ready: true, bootLoading,
        hasPlan: false, programs: [], profile, lifetime: null, training: null, selectedAxis: null, characterOpen: false,
        rev: null, recap: null, goals: null, weekGroups: [],
        honors: [], planCards: [], records: []
      });
      return;
    }
    const history = Goals.collectLifetime(rawDb);
    const goals = buildGoalsHub(rawDb, history);
    this._goals = goals;
    const facts = Character.buildLifetime(rawDb, 'all', history);
    const { training, ...lifetime } = Character.summary(facts, goals.honors);
    const selected = this.data.selectedAxis;
    this.setData({
      ...this.planData(rawDb, history.replays),
      profile, lifetime, training,
      selectedAxis: selected && training.axes.find(a => a.id === selected.id) || null,
      firstMonth: lifetime.firstDate.slice(0, 7).replace('-', '.'),
      primaryMetric: Character.primaryMetric(lifetime),
      characterOpen: !!(this.data.characterOpen && lifetime.sessions),
      goals, periodCards: goals.periodCards, periodGoals: goals.periodCards,
      nextTargets: goals.nextTargets, honors: goals.honors
    }, () => this.drawRadar());
  },

  planData(rawDb, replays = []) {
    const activePid = GZ.activePid(rawDb);
    const progList = GZ.programList(rawDb).filter(p => p.id === activePid || GZ.programById(rawDb, p.id).snap);
    const programs = progList.map(p => ({
      id: p.id, name: p.name || '未命名计划', status: p.status,
      option: `${p.name || '未命名计划'} · ${p.statusText}`
    }));
    let pid = this.viewPid || activePid;
    if (programs.length && !programs.some((p) => p.id === pid)) pid = activePid;
    this.viewPid = pid;
    const programIndex = programs.findIndex(p => p.id === pid);
    const curProg = programs[programIndex];
    const readOnly = pid !== activePid || !!(curProg && curProg.status !== 'active');
    const cached = replays.find(r => r.program.id === pid);
    const viewDb = cached ? cached.view : GZ.planView(rawDb, pid);
    const rp = cached ? cached.rp : GZ.replay(viewDb);
    const stats = GZ.buildStats(viewDb, rp);
    const isRounds = !!(viewDb.params && viewDb.params.__rounds);
    const highlights = Character.planHighlights(stats);
    const power = highlights.find(h => h.tab === 'power');
    const records = power ? power.records.map(pr => ({
      ...pr, src: recordThumbnail(pr.name, GZ.libFindIn(viewDb, pr.name))
    })) : [];

    // Seg 1: Recap
    const rev = GZ.buildReview(viewDb, rp, stats);
    const recap = rev.recap || { status: null, metrics: [], actions: [], lifts: [], weekGroups: [], hasWarn: false, mainLabel: '主项' };
    const dayChips = ['全部'].concat((viewDb.days || []).map((d) => d.id));
    if (!this.expandedWeeks) this.expandedWeeks = {};
    const weekGroups = this.buildWeekGroups(recap.weekGroups || [], this.data.dayFilter, this.data.warnOnly, isRounds);

    this._recap = recap;
    return {
      ready: true,
      bootLoading: false,
      hasPlan: true,
      programs, programIndex,
      viewPid: pid,
      viewPlanName: curProg ? curProg.name : '',
      readOnly,
      isRounds,
      planCards: ['quality', 'load'].map(tab => highlights.find(h => h.tab === tab)).filter(Boolean),
      records,
      rev: { ruleTitle: rev.ruleTitle, ruleSummary: rev.ruleSummary, rules: rev.rules, generalRules: rev.generalRules },
      recap: { status: recap.status, actions: recap.actions, metrics: recap.metrics, lifts: recap.lifts, hasWarn: recap.hasWarn, mainLabel: recap.mainLabel },
      dayChips,
      weekGroups
    };
  },

  buildWeekGroups(rawGroups, dayFilter, warnOnly, isRounds) {
    const unit = isRounds ? '轮' : '周';
    return rawGroups.map((g, gi) => {
      const logs = (g.logs || []).filter((l) => {
        if (dayFilter && dayFilter !== '全部' && l.day !== dayFilter) return false;
        if (warnOnly && !(l.warns > 0)) return false;
        return true;
      }).map((l) => {
        const sumObj = l.summary && typeof l.summary === 'object' ? l.summary : null;
        return Object.assign({}, l, {
          volComma: comma(l.vol),
          summaryLabel: sumObj ? sumObj.label : (l.adds ? '+' + l.adds + '加重' : l.ups ? '+' + l.ups + '推进' : '稳步完成'),
          summaryType: sumObj ? sumObj.type : (l.warns ? 'warn' : (l.adds || l.ups ? 'up' : 'info'))
        });
      });
      const open = this.expandedWeeks[g.week] != null ? !!this.expandedWeeks[g.week] : (gi === 0 || !!warnOnly || dayFilter !== '全部');
      return Object.assign({}, g, {
        title: '第 ' + g.week + ' ' + unit,
        volComma: g.vol ? comma(g.vol) + ' kg' : (g.volText || ''),
        dflags: Array.isArray(g.days) ? g.days : [],
        filteredLogs: logs,
        open
      });
    }).filter((g) => g.filteredLogs.length > 0 || (dayFilter === '全部' && !warnOnly));
  },

  onDayChip(e) {
    const dayFilter = e.currentTarget.dataset.day;
    const weekGroups = this.buildWeekGroups((this._recap && this._recap.weekGroups) || [], dayFilter, this.data.warnOnly, this.data.isRounds);
    this.setData({ dayFilter, weekGroups });
  },

  onToggleWarn() {
    const warnOnly = !this.data.warnOnly;
    const weekGroups = this.buildWeekGroups((this._recap && this._recap.weekGroups) || [], this.data.dayFilter, warnOnly, this.data.isRounds);
    this.setData({ warnOnly, weekGroups });
  },

  onToggleWeek(e) {
    const w = Number(e.currentTarget.dataset.week);
    if (!this.expandedWeeks) this.expandedWeeks = {};
    const cur = (this.data.weekGroups || []).find((g) => g.week === w);
    this.expandedWeeks[w] = cur ? !cur.open : true;
    const weekGroups = this.buildWeekGroups((this._recap && this._recap.weekGroups) || [], this.data.dayFilter, this.data.warnOnly, this.data.isRounds);
    this.setData({ weekGroups });
  },

  onToggleLog(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this.setData({ expandedLogId: this.data.expandedLogId === id ? '' : id });
  },

  toggleRules() {
    this.setData({ rulesOpen: !this.data.rulesOpen });
  },

  openSession(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const pid = this.data.viewPid ? ('&pid=' + encodeURIComponent(this.data.viewPid)) : '';
    wx.navigateTo({ url: '/pages/session-detail/session-detail?id=' + encodeURIComponent(id) + pid });
  },

  editSession(e) {
    if (this.data.readOnly) return;
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },

  shareSession(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this.setData({ shareOpen: true, shareKind: 'session', shareRecordId: id, shareWeek: 0, shareYm: '' });
  },

  deleteSession(e) {
    if (this.data.readOnly) return;
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.showModal({
      title: '删除这次训练？',
      content: '删除后该训练日的后续重量推演会按剩余记录重新计算。',
      confirmText: '删除',
      confirmColor: '#C83E3B',
      success: (res) => {
        if (!res.confirm) return;
        const db = store.load();
        const before = (db.records || []).length;
        db.records = (db.records || []).filter((r) => r.id !== id);
        if (db.records.length === before) return;
        store.save(db);
        if (this.data.expandedLogId === id) this.setData({ expandedLogId: '' });
        this.refresh();
        wx.showToast({ title: '已删除该次记录', icon: 'none' });
      }
    });
  },

  copyRecapText() {
    const r = this._recap;
    if (!r) return;
    const lines = [];
    if (this.data.viewPlanName) lines.push('【' + this.data.viewPlanName + ' · 阶段复盘】');
    if (r.status) lines.push(r.status.label + '：' + r.status.text);
    (r.metrics || []).forEach((m) => lines.push(m.label + '：' + m.value + '（' + m.sub + '）'));
    if (r.actions && r.actions.length) {
      lines.push('下步关注：');
      r.actions.forEach((a) => lines.push('- ' + a.text));
    }
    wx.setClipboardData({
      data: lines.join('\n'),
      success: () => wx.showToast({ title: '复盘文案已复制', icon: 'none' })
    });
  },

  shareWeek(e) {
    const week = Number(e.currentTarget.dataset.week) || 0;
    this.setData({ shareOpen: true, shareKind: 'week', shareWeek: week, shareRecordId: '', shareYm: '' });
  },

  shareMonth() {
    const ym = (this.data.goals && this.data.goals.monthYm) || '';
    if (!ym) {
      wx.showToast({ title: '完成一次训练后生成月报', icon: 'none' });
      return;
    }
    this.setData({ shareOpen: true, shareKind: 'month', shareYm: ym, shareRecordId: '', shareWeek: 0 });
  },

  closeShare() {
    this.setData({ shareOpen: false });
  },

  // ---------- 目标页两栏与自定义周期挑战 ----------
  onGtab(e) {
    const raw = e.currentTarget.dataset.t;
    const gtab = (Number(raw) === 1 || raw === 'honors' || raw === 'lit') ? 1 : 0;
    this.setData({ gtab });
  },

  openPeriodSheet(e) {
    const scope = e.currentTarget.dataset.scope === 'month' ? 'month' : 'week';
    const card = scope === 'month' ? (this._goals && this._goals.monthCard) : (this._goals && this._goals.weekCard);
    if (!card || !card.alternatives || !card.alternatives.length) return;
    this.setData({
      periodSheetOpen: true,
      periodSheetScope: scope,
      periodSheetTitle: scope === 'month' ? '换一个本月挑战' : '换一个本周挑战',
      periodSheetIsCustom: !!card.isCustom,
      periodSheetOptions: card.alternatives
    });
  },

  closePeriodSheet() {
    this.setData({ periodSheetOpen: false });
  },

  pickPeriodChallenge(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const opt = (this.data.periodSheetOptions || [])[idx];
    if (!opt) return;
    const scope = this.data.periodSheetScope === 'month' ? 'month' : 'week';
    const db = store.load();
    db.goals = GZ.normalizeGoals ? GZ.normalizeGoals(db.goals) : Object.assign({ pinned: [], periodOverrides: { week: null, month: null } }, db.goals || {});
    db.goals.periodOverrides = Object.assign({ week: null, month: null }, db.goals.periodOverrides || {});
    db.goals.periodOverrides[scope] = { key: opt.key, kind: opt.kind, target: opt.target };
    store.save(db);
    this.setData({ periodSheetOpen: false });
    this.refresh();
    wx.showToast({ title: '已切换为：' + opt.title, icon: 'none' });
  },

  resetPeriodChallenge() {
    const scope = this.data.periodSheetScope === 'month' ? 'month' : 'week';
    const db = store.load();
    db.goals = GZ.normalizeGoals ? GZ.normalizeGoals(db.goals) : Object.assign({ pinned: [], periodOverrides: { week: null, month: null } }, db.goals || {});
    db.goals.periodOverrides = Object.assign({ week: null, month: null }, db.goals.periodOverrides || {});
    db.goals.periodOverrides[scope] = null;
    store.save(db);
    this.setData({ periodSheetOpen: false });
    this.refresh();
    wx.showToast({ title: '已恢复系统推荐目标', icon: 'none' });
  },

  // ---------- 成就纪念卡 ----------
  openBadgeCard(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = (this.data.honors || [])[idx];
    if (!item) return;
    this.setData({ badgeOpen: true, badgeItem: item, badgeDrawing: true }, () => this.drawBadge());
  },

  closeBadgeCard() {
    this.setData({ badgeOpen: false, badgeItem: null });
  },

  onBadgeTheme(e) {
    const badgeTheme = e.currentTarget.dataset.id;
    if (badgeTheme === this.data.badgeTheme) return;
    this.setData({ badgeTheme, badgeDrawing: true }, () => this.drawBadge());
  },

  drawBadge() {
    const item = this.data.badgeItem;
    if (!item || !RecapCards.drawBadgeCard) return;
    const q = wx.createSelectorQuery().in(this);
    q.select('#c_badge').fields({ node: true }).exec(async (res) => {
      const node = res && res[0] && res[0].node;
      if (!node) {
        this.setData({ badgeDrawing: false });
        return;
      }
      this._badgeCanvas = node;
      try {
        await RecapCards.drawBadgeCard(node, item, this.data.badgeTheme);
      } catch (err) {
        // ignore canvas error in non-GUI env
      }
      this.setData({ badgeDrawing: false });
    });
  },

  saveBadgeCard() {
    if (!this._badgeCanvas) return;
    wx.canvasToTempFilePath({
      canvas: this._badgeCanvas,
      fileType: 'png',
      quality: 1,
      success: (res) => {
        wx.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => wx.showToast({ title: '纪念卡已存相册', icon: 'none' }),
          fail: () => wx.showToast({ title: '请在设置里开启相册权限', icon: 'none' })
        });
      },
      fail: () => wx.showToast({ title: '生成图片失败', icon: 'none' })
    });
  }
}));
