#!/usr/bin/env node
'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const GZ = require('../source/utils/engine.js');
const Badges = require('../source/utils/badges.js');
const Share = require('../source/utils/share.js');
const Insight = require('../source/utils/insight.js');
const Weekly = require('../source/utils/weekly.js');
const Chart = require('../source/utils/chart.js');

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log('ok ', name);
  } catch (err) {
    failed++;
    console.error('FAIL', name);
    console.error(' ', err && err.stack ? err.stack : err);
  }
}

check('oneRM 迁入 BASE_KEYS，切换计划与编辑底座不改写已暂停 GZCLP 历史', () => {
  assert.ok(GZ.BASE_KEYS.includes('oneRM'));
  assert.ok(!GZ.PLAN_KEYS.includes('oneRM'));
  assert.ok(GZ.PLAN_KEYS.includes('planOneRM'));

  const db = GZ.normalize(GZ.defaults(false));
  const origBenchRM = db.params.oneRM.bench;
  const origBenchW = GZ.buildTrain(db, { day: 'A2' }).items[0].weight;
  GZ.saveRecord(db, { date: '2026-10-01', day: 'A2', entries: { A2_1: { v: 5 } } });
  const beforeReplayW = GZ.replay(db).sessions[0].items[0].weight;
  assert.strictEqual(beforeReplayW, origBenchW);

  const phul = GZ.templateDef(db, 'phul');
  GZ.startProgram(db, phul);
  db.params.oneRM.bench = 130;

  // 切回 GZCLP：底座 oneRM 保持 130，但 GZCLP 历史与起始重量由 planOneRM 冻结，不被改写
  GZ.switchProgram(db, GZ.LEGACY_PID);
  assert.strictEqual(db.params.oneRM.bench, 130);
  assert.strictEqual(db.params.planOneRM.bench, origBenchRM);
  assert.strictEqual(GZ.replay(db).sessions[0].items[0].weight, origBenchW);

  // 旧存档 snap.params.oneRM 迁移到 snap.params.planOneRM
  const legacy = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(legacy, GZ.templateDef(legacy, 'phul'));
  const gzProg = legacy.programs.find((p) => p.id === GZ.LEGACY_PID);
  gzProg.snap.params.oneRM = { bench: 90, squat: 120, deadlift: 140, ohp: 55 };
  delete gzProg.snap.params.planOneRM;
  const migrated = GZ.normalize(legacy);
  const gzMigrated = migrated.programs.find((p) => p.id === GZ.LEGACY_PID);
  assert.strictEqual(gzMigrated.snap.params.oneRM, undefined);
  assert.strictEqual(gzMigrated.snap.params.planOneRM.bench, 90);
});

check('templateDef 非 GZCLP 播种使用 liftRM（含更高 e1RM）', () => {
  const db = GZ.normalize(GZ.defaults(false));
  // 打出一个远高于默认 1RM 的深蹲 e1RM，且无深蹲基线手动锁定 → 测无基线的辅助动作前蹲
  GZ.saveRecord(db, { date: '2026-10-01', day: 'A1', entries: { A1_1: { v: 10, w: 120 } } });
  // 120*(1+10/30) = 160 > 默认 95；前蹲未记录基线，应按 liftRM(squat)=160 推算
  const phul = GZ.templateDef(db, 'phul');
  const frontSquat = phul.days.find((d) => d.id === 'LH').slots.find((s) => s.name === '前蹲');
  const expected = GZ.modelWeight(Object.assign({}, db.params, { oneRM: Object.assign({}, db.params.oneRM, { squat: 160 }) }), GZ.libFindIn(db, '前蹲'), 'T2').weight;
  assert.strictEqual(frontSquat.init.value, expected);
});

check('normalize 升级 daysVersion 时不覆写非 GZCLP 计划的训练日', () => {
  const db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, GZ.templateDef(db, 'phul'));
  const beforeIds = db.days.map((d) => d.id);
  const beforeSlots = db.days.map((d) => d.slots.map((s) => s.name));
  db.daysVersion = 7;
  const normalized = GZ.normalize(db);
  assert.deepStrictEqual(normalized.days.map((d) => d.id), beforeIds);
  assert.deepStrictEqual(normalized.days.map((d) => d.slots.map((s) => s.name)), beforeSlots);
});

check('同计划跨日相同动作+同进阶+同组次共用进阶链，且保护 PPL 主项/轻日边界', () => {
  // 1) nsb: NA1 深蹲 3×5+ 与 NC1 深蹲 3×5+ 共用，且 liftSlots 合并两日统计
  const dbNsb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbNsb, GZ.templateDef(dbNsb, 'nsb'));
  const na1Init = GZ.buildTrain(dbNsb, { day: 'NA' }).items[0].weight;
  GZ.saveRecord(dbNsb, { date: '2026-10-01', day: 'NA', entries: { NA1: { v: 5 } } });
  const nc1After = GZ.buildTrain(dbNsb, { day: 'NC' }).items[0].weight;
  assert.strictEqual(nc1After, na1Init + 2.5);
  GZ.saveRecord(dbNsb, { date: '2026-10-05', day: 'NC', entries: { NC1: { v: 6 } } });
  const statsNsb = GZ.buildStats(dbNsb);
  const squatE1 = statsNsb.e1rm.find((e) => e.key === 'squat');
  assert.strictEqual(squatE1.n, 2, 'nsb 深蹲 e1RM 应包含 NA 与 NC 两天记录');
  assert.strictEqual(squatE1.day, 'NA/NC');

  // 2) ppl: PA1 卧推(linear 5×5+) 与 PBL 卧推(dual 3×8–12) 严格隔离；GA1/GB1 深蹲共用；重复配件共用
  const dbPpl = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbPpl, GZ.templateDef(dbPpl, 'ppl'));
  const pa1W = GZ.buildTrain(dbPpl, { day: 'PA' }).items.find((x) => x.slotId === 'PA1').weight;
  const pblBefore = GZ.buildTrain(dbPpl, { day: 'PB' }).items.find((x) => x.slotId === 'PBL').weight;
  const paLatBefore = GZ.buildTrain(dbPpl, { day: 'PA' }).items.find((x) => x.name === '哑铃侧平举').weight;
  const paLatId = GZ.buildTrain(dbPpl, { day: 'PA' }).items.find((x) => x.name === '哑铃侧平举').slotId;
  GZ.saveRecord(dbPpl, {
    date: '2026-10-01',
    day: 'PA',
    entries: {
      PA1: { v: 5 },
      [paLatId]: { sets: [20, 20, 20] }
    }
  });
  const pblAfter = GZ.buildTrain(dbPpl, { day: 'PB' }).items.find((x) => x.slotId === 'PBL').weight;
  const pbLatAfter = GZ.buildTrain(dbPpl, { day: 'PB' }).items.find((x) => x.name === '哑铃侧平举').weight;
  assert.strictEqual(pblAfter, pblBefore, 'PPL PA1 卧推加重不得影响 PBL 轻日卧推');
  assert.ok(pbLatAfter > paLatBefore, 'PPL PA 与 PB 的同方案配件应共用进阶链');
  assert.strictEqual(GZ.replay(dbPpl).states.PA1.weight, pa1W + 2.5);

  const ga1W = GZ.buildTrain(dbPpl, { day: 'GA' }).items[0].weight;
  GZ.saveRecord(dbPpl, { date: '2026-10-03', day: 'GA', entries: { GA1: { v: 5 } } });
  const gb1W = GZ.buildTrain(dbPpl, { day: 'GB' }).items[0].weight;
  assert.strictEqual(gb1W, ga1W + 2.5, 'PPL GA1 与 GB1 深蹲应共用进阶链');
});

check('linear 规则文案已删除自适应表述，ath3 计划层级为 linear', () => {
  const linRules = JSON.stringify(GZ.progressionRules('linear'));
  assert.ok(!linRules.includes('自适应'), 'linear 规则速查不应出现自适应字样');
  assert.ok(linRules.includes('低于下限 2 次'), 'linear 辅助规则应与 dual 引擎一致');
  const db = GZ.normalize(GZ.defaults(false));
  const ath = GZ.templateDef(db, 'ath3');
  assert.strictEqual(ath.progression, 'linear');
  assert.strictEqual(ath.params.progression, 'linear');
});

check('5/3/1 BBB 未完成保留次数与容量，W4 减载与力量徽章口径正确', () => {
  const db = GZ.normalize(GZ.defaults(false));
  db.params.oneRM = { bench: 100, squat: 140, deadlift: 160, ohp: 60 };
  const def = GZ.templateDef(db, '531');
  assert.strictEqual(def.params.progression, 'w531');
  GZ.startProgram(db, def);

  // 第 1 周 F3 卧推：主项完成 85%×5+（80kg），BBB 5×10 未完成记 35 次
  GZ.saveRecord(db, {
    date: '2026-10-01',
    day: 'F3',
    entries: { F3M: { v: 6 }, F3B: { v: '未完成', reps: 35 } }
  });
  const sess1 = GZ.replay(db).sessions[0];
  const main1 = sess1.items[0], bbb1 = sess1.items[1];
  assert.strictEqual(main1.judgment, '纪录');
  assert.strictEqual(bbb1.judgment, '未完成');
  assert.strictEqual(bbb1.actualReps, 35);
  assert.strictEqual(bbb1.workReps, 35);
  assert.strictEqual(bbb1.volume, bbb1.weight * 35);
  assert.strictEqual(bbb1.nextWeight, bbb1.autoWeight);

  // 力量徽章应计入 5/3/1 的「完成」「纪录」
  const facts1 = Share.validSessions(GZ.replay(db));
  assert.strictEqual(facts1[0].lifts.bench, main1.weight);
  const bs1 = Share.badgeState(db);
  assert.ok(bs1.earned['lift-bench-60'], '5/3/1 卧推主项完成应解锁对应力量徽章');

  // 完成 W2/W3/W4，检查 W4 减载标记、adds 计数与不把 W4 60% 记为力量纪录
  GZ.saveRecord(db, { date: '2026-10-08', day: 'F3', entries: { F3M: { v: 3 }, F3B: { v: '完成' } } });
  GZ.saveRecord(db, { date: '2026-10-15', day: 'F3', entries: { F3M: { v: 1 }, F3B: { v: '完成' } } });
  GZ.saveRecord(db, { date: '2026-10-22', day: 'F3', entries: { F3M: { v: 5 }, F3B: { v: '完成' } } });
  const rp = GZ.replay(db);
  const w4Main = rp.sessions[3].items[0];
  assert.strictEqual(w4Main.waveDeload, true);
  assert.strictEqual(w4Main.judgment, '加重');
  const factsAll = Share.validSessions(rp);
  assert.strictEqual(factsAll[3].adds, 1, '5/3/1 W4 TM 加重应计入 adds');
  assert.strictEqual(factsAll[3].lifts.bench, undefined, '5/3/1 W4 60% 减载组不应写入 lifts');

  assert.strictEqual(GZ.isPlanDeloadWeek(4, db.params), true);
  assert.strictEqual(GZ.isPlanDeloadWeek(3, db.params), false);
  assert.strictEqual(GZ.buildPlan(db).rows[3].deload, true);
  assert.strictEqual(Weekly.build(db, 4).deload, true);
});

check('exerciseBaselines：防 BBB/W4/临时替换/同日轻组污染 + 跨次数区间 Epley 换算 + 删改重算', () => {
  const db = GZ.normalize(GZ.defaults(false));
  db.params.oneRM = { bench: 100, squat: 140, deadlift: 160, ohp: 60 };
  GZ.startProgram(db, GZ.templateDef(db, '531'));
  // W1 卧推主项 80×5，BBB 45×50：基线应记主项（~77.5/80）而不被 BBB 45kg 覆盖！
  GZ.saveRecord(db, { date: '2026-10-01', day: 'F3', entries: { F3M: { v: 5 }, F3B: { v: '完成' } } });
  const b1 = db.exerciseBaselines['平板卧推'];
  assert.ok(b1 && b1.lastWeight >= 75, 'BBB 50% TM 不得覆盖平板卧推基线：' + JSON.stringify(b1));
  assert.strictEqual(b1.lastReps, 5);
  assert.ok(b1.e1rm > b1.lastWeight);

  // 临时替换不得写入基线
  GZ.saveRecord(db, { date: '2026-10-02', day: 'F1', entries: { F1A1: { ex: '哑铃卧推', w: 12, sets: [10, 10, 10] } } });
  assert.strictEqual(db.exerciseBaselines['哑铃卧推'], undefined, '临时替换动作不应写入个人基线');

  // 跨次数区间 Epley 换算：基线 100kg × 3 次 → 3×8–12（目标 10 次）应自动降重换算，而 3×3–5（目标 4 次）保持原重
  const db2 = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(db2, { date: '2026-10-01', day: 'A2', entries: { A2_1: { v: 3, w: 100 } } });
  assert.strictEqual(db2.exerciseBaselines['平板卧推'].lastWeight, 100);
  assert.strictEqual(db2.exerciseBaselines['平板卧推'].lastReps, 3);
  const closeRec = GZ.recommendWeight(db2, '平板卧推', 'T1', { preferLast: false, targetReps: 4 });
  assert.strictEqual(closeRec.weight, 100);
  const highRepRec = GZ.recommendWeight(db2, '平板卧推', 'T2', { preferLast: false, targetReps: 10 });
  assert.ok(highRepRec.weight < 90 && highRepRec.weight >= 75, '5×3 基线播种 3×10 应按 Epley 降重，实际：' + highRepRec.weight);

  // 手动基线不受删记录影响；自动基线在删除唯一记录后被清空
  GZ.setBaseline(db2, '高位下拉', 55, { source: 'manual', date: '2026-10-01' });
  const recId = db2.records[0].id;
  GZ.deleteRecord(db2, recId);
  assert.strictEqual(db2.exerciseBaselines['平板卧推'], undefined, '删除唯一训练记录后自动基线应重算移除');
  assert.strictEqual(db2.exerciseBaselines['高位下拉'].lastWeight, 55, '手动基线不受删除记录影响');
});

check('dual 自重 step=0 低于下限时保持 0 kg，不跳成 2.5 kg', () => {
  const s = { id: 'AA3', tier: 'T2', name: '引体向上', equip: '自重', prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 10, step: 0 } };
  const r = GZ.PROGRESSIONS.dual.evaluate(s, { stage: '6–10', weight: 0, fail: 0 }, { sets: [3, 3, 3] }, GZ.defaultParams(), false);
  assert.strictEqual(r.judgment, '保持');
  assert.strictEqual(r.nextWeight, 0);
});

check('cut4 有氧日矩阵/周报、非 GZCLP amrapTarget、共享文案去 GZCLP 化', () => {
  const db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(db, GZ.templateDef(db, 'cut4'));
  const plan = GZ.buildPlan(db);
  assert.strictEqual(plan.rows[0].cells[1].isCardio, true);
  assert.strictEqual(plan.rows[0].cells[1].w, '40 分钟');
  assert.strictEqual(plan.rows[0].deload, false);

  GZ.saveRecord(db, { date: '2026-10-01', day: 'KB', entries: { KB1: { v: 40 } } });
  const rev = GZ.buildReview(db);
  assert.strictEqual(rev.weeks[0].t1[0].isCardio, true);
  assert.strictEqual(rev.weeks[0].t1[0].input, 40);

  // PHUL dual 不得落入 GZCLP amrapTarget=25/6
  const dbPhul = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbPhul, GZ.templateDef(dbPhul, 'phul'));
  const tr = GZ.buildTrain(dbPhul, { day: 'UP' });
  tr.items.forEach((it) => {
    assert.strictEqual(it.amrapTarget, null, it.name + ' dual 不应有 GZCLP amrapTarget');
  });

  // 文案脱敏检查
  GZ.LIB.forEach((row) => {
    assert.ok(!String(row[4]).includes('AMRAP'), 'LIB 说明不应写 GZCLP AMRAP 规则：' + row[1]);
  });
  Badges.defs().forEach((b) => {
    assert.ok(!b.desc.startsWith('T1 '), '徽章文案不应硬编码 T1：' + b.desc);
  });
  assert.ok(!Chart.presets.e1rm.toString().includes('T1 AMRAP'));

  // dual 自重动作趋势提示说「总次数」而非「末组次数」
  const dbBw = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(dbBw, GZ.templateDef(dbBw, 'ath3'));
  GZ.saveRecord(dbBw, { date: '2026-10-01', day: 'AA', entries: { AA3: { sets: [8, 8, 7] } } });
  const detail = Insight.detail(dbBw, '引体向上');
  assert.ok(detail.tip.includes('总次数'), 'dual 自重趋势提示应为总次数，实际：' + detail.tip);
});

check('clearRecords 默认仅清空当前计划，不伤及已暂停计划的记录', () => {
  const db = GZ.normalize(GZ.defaults(false));
  GZ.saveRecord(db, { date: '2026-10-01', day: 'A1', entries: { A1_1: { v: 5 } } });
  GZ.startProgram(db, GZ.templateDef(db, 'phul'));
  GZ.saveRecord(db, { date: '2026-10-02', day: 'UP', entries: { UP1: { sets: [5, 5, 5] } } });
  assert.strictEqual(db.records.length, 2);

  GZ.clearRecords(db);
  assert.strictEqual(db.records.length, 1);
  assert.strictEqual(GZ.recPid(db.records[0]), GZ.LEGACY_PID);
});

// ================= Browser E2E: 切计划保草稿 + 设置页去 GZCLP/去 Excel 恢复 + 仅清当前计划 =================
function findChrome() {
  for (const p of ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(p)) return p;
  }
  return 'google-chrome';
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const fp = path.join(ROOT, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]);
      if (!fs.existsSync(fp)) { res.writeHead(404); res.end(); return; }
      const ext = path.extname(fp);
      const ct = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'application/javascript' : ext === '.css' ? 'text/css' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': ct });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}
function connectCDP(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('open', () => resolve({
      send(method, params, sessionId) {
        return new Promise((res, rej) => {
          const cid = ++id;
          pending.set(cid, { res, rej });
          const payload = { id: cid, method, params: params || {} };
          if (sessionId) payload.sessionId = sessionId;
          ws.send(JSON.stringify(payload));
        });
      },
      close() { ws.close(); }
    }));
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message)); else res(m.result);
      }
    });
    ws.addEventListener('error', reject);
  });
}

async function runBrowserE2E() {
  const { srv, port } = await startServer();
  const cdpPort = 9335;
  const userDir = '/tmp/chrome-plan-indep-' + Date.now();
  const chrome = spawn(findChrome(), [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + userDir, 'about:blank'
  ], { stdio: 'ignore' });
  try {
    let wsUrl = null;
    for (let i = 0; i < 40 && !wsUrl; i++) {
      await sleep(150);
      try {
        const res = await fetch('http://127.0.0.1:' + cdpPort + '/json/version');
        const info = await res.json();
        wsUrl = info.webSocketDebuggerUrl;
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('Chrome CDP 未启动');
    const cdp = await connectCDP(wsUrl);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/index.html' }, sessionId);
    await sleep(1500);

    const script = `(async function () {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const q = (s) => document.querySelector(s);
      const click = (s) => { const el = q(s); if (!el) throw new Error('找不到 ' + s); el.click(); };
      const typeIn = (s, v) => {
        const el = q(s); if (!el) throw new Error('找不到 ' + s);
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };

      for (let i = 0; i < 30 && !q('.qm-item'); i++) await wait(100);
      if (!q('.qm-item')) throw new Error('首页未渲染');

      // 1) GZCLP 中写入一条已保存记录，并留下一份未提交草稿
      const db0 = JSON.parse(localStorage.getItem('training_db_v1'));
      window.GZ.saveRecord(db0, { date: '2026-10-01', day: 'A1', entries: { A1_1: { v: 5 } } });
      localStorage.setItem('training_db_v1', JSON.stringify(db0));
      location.reload();
      return 'RELOADED';
    })()`;
    await cdp.send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true }, sessionId);
    await sleep(1500);

    const script2 = `(async function () {
      window.confirm = () => true;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const q = (s) => document.querySelector(s);
      const click = (s) => { const el = q(s); if (!el) throw new Error('找不到 ' + s); el.click(); };
      const typeIn = (s, v) => {
        const el = q(s); if (!el) throw new Error('找不到 ' + s);
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };

      for (let i = 0; i < 30 && !q('.qm-item'); i++) await wait(100);
      // 1) 在 GZCLP 写未提交草稿
      click('[data-act=adjust]');
      await wait(80);
      typeIn('[data-act=bw]', '73.5');
      typeIn('[data-act=note]', 'GZCLP未提交草稿');
      await wait(50);
      click('[data-act=menuclose]');
      await wait(80);

      // 2) 去计划库开启 PHUL
      click('.tb-item[data-tab=plan]');
      await wait(120);
      click('[data-act=openlib]');
      await wait(120);
      click('[data-act=browse][data-id=phul]');
      await wait(120);
      click('[data-act=starttpl][data-id=phul]');
      await wait(150);

      // 切到训练页：PHUL 草稿应为空，不串入 GZCLP 的草稿
      click('.tb-item[data-tab=train]');
      await wait(120);
      if (localStorage.getItem('training_open_v1')) throw new Error('新开启 PHUL 不应继承 GZCLP 草稿');
      click('[data-act=adjust]');
      await wait(80);
      typeIn('[data-act=note]', 'PHUL未提交草稿');
      await wait(50);
      click('[data-act=menuclose]');
      await wait(80);

      // 3) 打开设置页：验证 PHUL 下不显示 TM / TM比例 / GZCLP 加重步幅 / 恢复 Excel 默认
      click('[data-act=me]');
      await wait(120);
      const txtBeforeAdv = document.body.innerText;
      if (txtBeforeAdv.includes('TM 比例')) throw new Error('PHUL 设置页不应显示 TM 比例');
      if (txtBeforeAdv.includes('恢复 Excel 默认')) throw new Error('Web 设置页不应再显示「恢复 Excel 默认」');
      if (!txtBeforeAdv.includes('清空当前计划记录')) throw new Error('清空按钮文案应为「清空当前计划记录」');
      click('[data-act=advtoggle]');
      await wait(100);
      const txtAfterAdv = document.body.innerText;
      if (txtAfterAdv.includes('T1 上肢') || txtAfterAdv.includes('T3 加重阈值')) {
        throw new Error('PHUL 高级设置不应显示 GZCLP 的 T1/T2/T3 加重步幅');
      }

      // 4) 写入一条 PHUL 记录并点击「清空当前计划记录」：确认仅清 PHUL，保留已暂停 GZCLP 记录
      const db1 = JSON.parse(localStorage.getItem('training_db_v1'));
      window.GZ.saveRecord(db1, { date: '2026-10-02', day: 'UP', entries: { UP1: { sets: [5, 5, 5] } } });
      localStorage.setItem('training_db_v1', JSON.stringify(db1));
      click('[data-act=clear]');
      await wait(120);
      const dbAfterClear = JSON.parse(localStorage.getItem('training_db_v1'));
      if (dbAfterClear.records.length !== 1 || window.GZ.recPid(dbAfterClear.records[0]) !== window.GZ.LEGACY_PID) {
        throw new Error('清空当前计划记录应保留已暂停的 GZCLP 记录：' + JSON.stringify(dbAfterClear.records));
      }

      // 5) 切回 GZCLP：验证 GZCLP 原先未提交的草稿完整恢复
      click('[data-act=meback]');
      await wait(100);
      click('.tb-item[data-tab=plan]');
      await wait(120);
      click('[data-act=openlib]');
      await wait(120);
      click('[data-act=browse][data-id=gzclp]');
      await wait(120);
      click('[data-act=resumetpl]');
      await wait(150);

      const restored = JSON.parse(localStorage.getItem('training_open_v1') || 'null');
      if (!restored || restored.bw !== '73.5' || restored.note !== 'GZCLP未提交草稿') {
        throw new Error('切回 GZCLP 后未提交草稿未恢复：' + JSON.stringify(restored));
      }
      return JSON.stringify({ ok: true, restoredBw: restored.bw, restoredNote: restored.note, remainingRecs: dbAfterClear.records.length });
    })()`;

    const res = await cdp.send('Runtime.evaluate', { expression: script2, awaitPromise: true, returnByValue: true }, sessionId);
    if (res.exceptionDetails) {
      throw new Error((res.exceptionDetails.exception && res.exceptionDetails.exception.description) || res.exceptionDetails.text);
    }
    const parsed = JSON.parse(res.result.value);
    assert.strictEqual(parsed.ok, true);
    console.log('ok  Web E2E：切计划独立草稿保活 + 非 GZCLP 设置去耦合 + 下架 Excel 恢复 + 仅清当前计划');
    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    srv.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
}

runBrowserE2E().then(() => {
  if (failed) {
    console.error('\n' + failed + ' failed');
    process.exit(1);
  }
  console.log('\nplan independence verify ok');
}).catch((err) => {
  console.error('FAIL Browser E2E:', err && err.stack ? err.stack : err);
  process.exit(1);
});
