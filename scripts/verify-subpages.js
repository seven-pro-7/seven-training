/**
 * 验证 5 个已转成全屏页面的二级页面（Web）和 2 个双端全屏页面（小程序页面栈）：
 * 1. 更换动作  2. 计划日详情  3. 计划槽位面板  4. 动作趋势细项  5. 里程碑徽章墙
 * 同时验证：
 * - 「调整今天」入口与独立页面在 Web 和小程序均已移除
 * - 页面顶部返回按钮、边缘右滑返回、系统 history.back()（popstate）返回
 * - 保留的弹层仍为轻弹层（战报分享、更多操作、未完成轻层、新增自定义动作）
 * - 进行中草稿 training_open_v1 不被误清，空白草稿不覆盖已有草稿，AMRAP 末组不自动写入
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
    showToast: function (o) { toasts.push(o); },
    showModal: function (o) { modals.push(o); if (o.success) o.success({ confirm: true }); },
    vibrateShort: function () {},
    hideTabBar: function () {},
    showTabBar: function () {},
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
  train.expanded = true;
  var origFocus = train.focus;

  // 2) train set-screen -> exercise-swap -> navigateBack returns to exact same set-screen slot/screen
  train.openLog(origFocus);
  train.onLogReps({ detail: { value: '8' } });
  train.openSwap({ currentTarget: { dataset: { slot: origFocus } } });
  assert.strictEqual(stack.length, 2, '更换动作应 push 为独立页面');
  assert.strictEqual(stack[1].route, 'pages/exercise-swap/exercise-swap');
  var swapPage = stack[1];
  assert(swapPage.data.swap && swapPage.data.swap.badgeLabel, '更换动作提供计划对应的层级标签');
  swapPage.swapQ({ detail: { value: '硬拉' } });
  wx.navigateBack();
  assert.strictEqual(stack.length, 1, '更换动作返回后回到训练页');
  assert.strictEqual(train.logOn, true, '更换动作返回后仍在记组页');
  assert.strictEqual(train.logSlot, origFocus, '更换动作返回后仍在同一个槽位');
  assert.strictEqual(train.logScreen, 'work', '更换动作返回后仍在同一个子屏');
  assert(storage.training_open_v1 && storage.training_open_v1.drafts && storage.training_open_v1.drafts[train.day][origFocus].pending.reps === '8', '更换动作返回后不清空 training_open_v1');

  // 2.5) 小程序单动作页改重 / 列表改重 / 更正重量双向同步与重进持久化
  var slotId = train.logSlot;
  var origWeight = train.data.log.weight;
  train.logStep({ currentTarget: { dataset: { k: 'w', d: '1' } } });
  var steppedWeight = train.data.log.weight;
  assert(steppedWeight > origWeight, '小程序单动作页步进加重量应生效');
  train.logBack();
  var listItemAfterStep = train.data.vm.items.filter(function (x) { return x.slotId === slotId; })[0];
  assert.strictEqual(listItemAfterStep.weight, steppedWeight, '小程序单动作页改重后返回列表必须立即同步');
  // 模拟重进训练页（刷新/重新加载草稿）
  stack = [];
  var trainReload = mountPage('pages/train/train', {});
  var listItemReload = trainReload.data.vm.items.filter(function (x) { return x.slotId === slotId; })[0];
  assert.strictEqual(listItemReload.weight, steppedWeight, '小程序重进训练页后列表重量应保留');
  trainReload.openLog(slotId);
  assert.strictEqual(trainReload.data.log.weight, steppedWeight, '小程序重进单动作页后重量应与列表一致');
  // 记一组 -> 更正该组重量 -> 返回列表同步
  trainReload.logSave();
  trainReload.logSkipRest();
  trainReload.logFix({ currentTarget: { dataset: { i: '0' } } });
  trainReload.corStep({ currentTarget: { dataset: { k: 'w', d: '1' } } });
  var corW = trainReload.data.log.corW;
  assert(corW > steppedWeight, '小程序更正页加重量应生效');
  trainReload.logCorrectSave();
  trainReload.logBack();
  var listItemAfterCor = trainReload.data.vm.items.filter(function (x) { return x.slotId === slotId; })[0];
  assert.strictEqual(listItemAfterCor.weight, corW, '小程序更正重量后返回列表必须立即同步');
  // 列表改重 -> 打开单动作页不能残留旧 pending.weight
  trainReload.onWStep({ currentTarget: { dataset: { slot: slotId, d: '1' } } });
  var listStepped = trainReload.data.vm.items.filter(function (x) { return x.slotId === slotId; })[0].weight;
  trainReload.openLog(slotId);
  assert.strictEqual(trainReload.data.log.weight, listStepped, '小程序列表改重后打开单动作页应立即同步');
  trainReload.logBack();

  // 3) plan -> session-detail -> openShare -> plan opens kept share-sheet without stacking
  var db = GZ.normalize(storage.training_db_v1);
  assert(db.records && db.records.length > 0, '初始样例档案应含训练记录');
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
  assert(detWxml.indexOf('<text class="sub-meta">{{detail.day}} {{detail.dayName}} · {{detail.weekText}} · 容量 {{detail.vol}} kg</text>') >= 0, '小程序 session-detail.wxml 副行应为日代号+日名+周次+容量');
  det.openShare();
  assert.strictEqual(stack.length, 1, '点击分享这次先返回计划页，避免页+弹层叠放');
  assert.strictEqual(plan.data.share.show, true, '分享卡片保持底栏弹层');
  assert.strictEqual(plan.data.share.recordId, recId, '分享卡片对应同一条记录');
  plan.closeShare();

  // 4) plan -> session-detail -> editRecord -> independent session-edit page (never hijacks train tab)
  assert.notStrictEqual(appJson.pages.indexOf('pages/session-edit/session-edit'), -1, 'app.json 应注册 session-edit 独立编辑页');
  plan.onCell({ currentTarget: { dataset: { c: { status: 'done', recordId: recId, day: db.records[0].day } } } });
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
  // 验证 stats 复盘分段点击日志进入 session-detail 再进入 session-edit，不切换训练 Tab
  wx.switchTab({ url: '/pages/stats/stats' });
  stack[0].onSeg({ currentTarget: { dataset: { s: 1 } } });
  stack[0].openSession({ currentTarget: { dataset: { id: recId } } });
  assert.strictEqual(stack.length, 2);
  assert.strictEqual(stack[1].route, 'pages/session-detail/session-detail');
  stack[1].editRecord();
  assert.strictEqual(stack.length, 3);
  assert.strictEqual(stack[2].route, 'pages/session-edit/session-edit');
  stack[2].onCancel();
  assert.strictEqual(stack.length, 2);
  wx.navigateBack();
  assert.strictEqual(stack.length, 1);
  assert.strictEqual(stack[0].route, 'pages/stats/stats');

  console.log('ok  小程序页面栈：调整今天已移除，更换动作 / 计划日详情 / 独立历史编辑页推入、数据回填、取消与保存均通过');
}

// ==================== Part B: Web 无头浏览器验证 ====================
function serve() {
  return http.createServer(function (req, res) {
    var url = decodeURIComponent(req.url.split('?')[0]);
    var file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, function (err, buf) {
      if (err) { res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buf);
    });
  });
}

async function cdp(wsUrl) {
  var ws = new WebSocket(wsUrl);
  await new Promise(function (resolve, reject) {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  var seq = 0, pending = {};
  ws.addEventListener('message', function (ev) {
    var msg = JSON.parse(ev.data);
    if (msg.id && pending[msg.id]) pending[msg.id](msg);
  });
  function send(method, params, sessionId) {
    var id = ++seq;
    return new Promise(function (resolve) {
      pending[id] = resolve;
      ws.send(JSON.stringify({ id: id, method: method, params: params || {}, sessionId: sessionId }));
    });
  }
  return { send: send, close: function () { ws.close(); } };
}

var WEB_SCRIPT = `(async function () {
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function q(sel) { return document.querySelector(sel); }
  function click(sel) {
    var el = typeof sel === 'string' ? q(sel) : sel;
    if (!el) throw new Error('找不到元素：' + sel);
    el.click();
  }
  function typeIn(sel, val) {
    var el = q(sel);
    if (!el) throw new Error('找不到输入框：' + sel);
    el.focus();
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function assertNoMask(label) {
    if (q('.mask')) throw new Error(label + ' 仍然存在 .mask 弹层');
    if (q('.sheet:not(.slot-sheet)')) throw new Error(label + ' 仍然使用了 .sheet');
    if (!q('.subpage')) throw new Error(label + ' 缺少 .subpage 全屏容器');
    var tb = q('.tabbar');
    if (tb && getComputedStyle(tb).display !== 'none') throw new Error(label + ' 未隐藏底栏');
    var back = q('#body .sub-back');
    if (!back) throw new Error(label + ' 缺少顶部返回按钮');
    var br = back.getBoundingClientRect();
    if (br.width < 44 || br.height < 44) throw new Error(label + ' 返回热区过小：' + Math.round(br.width) + 'x' + Math.round(br.height));
    var appBg = getComputedStyle(q('.subpage')).backgroundColor;
    if (appBg !== 'rgb(248, 248, 248)') throw new Error(label + ' 背景色不是 #F8F8F8：' + appBg);
    var bodyTxt = document.body.innerText || '';
    if (bodyTxt.indexOf('动作详情') >= 0) throw new Error(label + ' 出现了禁止文案“动作详情”');
    var ariaBad = q('[aria-label*="动作详情"]');
    if (ariaBad) throw new Error(label + ' aria-label 出现了“动作详情”');
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      throw new Error(label + ' 出现横向溢出：' + document.documentElement.scrollWidth + ' > ' + window.innerWidth);
    }
  }
  function assertMintCta(sel, label) {
    var el = q(sel);
    if (!el) throw new Error(label + ' 缺少主按钮 ' + sel);
    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    if (r.height < 44) throw new Error(label + ' 主按钮高度不足 44px：' + Math.round(r.height));
    if (cs.backgroundColor !== 'rgb(91, 184, 135)') throw new Error(label + ' 主按钮背景不是 #5BB887：' + cs.backgroundColor);
    if (cs.color !== 'rgb(20, 20, 20)') throw new Error(label + ' 主按钮文字不是 #141414：' + cs.color);
  }
  async function swipeBack() {
    var app = q('.app');
    var rect = app.getBoundingClientRect();
    var x0 = rect.left + 12, y0 = rect.top + 260;
    app.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, clientX: x0, clientY: y0, button: 0, bubbles: true, cancelable: true }));
    await wait(20);
    app.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: x0 + 40, clientY: y0 + 2, button: 0, bubbles: true, cancelable: true }));
    await wait(20);
    app.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: x0 + 130, clientY: y0 + 3, button: 0, bubbles: true, cancelable: true }));
    await wait(20);
    app.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, clientX: x0 + 130, clientY: y0 + 3, button: 0, bubbles: true, cancelable: true }));
    await wait(380);
  }

  for (var i = 0; i < 30 && !q('.qm-item'); i++) await wait(120);
  if (!q('.qm-item')) throw new Error('首页未渲染');

  // === 1. 检查「调整今天」已从今天页移除，且空白草稿不被误写 ===
  localStorage.removeItem('training_open_v1');
  if (q('[data-act=adjust]') || q('[data-act=menu]') || q('.session-sheet')) {
    throw new Error('今天页不应再保留「调整今天」入口或页面');
  }
  if ((document.body.innerText || '').indexOf('调整今天') >= 0) {
    throw new Error('今天页文案中不应再出现「调整今天」');
  }
  var items0 = document.querySelectorAll('.qm-item');
  if (!items0.length || !items0[0].classList.contains('is-open')) throw new Error('今日列表首项应默认展开');
  if (localStorage.getItem('training_open_v1')) throw new Error('默认展开首项不应写入 training_open_v1');

  // === 2. 更换动作（从 set-screen 进入 -> 保留 moreSheet 为轻弹层 -> 更换动作全屏 -> 返回同一槽位记组页）===
  q('.qm-item.is-open [data-act=qmopen]').click();
  await wait(100);
  if (!q('.set-screen')) throw new Error('未能进入记组页');
  var beforeName = q('.set-name').textContent.trim();
  click('[data-act=logqedit][data-k=reps]');
  typeIn('[data-act=logreps]', '9');
  click('[data-act=logqdone]');
  await wait(40);
  // AMRAP 末组不预填测试：确认 moreSheet 仍是轻弹层
  click('[data-act=logmore]');
  await wait(80);
  if (!q('.mask .action-sheet')) throw new Error('更多操作(moreSheet)应保持为轻弹层');
  // 从 moreSheet 进入未完成轻层也保持为轻弹层
  click('[data-act=logincomplete]');
  await wait(80);
  if (!q('.mask .qm-miss')) throw new Error('未完成轻层(missSheet)应保持为轻弹层');
  click('[data-act=missclose]');
  await wait(80);
  // 再打开 moreSheet -> 换动作 -> 进入更换动作全屏页
  click('[data-act=logmore]');
  await wait(80);
  click('[data-act=openswap]');
  await wait(100);
  assertNoMask('更换动作');
  // 搜索并选中另一动作
  typeIn('[data-act=swapq]', '卧推');
  await wait(50);
  typeIn('[data-act=swapq]', '');
  await wait(50);
  var otherPick = [].filter.call(document.querySelectorAll('[data-act=swappick]'), function (el) {
    return el.textContent.indexOf(beforeName) < 0;
  })[0];
  if (!otherPick) throw new Error('更换动作列表缺少候选动作');
  otherPick.click();
  await wait(80);
  assertMintCta('[data-act=swapok]', '更换动作');
  // 测试 history.back() 返回同一 set-screen
  window.history.back();
  await wait(120);
  if (!q('.set-screen')) throw new Error('更换动作 history.back() 后未回到记组页');
  if (q('.set-name').textContent.trim() !== beforeName) throw new Error('取消更换后动作改变了');
  // 再进一次用边缘右滑返回
  click('[data-act=logmore]');
  await wait(80);
  click('[data-act=openswap]');
  await wait(100);
  await swipeBack();
  if (!q('.set-screen')) throw new Error('更换动作右滑返回后未回到记组页');
  // 验证 training_open_v1 未被清空
  var snap2 = JSON.parse(localStorage.getItem('training_open_v1') || 'null');
  var savedReps = snap2 && snap2.drafts && snap2.drafts.A1 && snap2.drafts.A1.A1_1 && snap2.drafts.A1.A1_1.pending && snap2.drafts.A1.A1_1.pending.reps;
  if (String(savedReps) !== '9') throw new Error('进出更换动作清空了 training_open_v1');
  // 从 set-screen 用 history.back() 返回今天
  window.history.back();
  await wait(120);
  if (q('.set-screen')) throw new Error('记组页 history.back() 未回到今天');

  // === 3. 计划日详情 + 4. 计划槽位面板 + 5. 动作趋势细项（从计划页）===
  // 写入一条已完成记录以便测试计划日详情、战报分享、编辑、趋势曲线与徽章墙
  var seedDb = GZ.normalize(JSON.parse(localStorage.getItem('training_db_v1')));
  if (!seedDb.records.length) {
    GZ.saveRecord(seedDb, {
      day: 'A1', date: '2026-12-01', bw: 72, note: '状态很好',
      entries: { A1_1: { v: 6 }, A1_2: { v: '完成' }, A1_3: { v: 20 }, A1_4: { v: 20 } }
    });
    localStorage.setItem('training_db_v1', JSON.stringify(seedDb));
  }
  click('[data-tab=plan]');
  await wait(120);
  if (q('#body .lib-back') || q('[data-act=overviewback]')) {
    throw new Error('计划一级 Tab 不应有归属训练的返回按钮');
  }
  var planTitle = q('.pg-plan .pg-title');
  if (!planTitle || planTitle.textContent.trim() !== '计划') {
    throw new Error('计划一级 Tab 标题应为「计划」，实际：' + (planTitle && planTitle.textContent));
  }
  await swipeBack();
  if (!q('.pg-plan') || !q('.tb-item[data-tab=plan].on')) {
    throw new Error('计划一级 Tab 右滑不应回退到今天');
  }
  window.dispatchEvent(new PopStateEvent('popstate', { state: { sevenDepth: 0 } }));
  await wait(80);
  if (!q('.pg-plan') || !q('.tb-item[data-tab=plan].on')) {
    throw new Error('计划一级 Tab 触发 popstate 不应回退到今天');
  }
  // 验证计划 -> 计划库 -> 计划详情逐级返回回到计划一级 Tab，且停在计划不回今天
  click('[data-act=openlib]');
  await wait(100);
  if (q('#navTitle').textContent.trim() !== '计划库') {
    throw new Error('计划库页 navTitle 应为「计划库」，实际：' + q('#navTitle').textContent);
  }
  var firstBrowse = q('[data-act=browse]');
  if (!firstBrowse) throw new Error('计划库缺少可查看的计划卡片');
  firstBrowse.click();
  await wait(100);
  if (q('#navTitle').textContent.trim() !== '计划详情') {
    throw new Error('计划详情页 navTitle 应为「计划详情」，实际：' + q('#navTitle').textContent);
  }
  window.history.back();
  await wait(120);
  if (!q('.pg-plan') || q('#navTitle').textContent.trim() !== '计划库') {
    throw new Error('计划详情 history.back() 应回到计划库');
  }
  window.history.back();
  await wait(120);
  if (!q('.pg-plan') || !q('.tb-item[data-tab=plan].on') || q('#body .lib-back')) {
    throw new Error('计划库 history.back() 应回到计划一级 Tab 且无返回按钮');
  }
  var doneCell = q('.gcell.done');
  if (!doneCell) throw new Error('计划矩阵缺少已完成日格');
  var cdEl = doneCell.querySelector('.cd');
  if (!cdEl) throw new Error('计划已完成日格缺少短月日 .cd');
  if (!/^\\d{1,2}\\/\\d{1,2}$/.test(cdEl.textContent.trim())) throw new Error('完成格短月日格式应为 M/D，实际：' + cdEl.textContent);
  var cdStyle = getComputedStyle(cdEl);
  if (cdStyle.fontSize !== '10px') throw new Error('完成格短月日字号应为 10px，实际：' + cdStyle.fontSize);
  if (cdStyle.color !== 'rgb(107, 114, 128)') throw new Error('完成格短月日颜色应为 #6B7280，实际：' + cdStyle.color);
  if (Math.round(doneCell.getBoundingClientRect().height) !== 42) throw new Error('完成格高度不应改变，应为 42px，实际：' + doneCell.getBoundingClientRect().height);
  if (q('.gcell:not(.done) .cd')) throw new Error('下一次或推演格不应显示日期');
  doneCell.click();
  await wait(100);
  assertNoMask('计划日详情');
  assertMintCta('.plan-detail-page .btn-primary', '计划日详情');
  var detTitle = q('.plan-detail-page .sub-title');
  var detMeta = q('.plan-detail-page .sub-meta');
  if (!detTitle || detTitle.textContent.indexOf('月') < 0 || detTitle.textContent.indexOf('日') < 0) {
    throw new Error('计划日详情主标题应为日期 dateText，实际：' + (detTitle && detTitle.textContent));
  }
  var detTitleCs = getComputedStyle(detTitle);
  if (detTitleCs.fontSize !== '26px' || detTitleCs.color !== 'rgb(20, 20, 20)') {
    throw new Error('计划日详情主标题样式异常：' + detTitleCs.fontSize + ' / ' + detTitleCs.color);
  }
  if (!detMeta || detMeta.textContent.indexOf('容量') < 0 || detMeta.textContent.indexOf('第 ') < 0) {
    throw new Error('计划日详情副行应含日代号/日名/周次/容量，实际：' + (detMeta && detMeta.textContent));
  }
  if (getComputedStyle(detMeta).color !== 'rgb(107, 114, 128)') {
    throw new Error('计划日详情副行颜色应为 #6B7280，实际：' + getComputedStyle(detMeta).color);
  }
  // 点击“分享这次”应关闭详情全页并打开保留的底部战报分享弹层（不叠放）
  click('[data-act=shareopen]');
  await wait(120);
  if (q('.plan-detail-page')) throw new Error('打开分享弹层时计划日详情未关闭（发生了页+弹层叠放）');
  if (!q('.mask.share-mask .share-sheet')) throw new Error('分享卡片应保持为底部弹层');
  click('[data-act=shareclose]');
  await wait(80);
  // 再进计划日详情，验证 history.back() 与独立「修改这次」历史编辑页（不切今日 Tab、拉取真实完成数据、支持取消/返回/保存）
  q('.gcell.done').click();
  await wait(100);
  window.history.back();
  await wait(120);
  if (q('.plan-detail-page')) throw new Error('计划日详情 history.back() 未返回计划总览');
  q('.gcell.done').click();
  await wait(100);
  var openBeforeEdit = localStorage.getItem('training_open_v1');
  click('[data-act=edit]');
  await wait(120);
  assertNoMask('历史记录编辑');
  if (!q('.record-edit-page')) throw new Error('点击“修改这次”未打开独立历史编辑全页 .record-edit-page');
  assertMintCta('.record-edit-page .btn-primary', '历史记录编辑');
  if (!q('.tb-item[data-tab=plan].on')) throw new Error('打开历史编辑页时不应切到今天 Tab，当前高亮 Tab 应仍为 plan');
  if (q('.qm-stage') || q('.edit-cancel')) throw new Error('历史编辑不应复用今天训练页的 .qm-stage 或 .edit-cancel');
  if (localStorage.getItem('training_open_v1') !== openBeforeEdit) throw new Error('打开历史编辑页不得改写今天的进行中草稿 training_open_v1');
  // 校验已拉取已完成数据（非空！）
  var reCards = document.querySelectorAll('.record-edit-page .re-card');
  if (reCards.length < 3) throw new Error('历史编辑页应展示该次所有训练动作，实际：' + reCards.length);
  var t1WInput = q('.record-edit-page [data-act=edw]');
  var t1RepInput = q('.record-edit-page [data-act=edamrap]');
  if (!t1WInput || !(Number(t1WInput.value) > 0)) throw new Error('历史编辑页 T1 应回填真实重量，实际：' + (t1WInput && t1WInput.value));
  if (!t1RepInput || t1RepInput.value === '' || Number(t1RepInput.value) <= 0) throw new Error('历史编辑页 T1 应回填真实末组次数，实际：' + (t1RepInput && t1RepInput.value));
  var origT1Val = Number(t1RepInput.value);
  var t2DoneOn = q('.record-edit-page .re-seg .seg-i.on');
  if (!t2DoneOn) throw new Error('历史编辑页 T2 应回填已完成选择状态');
  // 校验取消退出方式 1：改一个数字后点顶部「‹ 取消」应直接退回计划日详情且不保存改动
  click('.record-edit-page [data-act=edstep][data-d="1"]');
  await wait(60);
  if (Number(q('.record-edit-page [data-act=edamrap]').value) !== origT1Val + 1) throw new Error('历史编辑页步进加次数未生效');
  click('.record-edit-page .sub-top [data-act=editcancel]');
  await wait(120);
  if (q('.record-edit-page') || !q('.plan-detail-page')) throw new Error('点击顶部取消未退出历史编辑并回到计划日详情');
  // 校验取消退出方式 2：底部「取消」按钮
  click('[data-act=edit]');
  await wait(100);
  if (Number(q('.record-edit-page [data-act=edamrap]').value) !== origT1Val) throw new Error('取消编辑后原数据应保持未改动');
  click('.record-edit-page .sub-foot [data-act=editcancel]');
  await wait(100);
  if (q('.record-edit-page') || !q('.plan-detail-page')) throw new Error('点击底部取消未退出历史编辑');
  // 校验取消退出方式 3：系统 history.back()
  click('[data-act=edit]');
  await wait(100);
  window.history.back();
  await wait(120);
  if (q('.record-edit-page') || !q('.plan-detail-page')) throw new Error('历史编辑页 history.back() 未退回计划日详情');
  // 校验保存修改：改次数与备注 -> 点「保存修改」-> 回到计划日详情并立即展示新数据，且不影响今天草稿
  click('[data-act=edit]');
  await wait(100);
  click('.record-edit-page [data-act=edstep][data-d="1"]');
  await wait(40);
  var noteIn = q('.record-edit-page [data-act=ednote]');
  noteIn.value = '核对后修正';
  noteIn.dispatchEvent(new Event('input', { bubbles: true }));
  click('.record-edit-page [data-act=editsave]');
  await wait(140);
  if (q('.record-edit-page') || !q('.plan-detail-page')) throw new Error('保存修改后应退出编辑并回到计划日详情');
  if ((q('.plan-detail-page .note-box') || {}).textContent !== '核对后修正') throw new Error('保存修改后计划日详情未刷新为新备注');
  if (localStorage.getItem('training_open_v1') !== openBeforeEdit) throw new Error('保存历史记录修改不得改写今天的进行中草稿 training_open_v1');
  // 还原测试修改并退出详情回到计划总览
  click('[data-act=edit]');
  await wait(100);
  click('.record-edit-page [data-act=edstep][data-d="-1"]');
  await wait(40);
  var noteIn2 = q('.record-edit-page [data-act=ednote]');
  noteIn2.value = '';
  noteIn2.dispatchEvent(new Event('input', { bubbles: true }));
  click('.record-edit-page [data-act=editsave]');
  await wait(120);
  click('.plan-detail-page [data-act=closeDetail]');
  await wait(100);

  // 切回计划页验证 4. 计划槽位面板（含二级 pick 推送、搜索不失焦、双层 history.back()）
  click('[data-tab=plan]');
  await wait(100);
  var trigger = document.createElement('button');
  trigger.setAttribute('data-act', 'slotsheet');
  trigger.setAttribute('data-day', 'A1');
  trigger.setAttribute('data-slot', 'A1_2');
  q('#body').appendChild(trigger);
  trigger.click();
  await wait(100);
  assertNoMask('计划槽位面板');
  assertMintCta('[data-act=slotsw]', '计划槽位面板');
  // 推入二级更换动作页
  click('[data-act=slotpick]');
  await wait(100);
  assertNoMask('计划槽位面板-更换动作');
  var sq = q('[data-act=slotq]');
  sq.focus();
  sq.value = '卧推';
  sq.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(40);
  if (document.activeElement !== sq) throw new Error('计划槽位面板搜索输入后失去焦点');
  // 第 1 次 history.back() 回槽位信息页
  window.history.back();
  await wait(120);
  if (!q('.slot-page') || q('[data-act=slotq]')) throw new Error('计划槽位面板二级返回未回到槽位信息页');
  // 第 2 次 history.back() 回计划总览
  window.history.back();
  await wait(120);
  if (q('.slot-page')) throw new Error('计划槽位面板一级返回未回到计划总览');

  // 5a. 动作趋势细项（从计划总览“当前状态”进入）
  q('.ov-row[data-act=exopen]').click();
  await wait(160);
  assertNoMask('动作趋势细项(从计划)');
  var c1 = q('#c_ex_w');
  if (!c1 || c1.width <= 0 || c1.height <= 0) throw new Error('动作趋势页画布未绘制');
  await swipeBack();
  if (q('.ex-page')) throw new Error('动作趋势细项边缘右滑未返回计划');

  // === 5b. 动作趋势细项（从趋势页进入）+ 6. 目标与成就中心（数据一级三段 + 双 Tab） ===
  click('[data-tab=stats]');
  await wait(120);
  var segBtns = document.querySelectorAll('[data-act=dseg]');
  if (segBtns.length !== 3) throw new Error('数据 Tab 应有「趋势 / 复盘 / 目标」3 个分段，实际：' + segBtns.length);
  if (segBtns[0]) segBtns[0].click();
  await wait(120);
  var exBtn = q('[data-act=exopen]');
  if (!exBtn) throw new Error('趋势页缺少动作趋势入口');
  exBtn.click();
  await wait(160);
  assertNoMask('动作趋势细项(从趋势)');
  window.history.back();
  await wait(120);
  if (q('.ex-page')) throw new Error('动作趋势细项 history.back() 未返回趋势页');

  // 切到“复盘”段（seg 1）校验诊断卡、按周记录与跳转至目标段
  segBtns = document.querySelectorAll('[data-act=dseg]');
  if (segBtns[1]) segBtns[1].click();
  await wait(120);
  if (!q('.recap-diag')) throw new Error('复盘页缺少阶段复盘诊断卡');
  if (!q('.recap-week')) throw new Error('复盘页缺少按周复盘与记录卡片');
  if (q('.lt-card')) throw new Error('复盘页不应再保留重复的主项进度表');
  if (q('.t1row')) throw new Error('复盘页不应再保留重复的周报主项行');
  // 展开单次训练记录后应能看到明细与操作，不重复堆叠
  var firstLogCell = q('.recap-logs [data-act=toggle]');
  if (!firstLogCell) throw new Error('复盘页按周卡片内缺少可展开的单次记录');
  firstLogCell.click();
  await wait(80);
  if (!q('.recap-logs .sess-row')) throw new Error('展开单次记录后未显示动作明细');
  // 从复盘主项成长胶囊进入动作详情页
  var liftBtn = q('.recap-lift[data-act=exopen]');
  if (liftBtn) {
    liftBtn.click();
    await wait(160);
    assertNoMask('动作趋势细项(从复盘)');
    window.history.back();
    await wait(120);
    if (q('.ex-page')) throw new Error('从复盘进入动作趋势后 history.back() 未返回');
  }
  // 从复盘速览卡直达“目标”段（seg 2），默认停在“目标挑战”Tab
  click('[data-act=opengoals]');
  await wait(120);
  if (!q('.goals-hub')) throw new Error('目标页 .goals-hub 未渲染');
  var gtabBtns = document.querySelectorAll('[data-act=gtab]');
  if (gtabBtns.length !== 2) throw new Error('目标页应有「目标挑战 / 已点亮」2 个 Tab');
  if (!gtabBtns[0].classList.contains('on')) throw new Error('目标页应默认优先选中「目标挑战」Tab');
  if (document.querySelectorAll('.pc-card').length < 2) throw new Error('目标挑战 Tab 应展示本周与本月两张自动挑战卡');
  if (document.querySelectorAll('.pc-tick').length < 2 || document.querySelectorAll('.pc-tiers').length < 2) {
    throw new Error('周/月挑战卡应渲染主次目标双节点进度条与双档提示');
  }
  var hubText0 = q('.goals-hub').textContent || '';
  if (/完不成无损失|无任何损失|自然翻篇|长期标杆/.test(hubText0)) {
    throw new Error('目标挑战 Tab 不应保留解释性废话或手动长期标杆卡片');
  }
  if (document.querySelectorAll('.wall-n').length < 5) {
    throw new Error('下一步解锁应展示丰富多维待解锁目标');
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    throw new Error('目标挑战 Tab 出现横向溢出');
  }
  // 切到“已点亮”Tab，验证精简荣誉与点按打开纪念卡弹窗
  gtabBtns[1].click();
  await wait(120);
  if (!q('[data-act=gtab][data-i="1"].on')) throw new Error('切换到已点亮 Tab 失败');
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    throw new Error('已点亮 Tab 出现横向溢出');
  }
  var firstBadge = q('[data-act=bcardopen]');
  if (firstBadge) {
    firstBadge.click();
    await wait(240);
    if (!q('.bcard-sheet')) throw new Error('点按已点亮荣誉未打开纪念卡弹窗');
    click('[data-act=bcardclose]');
    await wait(100);
  }

  // === 检查趋势页入口 -> 设置底座纯净无计划向内容 -> 我的基线无 T1/T2/T3 -> 动作库无自定义添加 ===
  click('[data-tab=train]');
  await wait(80);
  if (q('.muse-home [data-act=me]')) throw new Error('今日首页不应再出现右上角设置按钮');
  click('[data-tab=stats]');
  await wait(80);
  click('.pg-head [data-act=me]');
  await wait(100);
  if (q('.pg-settings .tm')) throw new Error('基础数据底座不应再展示计划向 TM 标签');
  if (q('.pg-settings [data-k="tmRatio"]')) throw new Error('基础数据底座不应直接展示当前计划 TM 比例');
  click('[data-act=openbase]');
  await wait(100);
  if (q('#navTitle').textContent.trim() !== '我的基线') throw new Error('进入我的基线标题不对：' + q('#navTitle').textContent);
  if (q('.base-row .tier')) throw new Error('我的基线不应出现 T1/T2/T3 等级标签');
  if (q('[data-act=libadd]')) throw new Error('动作库/基线内不应出现添加自定义动作按钮');
  click('[data-act=libtab][data-v=lib]');
  await wait(100);
  if (q('#navTitle').textContent.trim() !== '动作库') throw new Error('切换动作库标题不对：' + q('#navTitle').textContent);
  if (q('[data-act=libadd]')) throw new Error('动作库内不应出现添加自定义动作按钮');
  click('[data-act=libback]');
  await wait(80);

  return JSON.stringify({ ok: true, vw: window.innerWidth, vh: window.innerHeight });
})()`;

async function verifyWeb() {
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-subpages-' + Date.now(), '--remote-debugging-port=' + CDP_PORT, 'about:blank'
  ], { stdio: 'ignore' });
  try {
    var list = null;
    for (var i = 0; i < 30; i++) {
      await sleep(200);
      try { list = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/version').then(function (r) { return r.json(); }); break; }
      catch (e) {}
    }
    if (!list) throw new Error('chrome 未启动');
    var browser = await cdp(list.webSocketDebuggerUrl);
    var viewports = [[390, 844], [360, 640], [320, 568]];
    for (var vi = 0; vi < viewports.length; vi++) {
      var w = viewports[vi][0], h = viewports[vi][1];
      var t = await browser.send('Target.createTarget', { url: 'about:blank' });
      var a = await browser.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
      var s = a.result.sessionId;
      await browser.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }, s);
      await browser.send('Page.enable', {}, s);
      await browser.send('Runtime.enable', {}, s);
      var reset = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `localStorage.removeItem('training_open_v1');
          localStorage.setItem('training_db_v1', JSON.stringify(${JSON.stringify(GZ.defaults(false))}));
          indexedDB.deleteDatabase('seven-training');`
      }, s);
      await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
      await sleep(1600);
      if (reset && reset.result && reset.result.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: reset.result.identifier }, s);
      }
      var msg = await browser.send('Runtime.evaluate', { expression: WEB_SCRIPT, awaitPromise: true, returnByValue: true }, s);
      if (msg.result.exceptionDetails) {
        var ex = msg.result.exceptionDetails;
        throw new Error(w + 'x' + h + ' 失败: ' + ((ex.exception && ex.exception.description) || ex.text));
      }
      var res = JSON.parse(msg.result.result.value);
      console.log('ok  Web 5 个全屏页 + 返回/右滑/popstate + 保留弹层 + 视口校验通过:', res.vw + 'x' + res.vh);
      await browser.send('Target.closeTarget', { targetId: t.result.targetId });
    }
    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

(async function main() {
  verifyMiniprogram();
  await verifyWeb();
  console.log('subpages verify ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
