/**
 * 验证训练完成正向激励与小红书 3 图战报体系（Web + 小程序）：
 * - 战报数据引擎（source/utils/recap.js）：
 *   - 绝不造假：首次训练不冒充 PR；多周训练正确计算同课次环比、加重跃迁与里程碑进度
 *   - 8 大部位热力聚合来自真实有效组；主项曲线严格按 slotId+动作名隔离
 *   - 非 GZCLP 计划全链路不泄露 T1/T2/T3
 * - 3 图 × 明暗双主题（source/utils/recap-cards.js）：
 *   - 曜黑（默认）/ 纸白 × P1 封面 / P2 部位负荷 / P3 周期走势，均 1080×1440 · 3:4
 *   - 周报 / 月报复用同一 3 图套组与主题，仅用引擎已有字段
 * - 训练完成页（finish-screen）：
 *   - 高光英雄卡 + 肌群热力/主项微折线 + 下一里程碑 + 「生成小红书战报」主链路
 * - 分享弹层（Web + 小程序）：
 *   - 居中真 3:4 object-fit: contain，主题持久化到 training_share_theme_v1
 *   - 多视口（390×844 / 360×640 / 320×568）无横向溢出、触控热区 >= 44px、主按钮薄荷 #5BB887 + 墨字 #141414
 *
 * 运行：node scripts/verify-share-v2.js [--shots /tmp/xhs-verify-shots]
 */
var assert = require('assert');
var fs = require('fs');
var http = require('http');
var path = require('path');
var { spawn } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8785;
var CDP_PORT = 9339;
var shotsIdx = process.argv.indexOf('--shots');
var SHOTS_DIR = shotsIdx >= 0 && process.argv[shotsIdx + 1] ? path.resolve(process.argv[shotsIdx + 1]) : null;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function makeMockCanvas() {
  var texts = [];
  var fills = [];
  var ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textBaseline: 'top',
    textAlign: 'left',
    fillRect: function (x, y, w, h) { fills.push({ style: this.fillStyle, x: x, y: y, w: w, h: h }); },
    fillText: function (s, x, y) { texts.push({ text: String(s), color: this.fillStyle, x: x, y: y, font: this.font }); },
    measureText: function (s) {
      var m = /(\d+(?:\.\d+)?)px/.exec(this.font || '');
      var sz = m ? Number(m[1]) : 24;
      var wide = 0;
      Array.from(String(s || '')).forEach(function (ch) { wide += ch.charCodeAt(0) > 255 ? 1 : 0.58; });
      return { width: wide * sz };
    },
    createLinearGradient: function () { return { addColorStop: function () {} }; },
    createRadialGradient: function () { return { addColorStop: function () {} }; },
    setLineDash: function () {},
    beginPath: function () {},
    moveTo: function () {},
    lineTo: function () {},
    quadraticCurveTo: function () {},
    bezierCurveTo: function () {},
    arcTo: function () {},
    arc: function () {},
    ellipse: function () {},
    closePath: function () {},
    fill: function () { fills.push({ style: this.fillStyle }); },
    stroke: function () {},
    save: function () {},
    restore: function () {},
    clip: function () {}
  };
  return {
    width: 0,
    height: 0,
    getContext: function () { return ctx; },
    _texts: texts,
    _fills: fills
  };
}

// ==================== Part A: 纯引擎 + 3 图渲染 + 非 GZCLP 防泄露 + 小程序组件仿真 ====================
async function verifyNodeAndMiniProgram() {
  var GZ = require(path.join(ROOT, 'source/utils/engine.js'));
  var Share = require(path.join(ROOT, 'source/utils/share.js'));
  var Weekly = require(path.join(ROOT, 'source/utils/weekly.js'));
  var Monthly = require(path.join(ROOT, 'source/utils/monthly.js'));
  var Recap = require(path.join(ROOT, 'source/utils/recap.js'));
  var RecapCards = require(path.join(ROOT, 'source/utils/recap-cards.js'));

  // 辅助：按某套计划的首日真实保存一次完整训练
  function saveFullDay(targetDb) {
    var dayId = targetDb.days[0].id;
    var vm = GZ.buildTrain(targetDb, dayId, GZ.blankDraft(targetDb, dayId), null);
    var entries = {};
    vm.items.forEach(function (it) {
      if (it.equip === '有氧') { entries[it.slotId] = { v: 20, done: 1 }; return; }
      var sets = it.sets || 3, reps = it.reps || 5;
      var gs = [];
      for (var k = 0; k < sets; k++) gs.push({ reps: reps, weight: it.weight || 0 });
      entries[it.slotId] = { v: reps, done: sets, groups: gs };
    });
    return GZ.saveRecord(targetDb, { date: '2026-12-01', day: dayId, entries: entries });
  }

  // 1. 诚实 PR 校验：全新计划首条记录绝不能冒充 PR
  var freshDb = GZ.normalize(GZ.defaults(false));
  var firstRec = saveFullDay(freshDb);
  var firstRecap = Recap.buildSessionRecap(freshDb, firstRec.id);
  assert.ok(firstRecap, '首训应生成 recap');
  assert.strictEqual(firstRecap.highlights.prs.length, 0, '首训不得伪造 PR');
  assert.strictEqual(firstRecap.highlights.list.some(function (h) { return h.kind === 'pr'; }), false, '首训高亮不得包含虚假 PR');

  // 2. 多周 GZCLP 种子数据全量校验
  var db = GZ.normalize(GZ.defaults(true));
  var recap = Recap.buildSessionRecap(db, null);
  assert.ok(recap && recap.volume > 0, '种子数据应生成有效 recap');
  assert.strictEqual(recap.seq, db.records.length, '系列编号应等于真实记录数');
  assert.ok(recap.muscles && recap.muscles.regions.length === 8, '部位热力应包含 8 大解剖区域');
  assert.ok(recap.muscles.ranked.length >= 1, '本次训练应至少命中 1 个肌群区域');
  assert.ok(recap.curves.length >= 1, '应输出主项力量爬坡曲线');
  assert.ok(recap.matrix && recap.matrix.rows.length >= 1, '应输出计划周期出勤点阵');
  assert.ok(recap.honestFun.indexOf('这不是一次举起') >= 0, '趣味换算必须包含诚实口径');
  assert.ok(recap.captions && recap.captions.concise.indexOf('#力量训练') >= 0, '小红书配文应完整生成');

  // 3. 3 图 × 2 主题（曜黑/纸白）× 日/周/月 全部渲染 1080×1440 校验
  var wkRecap = Recap.buildWeekRecap(db, null);
  var moRecap = Recap.buildMonthRecap(db, null);
  assert.ok(wkRecap && wkRecap.volume > 0, '周报 recap 应有效');
  assert.ok(moRecap && moRecap.volume > 0, '月报 recap 应有效');
  var bundles = [
    ['day', recap],
    ['week', wkRecap],
    ['month', moRecap]
  ];
  for (var bi = 0; bi < bundles.length; bi++) {
    var bKind = bundles[bi][0], bData = bundles[bi][1];
    for (var ti = 0; ti < Recap.THEMES.length; ti++) {
      var th = Recap.THEMES[ti].id;
      for (var pi = 0; pi < Recap.PAGES.length; pi++) {
        var pg = Recap.PAGES[pi].id;
        var c = makeMockCanvas();
        await RecapCards.drawRecapCard(c, bData, pg, th);
        assert.strictEqual(c.width, 1080, bKind + '/' + th + '/' + pg + ' 宽必须为 1080');
        assert.strictEqual(c.height, 1440, bKind + '/' + th + '/' + pg + ' 高必须为 1440');
        var txt = c._texts.map(function (t) { return t.text; }).join(' ');
        assert.ok(txt.indexOf('训练手记') < 0, bKind + '/' + th + '/' + pg + ' 不得出现产品名称「训练手记」');
        assert.ok(txt.indexOf('Seven') < 0, bKind + '/' + th + '/' + pg + ' 不得出现 Seven');
        assert.ok(txt.indexOf('undefined') < 0, bKind + '/' + th + '/' + pg + ' 不得出现 undefined，实际：' + txt);
        assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(txt), bKind + '/' + th + '/' + pg + ' 画布不应含 emoji');
      }
    }
  }
  assert.ok(moRecap.weekText && moRecap.weekText.indexOf('undefined') < 0, '月报 weekText 应为规范年月文案');
  assert.ok(typeof moRecap.seq === 'number' && moRecap.seq > 0, '月报 seq 应为有效训练次数');
  assert.ok(moRecap.captions.concise.indexOf('undefined') < 0, '月报配文不得包含 undefined');

  // 3b. 第 7 周真实训练阶段一致性校验（25 练 = 6 个完整周 + 第 7 周 A1）
  var w7Db = GZ.normalize(GZ.defaults(false));
  var w7DayIds = w7Db.days.map(function (d) { return d.id; });
  var baseDate = new Date('2026-10-01T00:00:00Z');
  var w7Recs = [];
  for (var wi = 0; wi < 25; wi++) {
    var dId = w7DayIds[wi % w7DayIds.length];
    var dt = new Date(baseDate.getTime() + wi * 2 * 86400000).toISOString().slice(0, 10);
    var vm7 = GZ.buildTrain(w7Db, { day: dId });
    var en7 = {};
    vm7.items.forEach(function (it) {
      if (it.inputType === 'done') en7[it.slotId] = { v: '完成', done: it.sets };
      else en7[it.slotId] = { v: (it.reps || 5) + 1, done: it.sets };
    });
    w7Recs.push(GZ.saveRecord(w7Db, { date: dt, day: dId, deload: vm7.deload, entries: en7, createdAt: 1000 + wi }));
  }
  var latestW7 = w7Recs[w7Recs.length - 1];
  var w7DayRecap = Recap.buildSessionRecap(w7Db, latestW7.id);
  assert.strictEqual(w7DayRecap.week, 7, '第 7 周 A1 战报周序必须为 7');
  assert.strictEqual(w7DayRecap.weekText, '第 7 周', '第 7 周战报 weekText 必须为「第 7 周」');
  assert.strictEqual(w7DayRecap.matrix.focusWeek, 7, '第 7 周战报点阵焦点周必须为 7');
  var cW7P1 = makeMockCanvas();
  await RecapCards.drawRecapCard(cW7P1, w7DayRecap, 'cover', 'dark');
  var w7P1Txt = cW7P1._texts.map(function (t) { return t.text; }).join(' ');
  assert.ok(w7P1Txt.indexOf('第 7 周') >= 0 && w7P1Txt.indexOf('第 1 周') < 0, '第 7 周 P1 封面必须显示第 7 周而非第 1 周：' + w7P1Txt);
  var cW7P3 = makeMockCanvas();
  await RecapCards.drawRecapCard(cW7P3, w7DayRecap, 'cycle', 'dark');
  var w7P3Txt = cW7P3._texts.map(function (t) { return t.text; }).join(' ');
  assert.ok(w7P3Txt.indexOf('第 7 周') >= 0 && w7P3Txt.indexOf('第 1 周') < 0, '第 7 周 P3 周期卡必须显示第 7 周而非第 1 周：' + w7P3Txt);
  // 切换 这次 <-> 周报 <-> 月报 锚定同一阶段（含查看历史第 3 周）
  var w3Recap = Recap.buildSessionRecap(w7Db, w7Recs[8].id);
  assert.strictEqual(w3Recap.week, 3, '第 3 周记录应为第 3 周');
  assert.strictEqual(Recap.syncKindTarget(w7Db, w3Recap, 'week').week, 3, '从第 3 周单次切周报应停在第 3 周');
  var w3WeekRecap = Recap.buildWeekRecap(w7Db, 3);
  var backDayId = Recap.syncKindTarget(w7Db, w3WeekRecap, 'day').id;
  assert.strictEqual(Recap.buildSessionRecap(w7Db, backDayId).week, 3, '从第 3 周周报切回单次应停在第 3 周');
  var w7MoRecap = Recap.buildMonthRecap(w7Db, null);
  var cW7MoP3 = makeMockCanvas();
  await RecapCards.drawRecapCard(cW7MoP3, w7MoRecap, 'cycle', 'dark');
  var w7MoP3Txt = cW7MoP3._texts.map(function (t) { return t.text; }).join(' ');
  assert.ok(w7MoP3Txt.indexOf('undefined') < 0 && w7MoP3Txt.indexOf('本月出勤') >= 0, '月报 P3 应显示本月出勤且无 undefined：' + w7MoP3Txt);

  // 4. 非 GZCLP 计划（PPL）绝不泄露 T1/T2/T3
  var pplDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(pplDb, GZ.templateDef(pplDb, 'ppl'));
  var pplRec = saveFullDay(pplDb);
  var pplRecap = Recap.buildSessionRecap(pplDb, pplRec.id);
  assert.ok(pplRecap, 'PPL 计划应生成 recap');
  assert.ok(!/\bT[123]\b/.test(pplRecap.captions.concise + ' ' + pplRecap.captions.detailed), '非 GZCLP 配文不得出现 T1/T2/T3');
  for (var ppi = 0; ppi < Recap.PAGES.length; ppi++) {
    var cp = makeMockCanvas();
    await RecapCards.drawRecapCard(cp, pplRecap, Recap.PAGES[ppi].id, 'dark');
    var pTxt = cp._texts.map(function (t) { return t.text; }).join(' ');
    assert.ok(!/\bT[123]\b/.test(pTxt), '非 GZCLP 卡片 (' + Recap.PAGES[ppi].id + ') 不得泄露 T1/T2/T3，实际：' + pTxt);
  }

  // 5. 保留既有 Share/Weekly/Monthly 绘制兼容性（同样不含产品名「训练手记」）
  var legacyDay = Share.build(db, null, {});
  var cLeg = makeMockCanvas();
  await Share.draw(cLeg, legacyDay, 'monolith');
  assert.strictEqual(cLeg.width, 1080);
  assert.strictEqual(cLeg.height, 1440);
  var legTxt = cLeg._texts.map(function (t) { return t.text; }).join(' ');
  assert.ok(legTxt.indexOf('训练手记') < 0 && legTxt.indexOf('Seven') < 0, '旧版单图卡片也不得出现产品名称');
  var cWkLeg = makeMockCanvas();
  await Weekly.draw(cWkLeg, Weekly.build(db, null, {}), 'monolith');
  assert.ok(cWkLeg._texts.map(function (t) { return t.text; }).join(' ').indexOf('训练手记') < 0, '旧版周报不得出现产品名称');
  var cMoLeg = makeMockCanvas();
  await Monthly.draw(cMoLeg, Monthly.build(db, null, {}), 'monolith');
  assert.ok(cMoLeg._texts.map(function (t) { return t.text; }).join(' ').indexOf('训练手记') < 0, '旧版月报不得出现产品名称');

  // 6. 小程序 share-sheet 组件仿真
  var storage = {};
  var compDef = null;
  var tabBarHidden = false;
  var hideCalls = 0, showCalls = 0;
  var copiedText = '';
  global.Component = function (cfg) { compDef = cfg; };
  global.wx = {
    getStorageSync: function (k) { return storage[k]; },
    setStorageSync: function (k, v) { storage[k] = v; },
    removeStorageSync: function (k) { delete storage[k]; },
    setClipboardData: function (opts) { copiedText = opts.data; if (opts.success) opts.success(); },
    showToast: function () {},
    switchTab: function () {},
    hideTabBar: function () { tabBarHidden = true; hideCalls++; },
    showTabBar: function () { tabBarHidden = false; showCalls++; },
    canvasToTempFilePath: function (opts) { if (opts.success) opts.success({ tempFilePath: '/tmp/mock.png' }); },
    saveImageToPhotosAlbum: function (opts) { if (opts.success) opts.success(); }
  };
  delete require.cache[require.resolve(path.join(ROOT, 'source/utils/store.js'))];
  delete require.cache[require.resolve(path.join(ROOT, 'source/components/share-sheet/share-sheet.js'))];
  require(path.join(ROOT, 'source/components/share-sheet/share-sheet.js'));
  assert.ok(compDef, 'share-sheet 组件应成功注册');

  var mockNode = makeMockCanvas();
  var inst = Object.assign({
    properties: { show: true, kind: 'day', recordId: recap.recordId, week: 0, ym: '' },
    data: JSON.parse(JSON.stringify(compDef.data)),
    setData: function (patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    triggerEvent: function () {},
    createSelectorQuery: function () {
      var q = {
        select: function () { return q; },
        boundingClientRect: function () { return q; },
        fields: function () { return q; },
        exec: function (cb) { cb([{ width: 350, height: 420 }, { node: mockNode, width: 300, height: 400 }]); }
      };
      return q;
    }
  }, compDef.methods);

  // 打开 -> 默认 P1 封面 + 曜黑主题，隐藏 tabBar
  compDef.observers['show, kind, recordId, week, ym'].call(inst, true);
  await sleep(30);
  assert.strictEqual(tabBarHidden, true, '小程序打开分享预览应隐藏 tabBar');
  assert.strictEqual(inst.data.theme, 'dark', '小程序默认主题应为曜黑 dark');
  assert.strictEqual(inst.data.page, 'cover', '小程序默认卡片应为 P1 cover');
  assert.strictEqual(mockNode.width, 1080);
  assert.strictEqual(mockNode.height, 1440);
  assert.ok(Math.abs(inst.data.artW / inst.data.artH - 0.75) < 0.02, '小程序预览应锁定 3:4');

  // 切到纸白主题 -> 持久化到 training_share_theme_v1
  inst.onTheme({ currentTarget: { dataset: { theme: 'light' } } });
  await sleep(30);
  assert.strictEqual(inst.data.theme, 'light');
  assert.strictEqual(storage.training_share_theme_v1, 'light', '小程序应持久化主题到 training_share_theme_v1');

  // 切到 P2 / P3 卡片 + 复制配文
  inst.onPage({ currentTarget: { dataset: { page: 'body' } } });
  await sleep(30);
  assert.strictEqual(inst.data.page, 'body');
  inst.onPage({ currentTarget: { dataset: { page: 'cycle' } } });
  await sleep(30);
  assert.strictEqual(inst.data.page, 'cycle');
  inst.onCopy();
  assert.ok(copiedText.indexOf('#力量训练') >= 0, '小程序复制小红书配文应成功');

  // 切到周报 / 月报 -> 保持主题
  inst.onKind({ currentTarget: { dataset: { kind: 'week' } } });
  await sleep(30);
  assert.strictEqual(inst.data.activeKind, 'week');
  assert.strictEqual(inst.data.theme, 'light');
  inst.onKind({ currentTarget: { dataset: { kind: 'month' } } });
  await sleep(30);
  assert.strictEqual(inst.data.activeKind, 'month');
  assert.strictEqual(inst.data.theme, 'light');

  // 关闭 -> 恢复 tabBar；重开 -> 记住主题 light
  compDef.observers['show, kind, recordId, week, ym'].call(inst, false);
  assert.strictEqual(tabBarHidden, false, '小程序关闭分享预览应恢复 tabBar');
  assert.ok(hideCalls >= 1 && showCalls >= 1);
  compDef.observers['show, kind, recordId, week, ym'].call(inst, true);
  await sleep(30);
  assert.strictEqual(inst.data.theme, 'light', '小程序重开应记住上次选择的主题 light');

  var wxml = fs.readFileSync(path.join(ROOT, 'source/components/share-sheet/share-sheet.wxml'), 'utf8');
  assert.ok(wxml.indexOf('保存全套 3 张') >= 0, '小程序底栏应包含「保存全套 3 张」');
  assert.ok(wxml.indexOf('复制小红书配文') >= 0, '小程序底栏应包含「复制小红书配文」');
  assert.ok(wxml.indexOf('保存当前张') >= 0, '小程序底栏应包含「保存当前张」');
  assert.ok(wxml.indexOf('系统分享') >= 0, '小程序底栏应包含「系统分享」');

  console.log('ok  Node 战报洞察/3图双主题/诚实PR/非GZCLP防泄露 + 小程序 share-sheet 校验全部通过');
}

// ==================== Part B: Web 无头浏览器验证（完成页 + 战报弹层 + 多视口截图） ====================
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

function makeFinishScript() {
  return `(async function () {
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function q(sel) { return document.querySelector(sel); }
    function text(sel) { var el = q(sel); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : ''; }
    for (var i = 0; i < 30 && !q('.qm-item'); i++) await wait(100);
    var totalItems = document.querySelectorAll('.qm-item').length;
    if (!totalItems) throw new Error('首页缺少训练动作列表');
    async function finishOne() {
      for (var k = 0; k < 10; k++) {
        if (q('.done-kicker')) return 'done';
        if (q('.finish-celebrate, .finish-screen')) return 'finish';
        var save = q('[data-act=logsave]');
        if (!save) return 'done';
        var repsNow = q('[data-act=logreps]');
        var cap = text('.path-cap');
        var parts = cap.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)/);
        var lastSet = !!(parts && parts[1] === parts[2]);
        if (repsNow && lastSet && save.disabled) {
          repsNow.value = '8';
          repsNow.dispatchEvent(new Event('input', { bubbles: true }));
          await wait(30);
          save = q('[data-act=logsave]');
        }
        save.click();
        await wait(60);
        if (q('.finish-celebrate, .finish-screen')) return 'finish';
        var skipRest = q('[data-act=logrestskip]');
        if (skipRest) { skipRest.click(); await wait(30); }
      }
      return 'done';
    }
    var finished = 0, spins = 0;
    while (finished < totalItems && spins < 12) {
      spins += 1;
      if (!q('.set-screen')) {
        var nextRow = q('.qm-row');
        if (!nextRow) break;
        nextRow.click();
        await wait(40);
        var openBtn = q('[data-act=qmopen]');
        if (!openBtn) break;
        openBtn.click();
        await wait(50);
      }
      var res = await finishOne();
      if (res === 'finish') break;
      finished += 1;
      var nextEx = q('[data-act=lognext]');
      if (nextEx) { nextEx.click(); await wait(40); }
      else if (q('[data-act=logback]')) { q('[data-act=logback]').click(); await wait(40); }
    }
    // 等庆祝态过渡到训练完成落地页（约 2.2s）
    for (var w = 0; w < 35 && !q('.finish-screen'); w++) await wait(120);
    if (!q('.finish-screen')) throw new Error('未进入新训练完成页 (.finish-screen)');
    if (!q('.fin-hero')) throw new Error('新训练完成页缺少 .fin-hero 高光英雄卡');
    if (q('.fin-hero').getBoundingClientRect().height < 150) throw new Error('高光英雄卡被挤压：height=' + Math.round(q('.fin-hero').getBoundingClientRect().height));
    if (!q('.fin-viz-grid')) throw new Error('新训练完成页缺少 .fin-viz-grid 微可视化卡');
    if (!q('.finish-title') || !q('.finish-vol')) throw new Error('完成页必须保留 .finish-title 与 .finish-vol 兼容结构');
    var shareCta = q('.finish-actions [data-act=shareopen]');
    if (!shareCta || shareCta.textContent.indexOf('小红书战报') < 0) throw new Error('完成页主按钮应为「生成小红书战报」');
    if (document.documentElement.scrollWidth > window.innerWidth + 1) throw new Error('完成页存在横向溢出');
    return JSON.stringify({ ok: true, cta: shareCta.textContent.trim() });
  })()`;
}

function makeWebCheckScript(fromFinish, wantExports) {
  return `(async function () {
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function q(sel) { return document.querySelector(sel); }
    function qa(sel) { return [].slice.call(document.querySelectorAll(sel)); }
    function click(sel) {
      var el = typeof sel === 'string' ? q(sel) : sel;
      if (!el) throw new Error('找不到元素：' + sel);
      el.click();
    }
    async function waitForImg() {
      for (var i = 0; i < 45; i++) {
        var img = q('#shareArtwork img');
        if (img && img.complete && img.naturalWidth > 0) {
          await wait(320);
          return img;
        }
        await wait(60);
      }
      throw new Error('等待预览图生成超时');
    }
    function assertStageLayout(label) {
      var sheet = q('.mask.share-mask .share-sheet');
      if (!sheet) throw new Error(label + ': 分享页应保持底部弹层 (.mask.share-mask .share-sheet)');
      var stage = q('.share-stage');
      var img = q('#shareArtwork img');
      if (!stage || !img) throw new Error(label + ': 缺少预览区或预览图');
      if (img.naturalWidth !== 1080 || img.naturalHeight !== 1440) {
        throw new Error(label + ': 导出图像素不是 1080x1440，实际为 ' + img.naturalWidth + 'x' + img.naturalHeight);
      }
      var sr = stage.getBoundingClientRect();
      var ir = img.getBoundingClientRect();
      var ratio = ir.width / ir.height;
      if (Math.abs(ratio - 0.75) > 0.02) {
        throw new Error(label + ': 预览比例失调，期望 0.75，实际 ' + ratio.toFixed(4) + ' (' + Math.round(ir.width) + 'x' + Math.round(ir.height) + ')');
      }
      var topGap = ir.top - sr.top;
      var botGap = sr.bottom - ir.bottom;
      var leftGap = ir.left - sr.left;
      var rightGap = sr.right - ir.right;
      if (Math.abs(topGap - botGap) > 3) {
        throw new Error(label + ': 预览未垂直居中，topGap=' + topGap.toFixed(1) + ', botGap=' + botGap.toFixed(1));
      }
      if (Math.abs(leftGap - rightGap) > 3) {
        throw new Error(label + ': 预览未水平居中，leftGap=' + leftGap.toFixed(1) + ', rightGap=' + rightGap.toFixed(1));
      }
      if (topGap < 10 || botGap < 10 || leftGap < 10 || rightGap < 10) {
        throw new Error(label + ': 预览边距不足，gaps=' + [topGap, botGap, leftGap, rightGap].map(function(x){return x.toFixed(1);}).join(','));
      }
      var csImg = getComputedStyle(img);
      if (csImg.objectFit !== 'contain') throw new Error(label + ': object-fit 必须为 contain，实际为 ' + csImg.objectFit);
      var mainBtn = q('[data-act=sharesystem]');
      var saveBtn = q('[data-act=shareexport]');
      var packBtn = q('[data-act=shareexportall]');
      var copyBtn = q('[data-act=sharecopy]');
      if (!mainBtn || !saveBtn || !packBtn || !copyBtn) throw new Error(label + ': 底栏缺少操作按钮');
      if (mainBtn.disabled || saveBtn.disabled || packBtn.disabled) throw new Error(label + ': 图生成后底栏按钮未启用');
      var tb = q('#tabbar');
      if (tb && getComputedStyle(tb).display !== 'none') {
        throw new Error(label + ': 分享预览态必须隐藏主导航胶囊 (.tabbar)');
      }
      var csMain = getComputedStyle(mainBtn);
      if (csMain.backgroundColor !== 'rgb(91, 184, 135)') throw new Error(label + ': 主按钮底色不是 #5BB887: ' + csMain.backgroundColor);
      if (csMain.color !== 'rgb(20, 20, 20)') throw new Error(label + ': 主按钮字色不是 #141414: ' + csMain.color);
      var checks = [q('.share-back'), q('.share-profile'), saveBtn, mainBtn, packBtn, copyBtn]
        .concat(qa('.share-kind-btn'), qa('.share-style-btn'), qa('.share-theme-btn'));
      checks.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.height < 43.5 || r.width < 43.5) {
          throw new Error(label + ': 控件触控热区不足 44px: ' + (el.textContent || el.className) + ' -> ' + Math.round(r.width) + 'x' + Math.round(r.height));
        }
      });
      var foot = q('.share-foot').getBoundingClientRect();
      var sheetR = sheet.getBoundingClientRect();
      if (Math.abs(foot.bottom - sheetR.bottom) > 2) {
        throw new Error(label + ': 底栏未贴底');
      }
      if (document.documentElement.scrollWidth > window.innerWidth + 1) {
        throw new Error(label + ': 页面出现横向溢出');
      }
      return { w: Math.round(ir.width), h: Math.round(ir.height), gaps: [Math.round(topGap), Math.round(botGap), Math.round(leftGap), Math.round(rightGap)] };
    }

    if (${fromFinish ? 'true' : 'false'}) {
      click('.finish-actions [data-act=shareopen]');
    } else {
      for (var i = 0; i < 30 && !q('.qm-item'); i++) await wait(100);
      click('[data-tab=stats]');
      await wait(120);
      var logSeg = q('[data-act=dseg][data-i="1"]');
      if (logSeg) { logSeg.click(); await wait(120); }
      var tog = q('[data-act=toggle]');
      if (tog) { tog.click(); await wait(100); }
      var shareBtn = q('[data-act=shareopen]') || q('[data-act=monthopen]') || q('[data-act=weekopen]');
      if (!shareBtn) throw new Error('复盘页缺少分享入口');
      shareBtn.click();
    }
    var imgP1 = await waitForImg();

    // 默认应选中「曜黑」主题 + 「P1 封面」
    if (q('.share-theme-btn.on').dataset.theme !== 'dark') throw new Error('默认主题应为曜黑 dark');
    if (q('.share-style-btn.on').dataset.page !== 'cover') throw new Error('默认卡片应为 P1 cover');
    var geomA = assertStageLayout('曜黑-P1封面');
    var exportsOut = {};
    if (${wantExports ? 'true' : 'false'}) exportsOut['dark-p1'] = imgP1.src;

    // 切到 P2 部位负荷
    click('[data-act=sharepage][data-page=body]');
    var imgP2 = await waitForImg();
    var geomB = assertStageLayout('曜黑-P2部位');
    if (${wantExports ? 'true' : 'false'}) exportsOut['dark-p2'] = imgP2.src;

    // 切到 P3 周期走势
    click('[data-act=sharepage][data-page=cycle]');
    var imgP3 = await waitForImg();
    var geomC = assertStageLayout('曜黑-P3周期');
    if (${wantExports ? 'true' : 'false'}) exportsOut['dark-p3'] = imgP3.src;

    // 切到「纸白」主题 -> 持久化到 localStorage
    click('[data-act=sharetheme][data-theme=light]');
    click('[data-act=sharepage][data-page=cover]');
    var imgL1 = await waitForImg();
    if (localStorage.getItem('training_share_theme_v1') !== 'light') {
      throw new Error('切换纸白后未持久化到 localStorage.training_share_theme_v1');
    }
    assertStageLayout('纸白-P1封面');
    if (${wantExports ? 'true' : 'false'}) exportsOut['light-p1'] = imgL1.src;

    // 切到周报与月报 -> 保留主题 light
    click('[data-act=sharekind][data-kind=week]');
    await waitForImg();
    if (q('.share-theme-btn.on').dataset.theme !== 'light') throw new Error('切到周报后主题丢失');
    assertStageLayout('周报-纸白');

    click('[data-act=sharekind][data-kind=month]');
    await waitForImg();
    if (q('.share-theme-btn.on').dataset.theme !== 'light') throw new Error('切到月报后主题丢失');
    assertStageLayout('月报-纸白');

    // 关闭并重开 -> 恢复主导航且记住上次主题 light
    click('[data-act=shareclose]');
    await wait(80);
    if (q('.share-sheet')) throw new Error('关闭按钮未关闭分享弹层');
    var reopenBtn = q('.finish-actions [data-act=shareopen]') || q('[data-act=shareopen]') || q('[data-act=monthopen]') || q('[data-act=weekopen]');
    reopenBtn.click();
    await waitForImg();
    if (q('.share-theme-btn.on').dataset.theme !== 'light') {
      throw new Error('重开分享页未记住上次主题 light');
    }

    return JSON.stringify({
      ok: true, vw: window.innerWidth, vh: window.innerHeight,
      geomA: geomA, geomB: geomB, geomC: geomC,
      exports: exportsOut
    });
  })()`;
}

async function captureShots(browser, s, dir) {
  fs.mkdirSync(dir, { recursive: true });
  async function snap(name) {
    var r = await browser.send('Page.captureScreenshot', { format: 'png' }, s);
    fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64'));
  }
  async function clickAndWait(sel) {
    await browser.send('Runtime.evaluate', {
      expression: `(async function(){
        document.querySelector(${JSON.stringify(sel)}).click();
        for (var i=0;i<40;i++){
          var img=document.querySelector('#shareArtwork img');
          if(img && img.complete && img.naturalWidth===1080) return true;
          await new Promise(function(r){setTimeout(r,50);});
        }
        return false;
      })()`,
      awaitPromise: true
    }, s);
    await sleep(160);
  }
  await clickAndWait('[data-act=sharekind][data-kind=day]');
  await clickAndWait('[data-act=sharetheme][data-theme=dark]');
  await clickAndWait('[data-act=sharepage][data-page=cover]');
  await snap('inapp-dark-p1.png');
  await clickAndWait('[data-act=sharepage][data-page=body]');
  await snap('inapp-dark-p2.png');
  await clickAndWait('[data-act=sharepage][data-page=cycle]');
  await snap('inapp-dark-p3.png');
  await clickAndWait('[data-act=sharetheme][data-theme=light]');
  await clickAndWait('[data-act=sharepage][data-page=cover]');
  await snap('inapp-light-p1.png');
  await clickAndWait('[data-act=sharekind][data-kind=week]');
  await clickAndWait('[data-act=sharetheme][data-theme=dark]');
  await snap('inapp-week-dark.png');
}

async function verifyWeb() {
  var GZ = require(path.join(ROOT, 'source/utils/engine.js'));
  var seedJson = JSON.stringify(GZ.normalize(GZ.defaults(true)));
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-share-v2-' + Date.now(), '--remote-debugging-port=' + CDP_PORT, 'about:blank'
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
        source: "try{localStorage.removeItem('training_share_theme_v1');localStorage.removeItem('training_share_style_v1');localStorage.removeItem('training_open_v1');localStorage.setItem('training_db_v1'," + JSON.stringify(seedJson) + ");indexedDB.deleteDatabase('seven-training');}catch(e){}"
      }, s);
      await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
      await sleep(1600);
      if (reset && reset.result && reset.result.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: reset.result.identifier }, s);
      }

      // 390×844 首视口：走真实训练完成流程 -> 校验新完成页并截图 -> 直接从完成页打开战报
      var fromFinish = (vi === 0);
      if (fromFinish) {
        var fMsg = await browser.send('Runtime.evaluate', { expression: makeFinishScript(), awaitPromise: true, returnByValue: true }, s);
        if (fMsg.result.exceptionDetails) {
          var fex = fMsg.result.exceptionDetails;
          throw new Error('完成页校验失败: ' + ((fex.exception && fex.exception.description) || fex.text));
        }
        if (SHOTS_DIR) {
          fs.mkdirSync(SHOTS_DIR, { recursive: true });
          var rf = await browser.send('Page.captureScreenshot', { format: 'png' }, s);
          fs.writeFileSync(path.join(SHOTS_DIR, 'finish-screen-390x844.png'), Buffer.from(rf.result.data, 'base64'));
        }
        console.log('ok  新训练完成页正向激励与主链路校验通过');
      }

      var wantExports = !!(SHOTS_DIR && vi === 0);
      var msg = await browser.send('Runtime.evaluate', { expression: makeWebCheckScript(fromFinish, wantExports), awaitPromise: true, returnByValue: true }, s);
      if (msg.result.exceptionDetails) {
        var ex = msg.result.exceptionDetails;
        throw new Error(w + 'x' + h + ' 失败: ' + ((ex.exception && ex.exception.description) || ex.text));
      }
      var res = JSON.parse(msg.result.result.value);
      console.log('ok  Web 战报弹层校验通过:', res.vw + 'x' + res.vh, '预览尺寸=' + res.geomA.w + 'x' + res.geomA.h, '边距(t,b,l,r)=' + res.geomA.gaps.join(','));
      if (SHOTS_DIR && vi === 0) {
        fs.mkdirSync(SHOTS_DIR, { recursive: true });
        Object.keys(res.exports || {}).forEach(function (k) {
          var b64 = res.exports[k].replace(/^data:image\/png;base64,/, '');
          fs.writeFileSync(path.join(SHOTS_DIR, 'export-' + k + '.png'), Buffer.from(b64, 'base64'));
        });
        await captureShots(browser, s, SHOTS_DIR);
      } else if (SHOTS_DIR && vi === 2) {
        var r320 = await browser.send('Page.captureScreenshot', { format: 'png' }, s);
        fs.writeFileSync(path.join(SHOTS_DIR, 'inapp-320x568.png'), Buffer.from(r320.result.data, 'base64'));
      }
      await browser.send('Target.closeTarget', { targetId: t.result.targetId });
    }

    // 多计划防串 plan 回归：当前计划 GZCLP 第 7 周 + 暂停计划 StrongLifts 第 1 周
    // 在数据页切看第 1 周暂停计划后，回到计划页打开第 7 周战报，仍须显示第 7 周而非第 1 周
    var multiDb = GZ.normalize(GZ.defaults(false));
    var gzPid = GZ.activePid(multiDb);
    var mDays = multiDb.days.map(function (d) { return d.id; });
    var mBase = new Date('2026-10-01T00:00:00Z');
    for (var mi = 0; mi < 25; mi++) {
      var mdId = mDays[mi % mDays.length];
      var mDt = new Date(mBase.getTime() + mi * 2 * 86400000).toISOString().slice(0, 10);
      var mVm = GZ.buildTrain(multiDb, { day: mdId });
      var mEn = {};
      mVm.items.forEach(function (it) {
        if (it.inputType === 'done') mEn[it.slotId] = { v: '完成', done: it.sets };
        else mEn[it.slotId] = { v: (it.reps || 5) + 1, done: it.sets };
      });
      GZ.saveRecord(multiDb, { date: mDt, day: mdId, deload: mVm.deload, entries: mEn, createdAt: 2000 + mi });
    }
    var slProg = GZ.startProgram(multiDb, GZ.templateDef(multiDb, 'sl5x5'));
    var slDay = multiDb.days[0].id;
    var slVm = GZ.buildTrain(multiDb, { day: slDay });
    var slEn = {};
    slVm.items.forEach(function (it) { slEn[it.slotId] = { v: it.reps || 5, done: it.sets || 5 }; });
    GZ.saveRecord(multiDb, { date: '2026-11-21', day: slDay, entries: slEn, createdAt: 3000 });
    GZ.resumeProgram(multiDb, gzPid);
    var multiJson = JSON.stringify(GZ.normalize(multiDb));
    var slPid = slProg.id;

    var mt = await browser.send('Target.createTarget', { url: 'about:blank' });
    var ma = await browser.send('Target.attachToTarget', { targetId: mt.result.targetId, flatten: true });
    var ms = ma.result.sessionId;
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, ms);
    await browser.send('Page.enable', {}, ms);
    await browser.send('Runtime.enable', {}, ms);
    var mReset = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: "try{localStorage.removeItem('training_open_v1');localStorage.setItem('training_db_v1'," + JSON.stringify(multiJson) + ");indexedDB.deleteDatabase('seven-training');}catch(e){}"
    }, ms);
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, ms);
    await sleep(1600);
    if (mReset && mReset.result && mReset.result.identifier) {
      await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: mReset.result.identifier }, ms);
    }
    var multiCheckExpr = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const click = (sel) => { const el = document.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.click(); };
      // 1) 去数据页切到暂停的第 1 周计划（设置 S.view.pid）
      click('.tb-item[data-tab=stats]'); await wait(250);
      const sel = document.querySelector('[data-act=viewplan]');
      if (!sel) throw new Error('missing viewplan selector');
      sel.value = ${JSON.stringify(slPid)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(250);
      // 2) 回到计划页，点开第 7 周 A1 详情并点「分享这次」
      click('.tb-item[data-tab=plan]'); await wait(250);
      const doneCells = Array.from(document.querySelectorAll('[data-act=cell][data-status=done]'));
      if (!doneCells.length) throw new Error('no completed cells on plan page');
      doneCells[doneCells.length - 1].click(); await wait(250);
      const subMeta = (document.querySelector('.plan-detail-page .sub-meta') || {}).textContent || '';
      if (subMeta.indexOf('第 7 周') < 0) throw new Error('plan detail should be week 7, got: ' + subMeta);
      click('.plan-detail-page [data-act=shareopen]'); await wait(400);
      // 3) 切到周报，必须显示第 7 周，不能串成第 1 周
      click('[data-act=sharekind][data-kind=week]'); await wait(350);
      const wkLabel = (document.querySelector('.share-period') || {}).textContent || '';
      if (wkLabel.indexOf('第 7 周') < 0) throw new Error('share week period must be 第 7 周, got: ' + wkLabel);
      // 4) 切到月报，不能出现 undefined
      click('[data-act=sharekind][data-kind=month]'); await wait(350);
      const moLabel = (document.querySelector('.share-period') || {}).textContent || '';
      if (!moLabel || moLabel.indexOf('undefined') >= 0) throw new Error('share month period invalid: ' + moLabel);
      return JSON.stringify({ subMeta, wkLabel: wkLabel.trim(), moLabel: moLabel.trim() });
    })()`;
    var multiMsg = await browser.send('Runtime.evaluate', { expression: multiCheckExpr, awaitPromise: true, returnByValue: true }, ms);
    if (multiMsg.result.exceptionDetails) {
      var mex = multiMsg.result.exceptionDetails;
      throw new Error('多计划第 7 周分享隔离校验失败: ' + ((mex.exception && mex.exception.description) || mex.text));
    }
    console.log('ok  多计划第 7 周分享隔离与周/月切换校验通过:', multiMsg.result.result.value);
    await browser.send('Target.closeTarget', { targetId: mt.result.targetId });

    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

(async function main() {
  await verifyNodeAndMiniProgram();
  await verifyWeb();
  console.log('share v2 + recap pack verify ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
