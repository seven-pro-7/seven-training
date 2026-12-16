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
  assert.ok(catalog.every(c => c.id !== 'liss3' && c.id !== 'hybrid4'));
  catalog.push({ id: 'liss3', legacy: true }, { id: 'hybrid4', legacy: true });

  for (const cat of catalog) {
    // 1. 零记录态校验
    const db0 = GZ.normalize(GZ.defaults(false));
    if (cat.id !== 'gzclp') GZ.startProgram(db0, cat.legacy ? require('./legacy-program')(cat.id) : GZ.templateDef(db0, cat.id));
    const s0 = GZ.buildStats(db0);
    const r0 = GZ.buildReview(db0);
    checkNoBadNumbers(s0, cat.id + '@0');
    assert.strictEqual(s0.kpi.cards.length, 4, `${cat.id} KPI 卡必须为 4 张`);
    assert.strictEqual(s0.kpi.warns, 0);

    // 校验 profile.roles / roleLabels 完整且全部为合法通用角色
    assert.ok(Array.isArray(s0.profile.roles), `${cat.id} profile.roles 应为数组`);
    for (const r of s0.profile.roles) {
      assert.ok(GZ.ROLE_ORDER.includes(r.key), `${cat.id} 非法 role key: ${r.key}`);
      assert.ok(r.label && r.color, `${cat.id} profile.roles 缺 label/color: ${JSON.stringify(r)}`);
    }

    // 校验非 GZCLP 模板的 KPI 标签、profile.roleLabels 与容量图例不得泄漏 T1/T2/T3
    if (cat.id !== 'gzclp') {
      for (const c of s0.kpi.cards) {
        assert.ok(!/\bT[123]\b/.test(c.label + ' ' + (c.sub || '')), `${cat.id} KPI 不得泄漏 T1/T2/T3: ${JSON.stringify(c)}`);
      }
      for (const st of s0.volume.stacks) {
        assert.ok(!/^T[123]$/.test(st.name), `${cat.id} 容量分层不得泄漏 T1/T2/T3: ${st.name}`);
      }
      for (const rk of Object.keys(s0.profile.roleLabels || {})) {
        const lbl = s0.profile.roleLabels[rk];
        assert.ok(!/\bT[123]\b/.test(lbl), `${cat.id} roleLabels 不得泄漏 T1/T2/T3: ${rk}=${lbl}`);
      }
      // 通用计划（非 5/3/1、非 GZCLP）严格采用「主项 / 辅助 / 孤立 / 有氧」
      if (cat.id !== '531') {
        assert.strictEqual(s0.profile.roleLabels.main, '主项', `${cat.id} main 标签应为 主项`);
        assert.strictEqual(s0.profile.roleLabels.assist, '辅助', `${cat.id} assist 标签应为 辅助`);
        assert.strictEqual(s0.profile.roleLabels.accessory, '孤立', `${cat.id} accessory 标签应为 孤立`);
        assert.strictEqual(s0.profile.roleLabels.cardio, '有氧', `${cat.id} cardio 标签应为 有氧`);
      }
    } else {
      assert.strictEqual(s0.profile.roleLabels.main, 'T1');
      assert.strictEqual(s0.profile.roleLabels.assist, 'T2');
      assert.strictEqual(s0.profile.roleLabels.accessory, 'T3');
      assert.strictEqual(s0.profile.roleLabels.cardio, '有氧');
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

    // 校验全模态 PR 均有有效单位、role/badge 且按 ROLE_RANK 排序，每个动作都可打开 Insight.detail
    assert.ok(s3.prs.length > 0, `${cat.id} 模拟 3 周后应有 PR`);
    assert.ok(s3.kpi.roleRates && typeof s3.kpi.roleRates === 'object', `${cat.id} 缺少 kpi.roleRates`);
    let prevRank = 0;
    for (const pr of s3.prs) {
      assert.ok(pr.unit && typeof pr.unit === 'string', `${cat.id} PR 缺单位: ${JSON.stringify(pr)}`);
      assert.ok(GZ.ROLE_ORDER.includes(pr.role), `${cat.id} PR 缺合法 role: ${JSON.stringify(pr)}`);
      assert.ok(pr.badge && pr.roleColor, `${cat.id} PR 缺 badge/roleColor: ${JSON.stringify(pr)}`);
      if (cat.id !== 'gzclp') {
        assert.ok(!/\bT[123]\b/.test(pr.badge), `${cat.id} PR badge 不得泄漏 T1/T2/T3: ${pr.badge}`);
      }
      const rank = GZ.ROLE_RANK[pr.role] || 9;
      assert.ok(rank >= prevRank, `${cat.id} PR 未按 ROLE_RANK 排序: ${pr.name}(${pr.role})`);
      prevRank = rank;
      const det = Insight.detail(db0, pr.name);
      assert.ok(det && det.n > 0, `${cat.id} 动作详情异常: ${pr.name}`);
      assert.ok(Array.isArray(det.roles) && det.roles.every((rk) => GZ.ROLE_ORDER.includes(rk)), `${cat.id} 动作详情 roles 异常: ${pr.name}`);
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
      assert.ok(s3.kpi.cards[3].sub.includes('全项'), 'SL 5×5 无辅助槽位时 KPI4 副指标应回退全项');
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
  console.log('ok  公开及历史模板：画像、KPI、预警同源、主项去重、重量走势过滤、容量分层、有氧时长、全模态 PR 与动作详情校验通过');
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
    const mainItem = s.items.find((it) => it.role === 'main');
    assert.strictEqual(mainItem.waveDeload, true, '5/3/1 第 4 周主项应标记 waveDeload');
    assert.strictEqual(mainItem.e1rm, null, '5/3/1 第 4 周主项 e1rm 应为 null');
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
      { id: 'C1', title: '二区跑', slots: [{ id: 'C1_1', role: 'cardio', name: '二区慢跑', prog: 'cardio', cardioMin: 40, sets: 1, reps: 40, equip: '有氧', weight: 0 }] },
      { id: 'C2', title: '单车日', slots: [{ id: 'C2_1', role: 'cardio', name: '固定单车', prog: 'cardio', cardioMin: 35, sets: 1, reps: 35, equip: '有氧', weight: 0 }] }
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
        { id: 'B1_1', role: 'main', name: '引体向上', prog: 'dual', equip: '自重', scheme: { sets: 3, repMin: 6, repMax: 10, step: 2.5, weight: 0 } },
        { id: 'B1_2', role: 'assist', name: '俯卧撑', prog: 'dual', equip: '自重', scheme: { sets: 3, repMin: 10, repMax: 15, step: 2.5, weight: 0 } }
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
      { id: 'C1', title: '二区跑', slots: [{ id: 'C1_1', role: 'cardio', name: '二区慢跑', prog: 'cardio', cardioMin: 40, sets: 1, reps: 40, equip: '有氧', weight: 0 }] }
    ]
  });
  simulateWeeks(db, 2, 0);
  const cardioPid = GZ.activePid(db);

  // 2) Hybrid4
  GZ.startProgram(db, require('./legacy-program')('hybrid4'));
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
    assert.strictEqual(v.slDays.length, 2, 'SL 5×5 趋势只展示 A、B 两个轮换日，不按每周建议次数重复 A');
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

function testLegacyTierArchiveMigration() {
  // 构造完整旧 Schema 档案：days[].slots[].tier、slot.changes[].tier、programs[].snap.days[].slots[].tier、
  // records[].entries[id].slotTier、customLib[].tier、exerciseBaselines[name].lastTier
  const legacy = {
    version: 3,
    daysVersion: 8,
    params: {
      bodyWeight: 75, barWeight: 20, rounding: 2.5,
      oneRM: { squat: 120, bench: 90, deadlift: 140, ohp: 55 },
      totalWeeks: 8, weeksPerCycle: 8, deloadEvery: 0,
      progression: 'dual'
    },
    days: [
      {
        id: 'D1', name: '全身 A',
        slots: [
          {
            id: 'D1_1', tier: 'T1', name: '杠铃深蹲', equip: '杠铃', prog: 'dual',
            scheme: { sets: 3, repMin: 5, repMax: 8, step: 2.5 },
            init: { type: 'fixed', value: 80 },
            changes: [{ fromWeek: 3, name: '前蹲', equip: '杠铃', weight: 65, tier: 'T1' }]
          },
          {
            id: 'D1_2', tier: 'T2', name: '罗马尼亚硬拉', equip: '杠铃', prog: 'dual',
            scheme: { sets: 3, repMin: 8, repMax: 12, step: 2.5 },
            init: { type: 'fixed', value: 60 },
            changes: [{ fromWeek: 2, name: '高位下拉', equip: '器械', weight: 45, tier: 'T2' }]
          },
          {
            id: 'D1_3', tier: 'T3', name: '哑铃侧平举', equip: '哑铃', prog: 'dual',
            scheme: { sets: 3, repMin: 12, repMax: 15, step: 1 },
            init: { type: 'fixed', value: 8 }
          },
          {
            id: 'D1_4', tier: 'C', name: '二区慢跑', equip: '有氧', prog: 'cardio',
            cardioMin: 30, sets: 1, reps: 30, init: { type: 'fixed', value: 0 }
          }
        ]
      }
    ],
    programs: [
      {
        id: 'p-active', template: 'custom_dual', name: '旧双进计划', progression: 'dual',
        status: 'active', startedAt: '2026-03-01', endedAt: '', snap: null
      },
      {
        id: 'p-paused', template: 'gzclp', name: '旧 GZCLP 暂停计划', progression: 'gzclp',
        status: 'paused', startedAt: '2026-01-01', endedAt: '2026-02-28',
        snap: {
          daysVersion: 8,
          params: { totalWeeks: 12, weeksPerCycle: 12, progression: 'gzclp' },
          days: [
            {
              id: 'A1', name: '下肢蹲主导',
              slots: [
                { id: 'A1_1', tier: 'T1', name: '杠铃深蹲', equip: '杠铃', step: 't1l', init: { type: 'pct', base: 'squat', pct: 0.85 } },
                { id: 'A1_2', tier: 'T2', name: '罗马尼亚硬拉', equip: '杠铃', step: 't2l', init: { type: 'model' } },
                { id: 'A1_3', tier: 'T3', name: '哑铃侧平举', equip: '哑铃', step: 't3u', init: { type: 'model' } }
              ]
            }
          ]
        }
      }
    ],
    records: [
      {
        id: 'r-leg-1', programId: 'p-active', date: '2026-03-05', day: 'D1', bw: 75, createdAt: 100,
        entries: {
          D1_1: { v: 8, sets: [8, 8, 8], w: 80, slotTier: 'T1' },
          D1_2: { v: 10, sets: [10, 10, 10], w: 60, slotTier: 'T2' },
          D1_3: { v: 15, sets: [15, 15, 15], w: 8, slotTier: 'T3' },
          D1_4: { v: 35, slotTier: 'C' }
        }
      }
    ],
    customLib: [
      { name: '自建箱式深蹲', tier: 'T1', part: '下肢·蹲', equip: '杠铃', ref: 'squat', ratio: 0.85, inc: 2.5 },
      { name: '自建划船机', tier: '', part: '有氧', equip: '有氧', ref: '', ratio: 0, inc: 0 }
    ],
    exerciseBaselines: {
      '杠铃深蹲': { lastWeight: 80, lastTier: 'T1', equip: '杠铃', source: 'trained', lastDate: '2026-03-05', updatedAt: 100 },
      '哑铃侧平举': { lastWeight: 8, lastTier: 'T3', equip: '哑铃', source: 'manual', lastDate: '2026-03-05', updatedAt: 101 }
    }
  };

  const db = GZ.normalize(legacy);

  // 1. 当前计划 slots 与 changes 全部迁移至 role 且清理旧 tier 字段
  const expectedRoles = ['main', 'assist', 'accessory', 'cardio'];
  db.days[0].slots.forEach((s, i) => {
    assert.strictEqual(s.role, expectedRoles[i], `slot ${s.id} role 迁移错误`);
    assert.strictEqual(s.tier, undefined, `slot ${s.id} 不应残留旧 tier`);
    (s.changes || []).forEach((ch) => {
      assert.strictEqual(ch.role, expectedRoles[i], `slot ${s.id} change role 迁移错误`);
      assert.strictEqual(ch.tier, undefined, `slot ${s.id} change 不应残留旧 tier`);
    });
  });

  // 2. 暂停计划 snap.days[].slots[] 全部迁移至 role 且清理旧 tier 字段
  const paused = db.programs.find((p) => p.id === 'p-paused');
  assert.deepStrictEqual(paused.snap.days[0].slots.map((s) => s.role), ['main', 'assist', 'accessory']);
  paused.snap.days[0].slots.forEach((s) => assert.strictEqual(s.tier, undefined));

  // 3. records[].entries[id].slotTier -> slotRole 且清理旧 slotTier
  const ents = db.records[0].entries;
  assert.strictEqual(ents.D1_1.slotRole, 'main');
  assert.strictEqual(ents.D1_2.slotRole, 'assist');
  assert.strictEqual(ents.D1_3.slotRole, 'accessory');
  assert.strictEqual(ents.D1_4.slotRole, 'cardio');
  Object.keys(ents).forEach((k) => assert.strictEqual(ents[k].slotTier, undefined, `entry ${k} 不应残留旧 slotTier`));

  // 4. customLib[].tier -> role 且清理旧 tier（自定义动作不占四大项 main，自动归为 assist；空 tier 有氧归为 cardio）
  assert.strictEqual(db.customLib[0].role, 'assist');
  assert.strictEqual(db.customLib[0].tier, undefined);
  assert.strictEqual(db.customLib[1].role, 'cardio');
  assert.strictEqual(db.customLib[1].tier, undefined);

  // 5. exerciseBaselines[name].lastTier -> lastRole 且清理旧 lastTier
  assert.strictEqual(db.exerciseBaselines['杠铃深蹲'].lastRole, 'main');
  assert.strictEqual(db.exerciseBaselines['杠铃深蹲'].lastTier, undefined);
  assert.strictEqual(db.exerciseBaselines['哑铃侧平举'].lastRole, 'accessory');
  assert.strictEqual(db.exerciseBaselines['哑铃侧平举'].lastTier, undefined);

  // 6. 迁移后 replay / buildStats / buildTrain / Insight.detail 全部无损运行且非 GZCLP 零 T1/T2/T3 泄漏
  const st = GZ.buildStats(db);
  checkNoBadNumbers(st, 'legacy_migrated');
  assert.deepStrictEqual(st.profile.roles.map((r) => r.key), ['main', 'assist', 'accessory']);
  assert.deepStrictEqual(st.volume.stacks.map((x) => x.name), ['主项', '辅助', '孤立']);
  assert.strictEqual(st.cardio.totalMinutes, 35);
  st.prs.forEach((pr) => {
    assert.ok(!/\bT[123]\b/.test(pr.badge), '迁移后的非 GZCLP PR 不得泄漏 T1/T2/T3: ' + pr.badge);
  });
  const det = Insight.detail(db, '杠铃深蹲');
  assert.ok(det && det.n === 1 && det.roles.includes('main'));

  // 7. 幂等校验：二次 normalize(db) 结果完全一致
  const snapBefore = JSON.stringify(db);
  const db2 = GZ.normalize(JSON.parse(snapBefore));
  assert.strictEqual(JSON.stringify(db2), snapBefore, 'normalize(db) 角色迁移必须严格幂等');

  console.log('ok  旧 Schema 档案（tier/slotTier/lastTier/snap/changes/customLib）导入 normalize(db) 无损幂等迁移校验通过');
}

(async () => {
  testAll12Templates();
  testWaveDeloadAndRegressionAndSwap();
  testSyntheticCardioAndBodyweight();
  testLegacyTierArchiveMigration();
  await testWebPlanSwitching();
  console.log('trends verify ok');
})().catch((e) => { console.error(e); process.exit(1); });
