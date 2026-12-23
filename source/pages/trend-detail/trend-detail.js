const GZ = require('../../utils/engine.js');
const Chart = require('../../utils/chart.js');
const { buildLifetime, exerciseUrl } = require('../../utils/character');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const { getCtx, animateCanvas, cancelCanvasAnim, cancelAllCanvasAnims } = require('../../utils/canvas.js');

const TABS = [
  { id: 'muscle', label: '部位' },
  { id: 'power', label: '纪录' },
  { id: 'load', label: '负荷' },
  { id: 'quality', label: '执行' }
];
const DAY_BATCH = 20;

function queryValue(value) {
  try { return decodeURIComponent(value || ''); } catch (e) { return ''; }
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

Page({
  data: {
    tabs: TABS, tab: 'muscle', range: 'all', region: '',
    ready: false, bootLoading: false, hasPlan: false,
    regions: [], selectedRegion: null, days: [], attendance: [], trainedDays: 0,
    programs: [], viewPid: '', readOnly: false, vm: null,
    liftIdx: 0, wtIdx: 0
  },

  onLoad(opts = {}) {
    this._expanded = new Set();
    this.setData({
      tab: TABS.some((t) => t.id === opts.tab) ? opts.tab : 'muscle',
      range: String(opts.range) === '30' ? '30' : 'all',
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

  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    this.setData({ tab });
    this.refresh();
  },

  onSwitchProgram(e) {
    const viewPid = e.currentTarget.dataset.id;
    if (!viewPid || viewPid === this.data.viewPid) return;
    this._selectedWeightDay = null;
    this.setData({ viewPid, liftIdx: 0 });
    this.refresh();
  },

  refresh() {
    this.stopCharts();
    const db = store.load();
    const hasPlan = !!(db.days && db.days.length);
    const bootLoading = !hasPlan && cloud.isSignedIn() && cloud.isBootstrapping();
    const state = { ready: true, hasPlan, bootLoading };
    if (bootLoading) {
      this.setData(state);
      return;
    }
    if (this.data.tab === 'muscle') {
      // 点阵固定看全部计划的近 12 周；近 30 天筛选只影响部位和训练日列表。
      const history = { replays: GZ.replayAll(db) };
      const all = buildLifetime(db, 'all', history);
      this._lifetime = this.data.range === '30' ? buildLifetime(db, '30', history) : all;
      const { regions, sessions, partial, cardioMinutes } = this._lifetime;
      this.setData(Object.assign(state, {
        vm: null, sessions, partial, cardioMinutes,
        attendance: all.attendance, trainedDays: all.attendance.filter(day => day.trained).length,
        regions: regions.map(({ id, label, sets }) => ({ id, label, sets }))
      }, this.regionState(this.data.region), this.dayState()));
      return;
    }
    if (!hasPlan) {
      this.setData(Object.assign(state, { vm: null, programs: [] }));
      return;
    }
    const activePid = GZ.activePid(db);
    const programs = GZ.programList(db).filter((p) => p.id === activePid || GZ.programById(db, p.id).snap);
    const viewPid = programs.some((p) => p.id === this.data.viewPid) ? this.data.viewPid : activePid;
    if (viewPid !== this.data.viewPid) this._selectedWeightDay = null;
    const viewDb = GZ.planView(db, viewPid);
    const programIndex = programs.findIndex((p) => p.id === viewPid);
    const program = programs[programIndex];
    const isRounds = !!viewDb.params.__rounds;
    const vm = GZ.buildStats(viewDb);
    this.setData(Object.assign(state, {
      programs, viewPid, programIndex, viewPlanName: program ? program.name : '',
      readOnly: viewPid !== activePid || !!(program && program.status !== 'active'),
      isRounds, vm, kpiCards: vm.kpi.cards, roleRates: roleRows(vm),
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
    if (range === this.data.range) return;
    this._dayLimit = DAY_BATCH;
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
    const days = this._lifetime.days;
    const limit = this._dayLimit || DAY_BATCH;
    return { days: days.slice(-limit).reverse(), hasMoreDays: days.length > limit };
  },

  moreDays() {
    this._dayLimit = (this._dayLimit || DAY_BATCH) + DAY_BATCH;
    this.setData(this.dayState());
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
    // 查询节点期间可能已切换计划、切走页签或退到后台。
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
    if (tab !== 'power' || !hasE1Chart) return;
    this.drawChart('e1', (ctx, w, h, p) => Chart.presets.e1rm(ctx, w, h, vm.e1rm[liftIdx], vm.totalWeeks, p));
  },

  drawWeight() {
    const { vm, tab, hasWeightChart, wtIdx } = this.data;
    if (tab !== 'power' || !hasWeightChart) return;
    this.drawChart('wt', (ctx, w, h, p) => Chart.presets.weight(ctx, w, h, vm.weightTrend[wtIdx], vm.totalWeeks, p));
  }
});
