/**
 * 验证移动端防滑动/防缩放与 PC 最大宽度容器体验：
 * 1. viewport meta 禁止缩放（minimum-scale=1, maximum-scale=1, user-scalable=no）
 * 2. 移动端（390x844 / 375x667 / 360x640 / 320x568）：
 *    - 宽度 100% 适配视口，无横向溢出，body 固定锁定
 *    - .app 禁用长按选中，输入框保留文本选中
 *    - 今天页横向拖动手势、双指缩放、gesturestart、Ctrl+滚轮缩放均被拦截
 *    - 390x844 单屏可容纳今天页时垂直滑动也锁定；矮屏 360x640 保留纵向可达性但禁止横向滑动
 *    - 横向滚动筛选条 .chip-row 仍保持可横向滑动
 * 3. PC 端（1280x800 / 1440x900）：
 *    - 保持移动端体验，容器最大宽度 480px 且水平居中（今天 / 计划 / 趋势 / 设置均一致）
 *    - 固定弹层与底部动作条均约束在 480px 容器内，--chrome-top 为 0px
 *
 * 运行：node scripts/verify-viewport-lock.js
 */
var assert = require('assert');
var fs = require('fs');
var http = require('http');
var path = require('path');
var { spawn } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8789;
var CDP_PORT = 9343;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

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

var MOBILE_CHECK = `(async function () {
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function q(sel) { return document.querySelector(sel); }
  function makeTouch(target, id, x, y) {
    return new Touch({ identifier: id, target: target, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y });
  }
  function dispatchTouchDrag(target, x1, y1, x2, y2) {
    var t1 = makeTouch(target, 1, x1, y1);
    var ts = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t1], targetTouches: [t1], changedTouches: [t1] });
    target.dispatchEvent(ts);
    var t2 = makeTouch(target, 1, x2, y2);
    var tm = new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [t2], targetTouches: [t2], changedTouches: [t2] });
    target.dispatchEvent(tm);
    var te = new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t2] });
    target.dispatchEvent(te);
    return { startPrevented: ts.defaultPrevented, movePrevented: tm.defaultPrevented };
  }

  var meta = q('meta[name="viewport"]');
  if (!meta) throw new Error('缺少 viewport meta');
  var mc = meta.getAttribute('content') || '';
  if (mc.indexOf('maximum-scale=1') < 0 || mc.indexOf('minimum-scale=1') < 0 || mc.indexOf('user-scalable=no') < 0) {
    throw new Error('viewport meta 未禁用缩放: ' + mc);
  }

  var vw = window.innerWidth;
  var phoneRect = q('.phone').getBoundingClientRect();
  var appRect = q('.app').getBoundingClientRect();
  if (Math.abs(phoneRect.width - vw) > 1 || Math.abs(phoneRect.left) > 1) {
    throw new Error('移动端 .phone 未贴边铺满: ' + JSON.stringify(phoneRect) + ' vw=' + vw);
  }
  if (Math.abs(appRect.width - vw) > 1 || Math.abs(appRect.left) > 1) {
    throw new Error('移动端 .app 未贴边铺满: ' + JSON.stringify(appRect) + ' vw=' + vw);
  }

  var bodyCs = getComputedStyle(document.body);
  var appCs = getComputedStyle(q('.app'));
  var hs = q('.home-scroll');
  var hsCs = getComputedStyle(hs);
  if (bodyCs.position !== 'fixed') throw new Error('body position 应为 fixed: ' + bodyCs.position);
  if (bodyCs.overflowX !== 'hidden') throw new Error('body overflowX 应为 hidden: ' + bodyCs.overflowX);
  if (bodyCs.touchAction.indexOf('pan-y') < 0) throw new Error('body touchAction 应为 pan-y: ' + bodyCs.touchAction);
  if (appCs.userSelect !== 'none') throw new Error('.app userSelect 应为 none: ' + appCs.userSelect);
  if (hsCs.overflowX !== 'hidden') throw new Error('.home-scroll overflowX 应为 hidden: ' + hsCs.overflowX);
  if (hsCs.overscrollBehaviorX !== 'none') throw new Error('.home-scroll overscrollBehaviorX 应为 none: ' + hsCs.overscrollBehaviorX);
  if (hsCs.touchAction.indexOf('pan-y') < 0) throw new Error('.home-scroll touchAction 应为 pan-y: ' + hsCs.touchAction);

  if (document.documentElement.scrollWidth > vw + 1) {
    throw new Error('documentElement 存在横向溢出: ' + document.documentElement.scrollWidth + ' > ' + vw);
  }
  if (hs.scrollWidth > hs.clientWidth + 1) {
    throw new Error('.home-scroll 存在横向溢出: ' + hs.scrollWidth + ' > ' + hs.clientWidth);
  }

  // 横向滑动今天页必须被拦截
  var card = q('.muse-row') || hs;
  var hDrag = dispatchTouchDrag(card, vw * 0.7, 300, vw * 0.2, 304);
  if (!hDrag.movePrevented) throw new Error('今天页横向滑动未被阻止');

  // 纵向滑动：内容单屏装得下时禁止回弹，矮屏溢出时保留纵向滚动
  var vDrag = dispatchTouchDrag(card, vw * 0.5, 360, vw * 0.5, 220);
  var overflowsY = hs.scrollHeight > hs.clientHeight + 1;
  if (!overflowsY && !vDrag.movePrevented) {
    throw new Error('今天页单屏可容纳时纵向回弹未被锁定');
  }
  if (overflowsY && vDrag.movePrevented) {
    throw new Error('矮屏今天页存在纵向溢出时不应阻止纵向滚动');
  }

  // 双指缩放必须被拦截
  var p1 = makeTouch(card, 1, 100, 300);
  var p2 = makeTouch(card, 2, 220, 300);
  var pinchStart = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [p1, p2], targetTouches: [p1, p2], changedTouches: [p1, p2] });
  card.dispatchEvent(pinchStart);
  var pinchMove = new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [p1, p2], targetTouches: [p1, p2], changedTouches: [p1, p2] });
  card.dispatchEvent(pinchMove);
  if (!pinchStart.defaultPrevented || !pinchMove.defaultPrevented) {
    throw new Error('双指缩放事件未被阻止');
  }

  // Safari gesturestart 与 Ctrl+wheel 缩放必须被拦截
  var gest = new Event('gesturestart', { bubbles: true, cancelable: true });
  document.dispatchEvent(gest);
  if (!gest.defaultPrevented) throw new Error('gesturestart 未被阻止');
  var wheelZoom = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -10 });
  document.dispatchEvent(wheelZoom);
  if (!wheelZoom.defaultPrevented) throw new Error('Ctrl+wheel 缩放未被阻止');

  // 进入“更换动作”验证横向筛选条 .chip-row 仍允许横向滑动且输入框允许文本选中
  var firstRow = q('.muse-row');
  if (firstRow) {
    firstRow.click();
    await wait(120);
    var moreBtn = q('.more-btn');
    if (moreBtn) {
      moreBtn.click();
      await wait(120);
      var swapBtn = q('[data-act="swap"]');
      if (swapBtn) {
        swapBtn.click();
        await wait(150);
        var chipRow = q('.chip-row');
        if (chipRow) {
          var chipDrag = dispatchTouchDrag(chipRow, 200, 140, 80, 142);
          if (chipDrag.movePrevented) throw new Error('.chip-row 横向滑动被误拦截');
        }
        var inp = q('.app input');
        if (inp && getComputedStyle(inp).userSelect !== 'text') {
          throw new Error('输入框 userSelect 应保持 text: ' + getComputedStyle(inp).userSelect);
        }
      }
    }
  }

  return JSON.stringify({ vw: vw, vh: window.innerHeight, overflowsY: overflowsY });
})()`;

var DESKTOP_CHECK = `(async function () {
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function q(sel) { return document.querySelector(sel); }

  var vw = window.innerWidth;
  var tabs = ['train', 'plan', 'review', 'settings'];
  for (var i = 0; i < tabs.length; i++) {
    var tabBtn = q('.tabbar [data-tab="' + tabs[i] + '"]');
    if (tabBtn) {
      tabBtn.click();
      await wait(120);
    }
    var phoneRect = q('.phone').getBoundingClientRect();
    var appRect = q('.app').getBoundingClientRect();
    if (Math.abs(phoneRect.width - 480) > 1) {
      throw new Error('PC 端 ' + tabs[i] + ' 页 .phone 宽度应为 480px，实际 ' + phoneRect.width);
    }
    if (Math.abs(appRect.width - 480) > 1) {
      throw new Error('PC 端 ' + tabs[i] + ' 页 .app 宽度应为 480px，实际 ' + appRect.width);
    }
    var expectedLeft = (vw - 480) / 2;
    if (Math.abs(phoneRect.left - expectedLeft) > 1.5) {
      throw new Error('PC 端 ' + tabs[i] + ' 页 .phone 未水平居中: left=' + phoneRect.left + ' expected=' + expectedLeft);
    }
    if (document.documentElement.scrollWidth > vw + 1) {
      throw new Error('PC 端 ' + tabs[i] + ' 页存在横向溢出');
    }
    var tb = q('.tabbar');
    if (tb && getComputedStyle(tb).display !== 'none') {
      var tbRect = tb.getBoundingClientRect();
      if (tbRect.left < appRect.left - 1 || tbRect.right > appRect.right + 1) {
        throw new Error('PC 端底栏超出 480px 容器: ' + JSON.stringify(tbRect));
      }
    }
  }

  // 切回今天并打开训练记录页“更多”弹层，确认 fixed 遮罩和底栏都约束在 480px 容器内
  q('.tabbar [data-tab="train"]').click();
  await wait(120);
  var appCs = getComputedStyle(q('.app'));
  if (appCs.contain.indexOf('layout') < 0) {
    throw new Error('.app 应设置 contain: layout 以约束 fixed 弹层，实际: ' + appCs.contain);
  }
  var chromeTop = appCs.getPropertyValue('--chrome-top').trim();
  if (chromeTop !== '0px') {
    throw new Error('PC 端 --chrome-top 应为 0px，实际: ' + chromeTop);
  }
  var firstRow = q('.muse-row');
  if (firstRow) {
    firstRow.click();
    await wait(120);
    var appRect = q('.app').getBoundingClientRect();
    var logBottom = q('.log-bottom');
    if (logBottom) {
      var lbRect = logBottom.getBoundingClientRect();
      if (lbRect.left < appRect.left - 1 || lbRect.right > appRect.right + 1) {
        throw new Error('PC 端 .log-bottom 超出 480px 容器: ' + JSON.stringify(lbRect));
      }
    }
    var moreBtn = q('.more-btn');
    if (moreBtn) {
      moreBtn.click();
      await wait(120);
      var sheet = q('.action-sheet');
      var mask = q('.qm-layer.mask');
      if (sheet) {
        var sr = sheet.getBoundingClientRect();
        if (sr.left < appRect.left - 1 || sr.right > appRect.right + 1) {
          throw new Error('PC 端 .action-sheet 超出 480px 容器: ' + JSON.stringify(sr));
        }
      }
      if (mask) {
        var mr = mask.getBoundingClientRect();
        if (mr.left < appRect.left - 1 || mr.right > appRect.right + 1) {
          throw new Error('PC 端 .qm-layer.mask 超出 480px 容器: ' + JSON.stringify(mr));
        }
      }
    }
  }

  return JSON.stringify({ vw: vw, vh: window.innerHeight, appWidth: q('.app').getBoundingClientRect().width });
})()`;

async function run() {
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-vplock-' + Date.now(), '--remote-debugging-port=' + CDP_PORT, 'about:blank'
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

    var mobileViewports = [[390, 844], [375, 667], [360, 640], [320, 568]];
    for (var mi = 0; mi < mobileViewports.length; mi++) {
      var mw = mobileViewports[mi][0], mh = mobileViewports[mi][1];
      var t = await browser.send('Target.createTarget', { url: 'about:blank' });
      var a = await browser.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
      var s = a.result.sessionId;
      await browser.send('Emulation.setDeviceMetricsOverride', { width: mw, height: mh, deviceScaleFactor: 2, mobile: true }, s);
      await browser.send('Page.enable', {}, s);
      await browser.send('Runtime.enable', {}, s);
      var reset = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "try{localStorage.removeItem('training_open_v1');localStorage.removeItem('training_db_v1');indexedDB.deleteDatabase('seven-training');}catch(e){}"
      }, s);
      await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
      await sleep(1500);
      if (reset && reset.result && reset.result.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: reset.result.identifier }, s);
      }
      var msg = await browser.send('Runtime.evaluate', { expression: MOBILE_CHECK, awaitPromise: true, returnByValue: true }, s);
      if (msg.result.exceptionDetails) {
        var ex = msg.result.exceptionDetails;
        throw new Error('移动端 ' + mw + 'x' + mh + ' 失败: ' + ((ex.exception && ex.exception.description) || ex.text));
      }
      var res = JSON.parse(msg.result.result.value);
      console.log('ok  移动端防滑动/防缩放/宽度适配通过:', res.vw + 'x' + res.vh, 'overflowsY=' + res.overflowsY);
      await browser.send('Target.closeTarget', { targetId: t.result.targetId });
    }

    var desktopViewports = [[1280, 800], [1440, 900]];
    for (var di = 0; di < desktopViewports.length; di++) {
      var dw = desktopViewports[di][0], dh = desktopViewports[di][1];
      var t2 = await browser.send('Target.createTarget', { url: 'about:blank' });
      var a2 = await browser.send('Target.attachToTarget', { targetId: t2.result.targetId, flatten: true });
      var s2 = a2.result.sessionId;
      await browser.send('Emulation.setDeviceMetricsOverride', { width: dw, height: dh, deviceScaleFactor: 1, mobile: false }, s2);
      await browser.send('Page.enable', {}, s2);
      await browser.send('Runtime.enable', {}, s2);
      var reset2 = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "try{localStorage.removeItem('training_open_v1');localStorage.removeItem('training_db_v1');indexedDB.deleteDatabase('seven-training');}catch(e){}"
      }, s2);
      await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s2);
      await sleep(1500);
      if (reset2 && reset2.result && reset2.result.identifier) {
        await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: reset2.result.identifier }, s2);
      }
      var msg2 = await browser.send('Runtime.evaluate', { expression: DESKTOP_CHECK, awaitPromise: true, returnByValue: true }, s2);
      if (msg2.result.exceptionDetails) {
        var ex2 = msg2.result.exceptionDetails;
        throw new Error('PC 端 ' + dw + 'x' + dh + ' 失败: ' + ((ex2.exception && ex2.exception.description) || ex2.text));
      }
      var res2 = JSON.parse(msg2.result.result.value);
      console.log('ok  PC 端最大宽度 480px 居中与弹层约束通过:', res2.vw + 'x' + res2.vh, 'appWidth=' + res2.appWidth);
      await browser.send('Target.closeTarget', { targetId: t2.result.targetId });
    }

    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

run().then(function () {
  console.log('viewport lock verify ok');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
