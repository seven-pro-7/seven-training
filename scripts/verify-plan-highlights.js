'use strict';

const assert = require('node:assert/strict');
const G = require('../source/utils/engine');
const Character = require('../source/utils/character');
const store = require('../source/utils/store');
const legacy = require('./legacy-program');
const today = G.today();
const ago = n => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
const db = G.normalize(G.defaults(false));
const pid = G.activePid(db);
const fields = ({ title, value, unit, sub }) => [title, value, unit, sub];

assert.deepEqual(Character.planHighlights(G.buildStats(db)), []);
for (let i = 33; i >= 0; i--) {
  const groups = i ? [{ weight: 50, reps: 14 }] : [{ weight: 55, reps: 20 }, { weight: 50, reps: 8 }];
  G.saveRecord(db, { day: 'A1', date: ago(2 * i), entries: { A1_1: { v: 5, groups } } });
}
const vm = G.buildStats(db, undefined, today);
assert.deepEqual(G.buildStats(db, G.replay(db), today), vm, '复用回放不改变原有统计结果');
assert.deepEqual([vm.kpi.sessions, vm.kpi.recentSessions], [34, 14]);
assert.ok(!('planned' in vm.kpi) && !('progress' in vm.kpi));
const [power, load, quality] = Character.planHighlights(vm, today);
assert.deepEqual([power.tab, load.tab, quality.tab], ['power', 'load', 'quality']);
assert.deepEqual(fields(quality), ['训练次数', 34, '次', '近 4 周 · 周均 3.5 次']);
assert.deepEqual(fields(load), ['训练负荷', '24.6', '吨', '计划累计容量']);
assert.deepEqual(power.records[0], { ...vm.prs[0], gain: '5 kg' });
const review = G.buildReview(db);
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
  const [card] = Character.planHighlights({ ...vm, prs: [{ ...record, ...change }] }, today);
  assert.equal(card.records[0].gain, '');
}
const mixed = Character.planHighlights({
  ...vm, prs: [{ ...record, previous: null }, { ...record, kind: 'cardio', unit: '分钟', fullDate: ago(29) }],
  kpi: { ...vm.kpi, volumeKg: 450, cardioMinutes: 55 }
}, today);
assert.deepEqual(mixed[0].records.map(r => r.gain), ['5 分钟', '']);
assert.equal(mixed[1].unit, 'kg');
assert.match(mixed[1].sub, /有氧 55 分钟/);
function loadFor(mode, volumeKg, reps, cardioMinutes) {
  const [card] = Character.planHighlights({
    profile: { mode }, prs: [], kpi: { ...vm.kpi, volumeKg, reps, cardioMinutes }
  }, today);
  return fields(card);
}
assert.deepEqual(loadFor('bodyweight', 0, 27, 0), ['训练负荷', 27, '次', '计划累计发力']);
assert.deepEqual(loadFor('cardio', 0, 0, 70), ['训练负荷', 70, '分钟', '计划累计有氧']);

// 旧计划多一条跳过记录。新计划同日记下一个未完成整项的实记组。
G.saveRecord(db, { day: 'A1', date: today, entries: { A1_1: { skip: true } } });
G.startProgram(db, G.templateDef(db, 'machine_two'));
const day = db.days[0], slot = day.slots[0];
G.saveRecord(db, { day: day.id, date: today, entries: {
  [slot.id]: { sets: [7, null, null], groups: [{ weight: 30, reps: 7 }] }
} });
const event = dataset => ({ currentTarget: { dataset } });
const originalLoad = store.load;
let page;
try {
  store.load = () => db;
  global.Page = def => { page = { ...def, setData(patch) { Object.assign(this.data, patch); } }; };
  require('../source/pages/trend-detail/trend-detail');
  page.onLoad({ tab: 'quality', pid });
  const { kpiCards, vm: detail } = page.data;
  assert.equal(detail.kpi.sessions, 34, '全跳过的记录不计入练次');
  assert.match(G.buildReview(G.planView(db, pid)).insights[0].text, /已完成 34 次训练/);
  assert.equal(kpiCards[0].value, '34');
  assert.equal(kpiCards[0].unit, '次');
  assert.ok(!('progress' in kpiCards[0]));
  assert.deepEqual(kpiCards.slice(1), detail.kpi.cards.slice(1));
  page.onSwitchProgram(event({ id: G.activePid(db) }));
  assert.equal(page.data.kpiCards[0].value, '1');
  assert.match(page.data.kpiCards[0].sub, /第 1 轮/);
  page.onTab(event({ tab: 'muscle' }));
  assert.equal(page.data.sessions, 35);
  assert.equal(page.data.attendance.length, 84);
  assert.equal(page.data.trainedDays, 34);
  page.onRange(event({ range: '30' }));
  assert.equal(page.data.sessions, 16);
  assert.equal(page.data.trainedDays, 34, '近 30 天筛选不应截断近 12 周出勤');
  store.load = () => cyclic;
  page.onTab(event({ tab: 'quality' }));
  assert.deepEqual(page.data.kpiCards[0], {
    key: 'sessions', label: '训练次数', value: '1', unit: '次', sub: '近 4 周训练 1 次'
  });
} finally {
  if (page) page.onUnload();
  store.load = originalLoad;
  delete global.Page;
}
console.log('ok  计划双卡、近期增长、超出模板次数、历史计划与近 12 周出勤');
