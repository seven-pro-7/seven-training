'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'source');

// 1. 静态检查：WXSS 不含非 ASCII 类选择器，避免微信编译器报错
function checkWxssFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'preview' || e.name === 'cloudfunctions' || e.name === 'node_modules') continue;
      checkWxssFiles(full);
    } else if (e.name.endsWith('.wxss')) {
      const content = fs.readFileSync(full, 'utf8');
      const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '');
      const bad = stripped.match(/\.[a-zA-Z0-9_-]*[^\x00-\x7F]/g);
      assert.strictEqual(bad, null, `WXSS 包含非 ASCII 类选择器 (${full}): ${bad}`);
    }
  }
}
checkWxssFiles(SOURCE);

// 检查 app.json 的 tabBar 页面不被 wx.navigateTo 错误调用
const appJson = JSON.parse(fs.readFileSync(path.join(SOURCE, 'app.json'), 'utf8'));
const tabPages = new Set((appJson.tabBar.list || []).map((t) => '/' + t.pagePath));
function checkTabNav(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'preview' || e.name === 'cloudfunctions' || e.name === 'node_modules') continue;
      checkTabNav(full);
    } else if (e.name.endsWith('.js')) {
      const text = fs.readFileSync(full, 'utf8');
      const matches = text.matchAll(/wx\.navigateTo\(\{\s*url:\s*['"]([^'"]+)['"]/g);
      for (const m of matches) {
        const cleanUrl = m[1].split('?')[0];
        assert.ok(!tabPages.has(cleanUrl), `tabBar 页面不能用 wx.navigateTo (${full}): ${cleanUrl}`);
      }
    }
  }
}
checkTabNav(path.join(SOURCE, 'pages'));
checkTabNav(path.join(SOURCE, 'components'));

// 2. 验证云函数纯合并逻辑 sync-merge.js
const Merge = require('../source/cloudfunctions/training-sync/sync-merge.js');
const GZ = require('../source/utils/engine.js');

(function testCloudMerge() {
  const empty = GZ.normalize(GZ.emptyProfile());
  assert.strictEqual(Merge.isBlankDb(empty), true, '新空白档案应判定为空');

  // 场景 A：换机恢复（本地空 + 云端有数据）
  const remote = GZ.normalize(GZ.emptyProfile());
  GZ.startProgram(remote, GZ.templateDef(remote, 'machine_two'));
  remote.cfgAt = 1000;
  remote.records.push({ id: 'r1', programId: remote.activeProgramId, day: 'A', date: '2026-12-18', createdAt: 1000, updatedAt: 1000, entries: {} });
  const restored = Merge.mergeProfileAndRecords(empty, remote);
  assert.strictEqual(restored.programs.length, 1);
  assert.strictEqual(restored.records.length, 1);
  assert.strictEqual(restored.records[0].id, 'r1');

  // 场景 B：多端并发记录合并 + 删除墓碑防复活
  const devA = JSON.parse(JSON.stringify(remote));
  devA.records.push({ id: 'r2', programId: devA.activeProgramId, day: 'B', date: '2026-12-19', createdAt: 2000, updatedAt: 2000, entries: {} });
  devA.tomb = { r1: 3000 }; // A 删掉了 r1
  devA.records = devA.records.filter((r) => r.id !== 'r1');
  devA.cfgAt = 3000;

  const devB = JSON.parse(JSON.stringify(remote));
  devB.records.push({ id: 'r3', programId: devB.activeProgramId, day: 'A', date: '2026-12-20', createdAt: 2500, updatedAt: 2500, entries: {} });
  devB.cfgAt = 2500;

  const merged = Merge.mergeProfileAndRecords(devA, devB);
  const ids = merged.records.map((r) => r.id).sort();
  assert.deepStrictEqual(ids, ['r2', 'r3'], '合并后应保留两台设备新增记录且不复活已删除记录');

  const diff = Merge.diffRecords(devB.records, merged.records, merged.tomb);
  assert.deepStrictEqual(diff.toUpsert.map((r) => r.id), ['r2']);
  assert.deepStrictEqual(diff.toRemove, ['r1']);

  // 场景 C：草稿同步与清空裁决
  const d1 = Merge.mergeDraft({ day: 'A', savedAt: 100 }, 100, null, 200);
  assert.strictEqual(d1.draft, null, '更新的清空时间戳应覆盖旧草稿');
  const d2 = Merge.mergeDraft({ day: 'A', savedAt: 300 }, 300, null, 200);
  assert.strictEqual(d2.draft.day, 'A', '更新的草稿应胜出');
})();

// 3. 模拟微信小程序运行时，验证 5 个主页面在空白档案、18 套计划与云同步下零崩溃
function createMockWx(cloudHandler) {
  const storage = new Map();
  let networkCb = null;
  return {
    _storage: storage,
    _triggerNetwork(isConnected) { if (networkCb) networkCb({ isConnected }); },
    getStorageSync(k) { return storage.has(k) ? JSON.parse(JSON.stringify(storage.get(k))) : ''; },
    setStorageSync(k, v) { storage.set(k, JSON.parse(JSON.stringify(v))); },
    removeStorageSync(k) { storage.delete(k); },
    arrayBufferToBase64(buf) { return Buffer.from(buf).toString('base64'); },
    onNetworkStatusChange(fn) { networkCb = fn; },
    showToast() {},
    showModal(opts) { if (opts && opts.success) opts.success({ confirm: true }); },
    switchTab() {},
    getWindowInfo() {
      return { statusBarHeight: 59, screenWidth: 393, windowWidth: 393, windowHeight: 852 };
    },
    getMenuButtonBoundingClientRect() {
      return { top: 61, bottom: 93, height: 32, width: 87, left: 296, right: 383 };
    },
    navigateTo() {},
    navigateBack() {},
    showTabBar() {},
    hideTabBar() {},
    setClipboardData(opts) { if (opts && opts.success) opts.success(); },
    createSelectorQuery() {
      return {
        in() { return this; },
        select() { return this; },
        fields() { return this; },
        exec(cb) { cb([null]); }
      };
    },
    cloud: {
      _inited: null,
      init(opts) { this._inited = opts; },
      callFunction(opts) { return Promise.resolve({ result: cloudHandler(opts) }); }
    }
  };
}

let remoteState = { db: null, draft: null, draftSavedAt: 0 };
let cloudMode = 'ok';
const mockWx = createMockWx((opts) => {
  assert.strictEqual(opts.name, 'training-sync');
  if (cloudMode === 'missing_col') {
    return { ok: false, code: 'COLLECTION_MISSING', message: '集合未创建' };
  }
  if (cloudMode === 'offline') {
    return Promise.reject(new Error('request:fail timeout'));
  }
  const ev = opts.data || {};
  if (ev.action === 'sync') {
    const mergedDb = Merge.mergeProfileAndRecords(ev.db, remoteState.db);
    const mergedDraft = Merge.mergeDraft(ev.draft, ev.draftSavedAt, remoteState.draft, remoteState.draftSavedAt);
    remoteState.db = mergedDb;
    remoteState.draft = mergedDraft.draft;
    remoteState.draftSavedAt = mergedDraft.savedAt;
    return {
      ok: true,
      openid: 'oMockUser001',
      db: mergedDb,
      draft: mergedDraft.draft,
      draftSavedAt: mergedDraft.savedAt,
      stats: { upserted: 0, removed: 0 },
      serverTime: Date.now()
    };
  }
  return { ok: true, openid: 'oMockUser001' };
});

global.wx = mockWx;
const mockApp = { globalData: { gotoDay: null, editRecordId: null, shareRecordId: null, trainHost: null, openPlanPicker: false } };
global.getApp = () => mockApp;

const pageDefs = {};
let currentPageKey = '';
global.Page = (def) => { pageDefs[currentPageKey] = def; };
global.App = (def) => { Object.assign(mockApp, def); };

function instantiatePage(key, relPath) {
  currentPageKey = key;
  require(path.join(SOURCE, relPath));
  const def = pageDefs[key];
  const inst = Object.create(def);
  inst.data = JSON.parse(JSON.stringify(def.data || {}));
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((k) => {
      if (k.indexOf('.') >= 0) {
        const parts = k.split('.');
        let o = inst.data;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!o[parts[i]]) o[parts[i]] = {};
          o = o[parts[i]];
        }
        o[parts[parts.length - 1]] = patch[k];
      } else {
        inst.data[k] = patch[k];
      }
    });
    if (typeof cb === 'function') cb();
  };
  return inst;
}

async function runRuntimeChecks() {
  require(path.join(SOURCE, 'app.js'));
  mockApp.onLaunch();
  assert.strictEqual(mockWx.cloud._inited.env, 'training-d9gvlbjjx56e7d329');

  const store = require('../source/utils/store.js');
  const cloud = require('../source/utils/cloud.js');

  // 新用户默认为空白档案，不灌示例记录
  const initDb = store.load();
  assert.strictEqual(initDb.days.length, 0);
  assert.strictEqual(initDb.records.length, 0);

  // 实例化 5 个主页面并在空白档案下执行 onLoad + onShow
  const pages = {
    train: instantiatePage('train', 'pages/train/train.js'),
    plan: instantiatePage('plan', 'pages/plan/plan.js'),
    stats: instantiatePage('stats', 'pages/stats/stats.js'),
    review: instantiatePage('review', 'pages/review/review.js'),
    settings: instantiatePage('settings', 'pages/settings/settings.js')
  };

  Object.keys(pages).forEach((k) => {
    if (pages[k].onLoad) pages[k].onLoad();
    if (pages[k].onShow) pages[k].onShow();
  });

  assert.strictEqual(pages.train.data.vm, null);
  assert.strictEqual(pages.train.data.emptyState.kind, 'none');
  assert.ok(pages.train.data.companionSrc.startsWith('data:image/svg+xml;base64,'), '训练伙伴应编码为稳定 base64 SVG');
  assert.ok(pages.train.data.topInset >= 103, `自定义导航栏顶部安全区应避开灵动岛与微信胶囊(实际 ${pages.train.data.topInset})`);
  assert.strictEqual(pages.train.data.navTop, 61, '单动作页顶部返回栏应与微信胶囊顶边对齐');
  assert.strictEqual(pages.train.data.navHeight, 32);
  assert.strictEqual(pages.plan.data.mode, 'catalog');
  assert.strictEqual(pages.plan.data.catalogTotal, 18, '计划库应展示全部 18 套公开计划');
  assert.strictEqual(pages.plan.data.wizardOpen, true, '新用户进入计划库应默认展开两步推荐向导');
  assert.ok(pages.plan.data.wizResult && pages.plan.data.wizResult.matches.length > 0, '两步向导默认条件应给出推荐计划');
  assert.strictEqual(pages.stats.data.hasPlan, false);
  assert.strictEqual(pages.settings.data.hasPlan, false);

  // 两步首练推荐向导：校验 5 大目标 × 场地组合均正常返回
  for (const intent of pages.plan.data.wizardIntents) {
    pages.plan.onWizIntent({ currentTarget: { dataset: { v: intent.key } } });
    for (const pl of ['健身房', '在家']) {
      pages.plan.onWizPlace({ currentTarget: { dataset: { v: pl } } });
      const wr = pages.plan.data.wizResult;
      assert.ok(wr && (wr.matches.length > 0 || wr.related || wr.minFreq > 0), `两步向导无有效输出: ${intent.key} / ${pl}`);
    }
  }
  pages.plan.onWizPlace({ currentTarget: { dataset: { v: '健身房' } } });

  // 训练页 WXSS 回归防线：禁止旧版 .ex 双重 padding，确保主 CTA 吸底且撑满宽度
  const trainWxss = fs.readFileSync(path.join(SOURCE, 'pages/train/train.wxss'), 'utf8');
  assert.ok(!/\.ex\s*\{\s*padding:\s*28rpx/.test(trainWxss), 'train.wxss 不得残留旧版 .ex 双重 padding');
  assert.ok(/\.home-action\s*\{[^}]*position:\s*fixed/.test(trainWxss), 'train.wxss 主 CTA 容器应吸底固定在 tabBar 上方');
  assert.ok(/\.home-cta\s*\{[^}]*width:\s*100%/.test(trainWxss), 'train.wxss 主 CTA 按钮应撑满宽度兼容微信 button');

  // 逐套验收全部 18 套公开计划的训练伙伴文案、情绪、SVG 与非 GZCLP 零 T1/T2/T3 泄露
  const MiniCompanion = require('../source/utils/mini-companion.js');
  const allCatalog = GZ.templateCatalog();
  assert.strictEqual(allCatalog.length, 18);
  const allowedMoods = { idle: 1, listen: 1, happy: 1, surprise: 1, comfort: 1, sleep: 1 };
  for (const tpl of allCatalog) {
    const testDb = GZ.emptyProfile();
    testDb.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
    testDb.params.oneRMProfile = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
    const def = GZ.templateDef(testDb, tpl.id);
    GZ.startProgram(testDb, def);
    const testVm = GZ.buildTrain(testDb, { date: '2026-12-18' });
    assert.ok(testVm && testVm.items && testVm.items.length > 0, `${tpl.id} 应生成训练动作`);
    const first = testVm.items[0];
    const homeCue = MiniCompanion.buildHomeCue(testDb, testVm, { date: '2026-12-18', focusItem: first, started: false });
    const startedCue = MiniCompanion.buildHomeCue(testDb, testVm, { date: '2026-12-18', focusItem: first, started: true });
    const restCue = MiniCompanion.buildRestCue(testDb, testVm, first, 8, { date: '2026-12-18' });
    const exCue = MiniCompanion.buildExerciseCue(testDb, testVm, first, { date: '2026-12-18', screen: 'done' });
    const celCue = MiniCompanion.buildCelebrateCue(testDb, { logId: 'rec_' + tpl.id, adds: 1, weekDone: false }, { recordId: 'rec_' + tpl.id });

    [homeCue, startedCue, restCue, exCue, celCue].forEach((c) => {
      assert.ok(c && typeof c.text === 'string' && c.text.trim().length > 0, `${tpl.id} 伙伴文案不能为空`);
      assert.ok(allowedMoods[c.mood], `${tpl.id} 非法伙伴情绪: ${c.mood}`);
      assert.ok(c.src && c.src.startsWith('data:image/svg+xml;base64,'), `${tpl.id} 伙伴 SVG 编码失败`);
      assert.ok(!/undefined|NaN|\bnull\b/.test(c.text), `${tpl.id} 伙伴文案含异常占位: ${c.text}`);
      if (tpl.id !== 'gzclp') {
        assert.ok(!/\bT[123]\b/.test(c.text), `非 GZCLP 计划 ${tpl.id} 伙伴文案泄露 T1/T2/T3: ${c.text}`);
      }
    });
    assert.strictEqual(restCue.mood, 'listen', `${tpl.id} 休息最后 10 秒伙伴应切换 listen 提醒`);
    if (tpl.id !== 'gzclp') {
      testVm.items.forEach((it) => {
        assert.ok(!/^T[123]$/.test(it.badge || ''), `非 GZCLP 计划 ${tpl.id} 动作徽章泄露 ${it.badge}`);
      });
    }
  }
  const tap1 = MiniCompanion.nextTapMood('idle', 1);
  const tap2 = MiniCompanion.nextTapMood(tap1.mood, 1);
  assert.notStrictEqual(tap1.mood, tap2.mood, '点击训练伙伴应能轮换情绪');
  console.log('✓ 全部 18 套公开计划训练伙伴（首页/开练/休息/单动作/结算）逐套验收通过');

  // 遍历 18 套计划的详情预览
  for (const row of pages.plan.data.catalog) {
    pages.plan.openPreview({ currentTarget: { dataset: { id: row.id } } });
    assert.ok(pages.plan.data.preview && pages.plan.data.preview.days.length > 0, `预览失败: ${row.id}`);
  }

  // 选择一套计划开练（以 machine_two 为例）
  pages.plan.openPreview({ currentTarget: { dataset: { id: 'machine_two' } } });
  pages.plan.startSelectedPlan();
  assert.strictEqual(pages.plan.data.hasPlan, true);
  assert.strictEqual(pages.plan.data.activeProgram.template, 'machine_two');

  // 全部 5 个主页面切入有计划状态零报错
  Object.keys(pages).forEach((k) => pages[k].onShow());
  assert.ok(pages.train.data.vm && pages.train.data.vm.items.length > 0);
  assert.strictEqual(pages.stats.data.hasPlan, true);
  assert.strictEqual(pages.settings.data.hasPlan, true);

  // 手动同步并检查云端已保存
  const syncRes = await cloud.syncNow({ reason: 'manual' });
  assert.strictEqual(syncRes.ok, true);
  assert.ok(remoteState.db && remoteState.db.programs.length === 1);
  assert.strictEqual(cloud.statusSummary().state, 'synced');

  // 模拟开启第 2 套计划并验证独立性
  pages.plan.openPreview({ currentTarget: { dataset: { id: 'db_two' } } });
  pages.plan.startSelectedPlan();
  assert.strictEqual(store.load().programs.length, 2);
  const firstPid = store.load().programs[0].id;
  pages.plan.onSwitchProgram({ currentTarget: { dataset: { id: firstPid } } });
  assert.strictEqual(store.load().activeProgramId, firstPid);

  // 模拟云端缺集合时的降级状态提示
  cloudMode = 'missing_col';
  const missingRes = await cloud.syncNow({ reason: 'manual' });
  assert.strictEqual(missingRes.ok, false);
  assert.strictEqual(cloud.statusSummary().state, 'setup');
  assert.strictEqual(cloud.statusSummary().code, 'COLLECTION_MISSING');

  // 清理页面监听
  Object.keys(pages).forEach((k) => { if (pages[k].onUnload) pages[k].onUnload(); });
  console.log('小程序编译兼容、空白档案、18 套计划管理与微信云同步全链路验证通过');
}

runRuntimeChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
