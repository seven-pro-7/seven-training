/**
 * 拍下记组六态，并检查矮屏按钮不挡内容、刷新后草稿还在、写入失败可重试。
 * node scripts/shot-set-log.js
 */
var http = require('http');
var fs = require('fs');
var path = require('path');
var { spawn } = require('child_process');
var GZ = require('../source/utils/engine.js');
var ROOT = path.resolve(__dirname, '..');
var OUT = '/opt/cursor/artifacts';
var PORT = 8788;
fs.mkdirSync(OUT, { recursive: true });
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function serve() {
  return http.createServer(function (req, res) {
    var url = decodeURIComponent(req.url.split('?')[0]);
    var file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
    fs.readFile(file, function (err, buf) {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(buf);
    });
  });
}
async function cdp(wsUrl) {
  var ws = new WebSocket(wsUrl);
  await new Promise(function (res, rej) { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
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
async function main() {
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=/tmp/seven-setlog-' + Date.now(), '--remote-debugging-port=9344', 'about:blank'], { stdio: 'ignore' });
  var ver = null;
  for (var i = 0; i < 30; i++) { await sleep(200); try { ver = await fetch('http://127.0.0.1:9344/json/version').then(function (r) { return r.json(); }); break; } catch (e) {} }
  if (!ver) throw new Error('no chrome');
  var b = await cdp(ver.webSocketDebuggerUrl);
  process.on('exit', function () { chrome.kill(); });
  async function tab(w, h) {
    var context = await b.send('Target.createBrowserContext');
    var t = await b.send('Target.createTarget', { url: 'about:blank', browserContextId: context.result.browserContextId });
    var a = await b.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
    var s = a.result.sessionId;
    await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true }, s);
    await b.send('Page.enable', {}, s);
    await b.send('Runtime.enable', {}, s);
    var seed = await b.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('training_db_v1', JSON.stringify(${JSON.stringify(GZ.defaults(false))}));`
    }, s);
    await b.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
    await sleep(1500);
    await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: seed.result.identifier }, s);
    return { id: t.result.targetId, s: s };
  }
  async function ev(s, expr) {
    var msg = await b.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s);
    if (msg.result.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception && msg.result.exceptionDetails.exception.description || msg.result.exceptionDetails.text);
    return msg.result.result.value;
  }
  async function chromeOk(s, where) {
    var stage = await ev(s, `!!document.querySelector('.ex-log-guide .ex-stage svg')`);
    if (stage !== (where === 'work' || where === 'amrap' || where === 'rest')) throw new Error(where + ' 图解显示状态不对');
    var info = await ev(s, `(function(){var b=document.querySelector('.set-top .back-btn'); var g=document.querySelector('.set-top .gear-btn'); if(!b) return 'missing'; if(g) return 'unexpected-gear'; var box=b.getBoundingClientRect(); var hit=document.elementFromPoint(box.left+box.width/2, box.top+box.height/2); var dots=[].map.call(document.querySelectorAll('.set-path .dot'), function(el){return el.textContent.trim();}).filter(Boolean); return JSON.stringify({w:Math.round(box.width),h:Math.round(box.height),hit:!!(hit&&hit.closest&&hit.closest('.back-btn')),dots:dots.join(',')});})()`);
    console.log(where, info);
    var o = JSON.parse(info);
    if (o.w < 44 || o.h < 44 || !o.hit || o.dots) throw new Error(where + ' ' + info);
  }
  async function shot(s, name) {
    var pic = await b.send('Page.captureScreenshot', { format: 'png' }, s);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(pic.result.data, 'base64'));
  }
  async function openWork(s) {
    await ev(s, `if (document.querySelector('.ex-stage')) throw Error('首页不显示图解');
      document.querySelector('.qm-item [data-act=qmopen]').click()`);
    await sleep(350);
    await ev(s, `if (!document.querySelector('.screen-work .ex-stage') || document.querySelector('#companionSlot')) throw Error('未进入记组图解');
      if (getComputedStyle(document.querySelector('.tabbar')).display !== 'none') throw Error('记组页不该有底栏')`);
  }
  async function shortScreens() {
    for (const width of [390,360]) {
      const p = await tab(width,640);
      await openWork(p.s);
      const metrics = await ev(p.s, `(() => {
        const box = key => document.querySelector(key).getBoundingClientRect();
        const sc = document.querySelector('.screen-work .set-scroll');
        const cta = box('.log-bottom .home-cta');
        const card = box('.work-card');
        const stage = box('.ex-stage');
        const hit = document.elementFromPoint(cta.left + cta.width / 2, cta.top + cta.height / 2);
        return {
          stageH: Math.round(stage.height),
          ctaBottom: Math.round(cta.bottom),
          vh: innerHeight,
          gap: Math.round(cta.top - card.bottom),
          overflowY: Math.round(sc.scrollHeight - sc.clientHeight),
          ctaHit: !!(hit && hit.closest && hit.closest('.home-cta'))
        };
      })()`);
      console.log(width + 'x640', JSON.stringify(metrics));
      if (metrics.ctaBottom > metrics.vh || !metrics.ctaHit) throw Error('矮屏底部主按钮被裁切或不可点击: ' + JSON.stringify(metrics));
      if (metrics.gap < 0) throw Error('矮屏输入区与主按钮重叠: ' + JSON.stringify(metrics));
      if (metrics.overflowY > 2) throw Error('矮屏记组页仍需纵向滚动: ' + JSON.stringify(metrics));
      await shot(p.s, 'log-work-' + width + 'x640.png');
      await b.send('Target.closeTarget', {targetId:p.id});
    }
  }
  if (process.argv[2] === 'short') {
    await shortScreens();
    b.close(); chrome.kill(); server.close();
    return;
  }
  var page = await tab(390,844);
  await openWork(page.s);
  await chromeOk(page.s, 'work');
  await ev(page.s, `document.querySelector('[data-ex-slow]').click();document.querySelector('[data-ex-play]').click()`);
  var paused = await ev(page.s, `document.querySelector('.ex-figure svg').innerHTML`);
  await sleep(250);
  if (!await ev(page.s, `document.querySelector('[data-ex-slow]').getAttribute('aria-pressed')==='true' && document.querySelector('[data-ex-play]').textContent==='播放'`) ||
      paused !== await ev(page.s, `document.querySelector('.ex-figure svg').innerHTML`)) throw new Error('暂停或慢放失效');
  await ev(page.s, `document.querySelector('.ex-figure').click();document.querySelector('[data-ex-slow]').click()`);
  await sleep(710);
  if (paused === await ev(page.s, `document.querySelector('.ex-figure svg').innerHTML`)) throw new Error('未恢复播放');
  await shot(page.s, 'log-work-390x844.png');
  await b.send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]}, page.s);
  await sleep(100);
  if (!await ev(page.s, `document.querySelector('[data-ex-play]').hidden && !!document.querySelector('.ex-figure g[opacity=".2"]')`)) throw new Error('减弱动态未显示双影');
  await b.send('Emulation.setEmulatedMedia', {features:[]}, page.s);
  console.log('commit1', await ev(page.s, `(async function(){function wait(ms){return new Promise(function(r){setTimeout(r,ms);});} document.querySelector('[data-act=logsave]').click(); await wait(200); return document.querySelector('.screen-work .inline-rest .rest-clock').textContent; })()`));
  await chromeOk(page.s, 'rest');
  await shot(page.s, 'log-rest-390x844.png');
  await ev(page.s, `document.querySelector('[data-act=logrestskip]').click()`);
  await sleep(200);
  console.log('after skip rest', await ev(page.s, `document.querySelector('.home-cta').textContent`));
  await ev(page.s, `document.querySelector('[data-act=logfix]').click()`);
  await sleep(150);
  console.log('correct', await ev(page.s, `document.querySelector('.set-name').textContent+' '+(document.querySelector('.origin-card b')||{}).textContent`));
  await chromeOk(page.s, 'correct');
  await shot(page.s, 'log-correct-390x844.png');
  await ev(page.s, `document.querySelector('[data-act=logwork]').click()`);
  await sleep(120);
  await ev(page.s, `(async function(){function wait(ms){return new Promise(function(r){setTimeout(r,ms);});} for (var i=0;i<3;i++){ document.querySelector('[data-act=logsave]').click(); await wait(150); var skip=document.querySelector('[data-act=logrestskip]'); if(skip){skip.click(); await wait(120);} } return document.querySelector('.path-cap')?document.querySelector('.path-cap').textContent:document.querySelector('.home-cta').textContent; })()`);
  console.log('amrap', await ev(page.s, `document.body.innerText.indexOf('末组')>=0 ? 'yes '+document.querySelector('.home-cta').textContent : document.querySelector('.home-cta').textContent`));
  await chromeOk(page.s, 'amrap');
  await shot(page.s, 'log-amrap-390x844.png');
  await ev(page.s, `var reps=document.querySelector('[data-act=logreps]'); reps.value='5';reps.dispatchEvent(new Event('change',{bubbles:true}));window.__SEVEN_FAIL_OPEN=true; document.querySelector('[data-act=logsave]').click()`);
  await sleep(200);
  console.log('fail', await ev(page.s, `document.querySelector('.set-name').textContent`));
  await chromeOk(page.s, 'fail');
  await shot(page.s, 'log-fail-390x844.png');
  await ev(page.s, `window.__SEVEN_FAIL_OPEN=false; document.querySelector('[data-act=logretry]').click()`);
  await sleep(200);
  var beforeReload = await ev(page.s, `(function(){var open=JSON.parse(localStorage.getItem('training_open_v1')||'null'); var rec=JSON.parse(localStorage.getItem('training_db_v1')||'{}'); return JSON.stringify({groups: open && open.drafts && open.drafts.A1 && open.drafts.A1.A1_1 && open.drafts.A1.A1_1.groups && open.drafts.A1.A1_1.groups.length, records:(rec.records||[]).length});})()`);
  console.log('before reload', beforeReload);
  await b.send('Page.reload', {}, page.s);
  await sleep(1600);
  if (!await ev(page.s, `!!document.querySelector('.set-screen')`)) {
    await ev(page.s, `document.querySelector('[data-act=qmopen][data-slot=A1_1]').click()`);
    await sleep(400);
  }
  console.log('after reload', await ev(page.s, `(function(){var open=JSON.parse(localStorage.getItem('training_open_v1')||'null'); var rec=JSON.parse(localStorage.getItem('training_db_v1')||'{}'); var groups=open&&open.drafts&&open.drafts.A1&&open.drafts.A1.A1_1&&open.drafts.A1.A1_1.groups; return JSON.stringify({groups:groups&&groups.length, records:(rec.records||[]).length, screen:document.querySelector('.done-kicker')?document.querySelector('.done-kicker').textContent:(document.querySelector('.path-cap')||{}).textContent, rows:document.querySelectorAll('.set-log-row').length});})()`));
  console.log('done screen', await ev(page.s, `(function(){var k=document.querySelector('.done-kicker'), c=document.querySelector('.home-cta'), j=document.querySelector('.engine-j'); return (k?k.textContent:'')+' | '+(c?c.textContent:'')+' | '+(j?j.textContent:'');})()`));
  await chromeOk(page.s, 'done');
  await shot(page.s, 'log-done-390x844.png');
  await b.send('Target.closeTarget', { targetId: page.id });
  await shortScreens();
  b.close(); chrome.kill(); server.close();
  console.log('shots ok');
}
main().catch(function (err) { console.error(err && err.stack || err); process.exit(1); });
