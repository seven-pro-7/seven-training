const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const Share = require('../../utils/share.js');
const Badges = require('../../utils/badges.js');
const Goals = require('../../utils/goals.js');
const Monthly = require('../../utils/monthly.js');
const app = getApp();

Page({
  data: { tab: 0, gtab: 0, vm: null, open: {}, showRules: false, rules: GZ.RULES, general: GZ.GENERAL_RULES, bento: null, goalsHub: null, share: { show: false, kind: 'day', recordId: '', week: 0, ym: '' } },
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
    const vm = GZ.buildReview(db);
    const bs = Share.badgeState(db);
    const curated = Badges.curateWall(bs);
    const lt = Goals.collectLifetime(db);
    const periods = Goals.computePeriodChallenges(db, lt);
    const pStamps = Goals.computePeriodStamps(db, lt);
    const surp = Goals.computeSurprises(db, lt);
    const cyc = Goals.computeCycleStamps(db, lt);
    const challenge = Goals.getPinnedChallenge(db, lt);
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
        sub: '月度达成 · ' + (p.date ? p.date.slice(5).replace('-', '月') + '日' : ''),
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
      weekGoalHero: periods.week.achieved ? '本周达成' : (periods.week.pct + '%'),
      weekGoalSub: periods.week.title + ' · ' + periods.month.label + ' ' + periods.month.pct + '%'
    };

    const goalsHub = {
      week: periods.week,
      month: periods.month,
      challenge,
      nextTargets,
      volumeTrivia: curated.volumeTrivia,
      litCards,
      litCount: litCards.length
    };
    this.setData({ vm, bento, goalsHub, rules: vm.rules || GZ.RULES, general: vm.generalRules || GZ.GENERAL_RULES });
  },
  openGoalsTab() { this.setData({ tab: 1, gtab: 0 }); },
  onGTab(e) { this.setData({ gtab: Number(e.currentTarget.dataset.g) === 1 ? 1 : 0 }); },
  swapPeriod(e) {
    const scope = e.currentTarget.dataset.scope === 'month' ? 'month' : 'week';
    const db = store.load();
    const lt = Goals.collectLifetime(db);
    const periods = Goals.computePeriodChallenges(db, lt);
    const cur = periods && periods[scope];
    if (!cur || !cur.alternatives || cur.alternatives.length < 2) return;
    const alts = cur.alternatives;
    const labels = alts.map((a) => a.title + (a.active ? '（当前）' : ''));
    if (cur.isCustom) labels.push('恢复系统自动推荐');
    wx.showActionSheet({
      itemList: labels,
      success: (res) => {
        if (cur.isCustom && res.tapIndex === alts.length) {
          GZ.clearPeriodChallenge(db, scope);
          store.save(db);
          this.refresh();
          wx.showToast({ title: '已恢复自动推荐', icon: 'none' });
          return;
        }
        const picked = alts[res.tapIndex];
        if (!picked) return;
        GZ.setPeriodChallenge(db, scope, { key: picked.key, kind: picked.kind, target: picked.target });
        store.save(db);
        this.refresh();
        wx.showToast({ title: '已切换' + (scope === 'month' ? '本月' : '本周') + '挑战', icon: 'none' });
      }
    });
  },
  pickChallenge() {
    const db = store.load();
    const lt = Goals.collectLifetime(db);
    const recs = Goals.recommendChallenges(db, lt);
    const cur = Goals.getPinnedChallenge(db, lt);
    const labels = recs.map((r) => r.title + '（' + r.pct + '%）');
    if (cur) labels.push('暂不设定标杆');
    if (!labels.length) { wx.showToast({ title: '先记录几次训练再挑标杆', icon: 'none' }); return; }
    wx.showActionSheet({
      itemList: labels,
      success: (res) => {
        if (cur && res.tapIndex === recs.length) {
          GZ.clearPinnedGoals(db);
          store.save(db);
          this.refresh();
          wx.showToast({ title: '已取消挑战标杆', icon: 'none' });
          return;
        }
        const picked = recs[res.tapIndex];
        if (!picked || !picked.spec) return;
        GZ.setPinnedGoal(db, picked.spec);
        store.save(db);
        this.refresh();
        wx.showToast({ title: '已设标杆：' + picked.title, icon: 'none' });
      }
    });
  },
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
      title: '删除这次训练？', content: '删除后，之后所有训练的重量与阶段会按规则重新推算。', confirmColor: '#FF3B30',
      success: (r) => { if (!r.confirm) return; const db = store.load(); GZ.deleteRecord(db, id); store.save(db); this.refresh(); wx.showToast({ title: '已删除', icon: 'none' }); }
    });
  },
  openDay(e) { this.setData({ share: { show: true, kind: 'day', recordId: e.currentTarget.dataset.id, week: 0, ym: '' } }); },
  openWeek(e) { this.setData({ share: { show: true, kind: 'week', recordId: '', week: Number(e.currentTarget.dataset.week) || 0, ym: '' } }); },
  openMonth() { this.setData({ share: { show: true, kind: 'month', recordId: '', week: 0, ym: this.data.bento.ym } }); },
  closeShare() { this.setData({ 'share.show': false }); },
  copySummary() {
    const v = this.data.vm;
    const lines = ['【' + (v.ruleTitle || '训练小结') + '】'].concat(v.insights.map((i) => '· ' + i.text));
    v.weeks.slice().reverse().forEach((w) => lines.push('W' + w.week + '：' + w.sessions + '/' + w.total + ' 次，容量 ' + w.volText + (w.dv ? '（' + w.dv + '）' : '') + '，加重 ' + w.adds + ' 项'));
    wx.setClipboardData({ data: lines.join('\n') });
  }
});
