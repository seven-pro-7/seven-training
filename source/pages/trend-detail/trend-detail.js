const GZ = require('../../utils/engine.js');
const Chart = require('../../utils/chart.js');
const { buildLifetime, exerciseUrl } = require('../../utils/character');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const { getCtx, animateCanvas, cancelCanvasAnim, cancelAllCanvasAnims } = require('../../utils/canvas.js');

const TITLES = {
  attendance: '近 12 周出勤',
  muscle: '部位分布',
  power: '个人最佳',
  load: '训练负荷',
  quality: '训练达标'
};
const DAY_BATCH = 20;

function queryValue(value) {
  try { return decodeURIComponent(value || ''); } catch (e) { return value; }
}

function liftState(vm, index, isRounds) {
  const liftIdx = Math.min(index, Math.max(0, vm.e1rm.length - 1));
  const cur = vm.e1rm[liftIdx];
  const valid = cur ? cur.series.filter((v) => v != null && Number.isFinite(Number(v))) : [];
  const hasReg = cur && cur.hasReg;
  return {
    liftIdx,
    hasE1Chart: valid.length >= 2,
    e1Summary: cur ? {
      name: cur.name,
      unit: cur.unit,
      best: cur.best,
      bestDate: cur.bestDate,
      slope: hasReg ? cur.slope : '',
      r2: hasReg ? cur.r2 : '',
      predict: hasReg ? cur.predict : '',
      predLabel: '第 ' + vm.totalWeeks + (isRounds ? ' 轮预测' : ' 周预测'),
      oneRM: cur.oneRM,
      vs1RM: cur.vs1RM > 0 ? '最佳估算比录入 1RM 高 ' + cur.vs1RM + '%' : '',
      sampleTip: cur.sampleTip,
      emptyHint: cur.emptyHint
    } : null
  };
}

function hasRecordedWeight(day) {
  return day.cols.some((col) => col.data.some((v, i) =>
    i !== day.nextIdx && Number.isFinite(Number(v)) && Number(v) > 0
  ));
}

function weightState(vm, selectedDay) {
  const selected = vm.weightTrend.findIndex((d) => d.day === selectedDay);
  const wtIdx = selected >= 0 ? selected : Math.max(0, vm.weightTrend.findIndex(hasRecordedWeight));
  const day = vm.weightTrend[wtIdx];
  const cols = day ? day.cols : [];
  return {
    wtIdx,
    hasWeightChart: !!day && hasRecordedWeight(day),
    wtLegends: cols.map((c, i) => ({
      key: i, name: c.name, badge: c.badge, unit: c.unit,
      color: Chart.PALETTE[i % Chart.PALETTE.length]
    }))
  };
}

function roleRows(vm) {
  const roles = vm.profile.roles.slice();
  if (vm.profile.hasCardio) roles.push({ key: 'cardio', label: vm.profile.roleLabels.cardio });
  return roles.map(({ key, label }) => ({ key, label, rate: vm.kpi.roleRates[key] }));
}

// 只检查图表实际绘制的窗口，避免历史有数据、最近一段却是空柱。
function hasBars(chart, data) {
  return data.slice(chart.windowStart, chart.windowEnd).some((v) => v > 0);
}

// 引擎的点阵从周一开始，最后一列含本周尚未到来的日期。
function attendanceWeeks(attendance) {
  const weeks = [];
  for (let i = 0; i < attendance.length; i += 7) {
    const week = attendance.slice(i, i + 7);
    weeks.push({
      start: week[0].date, end: week[6].date,
      count: week.filter(day => day.trained).length
    });
  }
  return weeks;
}

// 仅列出实际记录的数值。最新一轮可能还没练完，不推算增减或用计划值补齐。
function loadSummary(rp, isRounds, today) {
  const end = Date.parse(today + 'T00:00:00Z');
  const volumes = [], minutes = [], bodyReps = [];
  rp.sessions.forEach(({ rec, items, week }) => {
    if (GZ.trainingAge(rec.date, end) < 0) return;
    items.forEach(it => {
      const work = GZ.recordActivity(it, rec);
      if (!work) return;
      if (work.minutes) minutes[week] = (minutes[week] || 0) + work.minutes;
      if (work.volume) volumes[week] = (volumes[week] || 0) + work.volume;
      if (work.reps && GZ.equipOf(it.name, it.equip) === '自重') {
        bodyReps[week] = (bodyReps[week] || 0) + work.reps;
      }
    });
  });
  const recent = (values, unit) => values
    .map((v, week) => `第 ${week} ${isRounds ? '轮' : '周'} ${GZ.fmtW(v)} ${unit}`)
    .filter(Boolean).slice(-2).reverse().join(' · ');
  return { volume: recent(volumes, 'kg'), cardio: recent(minutes, '分钟'), body: recent(bodyReps, '次') };
}

Page(authGate.withGuestPrompts(['goPlan'], {
  data: {
    authSheet: authGate.defaultData(),
    tab: 'muscle', range: 'all', region: '',
    ready: false, bootLoading: false, hasPlan: false, planMissing: false,
    regions: [], selectedRegion: null, days: [], attendance: [], weeks: [], trainedDays: 0,
    viewPid: '', readOnly: false, vm: null,
    liftIdx: 0, wtIdx: 0, chartsOpen: false
  },

  onLoad(opts = {}) {
    this._expanded = new Set();
    const tab = Object.prototype.hasOwnProperty.call(TITLES, opts.tab) ? opts.tab : 'muscle';
    if (wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: TITLES[tab] });
    this.setData({
      tab,
      range: tab === 'muscle' && String(opts.range) === '28' ? '28' : 'all',
      region: queryValue(opts.region),
      viewPid: queryValue(opts.pid)
    });
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (!evt || this._hidden) return;
      if (evt.dataChanged || (this.data.bootLoading && ['synced', 'error', 'logout'].includes(evt.type))) {
        this.refresh();
      }
    });
    this._justLoaded = true;
    this.refresh();
  },

  onShow() {
    this._hidden = false;
    if (!this._justLoaded) this.refresh();
    this._justLoaded = false;
  },

  onHide() {
    this._hidden = true;
    this.stopCharts();
  },

  onUnload() {
    this.onHide();
    if (this._unsubCloud) this._unsubCloud();
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  refresh() {
    this.stopCharts();
    const db = store.load();
    const { tab, range } = this.data;
    const acrossPlans = tab === 'attendance' || tab === 'muscle';
    const activePid = GZ.activePid(db);
    const viewPid = this.data.viewPid || activePid;
    const viewDb = acrossPlans ? db : viewPid && GZ.planView(db, viewPid);
    const hasPlan = !!(viewDb && viewDb.days && viewDb.days.length);
    const planMissing = !acrossPlans && !!viewPid && !hasPlan;
    const bootLoading = !hasPlan && cloud.isSignedIn() && cloud.isBootstrapping();
    const state = { ready: true, hasPlan, bootLoading, planMissing };
    if (bootLoading || (!acrossPlans && !hasPlan)) {
      this.setData({ ...state, vm: null, readOnly: true, viewPlanName: '' });
      return;
    }
    if (tab === 'attendance') {
      const { attendance, days } = buildLifetime(db, 'all', { replays: GZ.replayAll(db) });
      const trained = new Set(attendance.filter(day => day.trained).map(day => day.date));
      this._days = days.filter(day => trained.has(day.date)).reverse();
      this.setData({
        ...state, attendance, weeks: attendanceWeeks(attendance), trainedDays: trained.size,
        ...this.dayState()
      });
      return;
    }
    if (tab === 'muscle') {
      this._lifetime = buildLifetime(db, range, { replays: GZ.replayAll(db) });
      const { regions, sessions, partial, cardioMinutes } = this._lifetime;
      this.setData({
        ...state, sessions, partial, cardioMinutes,
        regions: regions.map(({ id, label, sets }) => ({ id, label, sets })),
        ...this.regionState(this.data.region)
      });
      return;
    }
    const program = GZ.programList(db).find(p => p.id === viewPid);
    const isRounds = !!viewDb.params.__rounds;
    const rp = GZ.replay(viewDb);
    const today = GZ.today();
    const vm = GZ.buildStats(viewDb, rp, today);
    this.setData(Object.assign(state, {
      viewPid, viewPlanName: (program && program.name) || '未命名计划',
      readOnly: viewPid !== activePid || !!(program && program.status !== 'active'),
      isRounds, vm, roleRates: roleRows(vm),
      load: tab === 'load' ? loadSummary(rp, isRounds, today) : null,
      hasVolChart: vm.kpi.volumeKg > 0 && vm.volume.stacks.some((s) => hasBars(vm.volume, s.data)),
      hasCardioChart: !!(vm.cardio && vm.cardio.totalMinutes > 0 && hasBars(vm.cardio, vm.cardio.data)),
      hasPieChart: !!(vm.pieTotal && vm.pie.length),
      hasBwChart: vm.bw.filter((p) => p.v != null).length >= 2
    }, liftState(vm, this.data.liftIdx, isRounds), weightState(vm, this._selectedWeightDay)),
    () => this.drawAll());
  },

  // 只把当前部位、展开的课次送到视图层，不把整份跨计划历史传入 setData。
  regionState(id) {
    const regions = this._lifetime.regions;
    if (!regions.some((r) => r.sets > 0)) return { selectedRegion: null };
    const current = regions.find((r) => r.id === id)
      || regions.find((r) => r.id === this._lifetime.focus)
      || regions.find((r) => r.sets > 0);
    const plans = current.plans.map((plan) => ({
      id: plan.id, name: plan.name,
      actions: plan.actions.map(({ name, sets, records }) => {
        const key = JSON.stringify([current.id, plan.id, name]);
        const visible = this._expanded.has(key) ? records.slice().reverse() : records.slice(-1);
        return { key, name, sets, count: records.length, records: visible };
      })
    }));
    return {
      region: current.id, regionIndex: regions.indexOf(current),
      selectedRegion: { label: current.label, sets: current.sets, volume: current.volume, plans }
    };
  },

  onRange(e) {
    const range = String(e.currentTarget.dataset.range);
    if (this.data.tab !== 'muscle' || !['all', '28'].includes(range) || range === this.data.range) return;
    this.setData({ range });
    this.refresh();
  },

  onRegion(e) {
    this.setData(this.regionState(e.currentTarget.dataset.id));
  },

  toggleRecords(e) {
    const key = e.currentTarget.dataset.key;
    if (this._expanded.has(key)) this._expanded.delete(key);
    else this._expanded.add(key);
    this.setData(this.regionState(this.data.region));
  },

  dayState() {
    const limit = this._dayLimit || DAY_BATCH;
    return { days: this._days.slice(0, limit), hasMoreDays: this._days.length > limit };
  },

  moreDays() {
    this._dayLimit = (this._dayLimit || DAY_BATCH) + DAY_BATCH;
    this.setData(this.dayState());
  },

  togglePowerCharts() {
    const chartsOpen = !this.data.chartsOpen;
    if (!chartsOpen) this.stopCharts();
    this.setData({ chartsOpen }, () => this.drawAll());
  },

  onLift(e) {
    const i = Number(e.currentTarget.dataset.i);
    if (i === this.data.liftIdx) return;
    delete this._draws.e1;
    cancelCanvasAnim('trend_e1');
    this.setData(liftState(this.data.vm, i, this.data.isRounds), () => this.drawE1());
  },

  onWeightDay(e) {
    const i = Number(e.currentTarget.dataset.i);
    const day = this.data.vm.weightTrend[i];
    if (!day || i === this.data.wtIdx) return;
    this._selectedWeightDay = day.day;
    delete this._draws.wt;
    cancelCanvasAnim('trend_wt');
    this.setData(weightState(this.data.vm, day.day), () => this.drawWeight());
  },

  openExDetail(e) {
    const data = e.currentTarget.dataset;
    if (data.name) wx.navigateTo({ url: exerciseUrl(data, this.data.viewPid) });
  },

  openSession(e) {
    const { id, pid } = e.currentTarget.dataset;
    if (!id || !pid) return;
    wx.navigateTo({ url: '/pages/session-detail/session-detail?id=' + encodeURIComponent(id) + '&pid=' + encodeURIComponent(pid) });
  },

  stopCharts() {
    this._draws = {};
    cancelAllCanvasAnims('trend_');
  },

  async drawChart(id, draw) {
    if (this._hidden) return;
    this._draws[id] = draw;
    const c = await getCtx(this, 'c_' + id);
    // 查询节点期间可能已收起图表、同步数据或退到后台。
    if (!c || this._draws[id] !== draw) return;
    animateCanvas(c.node, (p) => draw(c.ctx, c.w, c.h, p), { key: 'trend_' + id, duration: 950 });
  },

  drawAll() {
    const { vm, tab, hasVolChart, hasCardioChart, hasBwChart, hasPieChart } = this.data;
    if (!vm) return;
    if (tab === 'power') {
      this.drawE1();
      this.drawWeight();
    } else if (tab === 'load') {
      if (hasVolChart) this.drawChart('vol', (ctx, w, h, p) => Chart.presets.volume(ctx, w, h, vm.volume, p));
      if (hasCardioChart) this.drawChart('cardio', (ctx, w, h, p) => Chart.presets.cardio(ctx, w, h, vm.cardio, p));
      if (hasBwChart) this.drawChart('bw', (ctx, w, h, p) => Chart.presets.bw(ctx, w, h, vm.bw, p));
    } else if (tab === 'quality' && hasPieChart) {
      this.drawChart('pie', (ctx, w, h, p) => Chart.presets.pie(ctx, w, h, vm, p));
    }
  },

  drawE1() {
    const { vm, tab, hasE1Chart, liftIdx } = this.data;
    if (tab !== 'power' || !this.data.chartsOpen || !hasE1Chart) return;
    this.drawChart('e1', (ctx, w, h, p) => Chart.presets.e1rm(ctx, w, h, vm.e1rm[liftIdx], vm.totalWeeks, p));
  },

  drawWeight() {
    const { vm, tab, hasWeightChart, wtIdx } = this.data;
    if (tab !== 'power' || !this.data.chartsOpen || !hasWeightChart) return;
    this.drawChart('wt', (ctx, w, h, p) => Chart.presets.weight(ctx, w, h, vm.weightTrend[wtIdx], vm.totalWeeks, p));
  }
}));
