// 微信云开发离线优先同步适配器：本地永远先落盘，云端静默双向合并。
const cfg = require('../config/cloud.js');
const GZ = require('./engine.js');
const store = require('./store.js');

let initialized = false;
let cloudReady = false;
let syncing = false;
let inFlightPromise = null;
let pendingResync = false;
let debounceTimer = null;
let lastPullAt = 0;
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
  if (code === 'COLLECTION_MISSING' || /collection.*not exist|COLLECTION_MISSING/i.test(msg)) {
    return { code: 'COLLECTION_MISSING', text: '云数据库集合待创建（user_profiles / training_records / training_drafts）' };
  }
  if (/FunctionName.*not found|not found.*function|-501000|FUNCTION_NOT_FOUND|ResourceNotFound/i.test(msg)) {
    return { code: 'FUNCTION_MISSING', text: '云函数 training-sync 尚未部署，请在微信开发者工具上传并部署' };
  }
  if (/env.*invalid|非法.*env|not associated|未关联/i.test(msg)) {
    return { code: 'ENV_INVALID', text: '当前 AppID 尚未绑定云开发环境 ' + cfg.envId };
  }
  if (/timeout|network|offline|fail.*request|ERR_CONNECTION|net::/i.test(msg)) {
    return { code: 'OFFLINE', text: '当前离线，训练数据已保存在本机，联网后自动同步' };
  }
  return { code: String(code || 'SYNC_ERROR'), text: msg || '云同步暂时不可用，已保存到本机' };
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

function init() {
  if (initialized) return cloudReady;
  initialized = true;
  store.setSaveHook(() => scheduleSync());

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
      if (res && res.isConnected) {
        const meta = store.loadCloudMeta();
        if (meta.dirty || meta.code === 'OFFLINE') syncNow({ reason: 'network' });
      }
    });
  }
  return true;
}

function scheduleSync() {
  if (!cloudReady) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    syncNow({ reason: 'auto' });
  }, cfg.syncDebounceMs || 1200);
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
    pendingResync = true;
    if (opts.reason === 'manual' && inFlightPromise) {
      return inFlightPromise.then(() => {
        pendingResync = false;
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

  const startSeq = store.getWriteSeq();
  const localDb = store.load();
  const openMeta = store.loadOpenMeta();

  const run = wx.cloud.callFunction({
    name: cfg.functionName,
    data: {
      action: 'sync',
      db: localDb,
      draft: openMeta.draft,
      draftSavedAt: openMeta.savedAt
    }
  }).then((res) => {
    const body = res && res.result;
    if (!body || !body.ok) {
      throw body || { code: 'EMPTY_RESULT', message: '云函数未返回有效结果' };
    }

    let dataChanged = false;
    if (body.db && typeof body.db === 'object') {
      // 同步期间本地可能又有新写入，再次 merge 确保不丢最后几秒的输入
      const latestLocal = store.load();
      const merged = GZ.normalize(GZ.mergeDb(latestLocal, body.db));
      if (JSON.stringify(merged) !== JSON.stringify(latestLocal)) {
        store.save(merged, { fromCloud: true });
        dataChanged = true;
      }
    }

    const latestOpen = store.loadOpenMeta();
    const remoteDraftAt = Number(body.draftSavedAt) || 0;
    if (remoteDraftAt > latestOpen.savedAt) {
      store.saveOpen(body.draft || null, { fromCloud: true, savedAt: remoteDraftAt });
      dataChanged = true;
    }

    const stillDirty = store.getWriteSeq() !== startSeq;
    const now = Date.now();
    lastPullAt = now;
    store.saveCloudMeta({
      state: 'synced',
      dirty: stillDirty,
      lastSyncAt: now,
      lastError: '',
      code: '',
      openid: body.openid || store.loadCloudMeta().openid || ''
    });
    notify({ type: 'synced', dataChanged, reason: opts.reason || 'manual' });
    return { ok: true, dataChanged, stats: body.stats || {}, status: statusSummary() };
  }).catch((err) => {
    const info = classifyError(err);
    store.saveCloudMeta({
      state: 'error',
      code: info.code,
      lastError: info.text
    });
    notify({ type: 'error', error: info, reason: opts.reason || 'manual' });
    return { ok: false, error: info, status: statusSummary() };
  }).finally(() => {
    syncing = false;
    inFlightPromise = null;
    if (pendingResync) {
      pendingResync = false;
      scheduleSync();
    }
  });
  inFlightPromise = run;
  return run;
}

function pullOnLaunch() {
  return syncNow({ reason: 'launch' });
}

function pullOnShow() {
  if (!cloudReady) return Promise.resolve({ ok: false });
  const meta = store.loadCloudMeta();
  const elapsed = Date.now() - lastPullAt;
  if (meta.dirty || elapsed >= (cfg.pullCooldownMs || 8000)) {
    return syncNow({ reason: 'show' });
  }
  return Promise.resolve({ ok: true, skipped: true });
}

function statusSummary() {
  const meta = store.loadCloudMeta();
  const envId = cfg.envId || '';
  if (!cfg.enabled || !envId) {
    return { state: 'disabled', label: '未启用云同步', detail: '数据保存在本机', envId, dirty: false };
  }
  if (syncing || meta.state === 'syncing') {
    return { state: 'syncing', label: '同步中…', detail: '正在与微信云端合并档案', envId, dirty: !!meta.dirty, openid: meta.openid || '' };
  }
  if (meta.code === 'FUNCTION_MISSING' || meta.code === 'COLLECTION_MISSING' || meta.code === 'ENV_INVALID') {
    return { state: 'setup', label: '待完成云端部署', detail: meta.lastError || '', code: meta.code, envId, dirty: !!meta.dirty };
  }
  if (meta.code === 'OFFLINE') {
    return {
      state: 'offline',
      label: meta.dirty ? '离线 · 待补传' : '离线模式',
      detail: meta.lastError || '数据已保存在本机，联网后自动同步',
      envId,
      dirty: !!meta.dirty,
      lastSyncAt: meta.lastSyncAt || 0
    };
  }
  if (meta.lastError) {
    return { state: 'error', label: '同步异常', detail: meta.lastError, code: meta.code || '', envId, dirty: !!meta.dirty, lastSyncAt: meta.lastSyncAt || 0 };
  }
  if (meta.lastSyncAt) {
    return {
      state: 'synced',
      label: (meta.dirty ? '待同步 · 上次 ' : '已同步 · ') + formatAgo(meta.lastSyncAt),
      detail: '环境 ' + envId + ' · 自动按微信账号隔离保存',
      envId,
      dirty: !!meta.dirty,
      lastSyncAt: meta.lastSyncAt,
      openid: meta.openid || ''
    };
  }
  return {
    state: 'idle',
    label: '等待首次同步',
    detail: '环境 ' + envId + ' · 点击可立即与云端同步',
    envId,
    dirty: !!meta.dirty
  };
}

module.exports = {
  init,
  syncNow,
  scheduleSync,
  pullOnLaunch,
  pullOnShow,
  subscribe,
  statusSummary,
  config: cfg
};
