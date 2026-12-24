const GZ = require('../../utils/engine.js');
const Character = require('../../utils/character.js');
const { buildFocus } = require('../../utils/review-focus.js');
const { recordThumbnail } = require('../../utils/mini-exercise-guide.js');
const Chart = require('../../utils/chart.js');
const { getCtx, animateCanvas, cancelCanvasAnim } = require('../../utils/canvas.js');
const Monthly = require('../../utils/monthly.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');

function comma(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

Page(authGate.withGuestPrompts(['goPlan'], {
  data: {
    authSheet: authGate.defaultData(),
    ready: false,
    bootLoading: false,
    hasPlan: false,
    viewPid: '',
    viewPlanName: '',
    readOnly: false,
    isRounds: false,
    rev: null,
    recap: null,
    journey: null,
    metricKey: 'sessions',
    focusKey: '',
    rowsOpen: false,
    loadIndex: 0,
    barIndex: 0,
    dayFilter: '全部',
    dayChips: ['全部'],
    warnOnly: false,
    weekGroups: [],
    expandedLogId: '',
    rulesOpen: false,
    monthYm: '',
    // share
    shareOpen: false,
    shareKind: 'week',
    shareRecordId: '',
    shareWeek: 0,
    shareYm: ''
  },

  onLoad(opts = {}) {
    try { this.viewPid = decodeURIComponent(opts.pid || ''); }
    catch (e) { this.viewPid = opts.pid; }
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
    if (this._firstShow) {
      this._firstShow = false;
      this.drawJourney();
    } else this.refresh();
  },

  onHide() {
    this._hidden = true;
    this.stopJourney();
  },

  onUnload() {
    this.onHide();
    if (this._unsubCloud) this._unsubCloud();
  },

  stopJourney() {
    this._drawSeq++;
    cancelCanvasAnim('review_journey');
  },

  async drawJourney() {
    this.stopJourney();
    const seq = this._drawSeq;
    const { journey, metricKey, shareOpen } = this.data;
    if (!journey || this._hidden || shareOpen || this.data.focusKey !== 'history') return;
    const metric = journey.metrics.find(m => m.key === metricKey);
    const c = await getCtx(this, 'c_journey');
    if (!c || seq !== this._drawSeq) return;
    const points = metricKey === 'rate' ? this._points : this._points.filter(row => !row.judgedOnly);
    animateCanvas(c.node, p => Chart.presets.journey(c.ctx, c.w, c.h, points, metric, p),
      { key: 'review_journey', duration: 600 });
  },

  selectMetric(e) {
    const metricKey = e.currentTarget.dataset.key;
    const { journey } = this.data;
    if (!journey || metricKey === this.data.metricKey || !journey.metrics.some(m => m.key === metricKey)) return;
    this.setData({ metricKey }, () => this.drawJourney());
  },

  selectFocus(e) {
    const focusKey = e.currentTarget.dataset.key;
    if (focusKey === this.data.focusKey || !this.data.views.some(v => v.key === focusKey)) return;
    this.stopJourney();
    this.setData({ focusKey }, () => this.drawJourney());
  },

  toggleMovements() {
    this.setData({ rowsOpen: !this.data.rowsOpen });
  },

  selectLoad(e) {
    const loadIndex = Number(e.detail.value);
    const load = this.data.loads[loadIndex];
    if (load) this.setData({ loadIndex, barIndex: load.bars.length - 1 });
  },

  selectBar(e) {
    const barIndex = Number(e.currentTarget.dataset.index);
    const load = this.data.loads[this.data.loadIndex];
    if (load && load.bars[barIndex]) this.setData({ barIndex });
  },

  focusData(viewDb, rp, profile) {
    const { rows, loads } = buildFocus(rp, profile);
    const views = [];
    if (rows.length) views.push({ key: 'movements', label: '动作表现' });
    if (loads.length) views.push({ key: 'load', label: '单次负荷' });
    views.push({ key: 'history', label: '累计历程' });
    // 只给首屏的五项生成动作图，展开长列表时不重复发送整套 SVG。
    rows.slice(0, 5).forEach(row => {
      row.src = recordThumbnail(row.name, GZ.libFindIn(viewDb, row.name));
    });
    const prev = (this.data.loads || [])[this.data.loadIndex];
    const selected = prev && prev.bars[this.data.barIndex];
    const loadIndex = Math.max(0, loads.findIndex(l => prev && l.key === prev.key));
    const bars = loads.length ? loads[loadIndex].bars : [];
    const kept = bars.findIndex(b => selected && b.id === selected.id);
    return {
      views, rows, loads, loadIndex,
      barIndex: kept >= 0 ? kept : Math.max(0, bars.length - 1),
      focusKey: views.some(v => v.key === this.data.focusKey) ? this.data.focusKey : views[0].key
    };
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  openQuality() {
    wx.navigateTo({ url: `/pages/trend-detail/trend-detail?tab=quality&pid=${encodeURIComponent(this.data.viewPid)}` });
  },

  openLoad() {
    wx.navigateTo({ url: `/pages/trend-detail/trend-detail?tab=load&pid=${encodeURIComponent(this.data.viewPid)}` });
  },

  openExDetail(e) {
    const data = e.currentTarget.dataset;
    if (data.name) wx.navigateTo({ url: Character.exerciseUrl(data, this.data.viewPid) });
  },

  refresh() {
    this.stopJourney();
    const rawDb = store.load();
    const activePid = GZ.activePid(rawDb);
    // 固定进入时的计划；同步后计划失效时不能改看另一套计划。
    const pid = this.viewPid || activePid;
    const viewDb = pid && GZ.planView(rawDb, pid);
    if (!viewDb || !viewDb.days || !viewDb.days.length) {
      this._recap = null;
      this._points = null;
      this.expandedWeeks = {};
      const bootLoading = !!(cloud.isSignedIn() && cloud.isBootstrapping());
      this.setData({
        ready: true, bootLoading, hasPlan: false, readOnly: true,
        viewPid: '', viewPlanName: '', rev: null, recap: null, journey: null, weekGroups: [],
        focusKey: '', views: [], rows: [], loads: [], rowsOpen: false,
        dayFilter: '全部', dayChips: ['全部'], warnOnly: false, expandedLogId: '',
        rulesOpen: false, monthYm: '', shareOpen: false
      });
      return;
    }
    this.viewPid = pid;
    const curProg = GZ.programList(rawDb).find(p => p.id === pid);
    const readOnly = pid !== activePid || !!(curProg && curProg.status !== 'active');
    const rp = GZ.replay(viewDb);
    const stats = GZ.buildStats(viewDb, rp, undefined, { timeline: true });
    const journey = Character.planJourney(stats);
    this._points = journey && journey.points;
    const isRounds = !!(viewDb.params && viewDb.params.__rounds);
    const rev = GZ.buildReview(viewDb, rp, stats);
    const recap = rev.recap || { status: null, metrics: [], actions: [], lifts: [], weekGroups: [], hasWarn: false, mainLabel: '主项' };
    const dayChips = ['全部'].concat((viewDb.days || []).map((d) => d.id));
    if (!this.expandedWeeks) this.expandedWeeks = {};
    const weekGroups = this.buildWeekGroups(recap.weekGroups || [], this.data.dayFilter, this.data.warnOnly, isRounds);

    this._recap = recap;
    this.setData({
      ready: true,
      bootLoading: false,
      hasPlan: true,
      viewPid: pid,
      viewPlanName: (curProg && curProg.name) || '未命名计划',
      ...this.focusData(viewDb, rp, stats.profile),
      journey: journey && { metrics: journey.metrics, longest: journey.longest, notes: journey.notes },
      metricKey: journey && journey.metrics.some(m => m.key === this.data.metricKey) ? this.data.metricKey : 'sessions',
      readOnly,
      isRounds,
      hasLoad: !!(stats.kpi.volumeKg || stats.kpi.reps || stats.kpi.cardioMinutes),
      monthYm: Monthly.months(viewDb, rp)[0] || '',
      rev: { ruleTitle: rev.ruleTitle, ruleSummary: rev.ruleSummary, rules: rev.rules, generalRules: rev.generalRules },
      recap: { status: recap.status, actions: recap.actions, metrics: recap.metrics, lifts: recap.lifts, hasWarn: recap.hasWarn, mainLabel: recap.mainLabel },
      dayChips,
      weekGroups
    }, () => this.drawJourney());
  },

  buildWeekGroups(rawGroups, dayFilter, warnOnly, isRounds) {
    const unit = isRounds ? '轮' : '周';
    return rawGroups.map(({ logs: allLogs, days, ...g }, gi) => {
      const logs = (allLogs || []).filter((l) => {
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
        dflags: Array.isArray(days) ? days : [],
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
    this.stopJourney();
    this.setData({ shareOpen: true, shareKind: 'day', shareRecordId: id, shareWeek: 0, shareYm: '' });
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
        if (this.data.viewPid !== GZ.activePid(db) || !GZ.canTrain(db)) return;
        const before = (db.records || []).length;
        db.records = (db.records || []).filter((r) => r.id !== id || GZ.recPid(r) !== this.data.viewPid);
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
    if (this.data.journey) {
      const { metrics, notes } = this.data.journey;
      lines.push(metrics.map(m => `${m.label} ${m.value}${m.unit}`).join(' · '));
      lines.push(notes.sessions.title, notes.sessions.text);
      const { focusKey, rows, loads, loadIndex, barIndex, metricKey } = this.data;
      if (focusKey === 'movements') {
        for (const row of rows.slice(0, 5)) lines.push(`${row.day} ${row.name}：${row.caption}`);
      } else if (focusKey === 'load') {
        const bar = loads[loadIndex].bars[barIndex];
        lines.push(`${bar.date} ${bar.day} ${loads[loadIndex].label} ${bar.value}，${bar.comparison} ${bar.delta}`.trim());
      } else if (metricKey !== 'sessions') lines.push(notes[metricKey].title);
    }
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
    this.stopJourney();
    this.setData({ shareOpen: true, shareKind: 'week', shareWeek: week, shareRecordId: '', shareYm: '' });
  },

  shareMonth() {
    const ym = this.data.monthYm;
    if (!ym) {
      wx.showToast({ title: '完成一次训练后生成月报', icon: 'none' });
      return;
    }
    this.stopJourney();
    this.setData({ shareOpen: true, shareKind: 'month', shareYm: ym, shareRecordId: '', shareWeek: 0 });
  },

  closeShare() {
    this.setData({ shareOpen: false }, () => this.drawJourney());
  }
}));
