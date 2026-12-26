/**
 * 验证 5 个已转成全屏页面的二级页面（Web）和 2 个双端全屏页面（小程序页面栈）：
 * 1. 更换动作  2. 计划日详情  3. 计划槽位面板  4. 动作趋势细项  5. 里程碑徽章墙
 * 同时验证：
 * - 「调整今天」入口与独立页面在 Web 和小程序均已移除
 * - 页面顶部返回按钮、边缘右滑返回、系统 history.back()（popstate）返回
 * - 保留的弹层仍为轻弹层（战报分享、更多操作、未完成轻层、新增自定义动作）
 * - 进行中草稿 training_open_v1 不被误清，空白草稿不覆盖已有草稿，AMRAP 选择实际次数后可撤销重记
 * - 视觉与触控热区（paper #F8F8F8、mint #5BB887 配 #141414、返回按钮 >= 44px、无“动作详情”文案、390/360/320 无横向溢出）
 *
 * 运行：node scripts/verify-subpages.js
 */
var assert = require('assert');
var fs = require('fs');
var http = require('http');
var path = require('path');
var { spawn } = require('child_process');
var GZ = require('../source/utils/engine.js');
var SL = require('../source/utils/set-log.js');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8783;
var CDP_PORT = 9337;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

// ==================== Part A: 小程序页面栈仿真验证 ====================
function verifyMiniprogram() {
  var storage = {};
  var stack = [];
  var appInst = null;
  var registered = {};
  var toasts = [];
  var modals = [];

  global.App = function (cfg) {
    appInst = Object.assign({}, cfg);
    if (typeof appInst.onLaunch === 'function') appInst.onLaunch();
  };
  global.getApp = function () { return appInst; };
  global.getCurrentPages = function () { return stack.slice(); };
  global.Page = function (cfg) { registered[global.__loadingRoute] = cfg; };
  global.wx = {
    getStorageSync: function (k) { return storage[k]; },
    setStorageSync: function (k, v) { storage[k] = v; },
    removeStorageSync: function (k) { delete storage[k]; },
    arrayBufferToBase64: function (buf) { return Buffer.from(buf).toString('base64'); },
    getWindowInfo: function () { return { statusBarHeight: 44, screenWidth: 390, windowWidth: 390, windowHeight: 844 }; },
    getMenuButtonBoundingClientRect: function () { return { top: 48, bottom: 80, height: 32, width: 87, left: 296, right: 383 }; },
    showToast: function (o) { toasts.push(o); },
    showModal: function (o) { modals.push(o); if (o.success) o.success({ confirm: true }); },
    vibrateShort: function () {},
    hideTabBar: function () {},
    showTabBar: function () {},
    pageScrollTo: function () {},
    createSelectorQuery: function () {
      return {
        in() { return this; }, select() { return this; }, fields() { return this; },
        exec(cb) { cb([null]); }
      };
    },
    navigateTo: function (opts) {
      var parts = opts.url.replace(/^\//, '').split('?');
      var route = parts[0], query = {};
      if (parts[1]) parts[1].split('&').forEach(function (kv) {
        var pair = kv.split('=');
        query[pair[0]] = decodeURIComponent(pair[1] || '');
      });
      var prev = stack[stack.length - 1];
      if (prev && prev.onHide) prev.onHide();
      var inst = mountPage(route, query);
      if (opts.success) opts.success();
      if (opts.complete) opts.complete();
      return inst;
    },
    navigateBack: function () {
      if (stack.length <= 1) return;
      var popped = stack.pop();
      if (popped && popped.onUnload) popped.onUnload();
      var top = stack[stack.length - 1];
      if (top && top.onShow) top.onShow();
    },
    switchTab: function (opts) {
      var route = opts.url.replace(/^\//, '').split('?')[0];
      while (stack.length > 1) {
        var popped = stack.pop();
        if (popped && popped.onUnload) popped.onUnload();
      }
      var cur = stack[0];
      if (cur && cur.route === route) {
        if (cur.onShow) cur.onShow();
        return;
      }
      if (cur && cur.onHide) cur.onHide();
      stack = [];
      mountPage(route, {});
    }
  };

  function setPath(obj, key, val) {
    var segs = key.split('.');
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    cur[segs[segs.length - 1]] = val;
  }

  function loadPageDef(route) {
    if (!registered[route]) {
      global.__loadingRoute = route;
      require(path.join(ROOT, 'source', route + '.js'));
    }
    return registered[route];
  }

  function mountPage(route, query) {
    var def = loadPageDef(route);
    var inst = Object.create(def);
    inst.route = route;
    inst.data = JSON.parse(JSON.stringify(def.data || {}));
    inst.setData = function (patch) {
      Object.keys(patch || {}).forEach(function (k) { setPath(inst.data, k, patch[k]); });
    };
    stack.push(inst);
    if (inst.onLoad) inst.onLoad(query || {});
    if (inst.onShow) inst.onShow();
    return inst;
  }

  require(path.join(ROOT, 'source/app.js'));
  var store = require(path.join(ROOT, 'source/utils/store.js'));
  store.setSignedIn('oVerifySubpages');
  var seedDb = GZ.normalize(GZ.defaults(false));
  var seedEntries = GZ.blankDraft(seedDb, 'A1');
  Object.keys(seedEntries).forEach(function (k) {
    seedEntries[k].v = k === 'A1_1' ? 5 : (k === 'A1_4' || k === 'A1_5' ? 16 : '完成');
    seedEntries[k].done = 3;
  });
  GZ.saveRecord(seedDb, { date: GZ.today(), day: 'A1', entries: seedEntries, createdAt: Date.now() });
  store.save(seedDb, { fromCloud: true });

  // 1) verify 「调整今天」 / session-adjust is removed from miniprogram
  var appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'source/app.json'), 'utf8'));
  assert.strictEqual(appJson.pages.indexOf('pages/session-adjust/session-adjust'), -1, 'app.json 不应再注册 session-adjust');
  assert.strictEqual(fs.existsSync(path.join(ROOT, 'source/pages/session-adjust')), false, 'session-adjust 目录应已移除');
  var trainWxml = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxml'), 'utf8');
  assert.strictEqual(trainWxml.indexOf('调整今天'), -1, '小程序 train.wxml 不应再包含「调整今天」');
  assert.strictEqual(trainWxml.indexOf('onAdjust'), -1, '小程序 train.wxml 不应再绑定 onAdjust');
  assert.strictEqual(trainWxml.indexOf('onMenu'), -1, '小程序 train.wxml 不应再绑定 onMenu');

  var train = mountPage('pages/train/train', {});
  assert.strictEqual(typeof train.onAdjust, 'undefined', 'train.js 不应再保留 onAdjust');
  assert.strictEqual(typeof train.openAdjustPage, 'undefined', 'train.js 不应再保留 openAdjustPage');
  // 2) 选择动作 -> 只改本组目标 -> 更换动作 -> 返回同一个槽位。
  const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
  const slotId = train.focus;
  const group = (extra, value) => event({ slot: slotId, ...extra }, value);
  train.onRow(group());
  train.openGroupEditor(group({ i: 0 }));
  train.onGroupInput(group({ k: 'reps' }, '8'));
  train.onGroupTarget();
  assert.strictEqual(train.data.qm.done, 0, '保存本组目标不记组');
  train.openMore(group());
  assert.strictEqual(train.data.moreOpen, true);
  train.onMoreAction(event({ action: 'swap' }));
  assert.strictEqual(train.data.moreOpen, false);
  assert.strictEqual(stack.length, 2, '更换动作应 push 为独立页面');
  assert.strictEqual(stack[1].route, 'pages/exercise-swap/exercise-swap');
  var swapPage = stack[1];
  assert(swapPage.data.swap && swapPage.data.swap.badgeLabel, '更换动作提供计划对应的层级标签');
  swapPage.swapQ({ detail: { value: '硬拉' } });
  wx.navigateBack();
  assert.strictEqual(stack.length, 1, '更换动作返回后回到训练页');
  assert.ok(train.data.exBlocks.every(b => b.qm.dots.length === b.item.sets), '更换动作返回后每行仍显示各自的组');
  assert.strictEqual(train.data.qm.slot, slotId, '更换动作返回后仍在同一个槽位');
  assert.strictEqual(Number(train.data.qm.goalNum), 8);
  var openAfterSwap = store.loadOpen();
  assert.strictEqual(Number(openAfterSwap.drafts[train.day][slotId].pending.reps), 8, '更换动作返回后不清空进行中草稿');

  // 2.5) 改重同步到计划和未记组；改次数只影响本组。
  const origWeight = Number(train.data.qm.weight);
  const planWeight = () => GZ.buildTrain(store.load(), { day: train.day }).items.find(it => it.slotId === slotId).weight;
  const increase = group({ k: 'weight', d: 1 });
  const modalCount = modals.length;
  train.openGroupEditor(group({ i: 0 }));
  train.onGroupStep(increase);
  const steppedWeight = Number(train.data.groupEditor.weight);
  assert(steppedWeight > origWeight, '单组步进加重量应生效');
  train.onGroupTarget();
  assert.strictEqual(Number(train.data.qm.weight), steppedWeight, '卡片应立即同步本组目标');
  assert.strictEqual(planWeight(), steppedWeight);
  assert.strictEqual(modals.length, modalCount, '保存目标无需再确认调重');
  assert.strictEqual(train.entry(slotId).w, undefined);
  train.onUnload();
  stack = [];
  var trainReload = mountPage('pages/train/train', {});
  assert.strictEqual(trainReload.data.qm.slot, slotId);
  assert.strictEqual(Number(trainReload.data.qm.weight), steppedWeight, '重进训练页后本组重量应保留');
  trainReload.openGroupEditor(group({ i: 0 }));
  assert.strictEqual(Number(trainReload.data.groupEditor.weight), steppedWeight);
  assert.strictEqual(Number(trainReload.data.groupEditor.reps), 8);
  trainReload.onGroupSave();
  assert.strictEqual(trainReload.entry(slotId).groups[0].weight, steppedWeight);
  assert.strictEqual(trainReload.entry(slotId).groups[0].reps, 8);
  assert.strictEqual(Number(trainReload.data.qm.weight), steppedWeight, '下一组沿用更新后的计划重量');
  assert.strictEqual(Number(trainReload.data.qm.goalNum), SL.prescribedReps(trainReload.data.vm.items[0], 1));
  assert.ok(trainReload.data.qm.restActive);
  trainReload.restUntil = Date.now() + 9000;
  trainReload.tickRest();
  assert.strictEqual(trainReload.data.groupEditor, null, '休息倒计时不能重新打开编辑器');
  assert.ok(trainReload.data.qm.restUrgent);
  trainReload.logRest(group({ d: 30 }));
  assert.strictEqual(trainReload.data.groupEditor, null, '调整休息时长不能打开编辑器');
  assert.ok(!trainReload.data.qm.restUrgent);
  assert.strictEqual(trainReload.data.qm.slot, slotId);
  assert.ok(trainReload.data.qm.restActive);
  trainReload.logSkipRest();
  assert.strictEqual(trainReload.data.qm.restActive, false);

  // 更正已记组不改计划；编辑当前组目标不能改写已完成的重量。
  const dot = i => trainReload.onQmDot(group({ i }));
  trainReload.openGroupEditor(group({ i: 0 }));
  assert.strictEqual(trainReload.data.groupEditor.correcting, true);
  trainReload.onGroupStep(increase);
  const corrected = Number(trainReload.data.groupEditor.weight);
  assert(corrected > steppedWeight, '更正时步进加重量应生效');
  trainReload.onGroupSave();
  assert.strictEqual(trainReload.entry(slotId).groups[0].weight, corrected);
  assert.strictEqual(Number(trainReload.data.qm.weight), steppedWeight, '更正本组不改后续组');
  assert.strictEqual(planWeight(), steppedWeight, '更正已记重量不改计划');
  trainReload.openGroupEditor(group({ i: 1 }));
  trainReload.onGroupInput(group({ k: 'weight' }, String(origWeight)));
  trainReload.onGroupTarget();
  assert.strictEqual(Number(trainReload.data.qm.weight), origWeight);
  assert.strictEqual(planWeight(), origWeight);
  assert.strictEqual(trainReload.entry(slotId).w, undefined, '普通动作调计划重量，不留下本次覆盖值');
  trainReload.openGroupEditor(group({ i: 1 }));
  assert.strictEqual(Number(trainReload.data.groupEditor.weight), origWeight, '再次编辑不能残留旧目标');
  trainReload.closeGroupEditor();

  // 2.6) 只点当前组，切动作、返回和休息到期。
  dot(1);
  trainReload.tickRest();
  assert.strictEqual(trainReload.data.groupEditor, null, '当前普通组点圈直接记录');
  assert.strictEqual(trainReload.data.qm.done, 2);
  assert.deepStrictEqual(trainReload.entry(slotId).groups.map(g => g.weight), [corrected, origWeight]);
  const exercise = trainReload.data.vm.items.find(it => it.slotId === slotId);
  assert.strictEqual(SL.groupTarget(exercise, trainReload.entry(slotId), 2).weight, origWeight);
  const otherSlot = trainReload.data.vm.items.find(it => it.slotId !== slotId).slotId;
  trainReload.onRow(event({ slot: otherSlot }));
  trainReload.tickRest();
  assert.ok(!trainReload.data.qm.restActive, '其他动作不显示本动作倒计时');
  trainReload.onRow(group());
  assert.ok(trainReload.data.qm.restActive, '切回原动作应恢复倒计时');
  trainReload.restUntil = Date.now() - 1;
  trainReload.tickRest();
  assert.ok(!trainReload.data.qm.restActive, '倒计时到期后自动收起');
  assert.strictEqual(trainReload.data.qm.dots.filter(d => d.done).length, 2);

  // 2.7) 中间组不能跳记；点末组可补齐，带 + 时先选次数，取消不写入。
  const listWxml = fs.readFileSync(path.join(ROOT, 'source/pages/train/exercise-list.wxml'), 'utf8');
  const editorWxml = fs.readFileSync(path.join(ROOT, 'source/pages/train/group-editor.wxml'), 'utf8');
  assert.match(trainWxml, /<include src="\.\/group-editor\.wxml"/);
  assert.match(listWxml, /<picker[^>]*bindchange="onQmGateReps"/);
  assert.match(listWxml, /disabled="{{lastSet\.reps === ''}}"[^>]*bindtap="onQmGateSave"/);
  assert.match(listWxml, /bindtap="onQmGateCancel"/);
  assert.match(editorWxml, /<input [^>]*value="{{groupEditor\.reps}}"[^>]*bindinput="onGroupInput"/);
  assert.doesNotMatch(editorWxml, /groupEditor\.scope|onGroupScope|data-scope/);
  const last = exercise.sets - 1;
  dot(last - 1);
  assert.strictEqual(trainReload.data.lastSet, null);
  assert.strictEqual(trainReload.data.qm.done, 2);
  dot(last);
  assert.strictEqual(trainReload.data.lastSet.done, 2);
  assert.strictEqual(trainReload.data.lastSet.index, last);
  trainReload.onQmGateCancel();
  assert.strictEqual(trainReload.data.qm.done, 2);
  assert.strictEqual(trainReload.data.groupEditor, null);
  for (let i = 2; i < last; i++) dot(i);
  assert.strictEqual(trainReload.data.qm.done, last);
  assert.ok(trainReload.data.qm.dots[last].amrap && trainReload.data.qm.restActive);
  trainReload.openGroupEditor(group({ i: last }));
  assert.strictEqual(trainReload.data.groupEditor.i, last);
  trainReload.onGroupInput(group({ k: 'reps' }, ''));
  trainReload.onGroupSave();
  assert.strictEqual(trainReload.data.qm.done, last);
  trainReload.onGroupInput(group({ k: 'reps' }, '5'));
  trainReload.tickRest();
  assert.strictEqual(trainReload.data.groupEditor.reps, '5', '倒计时刷新不能覆盖正在输入的次数');
  trainReload.onGroupTarget();
  assert.strictEqual(trainReload.data.qm.done, last, '改末组目标不记组');
  assert.strictEqual(parseInt(trainReload.data.qm.goalNum, 10), 5);
  const previousGroups = structuredClone(trainReload.entry(slotId).groups);
  trainReload.openMore(group());
  trainReload.onMoreAction(event({ action: 'all' }));
  assert.strictEqual(trainReload.data.moreOpen, false);
  assert.strictEqual(trainReload.data.groupEditor, null);
  assert.strictEqual(trainReload.data.lastSet.value, 5);
  assert.strictEqual(trainReload.data.lastSet.reps, '');
  assert.deepStrictEqual(trainReload.entry(slotId).groups, previousGroups);
  trainReload.onQmGateReps(group({}, '5'));
  trainReload.onQmGateSave(group());
  assert.strictEqual(trainReload.entry(slotId).groups[last].reps, 5);
  assert.strictEqual(trainReload.data.qm.slot, otherSlot);
  dot(last);
  assert.deepStrictEqual(trainReload.entry(slotId).groups, previousGroups, '撤销末组保留之前记下和更正的组');
  assert.strictEqual(trainReload.data.qm.slot, slotId);
  assert.strictEqual(trainReload.data.qm.dots[last].now, true);
  assert.strictEqual(parseInt(trainReload.data.qm.goalNum, 10), 5);
  dot(last);
  assert.strictEqual(trainReload.data.groupEditor, null);
  assert.strictEqual(trainReload.data.lastSet.reps, '');
  trainReload.onQmGateReps(group({}, '7'));
  trainReload.onQmGateSave(group());
  assert.strictEqual(trainReload.entry(slotId).groups[last].reps, 7);
  assert.strictEqual(trainReload.data.qm.slot, otherSlot, '完成动作后聚焦下一动作');
  assert.strictEqual(stack.length, 1);

  // 3) plan -> session-detail -> openShare -> plan opens kept share-sheet without stacking
  var db = store.load();
  assert(db.records && db.records.length > 0, '档案应含训练记录');
  var recId = db.records[0].id;
  wx.switchTab({ url: '/pages/plan/plan' });
  var plan = stack[0];
  plan.onCell({ currentTarget: { dataset: { c: { status: 'done', recordId: recId, day: db.records[0].day } } } });
  assert.strictEqual(stack.length, 2, '计划日详情应 push 为独立页面');
  assert.strictEqual(stack[1].route, 'pages/session-detail/session-detail');
  var det = stack[1];
  assert(det.data.detail && det.data.detail.id === recId, '计划日详情加载对应记录');
  var planWxml = fs.readFileSync(path.join(ROOT, 'source/pages/plan/plan.wxml'), 'utf8');
  assert(planWxml.indexOf('c.dateShort') >= 0 && planWxml.indexOf("c.status === 'done' && c.dateShort") >= 0, '小程序 plan.wxml 仅在完成格渲染短月日');
  var detWxml = fs.readFileSync(path.join(ROOT, 'source/pages/session-detail/session-detail.wxml'), 'utf8');
  assert(detWxml.indexOf('<view class="sub-title">{{detail.dateText}}</view>') >= 0, '小程序 session-detail.wxml 主标题应为 dateText');
  assert(detWxml.indexOf('<text class="sub-meta">{{detail.day}} {{detail.dayName}} · {{detail.weekText}} · 容量 {{detail.vol}} kg') >= 0, '小程序 session-detail.wxml 副行应为日代号+日名+周次+容量');
  det.openShare();
  assert.strictEqual(det.data.shareOpen, true, '单次详情页可直接展开分享卡片');
  det.closeShare();
  assert.strictEqual(det.data.shareOpen, false);

  // 4) plan -> session-detail -> editRecord -> independent session-edit page (never hijacks train tab)
  assert.notStrictEqual(appJson.pages.indexOf('pages/session-edit/session-edit'), -1, 'app.json 应注册 session-edit 独立编辑页');
  assert.strictEqual(stack.length, 2);
  stack[1].editRecord();
  assert.strictEqual(stack.length, 3, '修改这次应 push 为独立编辑页，保留计划日详情在栈底');
  assert.strictEqual(stack[2].route, 'pages/session-edit/session-edit');
  var editPage = stack[2];
  assert.strictEqual(editPage.recordId, recId, '编辑页加载对应记录');
  assert(editPage.data.items && editPage.data.items.length > 0, '编辑页应展示该次动作列表');
  var origRec = GZ.getRecord(require(path.join(ROOT, 'source/utils/store.js')).load(), recId);
  var origT1V = origRec.entries.A1_1.v;
  assert.strictEqual(editPage.data.items[0].value, origT1V, '编辑页 T1 应拉取已完成次数而非空值');
  assert(editPage.data.items[0].weight > 0, '编辑页 T1 应拉取已完成重量');
  assert.strictEqual(editPage.data.items[1].value, '完成', '编辑页 T2 应拉取已完成状态');
  // 取消编辑应直接退回 session-detail，不改动数据、不切去训练页
  editPage.onStep({ currentTarget: { dataset: { slot: 'A1_1', d: '1' } } });
  assert.strictEqual(editPage.data.items[0].value, origT1V + 1);
  editPage.onCancel();
  assert.strictEqual(stack.length, 2, '取消编辑应退回计划日详情页');
  assert.strictEqual(stack[1].route, 'pages/session-detail/session-detail');
  assert.strictEqual(GZ.getRecord(require(path.join(ROOT, 'source/utils/store.js')).load(), recId).entries.A1_1.v, origT1V, '取消编辑不得改写原记录');
  // 再次进入编辑页并保存修改 -> 应落盘并退回已刷新的 session-detail
  stack[1].editRecord();
  assert.strictEqual(stack.length, 3);
  stack[2].onStep({ currentTarget: { dataset: { slot: 'A1_1', d: '1' } } });
  stack[2].onNote({ detail: { value: '小程序历史核对修改' } });
  stack[2].onSave();
  assert.strictEqual(stack.length, 2, '保存修改后应退回计划日详情页');
  assert.strictEqual(stack[1].route, 'pages/session-detail/session-detail');
  assert.strictEqual(GZ.getRecord(require(path.join(ROOT, 'source/utils/store.js')).load(), recId).entries.A1_1.v, origT1V + 1, '保存修改应持久化新次数');
  assert.strictEqual(stack[1].data.detail.note, '小程序历史核对修改', '计划日详情应立即刷新为新备注');
  // 还原原值以免影响后续检查
  stack[1].editRecord();
  stack[2].onStep({ currentTarget: { dataset: { slot: 'A1_1', d: '-1' } } });
  stack[2].onNote({ detail: { value: origRec.note || '' } });
  stack[2].onSave();
  // 数据首页：出勤、部位、计划和动作各自只有一个目的地。
  wx.switchTab({ url: '/pages/stats/stats' });
  const stats = stack[0];
  const planId = stats.data.viewPid;
  const focus = stats.data.lifetime.focus;
  assert.ok(focus);
  stats.onAxis(event({ id: 'lower' }));
  assert.ok(stats.data.selectedAxis.bars.length && stats.data.selectedAxis.note);
  stats.toggleSources();
  assert.ok(stats.data.sourcesOpen);
  stats.onAxis(event({ id: 'push' }));
  assert.strictEqual(stats.data.sourcesOpen, false);
  assert.strictEqual(stats.data.selectedAxis.id, 'push');
  stats.onAxis(event({ id: 'push' }));
  assert.strictEqual(stats.data.selectedAxis, null);
  stats.openTrend(event({ tab: 'muscle' }));
  assert.strictEqual(stack[1].route, 'pages/trend-detail/trend-detail');
  assert.strictEqual(stack[1].data.range, '28');
  assert.strictEqual(stack[1].data.attendance.length, 0);
  assert.strictEqual(stack[1].data.region, focus);
  const sourcePlan = stack[1].data.selectedRegion.plans[0];
  const action = sourcePlan.actions[0];
  stack[1].openSession(event({ id: action.records[0].id, pid: sourcePlan.id }));
  assert.strictEqual(stack[2].route, 'pages/session-detail/session-detail');
  assert.strictEqual(stack[2].data.viewPid, sourcePlan.id);
  wx.navigateBack();
  assert.strictEqual(stack[1].data.region, focus);
  stack[1].onRange(event({ range: 'all' }));
  assert.strictEqual(stack[1].data.range, 'all');
  wx.navigateBack();
  stats.openTrend(event({ tab: 'attendance' }));
  assert.strictEqual(stack[1].data.attendance.length, 84);
  assert.strictEqual(stack[1].data.selectedRegion, null);
  assert.strictEqual(stack[1].data.days[0].records[0].pid, planId);
  wx.navigateBack();
  const guide = stats.data.planGuide;
  assert.ok(guide.position && guide.sessions && guide.rate);
  assert.ok(!stats.data.planSummary, '首页不下发计划解读');
  stats.openTrend(event({ tab: 'power' }));
  assert.strictEqual(stack[1].data.tab, 'power');
  assert.strictEqual(stack[1].data.viewPid, planId);
  wx.navigateBack();
  assert.strictEqual(stats.data.viewPid, planId);
  const pr = stats.data.records[0];
  assert.match(pr.src, /^data:image\/svg\+xml/);
  stats.openExDetail(event(pr));
  assert.strictEqual(stack[1].route, 'pages/exercise-detail/exercise-detail');
  assert.ok(stack[1].data.detail.points.some(p => p.sid === pr.recordId && p.unit === pr.unit));
  stack[1].openSource();
  assert.strictEqual(stack[2].data.detail.id, pr.recordId);
  assert.strictEqual(stack[2].data.viewPid, planId);
  wx.navigateBack();
  wx.navigateBack();
  stats.showHonors();
  assert.strictEqual(stack[1].route, 'pages/stats-goals/stats-goals');
  assert.strictEqual(stack[1].data.gtab, 1);
  assert.match(stack[1].data.goals.trivia.text, /\d+(?:\.\d+)? 吨/, '已获荣誉的累计举起卡片应收到含吨位的文本');
  assert.strictEqual(stats.data.lifetime.honorCount, stack[1].data.honors.length);
  wx.navigateBack();
  stats.openTrend(event({ tab: 'review' }));
  assert.strictEqual(stack[1].route, 'pages/stats-review/stats-review');
  assert.strictEqual(stack[1].data.viewPid, planId);
  const note = stack[1].data.journey.notes.sessions;
  assert.ok(note.title && note.text);
  const metrics = stack[1].data.journey.metrics;
  assert.strictEqual(metrics[0].value, guide.sessions);
  const rate = metrics.find(m => m.key === 'rate');
  assert.strictEqual(guide.rate, rate ? `${rate.value}%` : '—');
  const review = stack[1];
  assert.strictEqual(review.data.focusKey, 'movements');
  review.openExDetail(event({ name: review.data.rows[0].name }));
  assert.strictEqual(stack[2].route, 'pages/exercise-detail/exercise-detail');
  assert.strictEqual(stack[2].viewPid, planId);
  wx.navigateBack();
  review.selectFocus(event({ key: 'load' }));
  const load = review.data.loads[review.data.loadIndex];
  review.openSession(event({ id: load.bars[review.data.barIndex].id }));
  assert.strictEqual(stack[2].route, 'pages/session-detail/session-detail');
  assert.strictEqual(stack[2].data.viewPid, planId);
  wx.navigateBack();
  assert.strictEqual(review.data.focusKey, 'load');
  review.selectFocus(event({ key: 'history' }));
  stack[1].selectMetric(event({ key: metrics[1].key }));
  assert.strictEqual(stack[1].data.metricKey, metrics[1].key);
  assert.ok(stack[1].data.hasLoad && stack[1].data.recap.status);
  stack[1].openLoad();
  assert.strictEqual(stack[2].data.tab, 'load');
  assert.strictEqual(stack[2].data.viewPid, planId);
  wx.navigateBack();
  assert.strictEqual(stack[1].data.metricKey, metrics[1].key, '从负荷明细返回保留图表选择');
  stack[1].openQuality();
  assert.strictEqual(stack[2].data.tab, 'quality');
  wx.navigateBack();
  stack[1].openSession(event({ id: recId }));
  assert.strictEqual(stack[2].route, 'pages/session-detail/session-detail');
  stack[2].editRecord();
  assert.strictEqual(stack.length, 4);
  assert.strictEqual(stack[3].route, 'pages/session-edit/session-edit');
  stack[3].onCancel();
  assert.strictEqual(stack.length, 3);
  wx.navigateBack();
  assert.strictEqual(stack.length, 2);
  wx.navigateBack();
  assert.strictEqual(stack.length, 1);
  assert.strictEqual(stack[0].route, 'pages/stats/stats');
  wx.switchTab({ url: '/pages/train/train' });
  stack[0].gotoGoals(event({ gtab: 1 }));
  assert.strictEqual(stack[1].route, 'pages/stats-goals/stats-goals');
  assert.strictEqual(stack[1].data.gtab, 1);
  wx.navigateBack();
  assert.strictEqual(stack[0].route, 'pages/train/train');
  stack[0].gotoStats();
  assert.strictEqual(stack[0].route, 'pages/stats/stats');
  assert.ok(!stack[0].onSeg && !stack[0].data.goals);

  console.log('ok  小程序页面栈：调整今天已移除，更换动作 / 计划日详情 / 独立历史编辑页推入、数据回填、取消与保存均通过');
}

(async function main() {
  verifyMiniprogram();
  console.log("subpages verify ok");
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
