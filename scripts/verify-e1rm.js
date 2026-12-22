/* 校验统一修正分段 Epley e1RM 公式（方案 A）、跨引擎/动作详情同口径、同周多练取峰值及哑铃单位 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const GZ = require(path.join(ROOT, 'source/utils/engine.js'));
const Insight = require(path.join(ROOT, 'source/utils/insight.js'));

function r1(v) { return Math.round(v * 10) / 10; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function testUnit() {
  // 1. estimateE1RM 基础边界与分段公式
  assert.strictEqual(GZ.estimateE1RM(0, 5), null);
  assert.strictEqual(GZ.estimateE1RM(-10, 5), null);
  assert.strictEqual(GZ.estimateE1RM(100, 0), null);
  assert.strictEqual(GZ.estimateE1RM(100, 0.5), null);

  // r = 1：直接等于当前重量，不虚高 3.33%
  assert.strictEqual(GZ.estimateE1RM(100, 1), 100);
  assert.strictEqual(GZ.estimateE1RM(82.5, 1), 82.5);

  // 2 <= r <= 10：标准 Epley w * (1 + r / 30)
  assert.strictEqual(r1(GZ.estimateE1RM(100, 2)), 106.7);
  assert.strictEqual(r1(GZ.estimateE1RM(100, 5)), 116.7);
  assert.strictEqual(r1(GZ.estimateE1RM(80, 10)), 106.7);
  assert.strictEqual(r1(GZ.estimateE1RM(100, 10)), 133.3);

  // 10 < r <= 15：每多 1 次按 +1.5% 衰减；超过 15 次封顶在 15 次
  assert.strictEqual(r1(GZ.estimateE1RM(100, 12)), 136.3);
  assert.strictEqual(r1(GZ.estimateE1RM(100, 15)), 140.8);
  assert.strictEqual(GZ.estimateE1RM(100, 18), GZ.estimateE1RM(100, 15));
  assert.strictEqual(GZ.estimateE1RM(60, 25), GZ.estimateE1RM(60, 15));
  assert.strictEqual(r1(GZ.estimateE1RM(60, 18)), 84.5);

  // 2. GZCLP T1：
  // 2a) 10×1+ 末组 1 次 -> 精确 100 kg（非 103.3 kg）
  var gzDb = GZ.normalize(GZ.defaults(false));
  var sqSlot = gzDb.days[0].slots[0];
  var res1 = GZ.PROGRESSIONS.gzclp.evaluate(sqSlot, { stage: '10×1+', weight: 100, fail: 0 }, { v: 1 }, gzDb.params, false);
  assert.strictEqual(res1.e1rm, 100);

  // 2b) 首周轻重量高次数 (60×18 = 84.5) 不会反超后续真力量 (80×5 = 93.3)，斜率为正
  GZ.saveRecord(gzDb, { date: '2026-04-01', day: 'A1', entries: { A1_1: { v: 18, w: 60 } } });
  GZ.saveRecord(gzDb, { date: '2026-04-08', day: 'A1', entries: { A1_1: { v: 5, w: 80 } } });
  var gzStats = GZ.buildStats(gzDb);
  var gzSq = gzStats.e1rm.find((x) => x.key === 'squat');
  assert.strictEqual(gzSq.best, '93.3');
  assert.strictEqual(gzSq.bestDate, '2026-04-08');
  assert.ok(Number(gzSq.slope) > 0, '真实加重趋势斜率应为正: ' + gzSq.slope);

  // 2c) 5×3+ 前 4 组完成 3 次，末组力竭只做 1 次（或 0 次），取当次最佳单组 100×3 = 110 kg
  var resFail1 = GZ.PROGRESSIONS.gzclp.evaluate(
    sqSlot,
    { stage: '5×3+', weight: 100, fail: 0 },
    { v: 1, groups: [{ reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 1, weight: 100 }] },
    gzDb.params,
    false
  );
  assert.strictEqual(resFail1.e1rm, 110);
  var resFail0 = GZ.PROGRESSIONS.gzclp.evaluate(
    sqSlot,
    { stage: '5×3+', weight: 100, fail: 0 },
    { v: 0, groups: [{ reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 3, weight: 100 }, { reps: 0, weight: 100 }] },
    gzDb.params,
    false
  );
  assert.strictEqual(resFail0.e1rm, 110);

  // 3. 5/3/1：W3 1+ 做 1 次不虚高；W1 5+ 做 18 次受 15 次衰减封顶；W4 减载不估
  var w531Db = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(w531Db, GZ.templateDef(w531Db, '531'));
  var wSlot = w531Db.days[0].slots[0];
  var w3Res = GZ.PROGRESSIONS.w531.evaluate(wSlot, { stage: '第3周', weight: 100, fail: 0 }, { v: 1 }, w531Db.params, false, 3);
  assert.strictEqual(w3Res.e1rm, w3Res.weight, '5/3/1 W3 1次应等于顶组重量');
  var w1Res = GZ.PROGRESSIONS.w531.evaluate(wSlot, { stage: '第1周', weight: 100, fail: 0 }, { v: 18 }, w531Db.params, false, 1);
  assert.strictEqual(w1Res.e1rm, GZ.estimateE1RM(w1Res.weight, 15));
  var w4Res = GZ.PROGRESSIONS.w531.evaluate(wSlot, { stage: '第4周', weight: 100, fail: 0 }, { v: 5 }, w531Db.params, false, 4);
  assert.strictEqual(w4Res.e1rm, null);

  // 4. 线性进阶（SL 5×5）：groups=[5,5,5,4,3] 时取最佳工作组 5 次，而不是末组 3 次
  var slDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(slDb, GZ.templateDef(slDb, 'sl5x5'));
  var slSlot = slDb.days[0].slots[0];
  var slFail = GZ.PROGRESSIONS.linear.evaluate(
    slSlot,
    { stage: '5×5', weight: 100, fail: 0 },
    { v: 3, miss: true, groups: [{ reps: 5, weight: 100 }, { reps: 5, weight: 100 }, { reps: 5, weight: 100 }, { reps: 4, weight: 100 }, { reps: 3, weight: 100 }] }
  );
  assert.strictEqual(r1(slFail.e1rm), 116.7);

  // 5. 同周多练（PPL / SL5x5）：series[0] 取本周最高 e1RM（不再丢弃第 2/3 次训练）
  var pplDb = GZ.normalize(GZ.defaults(false));
  GZ.startProgram(pplDb, GZ.templateDef(pplDb, 'ppl'));
  var pplPid = GZ.activeProgram(pplDb).id;
  pplDb.records.push({ id: 'e1_ga', programId: pplPid, date: '2026-04-01', day: 'GA', createdAt: 1, entries: { GA1: { v: 5, w: 80 } } });
  pplDb.records.push({ id: 'e1_gb', programId: pplPid, date: '2026-04-04', day: 'GB', createdAt: 2, entries: { GB1: { v: 6, w: 82.5 } } });
  var pplStats = GZ.buildStats(pplDb);
  var pplSq = pplStats.e1rm.find((x) => x.key === 'squat');
  assert.strictEqual(pplSq.best, '99');
  assert.strictEqual(r1(pplSq.series[0]), 99, '同周多练折线图应取本周最高值 99，而非首场 93.3');

  // 6. 双重进阶：趋势首页 buildStats 与 动作详情 GZInsight.detail 口径完全一致 + 哑铃单位「kg 单只」
  var phatDb = GZ.normalize(GZ.defaults(false));
  // 历史 PHAT 的 D51 为平板卧推，不能随新模板改为速度组。
  const oldPhat = GZ.templateDef(phatDb, 'phat');
  delete oldPhat.ruleVersion;
  oldPhat.days[4].slots[0] = {
    id: 'D51', name: '平板卧推', role: 'main', equip: '杠铃', lift: 'bench', prog: 'dual',
    init: { type: 'fixed', value: 40 }, scheme: { sets: 3, repMin: 8, repMax: 12, weight: 40, step: 2.5 }
  };
  GZ.startProgram(phatDb, oldPhat);
  var phatPid = GZ.activeProgram(phatDb).id;
  // D51 平板卧推 (3×8-12) 做 12/10/8 @ 100kg -> 最佳工作组 100×12 = 136.3
  phatDb.records.push({ id: 'ph_bp', programId: phatPid, date: '2026-04-05', day: 'D5', createdAt: 1, entries: { D51: { sets: [12, 10, 8], w: 100 } } });
  // D12 哑铃卧推 (3×3-5) 做 5/5/5 @ 24kg -> 28 kg 单只
  phatDb.records.push({ id: 'ph_db', programId: phatPid, date: '2026-04-06', day: 'D1', createdAt: 2, entries: { D12: { sets: [5, 5, 5], w: 24 } } });
  var phatStats = GZ.buildStats(phatDb);
  var phatBp = phatStats.e1rm.find((x) => x.key === 'bench');
  var phatBpDetail = Insight.detail(phatDb, '平板卧推');
  assert.strictEqual(phatBp.best, '136.3');
  assert.strictEqual(phatBpDetail.bestE1.v, 136.3, '趋势首页与动作详情页双重进阶 e1RM 必须完全一致');
  var phatDbLift = phatStats.e1rm.find((x) => x.name === '哑铃卧推');
  assert.ok(phatDbLift, 'PHAT 应包含哑铃卧推主项');
  assert.strictEqual(phatDbLift.unit, 'kg 单只');
  assert.strictEqual(phatDbLift.best, '28');

  console.log('ok  引擎 / Insight 分段 Epley e1RM 单元校验全部通过');
  return phatDb;
}

(async () => {
  testUnit();
  console.log('e1rm verify ok');
})().catch((e) => { console.error(e); process.exit(1); });
