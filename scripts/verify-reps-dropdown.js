/**
 * 验证今日训练中所有次数录入点均已改为下拉框选择：
 * 1. 今日列表展开卡 · AMRAP 末组实际次数 ([data-act=qreps]) -> <select>，不预填目标，支持 0..60 下拉选择
 * 2. 今日列表 / 详情 · 未完成轻层各组实际次数 ([data-act=qmiss]) -> <select>，选满后「记下未完成」亮起
 * 3. 单动作完整记录页 · 当前组次数 ([data-act=logreps]) -> <select>（仍支持左右 −/+ 步进），重量保持数字输入框
 * 4. 单动作完整记录页 · 更正次数 ([data-act=correps]) -> <select>（重量保持数字输入框）
 * 5. 单动作完整记录页 · 末组门控屏 ([data-act=gatereps]) -> <select>，不预填目标
 * 6. 小程序 train.wxml / train.js 同步使用 <picker mode="selector"> 选择次数
 *
 * 运行：node scripts/verify-reps-dropdown.js
 */
var assert = require('assert');
var fs = require('fs');
var http = require('http');
var path = require('path');
var { spawn } = require('child_process');
var GZ = require('../source/utils/engine.js');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8793;
var CDP_PORT = 9347;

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

function verifyMiniprogramMarkup() {
  var wxml = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.wxml'), 'utf8');
  var js = fs.readFileSync(path.join(ROOT, 'source/pages/train/train.js'), 'utf8');
  assert.ok(wxml.indexOf('<picker class="st-picker" mode="selector" range="{{log.repOptions}}" value="{{log.repIdx}}" bindchange="onLogReps">') >= 0, '小程序记组次数应改为 picker 下拉选择');
  assert.ok(wxml.indexOf('<picker class="st-picker" mode="selector" range="{{log.repOptions}}" value="{{log.corRepIdx}}" bindchange="onCorReps">') >= 0, '小程序更正次数应改为 picker 下拉选择');
  assert.ok(js.indexOf('repOptions') >= 0 && js.indexOf('corRepIdx') >= 0, '小程序 train.js 应提供 repOptions 与 repIdx/corRepIdx');
  console.log('ok  小程序今日训练次数选择器结构检查通过');
}

var WEB_CHECK = `(async function () {
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function q(sel) { return document.querySelector(sel); }
  function qa(sel) { return document.querySelectorAll(sel); }
  function pick(el, val) {
    el.value = String(val);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // 1) 今日列表末组 AMRAP 下拉框 ([data-act=qreps])
  var sets = qa('.qm-item.is-open [data-act=qmset]');
  if (sets.length < 5) throw new Error('深蹲应有 5 组，实际 ' + sets.length);
  sets[4].click();
  await wait(120);
  var qreps = q('[data-act=qreps]');
  if (!qreps || qreps.tagName !== 'SELECT') throw new Error('列表末组实际次数应为 SELECT，实际 ' + (qreps && qreps.tagName));
  if (qreps.value !== '') throw new Error('AMRAP 末组不应预填，实际 ' + qreps.value);
  if (!qreps.classList.contains('is-empty')) throw new Error('空状态应带有 is-empty 类');
  if (qreps.options.length !== 62) throw new Error('力量选项应为 空项 + 0..60（共 62 项），实际 ' + qreps.options.length);
  var confirmBtn = q('.qm-confirm');
  if (!confirmBtn || !confirmBtn.disabled) throw new Error('未选择次数前「记下末组」应禁用');
  pick(qreps, '5');
  await wait(60);
  if (qreps.classList.contains('is-empty')) throw new Error('选中次数后应移除 is-empty 类');
  if (confirmBtn.disabled) throw new Error('选中次数后「记下末组」应可用');
  var cardRect = q('.qm-item.is-open').getBoundingClientRect();
  var btnRect = confirmBtn.getBoundingClientRect();
  if (btnRect.right > cardRect.right + 0.5) {
    throw new Error('「记下末组」按钮超出卡片右边界: btnRight=' + btnRect.right + ' cardRight=' + cardRect.right);
  }
  pick(qreps, '');
  await wait(40);
  if (!qreps.classList.contains('is-empty') || !confirmBtn.disabled) throw new Error('清回空选项后应恢复禁用状态');
  q('[data-act=qmcancel]').click();
  await wait(100);

  // 2) 未完成轻层各组次数下拉框 ([data-act=qmiss])
  q('[data-act=qmincomplete]').click();
  await wait(120);
  var misses = qa('[data-act=qmiss]');
  if (misses.length !== 5) throw new Error('未完成轻层应有 5 个组下拉框，实际 ' + misses.length);
  for (var i = 0; i < misses.length; i++) {
    if (misses[i].tagName !== 'SELECT') throw new Error('未完成第 ' + (i + 1) + ' 组应为 SELECT');
    if (misses[i].options.length !== 62) throw new Error('未完成下拉框选项数量不对: ' + misses[i].options.length);
    pick(misses[i], i < 3 ? '3' : '0');
  }
  await wait(60);
  var missSave = q('.qm-miss-save');
  if (!missSave || missSave.disabled) throw new Error('选满各组次数后「记下未完成」应可用');
  q('[data-act=missclose]').click();
  await wait(120);

  // 3) 单动作完整记录页：非末组只读展示当前重量与目标次数（避免误操作），末组使用 [data-act=logreps] 下拉选择
  q('.qm-item.is-open [data-act=qmopen]').click();
  await wait(150);
  if (q('[data-act=logreps]') || q('[data-act=logw]')) throw new Error('非末组详情页不应出现可编辑输入');
  if (!q('.work-card.is-readonly')) throw new Error('非末组详情页缺少只读重量与目标次数展示');
  q('[data-act=logsave]').click();
  await wait(150);
  if (!q('.detail-rest .rest-clock')) throw new Error('记下第 1 组后缺少组图标下方的倒计时');
  var skipRest = q('[data-act=logrestskip]');
  if (skipRest) { skipRest.click(); await wait(120); }

  // 4) 更正第 1 组次数 ([data-act=correps]) 与重量 ([data-act=corw])
  q('[data-act=logfix]').click();
  await wait(120);
  var correps = q('[data-act=correps]');
  if (!correps || correps.tagName !== 'SELECT') throw new Error('更正页次数应为 SELECT，实际 ' + (correps && correps.tagName));
  if (correps.value !== '3') throw new Error('更正页应带出原记录 3 次，实际 ' + correps.value);
  var corw = q('[data-act=corw]');
  if (!corw || corw.tagName !== 'INPUT') throw new Error('更正页重量应保持 INPUT 输入框');
  pick(correps, '4');
  await wait(60);
  q('[data-act=logcorrectsave]').click();
  await wait(120);

  // 切到末组图标验证末组 [data-act=logreps] 下拉选择
  var allDots = document.querySelectorAll('.set-path .sp');
  allDots[allDots.length - 1].click();
  await wait(120);
  var amrapSelect = q('[data-act=logreps]');
  if (!amrapSelect || amrapSelect.tagName !== 'SELECT') throw new Error('末组实际次数应为 SELECT，实际 ' + (amrapSelect && amrapSelect.tagName));
  if (q('[data-act=logw]')) throw new Error('末组重量也应只读不编辑');
  allDots[allDots.length - 1].click();
  await wait(120);

  // 5) 详情页「更多操作 -> 按目标完成」进入末组门控屏 ([data-act=gatereps])
  q('[data-act=logmore]').click();
  await wait(120);
  q('[data-act=logtarget]').click();
  await wait(150);
  var gatereps = q('[data-act=gatereps]');
  if (!gatereps || gatereps.tagName !== 'SELECT') throw new Error('末组门控屏实际次数应为 SELECT，实际 ' + (gatereps && gatereps.tagName));
  if (gatereps.value !== '') throw new Error('门控屏 AMRAP 末组不应预填，实际 ' + gatereps.value);
  var gateConfirm = q('[data-act=gateconfirm]');
  if (!gateConfirm || !gateConfirm.disabled) throw new Error('门控屏未选择次数前按钮应禁用');
  pick(gatereps, '6');
  await wait(60);
  if (gateConfirm.disabled) throw new Error('门控屏选择次数后按钮应可用');
  gateConfirm.click();
  await wait(150);
  if (!q('.screen-done')) throw new Error('确认门控末组后应进入本动作完成屏');

  return JSON.stringify({ ok: true });
})()`;

async function run() {
  verifyMiniprogramMarkup();
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-repsdd-' + Date.now(), '--remote-debugging-port=' + CDP_PORT, 'about:blank'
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
    var viewports = [[390, 844], [320, 568]];
    for (var vi = 0; vi < viewports.length; vi++) {
      var vw = viewports[vi][0], vh = viewports[vi][1];
      var t = await browser.send('Target.createTarget', { url: 'about:blank' });
      var a = await browser.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
      var s = a.result.sessionId;
      await browser.send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 2, mobile: true }, s);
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
      var msg = await browser.send('Runtime.evaluate', { expression: WEB_CHECK, awaitPromise: true, returnByValue: true }, s);
      if (msg.result.exceptionDetails) {
        var ex = msg.result.exceptionDetails;
        throw new Error('Web ' + vw + 'x' + vh + ' 次数下拉框检查失败: ' + ((ex.exception && ex.exception.description) || ex.text));
      }
      console.log('ok  Web 今日训练 5 处次数下拉选择交互与边界检查通过:', vw + 'x' + vh);
      await browser.send('Target.closeTarget', { targetId: t.result.targetId });
    }
    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }
}

run().then(function () {
  console.log('reps dropdown verify ok');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
