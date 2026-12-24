// 按微信 OPENID 分区的本地离线缓存与增量操作队列；权威数据源为微信云开发 5 张规范化集合。
const GZ = require('./engine.js');

const ACTIVE_OPENID_KEY = 'training_openid_v2';
const AUTH_STATE_KEY = 'training_auth_state_v2';
const SHARE_STYLE_KEY = 'training_share_style_v1';
const SHARE_THEME_KEY = 'training_share_theme_v1';

let activeOpenid = '';
let signedIn = false;
let readFailed = false;
let saveHook = null;
let writeSeq = 0;
let opSeq = 0;
let lastKnownDb = null;

try {
  const authState = wx.getStorageSync(AUTH_STATE_KEY);
  const cachedId = wx.getStorageSync(ACTIVE_OPENID_KEY);
  if (authState && typeof authState === 'object' && typeof authState.signedIn === 'boolean') {
    signedIn = !!authState.signedIn;
    activeOpenid = signedIn ? String(authState.openid || cachedId || '').trim() : '';
  } else if (typeof cachedId === 'string' && cachedId) {
    // 兼容已升级前的老设备缓存：存在有效 openid 视为已登录
    activeOpenid = cachedId;
    signedIn = true;
  }
} catch (e) {}

function scope() {
  return (signedIn && activeOpenid) ? activeOpenid : 'anon';
}
function dbKey() { return 'training_db_v2_' + scope(); }
function openKey() { return 'training_open_v2_' + scope(); }
function openAtKey() { return 'training_open_at_v2_' + scope(); }
function opsKey() { return 'training_ops_v2_' + scope(); }
function userKey() { return 'training_user_v2_' + scope(); }
function metaKey() { return 'training_cloud_meta_v2_' + scope(); }

function bindAccount(openid) {
  const next = typeof openid === 'string' ? openid.trim() : '';
  const changed = next !== activeOpenid;
  activeOpenid = next;
  lastKnownDb = null;
  readFailed = false;
  try {
    if (next) wx.setStorageSync(ACTIVE_OPENID_KEY, next);
    else wx.removeStorageSync(ACTIVE_OPENID_KEY);
  } catch (e) {}
  return changed;
}

function isSignedIn() {
  return !!(signedIn && activeOpenid);
}

function getAuthState() {
  try {
    const raw = wx.getStorageSync(AUTH_STATE_KEY);
    if (raw && typeof raw === 'object') return raw;
  } catch (e) {}
  return { signedIn: isSignedIn(), openid: activeOpenid || '', loggedOutAt: 0 };
}

function setSignedIn(openid) {
  const next = typeof openid === 'string' ? openid.trim() : '';
  const wasSignedIn = signedIn;
  const idChanged = bindAccount(next);
  signedIn = !!next;
  try {
    wx.setStorageSync(AUTH_STATE_KEY, { signedIn: signedIn, openid: next, loggedOutAt: 0 });
  } catch (e) {}
  return idChanged || (wasSignedIn !== signedIn);
}

function clearSignedIn() {
  const changed = signedIn || !!activeOpenid;
  signedIn = false;
  bindAccount('');
  try {
    wx.setStorageSync(AUTH_STATE_KEY, { signedIn: false, openid: '', loggedOutAt: Date.now() });
    ['training_db_v2_anon', 'training_open_v2_anon', 'training_open_at_v2_anon', 'training_ops_v2_anon', 'training_user_v2_anon', 'training_cloud_meta_v2_anon'].forEach((k) => {
      try { wx.removeStorageSync(k); } catch (e) {}
    });
  } catch (e) {}
  lastKnownDb = null;
  readFailed = false;
  return changed;
}

function getAccountId() {
  return signedIn ? activeOpenid : '';
}

function setSaveHook(fn) {
  saveHook = typeof fn === 'function' ? fn : null;
}

function getWriteSeq() {
  return writeSeq;
}

function isReadFailed() {
  return readFailed;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function pickBaseParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  const keys = (GZ.BASE_KEYS || ['oneRM', 'bodyWeight', 'barWeight', 'plates', 'rounding', 'shareProfile']).concat(['oneRMProfile']);
  keys.forEach((k) => {
    if (params[k] !== undefined) out[k] = params[k];
  });
  return out;
}

function pickPlanParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  const baseSet = {};
  (GZ.BASE_KEYS || ['oneRM', 'bodyWeight', 'barWeight', 'plates', 'rounding', 'shareProfile']).concat(['oneRMProfile']).forEach((k) => { baseSet[k] = 1; });
  Object.keys(params).forEach((k) => {
    if (!baseSet[k]) out[k] = params[k];
  });
  return out;
}

function diffDbToOps(prev, next, now) {
  const ops = [];
  const p = prev || GZ.emptyProfile();
  const n = next || GZ.emptyProfile();

  // 1. 记录级增量 diff
  const prevRecs = Object.create(null);
  (p.records || []).forEach((r) => { if (r && r.id) prevRecs[r.id] = r; });
  const nextRecs = Object.create(null);
  (n.records || []).forEach((r) => {
    if (!r || !r.id) return;
    nextRecs[r.id] = r;
    const old = prevRecs[r.id];
    if (!old || JSON.stringify(old) !== JSON.stringify(r)) {
      ops.push({ action: 'record.save', payload: { record: clone(r), clearDraft: !old }, at: now });
    }
  });
  Object.keys(prevRecs).forEach((id) => {
    if (!nextRecs[id]) {
      ops.push({ action: 'record.delete', payload: { recordId: id, deletedAt: (n.tomb && n.tomb[id]) || now }, at: now });
    }
  });

  // 2. 计划级增量 diff
  const prevProgs = Object.create(null);
  (p.programs || []).forEach((pr) => { if (pr && pr.id) prevProgs[pr.id] = pr; });
  const changedProgs = [];
  (n.programs || []).forEach((pr) => {
    if (!pr || !pr.id) return;
    const old = prevProgs[pr.id];
    const activeTouched = pr.id === n.activeProgramId && (
      JSON.stringify(p.days || []) !== JSON.stringify(n.days || []) ||
      JSON.stringify(pickPlanParams(p.params)) !== JSON.stringify(pickPlanParams(n.params))
    );
    if (!old || JSON.stringify(old) !== JSON.stringify(pr) || activeTouched) {
      changedProgs.push(clone(pr));
    }
  });
  if (changedProgs.length || p.activeProgramId !== n.activeProgramId) {
    ops.push({
      action: 'program.upsert',
      payload: {
        programs: changedProgs,
        activeProgramId: n.activeProgramId || null,
        days: clone(n.days || []),
        activeParams: pickPlanParams(n.params),
        cfgAt: Number(n.cfgAt) || now,
        daysVersion: n.daysVersion || 1
      },
      at: now
    });
  }

  // 3. 个人自定义动作与基线 diff
  if (
    JSON.stringify(p.customLib || []) !== JSON.stringify(n.customLib || []) ||
    JSON.stringify(p.exerciseBaselines || {}) !== JSON.stringify(n.exerciseBaselines || {})
  ) {
    ops.push({
      action: 'exercise.save',
      payload: {
        customLib: clone(n.customLib || []),
        exerciseBaselines: clone(n.exerciseBaselines || {})
      },
      at: now
    });
  }

  // 4. 用户基础底座、目标与墓碑 diff
  const prevBase = pickBaseParams(p.params);
  const nextBase = pickBaseParams(n.params);
  if (
    JSON.stringify(prevBase) !== JSON.stringify(nextBase) ||
    JSON.stringify(p.goals || {}) !== JSON.stringify(n.goals || {}) ||
    JSON.stringify(p.tomb || {}) !== JSON.stringify(n.tomb || {})
  ) {
    ops.push({
      action: 'user.updateBaseParams',
      payload: {
        baseParams: clone(nextBase),
        goals: clone(n.goals || { pinned: [], periodOverrides: { week: null, month: null } }),
        activeProgramId: n.activeProgramId || null,
        daysVersion: n.daysVersion || 1,
        tomb: clone(n.tomb || {}),
        cfgAt: Number(n.cfgAt) || now
      },
      at: now
    });
  }

  return ops;
}

function load() {
  let db = null;
  readFailed = false;
  try { db = wx.getStorageSync(dbKey()); } catch (e) { readFailed = true; db = null; }
  if (!db) {
    db = GZ.emptyProfile();
    if (!readFailed) {
      try { wx.setStorageSync(dbKey(), db); } catch (e) {}
    }
  }
  const prevDays = db.daysVersion;
  db = GZ.normalize(db);
  if (!readFailed && prevDays !== db.daysVersion) {
    try { wx.setStorageSync(dbKey(), db); } catch (e) {}
  }
  if (!readFailed) lastKnownDb = clone(db);
  return db;
}

function save(db, opts) {
  opts = opts || {};
  if (readFailed) return false;
  const now = Date.now();
  const prev = lastKnownDb || (() => {
    try { return wx.getStorageSync(dbKey()) || GZ.emptyProfile(); } catch (e) { return GZ.emptyProfile(); }
  })();
  if (!opts.fromCloud) {
    db.cfgAt = Math.max(Number(db.cfgAt) || 0, now);
  }
  try {
    wx.setStorageSync(dbKey(), db);
    lastKnownDb = clone(db);
    if (!opts.fromCloud) {
      writeSeq += 1;
      const ops = opts.ops ? opts.ops : diffDbToOps(prev, db, now);
      if (ops.length) {
        enqueueOps(ops);
        saveCloudMeta({ dirty: true, dirtyAt: now });
        if (!opts.silent && saveHook) saveHook('ops', ops);
      }
    }
    return true;
  } catch (e) {
    return false;
  }
}

function replaceAll(newDb, opts) {
  const cur = load();
  const replaced = GZ.replaceDb(cur, newDb);
  return save(replaced, opts) ? replaced : null;
}

function reset(withSeed, opts) {
  opts = opts || {};
  const cur = load();
  const fresh = withSeed ? GZ.defaults(true) : GZ.emptyProfile();
  const replaced = GZ.replaceDb(cur, fresh);
  readFailed = false;
  save(replaced, Object.assign({ silent: true, ops: [] }, opts));
  saveOpen(null, { silent: true, fromCloud: true });
  return replaced;
}

function loadOpen() {
  try { return wx.getStorageSync(openKey()) || null; } catch (e) { return null; }
}

function loadOpenMeta() {
  let draft = null;
  let savedAt = 0;
  try { draft = wx.getStorageSync(openKey()) || null; } catch (e) { draft = null; }
  try { savedAt = Number(wx.getStorageSync(openAtKey())) || 0; } catch (e) { savedAt = 0; }
  if (draft && draft.savedAt && Number(draft.savedAt) > savedAt) savedAt = Number(draft.savedAt);
  return { draft, savedAt };
}

function saveOpen(snap, opts) {
  opts = opts || {};
  const now = Number(opts.savedAt) || (snap && Number(snap.savedAt)) || Date.now();
  try {
    const hadValid = !!loadOpen();
    const valid = !!(snap && GZ.sessionTouched(snap));
    if (!valid) wx.removeStorageSync(openKey());
    else wx.setStorageSync(openKey(), snap);
    if (!valid && !hadValid) return true;
    wx.setStorageSync(openAtKey(), now);
    if (!opts.fromCloud) {
      writeSeq += 1;
      const op = valid
        ? { action: 'draft.save', payload: { draft: clone(snap), savedAt: now }, at: now }
        : { action: 'draft.clear', payload: { savedAt: now }, at: now };
      enqueueOps([op]);
      saveCloudMeta({ dirty: true, dirtyAt: now });
      if (!opts.silent && saveHook) saveHook('draft', [op]);
    }
    return true;
  } catch (e) {
    return false;
  }
}

function loadOps() {
  try {
    const list = wx.getStorageSync(opsKey());
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function enqueueOps(newOps, opts) {
  opts = opts || {};
  const protectedIds = opts.protectedIds || null;
  if (!Array.isArray(newOps) || !newOps.length) return loadOps();
  const queue = loadOps();
  newOps.forEach((op) => {
    if (!op || !op.action) return;
    const stamped = Object.assign({}, op, {
      _opId: op._opId || (Date.now() + '_' + (++opSeq) + '_' + Math.random().toString(36).slice(2, 6))
    });
    // 对同类单例状态动作做尾部去重合并，但绝不删除正在同步发送中的在途操作
    if (stamped.action === 'draft.save' || stamped.action === 'draft.clear') {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (protectedIds && queue[i]._opId && protectedIds[queue[i]._opId]) continue;
        if (queue[i].action === 'draft.save' || queue[i].action === 'draft.clear') queue.splice(i, 1);
      }
    } else if (stamped.action === 'user.updateBaseParams' || stamped.action === 'user.updateProfile' || stamped.action === 'exercise.save') {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (protectedIds && queue[i]._opId && protectedIds[queue[i]._opId]) continue;
        if (queue[i].action !== stamped.action) continue;
        // 资料更新可能只含头像或伙伴偏好；保留未被新请求覆盖的性别等字段及原有同步顺序。
        if (stamped.action === 'user.updateProfile' &&
            Object.keys(queue[i].payload || {}).some(k => stamped.payload[k] === undefined)) continue;
        queue.splice(i, 1);
      }
    }
    queue.push(stamped);
  });
  try { wx.setStorageSync(opsKey(), queue); } catch (e) {}
  return queue;
}

function removeOpsByIds(idMap, fallbackCount) {
  const queue = loadOps();
  if (!queue.length) return [];
  const hasMap = idMap && typeof idMap === 'object' && Object.keys(idMap).length > 0;
  let next;
  if (hasMap) {
    next = queue.filter((op) => !(op && op._opId && idMap[op._opId]));
  } else {
    next = queue.slice(Math.max(0, Number(fallbackCount) || 0));
  }
  return replaceOps(next);
}

function replaceOps(ops) {
  const next = Array.isArray(ops) ? ops : [];
  try {
    if (next.length) wx.setStorageSync(opsKey(), next);
    else wx.removeStorageSync(opsKey());
  } catch (e) {}
  return next;
}

function clearOps() {
  return replaceOps([]);
}

function loadUser() {
  try {
    const u = wx.getStorageSync(userKey());
    return (u && typeof u === 'object') ? u : null;
  } catch (e) {
    return null;
  }
}

function saveUser(user) {
  try {
    if (user && typeof user === 'object') wx.setStorageSync(userKey(), user);
    else wx.removeStorageSync(userKey());
  } catch (e) {}
  return user || null;
}

function loadCloudMeta() {
  try {
    const m = wx.getStorageSync(metaKey());
    return (m && typeof m === 'object') ? m : {};
  } catch (e) {
    return {};
  }
}

function saveCloudMeta(patch) {
  const next = Object.assign({}, loadCloudMeta(), patch || {});
  try { wx.setStorageSync(metaKey(), next); } catch (e) {}
  return next;
}

function normShareStyle(s) {
  return (s === 'mosaic' || s === 'score' || s === 'monolith') ? s : 'monolith';
}
function loadShareStyle() {
  try { return normShareStyle(wx.getStorageSync(SHARE_STYLE_KEY)); }
  catch (e) { return 'monolith'; }
}
function saveShareStyle(style) {
  const clean = normShareStyle(style);
  try { wx.setStorageSync(SHARE_STYLE_KEY, clean); } catch (e) {}
  return clean;
}
function normShareTheme(t) {
  return t === 'light' ? 'light' : 'dark';
}
function loadShareTheme() {
  try { return normShareTheme(wx.getStorageSync(SHARE_THEME_KEY)); }
  catch (e) { return 'dark'; }
}
function saveShareTheme(theme) {
  const clean = normShareTheme(theme);
  try { wx.setStorageSync(SHARE_THEME_KEY, clean); } catch (e) {}
  return clean;
}

module.exports = {
  bindAccount,
  getAccountId,
  isSignedIn,
  getAuthState,
  setSignedIn,
  clearSignedIn,
  load,
  save,
  replaceAll,
  reset,
  loadOpen,
  loadOpenMeta,
  saveOpen,
  loadOps,
  enqueueOps,
  removeOpsByIds,
  replaceOps,
  clearOps,
  loadUser,
  saveUser,
  loadCloudMeta,
  saveCloudMeta,
  setSaveHook,
  getWriteSeq,
  isReadFailed,
  SHARE_STYLE_KEY,
  loadShareStyle,
  saveShareStyle,
  SHARE_THEME_KEY,
  loadShareTheme,
  saveShareTheme
};
