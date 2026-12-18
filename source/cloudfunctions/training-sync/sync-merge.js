'use strict';

// 与 source/utils/engine.js 中的 mergeDb 保持同口径，便于云函数与本地离线端一致合并。
function recTime(r) {
  return (r && (r.updatedAt || r.createdAt)) || 0;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function isBlankDb(db) {
  if (!db || typeof db !== 'object') return true;
  var hasPrograms = Array.isArray(db.programs) && db.programs.length > 0;
  var hasDays = Array.isArray(db.days) && db.days.length > 0;
  var hasRecords = Array.isArray(db.records) && db.records.length > 0;
  var hasCustom = Array.isArray(db.customLib) && db.customLib.length > 0;
  var hasBaselines = db.exerciseBaselines && Object.keys(db.exerciseBaselines).length > 0;
  var hasTomb = db.tomb && Object.keys(db.tomb).length > 0;
  return !hasPrograms && !hasDays && !hasRecords && !hasCustom && !hasBaselines && !hasTomb;
}

function mergeTomb(aTomb, bTomb) {
  var tomb = Object.assign({}, aTomb || {});
  var bt = bTomb || {};
  Object.keys(bt).forEach(function (id) {
    var t = Number(bt[id]) || 0;
    if (t > (Number(tomb[id]) || 0)) tomb[id] = t;
  });
  return tomb;
}

function mergeProfileAndRecords(local, remote) {
  if (!remote && !local) return null;
  if (!remote) return clone(local);
  if (!local) return clone(remote);

  var a = clone(local);
  var b = clone(remote);
  var aBlank = isBlankDb(a);
  var bBlank = isBlankDb(b);
  if (!aBlank && bBlank) return a;
  if (aBlank && !bBlank) return b;

  // 尚在选计划的新设备不会覆盖已有计划设备的配置。
  var aHasPlan = (a.days && a.days.length) || (a.programs && a.programs.length);
  var bHasPlan = (b.days && b.days.length) || (b.programs && b.programs.length);
  if (aHasPlan && !bHasPlan && !(b.records || []).length && !(b.tomb && Object.keys(b.tomb).length)) return a;
  if (bHasPlan && !aHasPlan && !(a.records || []).length && !(a.tomb && Object.keys(a.tomb).length)) return b;

  var tomb = mergeTomb(a.tomb, b.tomb);
  var byId = Object.create(null);
  (a.records || []).concat(b.records || []).forEach(function (r) {
    if (!r || !r.id) return;
    var cur = byId[r.id];
    if (!cur || recTime(r) >= recTime(cur)) byId[r.id] = r;
  });

  var records = Object.keys(byId)
    .map(function (id) { return byId[id]; })
    .filter(function (r) { return !(tomb[r.id] && tomb[r.id] >= recTime(r)); })
    .sort(function (x, y) {
      return (x.createdAt || 0) - (y.createdAt || 0) || (x.id < y.id ? -1 : 1);
    });

  var aCfg = Number(a.cfgAt) || 0;
  var bCfg = Number(b.cfgAt) || 0;
  var cfgSrc = aCfg >= bCfg ? a : b;

  return {
    version: cfgSrc.version || a.version || b.version || 4,
    daysVersion: cfgSrc.daysVersion || a.daysVersion || b.daysVersion || 1,
    params: cfgSrc.params || {},
    days: Array.isArray(cfgSrc.days) ? cfgSrc.days : [],
    customLib: Array.isArray(cfgSrc.customLib) ? cfgSrc.customLib : [],
    exerciseBaselines: cfgSrc.exerciseBaselines || {},
    goals: cfgSrc.goals || { pinned: [], periodOverrides: { week: null, month: null } },
    programs: Array.isArray(cfgSrc.programs) ? cfgSrc.programs : [],
    activeProgramId: cfgSrc.activeProgramId || null,
    onboarding: cfgSrc.onboarding || null,
    cfgAt: Math.max(aCfg, bCfg),
    records: records,
    tomb: tomb
  };
}

function mergeDraft(localDraft, localSavedAt, remoteDraft, remoteSavedAt) {
  var lt = Number(localSavedAt) || (localDraft && Number(localDraft.savedAt)) || 0;
  var rt = Number(remoteSavedAt) || (remoteDraft && Number(remoteDraft.savedAt)) || 0;
  if (lt === 0 && rt === 0) return { draft: null, savedAt: 0 };
  if (lt >= rt) return { draft: localDraft ? clone(localDraft) : null, savedAt: lt };
  return { draft: remoteDraft ? clone(remoteDraft) : null, savedAt: rt };
}

function diffRecords(remoteList, mergedList, tomb) {
  var remoteMap = Object.create(null);
  (remoteList || []).forEach(function (r) {
    if (r && r.id) remoteMap[r.id] = r;
  });
  var mergedMap = Object.create(null);
  var toUpsert = [];
  (mergedList || []).forEach(function (r) {
    if (!r || !r.id) return;
    mergedMap[r.id] = r;
    var prev = remoteMap[r.id];
    if (!prev || recTime(r) > recTime(prev) || JSON.stringify(r) !== JSON.stringify(prev)) {
      toUpsert.push(r);
    }
  });
  var toRemove = [];
  Object.keys(remoteMap).forEach(function (id) {
    if (!mergedMap[id] || (tomb && tomb[id] && tomb[id] >= recTime(remoteMap[id]))) {
      toRemove.push(id);
    }
  });
  return { toUpsert: toUpsert, toRemove: toRemove };
}

module.exports = {
  recTime: recTime,
  isBlankDb: isBlankDb,
  mergeProfileAndRecords: mergeProfileAndRecords,
  mergeDraft: mergeDraft,
  diffRecords: diffRecords
};
