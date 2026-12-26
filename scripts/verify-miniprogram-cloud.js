'use strict';

const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'source');
const CLOUD_CFG = require('../source/config/cloud.js');
const GZ = require('../source/utils/engine.js');
const Share = require('../source/utils/share.js');

// ==================== 1. 全仓静态合规与架构清理检查 ====================

// 1.1 历史 Web 归档、旧云函数与根 index.html 必须已彻底清除
[
  'source/preview',
  'training-web',
  'index.html',
  'source/cloudfunctions/training-sync'
].forEach((rel) => {
  assert.strictEqual(fs.existsSync(path.join(ROOT, rel)), false, `旧归档路径必须已彻底删除: ${rel}`);
});

// 1.2 静态扫描全仓库源码：禁止残留 GitHub 同步/PAT；source/ 内禁止 localStorage
function walkFiles(dir, ignoreDirs, onFile) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (ignoreDirs.has(e.name)) continue;
      walkFiles(full, ignoreDirs, onFile);
    } else {
      onFile(full);
    }
  }
}

walkFiles(ROOT, new Set(['.git', 'node_modules']), (file) => {
  if (file === __filename) return;
  if (!/\.(js|json|wxml|wxss|md|mdc)$/.test(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual(/api\.github\.com|github_pat_/.test(text), false, `仓库内禁止残留 GitHub 同步代码: ${path.relative(ROOT, file)}`);
});

walkFiles(SOURCE, new Set(['node_modules']), (file) => {
  if (!/\.(js|wxml|wxss)$/.test(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual(/\blocalStorage\b/.test(text), false, `小程序代码内禁止使用 localStorage: ${path.relative(ROOT, file)}`);
});

// 1.3 WXSS 不含非 ASCII 类选择器
walkFiles(SOURCE, new Set(['cloudfunctions', 'node_modules']), (file) => {
  if (!file.endsWith('.wxss')) return;
  const stripped = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = stripped.match(/\.[a-zA-Z0-9_-]*[^\x00-\x7F]/g);
  assert.strictEqual(bad, null, `WXSS 包含非 ASCII 类选择器 (${file}): ${bad}`);
});

// 1.4 设置页必须已升级为微信原生账号卡片、含「退出登录」且不含「注销账号」，并彻底移除手动 JSON 备份/恢复
{
  const settingsWxml = fs.readFileSync(path.join(SOURCE, 'pages/settings/settings.wxml'), 'utf8');
  const settingsJs = fs.readFileSync(path.join(SOURCE, 'pages/settings/settings.js'), 'utf8');
  assert.ok(settingsWxml.includes('open-type="chooseAvatar"'), '设置页应使用微信官方 open-type="chooseAvatar"');
  assert.ok(settingsWxml.includes('type="nickname"'), '设置页应使用微信官方 type="nickname"');
  assert.match(settingsWxml, /<input[^>]*data-k="heightCm"[^>]*bindblur="onParam"/);
  assert.ok(!fs.readFileSync(path.join(SOURCE, 'pages/onboarding/onboarding.wxml'), 'utf8').includes('heightCm'));
  assert.ok(settingsWxml.includes('退出登录'), '设置页应提供「退出登录」入口');
  assert.strictEqual(settingsWxml.includes('注销账号'), false, '设置页不得包含「注销账号」入口');
  assert.strictEqual(settingsJs.includes('注销账号'), false, '设置页 JS 不得包含「注销账号」逻辑');
  assert.strictEqual(settingsWxml.includes('备份与迁移'), false, '设置页必须已移除「备份与迁移」模块');
  assert.strictEqual(settingsWxml.includes('导入备份'), false, '设置页必须已移除手动 JSON 导入入口');
  assert.strictEqual(settingsJs.includes('exportJson'), false, '设置页 JS 必须已移除 exportJson');
  assert.strictEqual(settingsJs.includes('importJson'), false, '设置页 JS 必须已移除 importJson');
}

// 1.4.5 仅在登录成功后挂载头像与昵称控件
{
  const authWxml = fs.readFileSync(path.join(SOURCE, 'components/auth-sheet/auth-sheet.wxml'), 'utf8');
  assert.ok(authWxml.includes('open-type="chooseAvatar"'), 'auth-sheet 应使用微信原生 chooseAvatar');
  assert.ok(authWxml.includes('type="nickname"'), 'auth-sheet 应使用微信原生 nickname');
  const form = authWxml.match(/<view class="as-form" wx:if="{{profileStep}}">([\s\S]*?)<view class="as-err"/);
  assert.ok(form && form[1].includes('open-type="chooseAvatar"') && form[1].includes('type="nickname"'));
  assert.ok(authWxml.includes('bindtap="onLogin"') && authWxml.includes('继续浏览') && authWxml.includes('跳过，直接继续'));
  const settings = fs.readFileSync(path.join(SOURCE, 'pages/settings/settings.wxml'), 'utf8');
  assert.ok(/<block wx:if="{{signedIn}}">\s*<view class="sec-h">个人资料与分享名片[\s\S]+?type="nickname"/.test(settings));
  assert.ok(settings.includes('wx-av-guest mint-portrait') && authWxml.includes('as-portrait mint-portrait'));
  [
    'pages/onboarding/onboarding.wxml',
    'pages/plan/plan.wxml',
    'pages/stats/stats.wxml',
    'pages/train/train.wxml',
    'pages/settings/settings.wxml',
    'pages/library/library.wxml',
    'pages/session-detail/session-detail.wxml',
    'pages/session-edit/session-edit.wxml'
  ].forEach((rel) => {
    const wxml = fs.readFileSync(path.join(SOURCE, rel), 'utf8');
    assert.ok(wxml.includes('<auth-sheet'), `写操作页必须挂载 <auth-sheet>: ${rel}`);
  });
}

// 1.4.6 面向用户界面文案守卫：WXML 模板不得暴露云开发/云存储/集合/环境 ID 等研发术语
walkFiles(SOURCE, new Set(['cloudfunctions', 'node_modules']), (file) => {
  if (!file.endsWith('.wxml')) return;
  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual(
    /云开发|云存储|云数据库|云函数|严格隔离|training-d9g|OPENID|AppID/.test(text),
    false,
    `用户界面 WXML 不得暴露研发术语: ${path.relative(ROOT, file)}`
  );
});

// 1.5 app.json 路由与 tabBar 导航完整性检查
const appJson = JSON.parse(fs.readFileSync(path.join(SOURCE, 'app.json'), 'utf8'));
assert.strictEqual(appJson.usingComponents && appJson.usingComponents['auth-sheet'], '/components/auth-sheet/auth-sheet', 'app.json 应全局注册 auth-sheet 组件');
assert.strictEqual(appJson.usingComponents && appJson.usingComponents['exercise-stage'], '/components/exercise-stage/exercise-stage', 'app.json 应全局注册动态 exercise-stage 组件');

// 1.5.5 动态动作图解组件与全 113 动作 Canvas 渲染回归校验
{
  [
    'pages/train/train.wxml',
    'pages/exercise-detail/exercise-detail.wxml',
    'pages/library/library.wxml',
    'pages/plan/plan.wxml',
    'pages/onboarding/onboarding.wxml'
  ].forEach((rel) => {
    const file = path.join(SOURCE, rel);
    const wxml = fs.readFileSync(file, 'utf8').replace(/<include src="([^"]+)"\s*\/>/g,
      (_, src) => fs.readFileSync(path.resolve(path.dirname(file), src), 'utf8'));
    assert.ok(wxml.includes('<exercise-stage'), `页面应使用动态 <exercise-stage> 渲染动作图解: ${rel}`);
  });
  const Motion = require('../source/utils/exercise-motion.js');
  const SvgCanvas = require('../source/utils/svg-canvas.js');
  const noopCtx = () => {
    let calls = 0;
    const check = (...args) => {
      for (const a of args) {
        if (typeof a === 'number') assert.ok(Number.isFinite(a), 'Canvas 坐标不得为 NaN/Infinity');
      }
      calls++;
    };
    return {
      getCalls: () => calls,
      save: check, restore: check, translate: check, rotate: check, scale: check,
      beginPath: check, moveTo: check, lineTo: check, quadraticCurveTo: check, bezierCurveTo: check,
      closePath: check, arc: check, ellipse: check, fill: check, stroke: check, setLineDash: () => {},
      clearRect: check
    };
  };
  const ids = typeof Motion.ids === 'function' ? Motion.ids() : [];
  assert.ok(ids.length >= 100, '动作库应包含完整动态动作集合');
  let totalDrawCalls = 0;
  for (const id of ids) {
    const ctx = noopCtx();
    SvgCanvas.renderMotionToCanvas(ctx, Motion.frameInner(id, 0.7), 240, 170);
    assert.ok(ctx.getCalls() > 0, `动作 ${id} 动态帧应产出 Canvas 绘制指令`);
    totalDrawCalls += ctx.getCalls();
  }
  assert.ok(totalDrawCalls > 10000, '全部动作应产生充足矢量绘制调用');
}
const tabPages = (appJson.tabBar && appJson.tabBar.list || []).map((t) => t.pagePath);
assert.deepStrictEqual(tabPages, ['pages/train/train', 'pages/plan/plan', 'pages/stats/stats'], '底部 tabBar 应收敛为 3 Tab');
assert.ok(appJson.pages.includes('pages/onboarding/onboarding'));
assert.ok(appJson.pages.includes('pages/exercise-detail/exercise-detail'));
assert.ok(appJson.pages.includes('pages/settings/settings'));
assert.ok(!appJson.pages.includes('pages/review/review'));

const registered = new Set(appJson.pages);
const tabSet = new Set(tabPages);
[path.join(SOURCE, 'pages'), path.join(SOURCE, 'components')].forEach((dir) => {
  walkFiles(dir, new Set(['node_modules']), (f) => {
    if (!f.endsWith('.js')) return;
    const src = fs.readFileSync(f, 'utf8');
    const re = /wx\.(navigateTo|redirectTo|reLaunch|switchTab)\(\s*\{\s*url:\s*['"]\/(pages\/[^'"?]+)/g;
    let m;
    while ((m = re.exec(src))) {
      const method = m[1], target = m[2];
      assert.ok(registered.has(target), `${path.relative(ROOT, f)} 跳转到未注册页面: ${target}`);
      if (method === 'switchTab') assert.ok(tabSet.has(target), `${path.relative(ROOT, f)} switchTab 目标不是 Tab: ${target}`);
      if (method === 'navigateTo') assert.ok(!tabSet.has(target), `${path.relative(ROOT, f)} navigateTo 不能跳 Tab 页: ${target}`);
    }
  });
});

// ==================== 2. 内存仿真微信云开发后端（5 张集合 + 云存储 + 真实 training-api 云函数） ====================

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function createMockCloudServer() {
  const cols = {};
  Object.values(CLOUD_CFG.collections).forEach((name) => { cols[name] = new Map(); });
  const files = new Map();
  const deletedFiles = [];
  let currentOpenid = 'oWeChatUser_Alpha_1001';
  let currentUnionid = 'uUnion_Alpha_1001';
  let mode = 'ok'; // 'ok' | 'missing_col' | 'offline'

  function ensureCol(name) {
    if (mode === 'missing_col' || !cols[name]) {
      const err = new Error(`collection.get:fail -502005 database collection not exists: ${name}`);
      err.errCode = -502005;
      throw err;
    }
    return cols[name];
  }

  function matchWhere(doc, cond) {
    return Object.keys(cond || {}).every((k) => doc[k] === cond[k]);
  }

  function createQuery(name, cond, order, skipN, limitN) {
    return {
      where(c) { return createQuery(name, Object.assign({}, cond, c), order, skipN, limitN); },
      orderBy(field, dir) { return createQuery(name, cond, { field, dir: dir || 'asc' }, skipN, limitN); },
      skip(n) { return createQuery(name, cond, order, n, limitN); },
      limit(n) { return createQuery(name, cond, order, skipN, n); },
      async count() {
        const map = ensureCol(name);
        let total = 0;
        for (const doc of map.values()) if (matchWhere(doc, cond)) total += 1;
        return { total };
      },
      async get() {
        const map = ensureCol(name);
        let arr = [];
        for (const doc of map.values()) if (matchWhere(doc, cond)) arr.push(clone(doc));
        if (order) {
          arr.sort((a, b) => {
            const av = a[order.field] || 0;
            const bv = b[order.field] || 0;
            if (av === bv) return 0;
            return order.dir === 'desc' ? (bv > av ? 1 : -1) : (av > bv ? 1 : -1);
          });
        }
        const s = skipN || 0;
        const l = limitN || 100;
        return { data: arr.slice(s, s + l) };
      },
      async remove() {
        const map = ensureCol(name);
        let removed = 0;
        for (const [k, doc] of Array.from(map.entries())) {
          if (matchWhere(doc, cond)) {
            map.delete(k);
            removed += 1;
          }
        }
        return { stats: { removed } };
      }
    };
  }

  const fakeWxServerSdk = {
    DYNAMIC_CURRENT_ENV: 'DYNAMIC_CURRENT_ENV',
    init() {},
    getWXContext() {
      return { OPENID: currentOpenid, UNIONID: currentUnionid, APPID: 'wx_mock_appid' };
    },
    database() {
      return {
        collection(name) {
          return {
            doc(id) {
              return {
                async get() {
                  const map = ensureCol(name);
                  if (!map.has(id)) {
                    throw new Error(`document.get:fail document with _id ${id} does not exist`);
                  }
                  return { data: clone(map.get(id)) };
                },
                async set({ data }) {
                  const map = ensureCol(name);
                  if (data && Object.prototype.hasOwnProperty.call(data, '_id')) {
                    const err = new Error('document.set:fail -501007 invalid parameters. 不能更新_id的值');
                    err.errCode = -501007;
                    throw err;
                  }
                  const next = Object.assign({ _id: id }, clone(data));
                  map.set(id, next);
                  return { _id: id };
                },
                async update({ data }) {
                  const map = ensureCol(name);
                  if (data && Object.prototype.hasOwnProperty.call(data, '_id')) {
                    const err = new Error('document.update:fail -501007 invalid parameters. 不能更新_id的值');
                    err.errCode = -501007;
                    throw err;
                  }
                  if (!map.has(id)) throw new Error(`document with _id ${id} does not exist`);
                  const next = Object.assign({}, map.get(id), clone(data), { _id: id });
                  map.set(id, next);
                  return { stats: { updated: 1 } };
                },
                async remove() {
                  const map = ensureCol(name);
                  const existed = map.delete(id);
                  return { stats: { removed: existed ? 1 : 0 } };
                }
              };
            },
            where(cond) { return createQuery(name, cond || {}, null, 0, 100); }
          };
        }
      };
    },
    async deleteFile({ fileList }) {
      const list = Array.isArray(fileList) ? fileList : [];
      list.forEach((fid) => {
        if (files.has(fid)) files.delete(fid);
        deletedFiles.push(fid);
      });
      return { fileList: list.map((fileID) => ({ fileID, status: 0 })) };
    }
  };

  // 拦截 require('wx-server-sdk') 加载真实的 source/cloudfunctions/training-api/index.js
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return fakeWxServerSdk;
    return origLoad.apply(this, arguments);
  };
  let trainingApi;
  try {
    trainingApi = require('../source/cloudfunctions/training-api/index.js');
  } finally {
    Module._load = origLoad;
  }

  let holdNextGate = null;
  return {
    cols,
    files,
    deletedFiles,
    setUser(openid, unionid) {
      currentOpenid = openid;
      currentUnionid = unionid || '';
    },
    setMode(m) { mode = m; },
    holdNextCall() {
      let releaseFn;
      const promise = new Promise((resolve) => { releaseFn = resolve; });
      holdNextGate = { promise, entered: null };
      const enteredPromise = new Promise((resolve) => { holdNextGate.entered = resolve; });
      return {
        waitUntilEntered: () => enteredPromise,
        release: () => releaseFn()
      };
    },
    async callFunction(opts) {
      assert.strictEqual(opts.name, CLOUD_CFG.functionName, '云函数调用名必须为 training-api');
      if (mode === 'offline') {
        throw new Error('cloud.callFunction:fail request:fail timeout');
      }
      const res = await trainingApi.main(clone(opts.data || {}), {});
      if (holdNextGate) {
        const g = holdNextGate;
        holdNextGate = null;
        if (g.entered) g.entered();
        await g.promise;
      }
      return { result: clone(res) };
    },
    async uploadFile({ cloudPath, filePath }) {
      if (mode === 'offline') {
        throw new Error('cloud.uploadFile:fail network offline');
      }
      if (mode === 'no_bucket') {
        const err = new Error('errCode: -501000 | errMsg: Storage bucket not found. STORAGE_BUCKET_NOT_FOUND');
        err.errCode = -501000;
        throw err;
      }
      const fileID = `cloud://${CLOUD_CFG.envId}.mock-bucket/${cloudPath}`;
      files.set(fileID, { cloudPath, filePath, openid: currentOpenid, uploadedAt: Date.now() });
      return { fileID, statusCode: 204 };
    }
  };
}

const cloudServer = createMockCloudServer();

// ==================== 3. 模拟微信小程序端侧运行时 ====================

function createMockWx(server) {
  const storage = new Map();
  let networkCb = null;
  return {
    _storage: storage,
    _triggerNetwork(isConnected) { if (networkCb) networkCb({ isConnected }); },
    getStorageSync(k) { return storage.has(k) ? clone(storage.get(k)) : ''; },
    setStorageSync(k, v) { storage.set(k, clone(v)); },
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
    getFileSystemManager() {
      return {
        readFileSync() { return 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='; }
      };
    },
    compressImage(opts) { if (opts && opts.success) opts.success({ tempFilePath: opts.src }); },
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
      callFunction(opts) { return server.callFunction(opts); },
      uploadFile(opts) { return server.uploadFile(opts); }
    }
  };
}

const mockWx = createMockWx(cloudServer);
global.wx = mockWx;
const mockApp = { globalData: { gotoDay: null, editRecordId: null, shareRecordId: null, trainHost: null, openPlanPicker: false } };
global.getApp = () => mockApp;

const pageDefs = {};
const compDefs = {};
let currentPageKey = '';
let currentCompKey = '';
global.Page = (def) => { pageDefs[currentPageKey] = def; };
global.Component = (def) => { compDefs[currentCompKey] = def; };
global.App = (def) => { Object.assign(mockApp, def); };

function instantiateComponent(key, relPath, eventHandlers) {
  currentCompKey = key;
  if (!compDefs[key]) require(path.join(SOURCE, relPath));
  const def = compDefs[key];
  const inst = Object.create(def.methods || {});
  inst.data = clone(def.data || {});
  inst.properties = {};
  Object.keys(def.properties || {}).forEach((pk) => {
    const pv = def.properties[pk];
    inst.properties[pk] = pv && typeof pv === 'object' && 'value' in pv ? clone(pv.value) : null;
  });
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((k) => { inst.data[k] = patch[k]; });
    if (typeof cb === 'function') cb();
  };
  inst.triggerEvent = function (name, detail) {
    if (eventHandlers && typeof eventHandlers[name] === 'function') {
      eventHandlers[name]({ detail: detail || {} });
    }
  };
  return inst;
}

function instantiatePage(key, relPath) {
  currentPageKey = key;
  if (!pageDefs[key]) require(path.join(SOURCE, relPath));
  const def = pageDefs[key];
  const inst = Object.create(def);
  inst.data = clone(def.data || {});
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

function loginSheet(page) {
  assert.strictEqual(page.data.authSheet.show, true);
  const sheet = instantiateComponent('auth-sheet', 'components/auth-sheet/auth-sheet.js', {
    success: (e) => page.onAuthSuccess(e),
    close: (e) => page.onAuthClose(e)
  });
  Object.assign(sheet.properties, page.data.authSheet);
  compDefs['auth-sheet'].observers.show.call(sheet, true);
  return sheet;
}

function browse(page, method, dataset) {
  page[method]({ currentTarget: { dataset } });
  const sheet = loginSheet(page);
  assert.strictEqual(sheet.properties.allowGuest, true, method + ' 应允许继续浏览');
  sheet.onSecondary();
  assert.strictEqual(page.data.authSheet.show, false);
}

async function runRuntimeChecks() {
  require(path.join(SOURCE, 'app.js'));
  mockApp.onLaunch();
  assert.strictEqual(mockWx.cloud._inited.env, CLOUD_CFG.envId);

  const store = require('../source/utils/store.js');
  const cloud = require('../source/utils/cloud.js');

  // 3.0 冷启动未登录游客态：不静默调 auth.login、不建云端文档，可无障碍浏览首练推荐与 18 套计划目录
  mockApp.onShow();
  await new Promise((r) => setTimeout(r, 15));
  assert.strictEqual(cloud.isSignedIn(), false, '首次冷启动默认应为未登录游客态');
  assert.strictEqual(cloudServer.cols.users.size, 0, '未登录冷启动绝不应静默写入云端 users 集合');
  assert.strictEqual(cloud.statusSummary().state, 'logged_out');

  const pages = {
    train: instantiatePage('train', 'pages/train/train.js'),
    plan: instantiatePage('plan', 'pages/plan/plan.js'),
    stats: instantiatePage('stats', 'pages/stats/stats.js'),
    settings: instantiatePage('settings', 'pages/settings/settings.js'),
    onboarding: instantiatePage('onboarding', 'pages/onboarding/onboarding.js')
  };
  Object.keys(pages).forEach((k) => {
    if (pages[k].onLoad) pages[k].onLoad({});
    if (pages[k].onShow) pages[k].onShow();
  });

  // 未登录态：设置页展示未登录引导卡片；游客可正常浏览首练推荐与动作图解
  assert.strictEqual(pages.settings.data.signedIn, false, '未登录态设置页应展示未登录卡片');
  assert.strictEqual(pages.train.data.vm, null);
  assert.strictEqual(pages.train.data.emptyState.kind, 'none');
  assert.ok(pages.onboarding.data.goals.length >= 5);
  assert.strictEqual(pages.onboarding.data.authSheet.show, false, '进入首练不主动弹窗');
  pages.onboarding.onRestore();
  const restoreSheet = loginSheet(pages.onboarding);
  assert.strictEqual(restoreSheet.properties.allowGuest, false);
  restoreSheet.onCancel();
  assert.strictEqual(cloud.isSignedIn(), false, '恢复记录也必须经过用户确认登录');
  pages.onboarding.onPickGoal({ currentTarget: { dataset: { v: 'strength' } } });
  loginSheet(pages.onboarding).onCancel();
  assert.strictEqual(pages.onboarding.data.goal, '', '关闭弹窗不执行挂起操作');
  browse(pages.onboarding, 'onPickGoal', { v: 'muscle' });
  assert.strictEqual(pages.onboarding.data.goal, 'muscle');
  pages.onboarding.onGoalNext();
  for (const [k, v] of [['place', '健身房'], ['frequency', 3], ['experience', '零基础']]) {
    pages.onboarding.onAnswer({ currentTarget: { dataset: { k, v } } });
  }
  pages.onboarding.onMatch();
  assert.strictEqual(pages.onboarding.data.authSheet.show, false, '首练选择继续浏览后不再逐步打断');
  assert.strictEqual(pages.onboarding.data.screen, 'weights');
  pages.onboarding.onManualLoad();
  assert.strictEqual(pages.onboarding.data.screen, 'result');
  assert.strictEqual(pages.onboarding.data.personalized, false);
  assert.ok(pages.onboarding.data.plan && pages.onboarding.data.planDays.length > 0);
  pages.onboarding.onOpenGuide({ currentTarget: { dataset: { name: pages.onboarding.data.planDays[0].slots[0].name } } });
  assert.ok(pages.onboarding.data.guideSheet && pages.onboarding.data.guideSheet.src);
  pages.onboarding.onCloseGuide();

  // 未登录态写操作拦截：点击「开始训练」或修改设置参数均拉起 <auth-sheet> 且绝不写库
  pages.onboarding.onStartPlan();
  assert.strictEqual(pages.onboarding.data.authSheet.show, true, '未登录点击开始训练应弹出 auth-sheet');
  assert.strictEqual(store.load().programs.length, 0, '未登录拦截后本地不应写入计划');
  assert.strictEqual(cloudServer.cols.training_programs.size, 0, '未登录拦截后云端不应写入计划');
  const startSheet = loginSheet(pages.onboarding);
  assert.strictEqual(startSheet.properties.allowGuest, false);
  startSheet.onSecondary();
  assert.strictEqual(pages.onboarding.data.authSheet.show, false);

  const blurParam = (k, value) => pages.settings.onParam({ currentTarget: { dataset: { k } }, detail: { value } });
  for (const key of ['barWeight', 'rounding']) {
    blurParam(key, Number(pages.settings.data.p[key]).toFixed(2));
    assert.strictEqual(pages.settings.data.authSheet.show, false, '未编辑的默认参数不能挂起保存');
  }
  blurParam('bodyWeight', '75');
  assert.strictEqual(pages.settings.data.authSheet.show, true, '未登录修改底座参数应弹出 auth-sheet');
  assert.notStrictEqual(store.load().params.bodyWeight, 75, '未登录拦截后底座参数不得被改写');
  pages.settings.onAuthClose();
  blurParam('heightCm', '');
  assert.strictEqual(pages.settings.data.authSheet.show, false);
  blurParam('heightCm', '172.5');
  assert.strictEqual(pages.settings.data.authSheet.show, true);
  pages.settings.onAuthClose();
  assert.strictEqual(store.load().params.heightCm, null);

  assert.ok(pages.train.data.companionSrc.startsWith('data:image/svg+xml;base64,'));
  assert.strictEqual(pages.train.data.topInset, 107, '单页顶部同时避让状态栏（59 + 48）和胶囊（93 + 10）');
  assert.strictEqual(pages.plan.data.catalogTotal, 18);

  browse(pages.stats, 'goMe', {});
  assert.ok(!pages.stats.onSeg && !('seg' in pages.stats.data));
  browse(pages.plan, 'onWizPlace', { v: '健身房' });
  pages.plan.onQuery({ detail: { value: '器' } });
  assert.strictEqual(pages.plan.data.authSheet.show, false, '计划页继续浏览后搜索不重复弹窗');
  pages.plan.onQuery({ detail: { value: '器械' } });
  assert.strictEqual(pages.plan.data.authSheet.show, false, '同一次搜索不应逐字打断输入');
  pages.plan.onQuery({ detail: { value: '' } });
  pages.plan.openPreview({ currentTarget: { dataset: { id: 'machine_two' } } });
  assert.strictEqual(pages.plan.data.authSheet.show, false);
  assert.strictEqual(cloudServer.cols.users.size, 0, '游客浏览和取消均不创建账号');

  // 3.1 先登录，再选填头像昵称，最后自动续行一次开启计划
  pages.plan.startSelectedPlan();
  assert.strictEqual(pages.plan.data.authSheet.show, true, '未登录在计划库点开启计划应弹出 auth-sheet');
  assert.strictEqual(store.load().programs.length, 0);

  const authSheetFull = loginSheet(pages.plan);
  assert.strictEqual(authSheetFull.data.profileStep, false);
  authSheetFull.onPickAvatar({ detail: { avatarUrl: 'wxfile://ignored.jpg' } });
  authSheetFull.onNickInput({ detail: { value: '登录前不采集' } });
  assert.strictEqual(authSheetFull.data.tempAvatarPath + authSheetFull.data.nickName, '');
  cloudServer.setMode('offline');
  await authSheetFull.onLogin();
  assert.ok(authSheetFull.data.errorText && !authSheetFull.data.profileStep && !cloud.isSignedIn());
  cloudServer.setMode('normal');
  const loginEvents = [];
  const off = cloud.subscribe((_st, evt) => { if (evt.type === 'start') loginEvents.push(evt.reason); });
  await Promise.all([authSheetFull.onLogin(), authSheetFull.onLogin()]);
  assert.strictEqual(cloud.isSignedIn(), true);
  assert.strictEqual(authSheetFull.data.profileStep, true);
  assert.strictEqual(store.load().programs.length, 0, '资料选择前暂不启动计划');
  assert.strictEqual(cloudServer.files.size, 0);
  authSheetFull.onPickAvatar({ detail: { avatarUrl: 'wxfile://auth_sheet_avatar_alpha.jpg' } });
  authSheetFull.onNickInput({ detail: { value: '铁馆阿七' } });
  await authSheetFull.onSaveProfile();
  authSheetFull.onCancel();
  off();
  assert.deepStrictEqual(loginEvents, ['login', 'profile'], '双击和资料保存不重复登录');
  await cloud.flushPending();

  assert.strictEqual(cloud.isSignedIn(), true, '授权登录后应进入已登录态');
  assert.strictEqual(store.getAccountId(), 'oWeChatUser_Alpha_1001');
  assert.strictEqual(pages.plan.data.authSheet.show, false, '授权完成后 auth-sheet 应自动关闭');
  assert.strictEqual(store.load().programs.length, 1, '授权完成后应自动续行被拦截的 startSelectedPlan');
  assert.strictEqual(cloudServer.cols.users.get('oWeChatUser_Alpha_1001').nickName, '铁馆阿七', 'auth-sheet 昵称应同步写入云端 users');
  assert.ok(
    cloudServer.cols.users.get('oWeChatUser_Alpha_1001').avatarFileId.includes('/avatars/oWeChatUser_Alpha_1001/'),
    'auth-sheet 选择的微信头像应自动上传至云存储'
  );
  console.log('✓ 未登录游客拦截 + auth-sheet 头像昵称授权登录并自动续行写操作验收通过');

  // 18 套公开计划训练伙伴全覆盖（零非 GZCLP T1/T2/T3 泄露）
  const MiniCompanion = require('../source/utils/mini-companion.js');
  const allCatalog = GZ.templateCatalog();
  assert.strictEqual(allCatalog.length, 18);
  const allowedMoods = { idle: 1, listen: 1, happy: 1, surprise: 1, comfort: 1, sleep: 1 };
  for (const tpl of allCatalog) {
    const testDb = GZ.emptyProfile();
    testDb.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
    testDb.params.oneRMProfile = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
    GZ.startProgram(testDb, GZ.templateDef(testDb, tpl.id));
    const testVm = GZ.buildTrain(testDb, { date: '2026-12-18' });
    const first = testVm.items[0];
    [
      MiniCompanion.buildHomeCue(testDb, testVm, { date: '2026-12-18', focusItem: first, started: false }),
      MiniCompanion.buildHomeCue(testDb, testVm, { date: '2026-12-18', focusItem: first, started: true }),
      MiniCompanion.buildRestCue(testDb, testVm, first, 8, { date: '2026-12-18' }),
      MiniCompanion.buildExerciseCue(testDb, testVm, first, { date: '2026-12-18', screen: 'done' }),
      MiniCompanion.buildCelebrateCue(testDb, { logId: 'rec_' + tpl.id, adds: 1, weekDone: false }, { recordId: 'rec_' + tpl.id })
    ].forEach((c) => {
      assert.ok(c && c.text.trim().length > 0 && allowedMoods[c.mood]);
      assert.ok(c.src && c.src.startsWith('data:image/svg+xml;base64,'));
      assert.ok(!/undefined|NaN|\bnull\b/.test(c.text));
      if (tpl.id !== 'gzclp') assert.ok(!/\bT[123]\b/.test(c.text));
    });
  }
  console.log('✓ 全部 18 套公开计划训练伙伴验收通过');

  // 3.3 已登录态卡片点组、未完成补填、进度矩阵 is-doing 与完成首练
  ['train', 'plan', 'stats', 'settings'].forEach((k) => pages[k].onShow());
  assert.strictEqual(pages.settings.data.signedIn, true, '登录后设置页应切换为已登录账号卡片');

  function saveMissWithZeros() {
    const sheet = pages.train.data.missSheet;
    assert.strictEqual(sheet.ready, false, '空白组不能默认为实际 0 次');
    sheet.rows.forEach(({ i, reps }) => {
      if (reps === '') pages.train.onMissPick({ currentTarget: { dataset: { i } }, detail: { value: '0' } });
    });
    assert.strictEqual(pages.train.data.missSheet.ready, true, '明确填写 0 次后允许保存');
    pages.train.onMissSave();
    assert.strictEqual(pages.train.data.missSheet, null);
    assert.deepStrictEqual(pages.train.entry(sheet.slot).groups.map((g) => g.reps),
      sheet.rows.map((row) => Number(row.reps)), '补齐空白组不改已有次数');
  }
  const firstSlotId = pages.train.data.qm.slot;
  pages.train.onQmDot({ currentTarget: { dataset: { slot: firstSlotId, i: 0 } } });
  assert.strictEqual(pages.train.data.qm.done, 1, '点击当前组只记一组');
  pages.train.openMore({ currentTarget: { dataset: { slot: firstSlotId } } });
  pages.train.onMoreAction({ currentTarget: { dataset: { action: 'actual' } } });
  saveMissWithZeros();

  pages.plan.onShow();
  assert.strictEqual((pages.plan.data.vm.rows || []).some((r) => (r.cells || []).some((c) => c.isDoing)), true);

  // 将草稿与计划刷新入云，确认写入 training_programs 与 training_drafts
  const flushDraft = await cloud.flushPending();
  assert.strictEqual(flushDraft.ok, true);
  assert.strictEqual(cloudServer.cols.training_programs.size, 1, 'training_programs 应落库 1 套计划文档');
  assert.ok(cloudServer.cols.training_drafts.get('oWeChatUser_Alpha_1001').draft, 'training_drafts 应保存进行中草稿');

  function submitReadyTraining(previousRecords) {
    const { home, result, celebrate } = pages.train.data;
    assert.strictEqual(home.mode, 'ready', '补齐最后一项进入待提交态');
    assert.strictEqual(home.showFoot, true);
    assert.ok(!result && !celebrate, '提交前不得提前结算');
    assert.strictEqual(store.load().records.length, previousRecords);
    pages.train.onSubmit();
    assert.strictEqual(store.load().records.length, previousRecords + 1);
  }

  function selectLastReps(it) {
    if (!it.dots[it.sets - 1].amrap) return;
    const picker = pages.train.data.lastSet;
    assert.strictEqual(picker.slot, it.slotId);
    assert.strictEqual(picker.reps, '');
    const target = { dataset: { slot: it.slotId } };
    pages.train.onQmGateReps({ currentTarget: target, detail: { value: String(picker.value) } });
    pages.train.onQmGateSave({ currentTarget: target });
  }

  // 完成第一练
  pages.train.bw = '60';
  pages.train.data.vm.items.filter((it) => !it.logged).forEach((it) => {
    assert.strictEqual(pages.train.data.qm.slot, it.slotId);
    pages.train.onQmAll({ currentTarget: { dataset: { slot: it.slotId } } });
    selectLastReps(it);
  });
  submitReadyTraining(0);
  assert.ok(pages.train.data.result && pages.train.data.result.anatomySrc);

  // 刷新增量队列，确认 training_records 落库 1 条文档且 training_drafts 已清空
  const flushRec = await cloud.flushPending();
  assert.strictEqual(flushRec.ok, true);
  assert.strictEqual(cloudServer.cols.training_records.size, 1, 'training_records 应增量落库 1 条记录文档');
  assert.strictEqual(cloudServer.cols.training_drafts.has('oWeChatUser_Alpha_1001'), false, '提交训练后 training_drafts 文档应自动清空');

  // 数据首页只提交首页所需字段。复盘日志和周期目标进入独立页才加载。
  pages.stats.onShow();
  assert.ok(pages.stats.data.lifetime.sessions && !pages.stats.data.weekGroups && !pages.stats.data.periodCards);
  const exDetailPage = instantiatePage('exercise-detail', 'pages/exercise-detail/exercise-detail.js');
  exDetailPage.onLoad({ name: encodeURIComponent(pages.train.data.vm.items[0].name) });
  assert.strictEqual(exDetailPage.data.kpis.length, 4);
  assert.ok(exDetailPage.data.recent.length >= 1);

  // 档案级身体资料：可清空，错误输入不覆盖原值，不写入名片或计划。
  pages.settings.onShow();
  blurParam('heightCm', '50');
  assert.strictEqual(store.load().params.heightCm, 50);
  blurParam('heightCm', '260');
  await cloud.flushPending();
  assert.strictEqual(store.load().params.heightCm, 260);
  blurParam('heightCm', '');
  await cloud.flushPending();
  assert.strictEqual(cloudServer.cols.users.get(store.getAccountId()).baseParams.heightCm, null);
  blurParam('bodyWeight', '68.5');
  assert.strictEqual(store.load().params.bodyWeight, 68.5);
  assert.strictEqual(store.load().records[0].bw, 60);
  blurParam('heightCm', '172.56');
  for (const invalid of ['49.9', '260.1', '170cm']) blurParam('heightCm', invalid);
  assert.strictEqual(pages.settings.data.p.heightCm, 172.6);
  cloudServer.setMode('offline');
  await pages.settings.onProfileGender({ detail: { value: '2' } });
  await cloud.updateProfile({ companionPrefs: { enabled: false, haptic: true } });
  cloudServer.setMode('ok');
  await cloud.flushPending();
  const alphaBody = cloudServer.cols.users.get(store.getAccountId());
  assert.strictEqual(alphaBody.baseParams.bodyWeight, 68.5);
  assert.strictEqual(alphaBody.baseParams.heightCm, 172.6);
  assert.strictEqual(alphaBody.gender, 'female', '离线修改其他偏好不能丢失待同步性别');
  assert.strictEqual(alphaBody.showWeight, false);
  assert.ok(!('heightCm' in alphaBody.baseParams.shareProfile));
  for (const baseParams of [{}, { heightCm: 261 }]) {
    const { result } = await cloudServer.callFunction({
      name: CLOUD_CFG.functionName, data: { action: 'user.updateBaseParams', payload: { baseParams } }
    });
    assert.ok(result.ok);
    assert.strictEqual(cloudServer.cols.users.get(store.getAccountId()).baseParams.heightCm, 172.6);
  }

  // 3.4 微信头像云存储上传 + 更换自动删旧文件 + 昵称更新 + share.profile() 白名单校验
  pages.settings.onShow();
  await pages.settings.onChooseAvatar({ detail: { avatarUrl: 'wxfile://tmp_avatar_1.jpg' } });
  const userDoc1 = cloudServer.cols.users.get('oWeChatUser_Alpha_1001');
  assert.ok(userDoc1.avatarFileId && userDoc1.avatarFileId.startsWith(`cloud://${CLOUD_CFG.envId}.mock-bucket/avatars/oWeChatUser_Alpha_1001/`), '头像应上传至微信云存储并写入 users.avatarFileId');
  const firstAvatarFileId = userDoc1.avatarFileId;
  assert.strictEqual(Share.profile(store.load().params.shareProfile).avatar, firstAvatarFileId, 'share.profile() 应合法保留 cloud:// fileID');

  // 二次更换头像 -> 自动清理旧云存储文件
  await new Promise((r) => setTimeout(r, 5));
  await pages.settings.onChooseAvatar({ detail: { avatarUrl: 'wxfile://tmp_avatar_2.png' } });
  const userDoc2 = cloudServer.cols.users.get('oWeChatUser_Alpha_1001');
  assert.notStrictEqual(userDoc2.avatarFileId, firstAvatarFileId);
  assert.ok(cloudServer.deletedFiles.includes(firstAvatarFileId), '更换头像时云函数应自动清理旧云存储头像');
  assert.strictEqual(cloudServer.files.has(firstAvatarFileId), false);
  assert.strictEqual(cloudServer.files.has(userDoc2.avatarFileId), true);

  await pages.settings.onProfile({ currentTarget: { dataset: { k: 'name' } }, detail: { value: '力量小七' } });
  await cloud.flushPending();
  assert.strictEqual(cloudServer.cols.users.get('oWeChatUser_Alpha_1001').nickName, '力量小七');

  // 校验 statusSummary 面向用户展示的 label/detail 不泄露云开发环境 ID 或 OPENID
  const stSynced = cloud.statusSummary();
  assert.strictEqual(stSynced.detail.includes(CLOUD_CFG.envId), false, 'statusSummary.detail 不得暴露云开发环境 ID');
  assert.strictEqual(stSynced.detail.includes('云开发'), false, 'statusSummary.detail 不得出现研发术语');

  // 模拟 STORAGE_BUCKET_NOT_FOUND：头像自动无感降级为压缩 data:image/ 内联头像并安全存入 users，且不阻断体验
  cloudServer.setMode('no_bucket');
  await pages.settings.onChooseAvatar({ detail: { avatarUrl: 'wxfile://tmp_avatar_fallback.png' } });
  const userDocFallback = cloudServer.cols.users.get('oWeChatUser_Alpha_1001');
  assert.ok(userDocFallback.avatarFileId && userDocFallback.avatarFileId.startsWith('data:image/png;base64,'), '无存储桶时头像应自动降级为内联头像并保存成功');
  cloudServer.setMode('ok');
  // 切回正常云存储头像以继续验证后续多账号隔离与云存储文件保留
  await pages.settings.onChooseAvatar({ detail: { avatarUrl: 'wxfile://tmp_avatar_3.png' } });
  console.log('✓ 微信头像上传、存储桶不可用自动降级、旧文件清理与面向用户文案验收通过');

  // 3.5 自定义动作库写入 user_exercises + 开启第 2 套计划
  const dbBeforeEx = store.load();
  dbBeforeEx.customLib.push({ name: '单臂绳索划船', mode: 'weighted', equip: '器械', role: 'assist', muscles: ['背'] });
  store.save(dbBeforeEx);
  pages.plan.openPreview({ currentTarget: { dataset: { id: 'db_two' } } });
  pages.plan.startSelectedPlan();
  await cloud.flushPending();
  assert.strictEqual(cloudServer.cols.training_programs.size, 2, '用户 A 应在 training_programs 独立存储 2 套计划文档');
  assert.strictEqual(store.load().params.heightCm, 172.6);
  for (const doc of cloudServer.cols.training_programs.values()) {
    assert.ok(!('heightCm' in doc.activeParams) && !(doc.program.snap && 'heightCm' in doc.program.snap.params));
  }
  assert.strictEqual(cloudServer.cols.user_exercises.get('oWeChatUser_Alpha_1001').customLib.length, 1, '自定义动作应落库 user_exercises');

  // 3.6 弱网/地下室离线队列：断网期新增并删除一条记录，恢复网络后自动 flushOps 增量收敛
  cloudServer.setMode('offline');
  const dbOff = store.load();
  const offlineRec = GZ.saveRecord(dbOff, {
    date: '2026-12-20',
    day: dbOff.days[0].id,
    entries: { [dbOff.days[0].slots[0].id]: { v: 10, w: 12, done: 3 } },
    createdAt: Date.now()
  });
  store.save(dbOff);
  const offlineFlush = await cloud.flushPending();
  assert.strictEqual(offlineFlush.ok, false);
  assert.ok(store.loadOps().length > 0, '断网期增量操作应留在当前 openid 的离线队列中');
  assert.strictEqual(cloudServer.cols.training_records.size, 1, '断网期云端尚未收到新记录');

  // 恢复联网 -> 触发微信网络恢复回调自动补传
  cloudServer.setMode('ok');
  mockWx._triggerNetwork(true);
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(store.loadOps().length, 0, '恢复联网后离线队列应自动清空');
  assert.strictEqual(cloudServer.cols.training_records.size, 2, '断网期新增记录应自动补传到 training_records');

  // 再删掉这条记录并验证增量删除
  const dbDel = store.load();
  GZ.deleteRecord(dbDel, offlineRec.id);
  store.save(dbDel);
  await cloud.flushPending();
  const activeAlphaRecs = Array.from(cloudServer.cols.training_records.values()).filter((r) => r._openid === 'oWeChatUser_Alpha_1001' && !r.deletedAt);
  assert.strictEqual(activeAlphaRecs.length, 1, '增量删除后云端应保留 1 条有效记录（被删记录软删标记）');
  console.log('✓ 弱网离线队列与联网自动补传验收通过');

  // 3.6.5 在途同步竞态回归测试：模拟记组草稿 syncNow 仍在途中时完成整节训练出战报，旧云端快照绝不得回滚覆盖新记录或错删 record.save
  {
    const progIdRace = store.load().programs[0].id;
    const raceDraft1 = {
      day: 'B1',
      date: '2026-12-22',
      programId: progIdRace,
      entries: {
        T1_OHP: { w: 40, v: 5, groups: [{ reps: 5, weight: 40 }] }
      }
    };
    store.saveOpen(raceDraft1);
    const gate = cloudServer.holdNextCall();
    const inFlightPromise = cloud.syncNow({ reason: 'draft_race' });
    await gate.waitUntilEntered();

    // 在途请求尚未返回时，用户继续记完动作（覆盖 draft.save）并完成整节训练写入 record.save（clearDraft: true）
    const raceDraft2 = {
      day: 'B1',
      date: '2026-12-22',
      programId: progIdRace,
      entries: {
        T1_OHP: { w: 40, v: 5, groups: [{ reps: 5, weight: 40 }, { reps: 5, weight: 40 }, { reps: 5, weight: 40 }] }
      }
    };
    store.saveOpen(raceDraft2);
    const dbRace = store.load();
    const raceDayId = dbRace.days[0].id;
    const raceSlotId = dbRace.days[0].slots[0].id;
    const raceRec = GZ.saveRecord(dbRace, {
      date: '2026-12-22',
      day: raceDayId,
      entries: {
        [raceSlotId]: {
          v: 5,
          w: 40,
          done: 3,
          groups: [{ reps: 5, weight: 40 }, { reps: 5, weight: 40 }, { reps: 5, weight: 40 }]
        }
      },
      createdAt: Date.now()
    });
    store.save(dbRace);
    store.saveOpen(null, { fromCloud: true, savedAt: Date.now() });

    // 放行第一条返回旧快照的在途请求（旧快照里没有 race_b1_20261222，且仍有旧草稿）
    gate.release();
    await inFlightPromise;
    // 等待 finally 自动补发把新入队的 record.save 同步完
    await new Promise((r) => setTimeout(r, 40));
    await cloud.flushPending();

    const dbAfterRace = store.load();
    assert.ok(
      dbAfterRace.records.some((r) => r.id === raceRec.id),
      '旧在途草稿响应绝不得回滚冲掉刚刚完成的训练记录'
    );
    assert.strictEqual(store.loadOpen(), null, '完成训练后本地草稿不得被旧响应复活');
    assert.ok(
      cloudServer.cols.training_records.has(`oWeChatUser_Alpha_1001__${raceRec.id}`),
      '新入队的 record.save 不得被旧队头切片误删，必须完整落盘云端 training_records'
    );
    const draftDocAfterRace = cloudServer.cols.training_drafts.get('oWeChatUser_Alpha_1001');
    assert.ok(!draftDocAfterRace || !draftDocAfterRace.draft, 'record.save(clearDraft:true) 应原子清掉云端草稿');

    // 清理测试记录以保持后续账号切换断言基准一致
    const dbCleanRace = store.load();
    GZ.deleteRecord(dbCleanRace, raceRec.id);
    store.save(dbCleanRace);
    await cloud.flushPending();
    console.log('✓ 在途同步竞态回归验收通过（旧快照不覆盖新战报、record.save 不丢）');
  }

  const alphaRecId = activeAlphaRecs[0].recordId;
  const alphaProgId = store.load().programs[0].id;
  const alphaAvatarId = cloudServer.cols.users.get('oWeChatUser_Alpha_1001').avatarFileId;

  // 3.7 设置页「退出登录」-> 保持云端 5 张集合与头像完整保留 -> 仅微信登录路径（账号 B）-> 重新登录账号 A 无损恢复
  pages.settings.onShow();
  const syncGate = cloudServer.holdNextCall();
  const oldSync = cloud.syncNow({ reason: 'manual' });
  await syncGate.waitUntilEntered();
  const waitingSync = cloud.flushPending();
  const upload = mockWx.cloud.uploadFile;
  let releaseAvatar;
  mockWx.cloud.uploadFile = () => new Promise(resolve => {
    releaseAvatar = () => resolve({ fileID: 'cloud://mock/old.jpg' });
  });
  const oldAvatar = pages.settings.onChooseAvatar({ detail: { avatarUrl: 'wxfile://old.jpg' } });
  mockWx.cloud.uploadFile = upload;
  pages.train.note = '上一账号的备注';
  pages.settings.onLogout();
  syncGate.release();
  releaseAvatar();
  assert.ok((await oldSync).cancelled && (await waitingSync).cancelled);
  await oldAvatar;
  pages.train.onHide();
  assert.strictEqual(pages.train.note, '');
  assert.strictEqual(store.loadOpen(), null);
  assert.strictEqual(store.loadOps().length, 0, '迟到的上传和页面隐藏不得写入游客队列');
  assert.strictEqual(pages.settings.data.avatarUploading, false);
  assert.strictEqual(cloud.isSignedIn(), false, '退出登录后 cloud.isSignedIn() 应为 false');
  assert.strictEqual(pages.settings.data.signedIn, false, '退出登录后设置页应立即切换回未登录态');
  assert.strictEqual(pages.settings.data.p.heightCm, null);
  assert.strictEqual(pages.settings.data.p.bodyWeight, null);
  assert.strictEqual(pages.settings.data.profile.gender, '');
  assert.strictEqual(store.getAccountId(), '', '退出登录后应解绑当前 openid 回到匿名分区');
  assert.strictEqual(store.load().programs.length, 0, '退出登录后本地匿名视图应清空');
  assert.strictEqual(pages.train.data.vm, null, '退出登录后训练页应自动刷新为空白只读态');
  assert.ok(cloudServer.cols.users.has('oWeChatUser_Alpha_1001'), '退出登录绝不得删除云端 users 文档');
  assert.strictEqual(cloudServer.cols.training_programs.size, 2, '退出登录绝不得删除云端 training_programs');
  assert.strictEqual(cloudServer.files.has(alphaAvatarId), true, '退出登录绝不得删除云存储头像');

  // 退出后切前台 onShow 不得静默重新登录
  mockApp.onShow();
  await new Promise((r) => setTimeout(r, 15));
  assert.strictEqual(cloud.isSignedIn(), false, '退出登录后切回前台不得静默重新登录');

  // 授权路径二（账号 B 仅微信登录，跳过头像昵称，自动续行首练向导开启计划）
  cloudServer.setUser('oWeChatUser_Beta_2002', 'uUnion_Beta_2002');
  const firstVisit = instantiatePage('onboarding', 'pages/onboarding/onboarding.js');
  firstVisit.onLoad({});
  pages.train.onHide();
  firstVisit.onPickGoal({ currentTarget: { dataset: { v: 'strength' } } });
  const firstLogin = loginSheet(firstVisit);
  await firstLogin.onLogin();
  assert.strictEqual(store.load().params.heightCm, null);
  assert.strictEqual(store.load().params.bodyWeight, null);
  assert.strictEqual(Share.profile(store.load().params.shareProfile).gender, '');
  assert.strictEqual(firstLogin.data.profileStep, true);
  assert.strictEqual(firstVisit.data.authSheet.show, true);
  firstLogin.onCancel();
  assert.strictEqual(firstVisit.data.goal, 'strength', '关闭可选资料后仍应续行最初点选的目标');
  firstVisit.onGoalNext();
  assert.strictEqual(firstVisit.data.screen, 'conditions');
  assert.strictEqual(firstVisit.data.authSheet.show, false, '已登录用户后续操作不重复弹窗');
  assert.strictEqual(store.load().programs.length, 0);
  firstVisit.onUnload();
  cloud.logout();
  pages.onboarding.onStartPlan();
  assert.strictEqual(pages.onboarding.data.authSheet.show, true, '退出后触发写操作应重新弹出 auth-sheet');
  const authSheetLite = loginSheet(pages.onboarding);
  await authSheetLite.onLogin();
  assert.strictEqual(authSheetLite.data.profileStep, true);
  authSheetLite.onSecondary();
  authSheetLite.onSecondary();
  await cloud.flushPending();
  assert.strictEqual(cloud.isSignedIn(), true);
  assert.strictEqual(store.getAccountId(), 'oWeChatUser_Beta_2002');
  assert.strictEqual(store.load().programs.length, 1, '仅微信登录后应自动续行 onboarding.onStartPlan 创建 1 套计划');
  assert.strictEqual(store.load().records.length, 0, '账号 B 不得看到账号 A 的训练记录');
  assert.strictEqual(store.load().customLib.length, 0, '账号 B 不得看到账号 A 的自定义动作');
  assert.strictEqual(Share.profile(store.load().params.shareProfile).avatar, '', '账号 B 不得看到账号 A 的云存储头像');
  assert.ok(mockWx._storage.has('training_db_v2_oWeChatUser_Alpha_1001'), '账号 A 本地分区缓存应独立保留');
  assert.ok(mockWx._storage.has('training_db_v2_oWeChatUser_Beta_2002'), '账号 B 应使用独立本地分区缓存');
  console.log('✓ 设置页「退出登录」（保留云端 5 集合与头像）+ 仅微信登录快捷路径自动续行验收通过');

  // 越权防护测试：账号 B 试图通过云函数删除账号 A 的记录或修改账号 A 的计划
  await cloudServer.callFunction({
    name: CLOUD_CFG.functionName,
    data: { action: 'record.delete', payload: { recordId: alphaRecId } }
  });
  await cloudServer.callFunction({
    name: CLOUD_CFG.functionName,
    data: { action: 'program.setActive', payload: { programId: alphaProgId } }
  });
  const alphaRecAfterAttack = cloudServer.cols.training_records.get(`oWeChatUser_Alpha_1001__${alphaRecId}`);
  assert.ok(alphaRecAfterAttack && !alphaRecAfterAttack.deletedAt, '账号 B 绝对无法删除账号 A 的云端记录');

  // 账号 B 建立自己的头像，随后执行彻底重置账号，验证只清 B、丝毫不影响 A
  const betaAvatarId = await cloud.uploadAvatar('wxfile://beta_avatar.jpg');
  assert.ok(typeof betaAvatarId === 'string' && betaAvatarId.includes('/avatars/oWeChatUser_Beta_2002/'));
  await cloud.updateProfile({ avatarFileId: betaAvatarId });
  await cloud.flushPending();

  const resetB = await cloud.resetAccount({ clearProfile: true });
  assert.strictEqual(resetB.ok, true);
  assert.strictEqual(cloudServer.files.has(betaAvatarId), false, '账号 B 重置后应删除 B 的云存储头像');
  assert.strictEqual(cloudServer.files.has(alphaAvatarId), true, '账号 B 重置绝不得删除账号 A 的云存储头像');

  // 退出账号 B 后，账号 A 重新登录 -> 100% 无损恢复账号 A 的 2 套计划、1 条有效记录、自定义动作与微信资料
  cloud.logout();
  cloudServer.setUser('oWeChatUser_Alpha_1001', 'uUnion_Alpha_1001');
  pages.onboarding.onStartPlan();
  const returning = loginSheet(pages.onboarding);
  await returning.onLogin();
  assert.strictEqual(returning.data.profileStep, false, '资料完整的老用户不再次询问头像和昵称');
  assert.strictEqual(pages.onboarding.data.authSheet.show, false);
  assert.strictEqual(pages.onboarding._authPending, null, '恢复旧计划后应清除游客阶段的开练操作');
  const dbA2 = store.load();
  assert.strictEqual(dbA2.params.heightCm, 172.6);
  assert.strictEqual(dbA2.params.bodyWeight, 68.5);
  assert.strictEqual(dbA2.records[0].bw, 60, '换账号恢复后仍保留训练日的实测体重');
  assert.strictEqual(dbA2.params.shareProfile.gender, 'female');
  assert.strictEqual(pages.settings.data.p.heightCm, 172.6);
  assert.strictEqual(pages.settings.data.genderIdx, 2);
  console.log('✓ 身体资料设置、云端同步、换计划与跨账号隔离恢复验收通过');
  assert.strictEqual(dbA2.programs.length, 2, '切回账号 A 应完整恢复 2 套计划');
  assert.strictEqual(dbA2.records.length, 1, '切回账号 A 应完整恢复 1 条有效记录');
  assert.strictEqual(dbA2.customLib.length, 1, '切回账号 A 应完整恢复自定义动作');
  assert.strictEqual(Share.profile(dbA2.params.shareProfile).name, '力量小七');
  assert.strictEqual(Share.profile(dbA2.params.shareProfile).avatar, alphaAvatarId);
  console.log('✓ 双微信账号同设备退出/切换、防越权与 5 集合/云存储/本地分区严格隔离验收通过');

  // 3.75 Web 100% 对齐页面级契约验收（M1 34 条趋势/复盘/目标 + M2 今天收口 + M3 计划对齐 + DESIGN.md 色板审计）
  // M2：今天模块收口（无日常底部常驻按钮、missBuffer 草稿暂存恢复、celebrate -> finish 流转、下次预告）
  pages.train.onShow();
  assert.strictEqual(pages.train.data.home.showFoot, false, 'M2: 日常记组态首页不得显示多余常驻底部按钮 home-cta');
  const m2SlotId = pages.train.data.vm.items[0].slotId;
  pages.train.openMissSheet({ currentTarget: { dataset: { slot: m2SlotId } } });
  assert.ok(pages.train.data.missSheet && pages.train.data.missSheet.rows.length > 0, 'M2: 打开未完成弹窗应生成组行');
  pages.train.onMissPick({ currentTarget: { dataset: { i: 0 } }, detail: { value: '2' } });
  pages.train.closeMissSheet();
  assert.strictEqual(pages.train.data.missSheet, null, 'M2: 关闭未完成弹窗后 sheet 应隐藏');
  pages.train.openMissSheet({ currentTarget: { dataset: { slot: m2SlotId } } });
  assert.strictEqual(String(pages.train.data.missSheet.rows[0].reps), '2', 'M2: 重新打开未完成弹窗应自动恢复 missBuffer 草稿');
  saveMissWithZeros();
  assert.strictEqual(pages.train.entry(m2SlotId).groups[0].reps, 2, 'M2: 恢复的次数应写入实做组');
  assert.strictEqual(pages.train._missBuffer[m2SlotId], undefined, 'M2: 保存后该槽位 missBuffer 应清空');
  // 更多 → 按目标完成，带 + 的末组先选实际次数；待提交时仍可撤销并重新录入。
  const remaining = pages.train.data.vm.items.slice(1);
  remaining.forEach((it) => {
    const { slotId, sets } = it;
    pages.train.openMore({ currentTarget: { dataset: { slot: slotId } } });
    pages.train.onMoreAction({ currentTarget: { dataset: { action: 'all' } } });
    selectLastReps(it);
    assert.strictEqual(pages.train.entry(slotId).groups.length, sets, '按目标完成应一次补齐所有未记组');
    assert.strictEqual(pages.train.data.groupEditor, null);
  });
  assert.strictEqual(pages.train.data.home.mode, 'ready');
  assert.strictEqual(pages.train.data.home.showFoot, true);
  const lastItem = remaining.at(-1);
  const lastGroup = { slot: lastItem.slotId, i: lastItem.sets - 1 };
  const lastEvent = { currentTarget: { dataset: lastGroup } };
  const completed = pages.train.entry(lastGroup.slot).groups;
  pages.train.onQmDot(lastEvent);
  assert.strictEqual(pages.train.data.home.showFoot, false);
  assert.deepStrictEqual(pages.train.entry(lastGroup.slot).groups, completed.slice(0, -1));
  assert.strictEqual(parseInt(pages.train.data.qm.goalNum, 10), completed[lastGroup.i].reps);
  pages.train.openGroupEditor(lastEvent);
  pages.train.onGroupInput({ currentTarget: { dataset: { k: 'reps' } }, detail: { value: '5' } });
  pages.train.onGroupSave();
  assert.strictEqual(pages.train.entry(lastGroup.slot).groups[lastGroup.i].reps, 5);
  submitReadyTraining(1);
  assert.ok(pages.train.data.celebrate && pages.train.data.celebrate.particles.length > 0, 'M2: 完成训练应先展示 celebrate 庆祝过渡层');
  assert.ok(pages.train.data.result && pages.train.data.result.anatomySrc, 'M2: 庆祝层下方战报数据应就绪');
  pages.train.onCelebrateSkip();
  assert.strictEqual(pages.train.data.celebrate, null, 'M2: 轻点跳过庆祝屏应平滑进入战报页');
  pages.train.closeResult();
  await cloud.flushPending();
  // 完成当天训练后切往下一推荐训练日（或重新打开默认推荐日），应呈现「下次预告」上下文
  if (pages.train.data.vm && pages.train.data.vm.recommended && pages.train.data.vm.recommended !== pages.train.day) {
    pages.train.switchDay(pages.train.data.vm.recommended);
  }
  assert.strictEqual(pages.train.data.home.nextDayPreview, true, 'M2: 今日已练回到首页未开新练应进入下次预告态');
  assert.ok(String(pages.train.data.home.stamp || '').startsWith('下次预告 · '), 'M2: 下次预告上下文文案应以「下次预告 · 」开头');

  // M1：在经典 GZCLP 计划上导入 34 条跨多周历史记录（复现真实迁移场景），全面验收趋势 6 图 + KPI + PR + 复盘手风琴/规则矩阵 + 目标两栏与自定义周期挑战
  const db34 = store.load();
  GZ.startProgram(db34, GZ.templateDef(db34, 'gzclp'));
  const gzPid = GZ.activePid(db34);
  const baseStart = Date.parse(GZ.today() + 'T00:00:00Z') - 66 * 86400000;
  const dayIds34 = (db34.days || []).map((d) => d.id);
  const seededRecs = [];
  for (let i = 0; i < 34; i++) {
    const dayId = dayIds34[i % dayIds34.length];
    const dayObj = db34.days.find((d) => d.id === dayId);
    const dStr = new Date(baseStart + i * 2 * 86400000).toISOString().slice(0, 10);
    const entries = {};
    (dayObj.slots || []).forEach((s, si) => {
      const baseW = 40 + si * 10 + Math.floor(i / dayIds34.length) * 2.5;
      const sets = s.sets || 3;
      const reps = s.reps || 5;
      const groups = [];
      for (let g = 0; g < sets; g++) groups.push({ reps: g === sets - 1 ? reps + 2 : reps, weight: baseW });
      entries[s.id] = { v: reps + 2, done: sets, groups, manualW: baseW };
    });
    seededRecs.push({
      id: 'rec_34_' + i,
      programId: gzPid,
      date: dStr,
      day: dayId,
      bw: Number((70 + (i % 5) * 0.3).toFixed(1)),
      note: i === 33 ? '第 34 次训练冲刺' : '',
      entries,
      createdAt: baseStart + i * 2 * 86400000
    });
  }
  db34.records = seededRecs;
  store.save(db34);
  pages.stats.viewPid = gzPid;
  pages.stats.onShow();
  const lifetime = pages.stats.data.lifetime;
  assert.strictEqual(lifetime.sessions, 34);
  assert.ok(lifetime.totalSets > 0 && !lifetime.days);
  const training = pages.stats.data.training;
  assert.deepStrictEqual(training.axes.map(a => a.label), ['推力', '拉力', '蹲力', '进阶', '容量', '自律']);
  assert.strictEqual(pages.stats.data.radarHelp, false);
  pages.stats.toggleRadarHelp();
  assert.strictEqual(pages.stats.data.radarHelp, true);
  pages.stats.closeRadarHelp();
  assert.strictEqual(pages.stats.data.radarHelp, false);
  assert.ok(training.comparable && training.traits.length > 0 && training.traits.length <= 2);
  for (const axis of training.axes) {
    pages.stats.onAxis({ currentTarget: { dataset: { id: axis.id } } });
    assert.strictEqual(pages.stats.data.selectedAxis, axis);
  }
  pages.stats.onAxis({ currentTarget: { dataset: { id: 'discipline' } } });
  assert.equal(pages.stats.data.selectedAxis, null);
  const modal = mockWx.showModal;
  let traitDetail;
  mockWx.showModal = opts => { traitDetail = opts; };
  pages.stats.onTrait({ currentTarget: { dataset: { index: 0 } } });
  mockWx.showModal = modal;
  assert.equal(traitDetail.content, training.traits[0].desc);
  assert.equal(traitDetail.title, training.traits[0].title);
  assert.ok(!lifetime.training && !lifetime.planCounts, '分享摘要不含雷达或分计划计数');
  assert.ok(!pages.stats.data.planCards);
  const planGuide = pages.stats.data.planGuide;
  assert.deepStrictEqual(planGuide, {
    position: '第 9 轮 · 剩余 2 个训练日', sessions: 34, recentSessions: 14,
    rate: `${GZ.buildStats(db34).kpi.overallRate}%`
  });
  assert.ok(!pages.stats.data.planSummary, '首页只提供快速导览，不展示复盘结论');
  assert.ok(pages.stats.data.records.length && pages.stats.data.records.length <= 4);
  const current = pages.stats.data.programIndex;
  const other = pages.stats.data.programs.findIndex(p => p.id !== gzPid);
  assert.ok(other >= 0);
  pages.stats.onSwitchProgram({ detail: { value: String(other) } });
  assert.strictEqual(pages.stats.data.lifetime, lifetime, '选计划不重算终身履历');
  assert.strictEqual(pages.stats.data.training, training);
  assert.strictEqual(pages.stats.data.readOnly, true);
  assert.strictEqual(pages.stats.data.planGuide, null);
  assert.strictEqual(pages.stats.data.records.length, 0);
  pages.stats.onSwitchProgram({ detail: { value: current } });
  assert.strictEqual(pages.stats.data.viewPid, gzPid);
  pages.stats.openCharacter();
  assert.strictEqual(pages.stats.data.characterOpen, true);
  pages.stats.closeCharacter();
  const detail = (tab, pid) => {
    const page = instantiatePage('trend-detail', 'pages/trend-detail/trend-detail.js');
    page.onLoad({ tab, pid });
    page.onShow();
    return page;
  };
  let trend = detail('power', gzPid);
  assert.strictEqual(trend.data.hasE1Chart, true, '34 条记录应完整点亮主项 e1RM 走势图');
  assert.strictEqual(trend.data.hasWeightChart, true, '34 条记录应完整点亮重量走势图');
  const ChartMod = require('../source/utils/chart.js');
  assert.ok(trend.data.wtLegends.length > 0 && trend.data.wtLegends[0].color === ChartMod.PALETTE[0], '趋势详情重量走势图例色值应与 Chart.PALETTE 完全一致');
  assert.ok(trend.data.vm.prs.length > 0 && trend.data.vm.prs.every(p => p.w && p.unit && p.recordId));
  trend.onUnload();
  trend = detail('load', gzPid);
  assert.strictEqual(trend.data.hasVolChart, true, '34 条记录应完整点亮每周/每轮容量图');
  assert.strictEqual(trend.data.hasBwChart, true, '34 条含体重记录应完整点亮体重变化图');
  trend.onUnload();
  trend = detail('quality', gzPid);
  assert.ok(!trend.data.kpiCards && trend.data.roleRates.length, '达标页不重复展示累计数据');
  assert.strictEqual(trend.data.hasPieChart, true, '34 条记录应完整点亮判定分布图');
  const cardioDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(cardioDb, {
    template: 'cardio', name: '有氧', progression: 'cardio', params: { totalWeeks: 8 },
    days: [{ id: 'C', slots: [{ id: 'ride', name: '固定单车', equip: '有氧', role: 'cardio', prog: 'cardio', cardioMin: 30 }] }]
  });
  GZ.saveRecord(cardioDb, { day: 'C', date: GZ.today(), entries: { ride: { v: 40 } } });
  const loadBeforeCardio = store.load;
  store.load = () => cardioDb;
  trend.onUnload();
  trend = detail('load', GZ.activePid(cardioDb));
  assert.strictEqual(trend.data.hasCardioChart, true, '纯有氧计划展示时长图');
  assert.strictEqual(trend.data.hasVolChart || trend.data.hasWeightChart || trend.data.hasE1Chart, false);
  assert.strictEqual(trend.data.vm.prs[0].unit, '分钟');
  trend.onUnload();
  trend = detail('power', GZ.programList(cardioDb)[1].id);
  assert.strictEqual(trend.data.readOnly, true);
  assert.strictEqual(trend.data.hasWeightChart, false, '未练过的历史计划只有下次计划值，不能绘制实绩');
  store.load = loadBeforeCardio;
  trend.onUnload();
  const review = instantiatePage('stats-review', 'pages/stats-review/stats-review.js');
  review.onLoad({ pid: gzPid });
  review.onShow();
  assert.match(review.data.journey.notes.sessions.title, /训练次数持平/);
  assert.match(review.data.journey.notes.sessions.text, /近 4 周训练 14 次/);
  assert.strictEqual(review.data.metricKey, 'sessions');
  assert.strictEqual(`${review.data.journey.metrics.find(m => m.key === 'rate').value}%`, planGuide.rate);
  assert.strictEqual(review._points.length, 34);
  assert.strictEqual(review._points.at(-1).sessions, planGuide.sessions);
  assert.ok(!review.data.journey.points, '全量曲线不经 setData 下发');
  assert.strictEqual(review.data.focusKey, 'movements');
  assert.ok(review.data.rows.length > 5);
  review.toggleMovements();
  assert.ok(review.data.rowsOpen);
  review.selectFocus({ currentTarget: { dataset: { key: 'load' } } });
  assert.strictEqual(review.data.loads[0].bars.length, 6);
  assert.strictEqual(review.data.barIndex, 5);
  review.selectBar({ currentTarget: { dataset: { index: 2 } } });
  const selectedId = review.data.loads[0].bars[2].id;
  review.refresh();
  assert.strictEqual(review.data.loads[0].bars[review.data.barIndex].id, selectedId);
  review.selectFocus({ currentTarget: { dataset: { key: 'history' } } });
  review.selectMetric({ currentTarget: { dataset: { key: 'volumeKg' } } });
  assert.match(review.data.journey.notes[review.data.metricKey].title, /单日最高容量/);
  review.shareWeek({ currentTarget: { dataset: { week: 1 } } });
  assert.ok(review.data.shareOpen);
  review.closeShare();
  assert.strictEqual(review.data.metricKey, 'volumeKg');
  assert.ok(review.data.weekGroups.length >= 2, 'M1: 复盘页应按周/轮分组展示 34 条记录');
  assert.ok(Array.isArray(review.data.weekGroups[0].dflags) && review.data.weekGroups[0].dflags.length > 0, 'M1: 周卡片应包含训练日完成标记 dflags');
  const firstLogId = review.data.weekGroups[0].filteredLogs[0].id;
  review.onToggleLog({ currentTarget: { dataset: { id: firstLogId } } });
  assert.strictEqual(review.data.expandedLogId, firstLogId, 'M1: 点击单次日志应就地手风琴展开明细');
  review.toggleRules();
  assert.strictEqual(review.data.rulesOpen, true);
  assert.ok(Array.isArray(review.data.rev.rules) && review.data.rev.rules.some((r) => Array.isArray(r.rows) && r.rows.length > 0), 'M1: 进阶规则速查应渲染三列矩阵 rows');
  review.onUnload();
  const goalsPage = instantiatePage('stats-goals', 'pages/stats-goals/stats-goals.js');
  goalsPage.onLoad({});
  goalsPage.onShow();
  assert.strictEqual(goalsPage.data.gtab, 0, 'M1: 目标页默认进入「目标挑战」栏');
  assert.strictEqual(goalsPage.data.periodCards.length, 2, 'M1: 目标挑战栏应同屏呈现本周与本月双阶段挑战卡');
  goalsPage.data.periodCards.forEach((pc) => {
    const expectRaw = pc.target > 0 ? Math.min(100, Math.round((pc.current / pc.target) * 100)) : 0;
    assert.strictEqual(pc.rawPct, expectRaw, `M1: 目标卡 ${pc.scope} rawPct(${pc.rawPct}) 必须等于 current/target 百分比(${expectRaw})，禁止双乘 100`);
    const expectBar = pc.current > 0 ? Math.max(6, expectRaw) : 0;
    assert.strictEqual(pc.pct, expectBar, `M1: 目标卡 ${pc.scope} 进度条宽度 pct(${pc.pct}) 必须等于 ${expectBar}`);
    assert.ok(pc.periodText && pc.periodText.length > 0, `M1: 目标卡 ${pc.scope} 应填充日期区间 periodText`);
    assert.ok(pc.valueText.includes('/'), `M1: 目标卡 ${pc.scope} valueText(${pc.valueText}) 应同时包含分子与分母`);
    assert.ok(pc.statusText && pc.statusText !== '进行中', `M1: 目标卡 ${pc.scope} 应透传 goals.progressText`);
  });
  // 额外构造本周仅 1 练（1/4 = 25%）场景（临时 stub store.load，不污染云端 34 条状态），实测进度条绝不能被双乘 100 截成 100%
  const todayStr = GZ.today();
  const dbOneThisWeek = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(dbOneThisWeek, { date: todayStr, day: 'A1', entries: { A1_1: { v: 5, w: 60 }, A1_2: { v: '完成', w: 40 }, A1_3: { v: 18, w: 30 } } });
  const origStoreLoad = store.load;
  store.load = () => dbOneThisWeek;

  goalsPage.onShow();

  const wkOne = goalsPage.data.periodCards.find((c) => c.scope === 'week');
  assert.strictEqual(wkOne.current, 1);
  assert.strictEqual(wkOne.target, 4);
  assert.strictEqual(wkOne.rawPct, 25, 'M1: 本周 1/4 练 rawPct 应精确为 25');
  assert.strictEqual(wkOne.pct, 25, 'M1: 本周 1/4 练进度条宽应精确为 25%，绝不能是 100%');
  assert.strictEqual(wkOne.valueText, '1 / 4 练');
  assert.ok(goalsPage.data.nextTargets.every((t) => t.pctText && (t.pct === 0 ? t.pctText === '待开启' : t.barPct >= 4)), 'M1: 下一步解锁进度文案与条宽应正确');
  store.load = origStoreLoad;

  goalsPage.onShow();


  // 单个动作详情页：KPI / 估算 1RM 趋势 / 每次容量 / 最近记录 + Canvas2D 真实像素绘制 + getCtx 零尺寸重试校验
  const exDetailVerifyPage = instantiatePage('exercise-detail', 'pages/exercise-detail/exercise-detail.js');
  const drawCounts = {};
  const queryAttempts = {};
  const origSelectQuery = mockWx.createSelectorQuery;
  mockWx.createSelectorQuery = () => {
    let curId = '';
    return {
      in() { return this; },
      select(sel) { curId = sel; return this; },
      fields() { return this; },
      exec(cb) {
        queryAttempts[curId] = (queryAttempts[curId] || 0) + 1;
        // 模拟真机首次布局尚未完成（#c_ex_w 第一次返回 width:0）以验证 getCtx 自动重试
        if (curId === '#c_ex_w' && queryAttempts[curId] === 1) {
          cb([{ width: 0, height: 0, node: { width: 0, height: 0, getContext: () => null } }]);
          return;
        }
        const stat = drawCounts[curId] || (drawCounts[curId] = { stroke: 0, fill: 0, fillRect: 0, fillText: 0, clearRect: 0 });
        const ctx = {
          scale() {},
          clearRect() { stat.clearRect++; },
          beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {}, closePath() {},
          stroke() { stat.stroke++; },
          fill() { stat.fill++; },
          fillRect() { stat.fillRect++; },
          rect() {}, save() {}, restore() {}, clip() {},
          fillText() { stat.fillText++; },
          setLineDash() {},
          measureText(t) { return { width: String(t || '').length * 7 }; },
          createLinearGradient() {
            return {
              addColorStop(_stop, color) {
                assert.strictEqual(typeof color, 'string', `Canvas addColorStop 必须传入字符串色值，收到: ${color} (${curId})`);
                assert.ok(color && color !== 'undefined', `Canvas addColorStop 色值不能为空 (${curId})`);
              }
            };
          },
          set strokeStyle(v) {
            assert.ok(typeof v === 'string' && v && v !== 'undefined', `Canvas strokeStyle 不能为 ${v} (${curId})`);
          },
          set fillStyle(v) {
            if (typeof v === 'object' && v !== null) return;
            assert.ok(typeof v === 'string' && v && v !== 'undefined', `Canvas fillStyle 不能为 ${v} (${curId})`);
          }
        };
        const node = {
          width: 320,
          height: 180,
          getContext: () => ctx,
          requestAnimationFrame(fn) { return setTimeout(() => fn(Date.now()), 5); },
          cancelAnimationFrame(id) { clearTimeout(id); }
        };
        cb([{ width: 320, height: 180, node }]);
      }
    };
  };
  pages.stats.onAxis({ currentTarget: { dataset: { id: 'push' } } });
  pages.stats.replayRadar();
  assert.equal(pages.stats.data.selectedAxis, null);
  exDetailVerifyPage.onLoad({ name: encodeURIComponent('杠铃深蹲'), pid: encodeURIComponent(gzPid) });
  await new Promise((r) => setTimeout(r, 120));
  const radar = drawCounts['#c_radar'];
  assert.ok(radar && radar.stroke && radar.fill && radar.clearRect > 1, '雷达需实际绘制多帧');
  pages.stats.openCharacter();
  const atShare = radar.clearRect;
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(radar.clearRect, atShare, '分享期间取消动画，不在卸载的画布上绘制');
  pages.stats.closeCharacter();
  pages.stats.onHide();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(radar.clearRect, atShare, '离开页面后忽略异步返回的过期画布');
  mockWx.createSelectorQuery = origSelectQuery;
  assert.strictEqual(exDetailVerifyPage.data.showPerfCard, true, '动作详情: 重量走势卡应显示');
  assert.strictEqual(exDetailVerifyPage.data.showE1Card, true, '动作详情: 估算 1RM 趋势卡应显示');
  assert.strictEqual(exDetailVerifyPage.data.showVolCard, true, '动作详情: 每次容量卡应显示');
  const e1Kpi = exDetailVerifyPage.data.kpis.find((k) => k.label === '估算 1RM');
  assert.ok(e1Kpi && e1Kpi.value && e1Kpi.value !== '—', '动作详情: 杠铃深蹲估算 1RM KPI 不应为空');
  assert.ok(exDetailVerifyPage.data.e1Stats.length >= 3, '动作详情: 34 条记录应完整渲染 1RM 趋势统计指标');
  assert.ok(exDetailVerifyPage.data.recent.length > 0 && exDetailVerifyPage.data.recent.some((r) => r.e1Val), '动作详情: 最近记录应包含估算 1RM 数值');
  assert.ok(queryAttempts['#c_ex_w'] >= 2, '动作详情: getCtx 在首次尺寸为 0 时应自动重试');
  assert.ok(drawCounts['#c_ex_w'] && drawCounts['#c_ex_w'].stroke > 0 && drawCounts['#c_ex_w'].fillText > 0, '动作详情: 重量走势 Canvas 必须实际绘制曲线与坐标轴文字（不得空白）');
  assert.ok(drawCounts['#c_ex_e1'] && drawCounts['#c_ex_e1'].stroke > 0 && drawCounts['#c_ex_e1'].fillText > 0, '动作详情: 估算 1RM Canvas 必须实际绘制曲线与坐标轴文字（不得空白）');
  assert.ok(drawCounts['#c_ex_v'] && (drawCounts['#c_ex_v'].fill > 0 || drawCounts['#c_ex_v'].fillRect > 0) && drawCounts['#c_ex_v'].fillText > 0, '动作详情: 每次容量 Canvas 必须实际绘制柱状图与坐标轴文字（不得空白）');
  exDetailVerifyPage.onHide();
  exDetailVerifyPage.onUnload();

  goalsPage.openPeriodSheet({ currentTarget: { dataset: { scope: 'week' } } });
  assert.strictEqual(goalsPage.data.periodSheetOpen, true, 'M1: 点击「换一个」应弹出周期挑战候选面板');
  const altIdx = goalsPage.data.periodSheetOptions.findIndex((o) => !o.active);
  if (altIdx >= 0) {
    goalsPage.pickPeriodChallenge({ currentTarget: { dataset: { idx: altIdx } } });
    await cloud.flushPending();
    const savedGoals = store.load().goals;
    assert.ok(savedGoals && savedGoals.periodOverrides && savedGoals.periodOverrides.week, 'M1: 切换本周挑战应持久化至 db.goals.periodOverrides.week');
    const cloudUserGoals = cloudServer.cols.users.get('oWeChatUser_Alpha_1001').goals;
    assert.ok(cloudUserGoals && cloudUserGoals.periodOverrides && cloudUserGoals.periodOverrides.week, 'M1: 自定义周期挑战应通过云队列落盘至云端 users.goals');
    goalsPage.openPeriodSheet({ currentTarget: { dataset: { scope: 'week' } } });
    goalsPage.resetPeriodChallenge();
    await cloud.flushPending();
    assert.strictEqual(store.load().goals.periodOverrides.week, null, 'M1: 恢复系统推荐应清空 week override');
  }
  goalsPage.onGtab({ currentTarget: { dataset: { t: 1 } } });
  assert.strictEqual(goalsPage.data.gtab, 1, 'M1: 切换至「已点亮」栏应展示荣誉列表');
  goalsPage.onUnload();

  // M2+：每行常驻独立圆点 + 切换焦点 + 原地编辑单组 + 顶部设置入口已删除
  pages.train.day = null;
  pages.train.draft = null;
  pages.train.focus = null;
  pages.train._focusKey = '';
  pages.train.onShow();
  assert.strictEqual(pages.train.data.expanded, undefined);
  assert.strictEqual(pages.train.onQmCollapse, undefined);
  const firstOpen = pages.train.data.vm.items.find((it) => !it.logged && !it.skip);
  assert.strictEqual(pages.train.data.qm.slot, firstOpen.slotId);
  assert.strictEqual(pages.train.focus, firstOpen.slotId);
  assert.ok(pages.train.data.qm.goalNum && pages.train.data.qm.repsUnit, 'M2+: 焦点动作应显示当前组目标和单位');
  const firstSlot = pages.train.focus;
  const secondSlot = pages.train.data.vm.items.find((it) => it.slotId !== firstSlot && it.canAdjust).slotId;
  const dotsBeforeFocus = pages.train.data.exBlocks.map(b => b.qm.dots);
  assert.deepStrictEqual(dotsBeforeFocus.map(dots => dots.length), pages.train.data.vm.items.map(it => it.sets));
  const origNavTo = mockWx.navigateTo;
  mockWx.navigateTo = () => assert.fail('M2+: 切换焦点或编辑单组不应跳转页面');
  pages.train.onRow({ currentTarget: { dataset: { slot: secondSlot } } });
  assert.strictEqual(pages.train.data.qm.slot, secondSlot);
  assert.deepStrictEqual(pages.train.data.exBlocks.map(b => b.qm.dots), dotsBeforeFocus, 'M2+: 切换焦点不收起或改动任何一行的组');
  const card = pages.train.data.qm;
  pages.train.openGroupEditor({ currentTarget: { dataset: { slot: secondSlot, i: card.done } } });
  const editor = pages.train.data.groupEditor;
  assert.strictEqual(editor.slot, secondSlot);
  assert.strictEqual(editor.i, card.done);
  assert.strictEqual(Number(editor.weight), Number(card.weight), 'M2+: 单组编辑器应显示卡片重量');
  assert.strictEqual(Number(editor.reps), Number(card.goalNum), 'M2+: 单组编辑器应显示当前目标次数');
  pages.train.closeGroupEditor();
  assert.strictEqual(pages.train.data.groupEditor, null, 'M2+: 关闭单组编辑器应回到动作列表');
  assert.strictEqual(pages.train.data.qm.done, card.done, 'M2+: 直接关闭编辑器不记组');
  mockWx.navigateTo = origNavTo;
  const trainWxmlSrc = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxml'), 'utf8');
  const trainWxssSrc = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxss'), 'utf8');
  assert.strictEqual(trainWxmlSrc.includes('home-me-btn'), false, 'M2+: 今日训练左上角设置入口 home-me-btn 必须已删除');
  assert.strictEqual(trainWxmlSrc.includes('bindtap="goMe"'), false, 'M2+: 今日训练 WXML 不应再保留 goMe 设置入口');
  assert.strictEqual(trainWxssSrc.includes('.home-me-btn'), false, 'M2+: 今日训练 WXSS 不应残留 .home-me-btn 样式');

  // M3：计划模块结构、矩阵 1轮/wide/4态圆点、每周训练动效、当前状态点击直达动作趋势详情
  pages.plan.onShow();
  assert.strictEqual(pages.plan.data.mode, 'current', 'M3: 有计划时默认展示当前计划总览');
  assert.ok(pages.plan.data.vm.rows.length > 0 && pages.plan.data.vm.rows[0].wkLabel, 'M3: 训练矩阵行首应生成 wkLabel（1轮 或 W1）');
  assert.ok(pages.plan.data.vm.rows[0].cells.every((c) => ['is-done', 'is-doing', 'is-next', 'is-todo'].includes(c.dotCls)), 'M3: 矩阵单元格应具备 4 态 dotCls');
  const doneCells = [];
  pages.plan.data.vm.rows.forEach((r) => (r.cells || []).forEach((c) => { if (c.status === 'done') doneCells.push(c); }));
  assert.ok(doneCells.length > 0, 'M3: 34 条记录计划矩阵应存在已完成格子');
  assert.ok(doneCells.every((c) => c.waveDelay >= 50 && c.dotDelay === c.waveDelay + 70), 'M3: 已完成格子应计算对角波浪 waveDelay 与圆点点亮 dotDelay');
  await new Promise((r) => setTimeout(r, 45));
  assert.strictEqual(pages.plan.data.waveActive, true, 'M3: 进入计划页后应激活每周训练矩阵对角波浪点亮动效 waveActive');
  const appWxssSrc = fs.readFileSync(path.join(ROOT, 'source/app.wxss'), 'utf8');
  const planWxssSrc = fs.readFileSync(path.join(ROOT, 'source/pages/plan/plan.wxss'), 'utf8');
  ['motion-next-pulse', 'motion-doing-pulse', 'motion-plan-cell-light', 'motion-plan-dot-ignite', 'motion-plan-dot-ring'].forEach((kf) => {
    assert.ok(appWxssSrc.includes(`@keyframes ${kf}`), `M3: source/app.wxss 必须定义 @keyframes ${kf}`);
  });
  ['motion-next-pulse', 'motion-plan-cell-light', 'motion-plan-dot-ignite', 'motion-plan-dot-ring'].forEach((kf) => {
    assert.ok(planWxssSrc.includes(kf), `M3: source/pages/plan/plan.wxss 必须绑定动效 ${kf}`);
  });
  pages.plan.openPlanLib();
  assert.strictEqual(pages.plan.data.mode, 'catalog', 'M3: 点击「计划库 ›」应进入计划库子视图');
  pages.plan.openPreview({ currentTarget: { dataset: { id: 'ppl' } } });
  assert.ok(pages.plan.data.preview && pages.plan.data.preview.reference, 'M3: 计划预览应补齐模板元信息');
  pages.plan.closePreview();
  pages.plan.closePlanLib();
  assert.strictEqual(pages.plan.data.mode, 'current', 'M3: 点击「‹ 计划」应返回当前计划总览');
  let navigatedUrl = '';
  mockWx.navigateTo = (opts) => { navigatedUrl = (opts && opts.url) || ''; if (origNavTo) return origNavTo(opts); };
  const sampleExName = pages.plan.data.vm.overview[0].slots[0].name;
  pages.plan.openExerciseTrend({ currentTarget: { dataset: { name: sampleExName } } });
  mockWx.navigateTo = origNavTo;
  assert.ok(navigatedUrl.startsWith('/pages/exercise-detail/exercise-detail?name='), 'M3: 点击「当前状态」动作行应直达 exercise-detail 趋势详情页');
  assert.ok(navigatedUrl.includes('&pid='), 'M3: plan 跳转动作详情应与 stats/session-detail 统一携带 pid 参数');

  // DESIGN.md 离群色值静态审计
  ['pages/stats/stats.wxss', 'pages/plan/plan.wxss', 'pages/onboarding/onboarding.wxss', 'pages/session-edit/session-edit.wxss'].forEach((rel) => {
    const css = fs.readFileSync(path.join(ROOT, 'source', rel), 'utf8');
    ['#9A5510', '#101414', '#C25329', '#F2F2F5', '#F1F1F4'].forEach((bad) => {
      assert.strictEqual(css.includes(bad), false, `DESIGN.md 审计失败：${rel} 不应包含非标硬编码色 ${bad}`);
    });
  });
  console.log('✓ M1(34条趋势/复盘/目标) + M2(今天收口/预告/庆祝/missBuffer) + M3(计划结构/矩阵/直达趋势) + DESIGN.md 全项契约验收通过');

  // 3.7.5 启动防闪现回归验收：活跃用户重新进入小程序（温缓存 / 冷缓存首拉在途 / 离线失败）绝不闪现新用户流程页
  {
    const navCalls = [];
    const tabCalls = [];
    const savedNavTo = mockWx.navigateTo;
    const savedSwitchTab = mockWx.switchTab;
    mockWx.navigateTo = (opts) => { navCalls.push((opts && opts.url) || ''); if (opts && opts.complete) opts.complete(); };
    mockWx.switchTab = (opts) => { tabCalls.push((opts && opts.url) || ''); if (opts && opts.complete) opts.complete(); };

    // A) 温缓存重进：仅执行 onLoad（首帧）即直接呈现活跃用户界面，零 onboarding 跳转
    const warmTrain = instantiatePage('train', 'pages/train/train.js');
    const warmPlan = instantiatePage('plan', 'pages/plan/plan.js');
    const warmStats = instantiatePage('stats', 'pages/stats/stats.js');
    warmTrain.onLoad({});
    warmPlan.onLoad({});
    warmStats.onLoad({});
    assert.ok(warmTrain.data.vm && !warmTrain.data.emptyState && !warmTrain.data.bootLoading, '温缓存首帧 train 应直接渲染活跃用户界面');
    assert.strictEqual(warmPlan.data.ready, true, '温缓存首帧 plan 应置 ready=true');
    assert.strictEqual(warmPlan.data.hasPlan, true, '温缓存首帧 plan 应置 hasPlan=true');
    assert.strictEqual(warmPlan.data.mode, 'current', '温缓存首帧 plan 不得落入新用户选计划目录');
    assert.strictEqual(warmStats.data.ready, true, '温缓存首帧 stats 应置 ready=true');
    assert.strictEqual(warmStats.data.hasPlan, true, '温缓存首帧 stats 不得闪现「先选一套训练计划」');
    assert.strictEqual(navCalls.filter((u) => u.includes('onboarding')).length, 0, '温缓存重进绝不得跳转 onboarding');

    // A2) 已有活跃计划时误入 onboarding（非 list 模式），应立刻切回 /pages/train/train
    const guardOnboard = instantiatePage('onboarding', 'pages/onboarding/onboarding.js');
    guardOnboard.onLoad({});
    assert.ok(tabCalls.includes('/pages/train/train'), '活跃用户误入 onboarding 应立即 switchTab 回到首页');
    warmTrain.onUnload(); warmPlan.onUnload(); warmStats.onUnload(); guardOnboard.onUnload();

    // B) 冷缓存首拉在途：清空本地分区 db 缓存（保留已登录态），挂起 pullOnLaunch，验证三 Tab 均展示同步等待态且绝不跳 onboarding
    const savedCallFn = mockWx.cloud.callFunction;
    let releasePull = null;
    mockWx._storage.delete('training_db_v2_oWeChatUser_Alpha_1001');
    mockWx.cloud.callFunction = (opts) => new Promise((resolve, reject) => {
      releasePull = () => savedCallFn(opts).then(resolve, reject);
    });
    const launchPromise = cloud.pullOnLaunch();
    assert.strictEqual(cloud.isBootstrapping(), true, 'pullOnLaunch 在途时 cloud.isBootstrapping() 应为 true');

    const coldTrain = instantiatePage('train', 'pages/train/train.js');
    const coldPlan = instantiatePage('plan', 'pages/plan/plan.js');
    const coldStats = instantiatePage('stats', 'pages/stats/stats.js');
    coldTrain.onLoad({}); coldTrain.onShow();
    coldPlan.onLoad({}); coldPlan.onShow();
    coldStats.onLoad({}); coldStats.onShow();
    assert.strictEqual(coldTrain.data.bootLoading, true, '首拉在途 train 应显示同步等待态');
    assert.strictEqual(coldTrain.data.emptyState, null, '首拉在途 train 绝不得渲染新用户空态');
    assert.strictEqual(navCalls.filter((u) => u.includes('onboarding')).length, 0, '首拉在途绝不得自动跳转 onboarding');
    assert.strictEqual(coldPlan.data.bootLoading, true, '首拉在途 plan 应显示同步等待态');
    assert.notStrictEqual(coldPlan.data.mode, 'catalog', '首拉在途 plan 绝不得闪现新用户选计划目录');
    assert.strictEqual(coldPlan.data.wizardOpen, false, '首拉在途 plan 绝不得自动展开两步向导');
    assert.strictEqual(coldStats.data.bootLoading, true, '首拉在途 stats 应显示同步等待态');

    // 放行云端首拉，三 Tab 自动平滑切入活跃用户界面
    mockWx.cloud.callFunction = savedCallFn;
    assert.strictEqual(typeof releasePull, 'function', '云端首拉请求应已发出');
    releasePull();
    const pullRes = await launchPromise;
    assert.strictEqual(pullRes.ok, true);
    assert.strictEqual(store.load().params.heightCm, 172.6);
    assert.strictEqual(store.load().params.shareProfile.gender, 'female');
    assert.strictEqual(cloud.isBootstrapping(), false, '首拉完成后 cloud.isBootstrapping() 应复位为 false');
    assert.strictEqual(coldTrain.data.bootLoading, false);
    assert.strictEqual(coldTrain.data.emptyState, null);
    assert.ok(coldTrain.data.vm && coldTrain.data.vm.items.length > 0, '首拉返回后 train 应直接进入活跃用户界面');
    assert.strictEqual(navCalls.filter((u) => u.includes('onboarding')).length, 0, '全过程绝不得跳转 onboarding');
    assert.strictEqual(coldPlan.data.bootLoading, false);
    assert.strictEqual(coldPlan.data.hasPlan, true);
    assert.strictEqual(coldPlan.data.mode, 'current', '首拉返回后 plan 应直接进入当前计划主视图');
    assert.strictEqual(coldStats.data.bootLoading, false);
    assert.strictEqual(coldStats.data.hasPlan, true, '首拉返回后 stats 应直接进入活跃趋势视图');

    // C) 已登录冷缓存离线失败：应展示 sync_error 重试态而非把老用户踹进 onboarding
    mockWx._storage.delete('training_db_v2_oWeChatUser_Alpha_1001');
    cloudServer.setMode('offline');
    const failedPull = cloud.pullOnLaunch();
    coldTrain.onShow(); coldPlan.onShow(); coldStats.onShow();
    await failedPull;
    assert.ok(coldPlan.data.restoreError && coldStats.data.restoreError);
    assert.ok(!coldPlan.data.bootLoading && !coldStats.data.bootLoading && !coldTrain.data.bootLoading);
    assert.ok(coldTrain.data.emptyState && coldTrain.data.emptyState.kind === 'sync_error', '已登录离线失败应展示 sync_error 重试态');
    assert.strictEqual(navCalls.filter((u) => u.includes('onboarding')).length, 0, '离线失败绝不得把已登录用户跳去 onboarding');

    // 恢复正常在线态并清理临时页面
    cloudServer.setMode('normal');
    await coldPlan.onRetrySync();
    assert.ok(coldPlan.data.hasPlan && coldStats.data.hasPlan && coldTrain.data.vm);
    coldTrain.onUnload(); coldPlan.onUnload(); coldStats.onUnload();
    mockWx.navigateTo = savedNavTo;
    mockWx.switchTab = savedSwitchTab;
    console.log('✓ 启动防闪现回归验收通过（温缓存首帧 / 冷缓存首拉在途 / 离线失败 / onboarding 误入兜底）');
  }

  // 3.8 清空训练记录（仅清记录，保留计划与微信账号资料）
  const clearRecs = await cloud.clearRecords();
  assert.strictEqual(clearRecs.ok, true);
  assert.strictEqual(store.load().records.length, 0);
  assert.strictEqual(store.load().programs.length, 3, '清空训练记录应保留计划结构');
  assert.strictEqual(cloudServer.cols.users.get('oWeChatUser_Alpha_1001').nickName, '力量小七');

  // 3.9 缺集合降级引导态验证
  cloudServer.setMode('missing_col');
  const missingRes = await cloud.syncNow({ reason: 'manual' });
  assert.strictEqual(missingRes.ok, false);
  assert.strictEqual(cloud.statusSummary().state, 'setup');
  assert.strictEqual(cloud.statusSummary().code, 'COLLECTION_MISSING');

  // 首次恢复失败：没有成功同步历史，也不手动 refresh 来掩盖通知顺序。
  cloud.logout();
  const offlineId = 'oWeChatUser_Offline_3003';
  cloudServer.setUser(offlineId);
  store.setSignedIn(offlineId);
  cloudServer.setMode('offline');
  const cold = cloud.pullOnLaunch();
  mockApp.onShow();
  assert.ok(pages.train.data.bootLoading && pages.plan.data.bootLoading && pages.stats.data.bootLoading);
  await cold;
  assert.strictEqual(pages.train.data.emptyState.kind, 'sync_error');
  assert.ok(pages.plan.data.restoreError && pages.stats.data.restoreError);
  assert.ok(!pages.plan.data.wizardOpen && !pages.plan.data.bootLoading && !pages.stats.data.bootLoading);
  cloudServer.setMode('normal');
  await pages.stats.onRetrySync();
  assert.strictEqual(pages.train.data.emptyState.kind, 'none');
  assert.ok(!pages.train.data.emptyState.sub.includes('登录微信'));
  assert.ok(!pages.plan.data.restoreError && !pages.stats.data.restoreError);

  // 离线新增计划和草稿，退出后重新登录同一账号。首次响应还没有这些数据。
  cloudServer.setMode('offline');
  const local = store.load();
  GZ.startProgram(local, GZ.templateDef(local, 'machine_two'));
  local.params.barWeight = 15;
  local.params.heightCm = 183.2;
  local.params.bodyWeight = 75;
  store.save(local);
  const draft = { day: local.days[0].id, programId: local.activeProgramId, note: '离线草稿', date: GZ.today() };
  store.saveOpen(draft);
  assert.ok(!(await cloud.flushPending()).ok && store.loadOps().length);
  const savedModal = mockWx.showModal;
  let warning;
  mockWx.showModal = opts => { warning = opts.content; opts.success({ confirm: true }); };
  pages.settings.onLogout();
  mockWx.showModal = savedModal;
  assert.ok(warning.includes('未确认同步'));
  cloudServer.setMode('normal');
  blurParam('barWeight', String(pages.settings.data.p.barWeight));
  assert.strictEqual(pages.settings.data.authSheet.show, false);
  const back = await cloud.signInWithWeChat();
  assert.ok(back.stillDirty && store.loadOps().length);
  assert.ok(back.status.detail.includes('本机'));
  assert.strictEqual(store.load().activeProgramId, local.activeProgramId);
  assert.strictEqual(store.load().params.barWeight, 15);
  assert.strictEqual(store.load().params.heightCm, 183.2);
  assert.strictEqual(store.loadOpen().note, draft.note);
  assert.ok(pages.train.data.vm && pages.plan.data.hasPlan && pages.stats.data.hasPlan);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('重新登录未自动补传')), (CLOUD_CFG.syncDebounceMs || 600) + 2000);
    const stop = cloud.subscribe((_status, event) => {
      if (event.type !== 'synced' || event.reason !== 'auto') return;
      clearTimeout(timer);
      stop();
      resolve();
    });
  });
  assert.strictEqual(store.loadOps().length, 0);
  assert.strictEqual(store.load().activeProgramId, local.activeProgramId);
  assert.strictEqual(cloudServer.cols.training_drafts.get(offlineId).draft.note, draft.note);
  const uploaded = cloudServer.cols.users.get(offlineId);
  assert.strictEqual(uploaded.baseParams.heightCm, 183.2);
  assert.strictEqual(uploaded.baseParams.bodyWeight, 75);
  // 新账号登录不必等待旧请求；旧请求的返回不能重新绑定之前的账号。
  const stale = cloudServer.holdNextCall();
  const pull = cloud.syncNow({ reason: 'manual' });
  await stale.waitUntilEntered();
  cloud.logout();
  cloudServer.setUser('oWeChatUser_Beta_2002', 'uUnion_Beta_2002');
  const betaLogin = await cloud.signInWithWeChat();
  assert.ok(betaLogin.signedIn);
  stale.release();
  assert.ok((await pull).cancelled);
  assert.strictEqual(store.getAccountId(), 'oWeChatUser_Beta_2002');
  assert.notStrictEqual(store.load().activeProgramId, local.activeProgramId);
  console.log('✓ 退出期间同步与头像回调隔离、首次离线重试、同账号重新登录保留待补传计划和草稿');

  // 真实游客预览 → 微信登录 → 云端建档 → 换设备冷恢复，不能依赖预览页的临时资料。
  cloud.logout();
  const trialId = 'oWeChatUser_Trial_4004';
  cloudServer.setUser(trialId);
  const trialPage = instantiatePage('onboarding', 'pages/onboarding/onboarding.js');
  trialPage.onLoad({});
  browse(trialPage, 'onPickGoal', { v: 'muscle' });
  trialPage.onGoalNext();
  for (const [k, v] of [['place', '健身房'], ['frequency', 2], ['experience', '零基础']]) {
    trialPage.onAnswer({ currentTarget: { dataset: { k, v } } });
  }
  trialPage.onMatch();
  trialPage.onWeightInput({ detail: { value: '60' } });
  trialPage.onPickGender({ currentTarget: { dataset: { v: 'female' } } });
  trialPage.onPreviewTrial();
  assert.strictEqual(trialPage.data.planDays[0].slots[1].weight, '15 kg');
  assert.ok(!cloudServer.cols.users.has(trialId));
  trialPage.onStartPlan();
  const trialLogin = loginSheet(trialPage);
  await trialLogin.onLogin();
  trialLogin.onSecondary();
  await cloud.flushPending();
  const trialUser = cloudServer.cols.users.get(trialId);
  assert.strictEqual(trialUser.baseParams.bodyWeight, 60);
  assert.strictEqual(trialUser.gender, 'female');
  assert.strictEqual(trialUser.showWeight, false);
  const trialPlan = cloudServer.cols.training_programs.get(`${trialId}__${store.load().activeProgramId}`);
  assert.doesNotMatch(JSON.stringify(trialPlan), /trialProfile|gender|heightCm|bodyWeight|calculation/);
  trialPage.onUnload();
  cloud.logout();
  mockWx._storage.delete(`training_db_v2_${trialId}`);
  await cloud.signInWithWeChat();
  const restoredTrial = store.load();
  assert.strictEqual(restoredTrial.params.shareProfile.gender, 'female');
  assert.strictEqual(restoredTrial.params.bodyWeight, 60);
  assert.deepStrictEqual(GZ.buildTrain(restoredTrial).items.map(it => it.weightText), ['现场试重', '15', '10', '现场试重']);
  console.log('✓ 个性化试重游客预览、微信开练、云端分区保存与冷恢复通过');

  Object.keys(pages).forEach((k) => { if (pages[k].onUnload) pages[k].onUnload(); });
  console.log('纯微信小程序 + 微信云开发 5 集合后端、多账号严格隔离、云存储与 18 套计划全链路验证通过');
}

runRuntimeChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
