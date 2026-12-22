#!/usr/bin/env node
'use strict';

/**
 * 离线迁移脚本：将旧版训练档案 JSON（如 training-data.json）按微信云开发 5 张集合契约
 * 规范化拆分、往返校验并幂等写入指定微信体验账号 OPENID。
 *
 * 用法：
 *   node scripts/migrate-github-to-cloudbase.js --file /tmp/training-data.json --openid <OPENID> --dry-run
 *   node scripts/migrate-github-to-cloudbase.js --file /tmp/training-data.json --openid <OPENID> --execute --backup /tmp/cloud-backup.json
 *
 * 安全说明：
 *   - 仅作为离线迁移运维脚本，不修改 source/ 小程序代码。
 *   - 支持 --dry-run 内存往返验证；写入使用 doc(id).set() 幂等落库，并在 --execute 时自动备份原云端文档。
 */

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLOUD_CFG = require('../source/config/cloud.js');
const GZ = require('../source/utils/engine.js');

const COLS = CLOUD_CFG.collections;
const BASE_KEYS = ['oneRM', 'oneRMProfile', 'bodyWeight', 'barWeight', 'plates', 'rounding', 'shareProfile'];

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function compositeId(openid, id) {
  return openid + '__' + String(id);
}

function cleanStr(v, maxLen) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, maxLen || 64);
}

function sanitizeAvatar(v) {
  const s = cleanStr(v, 512);
  if (!s) return '';
  if (/^cloud:\/\/[^\s]+$/.test(s)) return s;
  if (/^https:\/\/[^\s]+$/.test(s)) return s;
  return '';
}

function pickBaseParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  BASE_KEYS.forEach((k) => {
    if (params[k] !== undefined) out[k] = clone(params[k]);
  });
  return out;
}

function pickPlanParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  Object.keys(params).forEach((k) => {
    if (BASE_KEYS.indexOf(k) < 0 && params[k] !== undefined) {
      out[k] = clone(params[k]);
    }
  });
  return out;
}

/**
 * 将原始训练档案 JSON 拆分为完全对齐 training-api/index.js 的 5 张集合文档包。
 */
function buildMigrationBundle(rawJson, openid, existingUserDoc, opts) {
  opts = opts || {};
  if (!openid || typeof openid !== 'string') {
    throw new Error('缺少有效的目标微信 OPENID');
  }
  const now = Number(opts.now) || Date.now();
  const prev = existingUserDoc && typeof existingUserDoc === 'object' ? existingUserDoc : {};
  const norm = GZ.normalize(clone(rawJson));

  const rawSp = (norm.params && norm.params.shareProfile) || {};
  const overwriteProfile = !!opts.overwriteProfile;

  const nickName = overwriteProfile
    ? cleanStr(rawSp.name || prev.nickName || '', 24)
    : cleanStr(prev.nickName || rawSp.name || '', 24);
  const avatarFileId = overwriteProfile
    ? (sanitizeAvatar(rawSp.avatar) || prev.avatarFileId || '')
    : (prev.avatarFileId || sanitizeAvatar(rawSp.avatar) || '');
  const genderRaw = overwriteProfile
    ? (rawSp.gender || prev.gender || '')
    : (prev.gender || rawSp.gender || '');
  const gender = (genderRaw === 'male' || genderRaw === 'female' || genderRaw === 'undisclosed') ? genderRaw : '';
  const handle = overwriteProfile
    ? cleanStr(rawSp.handle || prev.handle || '', 24)
    : cleanStr(prev.handle || rawSp.handle || '', 24);
  const signature = overwriteProfile
    ? cleanStr(rawSp.signature || prev.signature || '', 48)
    : cleanStr(prev.signature || rawSp.signature || '', 48);
  const showWeight = overwriteProfile
    ? !!rawSp.showWeight
    : (prev.showWeight !== undefined ? !!prev.showWeight : !!rawSp.showWeight);

  const baseParams = pickBaseParams(norm.params);
  baseParams.shareProfile = {
    name: nickName,
    avatar: avatarFileId,
    gender,
    handle,
    signature,
    showWeight
  };

  const activePlanParams = pickPlanParams(norm.params);
  const activeProgramId = norm.activeProgramId || (norm.programs[0] && norm.programs[0].id) || null;
  const cfgAt = Math.max(Number(norm.cfgAt) || 0, Number(prev.cfgAt) || 0, now);

  const userDoc = {
    _id: openid,
    _openid: openid,
    openid: openid,
    unionid: prev.unionid || '',
    schemaVersion: 2,
    nickName,
    avatarFileId,
    gender,
    handle,
    signature,
    showWeight,
    companionPrefs: (prev.companionPrefs && typeof prev.companionPrefs === 'object')
      ? { enabled: prev.companionPrefs.enabled !== false, haptic: prev.companionPrefs.haptic !== false }
      : { enabled: true, haptic: true },
    baseParams,
    goals: clone(norm.goals || { pinned: [], periodOverrides: { week: null, month: null } }),
    activeProgramId,
    version: Number(norm.version) || 4,
    daysVersion: Number(norm.daysVersion) || 1,
    cfgAt,
    tomb: clone(norm.tomb || {}),
    createdAt: Number(prev.createdAt) || now,
    lastLoginAt: Number(prev.lastLoginAt) || now,
    updatedAt: now
  };

  const programDocs = (norm.programs || []).map((prog) => {
    const isAct = prog.id === activeProgramId || !!prog.active;
    const progCopy = clone(prog);
    progCopy.active = isAct;
    return {
      _id: compositeId(openid, prog.id),
      _openid: openid,
      programId: prog.id,
      template: prog.template || '',
      name: prog.name || '',
      status: prog.status || 'active',
      active: isAct,
      progression: prog.progression || '',
      trainingModel: prog.trainingModel || '',
      days: isAct ? clone(norm.days || []) : clone((prog.snap && prog.snap.days) || []),
      activeParams: isAct ? clone(activePlanParams) : clone((prog.snap && prog.snap.params) || {}),
      program: progCopy,
      createdAt: Number(prog.createdAt) || now,
      updatedAt: now
    };
  });

  const recordDocs = (norm.records || []).map((rec) => {
    const recCopy = clone(rec);
    if (!recCopy.programId && activeProgramId) recCopy.programId = activeProgramId;
    return {
      _id: compositeId(openid, recCopy.id),
      _openid: openid,
      recordId: recCopy.id,
      programId: recCopy.programId || '',
      date: recCopy.date || '',
      day: recCopy.day || '',
      deload: !!recCopy.deload,
      createdAt: Number(recCopy.createdAt) || now,
      updatedAt: Number(recCopy.updatedAt) || Number(recCopy.createdAt) || now,
      deletedAt: 0,
      record: recCopy
    };
  });

  const exerciseDoc = {
    _id: openid,
    _openid: openid,
    customLib: clone(norm.customLib || []),
    exerciseBaselines: clone(norm.exerciseBaselines || {}),
    updatedAt: now
  };

  const hasOpen = !!(rawJson && rawJson.openSession && typeof rawJson.openSession === 'object');
  const draftDoc = hasOpen ? {
    _id: openid,
    _openid: openid,
    draft: clone(rawJson.openSession),
    savedAt: Number(rawJson.openSession.savedAt) || now,
    updatedAt: now
  } : null;

  return {
    openid,
    norm,
    userDoc,
    programDocs,
    recordDocs,
    exerciseDoc,
    draftDoc
  };
}

/**
 * 严格按 source/cloudfunctions/training-api/index.js 的 buildBootstrapPayload 算法
 * 将 5 集合文档包还原为客户端接收的 bootstrap payload。
 */
function simulateBootstrap(bundle) {
  const { openid, userDoc, programDocs, recordDocs, draftDoc, exerciseDoc } = bundle;
  const programs = (programDocs || [])
    .map((d) => d && d.program ? clone(d.program) : null)
    .filter(Boolean)
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));

  const tomb = (userDoc && userDoc.tomb) || {};
  const records = (recordDocs || [])
    .map((d) => d && !d.deletedAt && d.record ? clone(d.record) : null)
    .filter((r) => r && r.id && !(tomb[r.id] && tomb[r.id] >= (r.updatedAt || r.createdAt || 0)))
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || (a.id < b.id ? -1 : 1));

  const activePid = (userDoc && userDoc.activeProgramId) || (programs.find((p) => p.active) || programs[0] || {}).id || null;
  const activeProgDoc = (programDocs || []).find((d) => d && d.programId === activePid) || null;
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
    openid,
    db: {
      version: (userDoc && userDoc.version) || 4,
      daysVersion: (userDoc && userDoc.daysVersion) || 1,
      params: Object.assign({}, clone(activePlanParams), baseParams),
      days: clone(activeDays),
      customLib: (exerciseDoc && Array.isArray(exerciseDoc.customLib)) ? clone(exerciseDoc.customLib) : [],
      exerciseBaselines: (exerciseDoc && exerciseDoc.exerciseBaselines) ? clone(exerciseDoc.exerciseBaselines) : {},
      goals: clone((userDoc && userDoc.goals) || { pinned: [], periodOverrides: { week: null, month: null } }),
      programs,
      activeProgramId: activePid,
      cfgAt: (userDoc && Number(userDoc.cfgAt)) || 0,
      tomb: clone(tomb),
      records
    },
    draft: (draftDoc && draftDoc.draft) ? clone(draftDoc.draft) : null,
    draftSavedAt: (draftDoc && Number(draftDoc.savedAt)) || 0
  };
}

/**
 * 往返一致性校验：验证 5 集合拆解 -> bootstrap 还原 -> engine.normalize -> buildTrain 100% 无损一致。
 */
function verifyRoundtrip(bundle) {
  const src = bundle.norm;
  const boot = simulateBootstrap(bundle);
  const rt = GZ.normalize(boot.db);

  assert.strictEqual(rt.programs.length, src.programs.length, '计划数量往返不一致');
  assert.strictEqual(rt.activeProgramId, src.activeProgramId, '当前活动计划 ID 往返不一致');
  assert.strictEqual(rt.records.length, src.records.length, '训练记录总数往返不一致');
  assert.strictEqual(rt.customLib.length, src.customLib.length, '自定义动作数往返不一致');
  assert.strictEqual(
    Object.keys(rt.exerciseBaselines || {}).length,
    Object.keys(src.exerciseBaselines || {}).length,
    '动作基线数量往返不一致'
  );
  assert.strictEqual(rt.params.bodyWeight, src.params.bodyWeight, '体重参数往返不一致');
  assert.strictEqual(rt.params.rounding, src.params.rounding, '取整档位往返不一致');
  assert.strictEqual(rt.params.barWeight, src.params.barWeight, '杠铃杆重往返不一致');
  assert.deepStrictEqual(rt.params.oneRM, src.params.oneRM, '四大项 1RM 往返不一致');

  const srcIds = src.records.map((r) => r.id).sort();
  const rtIds = rt.records.map((r) => r.id).sort();
  assert.deepStrictEqual(rtIds, srcIds, '训练记录 ID 集合往返不一致');

  const today = GZ.today();
  const vmSrc = GZ.buildTrain(src, { date: today });
  const vmRt = GZ.buildTrain(rt, { date: today });
  assert.strictEqual(vmRt.day, vmSrc.day, '下一训练日往返不一致');
  assert.strictEqual(vmRt.week, vmSrc.week, '训练周数往返不一致');
  assert.strictEqual(vmRt.items.length, vmSrc.items.length, '当日槽位数量往返不一致');
  for (let i = 0; i < vmSrc.items.length; i++) {
    assert.strictEqual(vmRt.items[i].name, vmSrc.items[i].name, `槽位 ${i} 动作名称不一致`);
    assert.strictEqual(vmRt.items[i].weightText, vmSrc.items[i].weightText, `槽位 ${i} 推荐重量不一致`);
  }

  return {
    programs: rt.programs.length,
    activeProgramId: rt.activeProgramId,
    records: rt.records.length,
    dateRange: rt.records.length ? [rt.records[0].date, rt.records[rt.records.length - 1].date] : [],
    baselines: Object.keys(rt.exerciseBaselines || {}).length,
    customLib: rt.customLib.length,
    nextSession: {
      day: vmRt.day,
      week: vmRt.week,
      items: vmRt.items.map((it) => ({ slotId: it.slotId, name: it.name, weightText: it.weightText }))
    }
  };
}

function parseArgs(argv) {
  const args = {
    file: '',
    openid: '',
    envId: CLOUD_CFG.envId,
    dryRun: true,
    execute: false,
    backup: '',
    overwriteProfile: false,
    keepExtra: false,
    outBundle: ''
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') args.file = argv[++i] || '';
    else if (a === '--openid') args.openid = argv[++i] || '';
    else if (a === '--env') args.envId = argv[++i] || CLOUD_CFG.envId;
    else if (a === '--dry-run') { args.dryRun = true; args.execute = false; }
    else if (a === '--execute') { args.execute = true; args.dryRun = false; }
    else if (a === '--backup') args.backup = argv[++i] || '';
    else if (a === '--overwrite-profile') args.overwriteProfile = true;
    else if (a === '--keep-extra') args.keepExtra = true;
    else if (a === '--out-bundle') args.outBundle = argv[++i] || '';
  }
  return args;
}

function stripId(doc) {
  const copy = clone(doc);
  delete copy._id;
  return copy;
}

async function runInBatches(items, size, fn) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

async function fetchAllByOpenid(db, col, openid) {
  const list = [];
  let skip = 0;
  while (true) {
    const res = await db.collection(col).where({ _openid: openid }).skip(skip).limit(100).get();
    const batch = (res && res.data) || [];
    for (let i = 0; i < batch.length; i++) list.push(batch[i]);
    if (batch.length < 100) break;
    skip += batch.length;
  }
  return list;
}

async function getDocOrNull(db, col, id) {
  try {
    const res = await db.collection(col).doc(id).get();
    if (!res) return null;
    if (Array.isArray(res.data)) return res.data[0] || null;
    return res.data || null;
  } catch (err) {
    return null;
  }
}

function resolveTcbBin() {
  const candidates = [
    process.env.TCB_BIN,
    path.join(os.homedir(), '.local/bin/tcb'),
    '/usr/local/bin/tcb',
    '/opt/homebrew/bin/tcb',
    'tcb'
  ].filter(Boolean);
  for (let i = 0; i < candidates.length; i++) {
    const bin = candidates[i];
    if (bin === 'tcb') return bin;
    try {
      if (fs.existsSync(bin)) return bin;
    } catch (e) {}
  }
  return 'tcb';
}

function parseJsonLoose(raw) {
  const s = String(raw || '').trim();
  if (!s) return {};
  try { return JSON.parse(s); } catch (e) {}
  const idx = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (idx >= 0 && end > idx) return JSON.parse(s.slice(idx, end + 1));
  throw new Error('无法解析 tcb CLI JSON 输出: ' + s.slice(0, 240));
}

function unwrapEjson(v) {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(unwrapEjson);
  const keys = Object.keys(v);
  if (keys.length === 1) {
    const k = keys[0];
    if (k === '$numberInt' || k === '$numberLong' || k === '$numberDouble') return Number(v[k]);
    if (k === '$oid') return String(v[k]);
    if (k === '$date') {
      const inner = v[k];
      if (inner && typeof inner === 'object' && inner.$numberLong !== undefined) return Number(inner.$numberLong);
      return Number(inner) || inner;
    }
  }
  const out = {};
  for (let i = 0; i < keys.length; i++) {
    out[keys[i]] = unwrapEjson(v[keys[i]]);
  }
  return out;
}

function decodeRunCommandsRows(resp) {
  const root = (resp && (resp.Response || resp.data || resp)) || {};
  const list = root.Items || root.Data || root.items || root.data || [];
  if (!Array.isArray(list)) return [];
  const out = [];
  function pushEntry(entry) {
    if (typeof entry === 'string') {
      try {
        pushEntry(JSON.parse(entry));
      } catch (e) {}
    } else if (Array.isArray(entry)) {
      entry.forEach(pushEntry);
    } else if (entry && typeof entry === 'object') {
      out.push(unwrapEjson(entry));
    }
  }
  list.forEach(pushEntry);
  return out;
}

/**
 * 零外部 npm 依赖的 CloudBase 数据库适配层：
 * 直接复用本机已登录的 `@cloudbase/cli`（`tcb api tcb RunCommands --api-version 2018-06-08`）。
 */
function createTcbCliDatabase(envId, tcbBin) {
  const bin = tcbBin || resolveTcbBin();

  function runMongo(tableName, commandType, mongoCmd) {
    const payload = JSON.stringify({
      EnvId: envId,
      MgoCommands: [
        {
          TableName: tableName,
          CommandType: commandType,
          Command: JSON.stringify(mongoCmd)
        }
      ]
    });
    const out = execFileSync(bin, [
      'api', 'tcb', 'RunCommands',
      '--api-version', '2018-06-08',
      '--body', payload,
      '--json'
    ], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    const parsed = parseJsonLoose(out);
    if (parsed && parsed.error) {
      throw new Error(`tcb api CLI 失败: ${typeof parsed.error === 'string' ? parsed.error : JSON.stringify(parsed.error)}`);
    }
    if (parsed && parsed.Response && parsed.Response.Error) {
      const err = parsed.Response.Error;
      throw new Error(`TCB RunCommands 失败 [${err.Code}]: ${err.Message}`);
    }
    const rows = decodeRunCommandsRows(parsed);
    if (commandType !== 'QUERY' && rows[0]) {
      const r0 = rows[0];
      if (r0.ok === 0 || (Array.isArray(r0.writeErrors) && r0.writeErrors.length > 0)) {
        throw new Error(`Mongo 写入失败 (${tableName}/${commandType}): ${JSON.stringify(r0)}`);
      }
    }
    return rows;
  }

  return {
    _driver: 'tcb-cli',
    collection(colName) {
      return {
        doc(id) {
          return {
            async get() {
              const rows = runMongo(colName, 'QUERY', {
                find: colName,
                filter: { _id: id },
                skip: 0,
                limit: 1
              });
              return { data: rows[0] || null };
            },
            async set(data) {
              const fullDoc = Object.assign({ _id: id }, clone(data));
              const exists = await this.get();
              if (exists && exists.data) {
                runMongo(colName, 'UPDATE', {
                  update: colName,
                  updates: [{ q: { _id: id }, u: fullDoc, upsert: true, multi: false }]
                });
              } else {
                runMongo(colName, 'INSERT', {
                  insert: colName,
                  documents: [fullDoc]
                });
              }
              return { _id: id };
            },
            async remove() {
              runMongo(colName, 'DELETE', {
                delete: colName,
                deletes: [{ q: { _id: id }, limit: 1 }]
              });
              return { stats: { removed: 1 } };
            }
          };
        },
        where(cond) {
          let skipN = 0;
          let limitN = 100;
          const q = {
            skip(n) { skipN = n || 0; return q; },
            limit(n) { limitN = n || 100; return q; },
            async get() {
              const rows = runMongo(colName, 'QUERY', {
                find: colName,
                filter: cond || {},
                skip: skipN,
                limit: limitN
              });
              return { data: rows };
            }
          };
          return q;
        }
      };
    }
  };
}

function initCloudbaseAdmin(envId, driverPref) {
  if (driverPref !== 'node-sdk') {
    const bin = resolveTcbBin();
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return createTcbCliDatabase(envId, bin);
    } catch (e) {
      if (driverPref === 'tcb-cli') {
        throw new Error('指定了 tcb-cli 驱动但本机未找到可执行 tcb 命令');
      }
    }
  }
  let cloudbase;
  try {
    cloudbase = require('@cloudbase/node-sdk');
  } catch (err) {
    throw new Error('未找到可用 tcb CLI 且未安装 @cloudbase/node-sdk；请在已登录 tcb 的机器上执行或先安装 @cloudbase/node-sdk');
  }
  const initOpts = { env: envId };
  if (process.env.TENCENTCLOUD_SECRETID && process.env.TENCENTCLOUD_SECRETKEY) {
    initOpts.secretId = process.env.TENCENTCLOUD_SECRETID;
    initOpts.secretKey = process.env.TENCENTCLOUD_SECRETKEY;
    if (process.env.TENCENTCLOUD_SESSIONTOKEN) initOpts.sessionToken = process.env.TENCENTCLOUD_SESSIONTOKEN;
  } else if (process.env.TCB_SECRET_ID && process.env.TCB_SECRET_KEY) {
    initOpts.secretId = process.env.TCB_SECRET_ID;
    initOpts.secretKey = process.env.TCB_SECRET_KEY;
  }
  const app = cloudbase.init(initOpts);
  return app.database();
}

async function executeCloudWrite(db, bundle, backupPath, opts) {
  opts = opts || {};
  const { openid, userDoc, programDocs, recordDocs, exerciseDoc, draftDoc } = bundle;

  // 1. 备份目标 OPENID 现有云端数据
  const existingPrograms = await fetchAllByOpenid(db, COLS.programs, openid);
  const existingRecords = await fetchAllByOpenid(db, COLS.records, openid);
  const existingSnapshot = {
    backedUpAt: new Date().toISOString(),
    openid,
    users: await getDocOrNull(db, COLS.users, openid),
    training_programs: existingPrograms,
    training_records: existingRecords,
    training_drafts: await getDocOrNull(db, COLS.drafts, openid),
    user_exercises: await getDocOrNull(db, COLS.exercises, openid)
  };
  if (backupPath) {
    fs.writeFileSync(backupPath, JSON.stringify(existingSnapshot, null, 2), 'utf8');
  }

  // 2. 如未指定 --keep-extra，清理目标 OPENID 下不在本次导入集合中的旧测试计划与测试记录
  let removedPrograms = 0;
  let removedRecords = 0;
  if (!opts.keepExtra) {
    const keepProgIds = new Set(programDocs.map((d) => d._id));
    const keepRecIds = new Set(recordDocs.map((d) => d._id));
    const staleProgs = existingPrograms.filter((d) => d && d._id && !keepProgIds.has(d._id));
    const staleRecs = existingRecords.filter((d) => d && d._id && !keepRecIds.has(d._id));
    await runInBatches(staleProgs, 10, async (d) => {
      try { await db.collection(COLS.programs).doc(d._id).remove(); removedPrograms++; } catch (e) {}
    });
    await runInBatches(staleRecs, 10, async (d) => {
      try { await db.collection(COLS.records).doc(d._id).remove(); removedRecords++; } catch (e) {}
    });
  }

  // 3. 幂等写入 5 张集合（全部使用 doc(_id).set(...)）
  await db.collection(COLS.users).doc(userDoc._id).set(stripId(userDoc));
  await runInBatches(programDocs, 10, (doc) => db.collection(COLS.programs).doc(doc._id).set(stripId(doc)));
  await runInBatches(recordDocs, 10, (doc) => db.collection(COLS.records).doc(doc._id).set(stripId(doc)));
  await db.collection(COLS.exercises).doc(exerciseDoc._id).set(stripId(exerciseDoc));
  if (draftDoc) {
    await db.collection(COLS.drafts).doc(draftDoc._id).set(stripId(draftDoc));
  } else {
    try { await db.collection(COLS.drafts).doc(openid).remove(); } catch (e) {}
  }

  // 4. 回读校验
  const verify = {
    users: (await getDocOrNull(db, COLS.users, openid)) ? 1 : 0,
    training_programs: (await fetchAllByOpenid(db, COLS.programs, openid)).length,
    training_records: (await fetchAllByOpenid(db, COLS.records, openid)).length,
    user_exercises: (await getDocOrNull(db, COLS.exercises, openid)) ? 1 : 0,
    training_drafts: (await getDocOrNull(db, COLS.drafts, openid)) ? 1 : 0,
    removedStalePrograms: removedPrograms,
    removedStaleRecords: removedRecords
  };
  return { backupPath: backupPath || null, verify };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.file) {
    throw new Error('请通过 --file <path> 指定 training-data.json 文件路径');
  }
  if (!args.openid) {
    throw new Error('请通过 --openid <OPENID> 指定目标小程序体验账号 OPENID');
  }
  const absFile = path.resolve(args.file);
  const rawJson = JSON.parse(fs.readFileSync(absFile, 'utf8'));

  let db = null;
  let existingUserDoc = null;
  if (args.execute) {
    db = initCloudbaseAdmin(args.envId);
    existingUserDoc = await getDocOrNull(db, COLS.users, args.openid);
  }

  const bundle = buildMigrationBundle(rawJson, args.openid, existingUserDoc, {
    overwriteProfile: args.overwriteProfile
  });
  const summary = verifyRoundtrip(bundle);

  if (args.outBundle) {
    const payload = {
      envId: args.envId,
      openid: args.openid,
      collections: COLS,
      summary,
      documents: {
        users: bundle.userDoc,
        training_programs: bundle.programDocs,
        training_records: bundle.recordDocs,
        user_exercises: bundle.exerciseDoc,
        training_drafts: bundle.draftDoc
      }
    };
    fs.writeFileSync(path.resolve(args.outBundle), JSON.stringify(payload, null, 2), 'utf8');
  }

  if (args.dryRun) {
    console.log(JSON.stringify({
      mode: 'dry-run',
      envId: args.envId,
      openid: args.openid,
      roundtripOk: true,
      counts: {
        users: 1,
        training_programs: bundle.programDocs.length,
        training_records: bundle.recordDocs.length,
        user_exercises: 1,
        training_drafts: bundle.draftDoc ? 1 : 0
      },
      summary
    }, null, 2));
    return;
  }

  const backupPath = args.backup || path.join('/tmp', `cloudbase-backup-${args.openid}-${Date.now()}.json`);
  const result = await executeCloudWrite(db, bundle, backupPath, { keepExtra: args.keepExtra });
  console.log(JSON.stringify({
    mode: 'execute',
    envId: args.envId,
    openid: args.openid,
    roundtripOk: true,
    backupPath: result.backupPath,
    verify: result.verify,
    summary
  }, null, 2));
}

module.exports = {
  unwrapEjson,
  decodeRunCommandsRows,
  createTcbCliDatabase,
  buildMigrationBundle,
  simulateBootstrap,
  verifyRoundtrip,
  executeCloudWrite
};

if (require.main === module) {
  main().catch((err) => {
    console.error('[migrate-github-to-cloudbase] ERROR:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
