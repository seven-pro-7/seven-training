// 本地存储（wx.setStorageSync），离线优先；写盘后通知云同步层异步推送。
const GZ = require('./engine.js');
const KEY = 'training_db_v1';
const KEY_OLD = 'gzclp_db_v1';
const OPEN_KEY = 'training_open_v1';
const OPEN_AT_KEY = 'training_open_at_v1';
const CLOUD_META_KEY = 'training_cloud_meta_v1';
// 读存储抛错时不要把内存里的空档案写回去，否则一次失败的读取会清掉已有训练记录
let readFailed = false;
let saveHook = null;
let writeSeq = 0;

function setSaveHook(fn) {
  saveHook = typeof fn === 'function' ? fn : null;
}

function getWriteSeq() {
  return writeSeq;
}

function isReadFailed() {
  return readFailed;
}

function load() {
  let db = null;
  readFailed = false;
  try { db = wx.getStorageSync(KEY); } catch (e) { readFailed = true; db = null; }
  if (!db && !readFailed) {
    try { db = wx.getStorageSync(KEY_OLD); } catch (e) { db = null; }
    if (db) save(db, { silent: true });
  }
  if (!db) {
    // 读失败时只用空档案撑住界面，不写入；新用户默认走空白档案（与最新版 H5 一致，不再灌入旧示例记录）
    db = GZ.emptyProfile();
    if (!readFailed) {
      try { wx.setStorageSync(KEY, db); } catch (e) {}
    }
  }
  var prevDays = db.daysVersion;
  db = GZ.normalize(db);
  if (!readFailed && prevDays !== db.daysVersion) {
    try { wx.setStorageSync(KEY, db); } catch (e) {}
  }
  return db;
}

function save(db, opts) {
  opts = opts || {};
  if (readFailed) return false;
  const now = Date.now();
  if (!opts.fromCloud) {
    db.cfgAt = Math.max(Number(db.cfgAt) || 0, now);
  }
  try {
    wx.setStorageSync(KEY, db);
    if (!opts.fromCloud) {
      writeSeq += 1;
      saveCloudMeta({ dirty: true, dirtyAt: now });
      if (!opts.silent && saveHook) saveHook('db');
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

function reset(withSeed) {
  const cur = load();
  const fresh = withSeed ? GZ.defaults(true) : GZ.emptyProfile();
  const replaced = GZ.replaceDb(cur, fresh);
  readFailed = false;
  save(replaced);
  saveOpen(null);
  return replaced;
}

/** 还没点「完成训练」的填写。和训练记录分开存，不参与进阶回放 */
function loadOpen() {
  try { return wx.getStorageSync(OPEN_KEY) || null; } catch (e) { return null; }
}

function loadOpenMeta() {
  let draft = null;
  let savedAt = 0;
  try { draft = wx.getStorageSync(OPEN_KEY) || null; } catch (e) { draft = null; }
  try { savedAt = Number(wx.getStorageSync(OPEN_AT_KEY)) || 0; } catch (e) { savedAt = 0; }
  if (draft && draft.savedAt && Number(draft.savedAt) > savedAt) savedAt = Number(draft.savedAt);
  return { draft, savedAt };
}

function saveOpen(snap, opts) {
  opts = opts || {};
  const now = Number(opts.savedAt) || (snap && Number(snap.savedAt)) || Date.now();
  try {
    const valid = !!(snap && GZ.sessionTouched(snap));
    if (!valid) wx.removeStorageSync(OPEN_KEY);
    else wx.setStorageSync(OPEN_KEY, snap);
    wx.setStorageSync(OPEN_AT_KEY, now);
    if (!opts.fromCloud) {
      writeSeq += 1;
      saveCloudMeta({ dirty: true, dirtyAt: now });
      if (!opts.silent && saveHook) saveHook('draft');
    }
    return true;
  } catch (e) {
    return false;
  }
}

function loadCloudMeta() {
  try {
    const m = wx.getStorageSync(CLOUD_META_KEY);
    return (m && typeof m === 'object') ? m : {};
  } catch (e) {
    return {};
  }
}

function saveCloudMeta(patch) {
  const next = Object.assign({}, loadCloudMeta(), patch || {});
  try { wx.setStorageSync(CLOUD_META_KEY, next); } catch (e) {}
  return next;
}

const BK = 'training_last_backup';
const BK_OLD = 'gzclp_last_backup';
const SHARE_STYLE_KEY = 'training_share_style_v1';
const SHARE_THEME_KEY = 'training_share_theme_v1';
function lastBackup() {
  try {
    var v = wx.getStorageSync(BK);
    if (v) return v;
    return wx.getStorageSync(BK_OLD) || 0;
  } catch (e) { return 0; }
}
function markBackup() { wx.setStorageSync(BK, Date.now()); }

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
  load, save, replaceAll, reset, KEY, lastBackup, markBackup,
  loadOpen, loadOpenMeta, saveOpen, OPEN_KEY,
  loadCloudMeta, saveCloudMeta, setSaveHook, getWriteSeq, isReadFailed,
  SHARE_STYLE_KEY, loadShareStyle, saveShareStyle, SHARE_THEME_KEY, loadShareTheme, saveShareTheme
};
