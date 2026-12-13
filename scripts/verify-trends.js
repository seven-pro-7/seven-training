/* 多计划统一数据趋势规范全量校验：覆盖 12 套模板 + 纯有氧 + 纯自重 + 跨计划切换 Web 压测 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const GZ = require(path.join(ROOT, 'source/utils/engine.js'));
const Insight = require(path.join(ROOT, 'source/utils/insight.js'));

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function makeEntryForSlotView(vSlot, mode) {
  const it = vSlot.inputType;
  const w = vSlot.weight || 0;
  if (it === 'cardio') {
    const target = vSlot.reps || 30;
    return mode === 'fail' ? { v: Math.max(10, Math.round(target * 0.5)) } : { v: target + 5 };
  }
  if (it === 'amrap') {
    const target = vSlot.amrapTarget || vSlot.reps || 5;
    return { v: mode === 'fail' ? Math.max(0, target - 1) : target + 2, w };
  }
  if (it === 'done' || it === 'fixed' || it === 'deload') {
    return mode === 'fail' ? { v: '未完成', reps: Math.max(1, (vSlot.sets || 3) * (vSlot.reps || 8) - 5), w } : { v: '完成', w };
  }
  if (it === 'linear') {
    const sets = vSlot.sets || 5;
    const reps = vSlot.reps || 5;
    const amrap = !(vSlot.scheme && vSlot.scheme.amrap === false);
    const setsIn = [];
    for (let i = 0; i < sets; i++) setsIn.push(mode === 'fail' && i === sets - 1 ? Math.max(1, reps - 2) : (amrap && i === sets - 1 ? reps + 2 : reps));
    return { v: setsIn[setsIn.length - 1], sets: setsIn, w };
  }
  if (it === 'sets') {
    const sets = vSlot.sets || 3;
    const lo = (vSlot.scheme && vSlot.scheme.repMin) || 8;
    const hi = (vSlot.scheme && vSlot.scheme.repMax) || 12;
    const r = mode === 'fail' ? Math.max(1, lo - 2) : hi;
    const setsIn = [];
    for (let i = 0; i < sets; i++) setsIn.push(r);
    return { v: r, sets: setsIn, w };
  }
  if (it === 'wave') {
    const target = vSlot.amrapTarget || vSlot.reps || 5;
    return { v: mode === 'fail' ? Math.max(0, target - 1) : target + 2, w };
  }
  return mode === 'fail' ? { v: '未完成', w } : { v: '完成', w };
}

function simulateWeeks(db, numWeeks, failOnWeek) {
  let dayOffset = 0;
  for (let w = 1; w <= numWeeks; w++) {
    for (const d of db.days) {
      const dt = new Date(Date.UTC(2026, 3, 1 + dayOffset));
      const dateStr = dt.toISOString().slice(0, 10);
      const dv = GZ.buildTrain(db, { day: d.id, date: dateStr });
      const entries = {};
      dv.items.forEach((vs, idx) => {
        const mode = (failOnWeek === w && idx === 0) ? 'fail' : 'pass';
        entries[vs.slotId] = makeEntryForSlotView(vs, mode);
      });
      GZ.saveRecord(db, { date: dateStr, day: d.id, entries, bw: 75 });
      dayOffset += 2;
    }
  }
}

function checkNoBadNumbers(obj, ctx) {
  const seen = new Set();
  (function walk(v, p) {
    if (v === null || v === undefined) return;
    if (typeof v === 'number') {
      assert.ok(Number.isFinite(v), `${ctx} 出现非有限数字 ${p}=${v}`);
      return;
    }
    if (typeof v === 'string') {
      assert.ok(!/NaN|Infinity|undefined/.test(v), `${ctx} 文案异常 ${p}=${v}`);
      return;
    }
    if (typeof v === 'object') {
      if (seen.has(v)) return;
      seen.add(v);
      Object.keys(v).forEach((k) => walk(v[k], p + '.' + k));
    }
  })(obj, 'root');
}

function testAll12Templates() {
  const catalog = GZ.templateCatalog();
  assert.strictEqual(catalog.length, 12, '内置模板数量应为 12');

  for (const cat of catalog) {
    // 1. 零记录态校验
    const db0 = GZ.normalize(GZ.defaults(false));
    if (cat.id !== 'gzclp') GZ.startProgram(db0, GZ.templateDef(db0, cat.id));
    const s0 = GZ.buildStats(db0);
    const r0 = GZ.buildReview(db0);
    checkNoBadNumbers(s0, cat.id + '@0');
    assert.strictEqual(s0.kpi.cards.length, 4, `${cat.id} KPI 卡必须为 4 张`);
    assert.strictEqual(s0.kpi.warns, 0);

    // 校验非 GZCLP 模板的 KPI 标签与容量图例不得泄漏 T1/T2/T3
    if (cat.id !== 'gzclp') {
      for (const c of s0.kpi.cards) {
        assert.ok(!/\bT[123]\b/.test(c.label + ' ' + (c.sub || '')), `${cat.id} KPI 不得泄漏 T1/T2/T3: ${JSON.stringify(c)}`);
      }
      for (const st of s0.volume.stacks) {
        assert.ok(!/^T[123]$/.test(st.name), `${cat.id} 容量分层不得泄漏 T1/T2/T3: ${st.name}`);
      }
    }

    // 校验 e1RM 主项无重复名称、无自重/有氧混入
    const liftNames = s0.e1rm.map((x) => x.name);
    assert.strictEqual(new Set(liftNames).size, liftNames.length, `${cat.id} e1RM 主项存在重复: ${JSON.stringify(liftNames)}`);
    for (const e of s0.e1rm) {
      assert.ok(e.equip !== '自重' && e.equip !== '有氧', `${cat.id} e1RM 不得混入自重/有氧: ${e.name}`);
    }

    // 2. 模拟 3 周训练（第 2 周首槽故意失败一次）
    simulateWeeks(db0, 3, 2);
    const s3 = GZ.buildStats(db0);
    const r3 = GZ.buildReview(db0);
    checkNoBadNumbers(s3, cat.id + '@3w');

    // 预警与推进口径同源：buildStats.kpi.warns / ups === buildReview recap.weekGroups 之和
    const revWarns = ((r3.recap && r3.recap.weekGroups) || []).reduce((sum, wk) => sum + (wk.warns || 0), 0);
    const revUps = ((r3.recap && r3.recap.weekGroups) || []).reduce((sum, wk) => sum + (wk.ups || 0), 0);
    assert.strictEqual(s3.kpi.warns, revWarns, `${cat.id} 趋势预警 (${s3.kpi.warns}) 与复盘预警 (${revWarns}) 不一致`);
    assert.strictEqual(s3.kpi.ups, revUps, `${cat.id} 趋势推进 (${s3.kpi.ups}) 与复盘推进 (${revUps}) 不一致`);

    // 重量走势不得包含自重/有氧或全空日
    for (const d of s3.weightTrend) {
      assert.ok(d.cols.length > 0, `${cat.id} weightTrend 存在空日 ${d.day}`);
      for (const c of d.cols) {
        assert.ok(c.equip !== '自重' && c.equip !== '有氧', `${cat.id} weightTrend 混入非负重: ${c.name}`);
        for (const v of c.data) {
          if (v !== null) assert.ok(v > 0, `${cat.id} weightTrend 出现 <=0 重量: ${c.name}=${v}`);
        }
      }
    }

    // 校验全模态 PR 均有有效单位，且每个动作都可打开 Insight.detail
    assert.ok(s3.prs.length > 0, `${cat.id} 模拟 3 周后应有 PR`);
    for (const pr of s3.prs) {
      assert.ok(pr.unit && typeof pr.unit === 'string', `${cat.id} PR 缺单位: ${JSON.stringify(pr)}`);
      const det = Insight.detail(db0, pr.name);
      assert.ok(det && det.n > 0, `${cat.id} 动作详情异常: ${pr.name}`);
      if (pr.kind === 'cardio') {
        assert.strictEqual(det.isCardio, true, `${cat.id} 有氧详情应标记 isCardio`);
        assert.ok(det.totalMinutes > 0 && det.bestMinutes && det.bestMinutes.v > 0);
      }
    }

    // 模板专项断言
    if (cat.id === '531') {
      const stackNames = s3.volume.stacks.map((x) => x.name);
      assert.deepStrictEqual(stackNames, ['主项', 'BBB', '孤立'], '5/3/1 BBB 容量分层应为 主项/BBB/孤立');
      assert.ok(s3.kpi.cards[3].sub.includes('BBB'), '5/3/1 KPI4 副文案应显示 BBB: ' + s3.kpi.cards[3].sub);
    }
    if (cat.id === 'sl5x5') {
      assert.strictEqual(s3.volume.stacks.length, 1, 'SL 5×5 仅应有 1 个容量分层');
      assert.ok(s3.kpi.cards[3].sub.includes('全项'), 'SL 5×5 无 T2 时 KPI4 副指标应回退全项');
      assert.ok(s3.kpi.warns >= 1, 'SL 5×5 第 2 周线性失败后应计入预警');
    }
    if (cat.id === 'liss3' || cat.id === 'hybrid4') {
      assert.strictEqual(s3.profile.mode, 'hybrid', `${cat.id} 应识别为 hybrid`);
      assert.ok(s3.cardio && s3.cardio.totalMinutes > 0, `${cat.id} 应生成每周有氧时长`);
      assert.ok(s3.prs.some((x) => x.kind === 'cardio' && x.unit === '分钟'), `${cat.id} PR 应包含有氧时长`);
    }
    if (cat.id === 'hybrid4') {
      const wtDays = s3.weightTrend.map((d) => d.day);
      assert.ok(!wtDays.includes('HZ1') && !wtDays.includes('HZ2'), 'hybrid4 纯有氧日 HZ1/HZ2 不得进入重量走势');
    }
  }
  console.log('ok  全部 12 套内置模板：画像、KPI、预警同源、主项去重、重量走势过滤、容量分层、有氧时长、全模态 PR 与动作详情校验通过');
}

function testWaveDeloadAndRegressionAndSwap() {
  // 1. 5/3/1 第 4 周 waveDeload：保留 TM 进阶判定，但排除重量走势、e1RM 与负重 PR
  const db531 = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db531, GZ.templateDef(db531, '531'));
  simulateWeeks(db531, 4, 0);
  const rp = GZ.replay(db531);
  const w4Sessions = rp.sessions.filter((s) => s.week === 4);
  assert.ok(w4Sessions.length > 0);
  for (const s of w4Sessions) {
    const t1 = s.items.find((it) => it.tier === 'T1');
    assert.strictEqual(t1.waveDeload, true, '5/3/1 第 4 周主项应标记 waveDeload');
    assert.strictEqual(t1.e1rm, null, '5/3/1 第 4 周主项 e1rm 应为 null');
  }
  const s531 = GZ.buildStats(db531);
  const wtD1 = s531.weightTrend[0].cols[0];
  assert.strictEqual(wtD1.data[3], null, '5/3/1 第 4 周 60% TM 减载不得画在重量走势里造成断崖');

  // 2. 同周多练首周仅 1 周：weeksN === 1, hasReg === false，不能画出分母为 0 的空回归线
  const dbPpl = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbPpl, GZ.templateDef(dbPpl, 'ppl'));
  // 记下 PPL 第 1 周全部 6 天（深蹲出现于第 3 天和第 6 天，同属第 1 周）
  simulateWeeks(dbPpl, 1, 0);
  const sPpl1 = GZ.buildStats(dbPpl);
  const sq1 = sPpl1.e1rm.find((e) => e.key === 'squat');
  assert.ok(sq1 && sq1.n >= 2, 'PPL 单周应有 2 次深蹲记录');
  assert.strictEqual(sq1.weeksN, 1, '同周两次深蹲 weeksN 应为 1');
  assert.strictEqual(sq1.hasReg, false, '仅跨 1 周不得生成回归线');
  assert.strictEqual(sq1.slope, '—');

  // 再练第 2 周 -> weeksN === 2, hasReg === true，预测目标周等于 s.totalWeeks
  simulateWeeks(dbPpl, 1, 0);
  const sPpl2 = GZ.buildStats(dbPpl);
  const sq2 = sPpl2.e1rm.find((e) => e.key === 'squat');
  assert.strictEqual(sq2.weeksN, 2);
  assert.strictEqual(sq2.hasReg, true);
  assert.ok(sq2.regLine && sq2.regLine.length === sPpl2.totalWeeks);
  assert.strictEqual(sq2.predict, String(Math.round(sq2.regLine[sPpl2.totalWeeks - 1] * 10) / 10));

  // 3. 永久换动作后，重量走势不把旧动作重量连到新动作线上
  const dbSwap = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(dbSwap, { date: '2026-04-01', day: 'A1', entries: { A1_2: { v: '完成', w: 50 } } });
  const sw = GZ.swapSlot(dbSwap, 'A1', 'A1_2', '前蹲', 70);
  assert.ok(!sw.error, 'T2 永久换动作应成功: ' + JSON.stringify(sw));
  GZ.saveRecord(dbSwap, { date: '2026-04-08', day: 'A1', entries: { A1_2: { v: '完成', w: 72.5 } } });
  const sSwap = GZ.buildStats(dbSwap);
  const col = sSwap.weightTrend[0].cols[1];
  assert.strictEqual(col.name, '前蹲');
  assert.strictEqual(col.data[0], null, '永久换动作前的旧动作重量不得连到新动作重量走势中');
  assert.strictEqual(col.data[1], 72.5);

  console.log('ok  5/3/1 waveDeload 排除、同周多练周峰值回归与预测目标周、永久换动作防跨线校验通过');
}

function makePureCardioDb() {
  const db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, {
    template: 'custom_cardio',
    name: '纯有氧耐力计划',
    progression: 'cardio',
    params: { totalWeeks: 8, deloadEvery: 0 },
    days: [
      { id: 'C1', title: '二区跑', slots: [{ id: 'C1_1', tier: 'C', name: '二区慢跑', prog: 'cardio', cardioMin: 40, sets: 1, reps: 40, equip: '有氧', weight: 0 }] },
      { id: 'C2', title: '单车日', slots: [{ id: 'C2_1', tier: 'C', name: '固定单车', prog: 'cardio', cardioMin: 35, sets: 1, reps: 35, equip: '有氧', weight: 0 }] }
    ]
  });
  return db;
}

function makePureBodyweightDb() {
  const db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, {
    template: 'custom_bw',
    name: '纯自重街头计划',
    progression: 'dual',
    params: { totalWeeks: 8, deloadEvery: 0 },
    days: [
      { id: 'B1', title: '推拉自重', slots: [
        { id: 'B1_1', tier: 'T1', name: '引体向上', prog: 'dual', equip: '自重', scheme: { sets: 3, repMin: 6, repMax: 10, step: 2.5, weight: 0 } },
        { id: 'B1_2', tier: 'T2', name: '俯卧撑', prog: 'dual', equip: '自重', scheme: { sets: 3, repMin: 10, repMax: 15, step: 2.5, weight: 0 } }
      ] }
    ]
  });
  return db;
}

function testSyntheticCardioAndBodyweight() {
  // 1. 纯有氧计划
  const cdb = makePureCardioDb();
  simulateWeeks(cdb, 2, 2);
  const cs = GZ.buildStats(cdb);
  checkNoBadNumbers(cs, 'pure_cardio');
  assert.strictEqual(cs.profile.mode, 'cardio');
  assert.strictEqual(cs.e1rm.length, 0, '纯有氧不应生成 e1RM');
  assert.strictEqual(cs.weightTrend.length, 0, '纯有氧不应生成重量走势');
  assert.strictEqual(cs.volume.stacks.length, 0, '纯有氧不应生成力量容量');
  assert.ok(cs.cardio && cs.cardio.totalMinutes > 0, '纯有氧应产出每周有氧时长');
  assert.strictEqual(cs.kpi.cards[1].label, '累计有氧');
  assert.strictEqual(cs.kpi.cards[2].label, '有氧达标');
  assert.strictEqual(cs.kpi.cards[3].label, '有氧达标率');
  assert.ok(cs.prs.length === 2 && cs.prs.every((x) => x.kind === 'cardio' && x.unit === '分钟'));
  const cDet = Insight.detail(cdb, '二区慢跑');
  assert.strictEqual(cDet.isCardio, true);
  assert.ok(cDet.bestMinutes && cDet.totalMinutes > 0 && cDet.avgMinutes > 0);

  // 2. 纯自重计划（无体重时 KPI2 展示总次数，有体重时展示吨位）
  const bdb = makePureBodyweightDb();
  bdb.params.bodyWeight = 0;
  GZ.saveRecord(bdb, { date: '2026-04-01', day: 'B1', entries: {
    B1_1: { v: 10, sets: [10, 10, 10] },
    B1_2: { v: 15, sets: [15, 15, 15] }
  } });
  const bs0 = GZ.buildStats(bdb);
  checkNoBadNumbers(bs0, 'pure_bw_no_bw');
  assert.strictEqual(bs0.profile.mode, 'bodyweight');
  assert.strictEqual(bs0.e1rm.length, 0);
  assert.strictEqual(bs0.weightTrend.length, 0);
  assert.strictEqual(bs0.kpi.cards[1].label, '累计次数');
  assert.ok(bs0.prs.length === 2 && bs0.prs.every((x) => x.kind === 'bw' && x.unit === '次'));
  // 达到上限触发 建议负重 -> 计入推进 ups 与 KPI Card 3
  assert.strictEqual(bs0.kpi.ups, 2, '自重建议负重应计入推进次数 ups');
  assert.strictEqual(bs0.kpi.cards[2].label, '推进');
  assert.strictEqual(bs0.kpi.cards[2].value, '2');
  const bwDet = Insight.detail(bdb, '引体向上');
  assert.strictEqual(bwDet.bw, true);
  assert.ok(bwDet.tip && bwDet.tip.includes('总次数'), 'dual 组次自重无末组值时应提示总次数: ' + bwDet.tip);

  console.log('ok  纯有氧计划与纯自重计划全链路校验通过');
  return { cdb, bdb };
}

async function testWebPlanSwitching() {
  // 组装含 4 套不同形态计划的档案：PPL(6练5主项) + SL5x5(3练单层) + Hybrid4(含纯有氧日) + 纯有氧计划
  const db = GZ.normalize(GZ.defaults(false));
  // 1) 纯有氧
  GZ.startProgram(db, {
    template: 'custom_cardio',
    name: '纯有氧耐力',
    progression: 'cardio',
    params: { totalWeeks: 8, deloadEvery: 0 },
    days: [
      { id: 'C1', title: '二区跑', slots: [{ id: 'C1_1', tier: 'C', name: '二区慢跑', prog: 'cardio', cardioMin: 40, sets: 1, reps: 40, equip: '有氧', weight: 0 }] }
    ]
  });
  simulateWeeks(db, 2, 0);
  const cardioPid = GZ.activePid(db);

  // 2) Hybrid4
  GZ.startProgram(db, GZ.templateDef(db, 'hybrid4'));
  simulateWeeks(db, 2, 0);
  const hybridPid = GZ.activePid(db);

  // 3) SL 5×5
  GZ.startProgram(db, GZ.templateDef(db, 'sl5x5'));
  simulateWeeks(db, 2, 2);
  const slPid = GZ.activePid(db);

  // 4) PPL（当前激活，6 个训练日、5 个主项）
  GZ.startProgram(db, GZ.templateDef(db, 'ppl'));
  simulateWeeks(db, 2, 0);

  const webDir = path.join(ROOT, 'training-web');
  const server = http.createServer((req, res) => {
    const clean = (req.url || '/').split('?')[0];
    const fp = path.join(webDir, clean === '/' ? 'index.html' : clean);
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': fp.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const debugPort = 9226 + Math.floor(Math.random() * 500);
  const userDataDir = `/tmp/chrome-trend-verify-${Date.now()}`;
  const chromeBin = fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium'
    : (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : 'google-chrome');

  const chrome = spawn(chromeBin, [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    let ver;
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      try { ver = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json()); break; } catch (_) {}
    }
    if (!ver) throw new Error('Chrome CDP 未就绪');
    const ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0;
    const pending = {};
    const runtimeErrors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.text);
      if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const cid = ++id;
      pending[cid] = (m) => m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      ws.send(JSON.stringify({ id: cid, method, params, sessionId }));
    });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Runtime.enable', {}, sessionId);

    const dbJson = JSON.stringify(db);
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.removeItem('training_open_v1'); localStorage.setItem('training_db_v1', ${JSON.stringify(dbJson)}); indexedDB.deleteDatabase('seven-training'); } catch(e) {}`
    }, sessionId);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` }, sessionId);
    await sleep(1200);

    const res = await send('Runtime.evaluate', {
      returnByValue: true,
      awaitPromise: true,
      expression: `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const pickPlan = async (pid) => {
          const sel = document.querySelector('select[data-act="viewplan"]');
          if (!sel) throw new Error('找不到计划切换下拉框');
          sel.value = pid;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          await wait(250);
        };

        document.querySelector('.tabbar [data-tab="stats"]').click();
        await wait(250);

        // 1. PPL：5 主项应走 chip-row，6 天重量走势应走 chip-row；点击最后一项 (lift=4, wday=5)
        const pplLifts = [...document.querySelectorAll('[data-act="lift"]')];
        const pplDays = [...document.querySelectorAll('[data-act="wday"]')];
        const pplLiftChipRow = !!pplLifts[0]?.closest('.chip-row');
        const pplDayChipRow = !!pplDays[0]?.closest('.chip-row');
        pplLifts[pplLifts.length - 1].click();
        await wait(120);
        pplDays[pplDays.length - 1].click();
        await wait(120);

        // 2. 从 PPL (day=5) 直接切到 SL 5×5 (只有 3 个训练日) -> 绝不崩溃！
        await pickPlan(${JSON.stringify(slPid)});
        const slLifts = [...document.querySelectorAll('[data-act="lift"]')].map((b) => b.textContent.trim());
        const slDays = [...document.querySelectorAll('[data-act="wday"]')].map((b) => b.textContent.trim());
        const slKpis = [...document.querySelectorAll('.kpis .kpi')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim());

        // 3. 切到 Hybrid4 -> 验证有氧时长图存在、重量走势不含 HZ1/HZ2、点开有氧详情页
        await pickPlan(${JSON.stringify(hybridPid)});
        const hyHasCardioCanvas = !!document.querySelector('#c_cardio');
        const hyWtDays = [...document.querySelectorAll('[data-act="wday"]')].map((b) => b.textContent.trim());
        const cardioPr = [...document.querySelectorAll('.cell.pr')].find((el) => el.textContent.includes('分钟'));
        if (!cardioPr) throw new Error('Hybrid4 缺少有氧 PR 行');
        cardioPr.click();
        await wait(250);
        const cardioSheetKpis = [...document.querySelectorAll('.ex-page .ex-k')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim());
        const cardioHasMethod = !!document.querySelector('.ex-page .ex-method');
        document.querySelector('[data-act="exclose"]').click();
        await wait(200);

        // 4. 切到纯有氧计划 -> e1RM / 重量走势 / 力量容量卡全部隐藏，保留有氧时长卡与 PR
        await pickPlan(${JSON.stringify(cardioPid)});
        const pcHasE1 = !!document.querySelector('#c_e1');
        const pcHasWt = !!document.querySelector('#c_w');
        const pcHasVol = !!document.querySelector('#c_v');
        const pcHasCardio = !!document.querySelector('#c_cardio');
        const pcPrText = [...document.querySelectorAll('.cell.pr')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim());

        return {
          pplLiftCount: pplLifts.length, pplDayCount: pplDays.length, pplLiftChipRow, pplDayChipRow,
          slLifts, slDays, slKpis,
          hyHasCardioCanvas, hyWtDays, cardioSheetKpis, cardioHasMethod,
          pcHasE1, pcHasWt, pcHasVol, pcHasCardio, pcPrText
        };
      })()`
    }, sessionId);

    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception.description);
    assert.strictEqual(runtimeErrors.length, 0, 'Web 运行期出现未捕获异常: ' + JSON.stringify(runtimeErrors));
    const v = res.result.value;

    assert.strictEqual(v.pplLiftCount, 5);
    assert.strictEqual(v.pplDayCount, 6);
    assert.strictEqual(v.pplLiftChipRow, true, 'PPL >4 主项应启用横向滚动 chip-row');
    assert.strictEqual(v.pplDayChipRow, true, 'PPL >5 天应启用横向滚动 chip-row');

    assert.strictEqual(new Set(v.slLifts).size, v.slLifts.length, 'SL 5×5 Web 主项无重复');
    assert.strictEqual(v.slDays.length, 3, 'SL 5×5 切换后应正常渲染 3 个训练日');
    assert.ok(v.slKpis[3].includes('全项'), 'SL 5×5 KPI4 应展示全项达标率');

    assert.strictEqual(v.hyHasCardioCanvas, true, 'Hybrid4 应渲染每周有氧时长图');
    assert.ok(!v.hyWtDays.includes('HZ1') && !v.hyWtDays.includes('HZ2'), 'Hybrid4 重量走势不含 HZ1/HZ2');
    assert.ok(v.cardioSheetKpis.some((t) => t.includes('最长时长')) && v.cardioSheetKpis.some((t) => t.includes('累计时长')), '有氧动作详情页应展示时长 KPI');
    assert.strictEqual(v.cardioHasMethod, false, '有氧动作详情页不应展示 1RM 估算方法');

    assert.strictEqual(v.pcHasE1, false, '纯有氧计划应隐藏 e1RM 卡');
    assert.strictEqual(v.pcHasWt, false, '纯有氧计划应隐藏重量走势卡');
    assert.strictEqual(v.pcHasVol, false, '纯有氧计划应隐藏力量容量卡');
    assert.strictEqual(v.pcHasCardio, true, '纯有氧计划应渲染有氧时长卡');
    assert.ok(v.pcPrText.some((t) => t.includes('二区慢跑') && t.includes('分钟')), '纯有氧 PR 应显示分钟');

    console.log('ok  Web 多计划切换压测（PPL 6练 -> SL5x5 -> Hybrid4 有氧详情 -> 纯有氧）零异常通过');
    ws.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  testAll12Templates();
  testWaveDeloadAndRegressionAndSwap();
  testSyntheticCardioAndBodyweight();
  await testWebPlanSwitching();
  console.log('trends verify ok');
})().catch((e) => { console.error(e); process.exit(1); });
