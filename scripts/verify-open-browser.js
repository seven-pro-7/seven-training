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
  click('[data-act=menuclose]');
  await wait(80);
  // 1) 单动作页通过步进器改重 -> 返回列表立即同步
  await expandSquat();
  var beforeText = (document.querySelector('.qm-item.is-open .qm-wt') || {}).textContent || '';
  click('[data-act=qmopen]');
  await wait(120);
  click('[data-act=logwedit]');
  await wait(60);
  var wBefore = Number(document.querySelector('[data-act=logw]').value);
  click('[data-act=logstep][data-k=logw][data-d="1"]');
  await wait(80);
  var wStepped = Number(document.querySelector('[data-act=logw]').value);
  if (!(wStepped > wBefore)) throw new Error('步进器加重量没生效：' + wBefore + ' -> ' + wStepped);
  click('[data-act=logback]');
  await wait(120);
  var listAfterStep = (document.querySelector('.qm-item.is-open .qm-wt') || {}).textContent || '';
  if (listAfterStep.indexOf(String(wStepped)) < 0) throw new Error('步进改重返回列表未同步：期望含 ' + wStepped + '，实际 ' + listAfterStep + '（原 ' + beforeText + '）');
  // 2) 单动作页直接输入重量 -> .big-kg 实时更新 -> 返回列表立即同步
  click('[data-act=qmopen]');
  await wait(120);
  click('[data-act=logwedit]');
  await wait(60);
  var typedW = wStepped + 5;
  typeInto('[data-act=logw]', String(typedW));
  await wait(40);
  var liveBig = (document.querySelector('.set-screen .big-kg') || {}).textContent || '';
  if (liveBig !== String(typedW)) throw new Error('直接输入重量时大号重量未同步：' + liveBig);
  click('[data-act=logback]');
  await wait(120);
  var listAfterType = (document.querySelector('.qm-item.is-open .qm-wt') || {}).textContent || '';
  if (listAfterType.indexOf(String(typedW)) < 0) throw new Error('直接输入重量返回列表未同步：期望含 ' + typedW + '，实际 ' + listAfterType);
  return JSON.stringify({ bw: bw.value, note: note.value, reps: pending.reps, wBefore: wBefore, wStepped: wStepped, typedW: typedW, listAfterType: listAfterType, records: records(), ok: true });
})()`;

var CHECK_WEIGHT_RELOAD_AND_CORRECT = `(async function () {
  ${HELPERS}
  await boot();
  var snap = openSnap();
  var typedW = snap && snap.drafts && snap.drafts.A1 && snap.drafts.A1.A1_1 && snap.drafts.A1.A1_1.w;
  if (!(typedW > 0)) throw new Error('刷新后草稿里的重量丢了 ' + JSON.stringify(snap && snap.drafts && snap.drafts.A1 && snap.drafts.A1.A1_1));
  var openLoad = (document.querySelector('.qm-item.is-open .qm-wt') || {}).textContent || '';
  if (openLoad.indexOf(String(typedW)) < 0) throw new Error('刷新后列表重量没保留：期望含 ' + typedW + '，实际 ' + openLoad);
  // 列表点第 1 组图标记组，应采用改后的重量
  var set1 = document.querySelectorAll('.qm-item.is-open [data-act=qmset]')[0];
  set1.click();
  await wait(120);
  snap = openSnap();
  var g0 = snap && snap.drafts && snap.drafts.A1 && snap.drafts.A1.A1_1 && snap.drafts.A1.A1_1.groups && snap.drafts.A1.A1_1.groups[0];
  if (!g0 || Number(g0.weight) !== Number(typedW)) throw new Error('列表记组仍用旧重量：' + JSON.stringify(g0));
  // 进单动作页 -> 更正第 1 组 -> 点 corw 步进器（不能把次数清空成 0）-> 保存 -> 返回列表同步
  click('[data-act=qmopen]');
  await wait(120);
  click('[data-act=logfix][data-i="0"]');
  await wait(80);
  var corRepsBefore = document.querySelector('[data-act=correps]').value;
  click('[data-act=logstep][data-k=corw][data-d="1"]');
  await wait(80);
  var corRepsAfter = document.querySelector('[data-act=correps]').value;
  var corWAfter = Number(document.querySelector('[data-act=corw]').value);
  if (corRepsAfter !== corRepsBefore || Number(corRepsAfter) === 0) throw new Error('更正页点重量步进把次数改坏了：' + corRepsBefore + ' -> ' + corRepsAfter);
  if (!(corWAfter > typedW)) throw new Error('更正页加重量未生效：' + typedW + ' -> ' + corWAfter);
  click('[data-act=logcorrectsave]');
  await wait(100);
  click('[data-act=logback]');
  await wait(120);
  var listAfterCor = (document.querySelector('.qm-item.is-open .qm-wt') || {}).textContent || '';
  if (listAfterCor.indexOf(String(corWAfter)) < 0) throw new Error('更正重量后返回列表未同步：期望含 ' + corWAfter + '，实际 ' + listAfterCor);
  // 切到计划页 -> 槽位改重：直接输入应实时更新主按钮并保存生效
  click('.tb-item[data-tab=plan]');
  await wait(150);
  var slotBtn = document.querySelector('[data-act=openslot]');
  if (slotBtn) {
    slotBtn.click();
    await wait(120);
    var swIn = document.querySelector('[data-act=swin]');
    if (swIn) {
      var targetSw = Number(swIn.value) + 5;
      typeInto('[data-act=swin]', String(targetSw));
      await wait(40);
      var okTxt = (document.querySelector('.slot-ok') || {}).textContent || '';
      if (okTxt.indexOf(String(targetSw)) < 0) throw new Error('计划槽位输入重量未实时更新按钮：' + okTxt);
      click('[data-act=slotsw]');
      await wait(120);
      var swNow = document.querySelector('[data-act=swin]');
      if (!swNow || Number(swNow.value) !== targetSw) throw new Error('计划槽位改重保存失败：' + (swNow && swNow.value));
    }
  }
  return JSON.stringify({ typedW: typedW, corWAfter: corWAfter, listAfterCor: listAfterCor, records: records(), ok: true });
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
  await reload();
  var weightSync = await run(CHECK_WEIGHT_RELOAD_AND_CORRECT);
  browser.close();
  chrome.kill();
  server.close();
  if (!adjust.ok || adjust.records !== 0 || !weightSync.ok || weightSync.records !== 0) throw new Error('草稿被写成了正式记录 ' + JSON.stringify({ adjust: adjust, weightSync: weightSync }));
  console.log('open browser ok');
}

main().catch(function (err) { console.error(err && err.stack || err); process.exit(1); });
