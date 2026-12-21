const GZ = require('../../utils/engine.js');
const Chart = require('../../utils/chart.js');
const Share = require('../../utils/share.js');
const Badges = require('../../utils/badges.js');
const Goals = require('../../utils/goals.js');
const Monthly = require('../../utils/monthly.js');
const RecapCards = require('../../utils/recap-cards.js');
const store = require('../../utils/store.js');
const { getCtx } = require('../../utils/canvas.js');

const THEME_OPT = [
  { id: 'dark', label: '深黑' },
  { id: 'light', label: '浅白' }
];

function comma(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function buildPeriodRows(p) {
  if (!p) return [];
  const pct = p.target ? Math.min(100, Math.round((p.current / p.target) * 100)) : 0;
  const rows = [{
    id: 'main',
    title: p.label || '训练次数',
    valueText: p.current + ' / ' + p.target + ' 次',
    pct,
    done: !!p.achieved,
    sub: p.achieved ? '已达成目标' : (p.secondaryAchieved ? '已达基础线，冲满勤' : ('还差 ' + Math.max(0, p.target - p.current) + ' 次'))
  }];
  if (p.secondaryTarget && p.secondaryTarget < p.target) {
    const spct = Math.min(100, Math.round((p.current / p.secondaryTarget) * 100));
    rows.push({
      id: 'sec',
      title: '基础达标线',
      valueText: p.current + ' / ' + p.secondaryTarget + ' 次',
      pct: spct,
      done: !!p.secondaryAchieved,
      sub: p.secondaryAchieved ? '基础线已稳住' : ('再练 ' + Math.max(0, p.secondaryTarget - p.current) + ' 次达标')
    });
  }
  return rows;
}

function buildGoalsHub(db) {
  const bs = Share.badgeState(db);
  const curated = Badges.curateWall(bs);
  const lt = Goals.collectLifetime(db);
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
    const pct = p ? Math.round((p.pct || 0) * 100) : 0;
    const sub = p && p.v > 0 ? (p.v + ' / ' + p.t + (p.u ? ' ' + p.u : '')) : d.desc;
    return { id: d.id, e: d.e, title: d.title, sub, pct };
  });

  return {
    week: periods.week,
    month: periods.month,
    monthYm: monthRecap ? monthRecap.ym : '',
    monthSessions: monthRecap ? monthRecap.days : 0,
    weekRows: buildPeriodRows(periods.week),
    monthRows: buildPeriodRows(periods.month),
    nextTargets,
    trivia: curated.volumeTrivia ? { text: curated.volumeTrivia } : null,
    honors: honors.map((h, i) => Object.assign({}, h, { _idx: i }))
  };
}

Page({
  data: {
    hasPlan: false,
    seg: 0,
    gtab: 'week',
    programs: [],
    viewPid: '',
    viewPlanName: '',
    readOnly: false,
    isRounds: false,
    // seg 0: trends
    vm: null,
    liftIdx: 0,
    e1Summary: null,
    e1Name: '',
    hasE1Chart: false,
    hasVolChart: false,
    hasBwChart: false,
    volTitle: '每周容量',
    predTitle: '第 12 周预测',
    bwKpiText: '暂无',
    // seg 1: recap
    rev: null,
    recap: null,
    dayFilter: '全部',
    dayChips: ['全部'],
    warnOnly: false,
    weekGroups: [],
    rulesOpen: false,
    // seg 2: goals & badge card
    goals: null,
    periodGoals: [],
    nextTargets: [],
    honors: [],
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

  onShow() {
    const app = getApp();
    if (app && app.globalData) {
      if (app.globalData.statsSeg != null) {
        this.setData({ seg: Number(app.globalData.statsSeg) || 0 });
        app.globalData.statsSeg = null;
      }
      if (app.globalData.statsGtab) {
        this.setData({ gtab: app.globalData.statsGtab });
        app.globalData.statsGtab = null;
      }
    }
    this.refresh();
  },

  goMe() {
    wx.navigateTo({ url: '/pages/settings/settings' });
  },

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onSeg(e) {
    const seg = Number(e.currentTarget.dataset.s);
    if (seg === this.data.seg) return;
    this.setData({ seg }, () => {
      if (seg === 0) this.drawAll();
    });
  },

  onSwitchProgram(e) {
    const pid = e.currentTarget.dataset.id;
    if (!pid || pid === this.data.viewPid) return;
    this.viewPid = pid;
    this.expandedWeeks = {};
    this.setData({ viewPid: pid, liftIdx: 0, dayFilter: '全部', warnOnly: false });
    this.refresh();
  },

  refresh() {
    const rawDb = store.load();
    const hasPlan = !!(rawDb.days && rawDb.days.length);
    if (!hasPlan) {
      this._vm = null;
      this._viewDb = null;
      this._recap = null;
      this._goals = null;
      this.setData({ hasPlan: false, programs: [], vm: null, rev: null, recap: null, goals: null, weekGroups: [] });
      return;
    }
    const activePid = GZ.activePid(rawDb);
    const progList = GZ.programList ? GZ.programList(rawDb) : (rawDb.programs || []);
    const programs = progList.map((p) => ({
      id: p.id,
      name: p.name || p.templateId || '未命名计划',
      status: p.status || 'active',
      statusText: p.status === 'active' ? '当前' : p.status === 'paused' ? '已暂停' : '已结束',
      active: false
    }));
    let pid = this.viewPid || activePid;
    if (programs.length && !programs.some((p) => p.id === pid)) pid = activePid;
    this.viewPid = pid;
    programs.forEach((p) => { p.active = p.id === pid; });
    const curProg = programs.find((p) => p.id === pid);
    const activeProg = programs.find((p) => p.id === activePid);
    const readOnly = (pid !== activePid) || !!(curProg && curProg.status === 'ended') || !!(activeProg && activeProg.status === 'ended' && pid === activePid);
    const viewDb = pid && GZ.planView ? (GZ.planView(rawDb, pid) || rawDb) : rawDb;
    const isRounds = !!(viewDb.params && viewDb.params.__rounds);

    // Seg 0: Trends
    const vm = GZ.buildStats(viewDb);
    const liftIdx = Math.min(this.data.liftIdx || 0, Math.max(0, (vm.e1rm || []).length - 1));
    const curE1 = (vm.e1rm || [])[liftIdx] || null;
    const e1ValidCount = curE1 ? (curE1.values || []).filter((v) => v != null).length : 0;
    const hasE1Chart = e1ValidCount >= 2;
    const hasVolChart = !!(vm.volChart && vm.volChart.labels && vm.volChart.labels.length);
    const hasBwChart = !!(vm.bwChart && vm.bwChart.values && vm.bwChart.values.filter((v) => v != null).length >= 2);
    const bwKpiText = vm.kpi && vm.kpi.bw != null ? String(vm.kpi.bw) : '暂无';

    // Seg 1: Recap
    const rev = GZ.buildReview(viewDb);
    const recap = rev.recap || { status: null, metrics: [], actions: [], lifts: [], weekGroups: [], hasWarn: false, mainLabel: '主项' };
    const dayChips = ['全部'].concat((viewDb.days || []).map((d) => d.id));
    if (!this.expandedWeeks) this.expandedWeeks = {};
    const weekGroups = this.buildWeekGroups(recap.weekGroups || [], this.data.dayFilter, this.data.warnOnly, isRounds);

    // Seg 2: Goals
    const goals = buildGoalsHub(viewDb);
    const gtab = this.data.gtab || 'week';
    const periodGoals = gtab === 'week' ? goals.weekRows : goals.monthRows;
    const nextTargets = goals.nextTargets;
    const honors = goals.honors;

    this._vm = vm;
    this._viewDb = viewDb;
    this._recap = recap;
    this._goals = goals;

    this.setData({
      hasPlan: true,
      programs,
      viewPid: pid,
      viewPlanName: curProg ? curProg.name : '',
      readOnly,
      isRounds,
      vm,
      liftIdx,
      e1Summary: curE1 ? {
        last: curE1.last,
        slope: curE1.slope != null ? (curE1.slope >= 0 ? '+' : '') + curE1.slope : '',
        r2: typeof curE1.r2 === 'number' ? curE1.r2.toFixed(2) : String(curE1.r2 || ''),
        pred: curE1.pred,
        weeks: curE1.weeks
      } : null,
      e1Name: curE1 ? curE1.name : '',
      hasE1Chart,
      hasVolChart,
      hasBwChart,
      volTitle: isRounds ? '每轮容量' : '每周容量',
      predTitle: isRounds ? ('第 ' + ((viewDb.params && viewDb.params.cycleWeeks) || 12) + ' 轮预测') : ('第 ' + ((viewDb.params && viewDb.params.cycleWeeks) || 12) + ' 周预测'),
      bwKpiText,
      rev,
      recap,
      dayChips,
      weekGroups,
      goals,
      periodGoals,
      nextTargets,
      honors
    }, () => {
      if (this.data.seg === 0) this.drawAll();
    });
  },

  buildWeekGroups(rawGroups, dayFilter, warnOnly, isRounds) {
    const unit = isRounds ? '轮' : '周';
    return rawGroups.map((g, gi) => {
      const logs = (g.logs || []).filter((l) => {
        if (dayFilter && dayFilter !== '全部' && l.day !== dayFilter) return false;
        if (warnOnly && !(l.warns > 0)) return false;
        return true;
      }).map((l) => Object.assign({}, l, {
        volComma: comma(l.vol),
        summary: (l.adds ? '+' + l.adds + '加重' : l.ups ? '+' + l.ups + '推进' : '') + (l.warns ? (l.adds || l.ups ? ' · ' : '') + l.warns + '预警' : '')
      }));
      const open = this.expandedWeeks[g.week] != null ? !!this.expandedWeeks[g.week] : (gi === 0 || !!warnOnly || dayFilter !== '全部');
      return Object.assign({}, g, {
        title: '第 ' + g.week + ' ' + unit,
        volComma: g.vol ? comma(g.vol) + ' kg' : (g.volText || ''),
        filteredLogs: logs,
        open
      });
    }).filter((g) => g.filteredLogs.length > 0 || (dayFilter === '全部' && !warnOnly));
  },

  onLift(e) {
    const i = Number(e.currentTarget.dataset.i);
    const vm = this._vm;
    const curE1 = vm && vm.e1rm ? vm.e1rm[i] : null;
    const e1ValidCount = curE1 ? (curE1.values || []).filter((v) => v != null).length : 0;
    this.setData({
      liftIdx: i,
      e1Name: curE1 ? curE1.name : '',
      hasE1Chart: e1ValidCount >= 2,
      e1Summary: curE1 ? {
        last: curE1.last,
        slope: curE1.slope != null ? (curE1.slope >= 0 ? '+' : '') + curE1.slope : '',
        r2: typeof curE1.r2 === 'number' ? curE1.r2.toFixed(2) : String(curE1.r2 || ''),
        pred: curE1.pred,
        weeks: curE1.weeks
      } : null
    }, () => this.drawE1());
  },

  openExDetail(e) {
    const name = e.currentTarget.dataset.name;
    if (!name) return;
    const pid = this.data.viewPid ? ('&pid=' + encodeURIComponent(this.data.viewPid)) : '';
    wx.navigateTo({ url: '/pages/exercise-detail/exercise-detail?name=' + encodeURIComponent(name) + pid });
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

  toggleRules() {
    this.setData({ rulesOpen: !this.data.rulesOpen });
  },

  openSession(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const pid = this.data.viewPid ? ('&pid=' + encodeURIComponent(this.data.viewPid)) : '';
    wx.navigateTo({ url: '/pages/session-detail/session-detail?id=' + encodeURIComponent(id) + pid });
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
    this.setData({ shareOpen: true, shareKind: 'month', shareYm: ym, shareRecordId: '', shareWeek: 0 });
  },

  closeShare() {
    this.setData({ shareOpen: false });
  },

  onGtab(e) {
    const gtab = e.currentTarget.dataset.t;
    const goals = this._goals;
    const periodGoals = goals ? (gtab === 'week' ? goals.weekRows : goals.monthRows) : [];
    this.setData({ gtab, periodGoals });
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
  },

  // ---------- 趋势图表 ----------
  async drawAll() {
    const vm = this._vm;
    if (!vm) return;
    await this.drawE1();
    if (this.data.hasVolChart) {
      const c = await getCtx(this, 'c_vol');
      if (c) Chart.presets.volume(c.ctx, c.w, c.h, vm.volChart);
    }
    if (this.data.hasBwChart) {
      const c = await getCtx(this, 'c_bw');
      if (c) Chart.presets.bodyWeight(c.ctx, c.w, c.h, vm.bwChart);
    }
  },

  async drawE1() {
    const vm = this._vm;
    if (!vm || !this.data.hasE1Chart) return;
    const item = (vm.e1rm || [])[this.data.liftIdx];
    if (!item) return;
    const c = await getCtx(this, 'c_e1');
    if (c) Chart.presets.e1rm(c.ctx, c.w, c.h, item);
  }
});
