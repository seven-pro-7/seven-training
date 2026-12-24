/**
 * 验证训练完成正向激励与微信小程序 3 图战报：
 * - 战报数据引擎（source/utils/recap.js）：
 *   - 绝不造假：首次训练不冒充 PR；多周训练正确计算同课次环比、加重跃迁与里程碑进度
 *   - 8 大部位热力聚合来自真实有效组；主项曲线严格按 slotId+动作名隔离
 *   - 非 GZCLP 计划全链路不泄露 T1/T2/T3
 * - 3 图 × 明暗双主题（source/utils/recap-cards.js）：
 *   - 曜黑（默认）/ 纸白 × P1 封面 / P2 部位负荷 / P3 周期走势，均 1080×1440 · 3:4
 *   - 周报 / 月报复用同一 3 图套组与主题，仅用引擎已有字段
 * - 分享弹层：微信图片菜单、取消与低版本回退、保存全套、异步导出与计划隔离
 *
 * 运行：node scripts/verify-share-v2.js
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(__dirname, '..');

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
  const menus = [], saved = [], notices = [], previews = [];
  let exported = 0;
  global.Component = function (cfg) { compDef = cfg; };
  global.wx = {
    getStorageSync: function (k) { return storage[k]; },
    setStorageSync: function (k, v) { storage[k] = v; },
    removeStorageSync: function (k) { delete storage[k]; },
    setClipboardData: function (opts) { copiedText = opts.data; if (opts.success) opts.success(); },
    getAppBaseInfo: () => ({ SDKVersion: '3.8.2' }),
    showShareImageMenu: o => menus.push(o),
    previewImage: o => previews.push(o.urls),
    showToast: o => notices.push(o.title),
    switchTab: function () {},
    hideTabBar: function () { tabBarHidden = true; hideCalls++; },
    showTabBar: function () { tabBarHidden = false; showCalls++; },
    canvasToTempFilePath(opts) {
      assert.deepStrictEqual([opts.destWidth, opts.destHeight, opts.fileType], [1080, 1440, 'png']);
      opts.success({ tempFilePath: `/tmp/mock-${++exported}.png` });
    },
    saveImageToPhotosAlbum(opts) { saved.push(opts.filePath); opts.success(); }
  };
  delete require.cache[require.resolve(path.join(ROOT, 'source/utils/store.js'))];
  delete require.cache[require.resolve(path.join(ROOT, 'source/components/share-sheet/share-sheet.js'))];
  var store = require(path.join(ROOT, 'source/utils/store.js'));
  store.save(db, { fromCloud: true });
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
        fields: function () { return q; },
        exec: function (cb) { cb([{ node: mockNode }]); }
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
  assert.strictEqual(inst.data.image, '/tmp/mock-1.png');
  assert.match(inst.data.shareLabel, /微信好友.*朋友圈/);
  inst.onPreview();
  inst.onShare();
  assert.deepStrictEqual(previews, [[menus[0].path]]);
  assert.strictEqual(menus[0].path, inst.data.image);
  assert.strictEqual(menus[0].entrancePath, 'pages/train/train', '入口不附带任何档案或记录参数');
  menus[0].fail({ errMsg: 'showShareImageMenu:fail cancel' });
  assert.deepStrictEqual(notices, []);
  inst.onShare();
  menus[1].fail({ errMsg: 'showShareImageMenu:fail unsupported' });
  assert.match(notices.pop(), /保存图片/);
  assert.deepStrictEqual(saved, [], '取消或失败均不得自动写入相册');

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
  assert.ok(copiedText.indexOf('#力量训练') >= 0, '复制配文应成功');
  const selectedImage = inst.data.image;
  assert.notStrictEqual(selectedImage, menus[0].path);
  inst.onSaveAll();
  inst.onSaveAll();
  inst.onShare();
  assert.strictEqual(menus.length, 2, '保存期间不可分享中间图');
  await new Promise(setImmediate);
  assert.strictEqual(saved.length, 3);
  assert.strictEqual(saved[2], selectedImage);
  inst.onShare();
  assert.strictEqual(menus[2].path, selectedImage, '保存全套后仍分享原选中图');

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

  const originalExport = wx.canvasToTempFilePath;
  const pending = [];
  wx.canvasToTempFilePath = opts => pending.push(opts);
  inst.onPage({ currentTarget: { dataset: { page: 'body' } } });
  await new Promise(setImmediate);
  inst.onTouchStart({ touches: [{ clientX: 120, clientY: 40 }] });
  inst.onTouchEnd({ changedTouches: [{ clientX: 10, clientY: 42 }] });
  await new Promise(setImmediate);
  assert.strictEqual(inst.data.page, 'cycle');
  pending[1].success({ tempFilePath: 'cycle.png' });
  pending[0].success({ tempFilePath: 'body.png' });
  assert.strictEqual(inst.data.image, 'cycle.png');
  inst.onTheme({ currentTarget: { dataset: { theme: 'dark' } } });
  await new Promise(setImmediate);
  pending[2].fail();
  assert.ok(inst.data.failed && !inst.data.image);
  inst.onShare();
  assert.strictEqual(menus.length, 3);
  inst.onRetry();
  await new Promise(setImmediate);
  pending[3].success({ tempFilePath: 'retry.png' });
  assert.strictEqual(inst.data.image, 'retry.png');
  inst.onSaveAll();
  await new Promise(setImmediate);
  inst.onClose();
  pending[4].success({ tempFilePath: 'aborted.png' });
  assert.strictEqual(saved.length, 3, '关闭后不再继续保存');
  wx.canvasToTempFilePath = originalExport;

  const oldPid = GZ.activePid(db);
  GZ.startProgram(db, GZ.templateDef(db, 'greyskull'));
  saveFullDay(db);
  store.save(db, { fromCloud: true });
  inst.properties.programId = oldPid;
  compDef.observers['show, kind, recordId, week, ym'].call(inst, true);
  assert.strictEqual(inst._payload.recordId, recap.recordId);
  inst.onKind({ currentTarget: { dataset: { kind: 'week' } } });
  inst.onKind({ currentTarget: { dataset: { kind: 'day' } } });
  assert.strictEqual(inst._payload.recordId, recap.recordId, '切换周报回单次时仍是暂停计划的记录');
  inst.properties.programId = 'removed-plan';
  inst.rebuild();
  assert.ok(!inst.data.hasData && !inst.data.image, '计划失效不得回退到当前计划');

  const Poster = require('../source/utils/poster-share');
  wx.getAppBaseInfo = () => ({ SDKVersion: '3.10.0' });
  assert.match(Poster.options().shareLabel, /朋友圈/);
  wx.getAppBaseInfo = () => ({ SDKVersion: '3.8.1' });
  assert.doesNotMatch(Poster.options().shareLabel, /朋友圈/);
  assert.match(Poster.options().shareHint, /保存图片/);
  delete wx.showShareImageMenu;
  assert.strictEqual(Poster.options().shareLabel, '');
  const actions = fs.readFileSync(path.join(ROOT, 'source/components/poster/actions.wxml'), 'utf8');
  for (const action of ['onSaveAll', 'onCopy', 'onSave', 'onShare']) assert.ok(actions.includes(`bindtap="${action}"`));

  console.log('ok  Node 战报洞察/3图双主题/诚实PR/非GZCLP防泄露 + 小程序 share-sheet 校验全部通过');
}

(async function main() {
  await verifyNodeAndMiniProgram();
  console.log("share v2 + recap pack verify ok");
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
