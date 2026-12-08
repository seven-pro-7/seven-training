/**
 * 验证分享页 v2（Web + 小程序）：
 * - 默认 3:4 · 1080×1440，预览比例与导出严格一致，水平+垂直居中、object-fit: contain
 * - 三种样式全部支持：题眼巨数（默认）/ 容量色块 / 组次谱面，切换立即生效，本机持久化
 * - 周报 / 月报复用同一样式选择器，仅用引擎已有字段
 * - 底栏按钮样式（薄荷 #5BB887 + 墨字 #141414），触控热区 >= 44px
 * - 导出图无 Seven、字标「训练手记」、容量来自真实记录、趣味行诚实且带口径与 disclaimer
 *
 * 运行：node scripts/verify-share-v2.js [--shots /tmp/share-v2-shots]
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
    beginPath: function () {},
    moveTo: function () {},
    arcTo: function () {},
    arc: function () {},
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

// ==================== Part A: 纯引擎 + 导出内容 + 小程序组件仿真 ====================
async function verifyNodeAndMiniProgram() {
  var GZ = require(path.join(ROOT, 'source/utils/engine.js'));
  var Share = require(path.join(ROOT, 'source/utils/share.js'));
  var Weekly = require(path.join(ROOT, 'source/utils/weekly.js'));
  var Monthly = require(path.join(ROOT, 'source/utils/monthly.js'));

  var db = GZ.normalize(GZ.defaults(true));
  var day = Share.build(db, null, {});
  assert.ok(day && day.volume > 0, '应存在真实训练记录与容量');
  assert.ok(day.honestFun.indexOf('这不是一次举起') >= 0, '趣味行必须包含诚实 disclaimer');
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(day.honestFun), '导出趣味行不应含 emoji');

  for (var si = 0; si < Share.STYLES.length; si++) {
    var st = Share.STYLES[si].id;
    var cDay = makeMockCanvas();
    await Share.draw(cDay, day, st);
    assert.strictEqual(cDay.width, 1080, '日卡宽必须为 1080 (' + st + ')');
    assert.strictEqual(cDay.height, 1440, '日卡高必须为 1440 (' + st + ')');
    var allText = cDay._texts.map(function (t) { return t.text; }).join(' ');
    assert.ok(allText.indexOf('训练手记') >= 0, '日卡必须带字标「训练手记」(' + st + ')');
    assert.ok(allText.indexOf('Seven') < 0, '日卡不得出现 Seven (' + st + ')');
    assert.ok(allText.indexOf('方案 · 未确认') < 0, '生产日卡不得出现提案水印 (' + st + ')');
    assert.ok(allText.indexOf('这不是一次举起') >= 0, '日卡必须带诚实趣味行 (' + st + ')');
    // 校验锈色 #E06A3C 仅用于「加重」二字
    cDay._texts.forEach(function (t) {
      if (String(t.color || '').toUpperCase() === '#E06A3C') {
        assert.strictEqual(t.text, '加重', '锈色 #E06A3C 仅可用于「加重」二字，实际为：' + t.text);
      }
    });

    var wk = Weekly.build(db, null, {});
    var cWk = makeMockCanvas();
    await Weekly.draw(cWk, wk, st);
    assert.strictEqual(cWk.width, 1080, '周报宽必须为 1080 (' + st + ')');
    assert.strictEqual(cWk.height, 1440, '周报高必须为 1440 (' + st + ')');

    var mo = Monthly.build(db, null, {});
    var cMo = makeMockCanvas();
    await Monthly.draw(cMo, mo, st);
    assert.strictEqual(cMo.width, 1080, '月报宽必须为 1080 (' + st + ')');
    assert.strictEqual(cMo.height, 1440, '月报高必须为 1440 (' + st + ')');
  }

  // 小程序 share-sheet 组件仿真
  var storage = {};
  var compDef = null;
  var tabBarHidden = false;
  var hideCalls = 0, showCalls = 0;
  global.Component = function (cfg) { compDef = cfg; };
  global.wx = {
    getStorageSync: function (k) { return storage[k]; },
    setStorageSync: function (k, v) { storage[k] = v; },
    removeStorageSync: function (k) { delete storage[k]; },
    showToast: function () {},
    switchTab: function () {},
    hideTabBar: function () { tabBarHidden = true; hideCalls++; },
    showTabBar: function () { tabBarHidden = false; showCalls++; },
    canvasToTempFilePath: function (opts) { if (opts.success) opts.success({ tempFilePath: '/tmp/mock.png' }); }
  };
  delete require.cache[require.resolve(path.join(ROOT, 'source/utils/store.js'))];
  delete require.cache[require.resolve(path.join(ROOT, 'source/components/share-sheet/share-sheet.js'))];
  require(path.join(ROOT, 'source/components/share-sheet/share-sheet.js'));
  assert.ok(compDef, 'share-sheet 组件应成功注册');

  var mockNode = makeMockCanvas();
  var inst = Object.assign({
    properties: { show: true, kind: 'day', recordId: day.recordId, week: 0, ym: '' },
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

  // 打开 -> 默认题眼巨数，且隐藏主导航
  compDef.observers['show, kind, recordId, week, ym'].call(inst, true);
  await sleep(30);
  assert.strictEqual(tabBarHidden, true, '小程序打开分享预览应隐藏 tabBar');
  assert.strictEqual(inst.data.style, 'monolith', '小程序默认样式应为题眼巨数');
  assert.strictEqual(mockNode.width, 1080);
  assert.strictEqual(mockNode.height, 1440);
  assert.ok(Math.abs(inst.data.artW / inst.data.artH - 0.75) < 0.02, '小程序预览应锁定 3:4');

  // 切到容量色块 -> 持久化到 storage
  inst.onStyle({ currentTarget: { dataset: { style: 'mosaic' } } });
  await sleep(30);
  assert.strictEqual(inst.data.style, 'mosaic');
  assert.strictEqual(storage.training_share_style_v1, 'mosaic', '小程序应持久化样式到本地');

  // 切到周报 / 月报 -> 共用样式
  inst.onKind({ currentTarget: { dataset: { kind: 'week' } } });
  await sleep(30);
  assert.strictEqual(inst.data.activeKind, 'week');
  assert.strictEqual(inst.data.style, 'mosaic');
  inst.onKind({ currentTarget: { dataset: { kind: 'month' } } });
  await sleep(30);
  assert.strictEqual(inst.data.activeKind, 'month');
  assert.strictEqual(inst.data.style, 'mosaic');

  // 关闭 -> 恢复主导航
  compDef.observers['show, kind, recordId, week, ym'].call(inst, false);
  assert.strictEqual(tabBarHidden, false, '小程序关闭分享预览应恢复 tabBar');
  assert.ok(hideCalls >= 1 && showCalls >= 1, '小程序 tabBar 隐藏与恢复计数异常');

  // 重新打开 -> 记住上次选择
  compDef.observers['show, kind, recordId, week, ym'].call(inst, true);
  await sleep(30);
  assert.strictEqual(tabBarHidden, true, '小程序重开分享预览应再次隐藏 tabBar');
  assert.strictEqual(inst.data.style, 'mosaic', '小程序重开应记住上次选择的样式');

  var wxml = fs.readFileSync(path.join(ROOT, 'source/components/share-sheet/share-sheet.wxml'), 'utf8');
  assert.ok(wxml.indexOf('>保存图片<') >= 0, '小程序分享底栏左侧应为「保存图片」');
  assert.ok(wxml.indexOf('>分享<') >= 0 && wxml.indexOf('系统分享') < 0, '小程序分享底栏右侧应为「分享」');

  console.log('ok  Node 导出校验 + 小程序 share-sheet 三样式/3:4/本机持久化/周月报共用/底栏避让全部通过');
}

// ==================== Part B: Web 无头浏览器验证 + 截图 ====================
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

function makeWebCheckScript(wantExports) {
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
      for (var i = 0; i < 40; i++) {
        var img = q('#shareArtwork img');
        if (img && img.complete && img.naturalWidth > 0) {
          await wait(360);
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
      if (Math.abs(ratio - 0.75) > 0.015) {
        throw new Error(label + ': 预览比例失调，期望 0.75，实际 ' + ratio.toFixed(4) + ' (' + Math.round(ir.width) + 'x' + Math.round(ir.height) + ')');
      }
      var topGap = ir.top - sr.top;
      var botGap = sr.bottom - ir.bottom;
      var leftGap = ir.left - sr.left;
      var rightGap = sr.right - ir.right;
      if (Math.abs(topGap - botGap) > 2.5) {
        throw new Error(label + ': 预览未垂直居中，topGap=' + topGap.toFixed(1) + ', botGap=' + botGap.toFixed(1));
      }
      if (Math.abs(leftGap - rightGap) > 2.5) {
        throw new Error(label + ': 预览未水平居中，leftGap=' + leftGap.toFixed(1) + ', rightGap=' + rightGap.toFixed(1));
      }
      if (topGap < 14 || botGap < 14 || leftGap < 14 || rightGap < 14) {
        throw new Error(label + ': 预览边距不足 16px，gaps=' + [topGap, botGap, leftGap, rightGap].map(function(x){return x.toFixed(1);}).join(','));
      }
      var csImg = getComputedStyle(img);
      if (csImg.objectFit !== 'contain') throw new Error(label + ': object-fit 必须为 contain，实际为 ' + csImg.objectFit);
      var mainBtn = q('[data-act=sharesystem]');
      var saveBtn = q('[data-act=shareexport]');
      if (!mainBtn || !saveBtn) throw new Error(label + ': 底栏缺少保存图片或分享按钮');
      if (mainBtn.disabled || saveBtn.disabled) throw new Error(label + ': 图生成后底栏按钮未启用');
      if (saveBtn.textContent.trim() !== '保存图片') throw new Error(label + ': 左按钮文案应为保存图片，实际 ' + saveBtn.textContent);
      if (mainBtn.textContent.trim() !== '分享') throw new Error(label + ': 右按钮文案应为分享，实际 ' + mainBtn.textContent);
      var tb = q('#tabbar');
      if (tb && getComputedStyle(tb).display !== 'none') {
        throw new Error(label + ': 分享预览态必须隐藏主导航胶囊 (.tabbar)');
      }
      var csSave = getComputedStyle(saveBtn);
      if (csSave.backgroundColor !== 'rgb(243, 243, 244)') throw new Error(label + ': 保存图片底色不是 #F3F3F4: ' + csSave.backgroundColor);
      if (csSave.color !== 'rgb(20, 20, 20)') throw new Error(label + ': 保存图片字色不是 #141414: ' + csSave.color);
      var csMain = getComputedStyle(mainBtn);
      if (csMain.backgroundColor !== 'rgb(91, 184, 135)') throw new Error(label + ': 分享底色不是 #5BB887: ' + csMain.backgroundColor);
      if (csMain.color !== 'rgb(20, 20, 20)') throw new Error(label + ': 分享字色不是 #141414: ' + csMain.color);
      [saveBtn, mainBtn].forEach(function (btn) {
        var br = btn.getBoundingClientRect();
        var hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
        if (!hit || !btn.contains(hit)) {
          throw new Error(label + ': 底栏按钮被遮挡: ' + btn.textContent.trim() + ' -> ' + (hit && (hit.className || hit.tagName)));
        }
      });
      var checks = [q('.share-back'), q('.share-profile'), saveBtn, mainBtn].concat(qa('.share-kind-btn'), qa('.share-style-btn'));
      checks.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.height < 44 || r.width < 44) {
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

    for (var i = 0; i < 30 && !q('.qm-item'); i++) await wait(100);
    // 跳到趋势页 -> 切到「复盘」段 -> 展开首条记录 -> 打开分享这次
    click('[data-tab=stats]');
    await wait(120);
    var logSeg = q('[data-act=dseg][data-i="1"]');
    if (logSeg) { logSeg.click(); await wait(120); }
    var wkTog = q('[data-act=weekopen]');
    var tog = q('[data-act=toggle]');
    if (tog) { tog.click(); await wait(100); }
    var shareBtn = q('[data-act=shareopen]') || q('[data-act=monthopen]') || wkTog;
    if (!shareBtn) throw new Error('复盘页缺少分享入口');
    shareBtn.click();
    var imgA = await waitForImg();

    // 默认应选中「题眼巨数」
    var activeStyle = q('.share-style-btn.on');
    if (!activeStyle || activeStyle.dataset.style !== 'monolith') {
      throw new Error('默认样式应为 monolith (题眼巨数)');
    }
    var sizeText = (q('.share-size-chip') || {}).textContent || '';
    if (sizeText.indexOf('小红书封面 · 3:4 · 1080×1440') < 0) {
      throw new Error('尺寸芯片文案不对: ' + sizeText);
    }
    var geomA = assertStageLayout('题眼巨数');
    var exportsOut = {};
    if (${wantExports ? 'true' : 'false'}) exportsOut.monolith = imgA.src;

    // 切换到「容量色块」
    click('[data-act=sharestyle][data-style=mosaic]');
    var imgB = await waitForImg();
    if (localStorage.getItem('training_share_style_v1') !== 'mosaic') {
      throw new Error('切换容量色块后未写入 localStorage');
    }
    var geomB = assertStageLayout('容量色块');
    if (${wantExports ? 'true' : 'false'}) exportsOut.mosaic = imgB.src;

    // 切换到「组次谱面」
    click('[data-act=sharestyle][data-style=score]');
    var imgC = await waitForImg();
    if (localStorage.getItem('training_share_style_v1') !== 'score') {
      throw new Error('切换组次谱面后未写入 localStorage');
    }
    var geomC = assertStageLayout('组次谱面');
    if (${wantExports ? 'true' : 'false'}) exportsOut.score = imgC.src;

    // 切换到「周报」与「月报」-> 共用样式选择器，仍选中「组次谱面」
    click('[data-act=sharekind][data-kind=week]');
    await waitForImg();
    if (q('.share-style-btn.on').dataset.style !== 'score') throw new Error('切到周报后样式选择丢失');
    assertStageLayout('周报-组次谱面');

    click('[data-act=sharekind][data-kind=month]');
    await waitForImg();
    if (q('.share-style-btn.on').dataset.style !== 'score') throw new Error('切到月报后样式选择丢失');
    assertStageLayout('月报-组次谱面');

    // 关闭并重开 -> 恢复主导航且记住上次选择「组次谱面」
    click('[data-act=shareclose]');
    await wait(80);
    if (q('.share-sheet')) throw new Error('关闭按钮未关闭分享弹层');
    var tbAfter = q('#tabbar');
    if (!tbAfter || getComputedStyle(tbAfter).display === 'none') {
      throw new Error('关闭分享预览后未恢复主导航胶囊');
    }
    var reopenBtn = q('[data-act=shareopen]') || q('[data-act=monthopen]') || q('[data-act=weekopen]');
    reopenBtn.click();
    await waitForImg();
    if (q('.share-style-btn.on').dataset.style !== 'score') {
      throw new Error('重开分享页未记住上次样式 score');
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
    await sleep(120);
  }
  await clickAndWait('[data-act=sharestyle][data-style=monolith]');
  await snap('inapp-monolith.png');
  await clickAndWait('[data-act=sharestyle][data-style=mosaic]');
  await snap('inapp-mosaic.png');
  await clickAndWait('[data-act=sharestyle][data-style=score]');
  await snap('inapp-score.png');
  await clickAndWait('[data-act=sharekind][data-kind=week]');
  await clickAndWait('[data-act=sharestyle][data-style=monolith]');
  await snap('inapp-week-monolith.png');
  await clickAndWait('[data-act=sharekind][data-kind=month]');
  await snap('inapp-month-monolith.png');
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
        source: "try{localStorage.removeItem('training_share_style_v1');localStorage.removeItem('training_open_v1');localStorage.setItem('training_db_v1'," + JSON.stringify(seedJson) + ");indexedDB.deleteDatabase('seven-training');}catch(e){}"
      }, s);
      await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
      await sleep(1600);
      if (reset && reset.result && reset.result.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: reset.result.identifier }, s);
      }
      var wantExports = !!(SHOTS_DIR && vi === 0);
      var msg = await browser.send('Runtime.evaluate', { expression: makeWebCheckScript(wantExports), awaitPromise: true, returnByValue: true }, s);
      if (msg.result.exceptionDetails) {
        var ex = msg.result.exceptionDetails;
        throw new Error(w + 'x' + h + ' 失败: ' + ((ex.exception && ex.exception.description) || ex.text));
      }
      var res = JSON.parse(msg.result.result.value);
      console.log('ok  Web 分享页 v2 校验通过:', res.vw + 'x' + res.vh, '预览尺寸=' + res.geomA.w + 'x' + res.geomA.h, '边距(t,b,l,r)=' + res.geomA.gaps.join(','));
      if (SHOTS_DIR && vi === 0) {
        fs.mkdirSync(SHOTS_DIR, { recursive: true });
        ['monolith', 'mosaic', 'score'].forEach(function (k) {
          if (res.exports && res.exports[k]) {
            var b64 = res.exports[k].replace(/^data:image\/png;base64,/, '');
            fs.writeFileSync(path.join(SHOTS_DIR, 'export-' + k + '.png'), Buffer.from(b64, 'base64'));
          }
        });
        await captureShots(browser, s, SHOTS_DIR);
      } else if (SHOTS_DIR && vi === 2) {
        var r320 = await browser.send('Page.captureScreenshot', { format: 'png' }, s);
        fs.writeFileSync(path.join(SHOTS_DIR, 'inapp-320x568.png'), Buffer.from(r320.result.data, 'base64'));
      }
      await browser.send('Target.closeTarget', { targetId: t.result.targetId });
    }
    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

(async function main() {
  await verifyNodeAndMiniProgram();
  await verifyWeb();
  console.log('share v2 verify ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
