const GZ = require('../../utils/engine.js');
const Chart = require('../../utils/chart.js');
const store = require('../../utils/store.js');
const { getCtx } = require('../../utils/canvas.js');

Page({
  data: { s: null, liftIdx: 0, dayIdx: 0, cur: null, curWt: null, palette: Chart.PALETTE, prTitle: '最高重量' },
  onShow() {
    const db = store.load();
    const s = GZ.buildStats(db);
    const liftIdx = s.e1rm.length ? Math.min(this.data.liftIdx, s.e1rm.length - 1) : 0;
    const dayIdx = s.weightTrend.length ? Math.min(this.data.dayIdx, s.weightTrend.length - 1) : 0;
    const prof = s.profile || { mode: 'strength' };
    const prTitle = prof.mode === 'cardio' ? '最长时长' : ((prof.hasCardio || prof.hasBodyweight) ? '最佳纪录' : '最高重量');
    this.setData({ s, liftIdx, dayIdx, cur: s.e1rm[liftIdx] || null, curWt: s.weightTrend[dayIdx] || null, prTitle }, () => this.drawAll());
  },
  onLift(e) {
    const i = Number(e.currentTarget.dataset.i);
    this.setData({ liftIdx: i, cur: this.data.s.e1rm[i] || null }, () => this.draw('c_e1'));
  },
  onDayTab(e) {
    const i = Number(e.currentTarget.dataset.i);
    this.setData({ dayIdx: i, curWt: this.data.s.weightTrend[i] || null }, () => this.draw('c_w'));
  },
  goMe() { wx.navigateTo({ url: '/pages/settings/settings' }); },

  drawAll() { ['c_e1', 'c_w', 'c_v', 'c_cardio', 'c_p', 'c_bw'].forEach((id) => this.draw(id)); },
  async draw(id) {
    const s = this.data.s;
    if (!s) return;
    if (id === 'c_e1' && !s.e1rm[this.data.liftIdx]) return;
    if (id === 'c_w' && !s.weightTrend[this.data.dayIdx]) return;
    if (id === 'c_v' && (!s.profile || s.profile.mode === 'cardio' || !s.volume.stacks.length)) return;
    if (id === 'c_cardio' && !s.cardio) return;
    if (id === 'c_bw' && s.bw.length < 2) return;
    const c = await getCtx(this, id); if (!c) return;
    const P = Chart.presets;
    if (id === 'c_e1') P.e1rm(c.ctx, c.w, c.h, s.e1rm[this.data.liftIdx], s.totalWeeks);
    if (id === 'c_w') P.weight(c.ctx, c.w, c.h, s.weightTrend[this.data.dayIdx], s.totalWeeks);
    if (id === 'c_v') P.volume(c.ctx, c.w, c.h, s.volume);
    if (id === 'c_cardio' && P.cardio) P.cardio(c.ctx, c.w, c.h, s.cardio);
    if (id === 'c_p') P.pie(c.ctx, c.w, c.h, s);
    if (id === 'c_bw') P.bw(c.ctx, c.w, c.h, s.bw);
  }
});
