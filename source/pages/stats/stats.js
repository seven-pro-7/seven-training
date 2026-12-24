const GZ = require('../../utils/engine.js');
const Character = require('../../utils/character.js');
const Radar = require('../../utils/radar-art.js');
const { recordThumbnail } = require('../../utils/mini-exercise-guide');
const Share = require('../../utils/share.js');
const { buildHonors } = require('../../utils/stats-goals');
const Goals = require('../../utils/goals.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const { getCtx, animateCanvas, cancelCanvasAnim } = require('../../utils/canvas.js');
const RADAR_ANIM = 'stats_radar';

Page(authGate.withGuestPrompts(['goMe', 'goPlan'], {
  data: {
    authSheet: authGate.defaultData(),
    ready: false, bootLoading: false, restoreError: '', hasPlan: false,
    programs: [], viewPid: '', viewPlanName: '', readOnly: false,
    profile: {}, lifetime: null, training: null, selectedAxis: null, sourcesOpen: false, radarHelp: false,
    characterOpen: false, planGuide: null, records: []
  },

  onLoad() {
    this._firstShow = true;
    this._hidden = true;
    this._drawSeq = 0;
    this._unsubCloud = cloud.subscribe((_st, evt) => {
      if (!evt) return;
      if (evt.dataChanged || this.data.bootLoading || this.data.restoreError || (!this.data.hasPlan && evt.reason === 'launch')) {
        this.refresh();
      }
    });
    this.refresh();
  },

  onShow() {
    this._hidden = false;
    if (this._firstShow) {
      this._firstShow = false;
      this.drawRadar();
    } else this.refresh();
  },

  onHide() {
    this._hidden = true;
    this.closeRadarHelp();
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

  onRetrySync() { return cloud.pullOnLaunch(); },

  showHonors() {
    wx.navigateTo({ url: '/pages/stats-goals/stats-goals?gtab=1' });
  },

  openGoals() {
    wx.navigateTo({ url: '/pages/stats-goals/stats-goals?gtab=0' });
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

  toggleRadarHelp() {
    this.setData({ radarHelp: !this.data.radarHelp });
  },

  closeRadarHelp() {
    if (this.data.radarHelp) this.setData({ radarHelp: false });
  },

  onAxis(e) {
    const id = e.currentTarget.dataset.id;
    const { training, selectedAxis } = this.data;
    const axis = training.axes.find(a => a.id === id);
    this.setData({
      selectedAxis: axis && (!selectedAxis || selectedAxis.id !== id) ? axis : null,
      sourcesOpen: false
    }, () => this.drawRadar(false));
  },

  toggleSources() {
    this.setData({ sourcesOpen: !this.data.sourcesOpen });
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

  async drawRadar(animate = true) {
    this.stopRadar();
    const seq = this._drawSeq;
    const { characterOpen, training, selectedAxis } = this.data;
    if (this._hidden || characterOpen || !training || !training.comparable) return;
    const c = await getCtx(this, 'c_radar');
    if (!c || seq !== this._drawSeq) return;
    const draw = p => Radar.draw(c.ctx, c.w, c.h, training.axes, p, selectedAxis && selectedAxis.id);
    if (animate) animateCanvas(c.node, draw, { key: RADAR_ANIM, duration: 950 });
    else draw(1);
  },

  openTrend(e) {
    const { tab } = e.currentTarget.dataset;
    const pid = encodeURIComponent(this.data.viewPid);
    if (tab === 'review') return wx.navigateTo({ url: `/pages/stats-review/stats-review?pid=${pid}` });
    const scope = tab === 'muscle' ? '&range=28' : tab === 'attendance' ? '' : `&pid=${pid}`;
    wx.navigateTo({ url: `/pages/trend-detail/trend-detail?tab=${tab}${scope}` });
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
      this.viewPid = null;
      const bootLoading = !!(cloud.isSignedIn() && cloud.isBootstrapping());
      this.setData({
        ready: true, bootLoading, restoreError: cloud.restoreError(),
        hasPlan: false, programs: [], profile, lifetime: null, training: null, selectedAxis: null, characterOpen: false, radarHelp: false,
        viewPid: '', viewPlanName: '', readOnly: false, planGuide: null, records: []
      });
      return;
    }
    const history = Goals.collectLifetime(rawDb);
    const facts = Character.buildLifetime(rawDb, 'all', history);
    const { training, ...lifetime } = Character.summary(facts, buildHonors(rawDb, history));
    const axes = training.comparable ? training.axes : training.axes.filter(a => a.value != null);
    const selected = this.data.selectedAxis && axes.find(a => a.id === this.data.selectedAxis.id);
    this.setData({
      ...this.planData(rawDb, history.replays),
      profile, lifetime, training: { ...training, axes },
      selectedAxis: selected || null,
      firstMonth: lifetime.firstDate.slice(0, 7).replace('-', '.'),
      primaryMetric: Character.primaryMetric(lifetime),
      characterOpen: !!(this.data.characterOpen && lifetime.sessions),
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
    const { sessions, recentSessions, overallRate, lastTrainingDate } = stats.kpi;
    let planGuide = null;
    if (sessions) {
      // 训练日位置跟随「今天」的排程；累计练次只计有效训练，不用计划总次数作分母。
      const round = !readOnly && GZ.roundInfo(viewDb, rp);
      planGuide = {
        position: readOnly ? `上次训练 ${lastTrainingDate.replace(/-/g, '.')}`
          : `${GZ.weekText(round.week, viewDb.params)} · 剩余 ${round.left.length} 个训练日`,
        sessions, recentSessions, rate: overallRate == null ? '—' : `${overallRate}%`
      };
    }
    const records = Character.bestRecords(stats).map(pr => ({
      ...pr, src: recordThumbnail(pr.name, GZ.libFindIn(viewDb, pr.name))
    }));

    return {
      ready: true,
      bootLoading: false,
      restoreError: '',
      hasPlan: true,
      programs, programIndex,
      viewPid: pid,
      viewPlanName: curProg ? curProg.name : '',
      readOnly,
      planGuide,
      records
    };
  }
}));
