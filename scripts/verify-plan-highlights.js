'use strict';

const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const Character = require('../source/utils/character');
const Chart = require('../source/utils/chart');
const store = require('../source/utils/store');
const legacy = require('./legacy-program');
const today = G.today();
const ago = n => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
const db = G.normalize(G.defaults(false));
const pid = G.activePid(db);
assert.equal(Character.planSummary(G.buildStats(db)), null);
for (let i = 33; i >= 0; i--) {
  const groups = i ? [{ weight: 50, reps: 14 }] : [{ weight: 55, reps: 20 }, { weight: 50, reps: 8 }];
  G.saveRecord(db, { day: 'A1', date: ago(2 * i), entries: { A1_1: { v: 5, groups } } });
}
const vm = G.buildStats(db, undefined, today);
assert.deepEqual(G.buildStats(db, G.replay(db), today), vm, '复用回放不改变原有统计结果');
assert.deepEqual([vm.kpi.sessions, vm.kpi.recentSessions], [34, 14]);
assert.ok(!('planned' in vm.kpi) && !('progress' in vm.kpi));
assert.deepEqual(Character.planSummary(vm), {
  title: '训练次数持平，容量增加',
  text: '近 4 周训练 14 次，容量 10.6 吨，比前 4 周多 800 kg。平均每周训练 3.5 次，单次平均容量从 700 kg 变为 757.14 kg。'
});
assert.match(Character.planSummary(G.buildStats(db, undefined, ago(-56))).title, /近 4 周没有训练记录/);
assert.equal(vm.kpi.lastTrainingDate, today);
const old = G.normalize(G.defaults(false));
G.saveRecord(old, { day: 'A1', date: ago(32), entries: { A1_1: { v: 5 } } });
G.saveRecord(old, { day: 'A1', date: ago(1), entries: { A1_1: { skip: true } } });
G.saveRecord(old, { day: 'A1', date: ago(-1), entries: { A1_1: { v: 5 } } });
assert.equal(G.buildStats(old, undefined, today).kpi.lastTrainingDate, ago(32), '跳过和未来记录不改变上次训练日期');
assert.ok(!vm.timeline, '首页统计无需生成时间轴');
const history = raw => Character.planJourney(G.buildStats(raw, undefined, today, { timeline: true }));
assert.deepEqual(history(old).points.map(p => p.date), [ago(32)]);
const missed = G.normalize(G.defaults(false));
G.saveRecord(missed, { day: 'A1', date: ago(7), entries: { A1_1: { v: 5 } } });
G.saveRecord(missed, { day: 'A1', date: today, entries: { A1_1: { v: 0, groups: [{ weight: 50, reps: 0 }] } } });
const attempt = history(missed);
assert.equal(attempt.longest, 1, '只有零次未完成不能延续活跃周');
assert.equal(attempt.points.at(-1).judgedOnly, true);
assert.equal(attempt.points.at(-1).sessions, 1);
assert.equal(attempt.points.at(-1).rate, 50, '末次未完成的判定仍与导览达标率一致');
const journey = history(db);
assert.equal(journey.points.at(-1).sessions, 34);
assert.equal(journey.metrics[1].divisor, 1000);
assert.equal(journey.metrics[1].value, '24.6', '34 次总量 33 × 700 + 1500 kg，不能用近 4 周的 10.6 吨替代');
assert.equal(journey.metrics[1].peakDate, today);
assert.equal(journey.notes.volumeKg.title, '单日最高容量 1.5 吨');
assert.equal(journey.notes.rate.title, `${vm.kpi.judgedCount} 项动作记录中，${vm.kpi.hitCount} 项达标`);
const gap = Character.planJourney({
  ...vm, timeline: ['2025-12-28', '2025-12-29', '2026-01-05', '2026-01-26'].map((date, i) => ({ date, sessions: i + 1 }))
});
assert.equal(gap.longest, 3, '跨年按周一换周，断练后不续接');
function plot(data, metric) {
  const labels = [], lines = [];
  const ctx = new Proxy({
    createLinearGradient: () => ({ addColorStop() {} }),
    lineTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); lines.push([x, y]); },
    fillText(t, x, y) { assert.ok(x >= 0 && x <= 244 && y >= 0 && y <= 144); labels.push(t); }
  }, { get: (target, key) => target[key] || (() => {}) });
  Chart.presets.journey(ctx, 244, 144, data.points, metric, 1);
  return { labels, lines };
}
assert.ok(plot(journey, journey.metrics[0]).labels.includes('第 10 练'));
for (const metric of journey.metrics) plot(journey, metric);
const gapPlot = plot(gap, gap.metrics[0]);
assert.ok(gapPlot.labels.includes('2026/01/26'));
const steps = gapPlot.lines.slice(-8);
assert.ok(steps[4][0] - steps[2][0] > 2 * (steps[2][0] - steps[0][0]), '横轴保留真实的训练间隔');
assert.equal(steps[3][1], steps[4][1], '休息时不插值增长');
assert.equal(plot(history(old), journey.metrics[0]).labels.filter(t => t.includes('/')).length, 1);
assert.deepEqual(vm.kpi.periods.map(p => p.volumeKg), [10600, 9800]);
assert.deepEqual(Character.bestRecords(vm, today)[0], { ...vm.prs[0], gain: '5 kg' });
const review = G.buildReview(db);
assert.match(review.recap.metrics[2].label, /^本[周轮]负荷$/);
assert.match(review.insights[0].text, /已完成 34 次训练/);
assert.ok(review.recap.actions.every(a => !a.text.startsWith('已完成 34')));
const cyclic = G.emptyProfile();
G.startProgram(cyclic, legacy('liss3'));
G.saveRecord(cyclic, { day: 'LA3', date: today, entries: { LA35: { v: 25 } } });
assert.equal(G.buildStats(cyclic).kpi.cards[0].unit, '次');
assert.match(G.buildReview(cyclic).insights[0].text, /已完成 1 次训练，/);

// 上一次纪录可早于窗口；不能用首次、过期、未来或持平的值宣称突破。
const record = vm.prs[0];
for (const change of [{ previous: null }, { previous: record.wn }, { fullDate: ago(30) }, { fullDate: ago(-1) }]) {
  const [best] = Character.bestRecords({ ...vm, prs: [{ ...record, ...change }] }, today);
  assert.equal(best.gain, '');
}
const mixed = {
  ...vm, prs: [{ ...record, previous: null }, { ...record, kind: 'cardio', unit: '分钟', fullDate: ago(29) }],
  kpi: { ...vm.kpi, periods: [{ sessions: 1, volumeKg: 450, cardioMinutes: 55 }, { sessions: 2 }] }
};
assert.deepEqual(Character.bestRecords(mixed, today).map(r => r.gain), ['5 分钟', '']);
assert.match(Character.planSummary(mixed).title, /少练了 1 次/);
assert.match(Character.planSummary(mixed).text, /450 kg，另有有氧 55 分钟/);
function firstSummary(mode, volumeKg, reps, cardioMinutes) {
  return Character.planSummary({
    profile: { mode }, kpi: { sessions: 1, periods: [{ sessions: 1, volumeKg, reps, cardioMinutes }, { sessions: 0 }] }
  });
}
assert.match(firstSummary('bodyweight', 0, 27, 0).text, /动作次数 27 次/);
assert.match(firstSummary('cardio', 0, 0, 70).text, /有氧时长 70 分钟/);
assert.match(firstSummary('strength', 2500, 50, 0).title, /第一练/);

// 旧计划多一条跳过记录。新计划同日记下一个未完成整项的实记组。
G.saveRecord(db, { day: 'A1', date: today, entries: { A1_1: { skip: true } } });
G.startProgram(db, G.templateDef(db, 'machine_two'));
const day = db.days[0], slot = day.slots[0];
G.saveRecord(db, { day: day.id, date: today, entries: {
  [slot.id]: { sets: [7, null, null], groups: [{ weight: 30, reps: 7 }] }
} });
const event = dataset => ({ currentTarget: { dataset } });
const originalLoad = store.load;
let definition, page, title, url;
function open(opts) {
  if (page) page.onUnload();
  title = '';
  page = {
    ...definition, data: { ...definition.data }, draws: [],
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    drawChart(id, draw) {
      let strokes = 0;
      const ctx = new Proxy({
        measureText: t => ({ width: String(t).length * 8 }),
        createLinearGradient: () => ({ addColorStop() {} }),
        stroke() { strokes++; }
      }, { get: (target, key) => target[key] || (() => {}) });
      draw(ctx, 310, 180, 1);
      assert.ok(strokes, `${id} 应绘制图形`);
      this.draws.push(id);
    }
  };
  page.onLoad(opts);
  page.onShow();
  return page.data;
}
try {
  store.load = () => db;
  global.wx = {
    setNavigationBarTitle(opts) { title = opts.title; },
    navigateTo(opts) { url = opts.url; }
  };
  global.Page = def => { definition = def; };
  require('../source/pages/stats/stats');
  const guide = (raw, viewPid) => definition.planData.call({ viewPid }, raw).planGuide;
  assert.equal(guide(db, pid).position, `上次训练 ${today.replace(/-/g, '.')}`, '历史计划不提示下一轮');
  assert.equal(guide(db, pid).sessions, 34);
  assert.equal(guide(db).sessions, 1);
  assert.equal(guide(old).recentSessions, 0);
  for (const { id } of G.templateCatalog()) {
    const plan = G.normalize(G.defaults(false));
    G.startProgram(plan, G.templateDef(plan, id));
    assert.equal(guide(plan), null, id);
    for (const [i, d] of plan.days.entries()) {
      const s = d.slots[0];
      G.saveRecord(plan, { day: d.id, date: today, entries: {
        [s.id]: { v: 8, groups: [{ weight: 20, reps: 8 }] }
      } });
      const card = guide(plan);
      const left = plan.days.length - i - 1;
      assert.equal(card.position, `第 ${left ? 1 : 2} 轮 · 剩余 ${left || plan.days.length} 个训练日`, id);
      assert.equal(card.sessions, i + 1, id);
      assert.equal(card.recentSessions, i + 1, id);
    }
  }
  require('../source/pages/trend-detail/trend-detail');
  const { vm: detail, readOnly, roleRates } = open({ tab: 'quality', pid });
  assert.equal(title, '训练达标');
  assert.equal(readOnly, true);
  assert.ok(!page.onSwitchProgram && !page.onTab && !('kpiCards' in page.data));
  assert.ok(roleRates.length && roleRates.every(r => r.rate === detail.kpi.roleRates[r.key]));
  assert.deepEqual(page.draws, ['pie']);
  assert.equal(detail.kpi.sessions, 34, '全跳过的记录不计入练次');
  assert.match(G.buildReview(G.planView(db, pid)).insights[0].text, /已完成 34 次训练/);

  const best = open({ tab: 'power', pid });
  assert.equal(title, '个人最佳');
  assert.ok(best.hasE1Chart && best.hasWeightChart && !best.chartsOpen);
  assert.deepEqual(page.draws, []);
  page.openExDetail(event(best.vm.prs[0]));
  assert.equal(url, Character.exerciseUrl(record, pid));
  page.togglePowerCharts();
  assert.deepEqual(page.draws, ['e1', 'wt']);
  page.togglePowerCharts();
  page.onHide();
  page.onShow();
  assert.deepEqual(page.draws, ['e1', 'wt'], '收起后返回页面不应查询已卸载的画布');

  assert.equal(open({ tab: 'load', pid }).load.volume, '第 34 周 1500 kg · 第 33 周 700 kg');
  assert.equal(title, '训练负荷');
  assert.ok(page.draws.includes('vol'));
  const current = open({ tab: 'load', pid: G.activePid(db) });
  assert.equal(current.vm.kpi.sessions, 1);
  assert.equal(current.load.volume, '第 1 轮 210 kg', '按实记组统计，不补足处方组数');
  assert.equal(open({ tab: 'load', pid: 'missing' }).vm, null);
  assert.ok(page.data.planMissing && page.data.viewPid === 'missing', '不能改看当前计划');

  open({ tab: 'muscle', range: '28' });
  assert.equal(title, '部位分布');
  assert.equal(page.data.sessions, 15, '近 4 周包含今天，不包含 28 天前');
  assert.equal(page.data.attendance.length + page.data.days.length, 0);
  page.onRange(event({ range: 'all' }));
  assert.equal(page.data.sessions, 35);
  page.onRange(event({ range: '28' }));
  assert.equal(page.data.sessions, 15);

  // 一条刚好落在首周周一，一条在前一天。翻页后也不能超出点阵范围。
  const firstMonday = 77 + (new Date(today).getUTCDay() + 6) % 7;
  for (const age of [firstMonday + 1, firstMonday]) {
    G.saveRecord(db, { day: day.id, date: ago(age), entries: { [slot.id]: { sets: [7, 7, 7] } } });
  }
  open({ tab: 'attendance', pid, range: '28' });
  assert.equal(title, '近 12 周出勤');
  assert.equal(page.data.attendance.length, 84);
  assert.equal(page.data.weeks.length, 12);
  assert.equal(page.data.weeks.reduce((n, w) => n + w.count, 0), 35);
  assert.equal(page.data.trainedDays, 35);
  assert.ok(page.data.hasMoreDays);
  page.moreDays();
  assert.equal(page.data.hasMoreDays, false);
  const dates = page.data.attendance.filter(d => d.trained).map(d => d.date).reverse();
  assert.deepEqual(page.data.days.map(d => d.date), dates);
  assert.equal(dates.at(-1), ago(firstMonday));
  assert.equal(page.data.days[0].count, 2, '同一天不同计划分开列出，出勤只算一天');
  for (const source of page.data.days[0].records) {
    page.openSession(event(source));
    assert.equal(url, `/pages/session-detail/session-detail?id=${source.id}&pid=${source.pid}`);
  }

  store.load = () => cyclic;
  assert.equal(open({ tab: 'load' }).load.cardio, '第 1 周 25 分钟');
  assert.ok(page.draws.includes('cardio'));
  G.startProgram(cyclic, {
    name: '自重', progression: 'dual',
    days: [{ id: 'B', slots: [{ id: 'pull', role: 'main', name: '引体向上', equip: '自重',
      prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 10 } }] }]
  });
  cyclic.params.bodyWeight = 0;
  G.saveRecord(cyclic, { day: 'B', date: today, entries: { pull: { sets: [8, 7, 6] } } });
  page.refresh();
  assert.equal(page.data.load.cardio, '第 1 周 25 分钟', '当前计划变更时仍看原计划');
  assert.match(open({ tab: 'load' }).load.body, /21 次$/);
  assert.equal(page.data.load.volume, '');
} finally {
  if (page) page.onUnload();
  store.load = originalLoad;
  delete global.Page;
  delete global.wx;
}
console.log('ok  计划导览与跨轮、复盘解读、历史计划、按需曲线、近 4 周部位与近 12 周出勤');
