'use strict';

const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const COLS = {
  users: 'users',
  programs: 'training_programs',
  records: 'training_records',
  drafts: 'training_drafts',
  exercises: 'user_exercises'
};

const PAGE_LIMIT = 100;
const BASE_KEYS = ['oneRM', 'oneRMProfile', 'bodyWeight', 'heightCm', 'barWeight', 'plates', 'rounding', 'shareProfile'];

function isNotFoundError(err) {
  if (!err) return false;
  const msg = String(err.errMsg || err.message || '');
  return err.errCode === -1 || /document\.get:fail.*not exist|does not exist|cannot find document/i.test(msg);
}

function isCollectionMissingError(err) {
  if (!err) return false;
  const msg = String(err.errMsg || err.message || '');
  return err.errCode === -502005 || /collection.*not exist|table not exist|DATABASE_COLLECTION_NOT_EXIST/i.test(msg);
}

function compositeId(openid, id) {
  return openid + '__' + String(id);
}

function stripDocId(doc) {
  const out = Object.assign({}, doc);
  delete out._id;
  return out;
}

function cleanStr(v, maxLen) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, maxLen || 64);
}

function isOwnedCloudFile(fileId, openid) {
  if (!fileId || typeof fileId !== 'string') return false;
  return fileId.indexOf('cloud://') === 0 && fileId.indexOf('/avatars/' + openid + '/') > 0;
}

function sanitizeAvatar(v) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim();
  if (!s) return '';
  if (/^cloud:\/\/[^\s]+$/.test(s) && s.length < 512) return s;
  if (/^https:\/\/[^\s]+$/.test(s) && s.length < 512) return s;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 180000) return s;
  return '';
}

function sanitizeProfile(raw, prev) {
  raw = raw || {};
  prev = prev || {};
  const g = raw.gender !== undefined ? raw.gender : prev.gender;
  const gender = (g === 'male' || g === 'female' || g === 'undisclosed') ? g : '';
  return {
    nickName: cleanStr(raw.nickName !== undefined ? raw.nickName : (raw.name !== undefined ? raw.name : prev.nickName), 24),
    avatarFileId: raw.avatarFileId !== undefined ? sanitizeAvatar(raw.avatarFileId) : (raw.avatar !== undefined ? sanitizeAvatar(raw.avatar) : (prev.avatarFileId || '')),
    gender: gender,
    handle: cleanStr(raw.handle !== undefined ? raw.handle : prev.handle, 24),
    signature: cleanStr(raw.signature !== undefined ? raw.signature : prev.signature, 48),
    showWeight: raw.showWeight !== undefined ? !!raw.showWeight : !!prev.showWeight
  };
}

function pickBaseParams(src) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  BASE_KEYS.forEach((k) => {
    if (src[k] !== undefined) out[k] = src[k];
  });
  // 只有显式 null 才清空；旧客户端漏传或错误输入不应覆盖已保存的身高。
  const cm = out.heightCm;
  if (cm != null) {
    if (Number.isFinite(cm) && cm >= 50 && cm <= 260) out.heightCm = Math.round(cm * 10) / 10;
    else delete out.heightCm;
  }
  return out;
}

async function getDocOrNull(db, col, id) {
  try {
    const res = await db.collection(col).doc(id).get();
    return res && res.data ? res.data : null;
  } catch (err) {
    if (isCollectionMissingError(err)) throw err;
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

async function fetchAllByOpenid(db, col, openid) {
  const list = [];
  let skip = 0;
  while (true) {
    const res = await db.collection(col)
      .where({ _openid: openid })
      .skip(skip)
      .limit(PAGE_LIMIT)
      .get();
    const batch = (res && res.data) || [];
    for (let i = 0; i < batch.length; i++) list.push(batch[i]);
    if (batch.length < PAGE_LIMIT) break;
    skip += batch.length;
  }
  return list;
}

async function runInBatches(items, size, fn) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

async function removeDocSafe(db, col, id) {
  try {
    await db.collection(col).doc(id).remove();
    return true;
  } catch (err) {
    if (isNotFoundError(err)) return false;
    throw err;
  }
}

async function ensureUserDoc(db, openid, unionid, now) {
  const existing = await getDocOrNull(db, COLS.users, openid);
  if (existing) {
    const patch = { lastLoginAt: now, updatedAt: existing.updatedAt || now };
    if (unionid && !existing.unionid) patch.unionid = unionid;
    const nextUser = stripDocId(Object.assign({}, existing, patch, { _openid: openid }));
    await db.collection(COLS.users).doc(openid).set({ data: nextUser });
    return nextUser;
  }
  const fresh = {
    _openid: openid,
    openid: openid,
    unionid: unionid || '',
    schemaVersion: 2,
    nickName: '',
    avatarFileId: '',
    gender: '',
    handle: '',
    signature: '',
    showWeight: false,
    companionPrefs: { enabled: true, haptic: true },
    baseParams: {},
    goals: { pinned: [], periodOverrides: { week: null, month: null } },
    activeProgramId: null,
    version: 4,
    daysVersion: 1,
    cfgAt: 0,
    tomb: {},
    createdAt: now,
    lastLoginAt: now,
    updatedAt: now
  };
  await db.collection(COLS.users).doc(openid).set({ data: fresh });
  return fresh;
}

function buildBootstrapPayload(openid, userDoc, progDocs, recDocs, draftDoc, exDoc) {
  const programs = (progDocs || [])
    .map((d) => d && d.program ? d.program : null)
    .filter(Boolean)
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

  const tomb = (userDoc && userDoc.tomb) || {};
  const records = (recDocs || [])
    .map((d) => d && !d.deletedAt && d.record ? d.record : null)
    .filter((r) => r && r.id && !(tomb[r.id] && tomb[r.id] >= (r.updatedAt || r.createdAt || 0)))
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || (a.id < b.id ? -1 : 1));

  const activePid = (userDoc && userDoc.activeProgramId) || (programs.find((p) => p.active) || programs[0] || {}).id || null;
  const activeProgDoc = (progDocs || []).find((d) => d && d.programId === activePid) || null;
  const activeProg = programs.find((p) => p.id === activePid) || null;

  const baseParams = pickBaseParams((userDoc && userDoc.baseParams) || {});
  baseParams.shareProfile = {
    name: (userDoc && userDoc.nickName) || '',
    avatar: (userDoc && userDoc.avatarFileId) || '',
    gender: (userDoc && userDoc.gender) || '',
    handle: (userDoc && userDoc.handle) || '',
    signature: (userDoc && userDoc.signature) || '',
    showWeight: !!(userDoc && userDoc.showWeight)
  };

  const activePlanParams = (activeProgDoc && activeProgDoc.activeParams) || (activeProg && activeProg.snap && activeProg.snap.params) || {};
  const activeDays = (activeProgDoc && Array.isArray(activeProgDoc.days)) ? activeProgDoc.days : ((activeProg && activeProg.snap && Array.isArray(activeProg.snap.days)) ? activeProg.snap.days : []);

  return {
    openid: openid,
    user: {
      openid: openid,
      nickName: (userDoc && userDoc.nickName) || '',
      avatarFileId: (userDoc && userDoc.avatarFileId) || '',
      gender: (userDoc && userDoc.gender) || '',
      handle: (userDoc && userDoc.handle) || '',
      signature: (userDoc && userDoc.signature) || '',
      showWeight: !!(userDoc && userDoc.showWeight),
      companionPrefs: (userDoc && userDoc.companionPrefs) || { enabled: true, haptic: true },
      createdAt: (userDoc && userDoc.createdAt) || 0,
      lastLoginAt: (userDoc && userDoc.lastLoginAt) || 0
    },
    db: {
      version: (userDoc && userDoc.version) || 4,
      daysVersion: (userDoc && userDoc.daysVersion) || 1,
      params: Object.assign({}, activePlanParams, baseParams),
      days: activeDays,
      customLib: (exDoc && Array.isArray(exDoc.customLib)) ? exDoc.customLib : [],
      exerciseBaselines: (exDoc && exDoc.exerciseBaselines) ? exDoc.exerciseBaselines : {},
      goals: (userDoc && userDoc.goals) || { pinned: [], periodOverrides: { week: null, month: null } },
      programs: programs,
      activeProgramId: activePid,
      cfgAt: (userDoc && Number(userDoc.cfgAt)) || 0,
      tomb: tomb,
      records: records
    },
    draft: (draftDoc && draftDoc.draft) ? draftDoc.draft : null,
    draftSavedAt: (draftDoc && Number(draftDoc.savedAt)) || 0
  };
}

async function loadBootstrap(db, openid, unionid) {
  const now = Date.now();
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  const [progDocs, recDocs, draftDoc, exDoc] = await Promise.all([
    fetchAllByOpenid(db, COLS.programs, openid),
    fetchAllByOpenid(db, COLS.records, openid),
    getDocOrNull(db, COLS.drafts, openid),
    getDocOrNull(db, COLS.exercises, openid)
  ]);
  return buildBootstrapPayload(openid, userDoc, progDocs, recDocs, draftDoc, exDoc);
}

async function handleUpdateProfile(db, openid, unionid, payload) {
  const now = Date.now();
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  const clean = sanitizeProfile(payload, userDoc);
  const oldAvatar = userDoc.avatarFileId || '';
  const companionPrefs = payload && payload.companionPrefs && typeof payload.companionPrefs === 'object'
    ? { enabled: payload.companionPrefs.enabled !== false, haptic: payload.companionPrefs.haptic !== false }
    : (userDoc.companionPrefs || { enabled: true, haptic: true });

  const nextBase = Object.assign({}, userDoc.baseParams || {}, {
    shareProfile: {
      name: clean.nickName,
      avatar: clean.avatarFileId,
      gender: clean.gender,
      handle: clean.handle,
      signature: clean.signature,
      showWeight: clean.showWeight
    }
  });

  const nextUser = stripDocId(Object.assign({}, userDoc, {
    _openid: openid,
    nickName: clean.nickName,
    avatarFileId: clean.avatarFileId,
    gender: clean.gender,
    handle: clean.handle,
    signature: clean.signature,
    showWeight: clean.showWeight,
    companionPrefs: companionPrefs,
    baseParams: nextBase,
    cfgAt: Math.max(Number(userDoc.cfgAt) || 0, Number(payload && payload.cfgAt) || now),
    updatedAt: now
  }));

  await db.collection(COLS.users).doc(openid).set({ data: nextUser });

  // 清理已替换的旧云存储头像文件
  if (oldAvatar && oldAvatar !== clean.avatarFileId && isOwnedCloudFile(oldAvatar, openid)) {
    try { await cloud.deleteFile({ fileList: [oldAvatar] }); } catch (e) {}
  }

  return {
    ok: true,
    openid: openid,
    user: {
      openid: openid,
      nickName: nextUser.nickName,
      avatarFileId: nextUser.avatarFileId,
      gender: nextUser.gender,
      handle: nextUser.handle,
      signature: nextUser.signature,
      showWeight: nextUser.showWeight,
      companionPrefs: nextUser.companionPrefs,
      createdAt: nextUser.createdAt,
      lastLoginAt: nextUser.lastLoginAt
    },
    serverTime: now
  };
}

async function handleUpdateBaseParams(db, openid, unionid, payload) {
  const now = Date.now();
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  const incomingBase = pickBaseParams((payload && payload.baseParams) || (payload && payload.params) || {});
  const nextBase = Object.assign({}, userDoc.baseParams || {}, incomingBase);
  const sp = incomingBase.shareProfile ? sanitizeProfile(incomingBase.shareProfile, userDoc) : null;

  const nextUser = stripDocId(Object.assign({}, userDoc, {
    _openid: openid,
    baseParams: nextBase,
    goals: (payload && payload.goals) ? payload.goals : (userDoc.goals || { pinned: [], periodOverrides: { week: null, month: null } }),
    activeProgramId: (payload && payload.activeProgramId !== undefined) ? payload.activeProgramId : userDoc.activeProgramId,
    daysVersion: (payload && payload.daysVersion) ? payload.daysVersion : (userDoc.daysVersion || 1),
    tomb: (payload && payload.tomb) ? Object.assign({}, userDoc.tomb || {}, payload.tomb) : (userDoc.tomb || {}),
    cfgAt: Math.max(Number(userDoc.cfgAt) || 0, Number(payload && payload.cfgAt) || now),
    updatedAt: now
  }));

  if (sp) {
    nextUser.nickName = sp.nickName;
    nextUser.avatarFileId = sp.avatarFileId;
    nextUser.gender = sp.gender;
    nextUser.handle = sp.handle;
    nextUser.signature = sp.signature;
    nextUser.showWeight = sp.showWeight;
  }

  await db.collection(COLS.users).doc(openid).set({ data: nextUser });
  return { ok: true, openid: openid, cfgAt: nextUser.cfgAt, serverTime: now };
}

async function handleProgramUpsert(db, openid, unionid, payload) {
  const now = Date.now();
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  const list = Array.isArray(payload && payload.programs)
    ? payload.programs
    : (payload && payload.program ? [payload.program] : []);
  const activeProgramId = payload && payload.activeProgramId !== undefined ? payload.activeProgramId : userDoc.activeProgramId;
  const activeDays = payload && Array.isArray(payload.days) ? payload.days : null;
  const activeParams = payload && payload.activeParams && typeof payload.activeParams === 'object' ? payload.activeParams : null;

  await runInBatches(list, 10, (prog) => {
    if (!prog || !prog.id) return Promise.resolve();
    const isAct = prog.id === activeProgramId || !!prog.active;
    return db.collection(COLS.programs).doc(compositeId(openid, prog.id)).set({
      data: {
        _openid: openid,
        programId: prog.id,
        template: prog.template || '',
        name: prog.name || '',
        status: prog.status || 'active',
        active: isAct,
        progression: prog.progression || '',
        trainingModel: prog.trainingModel || '',
        days: isAct && activeDays ? activeDays : ((prog.snap && prog.snap.days) || []),
        activeParams: isAct && activeParams ? activeParams : ((prog.snap && prog.snap.params) || {}),
        program: prog,
        createdAt: prog.createdAt || now,
        updatedAt: now
      }
    });
  });

  if (payload && (payload.activeProgramId !== undefined || payload.cfgAt || payload.daysVersion)) {
    const nextUser = stripDocId(Object.assign({}, userDoc, {
      _openid: openid,
      activeProgramId: activeProgramId,
      daysVersion: (payload && payload.daysVersion) || userDoc.daysVersion || 1,
      cfgAt: Math.max(Number(userDoc.cfgAt) || 0, Number(payload && payload.cfgAt) || now),
      updatedAt: now
    }));
    await db.collection(COLS.users).doc(openid).set({ data: nextUser });
  }

  return { ok: true, openid: openid, count: list.length, activeProgramId: activeProgramId, serverTime: now };
}

async function handleRecordSave(db, openid, unionid, payload) {
  const now = Date.now();
  await ensureUserDoc(db, openid, unionid, now);
  const rec = payload && payload.record;
  if (!rec || !rec.id) {
    return { ok: false, code: 'INVALID_RECORD', message: '缺少有效的训练记录 ID' };
  }
  await db.collection(COLS.records).doc(compositeId(openid, rec.id)).set({
    data: {
      _openid: openid,
      recordId: rec.id,
      programId: rec.programId || '',
      date: rec.date || '',
      day: rec.day || '',
      deload: !!rec.deload,
      createdAt: rec.createdAt || now,
      updatedAt: rec.updatedAt || rec.createdAt || now,
      deletedAt: 0,
      record: rec
    }
  });
  if (payload && payload.clearDraft) {
    await removeDocSafe(db, COLS.drafts, openid);
  }
  return { ok: true, openid: openid, recordId: rec.id, serverTime: now };
}

async function handleRecordDelete(db, openid, unionid, payload) {
  const now = Date.now();
  const recordId = payload && payload.recordId;
  if (!recordId) return { ok: false, code: 'INVALID_RECORD_ID', message: '缺少 recordId' };
  await removeDocSafe(db, COLS.records, compositeId(openid, recordId));
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  const tomb = Object.assign({}, userDoc.tomb || {});
  tomb[recordId] = Number(payload && payload.deletedAt) || now;
  await db.collection(COLS.users).doc(openid).set({
    data: stripDocId(Object.assign({}, userDoc, {
      _openid: openid,
      tomb: tomb,
      cfgAt: Math.max(Number(userDoc.cfgAt) || 0, now),
      updatedAt: now
    }))
  });
  return { ok: true, openid: openid, recordId: recordId, serverTime: now };
}

async function handleDraftSave(db, openid, unionid, payload) {
  const now = Date.now();
  await ensureUserDoc(db, openid, unionid, now);
  const draft = payload && payload.draft ? payload.draft : null;
  const savedAt = Number(payload && payload.savedAt) || now;
  if (!draft) {
    await removeDocSafe(db, COLS.drafts, openid);
    return { ok: true, openid: openid, cleared: true, savedAt: savedAt, serverTime: now };
  }
  await db.collection(COLS.drafts).doc(openid).set({
    data: {
      _openid: openid,
      draft: draft,
      savedAt: savedAt,
      updatedAt: now
    }
  });
  return { ok: true, openid: openid, savedAt: savedAt, serverTime: now };
}

async function handleExerciseSave(db, openid, unionid, payload) {
  const now = Date.now();
  await ensureUserDoc(db, openid, unionid, now);
  const existing = await getDocOrNull(db, COLS.exercises, openid);
  const customLib = Array.isArray(payload && payload.customLib)
    ? payload.customLib
    : ((existing && existing.customLib) || []);
  const exerciseBaselines = (payload && payload.exerciseBaselines && typeof payload.exerciseBaselines === 'object')
    ? payload.exerciseBaselines
    : ((existing && existing.exerciseBaselines) || {});
  await db.collection(COLS.exercises).doc(openid).set({
    data: {
      _openid: openid,
      customLib: customLib,
      exerciseBaselines: exerciseBaselines,
      updatedAt: now
    }
  });
  return { ok: true, openid: openid, serverTime: now };
}

async function handleClearRecords(db, openid, unionid) {
  const now = Date.now();
  const recDocs = await fetchAllByOpenid(db, COLS.records, openid);
  await runInBatches(recDocs, 10, (d) => removeDocSafe(db, COLS.records, d._id || compositeId(openid, d.recordId)));
  await removeDocSafe(db, COLS.drafts, openid);
  const userDoc = await ensureUserDoc(db, openid, unionid, now);
  await db.collection(COLS.users).doc(openid).set({
    data: stripDocId(Object.assign({}, userDoc, {
      _openid: openid,
      tomb: {},
      cfgAt: now,
      updatedAt: now
    }))
  });
  return { ok: true, openid: openid, clearedRecords: recDocs.length, serverTime: now };
}

async function handleResetAll(db, openid, unionid, payload) {
  const now = Date.now();
  const [progDocs, recDocs, userDoc] = await Promise.all([
    fetchAllByOpenid(db, COLS.programs, openid),
    fetchAllByOpenid(db, COLS.records, openid),
    getDocOrNull(db, COLS.users, openid)
  ]);
  await runInBatches(recDocs, 10, (d) => removeDocSafe(db, COLS.records, d._id || compositeId(openid, d.recordId)));
  await runInBatches(progDocs, 10, (d) => removeDocSafe(db, COLS.programs, d._id || compositeId(openid, d.programId)));
  await removeDocSafe(db, COLS.drafts, openid);
  await removeDocSafe(db, COLS.exercises, openid);

  const clearProfile = !!(payload && payload.clearProfile);
  const oldAvatar = userDoc && userDoc.avatarFileId ? userDoc.avatarFileId : '';
  if (clearProfile && isOwnedCloudFile(oldAvatar, openid)) {
    try { await cloud.deleteFile({ fileList: [oldAvatar] }); } catch (e) {}
  }

  const nextUser = {
    _openid: openid,
    openid: openid,
    unionid: unionid || (userDoc && userDoc.unionid) || '',
    schemaVersion: 2,
    nickName: clearProfile ? '' : ((userDoc && userDoc.nickName) || ''),
    avatarFileId: clearProfile ? '' : oldAvatar,
    gender: clearProfile ? '' : ((userDoc && userDoc.gender) || ''),
    handle: clearProfile ? '' : ((userDoc && userDoc.handle) || ''),
    signature: clearProfile ? '' : ((userDoc && userDoc.signature) || ''),
    showWeight: clearProfile ? false : !!(userDoc && userDoc.showWeight),
    companionPrefs: (userDoc && userDoc.companionPrefs) || { enabled: true, haptic: true },
    baseParams: {},
    goals: { pinned: [], periodOverrides: { week: null, month: null } },
    activeProgramId: null,
    version: 4,
    daysVersion: 1,
    cfgAt: now,
    tomb: {},
    createdAt: (userDoc && userDoc.createdAt) || now,
    lastLoginAt: now,
    updatedAt: now
  };
  await db.collection(COLS.users).doc(openid).set({ data: nextUser });
  return {
    ok: true,
    openid: openid,
    clearedRecords: recDocs.length,
    clearedPrograms: progDocs.length,
    serverTime: now
  };
}

async function dispatchAction(db, openid, unionid, action, payload) {
  if (action === 'auth.login' || action === 'bootstrap') {
    const boot = await loadBootstrap(db, openid, unionid);
    return Object.assign({ ok: true, serverTime: Date.now() }, boot);
  }
  if (action === 'user.updateProfile') return handleUpdateProfile(db, openid, unionid, payload);
  if (action === 'user.updateBaseParams') return handleUpdateBaseParams(db, openid, unionid, payload);
  if (action === 'program.upsert' || action === 'program.setActive' || action === 'program.updateStatus') {
    return handleProgramUpsert(db, openid, unionid, payload);
  }
  if (action === 'record.save') return handleRecordSave(db, openid, unionid, payload);
  if (action === 'record.delete') return handleRecordDelete(db, openid, unionid, payload);
  if (action === 'draft.save') return handleDraftSave(db, openid, unionid, payload);
  if (action === 'draft.clear') return handleDraftSave(db, openid, unionid, { draft: null, savedAt: Date.now() });
  if (action === 'exercise.save') return handleExerciseSave(db, openid, unionid, payload);
  if (action === 'account.clearRecords') return handleClearRecords(db, openid, unionid);
  if (action === 'account.resetAll') return handleResetAll(db, openid, unionid, payload);
  if (action === 'sync.flushOps') {
    const ops = Array.isArray(payload && payload.ops) ? payload.ops : [];
    let applied = 0;
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (!op || !op.action || op.action === 'sync.flushOps') continue;
      const res = await dispatchAction(db, openid, unionid, op.action, op.payload || {});
      if (res && res.ok) applied++;
    }
    const boot = await loadBootstrap(db, openid, unionid);
    return Object.assign({ ok: true, applied: applied, serverTime: Date.now() }, boot);
  }
  return { ok: false, code: 'UNKNOWN_ACTION', message: '未知业务动作：' + action };
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext && wxContext.OPENID;
  const unionid = (wxContext && wxContext.UNIONID) || '';
  if (!openid) {
    return { ok: false, code: 'NO_OPENID', message: '无法获取微信用户身份，请使用真实小程序 AppID 重新进入' };
  }

  const db = cloud.database();
  const action = (event && event.action) || 'auth.login';
  const payload = (event && event.payload) || event || {};
  try {
    return await dispatchAction(db, openid, unionid, action, payload);
  } catch (err) {
    if (isCollectionMissingError(err)) {
      return {
        ok: false,
        code: 'COLLECTION_MISSING',
        collections: [COLS.users, COLS.programs, COLS.records, COLS.drafts, COLS.exercises],
        message: '云数据库集合尚未创建，请先在微信云开发控制台创建 users、training_programs、training_records、training_drafts、user_exercises'
      };
    }
    return {
      ok: false,
      code: 'CLOUD_ERROR',
      message: String((err && (err.errMsg || err.message)) || err)
    };
  }
};
