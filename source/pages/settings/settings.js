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
  const ks = path.split('.'); let o = obj;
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
    p: null, hasPlan: false, planName: '', planCount: 0,
    profile: { name: '', handle: '', signature: '', avatar: '', gender: '', showWeight: false },
    genderLabels: GENDER_LABELS,
    genderIdx: 0,
    companionPrefs: { enabled: true, haptic: true },
    advancedOpen: false,
    lifts: [], steps: [], days: [], dIdx: 0,
    libNames: { main: [], assist: [], accessory: [], cardio: [] },
    libCount: 0, customCount: 0, liftNames: LIFT_NAMES,
    showImport: false, recordCount: 0, tmPct: 90, backupText: '', ruleNote: '',
    cloudStatus: cloud.statusSummary()
  },
  onLoad() {
    this._unsubCloud = cloud.subscribe((st, evt) => {
      if (evt && evt.dataChanged) this.refresh();
      else this.setData({ cloudStatus: st });
    });
  },
  onUnload() {
    if (this._unsubCloud) this._unsubCloud();
  },
  onShow() { this.refresh(); },

  refresh() {
    const db = store.load(), P = db.params, hasPlan = !!(db.days && db.days.length);
    const active = GZ.activeProgram(db);
    const programs = GZ.programList(db);
    const names = libNames(db);
    const rp = hasPlan ? GZ.replay(db) : { counts: {} };
    const curProg = hasPlan ? GZ.progressionOf(db).id : 'dual';
    const days = hasPlan ? db.days.map((d) => ({
      id: d.id, name: d.name,
      slots: d.slots.map((s) => {
        const wk = (rp.counts[d.id] || 0) + 1, ef = GZ.effectiveSlot(db, s, wk);
        const rk = GZ.slotRole(s);
        const roleList = names[rk] || [];
        const list = roleList.indexOf(ef.slot.name) < 0 ? [ef.slot.name].concat(roleList) : roleList;
        const eq = GZ.equipOf(ef.slot.name, ef.slot.equip), rec = GZ.recommendWeight(db, ef.slot.name, rk, { preferLast: false, slot: s });
        return {
          id: s.id, role: rk, badge: GZ.slotBadge(s, curProg), name: ef.slot.name, equip: eq, equipLabel: eq + (eq === '哑铃' ? '·单只' : eq === '负重' ? '·外加' : ''),
          recText: rec.text + (rec.unit === '自重' ? '' : ' ' + rec.unit), recNote: rec.note, recWeight: rec.weight,
          init: s.init, opts: list, optIdx: list.indexOf(ef.slot.name),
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
    const profile = Share.profile(P.shareProfile);
    const genderIdx = Math.max(0, GENDER_OPTS.findIndex((g) => g.key === (profile.gender || '')));
    this.setData({
      p: P, hasPlan, dIdx,
      planName: active ? active.name : '尚未选择计划',
      planCount: programs.length,
      profile,
      genderIdx,
      companionPrefs: loadCompanionPrefs(),
      isGz, isWave, showTM,
      mainLabel: GZ.roleLabel(curProg, 'main'),
      progName: pRules.name, progSummary: pRules.summary,
      ruleNote: isGz ? GZ.ruleModeNote(P) : '',
      days,
      libCount: GZ.libUnique(db).length,
      customCount: (db.customLib || []).length,
      recordCount: (db.records || []).length,
      tmPct: Math.round((P.tmRatio || 0.9) * 100),
      backupText: GZ.backupLabel(store.lastBackup()),
      baselineText: Object.keys(db.exerciseBaselines || {}).length ? Object.keys(db.exerciseBaselines).length + ' 个' : '练过自动记下',
      lifts: GZ.LIFT_ORDER.map((k) => ({ key: k, name: GZ.LIFTS[k], oneRM: P.oneRM && P.oneRM[k] != null ? P.oneRM[k] : '', tm: GZ.fmtW(GZ.tm(P, k)) })),
      steps: isGz && P.steps ? GZ.STEP_KEYS.map((s) => ({ key: s.key, label: s.label, note: s.note, v: P.steps[s.key] })) : [],
      cloudStatus: cloud.statusSummary()
    });
  },
  mutate(fn, tip) { const db = store.load(); fn(db); store.save(db); this.refresh(); if (tip !== false) wx.showToast({ title: tip || '已更新，数据已重算', icon: 'none' }); },

  goPlans() { wx.switchTab({ url: '/pages/plan/plan' }); },

  onSyncNow() {
    cloud.syncNow({ reason: 'manual' }).then((res) => {
      this.refresh();
      if (res && res.ok) {
        wx.showToast({ title: res.dataChanged ? '已同步并更新最新数据' : '云端已是最新', icon: 'success' });
      } else {
        const msg = (res && res.error && res.error.text) || (res && res.status && res.status.detail) || '同步未完成';
        wx.showToast({ title: msg, icon: 'none', duration: 2600 });
      }
    });
  },

  onProfile(e) {
    const k = e.currentTarget.dataset.k;
    this.mutate((db) => {
      const pp = Share.profile(db.params.shareProfile);
      pp[k] = e.detail.value;
      db.params.shareProfile = Share.profile(pp);
    }, '分享名片已保存');
  },
  onProfileWeight(e) {
    this.mutate((db) => {
      const pp = Share.profile(db.params.shareProfile);
      pp.showWeight = !!e.detail.value;
      db.params.shareProfile = Share.profile(pp);
    }, e.detail.value ? '卡片会显示已记录的当天体重' : '卡片不再公开体重');
  },
  onProfileGender(e) {
    const idx = Number(e.detail.value) || 0;
    const opt = GENDER_OPTS[idx] || GENDER_OPTS[0];
    this.mutate((db) => {
      const pp = Share.profile(db.params.shareProfile);
      pp.gender = opt.key;
      db.params.shareProfile = Share.profile(pp);
    }, '分享名片已保存');
  },
  onChooseAvatar() {
    if (!wx.chooseMedia) {
      wx.showToast({ title: '当前基础库不支持选图', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const f = res && res.tempFiles && res.tempFiles[0];
        if (!f || !f.tempFilePath) return;
        const readAsDataUri = (filePath) => {
          const fs = wx.getFileSystemManager && wx.getFileSystemManager();
          if (!fs) return;
          fs.readFile({
            filePath,
            encoding: 'base64',
            success: (r) => {
              const uri = 'data:image/jpeg;base64,' + r.data;
              if (uri.length >= 180000) {
                wx.showToast({ title: '图片偏大，请换一张小一点的头像', icon: 'none' });
                return;
              }
              this.mutate((db) => {
                const pp = Share.profile(db.params.shareProfile);
                pp.avatar = uri;
                db.params.shareProfile = Share.profile(pp);
              }, '头像已更新');
            }
          });
        };
        if (wx.compressImage) {
          wx.compressImage({
            src: f.tempFilePath,
            quality: 55,
            success: (c) => readAsDataUri(c.tempFilePath),
            fail: () => readAsDataUri(f.tempFilePath)
          });
        } else {
          readAsDataUri(f.tempFilePath);
        }
      }
    });
  },
  onClearAvatar() {
    this.mutate((db) => {
      const pp = Share.profile(db.params.shareProfile);
      pp.avatar = '';
      db.params.shareProfile = Share.profile(pp);
    }, '已清除头像');
  },
  onCompanionPref(e) {
    const k = e.currentTarget.dataset.k;
    const prefs = loadCompanionPrefs();
    prefs[k] = !!e.detail.value;
    saveCompanionPrefs(prefs);
    this.setData({ companionPrefs: prefs });
    wx.showToast({ title: '训练伙伴偏好已保存', icon: 'none' });
  },
  toggleAdvanced() {
    this.setData({ advancedOpen: !this.data.advancedOpen });
  },
  onParam(e) {
    const k = e.currentTarget.dataset.k; let v = parseFloat(e.detail.value);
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
    const si = Number(e.currentTarget.dataset.si), slot = this.data.days[di].slots[si];
    const name = slot.opts[Number(e.detail.value)];
    if (!name || name === slot.name) return;
    const dayId = this.data.days[di].id;
    const db = store.load(), r = GZ.swapSlot(db, dayId, slot.id, name, null);
    if (r && r.error) return wx.showToast({ title: r.error, icon: 'none' });
    store.save(db);
    syncOpenTargets([{ dayId, slotId: slot.id }], { swap: true });
    this.refresh();
    wx.showToast({ title: r && r.base ? '已更换为 ' + name : '第 ' + r.fromWeek + ' 周起改为 ' + name, icon: 'none' });
  },
  openLib() { wx.navigateTo({ url: '/pages/library/library?tab=lib' }); },
  openBaselines() { wx.navigateTo({ url: '/pages/library/library?tab=base' }); },
  onInitType(e) {
    const si = Number(e.currentTarget.dataset.si), v = e.currentTarget.dataset.v;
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
    const si = Number(e.currentTarget.dataset.si), view = this.data.days[di].slots[si];
    const db = store.load(), day = db.days[di], s = day.slots[si], rec = GZ.recommendWeight(db, view.name, GZ.slotRole(s), { preferLast: false, slot: s });
    const wk = (GZ.replay(db).counts[day.id] || 0) + 1, ef = GZ.effectiveSlot(db, s, wk);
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
    this.refresh(); wx.showToast({ title: '已采用推荐 ' + rec.text + (rec.unit === '自重' ? '' : ' ' + rec.unit), icon: 'none' });
  },

  exportData() {
    wx.setClipboardData({ data: JSON.stringify(store.load()), success: () => { store.markBackup(); this.refresh(); wx.showToast({ title: '已复制，粘贴到文件传输助手保存', icon: 'none' }); } });
  },
  toggleImport() { this.setData({ showImport: !this.data.showImport }); },
  onImportText(e) { this.importText = e.detail.value; },
  doImport() {
    try {
      const parsed = JSON.parse(this.importText || '');
      const next = store.replaceAll(parsed);
      if (!next) throw new Error('save failed');
      store.saveOpen(null);
      this.setData({ showImport: false });
      this.refresh();
      wx.showToast({ title: '导入成功，正在同步云端', icon: 'success' });
    } catch (err) { wx.showToast({ title: 'JSON 格式不正确', icon: 'none' }); }
  },
  clearRecords() {
    wx.showModal({
      title: '清空全部训练记录？', content: '参数与动作配置保留，记录无法恢复。建议先导出备份。', confirmColor: '#C83E3B',
      success: (r) => { if (r.confirm) this.mutate((db) => { GZ.clearRecords(db); }, '已清空'); }
    });
  },
  restore() {
    wx.showModal({
      title: '重置为空白档案？', content: '将清空本机及云端同步的训练计划与记录，回到未选计划状态。建议先导出备份。', confirmColor: '#C83E3B',
      success: (r) => { if (r.confirm) { store.reset(false); this.refresh(); wx.showToast({ title: '已重置为空白档案', icon: 'none' }); } }
    });
  }
});
