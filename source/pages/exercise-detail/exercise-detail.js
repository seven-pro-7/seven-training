const GZ = require('../../utils/engine.js');
const Insight = require('../../utils/insight.js');
const Chart = require('../../utils/chart.js');
const Guide = require('../../utils/mini-exercise-guide.js');
const store = require('../../utils/store.js');
const { getCtx, animateCanvas, cancelAllCanvasAnims } = require('../../utils/canvas.js');

const ROLE_HEX = {
  main: '#2D8A5B',
  assist: '#E06A3C',
  accessory: '#3B6E9C',
  cardio: '#3B6E9C'
};

function comma(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function mdDate(x) {
  if (!x || typeof x !== 'string') return '';
  return x.slice(5).replace('-', '月') + '日';
}

function roleData(se, rk, field) {
  const b = se && se.byRole && se.byRole[rk];
  return (b && Array.isArray(b[field])) ? b[field] : [];
}

Page({
  data: {
    name: '',
    detail: null,
    roleTags: [],
    subLine: '',
    kpis: [],
    e1Stats: [],
    e1Legends: [],
    perfLegends: [],
    volLegends: [],
    bestVolText: '',
    recent: [],
    guide: null,
    guideOpen: true,
    methodOpen: false,
    methodNote: '',
    showPerfCard: false,
    showE1Card: false,
    showBwE1Note: false,
    showVolCard: false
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

  onUnload() {
    cancelAllCanvasAnims(this);
  },

  refresh() {
    const rawDb = store.load();
    const db = this.viewPid && GZ.planView ? (GZ.planView(rawDb, this.viewPid) || rawDb) : rawDb;
    const d = Insight.detail(db, this.exName);
    if (!d) {
      this.setData({
        name: this.exName,
        detail: null,
        roleTags: [],
        subLine: '',
        kpis: [],
        e1Stats: [],
        e1Legends: [],
        perfLegends: [],
        volLegends: [],
        bestVolText: '',
        recent: [],
        showPerfCard: false,
        showE1Card: false,
        showBwE1Note: false,
        showVolCard: false
      });
      return;
    }
    const CC = Chart.COLORS || { main: '#2D8A5B', mainFill: 'rgba(91,184,135,0.22)', reg: '#E06A3C', ref: '#CBD0D8' };
    const unit = d.unit || 'kg';
    const cleanUnit = unit.replace(' 单只', '').replace(' 外加', '');
    const roles = Array.isArray(d.roles) ? d.roles : [];
    const roleTags = roles.map((rk) => ({
      role: rk,
      label: (d.roleLabel && d.roleLabel[rk]) || rk
    }));
    const subParts = [d.equip || ''];
    if (d.days && d.days.length) subParts.push(d.days.join(' / '));
    subParts.push((d.n || 0) + ' 次记录');
    const subLine = subParts.filter(Boolean).join(' · ');

    let kpis = [];
    if (d.isCardio) {
      kpis = !d.n ? [
        { label: '最长时长', value: '—', unit: '', sub: '尚未开始' },
        { label: '累计时长', value: '0', unit: '分钟', sub: '尚未开始' },
        { label: '均次时长', value: '—', unit: '', sub: '尚未开始' },
        { label: '已记录训练', value: '0', unit: '次', sub: '尚未开始' }
      ] : [
        { label: '最长时长', value: d.bestMinutes ? String(d.bestMinutes.v) : '—', unit: d.bestMinutes ? '分钟' : '', sub: d.bestMinutes ? mdDate(d.bestMinutes.date) : '暂无' },
        { label: '累计时长', value: String(d.totalMinutes || 0), unit: '分钟', sub: '共 ' + d.n + ' 次' },
        { label: '均次时长', value: d.avgMinutes > 0 ? String(d.avgMinutes) : '—', unit: d.avgMinutes > 0 ? '分钟' : '', sub: '单次平均' },
        { label: '记录次数', value: String(d.n || 0), unit: '次', sub: '达标 ' + (d.okCount || 0) + ' 次' }
      ];
    } else if (!d.n) {
      kpis = [
        { label: '最佳估算 1RM', value: '—', unit: '', sub: '尚未开始' },
        { label: '最重训练重量', value: '—', unit: '', sub: '尚未开始' },
        { label: '单次最高容量', value: '—', unit: '', sub: '尚未开始' },
        { label: '已记录训练', value: '0', unit: '次', sub: '尚未开始' }
      ];
    } else if (d.bw) {
      const lastPt = d.points && d.points.length ? d.points[d.points.length - 1] : null;
      const lastVal = lastPt ? (lastPt.last != null ? lastPt.last : lastPt.reps) : '—';
      kpis = [
        { label: '最近次数', value: String(lastVal), unit: '次', sub: mdDate(d.lastDate) },
        { label: '估算 1RM', value: '—', unit: '', sub: '自重不估算' },
        { label: '累计容量', value: '—', unit: '', sub: '自重不计 kg' },
        { label: '记录次数', value: String(d.n || 0), unit: '次', sub: d.adds ? ('加重 ' + d.adds + ' 次') : ('首次 ' + mdDate(d.firstDate)) }
      ];
    } else {
      const volLarge = d.volume >= 1000;
      kpis = [
        { label: '最佳重量', value: d.bestWeight ? GZ.fmtW(d.bestWeight.v) : '—', unit: d.bestWeight ? cleanUnit : '', sub: d.bestWeight ? mdDate(d.bestWeight.date) : '暂无' },
        { label: '估算 1RM', value: d.bestE1 ? GZ.fmtW(d.bestE1.v) : '—', unit: d.bestE1 ? cleanUnit : '', sub: d.bestE1 ? ('最佳 · ' + mdDate(d.bestE1.date)) : '暂无' },
        { label: '累计容量', value: volLarge ? (d.volume / 1000).toFixed(2) : String(Math.round(d.volume || 0)), unit: volLarge ? 't' : 'kg', sub: '均 ' + comma(d.avgVolume) + ' kg / 次' },
        { label: '记录次数', value: String(d.n || 0), unit: '次', sub: d.adds ? ('加重 ' + d.adds + ' 次') : ('首次 ' + mdDate(d.firstDate)) }
      ];
    }

    // 对齐 Web renderExerciseSheet：0 次显示占位，1 次显示最新估算与对比参考，>= 2 次显示变化量/斜率/R²
    const e1Stats = [];
    if (!d.isCardio && !d.bw) {
      if (!d.n) {
        e1Stats.push({ value: '—', label: '首次至今 ' + unit, accent: false });
        e1Stats.push({ value: '—', label: unit + ' / 周', accent: false });
        e1Stats.push({ value: '—', label: 'R²', accent: false });
        if (d.ref > 0) e1Stats.push({ value: '—', label: '对比录入 1RM', accent: false });
      } else if (d.e1Delta !== null && d.e1Delta !== undefined) {
        e1Stats.push({
          value: (d.e1Delta > 0 ? '+' : '') + d.e1Delta,
          label: '首次至今 ' + unit,
          accent: d.e1Delta > 0
        });
        if (d.slope !== null && d.slope !== undefined) {
          e1Stats.push({ value: (d.slope >= 0 ? '+' : '') + d.slope, label: unit + ' / 周', accent: false });
          e1Stats.push({ value: String(d.r2), label: 'R²', accent: false });
        } else {
          e1Stats.push({ value: '—', label: '趋势需 3 次', accent: false });
        }
        if (d.vsRef !== null && d.vsRef !== undefined) {
          e1Stats.push({ value: (d.vsRef > 0 ? '+' : '') + d.vsRef + '%', label: '对比录入 1RM', accent: d.vsRef > 0 });
        }
      } else if (d.bestE1) {
        e1Stats.push({ value: GZ.fmtW(d.bestE1.v), label: '当前估算 ' + cleanUnit, accent: true });
        e1Stats.push({ value: '—', label: '趋势需 3 次', accent: false });
        if (d.vsRef !== null && d.vsRef !== undefined) {
          e1Stats.push({ value: (d.vsRef > 0 ? '+' : '') + d.vsRef + '%', label: '对比录入 1RM', accent: d.vsRef > 0 });
        }
      }
    }

    const multi = roles.length > 1;
    const perfLegends = multi
      ? roles.map((rk) => ({ label: (d.roleLabel && d.roleLabel[rk]) || rk, color: ROLE_HEX[rk] || CC.main, dash: false }))
      : [];
    const e1Legends = [];
    if (!d.isCardio && !d.bw) {
      if (multi) {
        roles.forEach((rk) => {
          const lb = (d.roleLabel && d.roleLabel[rk]) || rk;
          e1Legends.push({
            label: lb + (rk === d.primaryRole ? ' · 估算以此为准' : ''),
            color: ROLE_HEX[rk] || CC.main,
            dash: false
          });
        });
      } else {
        e1Legends.push({ label: '估算 1RM', color: CC.main, dash: false });
      }
      if (d.slope !== null && d.slope !== undefined) {
        e1Legends.push({ label: '回归趋势', color: CC.reg, dash: true });
      }
      if (d.ref > 0) {
        e1Legends.push({ label: '录入 1RM (' + GZ.fmtW(d.ref) + ')', color: CC.ref, dash: true });
      }
    }
    const volLegends = (!d.isCardio && !d.bw && multi)
      ? roles.map((rk) => ({ label: (d.roleLabel && d.roleLabel[rk]) || rk, color: ROLE_HEX[rk] || CC.main, dash: false }))
      : [];

    const recent = (d.recent || []).map((p, idx) => ({
      key: p.date + '_' + idx,
      md: p.md || mdDate(p.date),
      date: p.date,
      day: p.day || '',
      stage: p.stage || '',
      sub: [p.day || '', p.stage || '', p.volume ? (comma(p.volume) + ' kg') : ''].filter(Boolean).join(' · '),
      badge: p.badge || p.role || '',
      role: p.role || 'main',
      text: d.isCardio
        ? ((p.minutes || 0) + ' 分钟')
        : d.bw
          ? (p.last != null ? ('末组 ' + p.last + ' 次') : ('共 ' + (p.reps || 0) + ' 次'))
          : (GZ.fmtW(p.weight) + ' ' + unit + ' × ' + (p.reps || 0) + ' 次'),
      e1Val: !d.isCardio && !d.bw && p.e1rm ? GZ.fmtW(p.e1rm) : '',
      judgment: p.judgment || '',
      color: (GZ.JUDGE_COLORS && GZ.JUDGE_COLORS[p.judgment]) || p.color || '#6B7280'
    }));

    const isGzEx = GZ.progressionOf(db).id === 'gzclp';
    const capN = Insight.REP_CAP || 10;
    const maxN = Insight.MAX_REPS || 15;
    const methodNote = isGzEx
      ? '1RM 采用修正分段 Epley 公式：1 次直接取当前重量；2–' + capN + ' 次按 重量 × (1 + 次数 ÷ 30)；超过 ' + capN + ' 次按每多 1 次 +1.5% 衰减并在 ' + maxN + ' 次封顶，避免轻重量高次数虚高。T1 取当次所有有效工作组的最高估算值；T2 按实际完成次数 ÷ 组数；T3 按末组次数。自重动作不估算。'
      : '1RM 采用修正分段 Epley 公式：1 次直接取当前重量；2–' + capN + ' 次按 重量 × (1 + 次数 ÷ 30)；超过 ' + capN + ' 次按每多 1 次 +1.5% 衰减并在 ' + maxN + ' 次封顶，避免轻重量高次数虚高。主项与双重进阶取当次所有有效工作组的最高估算值；固定组次按单组有效次数折算。自重与有氧动作不估算。';

    const guide = Guide.detail(this.exName, GZ.libFindIn(db, this.exName));
    const showPerfCard = true;
    const showE1Card = !d.isCardio && !d.bw;
    const showBwE1Note = !d.isCardio && !!d.bw;
    const showVolCard = !d.isCardio && !d.bw;
    const bestVolText = d.bestVolume && d.bestVolume.v > 0 ? ('最高 ' + comma(d.bestVolume.v) + ' kg') : '';

    this._detail = d;
    this.setData({
      name: this.exName,
      detail: d,
      roleTags,
      subLine,
      kpis,
      e1Stats,
      e1Legends,
      perfLegends,
      volLegends,
      bestVolText,
      recent,
      guide,
      methodNote,
      showPerfCard,
      showE1Card,
      showBwE1Note,
      showVolCard
    }, () => this.drawAll());
  },

  toggleGuide() {
    this.setData({ guideOpen: !this.data.guideOpen });
  },

  toggleMethod() {
    this.setData({ methodOpen: !this.data.methodOpen });
  },

  async drawAll() {
    const d = this._detail;
    if (!d || !d.series) return;
    const se = d.series;
    const roles = Array.isArray(d.roles) ? d.roles : [];
    const multi = roles.length > 1;
    const CC = Chart.COLORS || { main: '#2D8A5B', mainFill: 'rgba(91,184,135,0.22)', reg: '#E06A3C', ref: '#CBD0D8' };
    const colOf = (rk) => ROLE_HEX[rk] || CC.main;

    if (this.data.showPerfCard) {
      try {
        const c = await getCtx(this, 'c_ex_w');
        if (c) {
          const sw = multi
            ? roles.map((rk) => ({ color: colOf(rk), data: roleData(se, rk, 'perf'), width: 2.2, connect: true }))
            : [{ color: CC.main, data: se.perf || d.weights || [], width: 2.5, fill: CC.mainFill, connect: true }];
          animateCanvas(this, 'c_ex_w', (p) => {
            Chart.line(c.ctx, c.w, c.h, {
              labels: se.labels || [],
              series: sw,
              emptyText: '暂无数据',
              progress: p
            });
          }, 520);
        }
      } catch (_err) {}
    }

    if (this.data.showE1Card) {
      try {
        const c = await getCtx(this, 'c_ex_e1');
        if (c) {
          const ser = [];
          const labels = se.labels || [];
          if (d.ref > 0 && labels.length) {
            ser.push({ color: CC.ref, data: labels.map(() => d.ref), dashed: true, width: 1, dots: false });
          }
          if (se.reg) {
            ser.push({ color: CC.reg, data: se.reg, dashed: true, width: 1.5, dots: false, connect: true });
          }
          if (multi) {
            roles.forEach((rk) => {
              if (rk !== d.primaryRole) {
                ser.push({ color: colOf(rk), data: roleData(se, rk, 'e1rm'), width: 1.4, connect: true });
              }
            });
          }
          ser.push({
            color: multi ? colOf(d.primaryRole) : CC.main,
            data: multi ? roleData(se, d.primaryRole, 'e1rm') : (se.e1rm || []),
            width: 2.5,
            fill: multi ? undefined : CC.mainFill,
            connect: true
          });
          animateCanvas(this, 'c_ex_e1', (p) => {
            Chart.line(c.ctx, c.w, c.h, {
              labels,
              series: ser,
              emptyText: '还没有可估算的记录',
              progress: p
            });
          }, 560);
        }
      } catch (_err) {}
    }

    if (this.data.showVolCard) {
      try {
        const c = await getCtx(this, 'c_ex_v');
        if (c) {
          const stacks = roles.length
            ? roles.map((rk) => ({
                name: (d.roleLabel && d.roleLabel[rk]) || rk,
                color: colOf(rk),
                data: roleData(se, rk, 'volume')
              }))
            : [{ name: '单次容量', color: CC.main, data: se.volume || [] }];
          animateCanvas(this, 'c_ex_v', (p) => {
            Chart.bars(c.ctx, c.w, c.h, {
              labels: se.labels || [],
              stacks,
              emptyText: '暂无容量数据',
              progress: p
            });
          }, 480);
        }
      } catch (_err) {}
    }
  }
});
