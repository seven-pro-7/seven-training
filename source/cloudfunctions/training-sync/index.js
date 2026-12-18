'use strict';

const cloud = require('wx-server-sdk');
const Merge = require('./sync-merge');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const COLS = {
  profiles: 'user_profiles',
  records: 'training_records',
  drafts: 'training_drafts'
};
const PAGE_LIMIT = 100;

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

function recordDocId(openid, recordId) {
  return openid + '__' + String(recordId);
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

async function fetchAllRecords(db, openid) {
  const list = [];
  let skip = 0;
  while (true) {
    const res = await db.collection(COLS.records)
      .where({ _openid: openid })
      .skip(skip)
      .limit(PAGE_LIMIT)
      .get();
    const batch = (res && res.data) || [];
    for (let i = 0; i < batch.length; i++) {
      const doc = batch[i];
      if (doc && doc.record && doc.record.id) list.push(doc.record);
    }
    if (batch.length < PAGE_LIMIT) break;
    skip += batch.length;
  }
  return list;
}

function assembleRemoteDb(profileDoc, records) {
  if (!profileDoc && (!records || !records.length)) return null;
  const p = profileDoc || {};
  return {
    version: p.version || 4,
    daysVersion: p.daysVersion || 1,
    params: p.params || {},
    days: Array.isArray(p.days) ? p.days : [],
    customLib: Array.isArray(p.customLib) ? p.customLib : [],
    exerciseBaselines: p.exerciseBaselines || {},
    goals: p.goals || { pinned: [], periodOverrides: { week: null, month: null } },
    programs: Array.isArray(p.programs) ? p.programs : [],
    activeProgramId: p.activeProgramId || null,
    onboarding: p.onboarding || null,
    cfgAt: Number(p.cfgAt) || 0,
    tomb: p.tomb || {},
    records: Array.isArray(records) ? records : []
  };
}

function extractProfilePayload(merged, openid, now, existingCreatedAt) {
  return {
    _openid: openid,
    schemaVersion: 1,
    version: merged.version || 4,
    daysVersion: merged.daysVersion || 1,
    cfgAt: Number(merged.cfgAt) || now,
    params: merged.params || {},
    days: Array.isArray(merged.days) ? merged.days : [],
    customLib: Array.isArray(merged.customLib) ? merged.customLib : [],
    exerciseBaselines: merged.exerciseBaselines || {},
    goals: merged.goals || { pinned: [], periodOverrides: { week: null, month: null } },
    programs: Array.isArray(merged.programs) ? merged.programs : [],
    activeProgramId: merged.activeProgramId || null,
    onboarding: merged.onboarding || null,
    tomb: merged.tomb || {},
    createdAt: existingCreatedAt || now,
    updatedAt: now
  };
}

async function runInBatches(items, size, fn) {
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    await Promise.all(chunk.map(fn));
  }
}

async function handleStatus(db, openid) {
  const [profileDoc, draftDoc, countRes] = await Promise.all([
    getDocOrNull(db, COLS.profiles, openid),
    getDocOrNull(db, COLS.drafts, openid),
    db.collection(COLS.records).where({ _openid: openid }).count()
  ]);
  return {
    ok: true,
    openid: openid,
    hasProfile: !!profileDoc,
    recordCount: (countRes && countRes.total) || 0,
    hasDraft: !!(draftDoc && draftDoc.draft),
    updatedAt: (profileDoc && profileDoc.updatedAt) || 0,
    serverTime: Date.now()
  };
}

async function handlePull(db, openid) {
  const [profileDoc, records, draftDoc] = await Promise.all([
    getDocOrNull(db, COLS.profiles, openid),
    fetchAllRecords(db, openid),
    getDocOrNull(db, COLS.drafts, openid)
  ]);
  const remoteDb = assembleRemoteDb(profileDoc, records);
  return {
    ok: true,
    openid: openid,
    empty: !remoteDb,
    db: remoteDb,
    draft: draftDoc ? (draftDoc.draft || null) : null,
    draftSavedAt: draftDoc ? (Number(draftDoc.savedAt) || 0) : 0,
    serverTime: Date.now()
  };
}

async function handleSync(db, openid, event) {
  const now = Date.now();
  const [profileDoc, remoteRecords, draftDoc] = await Promise.all([
    getDocOrNull(db, COLS.profiles, openid),
    fetchAllRecords(db, openid),
    getDocOrNull(db, COLS.drafts, openid)
  ]);

  const remoteDb = assembleRemoteDb(profileDoc, remoteRecords);
  const localDb = event && event.db && typeof event.db === 'object' ? event.db : null;
  const mergedDb = Merge.mergeProfileAndRecords(localDb, remoteDb);

  let upserted = 0;
  let removed = 0;
  if (mergedDb && (!Merge.isBlankDb(mergedDb) || profileDoc)) {
    const payload = extractProfilePayload(mergedDb, openid, now, profileDoc && profileDoc.createdAt);
    await db.collection(COLS.profiles).doc(openid).set({ data: payload });

    const diff = Merge.diffRecords(remoteRecords, mergedDb.records, mergedDb.tomb);
    await runInBatches(diff.toUpsert, 10, (rec) => {
      upserted++;
      return db.collection(COLS.records).doc(recordDocId(openid, rec.id)).set({
        data: {
          _openid: openid,
          recordId: rec.id,
          programId: rec.programId || '',
          date: rec.date || '',
          createdAt: rec.createdAt || now,
          updatedAt: Merge.recTime(rec) || now,
          record: rec
        }
      });
    });

    await runInBatches(diff.toRemove, 10, async (id) => {
      try {
        await db.collection(COLS.records).doc(recordDocId(openid, id)).remove();
        removed++;
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
    });
  }

  const remoteDraft = draftDoc ? (draftDoc.draft || null) : null;
  const remoteDraftAt = draftDoc ? (Number(draftDoc.savedAt) || 0) : 0;
  const hasLocalDraftField = event && Object.prototype.hasOwnProperty.call(event, 'draft');
  const mergedDraft = hasLocalDraftField
    ? Merge.mergeDraft(event.draft, event.draftSavedAt, remoteDraft, remoteDraftAt)
    : { draft: remoteDraft, savedAt: remoteDraftAt };

  if (hasLocalDraftField && (mergedDraft.savedAt > remoteDraftAt || (!draftDoc && mergedDraft.draft))) {
    await db.collection(COLS.drafts).doc(openid).set({
      data: {
        _openid: openid,
        savedAt: mergedDraft.savedAt || now,
        draft: mergedDraft.draft,
        updatedAt: now
      }
    });
  }

  return {
    ok: true,
    openid: openid,
    db: mergedDb,
    draft: mergedDraft.draft,
    draftSavedAt: mergedDraft.savedAt,
    stats: { upserted: upserted, removed: removed },
    serverTime: now
  };
}

async function handleClear(db, openid) {
  const remoteRecords = await fetchAllRecords(db, openid);
  await runInBatches(remoteRecords, 10, async (rec) => {
    try {
      await db.collection(COLS.records).doc(recordDocId(openid, rec.id)).remove();
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  });
  for (const col of [COLS.profiles, COLS.drafts]) {
    try {
      await db.collection(col).doc(openid).remove();
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }
  return { ok: true, openid: openid, clearedRecords: remoteRecords.length, serverTime: Date.now() };
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext && wxContext.OPENID;
  if (!openid) {
    return { ok: false, code: 'NO_OPENID', message: '无法获取微信用户身份，请重新进入小程序' };
  }

  const db = cloud.database();
  const action = (event && event.action) || 'status';
  try {
    if (action === 'status') return await handleStatus(db, openid);
    if (action === 'pull') return await handlePull(db, openid);
    if (action === 'sync') return await handleSync(db, openid, event);
    if (action === 'clear') return await handleClear(db, openid);
    return { ok: false, code: 'UNKNOWN_ACTION', message: '未知操作：' + action };
  } catch (err) {
    if (isCollectionMissingError(err)) {
      return {
        ok: false,
        code: 'COLLECTION_MISSING',
        collections: [COLS.profiles, COLS.records, COLS.drafts],
        message: '云数据库集合尚未创建，请先在云开发控制台创建 user_profiles、training_records、training_drafts'
      };
    }
    return {
      ok: false,
      code: 'CLOUD_ERROR',
      message: String((err && (err.errMsg || err.message)) || err)
    };
  }
};
