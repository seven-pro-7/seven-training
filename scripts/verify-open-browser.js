/**
 * 无头浏览器：末组实际次数、列表门禁、调整今天、切到设置，刷新后都还在。
 * 不把未提交的次数写成训练记录。
 * 运行：node scripts/verify-open-browser.js
 */
var http = require('http');
var fs = require('fs');
var path = require('path');
var { spawn } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8791;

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

var HELPERS = `
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function click(sel) {
    var el = document.querySelector(sel);
    if (!el) throw new Error('找不到 ' + sel);
    el.click();
  }
  function openSnap() {
    var raw = localStorage.getItem('training_open_v1');
    return raw ? JSON.parse(raw) : null;
  }
  function records() {
    var raw = localStorage.getItem('training_db_v1');
    var db = raw ? JSON.parse(raw) : { records: [] };
    return (db.records || []).length;
  }
  async function boot() {
    for (var i = 0; i < 30 && !document.querySelector('.qm-name') && !document.querySelector('.set-screen') && !document.querySelector('.session-sheet'); i++) await wait(200);
    if (!document.querySelector('.qm-name') && !document.querySelector('.set-screen') && !document.querySelector('.session-sheet')) {
      throw new Error('页面没出来 ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 180));
    }
  }
  function typeInto(sel, value) {
    var el = document.querySelector(sel);
    if (!el) throw new Error('找不到输入 ' + sel);
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return el.value;
  }
  async function expandSquat() {
    var item = [].filter.call(document.querySelectorAll('.qm-item'), function (el) { return el.textContent.indexOf('杠铃深蹲') >= 0; })[0];
    if (!item) throw new Error('没有深蹲');
    var row = item.querySelector('.qm-row');
    if (row) { row.click(); await wait(80); }
  }
`;

var TYPE_LIST = `(async function () {
  ${HELPERS}
  await boot();
  var before = records();
  await expandSquat();
  var sets = document.querySelectorAll('.qm-item.is-open [data-act=qmset]');
  if (sets.length < 5) throw new Error('组点只有 ' + sets.length);
  sets[sets.length - 1].click();
  await wait(80);
  var gate = document.querySelector('[data-act=qreps]');
  if (!gate) throw new Error('点末组没有实际次数');
  if (String(gate.value).trim() !== '') throw new Error('末组被预填成 ' + gate.value);
  typeInto('[data-act=qreps]', '14');
  await wait(40);
  var snap = openSnap();
  if (!snap || !snap.gates || String(snap.gates.A1_1) !== '14') throw new Error('列表末组没有写入草稿 ' + JSON.stringify(snap && snap.gates));
  if (records() !== before) throw new Error('未提交的末组写成了训练记录');
  return JSON.stringify({ listGate: snap.gates.A1_1, records: records() });
})()`;

var CHECK_LIST_AND_DETAIL = `(async function () {
  ${HELPERS}
  await boot();
  var gate = document.querySelector('[data-act=qreps]');
  if (!gate || gate.value !== '14') throw new Error('刷新后列表末组丢了 ' + (gate && gate.value));
  click('[data-act=qmopen]');
  await wait(120);
  var dots = document.querySelectorAll('[data-act=logdot]');
  if (dots.length < 5) throw new Error('详情组点只有 ' + dots.length);
  dots[dots.length - 1].click();
  await wait(80);
  var reps = document.querySelector('[data-act=logreps]');
  if (!reps) throw new Error('详情没有次数框');
  if (reps.value !== '14') throw new Error('详情没有带上列表里已经填的 14，而是 ' + reps.value);
  typeInto('[data-act=logreps]', '11');
  await wait(40);
  var snap = openSnap();
  if (!snap || !snap.log || String(snap.log.holdReps) !== '11') throw new Error('详情末组次数没进草稿 ' + JSON.stringify(snap && snap.log));
  var before = records();
  click('.set-top [data-act=me]');
  await wait(250);
  snap = openSnap();
  if (!snap || !snap.log || String(snap.log.holdReps) !== '11') throw new Error('去设置后末组次数丢了 ' + JSON.stringify(snap && snap.log));
  var trainTab = document.querySelector('.tb-item[data-tab=train]');
  if (!trainTab) throw new Error('没有训练页标签');
  trainTab.click();
  await wait(250);
  reps = document.querySelector('[data-act=logreps]');
  if (!reps || reps.value !== '11') throw new Error('从设置回来次数不在 ' + (reps && reps.value));
  if (records() !== before) throw new Error('切设置时写成了训练记录');
  return JSON.stringify({ listGate: gate.value, detail: '11', afterSettings: reps.value, records: records() });
})()`;

var CHECK_DETAIL_RELOAD = `(async function () {
  ${HELPERS}
  await boot();
  var reps = document.querySelector('[data-act=logreps]');
  if (!reps || reps.value !== '11') throw new Error('刷新后详情末组次数丢了 ' + (reps && reps.value));
  if (document.body.innerText.indexOf('训练完成') >= 0) throw new Error('未提交却进入了训练完成');
  click('[data-act=logback]');
  await wait(150);
  var pending = null;
  var snap = openSnap();
  pending = snap && snap.drafts && snap.drafts.A1 && snap.drafts.A1.A1_1 && snap.drafts.A1.A1_1.pending;
  if (!pending || String(pending.reps) !== '11') throw new Error('返回列表后末组次数丢了 ' + JSON.stringify(pending || (snap && snap.log)));
  click('[data-act=adjust]');
  await wait(80);
  typeInto('[data-act=bw]', '72.4');
  typeInto('[data-act=note]', '肩有点紧');
  await wait(40);
  snap = openSnap();
  if (!snap || snap.bw !== '72.4' || snap.note !== '肩有点紧') throw new Error('调整今天没写入 ' + JSON.stringify({ bw: snap && snap.bw, note: snap && snap.note }));
  return JSON.stringify({ reps: reps.value, bw: snap.bw, note: snap.note, records: records() });
})()`;

var CHECK_ADJUST = `(async function () {
  ${HELPERS}
  await boot();
  var bw = document.querySelector('[data-act=bw]');
  var note = document.querySelector('[data-act=note]');
  if (!bw || bw.value !== '72.4') throw new Error('刷新后体重丢了 ' + (bw && bw.value));
  if (!note || note.value.indexOf('肩有点紧') < 0) throw new Error('刷新后备注丢了 ' + (note && note.value));
  var snap = openSnap();
  var pending = snap && snap.drafts && snap.drafts.A1 && snap.drafts.A1.A1_1 && snap.drafts.A1.A1_1.pending;
  if (!pending || String(pending.reps) !== '11') throw new Error('刷新后已折进草稿的末组次数丢了 ' + JSON.stringify(pending));
  if (document.body.innerText.indexOf('训练完成') >= 0) throw new Error('未提交却进入了训练完成');
  return JSON.stringify({ bw: bw.value, note: note.value, reps: pending.reps, records: records(), ok: true });
})()`;

async function main() {
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-open-' + Date.now(), '--remote-debugging-port=9355', 'about:blank'
  ], { stdio: 'ignore' });
  var ver = null;
  for (var i = 0; i < 40; i++) {
    await sleep(200);
    try { ver = await fetch('http://127.0.0.1:9355/json/version').then(function (r) { return r.json(); }); break; }
    catch (e) {}
  }
  if (!ver) throw new Error('chrome 没有起来');
  var browser = await cdp(ver.webSocketDebuggerUrl);
  var t = await browser.send('Target.createTarget', { url: 'about:blank' });
  var a = await browser.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
  var s = a.result.sessionId;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, s);
  await browser.send('Page.enable', {}, s);
  await browser.send('Runtime.enable', {}, s);
  await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
  await sleep(800);
  async function run(expr) {
    var msg = await browser.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s);
    if (msg.result.exceptionDetails) {
      var ex = msg.result.exceptionDetails;
      throw new Error((ex.exception && ex.exception.description) || ex.text || '页面脚本失败');
    }
    console.log(msg.result.result.value);
    return JSON.parse(msg.result.result.value);
  }
  async function reload() {
    await browser.send('Runtime.evaluate', { expression: 'window.__sevenNav = 1', returnByValue: true }, s);
    await browser.send('Page.reload', { ignoreCache: true }, s);
    for (var n = 0; n < 40; n++) {
      await sleep(200);
      var probe = await browser.send('Runtime.evaluate', {
        expression: 'window.__sevenNav ? "old" : (document.querySelector(".qm-name,.set-screen,.session-sheet") ? "ready" : "loading")',
        returnByValue: true
      }, s);
      var value = probe.result && probe.result.result && probe.result.result.value;
      if (value === 'ready') return;
    }
    throw new Error('刷新后页面没有起来');
  }
  var list = await run(TYPE_LIST);
  if (list.listGate !== '14') throw new Error('list gate');
  await reload();
  var detail = await run(CHECK_LIST_AND_DETAIL);
  if (detail.afterSettings !== '11') throw new Error('settings');
  await reload();
  var back = await run(CHECK_DETAIL_RELOAD);
  if (back.bw !== '72.4') throw new Error('bw');
  await reload();
  var adjust = await run(CHECK_ADJUST);
  browser.close();
  chrome.kill();
  server.close();
  if (!adjust.ok || adjust.records !== 0) throw new Error('草稿被写成了正式记录 ' + JSON.stringify(adjust));
  console.log('open browser ok');
}

main().catch(function (err) { console.error(err && err.stack || err); process.exit(1); });
