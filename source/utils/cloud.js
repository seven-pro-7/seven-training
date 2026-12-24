// 微信云开发数据与登录服务层：微信 OPENID 鉴权、5 集合增量 CRUD、云存储头像与弱网离线补传队列。
const cfg = require('../config/cloud.js');
const GZ = require('./engine.js');
const Share = require('./share.js');
const store = require('./store.js');

let initialized = false;
let cloudReady = false;
let loggedIn = false;
let syncing = false;
let launchBootstrapping = false;
let sessionSynced = false;
let inFlightPromise = null;
let pendingFlush = false;
let debounceTimer = null;
let lastBootstrapAt = 0;
// 退出时递增，即使马上重新登录同一账号，旧会话的回调也不能再提交。
let sessionVersion = 0;
function getSessionVersion() { return sessionVersion; }
function cancelled() { return { ok: false, cancelled: true }; }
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
    return { code: 'NO_OPENID', text: '暂无法获取微信身份，请重新进入小程序再试' };
  }
  if (code === 'COLLECTION_MISSING' || /collection.*not exist|COLLECTION_MISSING/i.test(msg)) {
    return { code: 'COLLECTION_MISSING', text: '服务正在准备中，请稍后再试' };
  }
  if (/FunctionName.*not found|not found.*function|-501000|FUNCTION_NOT_FOUND|ResourceNotFound/i.test(msg) && !/STORAGE_BUCKET_NOT_FOUND|Storage bucket not found/i.test(msg)) {
    return { code: 'FUNCTION_MISSING', text: '服务暂时不可用，请稍后再试' };
  }
  if (/STORAGE_BUCKET_NOT_FOUND|Storage bucket not found/i.test(msg)) {
    return { code: 'STORAGE_UNAVAILABLE', text: '头像保存遇到一点问题，请稍后重试' };
  }
  if (/env.*invalid|非法.*env|not associated|未关联/i.test(msg)) {
    return { code: 'ENV_INVALID', text: '服务暂时不可用，请稍后再试' };
  }
  if (/timeout|network|offline|fail.*request|ERR_CONNECTION|net::/i.test(msg)) {
    return { code: 'OFFLINE', text: '当前网络较弱，改动已暂存本机，联网后会自动同步' };
  }
  return { code: String(code || 'CLOUD_ERROR'), text: '同步暂时不可用，改动已暂存本机' };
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
    return Promise.reject({ code: 'CLOUD_UNAVAILABLE', message: '服务暂未就绪，请稍后再试' });
  }
  return wx.cloud.callFunction({
    name: cfg.functionName,
    data: { action: action, payload: payload || {} }
  }).then((res) => {
    const body = res && res.result;
    if (!body || !body.ok) {
      throw body || { code: 'EMPTY_RESULT', message: '服务暂时无响应，请稍后重试' };
    }
    return body;
  });
}

function applyBootstrap(body) {
  if (!body || !body.openid) return { dataChanged: false, switchedAccount: false };
  const switchedAccount = store.setSignedIn(body.openid);
  loggedIn = true;

  // 登录请求发自游客分区。绑定账号后才能看到上次离线留下的队列；
  // 先展示本机最新档案，补传成功后再接收云端快照（包括草稿和资料）。
  if (switchedAccount && store.loadOps().length) {
    if (!store.loadUser() && body.user) store.saveUser(body.user);
    return { dataChanged: true, switchedAccount, pendingLocal: true };
  }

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
    store.saveCloudMeta({ state: 'unsupported', lastError: '当前微信版本过低，请更新微信后使用', code: 'NO_WX_CLOUD' });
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

function isBootstrapping() {
  return !!(isSignedIn() && (launchBootstrapping || (syncing && !lastBootstrapAt)));
}

function hasSyncedInSession() {
  return !!(sessionSynced || lastBootstrapAt > 0);
}

// 仅在没有可展示的本地计划时调用。恢复失败不代表这是新账号。
function restoreError() {
  if (!isSignedIn() || isBootstrapping()) return '';
  if (store.isReadFailed()) return '本机记录暂时无法读取，请重新打开小程序。';
  if (!cloudReady) return '同步服务暂不可用，请稍后重试。';
  const status = statusSummary();
  if (status.state === 'offline') return '请检查网络连接后重试。';
  return status.state === 'error' || status.state === 'setup' ? '同步暂未完成，请稍后重试。' : '';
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
  const version = sessionVersion;
  if (!isSignedIn() && opts.reason !== 'login') return Promise.resolve(cancelled());
  if (!initialized) init();
  if (!cloudReady) {
    if (opts.reason === 'launch') launchBootstrapping = false;
    return Promise.resolve({ ok: false, status: statusSummary() });
  }
  if (store.isReadFailed()) {
    if (opts.reason === 'launch') launchBootstrapping = false;
    return Promise.resolve({ ok: false, reason: 'local_read_failed', status: statusSummary() });
  }
  if (syncing || inFlightPromise) {
    pendingFlush = true;
    const waitable = opts.reason === 'manual' || opts.reason === 'launch' || opts.reason === 'login' || opts.reason === 'flush' || opts.reason === 'profile';
    if (waitable && inFlightPromise) {
      return inFlightPromise.then(() => {
        if (version !== sessionVersion) return cancelled();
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
  if (opts.reason === 'launch') launchBootstrapping = true;
  store.saveCloudMeta({ state: 'syncing' });
  notify({ type: 'start', reason: opts.reason || 'manual' });

  // 确认身份前只取账号信息，不把匿名缓存作为该账号的改动发送。
  const fromGuest = !isSignedIn();
  const rawQueuedOps = fromGuest ? [] : store.loadOps();
  let needStamp = false;
  const sentIdMap = Object.create(null);
  const queuedOps = rawQueuedOps.map((op, idx) => {
    if (!op) return op;
    if (!op._opId) {
      needStamp = true;
      op = Object.assign({}, op, { _opId: 'legacy_' + Date.now() + '_' + idx });
    }
    sentIdMap[op._opId] = true;
    return op;
  });
  if (needStamp && queuedOps.length) store.replaceOps(queuedOps);
  const sentCount = queuedOps.length;
  const startSeq = store.getWriteSeq();

  const request = sentCount > 0
    ? callApi('sync.flushOps', { ops: queuedOps })
    : callApi('auth.login', {});

  const run = request.then((body) => {
    if (version !== sessionVersion) return cancelled();
    if (!body.openid) throw { code: 'NO_OPENID' };
    // 按精确 _opId 移除已提交成功的那批操作，绝不用下标截断以免误删并发入队的 record.save / draft.save
    if (sentCount > 0) {
      store.removeOpsByIds(sentIdMap, sentCount);
    }
    let stillDirty = !fromGuest && (store.loadOps().length > 0 || store.getWriteSeq() !== startSeq);
    let applied = { dataChanged: false, switchedAccount: false };
    if (stillDirty) {
      // 同步请求在途期间本地产生了新写入（例如刚记新一组或刚完成训练）：
      // 严禁用请求发出前的旧云端快照回滚覆盖本地数据，仅更新账号信息，并在 finally 里立即续推新增量。
      applied.switchedAccount = store.setSignedIn(body.openid);
      loggedIn = true;
      if (body.user && !store.loadOps().some(op => op.action === 'user.updateProfile')) store.saveUser(body.user);
    } else {
      applied = applyBootstrap(body);
      stillDirty = !!applied.pendingLocal;
    }
    const now = Date.now();
    lastBootstrapAt = now;
    sessionSynced = true;
    if (opts.reason === 'launch') launchBootstrapping = false;
    store.saveCloudMeta({
      state: 'synced',
      dirty: stillDirty,
      lastSyncAt: now,
      lastError: '',
      code: '',
      openid: body.openid || store.getAccountId() || ''
    });
    // 订阅者收到完成事件时会立即读取状态，不应再看到“正在恢复”。
    syncing = false;
    notify({ type: 'synced', dataChanged: applied.dataChanged, switchedAccount: applied.switchedAccount, reason: opts.reason || 'manual' });
    return { ok: true, openid: body.openid, user: body.user || null, dataChanged: applied.dataChanged, stillDirty: stillDirty, status: statusSummary() };
  }).catch((err) => {
    if (version !== sessionVersion) return cancelled();
    const info = classifyError(err);
    if (opts.reason === 'launch') launchBootstrapping = false;
    store.saveCloudMeta({
      state: info.code === 'OFFLINE' ? 'offline' : 'error',
      code: info.code,
      lastError: info.text
    });
    syncing = false;
    notify({ type: 'error', error: info, reason: opts.reason || 'manual' });
    return { ok: false, error: info, status: statusSummary() };
  }).finally(() => {
    if (version !== sessionVersion) return;
    syncing = false;
    if (opts.reason === 'launch') launchBootstrapping = false;
    inFlightPromise = null;
    if (pendingFlush || store.loadOps().length > 0) {
      pendingFlush = false;
      const code = store.loadCloudMeta().code;
      if (code !== 'OFFLINE' && code !== 'COLLECTION_MISSING' && code !== 'FUNCTION_MISSING') {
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
  if (!isSignedIn()) {
    launchBootstrapping = false;
    return Promise.resolve({ ok: true, skipped: true, signedIn: false });
  }
  if (!initialized) init();
  if (!cloudReady) {
    launchBootstrapping = false;
    return Promise.resolve({ ok: false, skipped: true, status: statusSummary() });
  }
  launchBootstrapping = true;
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

function signInWithWeChat() {
  return syncNow({ reason: 'login' }).then((res) => {
    if (!res || !res.ok) return res;
    return Object.assign({}, res, { signedIn: isSignedIn(), user: getUser(), status: statusSummary() });
  });
}

// 登录已完成，只补交用户主动选择的字段；上传期间切换账号时不跨区写入。
async function saveLoginProfile(openid, nickName, tempAvatarPath) {
  const version = sessionVersion;
  if (!openid || store.getAccountId() !== openid) return { ok: false };
  const name = (nickName || '').trim().slice(0, 18);
  const avatar = tempAvatarPath ? await uploadAvatar(tempAvatarPath) : '';
  if (version !== sessionVersion || store.getAccountId() !== openid) return cancelled();
  if (!name && !avatar) return { ok: true };
  const db = store.load();
  const profile = Share.profile(db.params.shareProfile);
  if (name) profile.name = name;
  if (avatar) profile.avatar = avatar;
  const clean = Share.profile(profile);
  db.params.shareProfile = clean;
  if (!store.save(db, { ops: [] })) return { ok: false };
  const patch = { cfgAt: db.cfgAt };
  if (name) patch.nickName = clean.name;
  if (avatar) patch.avatarFileId = clean.avatar;
  return updateProfile(patch);
}

function logout() {
  sessionVersion++;
  syncing = false;
  inFlightPromise = null;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingFlush = false;
  loggedIn = false;
  launchBootstrapping = false;
  sessionSynced = false;
  lastBootstrapAt = 0;
  store.clearSignedIn();
  notify({ type: 'logout', dataChanged: true, switchedAccount: true });
  return { ok: true, signedIn: false, status: statusSummary() };
}

function readAvatarAsDataUri(tempFilePath) {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || typeof wx.getFileSystemManager !== 'function') {
      reject({ code: 'AVATAR_READ_UNSUPPORTED', message: '暂无法读取所选头像' });
      return;
    }
    const readPath = (filePath) => {
      try {
        const fs = wx.getFileSystemManager();
        const b64 = fs.readFileSync(filePath, 'base64');
        const extMatch = String(filePath || '').match(/\.(png|jpg|jpeg|webp)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpeg';
        const mime = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
        const dataUri = 'data:' + mime + ';base64,' + b64;
        if (dataUri.length >= 180000) {
          reject({ code: 'AVATAR_TOO_LARGE', message: '头像图片偏大，请重新选择' });
          return;
        }
        resolve(dataUri);
      } catch (e) {
        reject({ code: 'AVATAR_READ_FAILED', message: '头像读取失败，请重新选择' });
      }
    };
    if (typeof wx.compressImage === 'function') {
      wx.compressImage({
        src: tempFilePath,
        quality: 70,
        success: (cRes) => readPath((cRes && cRes.tempFilePath) || tempFilePath),
        fail: () => readPath(tempFilePath)
      });
    } else {
      readPath(tempFilePath);
    }
  });
}

function uploadAvatar(tempFilePath) {
  if (!initialized) init();
  if (!tempFilePath) return Promise.resolve('');
  if (/^(cloud:\/\/|https:\/\/|data:image\/)/i.test(String(tempFilePath))) {
    return Promise.resolve(String(tempFilePath));
  }
  const canCloudUpload = cloudReady && typeof wx !== 'undefined' && wx.cloud && typeof wx.cloud.uploadFile === 'function';
  if (!canCloudUpload) {
    return readAvatarAsDataUri(tempFilePath);
  }
  const openid = store.getAccountId() || 'user';
  const extMatch = String(tempFilePath || '').match(/\.(png|jpg|jpeg|webp)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const cloudPath = (cfg.avatarDir || 'avatars') + '/' + openid + '/avatar_' + Date.now() + '.' + ext;
  return wx.cloud.uploadFile({
    cloudPath: cloudPath,
    filePath: tempFilePath
  }).then((res) => {
    if (res && res.fileID) return res.fileID;
    return readAvatarAsDataUri(tempFilePath);
  }).catch(() => {
    // 存储桶未开通或网络波动时，自动降级为压缩后的轻量内联头像保存，确保用户选头像无感成功
    return readAvatarAsDataUri(tempFilePath);
  });
}

function updateProfile(patch) {
  if (!isSignedIn()) return Promise.resolve(cancelled());
  const curUser = store.loadUser() || {};
  const nextUser = Object.assign({}, curUser, patch || {});
  store.saveUser(nextUser);
  store.enqueueOps([{ action: 'user.updateProfile', payload: patch || {}, at: Date.now() }]);
  store.saveCloudMeta({ dirty: true, dirtyAt: Date.now() });
  return syncNow({ reason: 'profile' });
}

function clearRecords() {
  if (!isSignedIn()) return Promise.resolve(cancelled());
  const version = sessionVersion;
  store.clearOps();
  return callApi('account.clearRecords', {}).then((res) => {
    if (version !== sessionVersion) return cancelled();
    const db = store.load();
    GZ.clearRecords(db);
    store.save(db, { fromCloud: true });
    store.saveOpen(null, { fromCloud: true, savedAt: Date.now() });
    store.saveCloudMeta({ state: 'synced', dirty: false, lastSyncAt: Date.now(), lastError: '', code: '' });
    notify({ type: 'synced', dataChanged: true, reason: 'clearRecords' });
    return { ok: true, clearedRecords: res.clearedRecords || 0 };
  }).catch((err) => {
    if (version !== sessionVersion) return cancelled();
    const info = classifyError(err);
    return { ok: false, error: info };
  });
}

function resetAccount(opts) {
  if (!isSignedIn()) return Promise.resolve(cancelled());
  const version = sessionVersion;
  opts = opts || {};
  store.clearOps();
  return callApi('account.resetAll', { clearProfile: !!opts.clearProfile }).then((res) => {
    if (version !== sessionVersion) return cancelled();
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
    if (version !== sessionVersion) return cancelled();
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
    return { state: 'disabled', signedIn: signedInNow, label: '未开启同步', detail: '数据暂存在本机', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (syncing || meta.state === 'syncing') {
    return { state: 'syncing', signedIn: signedInNow, label: '正在同步…', detail: pendingCount ? ('正在保存 ' + pendingCount + ' 项改动') : '正在获取最新训练记录', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (!signedInNow) {
    return {
      state: 'logged_out',
      signedIn: false,
      label: '未登录',
      detail: '登录后自动保存你的训练计划、历史记录与分享名片',
      envId,
      openid: '',
      maskedOpenid: '',
      pendingCount: 0,
      dirty: false
    };
  }
  if (meta.code === 'FUNCTION_MISSING' || meta.code === 'COLLECTION_MISSING' || meta.code === 'ENV_INVALID' || meta.code === 'NO_OPENID') {
    return { state: 'setup', signedIn: true, label: '服务暂时不可用', detail: '请稍后点击同步重试', code: meta.code, envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0 };
  }
  if (meta.code === 'OFFLINE') {
    return {
      state: 'offline',
      signedIn: true,
      label: pendingCount ? ('离线 · 待同步 ' + pendingCount + ' 项') : '离线模式',
      detail: '改动已暂存本机，联网后会自动同步',
      envId,
      openid,
      maskedOpenid: maskOpenid(openid),
      pendingCount,
      dirty: pendingCount > 0,
      lastSyncAt: meta.lastSyncAt || 0
    };
  }
  if (meta.lastError) {
    return { state: 'error', signedIn: true, label: '同步暂未完成', detail: '请稍后重试，或点击右侧同步', code: meta.code || '', envId, openid, maskedOpenid: maskOpenid(openid), pendingCount, dirty: pendingCount > 0, lastSyncAt: meta.lastSyncAt || 0 };
  }
  if (meta.lastSyncAt && openid) {
    return {
      state: 'synced',
      signedIn: true,
      label: pendingCount ? ('待同步 ' + pendingCount + ' 项 · 上次 ' + formatAgo(meta.lastSyncAt)) : ('已同步 · ' + formatAgo(meta.lastSyncAt)),
      detail: pendingCount ? '改动已保存在本机，换设备前请先完成同步。' : '训练数据已安全保存，换设备也能无缝续练',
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
    label: '已登录',
    detail: '点击右侧按钮可立即同步最新数据',
    envId,
    openid,
    maskedOpenid: maskOpenid(openid),
    pendingCount,
    dirty: pendingCount > 0
  };
}

module.exports = {
  init,
  getSessionVersion,
  isSignedIn,
  isBootstrapping,
  restoreError,
  hasSyncedInSession,
  loginAndBootstrap,
  signInWithWeChat,
  saveLoginProfile,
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
