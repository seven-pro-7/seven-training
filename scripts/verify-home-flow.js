/**
 * 无头浏览器走首页：矮屏滚到底最后一项不被挡住，以及完成、结算、改正、撤销、更换、跳过。
 * 用独立的 Chrome 配置，不读本机训练档案。
 * 运行：node scripts/verify-home-flow.js [--coach-only]
 */
var http = require('http');
var fs = require('fs');
var path = require('path');
var { spawn } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var OUT = '/opt/cursor/artifacts';
var PORT = 8779;
fs.mkdirSync(OUT, { recursive: true });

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

var PAGE = `(async function () {
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function click(sel) {
    var el = document.querySelector(sel);
    if (!el) throw new Error('找不到 ' + sel);
    el.click();
  }
  function records() {
    var raw = localStorage.getItem('training_db_v1');
    var db = raw ? JSON.parse(raw) : { records: [] };
    return db.records || [];
  }
  function text(sel) {
    var el = document.querySelector(sel);
    return el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
  }
  for (var boot = 0; boot < 30 && !document.querySelector('.qm-name'); boot++) await wait(200);
  if (!document.querySelector('.qm-name')) throw new Error('首页没出来 ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 160));
  var report = { steps: [] };
  function note(name, extra) { report.steps.push(Object.assign({ name: name }, extra || {})); }
  window.confirm = function (msg) { window.__confirms = (window.__confirms || 0) + 1; window.__lastConfirm = String(msg || ''); return true; };
  function itemOf(name) {
    return [].filter.call(document.querySelectorAll('.qm-item'), function (el) { return el.textContent.indexOf(name) >= 0; })[0];
  }
  async function openDetail(name) {
    var item = itemOf(name);
    if (!item) throw new Error('找不到 ' + name);
    var row = item.querySelector('.qm-row');
    if (row) { row.click(); await wait(60); }
    var head = document.querySelector('.qm-item.is-open [data-act=qmopen]');
    if (!head) throw new Error(name + ' 没有进入记录的区域');
    head.click();
    await wait(80);
  }
  async function openMore() {
    if (!document.querySelector('.action-sheet')) {
      click('[data-act=logmore]');
      await wait(70);
    }
  }

  var body = document.getElementById('body');
  var scroller = document.querySelector('.home-scroll') || body;
  scroller.scrollTop = scroller.scrollHeight;
  await wait(60);
  var rows = document.querySelectorAll('.qm-item');
  var last = rows[rows.length - 1].getBoundingClientRect();
  var dock = document.querySelector('.tabbar').getBoundingClientRect();
  var cue = document.querySelector('.guide-title').getBoundingClientRect();
  var block = document.querySelector('.training-block').getBoundingClientRect();
  var midX = last.left + Math.min(120, last.width / 2);
  var midY = Math.max(last.top + 12, Math.min(last.bottom - 12, dock.top - 12));
  var hit = document.elementFromPoint(midX, midY);
  report.layout = {
    vw: window.innerWidth, vh: window.innerHeight,
    lastBottom: Math.round(last.bottom),
    gap: Math.round(dock.top - last.bottom),
    dockTop: Math.round(dock.top),
    cueGap: Math.round(block.top - cue.bottom),
    hit: hit ? (hit.closest('.qm-row') ? 'row' : hit.closest('.tabbar') ? 'tab' : (hit.className || hit.tagName)) : 'none',
    names: [].map.call(rows, function (el) { return el.querySelector('.qm-name').childNodes[0].textContent.trim(); })
  };
  if (report.layout.cueGap < 32) throw new Error('伙伴和训练模块间隙只有 ' + report.layout.cueGap + 'px');
  if (last.bottom > dock.top - 8) throw new Error('最后一项伸进了底栏');
  if (report.layout.hit === 'tab') throw new Error('最后一项的点击落在底栏上');

  var beforeRec = records().length;
  rows[rows.length - 1].querySelector('.qm-row').click();
  await wait(120);
  if (document.querySelector('.set-screen')) throw new Error('点收起行直接打开了详情');
  if (!document.querySelector('.qm-item.is-open')) throw new Error('点收起行没有展开');
  if (records().length !== beforeRec) throw new Error('点最后一项写入了训练记录');
  click('[data-act=qmopen]');
  await wait(120);
  if (!document.querySelector('.set-screen')) throw new Error('展开头部没有进入记组');
  if (document.querySelector('#companionSlot')) throw new Error('记组页出现了伙伴');
  var tab = document.querySelector('.tabbar');
  if (tab && getComputedStyle(tab).display !== 'none') throw new Error('记组页还有底栏');
  click('[data-act=logback]');
  await wait(80);
  if (document.querySelector('.set-screen')) throw new Error('返回后还在记组页');
  if (!document.querySelector('.qm-item.is-open')) throw new Error('返回后没有回到展开的动作');
  report.afterRow = { records: records().length };
  note('reach', report.afterRow);

  if (document.querySelector('[data-act=adjust]') || document.querySelector('.session-sheet') || document.body.innerText.indexOf('调整今天') >= 0) {
    throw new Error('今天页不应再保留调整今天入口');
  }

  var squatItem = itemOf('杠铃深蹲');
  if (!squatItem) throw new Error('没有深蹲：' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 220));
  if (!squatItem.querySelector('.qm-row')) squatItem.querySelector('[data-act=qmcollapse]').click();
  await wait(40);
  squatItem = itemOf('杠铃深蹲');
  var closedHeight = squatItem.querySelector('.qm-row-content').getBoundingClientRect().height;
  squatItem.querySelector('.qm-row').click();
  await wait(80);
  if (document.querySelector('[data-act=qmall]')) throw new Error('AMRAP 列表出现了全部完成');
  var setBtns = document.querySelectorAll('.qm-item.is-open [data-act=qmset]');
  if (setBtns.length < 5) throw new Error('深蹲组点只有 ' + setBtns.length);
  var box0 = setBtns[0].getBoundingClientRect();
  if (box0.width < 44 || box0.height < 44) throw new Error('组点热区 ' + Math.round(box0.width) + '×' + Math.round(box0.height));
  var node = setBtns[0].querySelector('.qm-node').getBoundingClientRect();
  if (node.width > 36 || node.height > 36) throw new Error('组点视觉圆 ' + Math.round(node.width));
  var fold = document.querySelector('.qm-fold').getBoundingClientRect();
  var head = document.querySelector('.qm-head-content').getBoundingClientRect();
  if (head.height < 60 || Math.abs(head.height - closedHeight) > 1)
    throw new Error('展开前后头部内容区高度不一致 ' + closedHeight + ' → ' + head.height);
  var gapHit = document.elementFromPoint((fold.right + head.left) / 2, fold.top + fold.height / 2);
  if (gapHit && (gapHit.closest('[data-act=qmopen]') || gapHit.closest('[data-act=qmcollapse]'))) throw new Error('收起和进入详情共用了命中区');
  var label = document.querySelector('.qm-stage-label').getBoundingClientRect();
  var labelHit = document.elementFromPoint(label.left + 10, label.top + label.height / 2);
  if (labelHit && (labelHit.closest('[data-act=qmopen]') || labelHit.closest('[data-act=qmset]'))) throw new Error('目标文字会导航或记组');
  setBtns[0].click();
  await wait(100);
  if (document.querySelector('.set-screen') || document.querySelector('.rest-clock')) throw new Error('列表记完非末组跳进了全屏休息');
  if (!document.querySelector('.qm-set.done')) throw new Error('写入成功后没有点亮');
  if (!document.querySelector('[data-act=qmrest]')) throw new Error('列表没有休息提示');
  var lit = document.querySelectorAll('.qm-set.done').length;
  var setCue = text('.guide-title');
  document.querySelector('.qm-set.done').click();
  await wait(250);
  if (document.querySelectorAll('.qm-set.done').length !== lit - 1 || document.querySelector('[data-act=qmrest]'))
    throw new Error('取消点亮未撤销记组或休息计时');
  document.querySelector('.qm-item.is-open [data-act=qmset]').click();
  await wait(150);
  if (document.querySelectorAll('.qm-set.done').length !== lit || text('.guide-title') !== setCue)
    throw new Error('恢复同一组未复用提示');
  document.querySelectorAll('.qm-item.is-open [data-act=qmset]')[4].click();
  await wait(60);
  var actual = document.querySelector('[data-act=qreps]');
  if (!actual) throw new Error('点末组没有出现实际次数');
  if (actual.value !== '') throw new Error('末组预填了目标：' + actual.value);
  if (actual.getAttribute('placeholder') && /\\d/.test(actual.getAttribute('placeholder'))) throw new Error('占位写成了目标次数');
  var confirmBtn = document.querySelector('[data-act=qmconfirm]');
  if (!confirmBtn || !confirmBtn.disabled) throw new Error('空的末组可以确认');
  click('[data-act=qmcancel]');
  await wait(40);
  if (document.querySelectorAll('.qm-set.done').length !== 1) throw new Error('取消末组仍写入了');
  click('[data-act=qmopen]');
  await wait(80);
  var fixesNow = document.querySelectorAll('[data-act=logfix]');
  if (!fixesNow.length) throw new Error('详情里看不到刚记下的组');
  fixesNow[fixesNow.length - 1].click();
  await wait(50);
  if (!document.querySelector('[data-act=logundo]')) throw new Error('最新一组的更正里没有撤销');
  click('[data-act=logundo]');
  await wait(80);
  if (document.querySelector('[data-act=logfix]')) throw new Error('撤销后组还在');
  if (!document.querySelector('[data-act=logsave]')) throw new Error('深蹲没有记下按钮：' + text('.home-cta'));
  function assertBack(where) {
    var b = document.querySelector('.set-top .back-btn');
    if (!b) throw new Error(where + '没有返回按钮');
    var box = b.getBoundingClientRect();
    var gear = document.querySelector('.set-top .gear-btn').getBoundingClientRect();
    if (box.width < 44 || box.height < 44) throw new Error(where + '返回按钮只有 ' + Math.round(box.width) + '×' + Math.round(box.height));
    if (box.right > gear.left - 4) throw new Error(where + '返回按钮和设置叠在一起');
    var hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!hit || !hit.closest('.back-btn')) throw new Error(where + '返回按钮点不到');
  }
  assertBack('记组');
  var inside = [].map.call(document.querySelectorAll('.set-path .dot'), function (el) { return el.textContent.trim(); }).filter(Boolean);
  if (inside.length) throw new Error('圆点里还有数字：' + inside.join(','));
  var labs = [].map.call(document.querySelectorAll('.set-path .lab'), function (el) { return el.textContent.trim(); });
  if (labs.join(',') !== '1,2,3,4,5+') throw new Error('组次标签是 ' + labs.join(','));
  var reps = document.querySelector('[data-act=logreps]');
  reps.value = '7';
  reps.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(40);
  window.__SEVEN_FAIL_OPEN = true;
  click('[data-act=logsave]');
  await wait(80);
  if (!document.querySelector('.screen-fail')) throw new Error('本机写入失败没有留在失败页');
  if (document.querySelector('.rest-clock')) throw new Error('写入失败却开始了休息');
  if (document.querySelector('.sp.done')) throw new Error('写入失败却标成已记');
  assertBack('失败');
  click('.set-top .back-btn');
  await wait(80);
  if (document.querySelector('.set-screen')) throw new Error('失败后返回没有回到今日列表');
  if (records().length !== beforeRec) throw new Error('失败后返回写入了训练记录');
  await openDetail('杠铃深蹲');
  if (document.querySelector('[data-act=logreps]').value !== '7') throw new Error('返回后待记次数丢了：' + document.querySelector('[data-act=logreps]').value);
  if (document.querySelector('.sp.done')) throw new Error('返回后这一组被标成已记');
  window.__SEVEN_FAIL_OPEN = false;
  document.querySelector('[data-act=logreps]').value = '3';
  document.querySelector('[data-act=logreps]').dispatchEvent(new Event('input', { bubbles: true }));
  await wait(40);
  click('[data-act=logsave]');
  await wait(100);
  if (!document.querySelector('.rest-clock')) throw new Error('重试成功后没有休息');
  function hitAct(sel) {
    var el = document.querySelector(sel);
    if (!el) throw new Error('找不到 ' + sel);
    var b = el.getBoundingClientRect();
    if (b.width < 44 || b.height < 44) throw new Error(sel + ' 热区只有 ' + Math.round(b.width) + '×' + Math.round(b.height));
    var hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!hit || !hit.closest(sel)) throw new Error(sel + ' 点不到');
  }
  hitAct('[data-act=logrestskip]');
  hitAct('[data-act=logundo]');
  click('.set-top .back-btn');
  await wait(80);
  if (document.querySelector('.rest-clock')) throw new Error('返回后还停在休息');
  if (!document.querySelector('.set-screen')) throw new Error('休息页返回离开了详情');
  if (!document.querySelector('[data-act=logfix]')) throw new Error('返回后不能更正刚记下的组');
  click('[data-act=logfix]');
  await wait(50);
  if (!document.querySelector('[data-act=logundo]')) throw new Error('刚记下的一组不能撤销');
  click('[data-act=logundo]');
  await wait(80);
  if (document.querySelector('.rest-clock')) throw new Error('撤销最近一组后休息还在');
  if (document.querySelector('[data-act=logfix]')) throw new Error('撤销后组还在');
  click('[data-act=logsave]');
  await wait(80);
  click('[data-act=logrestskip]');
  await wait(80);
  window.__confirms = 0;
  window.confirm = function () { window.__confirms += 1; return false; };
  await openMore();
  click('[data-act=openswap]');
  await wait(100);
  var squatPick = [].filter.call(document.querySelectorAll('[data-act=swappick]'), function (el) { return el.textContent.indexOf('杠铃深蹲') < 0; })[0];
  if (!squatPick) throw new Error('深蹲没有可更换的动作');
  squatPick.click();
  await wait(60);
  click('[data-act=swapok]');
  await wait(80);
  if (!window.__confirms) throw new Error('已有组时更换没有确认');
  if ((text('.set-name') || text('.sub-kicker')).indexOf('杠铃深蹲') < 0) throw new Error('拒绝更换后动作变了：' + (text('.set-name') || text('.sub-kicker')));
  window.confirm = function () { window.__confirms += 1; return true; };
  click('[data-act=swapok]');
  await wait(120);
  if (text('.set-name').indexOf('杠铃深蹲') >= 0) throw new Error('确认更换后还是深蹲');
  if (document.querySelector('[data-act=logfix]')) throw new Error('新动作带上了深蹲的组');
  await openMore();
  click('[data-act=openswap]');
  await wait(100);
  var backSquat = [].filter.call(document.querySelectorAll('[data-act=swappick]'), function (el) { return el.textContent.indexOf('杠铃深蹲') >= 0; })[0];
  if (!backSquat) throw new Error('列表里换不回深蹲');
  backSquat.click();
  await wait(60);
  click('[data-act=swapok]');
  await wait(120);
  if (text('.set-name').indexOf('杠铃深蹲') < 0) throw new Error('换回后不是深蹲：' + text('.set-name'));
  if (!document.querySelector('[data-act=logfix]')) throw new Error('换回后原来的组没了');
  await openMore();
  if (text('.action-sheet').indexOf('恢复') >= 0 && text('.action-sheet').indexOf('跳过本动作') < 0) throw new Error('还没跳过就显示恢复');
  click('[data-act=skip]');
  await wait(100);
  if (document.querySelector('.set-screen')) throw new Error('跳过后还停在记组页');
  report.skipped = text('.qm-item.is-skip .qm-meta');
  if (report.skipped.indexOf('已跳过') < 0) throw new Error('跳过没有标成已跳过：' + report.skipped);
  var skippedRow = document.querySelector('.qm-item.is-skip .qm-row');
  if (skippedRow) { skippedRow.click(); await wait(50); }
  click('[data-act=qmopen]');
  await wait(50);
  await openMore();
  if (text('.action-sheet').indexOf('恢复') < 0) throw new Error('跳过没有切到恢复：' + text('.action-sheet'));
  click('[data-act=skip]');
  await wait(80);
  report.restored = text('.qm-item .qm-meta');
  if (document.querySelector('.qm-item.is-skip')) throw new Error('恢复后仍是跳过');
  note('skip', { skipped: report.skipped, restored: report.restored });

  await openDetail('罗马尼亚硬拉');
  await openMore();
  click('[data-act=openswap]');
  await wait(120);
  var pick = [].filter.call(document.querySelectorAll('[data-act=swappick]'), function (el) { return !el.querySelector('.lib-cur'); })[0];
  if (!pick) throw new Error('更换列表里没有其他动作');
  var pickedName = pick.querySelector('.lib-n').childNodes[0].textContent.trim();
  pick.click();
  await wait(80);
  click('[data-act=swapok]');
  await wait(120);
  if (document.querySelector('.set-screen')) { click('[data-act=logback]'); await wait(80); }
  report.swapped = [].map.call(document.querySelectorAll('.qm-name'), function (el) { return el.childNodes[0].textContent.trim(); });
  report.pickedName = pickedName;
  if (report.swapped.indexOf(pickedName) < 0) throw new Error('本次更换没有出现 ' + pickedName + '：' + report.swapped.join(','));
  if (report.swapped.indexOf('罗马尼亚硬拉') >= 0) throw new Error('更换后原动作还在列表里');
  note('swap', { names: report.swapped });
  await openDetail('杠铃深蹲');
  var undoRows = document.querySelectorAll('[data-act=logfix]');
  if (!undoRows.length) throw new Error('恢复后没有可更正的组');
  undoRows[undoRows.length - 1].click();
  await wait(60);
  if (!document.querySelector('[data-act=logundo]')) throw new Error('最新一组不能撤销');
  click('[data-act=logundo]');
  await wait(80);
  click('[data-act=logback]');
  await wait(80);
  report.undot = document.querySelector('.qm-mini') ? 'pips' : '';
  if (report.undot) throw new Error('撤销组次后仍显示进度点');
  note('undo-set', { undot: report.undot || '0' });

  async function finishOpen(armFail) {
    for (var i = 0; i < 8; i++) {
      if (document.querySelector('.done-kicker')) return 'done';
      if (document.querySelector('.finish-celebrate, .finish-screen')) return 'finish';
      if (!document.querySelector('.set-screen') && document.body.innerText.indexOf('还没记到本机') >= 0) return 'fail';
      var save = document.querySelector('[data-act=logsave]');
      if (!save) throw new Error('没有记下按钮，当前 ' + text('.set-name') + ' / ' + text('.home-cta') + ' / ' + text('.finish-title'));
      var repsNow = document.querySelector('[data-act=logreps]');
      var cap = text('.path-cap');
      var parts = cap.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)/);
      var lastSet = !!(parts && parts[1] === parts[2]);
      if (repsNow && lastSet && save.disabled) {
        if (String(repsNow.value).trim() !== '') throw new Error('末组预填了目标：' + repsNow.value);
        repsNow.value = '8';
        repsNow.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(30);
        save = document.querySelector('[data-act=logsave]');
        if (!save || save.disabled) throw new Error('填了实际次数仍然不能记下');
      }
      if (armFail && lastSet) window.__SEVEN_FAIL_DB = true;
      var beforeClick = document.querySelector('.close-confirm');
      save.click();
      await wait(80);
      if (armFail && lastSet && document.querySelector('.close-confirm')) throw new Error('主按钮记下末组又弹了收口确认');
      if (!armFail && beforeClick) throw new Error('确认层在主按钮之前就出现了');
      if (document.querySelector('.finish-celebrate, .finish-screen')) return 'finish';
      if (!document.querySelector('.set-screen') && document.body.innerText.indexOf('还没记到本机') >= 0) return 'fail';
      var skipRest = document.querySelector('[data-act=logrestskip]');
      if (skipRest) { skipRest.click(); await wait(40); }
    }
    if (document.querySelector('.done-kicker')) return 'done';
    throw new Error('动作没有记完：' + text('.set-name') + ' ' + text('.path-cap'));
  }
  var totalItems = document.querySelectorAll('.qm-item').length;
  var finished = 0;
  var outcome = '';
  var spins = 0;
  while (finished < totalItems) {
    spins += 1;
    if (spins > 12) throw new Error('记组循环停住了 ' + finished + '/' + totalItems + ' ' + text('.set-name') + ' ' + text('.path-cap') + ' ' + text('.home-cta'));
    if (!document.querySelector('.set-screen')) {
      var nextRow = document.querySelector('.qm-row');
      if (!nextRow) throw new Error('没有可以继续记的动作');
      nextRow.click();
      await wait(50);
      click('[data-act=qmopen]');
      await wait(50);
    }
    outcome = await finishOpen(finished === totalItems - 1);
    if (outcome === 'fail' || outcome === 'finish') break;
    if (!window.__checkedCorrect && document.querySelector('.done-kicker')) {
      window.__checkedCorrect = true;
      var fix0 = document.querySelector('[data-act=logfix]');
      if (!fix0) throw new Error('记完后没有更正');
      fix0.click();
      await wait(40);
      if (document.querySelector('[data-act=logundo]')) throw new Error('更正第一组不该撤销后面的组');
      document.querySelector('[data-act=correps]').value = '4';
      document.querySelector('[data-act=correps]').dispatchEvent(new Event('input', { bubbles: true }));
      await wait(30);
      click('[data-act=logcorrectsave]');
      await wait(60);
      if (!document.querySelector('.done-kicker')) throw new Error('更正记完的动作后不能再看到本动作已记下');
      if (document.querySelector('[data-act=logsave]')) throw new Error('更正后又能记下新的一组');
    }
    finished += 1;
    var nextEx = document.querySelector('[data-act=lognext]');
    if (nextEx) { nextEx.click(); await wait(50); }
    else if (document.querySelector('[data-act=logback]')) { click('[data-act=logback]'); await wait(50); }
  }
  if (outcome !== 'fail') throw new Error('最后一记没有走到保存失败：' + outcome);
  if (records().length !== beforeRec) throw new Error('整次保存失败却多了记录');
  if (document.querySelector('.finish-screen, .finish-celebrate')) throw new Error('保存失败进了完成页');
  if (document.body.innerText.indexOf('这次训练还没记到本机。可以再试一次。') < 0) throw new Error('失败文案不对：' + document.body.innerText.slice(0, 400));
  if (text('.home-cta') !== '完成训练') throw new Error('失败后按钮变成了 ' + text('.home-cta'));
  if (document.querySelector('.set-screen')) throw new Error('完成训练出现在详情里');
  if (['happy', 'surprise'].includes(window.CompanionView.machine.snapshot().state)) throw new Error('保存失败播了庆祝');
  window.__SEVEN_FAIL_DB = false;
  var happyBefore = window.CompanionView.machine.snapshot().state;
  click('.home-cta');
  await wait(250);
  var savedDb = GZ.normalize(JSON.parse(localStorage.getItem('training_db_v1')));
  var savedRec = savedDb.records[savedDb.records.length - 1];
  var highlights = GZRecap.buildSessionRecap(savedDb, savedRec.id).highlights;
  var expectedMood = highlights.newBadges.length || highlights.prs.length ? 'surprise' : 'happy';
  if (window.CompanionView.machine.snapshot().state !== expectedMood) throw new Error('首次保存庆祝不匹配 ' + expectedMood);
  if (!document.querySelector('#companionSlot[data-comp-mood=' + expectedMood + ']') || !text('.celebrate-headline')) throw new Error('庆祝期间没有对应的伙伴提示');
  if (document.querySelector('.finish-title')) throw new Error('庆祝还没结束就进了落地页');
  for (var k = 0; k < 40 && !document.querySelector('.finish-title'); k++) await wait(100);
  await wait(550); // 过场结束后容量数字还会滚动 480ms。
  report.settlement = {
    title: text('.finish-title'),
    companion: window.CompanionView.machine.snapshot().state,
    before: happyBefore,
    records: records().length,
    slot: !!document.querySelector('#companionSlot')
  };
  if (report.settlement.title !== '训练完成') throw new Error('结算标题是 ' + report.settlement.title);
  if (report.settlement.slot) throw new Error('落地页还有伙伴');
  if (report.settlement.records < 1) throw new Error('保存后没有记录');
  var savedSession = GZ.sessionResult(savedDb, savedRec.id);
  var shownVol = text('.finish-vol').replace(/,/g, '').replace(/kg/g, '').trim();
  if (String(Math.round(savedSession.volume)) !== shownVol) throw new Error('容量不是引擎的 ' + savedSession.volume + ' 而是 ' + shownVol);
  var saved = records()[records().length - 1];
  report.savedV = saved.entries.A1_1 && saved.entries.A1_1.v;
  note('save', report.settlement);

  click('[data-act=closeResult]');
  await wait(100);
  if (text('.lk-t').indexOf('已完成') < 0) throw new Error('回到 A1 没有完成卡：' + text('.lk-t'));
  var beforeEdit = localStorage.getItem(CompanionCoach.STORAGE_KEY);
  click('[data-act=editLocked]');
  await wait(100);
  var edit = document.querySelector('.record-edit-page [data-act=edamrap][data-slot=A1_1]');
  if (!edit) throw new Error('修改这次没有次数输入');
  if (String(report.savedV) !== edit.value) throw new Error('历史编辑未回填已保存的实际次数');
  edit.value = '4';
  edit.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(40);
  click('[data-act=editsave]');
  await wait(150);
  var corrected = records().filter(function (r) { return r.day === 'A1'; }).pop();
  report.correctedV = corrected.entries.A1_1.v;
  if (String(report.correctedV) !== '4') throw new Error('改正没有落成 4，而是 ' + report.correctedV);
  if (document.querySelector('.finish-title')) throw new Error('改正保存进了完成页：' + text('.finish-title'));
  if (['happy', 'surprise'].includes(window.CompanionView.machine.snapshot().state)) throw new Error('改正保存播了庆祝');
  if (document.body.innerText.indexOf('已保存') < 0) throw new Error('改正保存没有安静反馈');
  note('correct', { v: report.correctedV });

  await wait(80);
  click('[data-act=editLocked]');
  await wait(80);
  click('[data-act=edstep][data-slot=A1_1][data-d="1"]');
  await wait(80);
  click('[data-act=editcancel]');
  await wait(80);
  if (localStorage.getItem(CompanionCoach.STORAGE_KEY) !== beforeEdit) throw new Error('编辑历史消耗了训练伙伴提示');
  var still = records().filter(function (r) { return r.day === 'A1'; }).pop();
  report.afterCancel = still.entries.A1_1.v;
  if (String(report.afterCancel) !== '4') throw new Error('取消编辑改写了已保存的记录：' + report.afterCancel);
  note('cancel-edit', { v: report.afterCancel });
  report.ok = true;
  return JSON.stringify(report);
})()`;

async function main() {
  var server = serve();
  await new Promise(function (r) { server.listen(PORT, '127.0.0.1', r); });
  var chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--user-data-dir=/tmp/seven-flow-' + Date.now(), '--remote-debugging-port=9333', 'about:blank'
  ], { stdio: 'ignore' });
  process.once('exit', function () { if (!chrome.killed) chrome.kill(); });
  var list = null;
  for (var i = 0; i < 30; i++) {
    await sleep(200);
    try { list = await fetch('http://127.0.0.1:9333/json/version').then(function (r) { return r.json(); }); break; }
    catch (e) {}
  }
  if (!list) throw new Error('chrome 没有起来');
  var browser = await cdp(list.webSocketDebuggerUrl);

  async function openAt(w, h, browserContextId) {
    var t = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: browserContextId });
    var a = await browser.send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
    var s = a.result.sessionId;
    await browser.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true }, s);
    await browser.send('Page.enable', {}, s);
    await browser.send('Runtime.enable', {}, s);
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' }, s);
    await sleep(2800);
    return { id: t.result.targetId, s: s };
  }
  async function shot(session, name) {
    var pic = await browser.send('Page.captureScreenshot', { format: 'png' }, session);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(pic.result.data, 'base64'));
  }
  async function run(session, expression) {
    var msg = await browser.send('Runtime.evaluate', { expression: expression, awaitPromise: true, returnByValue: true }, session);
    if (msg.result.exceptionDetails) {
      var ex = msg.result.exceptionDetails;
      throw new Error((ex.exception && ex.exception.description) || ex.text || '页面脚本失败');
    }
    return msg.result.result.value;
  }

  // 单独的浏览器档案：推举徽章进度 95%，今天 A2 主项是卧推。
  var context = (await browser.send('Target.createBrowserContext')).result.browserContextId;
  var coach = await openAt(320, 568, context);
  await run(coach.s, `(() => {
    var db = GZ.defaults(false);
    db.params.oneRM.bench = 98;
    db.records = ['A1', 'B1'].map((day, i) => ({
      id: 'fixture-' + i, day, createdAt: i + 1,
      date: new Date(Date.now() - (3 - i) * 86400000).toISOString().slice(0, 10),
      entries: { [day + '_1']: { v: 5, w: 47.5 } }
    }));
    db = GZ.normalize(db);
    var goal = GZShare.badgeState(db).nextGoals[0];
    if (goal.id !== 'lift-ohp-50' || goal.pct !== 0.95) throw new Error('徽章前置条件错误');
    localStorage.setItem('training_db_v1', JSON.stringify(db));
  })()`);
  await browser.send('Page.reload', { ignoreCache: true }, coach.s);
  await sleep(2800);
  console.log(await run(coach.s, `(async () => {
    var title = () => document.querySelector('.guide-title').textContent;
    var opening = title();
    if (!opening.includes('平板卧推 75 kg，首组 3 次') || document.documentElement.scrollWidth > innerWidth)
      throw new Error('窄屏 A2 开场错误：' + opening);
    var row = document.querySelector('.qm-item[data-slot="A2_1"] .qm-row');
    if (row) { row.click(); await new Promise(r => setTimeout(r, 300)); }
    document.querySelector('.qm-item[data-slot="A2_1"] .qm-set').click();
    await new Promise(r => setTimeout(r, 300));
    var slot = document.querySelector('#companionSlot');
    var now = Date.now;
    function returnAfter(ms) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      Date.now = () => now() + ms;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    }
    var before = title();
    const events = () => JSON.parse(localStorage.getItem(CompanionCoach.STORAGE_KEY)).days.at(-1).events.length;
    var logged = events();
    returnAfter(5000);
    if (title() !== before || events() !== logged) throw new Error('短暂离开不应换句');
    returnAfter(30000);
    var current = title();
    var vars = { lift: '平板卧推', nextSet: 2, done: 1, sets: 5, leftSets: 4, target: '3 次' };
    if (!document.querySelector('.qm-rest time') || slot !== document.querySelector('#companionSlot') ||
        !CompanionCoach.POOLS.restReturn.some(t => current === t.text.replace(/\\{(\\w+)\\}/g, (_, k) => vars[k])))
      throw new Error('列表休息切回错误：' + current);
    if (events() !== logged + 1) throw new Error('切回只应记录一次可见提示');
    returnAfter(65000);
    if (title() !== current || events() !== logged + 1) throw new Error('同阶段切回应复用提示');
    sessionStorage.setItem('test-return', current);
    Date.now = now;
    return 'A2: ' + opening + ' / ' + current;
  })()`));
  await browser.send('Page.reload', { ignoreCache: true }, coach.s);
  await sleep(1800);
  console.log(await run(coach.s, `(async () => {
    const title = () => document.querySelector('.guide-title').textContent;
    if (title() !== sessionStorage.getItem('test-return')) throw new Error('刷新丢失切回状态：' + title());
    const now = Date.now;
    const events = () => JSON.parse(localStorage.getItem(CompanionCoach.STORAGE_KEY)).days.at(-1).events.length;
    const before = events();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = () => now() + 600000;
    await new Promise(r => setTimeout(r, 550));
    if (events() !== before) throw new Error('后台倒计时消耗提示');
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = now;
    if (events() !== before + 1 || document.querySelector('.qm-rest time') ||
        title() === sessionStorage.getItem('test-return')) throw new Error('计时到期后切回错误：' + title());
    return '到时切回：' + title();
  })()`));
  await browser.send('Target.disposeBrowserContext', { browserContextId: context });
  if (process.argv.includes('--coach-only')) {
    browser.close();
    chrome.kill();
    server.close();
    return;
  }

  var narrow = [['390x640', 390, 640], ['360x640', 360, 640]];
  for (var n = 0; n < narrow.length; n++) {
    var tab = await openAt(narrow[n][1], narrow[n][2]);
    var layout = await run(tab.s, `(async function(){function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}for(var i=0;i<20&&!document.querySelector('.qm-item');i++)await wait(200);var scroller=document.querySelector('.home-scroll')||document.getElementById('body');scroller.scrollTop=scroller.scrollHeight;var rows=document.querySelectorAll('.qm-item');if(!rows.length)throw new Error('没有训练项 '+document.body.innerText.slice(0,120));var last=rows[rows.length-1].getBoundingClientRect();var dock=document.querySelector('.tabbar').getBoundingClientRect();var cue=document.querySelector('.guide-title').getBoundingClientRect();var block=document.querySelector('.training-block').getBoundingClientRect();var hit=document.elementFromPoint(last.left+40,Math.min(last.bottom-8,dock.top-12));return JSON.stringify({gap:Math.round(dock.top-last.bottom),cueGap:Math.round(block.top-cue.bottom),last:Math.round(last.bottom),dock:Math.round(dock.top),hit:hit&&hit.closest('.tabbar')?'tab':hit&&hit.closest('.qm-row')?'row':'other'});})()`);
    var info = JSON.parse(layout);
    console.log(narrow[n][0], 'gap', info.gap, 'cue', info.cueGap, 'hit', info.hit);
    if (info.gap < 8 || info.hit === 'tab' || info.cueGap < 32) throw new Error(narrow[n][0] + ' 仍被挡住 ' + layout);
    await shot(tab.s, 'home-scrolled-' + narrow[n][0] + '.png');
    await browser.send('Target.closeTarget', { targetId: tab.id });
  }

  async function resetTab(tab) {
    var added = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: "try{indexedDB.deleteDatabase('seven-training');var raw=localStorage.getItem('training_db_v1');if(raw){var db=JSON.parse(raw);db.records=[];db.tomb={};db.cfgAt=Date.now()+86400000*30;localStorage.setItem('training_db_v1',JSON.stringify(db));}localStorage.setItem('training_open_v1',JSON.stringify({v:1,savedAt:Date.now()+86400000*30,day:'A1',drafts:{}}));}catch(e){}"
    }, tab.s);
    await browser.send('Page.reload', { ignoreCache: true }, tab.s);
    await sleep(2800);
    var ident = added && added.result && added.result.identifier;
    if (ident) await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: ident }, tab.s);
  }
  var flow = await openAt(390, 844);
  await resetTab(flow);
  var raw = await run(flow.s, PAGE);
  console.log(raw);
  await shot(flow.s, 'home-after-save.png');
  var report = JSON.parse(raw);
  if (!report.ok) throw new Error('流程没有完成');
  fs.writeFileSync(path.join(OUT, 'home-flow.json'), JSON.stringify(report, null, 2));
  await browser.send('Target.closeTarget', { targetId: flow.id });

  // 组点流程从全新档案开始，避免上一场保存和编辑的 IndexedDB 记录回填。
  var iconContext = (await browser.send('Target.createBrowserContext')).result.browserContextId;
  var icon = await openAt(390, 844, iconContext);
  var iconRaw = await run(icon.s, `(async function () {
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function click(sel) { var el = document.querySelector(sel); if (!el) throw new Error('找不到 ' + sel); el.click(); }
    function text(sel) { var el = document.querySelector(sel); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : ''; }
    function itemOf(name) { return [].filter.call(document.querySelectorAll('.qm-item'), function (el) { return el.textContent.indexOf(name) >= 0; })[0]; }
    async function openDetail(name) {
      var item = itemOf(name);
      if (!item) throw new Error('找不到 ' + name + ' / ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 180));
      var row = item.querySelector('.qm-row');
      if (row) { row.click(); await wait(60); }
      click('.qm-item.is-open [data-act=qmopen]');
      await wait(80);
    }
    async function skipName(name) {
      await openDetail(name);
      if (!document.querySelector('.action-sheet')) { click('[data-act=logmore]'); await wait(60); }
      click('.action-sheet [data-act=skip]');
      await wait(80);
      if (!itemOf(name)?.classList.contains('is-skip')) throw new Error(name + ' 没有跳过：' + document.body.innerText.slice(0, 300));
    }
    for (var boot = 0; boot < 25 && !document.querySelector('.qm-name'); boot++) await wait(200);
    await openDetail('杠铃深蹲');
    var name = document.querySelector('.set-name').getBoundingClientRect();
    var sps = document.querySelectorAll('.set-path .sp');
    if (sps.length < 5) throw new Error('组点只有 ' + sps.length);
    var a = sps[0].getBoundingClientRect();
    var b = sps[1].getBoundingClientRect();
    if (a.width < 44 || a.height < 44) throw new Error('热区 ' + Math.round(a.width) + '×' + Math.round(a.height));
    var dot = sps[0].querySelector('.dot').getBoundingClientRect();
    if (Math.round(dot.width) !== 28 || Math.round(dot.height) !== 28) throw new Error('视觉圆 ' + Math.round(dot.width) + '×' + Math.round(dot.height));
    if (Math.abs(a.left - name.left) > 2) throw new Error('组点没有和动作名左对齐 ' + Math.round(a.left) + '/' + Math.round(name.left));
    if (Math.round(b.left - a.right) !== 8) throw new Error('组点间距 ' + Math.round(b.left - a.right));
    var adjust = document.querySelector('.w-adjust').getBoundingClientRect();
    if (adjust.bottom > a.top + 2) throw new Error('调整和组点叠在一行');
    var before = (JSON.parse(localStorage.getItem('training_db_v1') || '{"records":[]}').records || []).length;
    sps[2].click();
    await wait(150);
    var after = (JSON.parse(localStorage.getItem('training_db_v1') || '{"records":[]}').records || []).length;
    if (after !== before) throw new Error('前缀补齐写成了训练记录');
    if (document.querySelector('.close-confirm')) throw new Error('非收口前缀弹出了整节确认');
    if (!document.querySelector('.rest-clock')) throw new Error('前缀补齐后没有进入休息');
    click('[data-act=logrestskip]');
    await wait(80);
    if (document.querySelectorAll('.sp.done').length !== 3) throw new Error('前缀应记下 3 组，实际 ' + document.querySelectorAll('.sp.done').length);
    document.querySelectorAll('.set-path .sp')[4].click();
    await wait(80);
    if (document.querySelectorAll('.sp.done').length !== 3) throw new Error('点末组图标写下了次数');
    var input = document.querySelector('[data-act=logreps]');
    if (!input || String(input.value).trim() !== '') throw new Error('末组图标预填了 ' + (input && input.value));
    var save = document.querySelector('[data-act=logsave]');
    if (!save || !save.disabled) throw new Error('空的末组可以记下');
    if (document.body.innerText.indexOf('点组图标只选中末组，不按目标记下。') < 0) throw new Error('没有末组提示');
    click('[data-act=logback]');
    await wait(80);
    window.confirm = function () { return true; };
    await skipName('杠铃深蹲');
    await skipName('高位下拉');
    await skipName('坐姿腿屈伸');
    await skipName('哑铃侧平举');
    if (document.querySelector('.finish-screen, .finish-celebrate')) throw new Error('跳过还没轮到最后一项就收口了');
    await openDetail('罗马尼亚硬拉');
    var dots = document.querySelectorAll('.set-screen .set-path [data-act=logdot]');
    dots[dots.length - 1].click();
    await wait(120);
    if (!document.querySelector('.close-confirm')) throw new Error('最后一项的组图标没有确认：' + document.body.innerText.slice(0, 300));
    if (text('.close-confirm h3') !== '记下后将完成本次训练') throw new Error('确认标题是 ' + text('.close-confirm h3'));
    if ((JSON.parse(localStorage.getItem('training_db_v1') || '{"records":[]}').records || []).length !== before) throw new Error('确认前写成了记录');
    if (document.querySelectorAll('.sp.done').length) throw new Error('取消前已经点亮了组');
    click('[data-act=closeconfirmno]');
    await wait(80);
    if (document.querySelector('.close-confirm')) throw new Error('取消后确认还在');
    if (document.querySelectorAll('.sp.done').length) throw new Error('取消仍然写下了组');
    for (var i = 0; i < 6; i++) {
      if (document.querySelector('.finish-celebrate, .finish-screen')) break;
      var btn = document.querySelector('[data-act=logsave]');
      if (!btn) throw new Error('取消后没有主按钮');
      if (document.querySelector('.close-confirm')) throw new Error('主按钮又弹出确认');
      btn.click();
      await wait(80);
      var skip = document.querySelector('[data-act=logrestskip]');
      if (skip) { skip.click(); await wait(50); }
    }
    if (!document.querySelector('.finish-celebrate, .finish-screen')) throw new Error('主按钮记下最后一组没有进入完成');
    return 'icon ok';
  })()`);
  console.log(iconRaw);
  if (iconRaw !== 'icon ok') throw new Error('组点流程没有完成');
  await browser.send('Target.closeTarget', { targetId: icon.id });
  await browser.send('Target.disposeBrowserContext', { browserContextId: iconContext });

  browser.close();
  chrome.kill();
  server.close();
  console.log('home flow ok');
  process.exit(0);
}

main().catch(function (err) {
  console.error(err && err.stack || err);
  process.exit(1);
});
