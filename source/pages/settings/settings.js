const GZ = require('../../utils/engine.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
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

Page({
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
    cloudStatus: cloud.statusSummary()
  },

  onLoad() {
    this._unsubCloud = cloud.subscribe((st, evt) => {
      if (evt && (evt.dataChanged || evt.switchedAccount)) this.refresh();
      else this.setData({ cloudStatus: st });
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

    const cloudUser = cloud.getUser();
    const rawProfile = Object.assign({}, P.shareProfile || {});
    if (!rawProfile.name && cloudUser.nickName) rawProfile.name = cloudUser.nickName;
    if (!rawProfile.avatar && cloudUser.avatarFileId) rawProfile.avatar = cloudUser.avatarFileId;
    const profile = Share.profile(rawProfile);
    const genderIdx = Math.max(0, GENDER_OPTS.findIndex((g) => g.key === (profile.gender || '')));

    this.setData({
      p: P,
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

  mutate(fn, tip) {
    const db = store.load();
    fn(db);
    store.save(db);
    this.refresh();
    if (tip !== false) wx.showToast({ title: tip || '已更新，已同步云端', icon: 'none' });
  },

  goPlans() { wx.switchTab({ url: '/pages/plan/plan' }); },

  onSyncNow() {
    cloud.syncNow({ reason: 'manual' }).then((res) => {
      this.refresh();
      if (res && res.ok) {
        wx.showToast({ title: res.dataChanged ? '已从云端更新最新数据' : '已与微信云端同步', icon: 'success' });
      } else {
        const msg = (res && res.error && res.error.text) || (res && res.status && res.status.detail) || '同步未完成';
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
    if (tip !== false) wx.showToast({ title: tip || '微信账号资料已保存', icon: 'none' });
    return req;
  },

  onProfile(e) {
    const k = e.currentTarget.dataset.k;
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp[k] = e.detail.value;
    return this.persistProfileToCloud(pp, '资料已保存到云端');
  },

  onProfileWeight(e) {
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.showWeight = !!e.detail.value;
    return this.persistProfileToCloud(pp, e.detail.value ? '卡片会显示已记录的当天体重' : '卡片不再公开体重');
  },

  onProfileGender(e) {
    const idx = Number(e.detail.value) || 0;
    const opt = GENDER_OPTS[idx] || GENDER_OPTS[0];
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.gender = opt.key;
    return this.persistProfileToCloud(pp, '资料已保存到云端');
  },

  // 微信原生头像选择 + 上传至微信云存储（avatars/<openid>/...）
  onChooseAvatar(e) {
    const tempUrl = e && e.detail && e.detail.avatarUrl;
    if (!tempUrl) return Promise.resolve();
    this.setData({ avatarUploading: true });
    return cloud.uploadAvatar(tempUrl).then((fileID) => {
      const db = store.load();
      const pp = Share.profile(db.params.shareProfile);
      pp.avatar = fileID;
      this.setData({ avatarUploading: false });
      return this.persistProfileToCloud(pp, '微信头像已上传至云存储');
    }).catch((err) => {
      this.setData({ avatarUploading: false });
      wx.showToast({ title: (err && err.message) || '头像上传失败，请检查云开发环境配置', icon: 'none' });
    });
  },

  onClearAvatar() {
    const db = store.load();
    const pp = Share.profile(db.params.shareProfile);
    pp.avatar = '';
    this.persistProfileToCloud(pp, '已清除头像');
  },

  onCompanionPref(e) {
    const k = e.currentTarget.dataset.k;
    const prefs = loadCompanionPrefs();
    prefs[k] = !!e.detail.value;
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
    let v = parseFloat(e.detail.value);
    if (isNaN(v) || v < 0) return this.refresh();
    if (e.currentTarget.dataset.pct) v = v / 100;
    this.mutate((db) => setPath(db.params, k, v));
    if (/^(oneRM\.|tmRatio$|rounding$|barWeight$)/.test(k || '')) syncOpenTargets(null, { allParams: true });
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
    const slot = this.data.days[di].slots[si];
    const name = slot.opts[Number(e.detail.value)];
    if (!name || name === slot.name) return;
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
    wx.showModal({
      title: '清空全部训练记录？',
      content: '将同步删除本机缓存与当前微信账号在云端的全部训练记录，计划与底座参数保留，无法恢复。',
      confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        cloud.clearRecords().then((res) => {
          this.refresh();
          if (res && res.ok) wx.showToast({ title: '已清空云端与本机记录', icon: 'none' });
          else wx.showToast({ title: (res && res.error && res.error.text) || '清空失败，请检查网络', icon: 'none' });
        });
      }
    });
  },

  restore() {
    wx.showModal({
      title: '重置当前账号为空白档案？',
      content: '将彻底清空本机与当前微信账号在云端的训练计划、历史记录、草稿与动作基线，回到未选计划状态，无法恢复。',
      confirmColor: '#C83E3B',
      success: (r) => {
        if (!r.confirm) return;
        cloud.resetAccount({ clearProfile: false }).then((res) => {
          this.refresh();
          if (res && res.ok) wx.showToast({ title: '已重置账号数据为空白档案', icon: 'none' });
          else wx.showToast({ title: (res && res.error && res.error.text) || '重置失败，请检查网络', icon: 'none' });
        });
      }
    });
  }
});
