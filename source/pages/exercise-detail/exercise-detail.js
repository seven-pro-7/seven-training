const GZ = require('../../utils/engine.js');
const Insight = require('../../utils/insight.js');
const Chart = require('../../utils/chart.js');
const Guide = require('../../utils/mini-exercise-guide.js');
const store = require('../../utils/store.js');
const { getCtx } = require('../../utils/canvas.js');

function comma(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

Page({
  data: {
    name: '',
    detail: null,
    kpis: [],
    recent: [],
    guide: null,
    guideOpen: false,
    hasE1Chart: false,
    hasPerfChart: false,
    hasVolChart: false
  },

  onLoad(opts) {
    this.exName = opts && opts.name ? decodeURIComponent(opts.name) : '';
    this.viewPid = opts && opts.pid ? decodeURIComponent(opts.pid) : '';
    if (this.exName && wx.setNavigationBarTitle) {
      wx.setNavigationBarTitle({ title: this.exName });
    }
    this.refresh();
  },

  onShow() {
    if (this.exName) this.refresh();
  },

  refresh() {
    const rawDb = store.load();
    const db = this.viewPid && GZ.planView ? (GZ.planView(rawDb, this.viewPid) || rawDb) : rawDb;
    const d = Insight.detail(db, this.exName);
    if (!d) {
      this.setData({ name: this.exName, detail: null, kpis: [], recent: [] });
      return;
    }
    const unit = d.unit || 'kg';
    let kpis = [];
    if (d.isCardio) {
      kpis = [
        { label: '最长单次', value: d.bestMinutes ? String(d.bestMinutes.v) : '暂无', unit: d.bestMinutes ? '分钟' : '', sub: d.bestMinutes ? d.bestMinutes.date : '' },
        { label: '累计时长', value: d.totalMinutes > 0 ? String(d.totalMinutes) : '暂无', unit: d.totalMinutes > 0 ? '分钟' : '', sub: '共 ' + d.n + ' 次' },
        { label: '均次时长', value: d.avgMinutes > 0 ? String(d.avgMinutes) : '暂无', unit: d.avgMinutes > 0 ? '分钟' : '', sub: '' },
        { label: '达标次数', value: String(d.okCount || 0), unit: '次', sub: '' }
      ];
    } else if (d.bw) {
      kpis = [
        { label: '训练次数', value: String(d.n || 0), unit: '次', sub: d.lastDate || '' },
        { label: '累计总次', value: d.reps > 0 ? comma(d.reps) : '暂无', unit: d.reps > 0 ? '次' : '', sub: '' },
        { label: '达标次数', value: String(d.okCount || 0), unit: '次', sub: '' },
        { label: '累计容量', value: d.volume > 0 ? comma(d.volume) : '暂无', unit: d.volume > 0 ? 'kg' : '', sub: d.volume > 0 ? '按体重折算' : '' }
      ];
    } else {
      kpis = [
        { label: '最佳 e1RM', value: d.bestE1 ? String(d.bestE1.v) : '暂无', unit: d.bestE1 ? unit : '', sub: d.bestE1 ? d.bestE1.date : '' },
        { label: '最高重量', value: d.bestWeight ? GZ.fmtW(d.bestWeight.v) : '暂无', unit: d.bestWeight ? unit : '', sub: d.bestWeight ? d.bestWeight.date : '' },
        { label: '单次均量', value: d.avgVolume > 0 ? comma(d.avgVolume) : '暂无', unit: d.avgVolume > 0 ? 'kg' : '', sub: '共 ' + d.n + ' 次' },
        { label: '累计加重', value: String(d.adds || 0), unit: '次', sub: d.e1Delta != null ? ((d.e1Delta >= 0 ? '+' : '') + d.e1Delta + ' ' + unit) : '' }
      ];
    }
    const recent = (d.recent || []).map((p, idx) => ({
      key: p.date + '_' + idx,
      date: p.date,
      day: p.day || '',
      badge: p.badge || p.role || '',
      role: p.role || 'main',
      text: d.isCardio
        ? ((p.minutes || 0) + ' 分钟')
        : d.bw
          ? ((p.reps || 0) + ' 次')
          : (GZ.fmtW(p.weight) + ' ' + unit + (p.reps ? ' · ' + p.reps + ' 次' : '')),
      e1Text: !d.isCardio && !d.bw && p.e1rm ? ('e1RM ' + p.e1rm) : '',
      judgment: p.judgment || '',
      color: p.color || '#6B7280'
    }));
    const guide = Guide.detail(this.exName, GZ.libFindIn(db, this.exName));
    const hasE1Chart = !d.isCardio && !d.bw && d.e1Count >= 2;
    const hasPerfChart = (d.points || []).length >= 2;
    const hasVolChart = !d.isCardio && (d.volumes || []).some((v) => v > 0) && (d.labels || []).length >= 2;
    this._detail = d;
    this.setData({
      name: this.exName,
      detail: d,
      kpis,
      recent,
      guide,
      hasE1Chart,
      hasPerfChart,
      hasVolChart
    }, () => this.drawAll());
  },

  toggleGuide() {
    this.setData({ guideOpen: !this.data.guideOpen });
  },

  async drawAll() {
    const d = this._detail;
    if (!d || !d.series) return;
    if (this.data.hasE1Chart) {
      const c = await getCtx(this, 'c_ex_e1');
      if (c) {
        const series = [{ data: d.series.e1rm, color: Chart.COLORS.green, fill: true }];
        if (d.series.reg) series.push({ data: d.series.reg, color: Chart.COLORS.rust, dash: [4, 4], dots: false });
        Chart.line(c.ctx, c.w, c.h, { labels: d.series.labels, series, unit: d.unit || 'kg' });
      }
    }
    if (this.data.hasPerfChart) {
      const c = await getCtx(this, 'c_ex_w');
      if (c) {
        const primary = d.series.byRole && d.series.byRole[d.primaryRole];
        const arr = (primary && primary.perf && primary.perf.some((v) => v != null)) ? primary.perf : d.weights;
        Chart.line(c.ctx, c.w, c.h, {
          labels: d.series.labels,
          series: [{ data: arr, color: Chart.COLORS.ink, fill: false }],
          unit: d.isCardio ? '分' : (d.bw ? '次' : (d.unit || 'kg'))
        });
      }
    }
    if (this.data.hasVolChart) {
      const c = await getCtx(this, 'c_ex_v');
      if (c) {
        Chart.bars(c.ctx, c.w, c.h, {
          labels: d.series.labels,
          stacks: [{ name: '单次容量', color: Chart.COLORS.mint, data: d.series.volume }]
        });
      }
    }
  }
});
