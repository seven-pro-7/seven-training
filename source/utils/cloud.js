// 微信云开发数据与登录服务层：微信 OPENID 鉴权、5 集合增量 CRUD、云存储头像与弱网离线补传队列。
const cfg = require('../config/cloud.js');
const GZ = require('./engine.js');
const Share = require('./share.js');
const store = require('./store.js');

let initialized = false;
let cloudReady = false;
let loggedIn = false;
let syncing = false;
let inFlightPromise = null;
let pendingFlush = false;
let debounceTimer = null;
let lastBootstrapAt = 0;
const listeners = [];

function notify(evt) {
  const snap = statusSummary();
  listeners.slice().forEach((fn) => {
    try { fn(snap, evt || {}); } catch (e) {}
  });
}

function subscribe(fn) {
  if (typeof fn !== 'function') return function () {};
  if (listeners.indexOf(fn) < 0) listeners.push(fn);
  return function () {
    const idx = listeners.indexOf(fn);
    if (idx >= 0) listeners.splice(idx, 1);
  };
}

function classifyError(err) {
  const msg = String((err && (err.message || err.errMsg)) || err || '');
  const code = err && (err.code || err.errCode);
  if (code === 'NO_OPENID') {
    return { code: 'NO_OPENID', text: '未获取到微信身份，请在开发者工具配置真实小程序 AppID 后重试' };
  }
  if (code === 'COLLECTION_MISSING' || /collection.*not exist|COLLECTION_MISSING/i.test(msg)) {
    return {
      code: 'COLLECTION_MISSING',
      text: '云数据库集合待创建（users / training_programs / training_records / training_drafts / user_exercises）'
    };
  }
  if (/FunctionName.*not found|not found.*function|-501000|FUNCTION_NOT_FOUND|ResourceNotFound/i.test(msg)) {
    return { code: 'FUNCTION_MISSING', text: '云函数 ' + cfg.functionName + ' 尚未部署，请在微信开发者工具右键上传并部署' };
  }
  if (/env.*invalid|非法.*env|not associated|未关联/i.test(msg)) {
    return { code: 'ENV_INVALID', text: '当前 AppID 尚未绑定云开发环境 ' + cfg.envId };
  }
  if (/timeout|network|offline|fail.*request|ERR_CONNECTION|net::/i.test(msg)) {
    return { code: 'OFFLINE', text: '当前弱网或离线，改动已暂存本机队列，联网后自动写入云端' };
  }
  return { code: String(code || 'CLOUD_ERROR'), text: msg || '云端请求暂时不可用，已暂存本机队列' };
}

function formatAgo(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - Number(ts));
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  const d = new Date(Number(ts));
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function callApi(action, payload) {
  if (!initialized) init();
  if (!cloudReady) {
    return Promise.reject({ code: 'CLOUD_UNAVAILABLE', message: '微信云开发未就绪' });
  }
  return wx.cloud.callFunction({
    name: cfg.functionName,
    data: { action: action, payload: payload || {} }
  }).then((res) => {
    const body = res && res.result;
    if (!body || !body.ok) {
      throw body || { code: 'EMPTY_RESULT', message: '云函数未返回有效响应' };
    }
    return body;
  });
}

function applyBootstrap(body) {
  if (!body || !body.openid) return { dataChanged: false, switchedAccount: false };
  const switchedAccount = store.setSignedIn(body.openid);
  loggedIn = true;

  if (body.user) {
    store.saveUser(body.user);
    if (body.user.companionPrefs) {
      try { wx.setStorageSync('seven_companion_prefs', body.user.companionPrefs); } catch (e) {}
    }
  }

  let dataChanged = switchedAccount;
  if (body.db && typeof body.db === 'object') {
    const localBefore = store.load();
    const remoteNorm = GZ.normalize(body.db);
    if (JSON.stringify(remoteNorm) !== JSON.stringify(localBefore)) {
      store.save(remoteNorm, { fromCloud: true });
      dataChanged = true;
    }
  }

  const localOpen = store.loadOpenMeta();
  const remoteDraftAt = Number(body.draftSavedAt) || 0;
  if (remoteDraftAt > localOpen.savedAt || (switchedAccount && body.draft)) {
    store.saveOpen(body.draft || null, { fromCloud: true, savedAt: remoteDraftAt });
    dataChanged = true;
  } else if (switchedAccount && !body.draft) {
    store.saveOpen(null, { fromCloud: true, savedAt: remoteDraftAt });
  }

  return { dataChanged, switchedAccount };
}

function init() {
  if (initialized) return cloudReady;
  initialized = true;
  store.setSaveHook(() => {
    if (isSignedIn()) scheduleFlush();
  });

  if (!cfg.enabled || !cfg.envId) {
    cloudReady = false;
    return false;
  }
  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.init !== 'function') {
    cloudReady = false;
    store.saveCloudMeta({ state: 'unsupported', lastError: '基础库版本过低，暂不支持微信云开发', code: 'NO_WX_CLOUD' });
    return false;
  }
  try {
    wx.cloud.init({ env: cfg.envId, traceUser: true });
    cloudReady = true;
  } catch (err) {
    cloudReady = false;
    const info = classifyError(err);
    store.saveCloudMeta({ state: 'error', code: info.code, lastError: info.text });
    return false;
  }

  if (typeof wx.onNetworkStatusChange === 'function') {
    wx.onNetworkStatusChange((res) => {
      if (res && res.isConnected && isSignedIn()) {
        const ops = store.loadOps();
        const meta = store.loadCloudMeta();
        if (ops.length || meta.dirty || meta.code === 'OFFLINE') {
          syncNow({ reason: 'network' });
        }
      }
    });
  }
  return true;
}

function isSignedIn() {
  return store.isSignedIn();
}

function scheduleFlush() {
  if (!cloudReady || !isSignedIn()) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (isSignedIn()) syncNow({ reason: 'auto' });
  }, cfg.syncDebounceMs || 600);
}

function syncNow(opts) {
  opts = opts || {};
  if (!initialized) init();
  if (!cloudReady) {
    return Promise.resolve({ ok: false, status: statusSummary() });
  }
  if (store.isReadFailed()) {
    return Promise.resolve({ ok: false, reason: 'local_read_failed', status: statusSummary() });
  }
  if (syncing) {
    pendingFlush = true;
    const waitable = opts.reason === 'manual' || opts.reason === 'launch' || opts.reason === 'login' || opts.reason === 'flush' || opts.reason === 'profile';
    if (waitable && inFlightPromise) {
      return inFlightPromise.then(() => {
        pendingFlush = false;
        if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
        return syncNow(opts);
      });
    }
    return Promise.resolve({ ok: true, queued: true, status: statusSummary() });
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  syncing = true;
  store.saveCloudMeta({ state: 'syncing' });
  notify({ type: 'start', reason: opts.reason || 'manual' });

  const queuedOps = store.loadOps();
  const sentCount = queuedOps.length;
  const startSeq = store.getWriteSeq();

  const request = sentCount > 0
    ? callApi('sync.flushOps', { ops: queuedOps })
    : callApi('auth.login', {});

  const run = request.then((body) => {
    // 仅移除已提交成功的那批队列头部，保留同步期间本地新产生的增量操作
    if (sentCount > 0) {
      const latestQueue = store.loadOps();
      store.replaceOps(latestQueue.slice(sentCount));
    }
    const stillDirty = store.loadOps().length > 0 || store.getWriteSeq() !== startSeq;
    const applied = applyBootstrap(body);
    const now = Date.now();
    lastBootstrapAt = now;
    store.saveCloudMeta({
      state: 'synced',
      dirty: stillDirty,
      lastSyncAt: now,
      lastError: '',
      code: '',
      openid: body.openid || store.getAccountId() || ''
    });
    notify({ type: 'synced', dataChanged: applied.dataChanged, switchedAccount: applied.switchedAccount, reason: opts.reason || 'manual' });
    return { ok: true, openid: body.openid, user: body.user || null, dataChanged: applied.dataChanged, status: statusSummary() };
  }).catch((err) => {
    const info = classifyError(err);
    store.saveCloudMeta({
      state: info.code === 'OFFLINE' ? 'offline' : 'error',
      code: info.code,
      lastError: info.text
    });
    notify({ type: 'error', error: info, reason: opts.reason || 'manual' });
    return { ok: false, error: info, status: statusSummary() };
  }).finally(() => {
    syncing = false;
    inFlightPromise = null;
    if (pendingFlush || store.loadOps().length > 0) {
      pendingFlush = false;
      if (store.loadCloudMeta().code !== 'OFFLINE' && store.loadCloudMeta().code !== 'COLLECTION_MISSING' && store.loadCloudMeta().code !== 'FUNCTION_MISSING') {
        scheduleFlush();
      }
    }
  });

  inFlightPromise = run;
  return run;
}

function loginAndBootstrap() {
  return syncNow({ reason: 'launch' });
}

function flushPending() {
  return syncNow({ reason: 'flush' });
}

function pullOnLaunch() {
  if (!isSignedIn()) return Promise.resolve({ ok: true, skipped: true, signedIn: false });
  return loginAndBootstrap();
}

function pullOnShow() {
  if (!cloudReady || !isSignedIn()) return Promise.resolve({ ok: true, skipped: true, signedIn: false });
  const ops = store.loadOps();
  const meta = store.loadCloudMeta();
  const elapsed = Date.now() - lastBootstrapAt;
  if (ops.length || meta.dirty || !loggedIn || elapsed >= (cfg.pullCooldownMs || 10000)) {
    return syncNow({ reason: 'show' });
  }
  return Promise.resolve({ ok: true, skipped: true });
}

function signInWithWeChat(opts) {
  opts = opts || {};
  if (!initialized) init();
  const nickName = typeof opts.nickName === 'string' ? opts.nickName.trim().slice(0, 18) : '';
  const tempAvatarPath = typeof opts.tempAvatarPath === 'string' ? opts.tempAvatarPath.trim() : '';
  const skipProfile = !!opts.skipProfile;

  return syncNow({ reason: 'login' }).then((res) => {
    if (!res || !res.ok) return res;
    if (skipProfile || (!nickName && !tempAvatarPath)) {
      return Object.assign({}, res, { signedIn: true, user: getUser(), status: statusSummary() });
    }
    const uploadTask = (tempAvatarPath && !/^cloud:\/\//i.test(tempAvatarPath))
      ? uploadAvatar(tempAvatarPath)
      : Promise.resolve(tempAvatarPath);

    return uploadTask.then((fileID) => {
      const db = store.load();
      const curProfile = Share.profile(db.params && db.params.shareProfile);
      if (nickName) curProfile.name = nickName;
      if (fileID) curProfile.avatar = fileID;
      const clean = Share.profile(curProfile);
      db.params.shareProfile = clean;
      db.cfgAt = Date.now();
      store.save(db, { ops: [] });
      const patch = { cfgAt: db.cfgAt };
      if (nickName) patch.nickName = clean.name;
      if (fileID) patch.avatarFileId = clean.avatar;
      return updateProfile(patch).then((updRes) => {
        return {
          ok: true,
          openid: res.openid,
          signedIn: true,
          profileSaved: !!(updRes && updRes.ok),
          user: getUser(),
          status: statusSummary()
        };
      });
    }).catch((err) => {
      // 即使头像上传失败，微信 OPENID 登录本身仍已成功；回传提示便于界面轻提示
      const info = classifyError(err);
      return {
        ok: true,
        openid: res.openid,
        signedIn: true,
        profileWarning: info.text,
        user: getUser(),
        status: statusSummary()
      };
    });
  });
}

function logout() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingFlush = false;
  loggedIn = false;
  lastBootstrapAt = 0;
  store.clearSignedIn();
  notify({ type: 'logout', dataChanged: true, switchedAccount: true });
  return { ok: true, signedIn: false, status: statusSummary() };
}

function uploadAvatar(tempFilePath) {
  if (!initialized) init();
  if (!cloudReady || typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.uploadFile !== 'function') {
    return Promise.reject({ code: 'CLOUD_UNAVAILABLE', message: '微信云存储未就绪' });
  }
  const openid = store.getAccountId() || 'user';
  const extMatch = String(tempFilePath || '').match(/\.(png|jpg|jpeg|webp)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const cloudPath = (cfg.avatarDir || 'avatars') + '/' + openid + '/avatar_' + Date.now() + '.' + ext;
  return wx.cloud.uploadFile({
    cloudPath: cloudPath,
    filePath: tempFilePath
  }).then((res) => {
    if (!res || !res.fileID) throw { code: 'UPLOAD_FAILED', message: '头像上传云存储失败' };
    return res.fileID;
  });
}

function updateProfile(patch) {
  const curUser = store.loadUser() || {};
  const nextUser = Object.assign({}, curUser, patch || {});
  store.saveUser(nextUser);
  store.enqueueOps([{ action: 'user.updateProfile', payload: patch || {}, at: Date.now() }]);
  store.saveCloudMeta({ dirty: true, dirtyAt: Date.now() });
  return syncNow({ reason: 'profile' });
}

function clearRecords() {
  store.clearOps();
  return callApi('account.clearRecords', {}).then((res) => {
    const db = store.load();
    GZ.clearRecords(db);
    store.save(db, { fromCloud: true });
    store.saveOpen(null, { fromCloud: true, savedAt: Date.now() });
    store.saveCloudMeta({ state: 'synced', dirty: false, lastSyncAt: Date.now(), lastError: '', code: '' });
    notify({ type: 'synced', dataChanged: true, reason: 'clearRecords' });
    return { ok: true, clearedRecords: res.clearedRecords || 0 };
  }).catch((err) => {
    const info = classifyError(err);
    return { ok: false, error: info };
  });
}

function resetAccount(opts) {
  opts = opts || {};
  store.clearOps();
  return callApi('account.resetAll', { clearProfile: !!opts.clearProfile }).then((res) => {
    store.reset(false, { fromCloud: true });
    if (opts.clearProfile) {
      const u = store.loadUser();
      if (u) {
        u.nickName = '';
        u.avatarFileId = '';
        u.gender = '';
        u.handle = '';
        u.signature = '';
        u.showWeight = false;
        store.saveUser(u);
      }
    }
    store.saveCloudMeta({ state: 'synced', dirty: false, lastSyncAt: Date.now(), lastError: '', code: '' });
    notify({ type: 'synced', dataChanged: true, reason: 'resetAccount' });
    return { ok: true, clearedRecords: res.clearedRecords || 0, clearedPrograms: res.clearedPrograms || 0 };
  }).catch((err) => {
    const info = classifyError(err);
    return { ok: false, error: info };
  });
}

function getUser() {
  return store.loadUser() || {
    openid: store.getAccountId() || '',
    nickName: '',
    avatarFileId: '',
    gender: '',
    handle: '',
    signature: '',
    showWeight: false,
    companionPrefs: { enabled: true, haptic: true }
  };
}

function maskOpenid(openid) {
  if (!openid) return '';
  if (openid.length <= 10) return openid;
  return openid.slice(0, 4) + '…' + openid.slice(-6);
}

function statusSummary() {
  const signedInNow = isSignedIn();
  const meta = store.loadCloudMeta();
  const pendingCount = store.loadOps().length;
  const openid = signedInNow ? (meta.openid || store.getAccountId() || '') : '';
  const envId = cfg.envId || '';
  if (!cfg.enabled || !envId) {
    return { state: 'disabled', signedIn: signedInNow, label: '未启用云开发', detail: '数据暂存在本机', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (syncing || meta.state === 'syncing') {
    return { state: 'syncing', signedIn: signedInNow, label: '云端同步中…', detail: pendingCount ? ('正在写入 ' + pendingCount + ' 项变更') : '正在连接微信账号云端数据', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (!signedInNow) {
    return {
      state: 'logged_out',
      signedIn: false,
      label: '未登录微信账号',
      detail: '登录后自动同步云端计划、训练记录与战报名片',
      envId,
      openid: '',
      maskedOpenid: '',
      pendingCount: 0,
      dirty: false
    };
  }
  if (meta.code === 'FUNCTION_MISSING' || meta.code === 'COLLECTION_MISSING' || meta.code === 'ENV_INVALID' || meta.code === 'NO_OPENID') {
    return { state: 'setup', signedIn: true, label: '待完成云开发配置', detail: meta.lastError || '', code: meta.code, envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (meta.code === 'OFFLINE') {
    return {
      state: 'offline',
      signedIn: true,
      label: pendingCount ? ('离线 · 待上传 ' + pendingCount + ' 项') : '离线模式',
      detail: meta.lastError || '改动已暂存当前账号队列，联网后自动写入云端',
      envId,
      openid,
      maskedOpenid: maskOpenid(openid),
      pendingCount,
      dirty: pendingCount > 0,
      lastSyncAt: meta.lastSyncAt || 0
    };
  }
  if (meta.lastError) {
    return { state: 'error', signedIn: true, label: '云端连接异常', detail: meta.lastError, code: meta.code || '', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0, lastSyncAt: meta.lastSyncAt || 0 };
  }
  if (meta.lastSyncAt && openid) {
    return {
      state: 'synced',
      signedIn: true,
      label: pendingCount ? ('待上传 ' + pendingCount + ' 项 · 上次 ' + formatAgo(meta.lastSyncAt)) : ('微信已登录 · ' + formatAgo(meta.lastSyncAt)),
      detail: '云开发环境 ' + envId + ' · 账号 ' + maskOpenid(openid),
      envId,
      openid,
      maskedOpenid: maskOpenid(openid),
      pendingCount,
      dirty: pendingCount > 0,
      lastSyncAt: meta.lastSyncAt
    };
  }
  return {
    state: 'idle',
    signedIn: true,
    label: '正在连接微信云开发',
    detail: '环境 ' + envId + ' · 点击立即同步',
    envId,
    openid,
    maskedOpenid: maskOpenid(openid),
    pendingCount,
    dirty: pendingCount > 0
  };
}

module.exports = {
  init,
  isSignedIn,
  loginAndBootstrap,
  signInWithWeChat,
  logout,
  pullOnLaunch,
  pullOnShow,
  syncNow,
  flushPending,
  scheduleFlush,
  uploadAvatar,
  updateProfile,
  clearRecords,
  resetAccount,
  getUser,
  subscribe,
  statusSummary,
  config: cfg
};
