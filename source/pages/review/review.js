const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const Share = require('../../utils/share.js');
const Badges = require('../../utils/badges.js');
const Goals = require('../../utils/goals.js');
const Monthly = require('../../utils/monthly.js');
const app = getApp();

Page({
  data: { tab: 0, gtab: 0, hasPlan: false, vm: null, open: {}, showRules: false, rules: GZ.RULES, general: GZ.GENERAL_RULES, bento: null, goalsHub: null, share: { show: false, kind: 'day', recordId: '', week: 0, ym: '' } },
  onLoad() {
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (evt && evt.dataChanged) this.refresh();
    });
  },
  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
  },
  toggleRules() { this.setData({ showRules: !this.data.showRules }); },
  onShow() {
    if (app && app.globalData && app.globalData.reviewJump) {
      const jp = app.globalData.reviewJump;
      app.globalData.reviewJump = null;
      this.setData({
        tab: typeof jp.tab === 'number' ? jp.tab : 1,
        gtab: jp.gtab === 1 ? 1 : 0
      });
    }
    this.refresh();
  },
  refresh() {
    const db = store.load();
    const hasPlan = !!(db.days && db.days.length);
    const rawVm = GZ.buildReview(db) || {};
    const vm = Object.assign({
      weeks: [],
      logs: [],
      insights: [],
      rules: [],
      generalRules: []
    }, rawVm, {
      weeks: Array.isArray(rawVm.weeks) ? rawVm.weeks : [],
      logs: Array.isArray(rawVm.logs) ? rawVm.logs : [],
      insights: Array.isArray(rawVm.insights) ? rawVm.insights : []
    });
    const bs = Share.badgeState(db);
    const curated = Badges.curateWall(bs);
    const lt = Goals.collectLifetime(db);
    const periods = Goals.computePeriodChallenges(db, lt);
    const pStamps = Goals.computePeriodStamps(db, lt);
    const surp = Goals.computeSurprises(db, lt);
    const cyc = Goals.computeCycleStamps(db, lt);
    const mths = Monthly.months(db);
    const month = mths.length ? Monthly.build(db, mths[0], {}) : null;
    const week = vm.weeks[0] || null;

    const litCards = [];
    (curated.litPeak || []).forEach((c) => {
      litCards.push({
        id: c.id, e: c.e, title: c.title, desc: c.desc,
        sub: (c.tiersCleared > 1 ? ('已跃 ' + c.tiersCleared + ' 阶 · ') : '') + (c.date ? c.date.slice(5).replace('-', '月') + '日' : '已点亮'),
        warm: !!c.warm
      });
    });
    (pStamps.stamps || []).forEach((p) => {
      litCards.push({
        id: p.id, e: p.e, title: p.title, desc: p.desc,
        sub: (p.tier === 'primary' ? '月度满贯' : '月度达标') + ' · ' + (p.date ? p.date.slice(5).replace('-', '月') + '日' : ''),
        warm: true
      });
    });
    (surp.list || []).forEach((s) => {
      litCards.push({
        id: s.id, e: s.e, title: s.title, desc: s.desc,
        sub: '惊喜 · ' + (s.date ? s.date.slice(5).replace('-', '月') + '日' : ''),
        warm: true
      });
    });
    (cyc.stamps || []).forEach((c) => {
      litCards.push({
        id: c.id, e: c.e, title: c.title, desc: c.desc,
        sub: '周期通关 · ' + (c.endDate ? c.endDate.slice(5).replace('-', '月') + '日' : ''),
        warm: true
      });
    });

    const nextTargets = (curated.nextTargets || []).map((d) => {
      const p = bs.prog[d.id];
      const pct = p ? Math.round((p.pct || 0) * 100) : 0;
      const sub = p && p.v > 0 ? (p.v + ' / ' + p.t + (p.u ? ' ' + p.u : '')) : d.desc;
      return { id: d.id, e: d.e, title: d.title, sub, pct };
    });

    const wkP = periods.week;
    const moP = periods.month;
    const bento = {
      weekLabel: week ? GZ.weekText(week.week, db.params) : '',
      week: week ? week.week : 0,
      sessions: week ? week.sessions : 0,
      total: week ? week.total : 0,
      volText: week ? week.volText : '',
      dv: week ? week.dv : '',
      dvUp: week ? week.dvUp : false,
      mon: month ? month.mon : '',
      ym: month ? month.ym : '',
      days: month ? month.days : 0,
      tons: month ? month.volumeText : '',
      weekGoalHero: wkP.achieved ? '本周满勤' : (wkP.secondaryAchieved ? '本周达标' : (wkP.current + ' / ' + wkP.target)),
      weekGoalSub: '本周 ' + wkP.current + '/' + wkP.target + ' 练 · ' + moP.label + ' ' + moP.current + '/' + moP.target
    };

    const goalsHub = {
      week: wkP,
      month: moP,
      nextTargets,
      volumeTrivia: curated.volumeTrivia,
      litCards,
      litCount: litCards.length
    };
    this.setData({ hasPlan, vm, bento, goalsHub, rules: (vm.rules && vm.rules.length) ? vm.rules : GZ.RULES, general: (vm.generalRules && vm.generalRules.length) ? vm.generalRules : GZ.GENERAL_RULES });
  },
  openGoalsTab() { this.setData({ tab: 1, gtab: 0 }); },
  onGTab(e) { this.setData({ gtab: Number(e.currentTarget.dataset.g) === 1 ? 1 : 0 }); },
  onTab(e) { this.setData({ tab: Number(e.currentTarget.dataset.t) }); },
  toggle(e) { const id = e.currentTarget.dataset.id; this.setData({ ['open.' + id]: !this.data.open[id] }); },
  edit(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/session-edit/session-edit?id=' + encodeURIComponent(id) });
  },
  del(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除这次训练？', content: '删除后，之后所有训练的重量与阶段会按规则重新推算。', confirmColor: '#C83E3B',
      success: (r) => { if (!r.confirm) return; const db = store.load(); GZ.deleteRecord(db, id); store.save(db); this.refresh(); wx.showToast({ title: '已删除', icon: 'none' }); }
    });
  },
  openDay(e) { this.setData({ share: { show: true, kind: 'day', recordId: e.currentTarget.dataset.id, week: 0, ym: '' } }); },
  openWeek(e) { this.setData({ share: { show: true, kind: 'week', recordId: '', week: Number(e.currentTarget.dataset.week) || 0, ym: '' } }); },
  openMonth() { this.setData({ share: { show: true, kind: 'month', recordId: '', week: 0, ym: this.data.bento.ym } }); },
  closeShare() { this.setData({ 'share.show': false }); },
  copySummary() {
    const v = this.data.vm || { insights: [], weeks: [] };
    const lines = ['【' + (v.ruleTitle || '训练小结') + '】'].concat((v.insights || []).map((i) => '· ' + i.text));
    (v.weeks || []).slice().reverse().forEach((w) => lines.push('W' + w.week + '：' + w.sessions + '/' + w.total + ' 次，容量 ' + w.volText + (w.dv ? '（' + w.dv + '）' : '') + '，加重 ' + w.adds + ' 项'));
    wx.setClipboardData({ data: lines.join('\n') });
  }
});
