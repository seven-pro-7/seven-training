const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const authGate = require('../../utils/auth-gate.js');
const Share = require('../../utils/share.js');

function libNames(db) {
  const m = { main: [], assist: [], accessory: [], cardio: [] };
  GZ.libAll(db).forEach((x) => {
    const rk = GZ.normalizeRole ? GZ.normalizeRole(x.role, x.equip) : (x.role || 'accessory');
    if (!m[rk] || m[rk].indexOf(x.name) >= 0) return;
    m[rk].push(x.name);
  });
  return m;
}
const LIFT_NAMES = GZ.LIFT_ORDER.map((k) => GZ.LIFTS[k]);
const GENDER_OPTS = [
  { key: '', label: '未设置' },
  { key: 'male', label: '男' },
  { key: 'female', label: '女' },
  { key: 'undisclosed', label: '保密' }
];
const GENDER_LABELS = GENDER_OPTS.map((g) => g.label);
const COMP_PREF_KEY = 'seven_companion_prefs';

function loadCompanionPrefs() {
  try {
    const u = cloud.getUser();
    if (u && u.companionPrefs && typeof u.companionPrefs === 'object') {
      return { enabled: u.companionPrefs.enabled !== false, haptic: u.companionPrefs.haptic !== false };
    }
    const raw = wx.getStorageSync(COMP_PREF_KEY);
    if (raw && typeof raw === 'object') {
      return { enabled: raw.enabled !== false, haptic: raw.haptic !== false };
    }
  } catch (e) {}
  return { enabled: true, haptic: true };
}

function saveCompanionPrefs(prefs) {
  try { wx.setStorageSync(COMP_PREF_KEY, prefs); } catch (e) {}
}

function setPath(obj, path, val) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = val;
}

function syncOpenTargets(targets, opts) {
  opts = opts || {};
  const snap = store.loadOpen();
  if (!snap) return;
  let touched = false;
  function applyEntry(de, target) {
    if (!de || de.ex) return;
    if (opts.swap) {
      if (!(de.groups && de.groups.length)) {
        delete de.w;
        de.pending = null;
        touched = true;
      }
      return;
    }
    if (de.w != null) { delete de.w; touched = true; }
    if (de.pending) {
      if (target && target.weight != null) de.pending.weight = target.weight;
      else delete de.pending.weight;
      de.pending.weightTouched = false;
      touched = true;
    }
  }
  if (opts.allParams) {
    const sweep = (d) => {
      if (!d || typeof d !== 'object') return;
      Object.keys(d).forEach((k) => {
        const de = d[k];
        if (!de || de.ex || !de.pending || de.pending.weightTouched) return;
        delete de.pending.weight;
        touched = true;
      });
    };
    sweep(snap.draft);
    if (snap.drafts) Object.keys(snap.drafts).forEach((day) => sweep(snap.drafts[day]));
  } else if (targets && targets.length) {
    targets.forEach((target) => {
      if (snap.draft && snap.day === target.dayId && snap.draft[target.slotId]) applyEntry(snap.draft[target.slotId], target);
      if (snap.drafts && snap.drafts[target.dayId] && snap.drafts[target.dayId][target.slotId]) applyEntry(snap.drafts[target.dayId][target.slotId], target);
    });
  }
  if (touched) store.saveOpen(snap);
}

Page(authGate.withGuestPrompts(['goPlans', 'openLib', 'openBaselines'], {
  data: {
    p: null,
    hasPlan: false,
    planName: '',
    planCount: 0,
    profile: { name: '', handle: '', signature: '', avatar: '', gender: '', showWeight: false },
    genderLabels: GENDER_LABELS,
    genderIdx: 0,
    companionPrefs: { enabled: true, haptic: true },
    advancedOpen: false,
    avatarUploading: false,
    lifts: [],
    steps: [],
    days: [],
    dIdx: 0,
    libNames: { main: [], assist: [], accessory: [], cardio: [] },
    libCount: 0,
    customCount: 0,
    liftNames: LIFT_NAMES,
    recordCount: 0,
    tmPct: 90,
    ruleNote: '',
    signedIn: false,
    cloudStatus: cloud.statusSummary(),
    authSheet: authGate.defaultData()
  },

  onLoad() {
    this._unsubCloud = cloud.subscribe((st, evt) => {
      if (evt && evt.switchedAccount) this.setData({ avatarUploading: false });
      if (evt && (evt.dataChanged || evt.switchedAccount || evt.type === 'logout')) this.refresh();
      else this.setData({ cloudStatus: st, signedIn: cloud.isSignedIn() });
    });
  },

  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
  },

  onShow() { this.refresh(); },

  refresh() {
    const db = store.load();
    const P = db.params;
    const hasPlan = !!(db.days && db.days.length);
    const active = GZ.activeProgram(db);
    const programs = GZ.programList(db);
    const names = libNames(db);
    const rp = hasPlan ? GZ.replay(db) : { counts: {} };
    const curProg = hasPlan ? GZ.progressionOf(db).id : 'dual';
    const days = hasPlan ? db.days.map((d) => ({
      id: d.id,
      name: d.name,
      slots: d.slots.map((s) => {
        const wk = (rp.counts[d.id] || 0) + 1;
        const ef = GZ.effectiveSlot(db, s, wk);
        const rk = GZ.slotRole(s);
        const roleList = names[rk] || [];
        const list = roleList.indexOf(ef.slot.name) < 0 ? [ef.slot.name].concat(roleList) : roleList;
        const eq = GZ.equipOf(ef.slot.name, ef.slot.equip);
        const rec = GZ.recommendWeight(db, ef.slot.name, rk, { preferLast: false, slot: s });
        return {
          id: s.id,
          role: rk,
          badge: GZ.slotBadge(s, curProg),
          name: ef.slot.name,
          equip: eq,
          equipLabel: eq + (eq === '哑铃' ? '·单只' : eq === '负重' ? '·外加' : ''),
          recText: rec.text + (rec.unit === '自重' ? '' : ' ' + rec.unit),
          recNote: rec.note,
          recWeight: rec.weight,
          init: s.init,
          opts: list,
          optIdx: list.indexOf(ef.slot.name),
          changeText: ef.change && ef.change.name ? GZ.weekText(ef.change.fromWeek, P) + '起更换 · 原 ' + s.name : '',
          initW: GZ.fmtW(GZ.initWeight(s, P)),
          baseIdx: s.init.type === 'pct' ? GZ.LIFT_ORDER.indexOf(s.init.base) : 0,
          baseName: s.init.type === 'pct' ? GZ.LIFTS[s.init.base] : '',
          pctText: s.init.type === 'pct' ? Math.round(s.init.pct * 100) : '',
          stepText: ef.slot.scheme && ef.slot.scheme.weekly ? '每三练结算，达标后 +' + ef.slot.scheme.step + ' kg' :
            ef.slot.scheme && ef.slot.scheme.phatSpeed ? '力量日同动作重量的 65%' :
              eq === '有氧' ? '有氧 · 记分钟' : eq === '自重' ? '自重 · 达上限后改负重' : eq === '哑铃' ? GZ.dumbbellStepText(GZ.dumbbellFineInc(ef.slot.name, eq, GZ.incOf(ef.slot, P))) : ('步幅 +' + GZ.stepOf(ef.slot, P) + ' kg · 按 ' + GZ.incOf(ef.slot, P) + ' kg 档')
        };
      })
    })) : [];
    const dIdx = days.length ? Math.min(this.data.dIdx || 0, days.length - 1) : 0;
    const isGz = hasPlan && curProg === 'gzclp';
    const isWave = hasPlan && curProg === 'w531';
    const showTM = isGz || isWave;
    const pRules = hasPlan && GZ.progressionRules ? GZ.progressionRules(curProg, P.__rounds, active) : { name: curProg, summary: '' };

    const signedIn = cloud.isSignedIn();
    const cloudUser = signedIn ? cloud.getUser() : {};
    const rawProfile = Object.assign({}, P.shareProfile || {});
    if (signedIn && !rawProfile.name && cloudUser.nickName) rawProfile.name = cloudUser.nickName;
    if (signedIn && !rawProfile.avatar && cloudUser.avatarFileId) rawProfile.avatar = cloudUser.avatarFileId;
    const profile = Share.profile(rawProfile);
    const genderIdx = Math.max(0, GENDER_OPTS.findIndex((g) => g.key === (profile.gender || '')));

    this.setData({
      p: P,
      signedIn,
      hasPlan,
      dIdx,
      planName: active ? active.name : '尚未选择计划',
      planCount: programs.length,
      profile,
      genderIdx,
      companionPrefs: loadCompanionPrefs(),
      isGz,
      isWave,
      showTM,
      mainLabel: GZ.roleLabel(curProg, 'main'),
      progName: pRules.name,
      progSummary: pRules.summary,
      ruleNote: isGz ? GZ.ruleModeNote(P) : '',
      days,
      libCount: GZ.libUnique(db).length,
      customCount: (db.customLib || []).length,
      recordCount: (db.records || []).length,
      tmPct: Math.round((P.tmRatio || 0.9) * 100),
      baselineText: Object.keys(db.exerciseBaselines || {}).length ? Object.keys(db.exerciseBaselines).length + ' 个' : '练过自动记下',
      lifts: GZ.LIFT_ORDER.map((k) => ({ key: k, name: GZ.LIFTS[k], oneRM: P.oneRM && P.oneRM[k] != null ? P.oneRM[k] : '', tm: GZ.fmtW(GZ.tm(P, k)) })),
      steps: isGz && P.steps ? GZ.STEP_KEYS.map((s) => ({ key: s.key, label: s.label, note: s.note, v: P.steps[s.key] })) : [],
      cloudStatus: cloud.statusSummary()
    });
  },

  onAuthSuccess(e) { authGate.handleSuccess(this, e && e.detail); },
  onAuthClose(e) { authGate.handleClose(this, e && e.detail); },

  onOpenLogin() {
    authGate.openSheet(this, {
      title: '微信登录并同步训练记录',
      reason: '登录后自动保存训练计划和记录，换设备也能接着练。'
    });
  },

  mutate(fn, tip, afterSave) {
    if (!authGate.requireLogin(this, () => this.mutate(fn, tip, afterSave), {
      title: '修改训练参数前，请先微信登录',
      reason: '登录后你的参数调整会自动保存，换设备也能无缝续练'
    })) {
      this.refresh();
      return;
    }
    const db = store.load();
    fn(db);
    const saved = store.save(db);
    this.refresh();
    if (!saved) return wx.showToast({ title: '未能保存，请重试', icon: 'none' });
    if (afterSave) afterSave();
    if (tip !== false) wx.showToast({ title: tip || '已保存', icon: 'none' });
  },

  goPlans() { wx.switchTab({ url: '/pages/plan/plan' }); },

  onSyncNow() {
    if (!cloud.isSignedIn()) {
      this.onOpenLogin();
      return;
    }
    cloud.syncNow({ reason: 'manual' }).then((res) => {
      if (res.cancelled) return;
      this.refresh();
      if (res && res.ok) {
        wx.showToast({ title: res.dataChanged ? '已更新最新数据' : '已是最新数据', icon: 'success' });
      } else {
        const msg = (res && res.error && res.error.text) || (res && res.status && res.status.detail) || '同步暂未完成';
        wx.showToast({ title: msg, icon: 'none', duration: 2600 });
      }
    });
  },

  persistProfileToCloud(pp, tip) {
    const clean = Share.profile(pp);
    const db = store.load();
    db.params.shareProfile = clean;
    store.save(db, { ops: [] });
    const req = cloud.updateProfile({
      nickName: clean.name,
      avatarFileId: clean.avatar,
      gender: clean.gender,
      handle: clean.handle,
      signature: clean.signature,
      showWeight: clean.showWeight,
      companionPrefs: loadCompanionPrefs(),
      cfgAt: db.cfgAt
    });
    this.refresh();
    if (tip !== false) wx.showToast({ title: tip || '资料已保存', icon: 'none' });
    return req;
  },

  onProfile(e) {
    const k = e.currentTarget.dataset.k;
    const val = e.detail.value;
    if (!authGate.requireLogin(this, () => this.onProfile({ currentTarget: { dataset: { k } }, detail: { value: val } }), {
      title: '编辑个人资料前，请先微信登录',
      reason: '登录后可保存你的昵称、签名与分享名片设置'
    })) {
      this.refresh();
      return Promise.resolve();
    }
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp[k] = val;
    return this.persistProfileToCloud(pp, '资料已保存');
  },

  onProfileWeight(e) {
    const val = !!e.detail.value;
    if (!authGate.requireLogin(this, () => this.onProfileWeight({ detail: { value: val } }), {
      title: '修改名片偏好前，请先微信登录',
      reason: '登录后即可保存你的分享名片设置'
    })) {
      this.refresh();
      return Promise.resolve();
    }
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.showWeight = val;
    return this.persistProfileToCloud(pp, val ? '卡片会显示已记录的当天体重' : '卡片不再公开体重');
  },

  onProfileGender(e) {
    const idx = Number(e.detail.value) || 0;
    if (!authGate.requireLogin(this, () => this.onProfileGender({ detail: { value: idx } }), {
      title: '修改个人资料前，请先微信登录',
      reason: '登录后即可保存你的个人资料'
    })) {
      this.refresh();
      return Promise.resolve();
    }
    const opt = GENDER_OPTS[idx] || GENDER_OPTS[0];
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.gender = opt.key;
    return this.persistProfileToCloud(pp, '资料已保存');
  },

  onChooseAvatar(e) {
    const tempUrl = e && e.detail && e.detail.avatarUrl;
    if (!tempUrl) return Promise.resolve();
    if (!authGate.requireLogin(this, () => this.onChooseAvatar({ detail: { avatarUrl: tempUrl } }), {
      title: '设置头像前，请先微信登录',
      reason: '登录后即可设置并保存你的微信头像'
    })) return Promise.resolve();
    const version = cloud.getSessionVersion();
    const account = store.getAccountId();
    const current = () => version === cloud.getSessionVersion() && account === store.getAccountId();
    this.setData({ avatarUploading: true });
    return cloud.uploadAvatar(tempUrl).then((fileID) => {
      if (!current()) return;
      const db = store.load();
      const pp = Share.profile(db.params.shareProfile);
      pp.avatar = fileID;
      this.setData({ avatarUploading: false });
      return this.persistProfileToCloud(pp, '头像已更新');
    }).catch((err) => {
      if (!current()) return;
      this.setData({ avatarUploading: false });
      wx.showToast({ title: (err && err.message && !/errCode|bucket|http/i.test(err.message)) ? err.message : '头像更新失败，请稍后重试', icon: 'none' });
    });
  },

  onClearAvatar() {
    if (!authGate.requireLogin(this, () => this.onClearAvatar(), {
      title: '修改头像前，请先微信登录',
      reason: '登录后可管理你的头像设置'
    })) return;
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.avatar = '';
    this.persistProfileToCloud(pp, '已清除头像');
  },

  onCompanionPref(e) {
    const k = e.currentTarget.dataset.k;
    const val = !!e.detail.value;
    if (!authGate.requireLogin(this, () => this.onCompanionPref({ currentTarget: { dataset: { k } }, detail: { value: val } }), {
      title: '修改伙伴偏好前，请先微信登录',
      reason: '登录后你的训练伙伴偏好会自动保存'
    })) {
      this.refresh();
      return;
    }
    const prefs = loadCompanionPrefs();
    prefs[k] = val;
    saveCompanionPrefs(prefs);
    this.setData({ companionPrefs: prefs });
    cloud.updateProfile({ companionPrefs: prefs });
    wx.showToast({ title: '训练伙伴偏好已保存', icon: 'none' });
  },

  toggleAdvanced() {
    this.setData({ advancedOpen: !this.data.advancedOpen });
  },

  onParam(e) {
    const k = e.currentTarget.dataset.k;
    if (k === 'heightCm') {
      const raw = String(e.detail.value == null ? '' : e.detail.value).trim();
      const cm = Number(raw);
      if (raw && (!/^\d+(\.\d*)?$/.test(raw) || cm < 50 || cm > 260)) {
        this.refresh();
        return wx.showToast({ title: '请输入 50–260 cm 的身高', icon: 'none' });
      }
      const height = raw ? Math.round(cm * 10) / 10 : null;
      if (height === this.data.p.heightCm) return;
      return this.mutate((db) => { db.params.heightCm = height; });
    }
    let v = parseFloat(e.detail.value);
    if (isNaN(v) || v < 0) return this.refresh();
    // 输入框失焦不等于用户编辑。先和屏幕原值比较，不能把游客默认值带到老账号。
    const shown = e.currentTarget.dataset.pct ? this.data.tmPct
      : k.split('.').reduce((obj, key) => obj && obj[key], this.data.p);
    if (shown != null && shown !== '' && Number(shown) === v) return;
    if (e.currentTarget.dataset.pct) v = v / 100;
    this.mutate((db) => setPath(db.params, k, v), undefined, () => {
      if (/^(oneRM\.|tmRatio$|rounding$|barWeight$)/.test(k)) syncOpenTargets(null, { allParams: true });
    });
  },

  onDeload(e) { this.mutate((db) => { db.params.deloadEnabled = e.detail.value; }); },
  onAdaptive(e) { this.mutate((db) => { db.params.adaptive = e.detail.value; }, e.detail.value ? '已开启：按末组次数自适应加重' : '已关闭：固定步幅加重'); },
  onDayTab(e) { this.setData({ dIdx: Number(e.currentTarget.dataset.i) }); },

  slotMut(si, fn, tip) {
    const di = this.data.dIdx;
    let target = null;
    this.mutate((db) => {
      const day = db.days[di];
      if (!day || !day.slots[si]) return;
      const s = day.slots[si];
      target = { dayId: day.id, slotId: s.id };
      fn(s, db);
    }, tip);
    if (target) syncOpenTargets([target]);
  },

  onEx(e) {
    const di = this.data.dIdx;
    if (!this.data.days[di]) return;
    const si = Number(e.currentTarget.dataset.si);
    const valIdx = Number(e.detail.value);
    const slot = this.data.days[di].slots[si];
    const name = slot.opts[valIdx];
    if (!name || name === slot.name) return;
    if (!authGate.requireLogin(this, () => this.onEx({ currentTarget: { dataset: { si } }, detail: { value: valIdx } }), {
      title: '修改动作编排前，请先微信登录',
      reason: '登录微信后即可同步保存你的训练日动作调整'
    })) {
      this.refresh();
      return;
    }
    const dayId = this.data.days[di].id;
    const db = store.load();
    const r = GZ.swapSlot(db, dayId, slot.id, name, null);
    if (r && r.error) return wx.showToast({ title: r.error, icon: 'none' });
    store.save(db);
    syncOpenTargets([{ dayId, slotId: slot.id }], { swap: true });
    this.refresh();
    wx.showToast({ title: r && r.base ? '已更换为 ' + name : '第 ' + r.fromWeek + ' 周起改为 ' + name, icon: 'none' });
  },

  openLib() { wx.navigateTo({ url: '/pages/library/library?tab=lib' }); },
  openBaselines() { wx.navigateTo({ url: '/pages/library/library?tab=base' }); },

  onInitType(e) {
    const si = Number(e.currentTarget.dataset.si);
    const v = e.currentTarget.dataset.v;
    this.slotMut(si, (s, db) => {
      if (s.init.type === v) return;
      const w = GZ.initWeight(s, db.params);
      s.init = v === 'fixed' ? { type: 'fixed', value: w } : { type: 'pct', base: s.lift || 'bench', pct: 0.5 };
    });
  },

  onBase(e) { const si = Number(e.currentTarget.dataset.si); this.slotMut(si, (s) => { s.init.base = GZ.LIFT_ORDER[Number(e.detail.value)]; }); },
  onPct(e) { const v = parseFloat(e.detail.value); if (isNaN(v)) return; this.slotMut(Number(e.currentTarget.dataset.si), (s) => { s.init.pct = v / 100; }); },
  onFixed(e) { const v = parseFloat(e.detail.value); if (isNaN(v)) return; this.slotMut(Number(e.currentTarget.dataset.si), (s) => { s.init.value = v; }); },

  onApplyRec(e) {
    const di = this.data.dIdx;
    if (!this.data.days[di]) return;
    const si = Number(e.currentTarget.dataset.si);
    if (!authGate.requireLogin(this, () => this.onApplyRec({ currentTarget: { dataset: { si } } }), {
      title: '采用推荐重量前，请先微信登录',
      reason: '登录后即可保存动作重量调整'
    })) return;
    const view = this.data.days[di].slots[si];
    const db = store.load();
    const day = db.days[di];
    const s = day.slots[si];
    const rec = GZ.recommendWeight(db, view.name, GZ.slotRole(s), { preferLast: false, slot: s });
    const wk = (GZ.replay(db).counts[day.id] || 0) + 1;
    const ef = GZ.effectiveSlot(db, s, wk);
    let synced = [];
    if (ef.change) {
      GZ.swapSlot(db, day.id, s.id, view.name, rec.weight);
    } else if (wk > 1) {
      const rr = GZ.adjustSlot(db, day.id, s.id, rec.weight);
      if (rr && rr.synced) synced = rr.synced;
    } else {
      s.init = { type: 'fixed', value: rec.weight };
    }
    store.save(db);
    syncOpenTargets([{ dayId: day.id, slotId: s.id, weight: rec.weight }].concat(synced));
    this.refresh();
    wx.showToast({ title: '已采用推荐 ' + rec.text + (rec.unit === '自重' ? '' : ' ' + rec.unit), icon: 'none' });
  },

  clearRecords() {
    if (!authGate.requireLogin(this, () => this.clearRecords(), {
      title: '管理训练记录前，请先微信登录',
      reason: '登录后可管理你的历史训练记录'
    })) return;
    wx.showModal({
      title: '清空全部训练记录？',
      content: '将清空你的全部历史训练记录，当前训练计划与基础数据会保留，操作无法恢复。',
      confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        cloud.clearRecords().then((res) => {
          if (res.cancelled) return;
          this.refresh();
          if (res && res.ok) wx.showToast({ title: '已清空训练记录', icon: 'none' });
          else wx.showToast({ title: (res && res.error && res.error.text) || '操作失败，请检查网络', icon: 'none' });
        });
      }
    });
  },

  restore() {
    if (!authGate.requireLogin(this, () => this.restore(), {
      title: '重置训练数据前，请先微信登录',
      reason: '登录后可重置你的训练计划与记录'
    })) return;
    wx.showModal({
      title: '重置全部训练数据？',
      content: '将清空你的全部训练计划、历史记录与动作基线，回到初始状态，操作无法恢复。',
      confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        cloud.resetAccount({ clearProfile: false }).then((res) => {
          if (res.cancelled) return;
          this.refresh();
          if (res && res.ok) wx.showToast({ title: '已重置训练数据', icon: 'none' });
          else wx.showToast({ title: (res && res.error && res.error.text) || '操作失败，请检查网络', icon: 'none' });
        });
      }
    });
  },

  onLogout() {
    if (!cloud.isSignedIn()) return;
    const pending = store.loadOps().length;
    wx.showModal({
      title: '退出登录？',
      content: (pending ? `还有 ${pending} 项改动未确认同步。退出后会保留在本机，用同一微信账号登录后继续同步。`
        : '下次用同一微信账号登录，即可恢复已同步的计划和记录。')
        + (this.data.avatarUploading ? '正在上传的头像可能不会保存。' : ''),
      confirmText: '退出登录',
      confirmColor: '#141414',
      success: (r) => {
        if (!r.confirm) return;
        cloud.logout();
        this.refresh();
        wx.showToast({ title: '已退出登录', icon: 'none' });
      }
    });
  }
}));
