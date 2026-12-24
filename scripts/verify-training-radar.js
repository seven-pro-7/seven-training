'use strict';

const assert = require('assert').strict;
const G = require('../source/utils/engine');
const Goals = require('../source/utils/goals');
const Character = require('../source/utils/character');
const Radar = require('../source/utils/radar-art');

const today = '2026-06-17';
const ago = age => new Date(Date.parse(today + 'T00:00:00Z') - age * 86400000).toISOString().slice(0, 10);
const fresh = () => G.normalize(G.defaults(false));
const facts = (db, history) => Character.buildLifetime(db, 'all', history, today);
const counts = (db, pid = G.activePid(db)) => {
  const { sessions, recentSessions } = G.buildStats(G.planView(db, pid), undefined, today).kpi;
  return { sessions, recent: recentSessions };
};
const groups = (n, reps = 5) => Array.from({ length: n }, () => ({ reps }));
const axis = (data, id) => data.training.axes.find(a => a.id === id);
const bars = a => a.bars.map(({ name, value }) => [name, value]);
const log = (db, age, entry) => G.saveRecord(db, { date: ago(age), day: 'A1', entries: { A1_1: entry } });

function catalog() {
  const plans = G.templateCatalog();
  assert.equal(plans.length, 18);
  for (const { id } of plans) {
    const db = fresh();
    G.startProgram(db, G.templateDef(db, id));
    const pid = G.activePid(db);
    assert.deepEqual(counts(db, pid), { sessions: 0, recent: 0 });
    for (const age of [48, 8]) {
      db.days.forEach(({ id: day }, i) => {
        const date = ago(age - i), entries = {};
        for (const item of G.buildTrain(db, { date, day }).items) {
          const reps = (item.scheme && item.scheme.repMax) || Number(item.reps) || 8;
          const v = ['fixed', 'done', 'deload'].includes(item.inputType) ? '完成' : reps;
          entries[item.slotId] = item.inputType === 'cardio' ? { v: 30 }
            : { v, w: item.weight, sets: Array(item.sets).fill(reps), groups: groups(item.sets, reps) };
        }
        G.saveRecord(db, { day, date, entries });
      });
    }
    const before = JSON.stringify(db);
    const history = Goals.collectLifetime(db);
    const data = facts(db, history);
    const { axes, comparable } = data.training;
    assert.equal(comparable, true, id);
    assert.deepEqual(axes.map(a => a.id), ['push', 'pull', 'lower', 'growth', 'stamina', 'discipline']);
    assert.deepEqual(axes.map(a => a.label), ['推力', '拉力', '蹲力', '进阶', '容量', '自律']);
    assert.deepEqual(counts(db, pid), { sessions: 2 * db.days.length, recent: db.days.length }, id);
    assert.equal(axis(data, 'discipline').value, db.days.length, id);
    const recent = Character.buildLifetime(db, '28', history, today);
    assert.equal(Math.round(axis(data, 'stamina').value), recent.volume || recent.reps, id);
    assert.equal(axis(data, 'growth').value, recent.advances, id);
    assert.equal(axes.slice(0, 3).reduce((n, a) => n + a.value, 0),
      recent.totalSets - recent.regions.find(r => r.id === 'core').sets, id);
    for (const a of axes) {
      assert.ok(a.note && a.help && a.unit, id);
      if (a.weeks) {
        assert.equal(a.weeks.flatMap(w => w.days).length, 28);
        assert.equal(a.weeks.reduce((n, w) => n + w.count, 0), a.value);
      } else if (a.value) {
        assert.equal(a.bars[0].percent, 100);
        assert.ok(a.bars.every((b, i) => b.value > 0 && (!i || b.percent <= a.bars[i - 1].percent)));
        assert.ok(Math.abs(a.bars.reduce((sum, b) => sum + b.value, 0) - a.value) < 1e-6);
      }
      if (a.value == null) assert.equal(a.ratio, null, id);
      else assert.ok(a.peak >= a.value && a.value >= 0, id);
      if (a.ratio !== null) assert.equal(a.ratio, a.peak ? a.value / a.peak : 0, id);
    }
    assert.ok(!('training' in recent) && !('radar' in data));
    assert.equal(JSON.stringify(db), before, id);
  }
  console.log(`ok  ${plans.length} 套公开计划：全部训练日、六轴顺序、实记组、推进与发力、只读回放`);
}

function windows() {
  const empty = facts(G.emptyProfile()).training;
  assert.ok(!empty.comparable && empty.axes.every(a => a.value === null && a.ratio === null));
  assert.equal(empty.title, '');
  assert.deepEqual(empty.traits, []);
  const db = fresh();
  const save = (age, n) => log(db, age, { v: 5, groups: groups(n) });
  save(0, 2);
  save(27, 1);
  save(84, 20);
  save(-1, 25);
  const newUser = facts(db);
  assert.ok(!newUser.training.comparable && newUser.training.axes.every(a => a.value == null || !a.value || a.first));
  assert.equal(newUser.training.title, '');
  save(83, 1);
  save(56, 4);
  save(28, 2);
  const baseline = facts(db);
  assert.equal(axis(baseline, 'lower').peak, 5, '第 84 天仍参与峰值');
  const backfill = save(55, 5);
  const all = facts(db);
  // 最高窗口跨两个固定 28 天分段；相距 28 天不能落在同一个窗口。
  const lower = axis(all, 'lower');
  assert.deepEqual([lower.value, lower.peak, lower.ratio], [3, 9, 1 / 3]);
  assert.deepEqual(counts(db), { sessions: 7, recent: 2 });
  assert.equal(all.sessions, 7);
  G.deleteRecord(db, backfill.id);
  assert.deepEqual(facts(db).training, baseline.training);
  console.log('ok  空档案、参照不足、滚动峰值、日期边界、补录和删除');
}

function partial() {
  const db = fresh(), old = G.activePid(db);
  log(db, 1, { skip: true, v: 5, groups: groups(2) });
  log(db, 1, { v: 0, groups: groups(2, 0) });
  log(db, 32, { v: 5, groups: groups(2) });
  log(db, 0, { v: 8, ex: '平板卧推', groups: [{ reps: 8, weight: 40 }, { reps: 8, weight: 40 }] });
  log(db, 0, { v: 8, ex: '坐姿划船', groups: [{ reps: 8, weight: 30 }] });
  G.startProgram(db, G.templateDef(db, 'machine_two'));
  const d = db.days[0], row = d.slots.find(s => s.name === '坐姿划船');
  G.saveRecord(db, { day: d.id, date: today,
    entries: { [row.id]: { sets: [7, null, null], groups: [{ reps: 7, weight: 30 }, { reps: 0 }] } } });
  const data = facts(db);
  assert.deepEqual(counts(db, old), { sessions: 3, recent: 2 });
  assert.deepEqual(counts(db), { sessions: 1, recent: 1 });
  assert.deepEqual(data.training.axes.map(a => a.value), [2, 2, 0, 0, 16 * 40 + 15 * 30, 1]);
  assert.deepEqual(bars(axis(data, 'pull')), [['坐姿划船', 2]]);
  const weeks = axis(data, 'discipline').weeks;
  assert.deepEqual(weeks.map(w => w.count), [0, 0, 0, 1], '三次训练同日只点亮一天');
  assert.equal(weeks[0].range, '05/21 – 05/27');
  assert.deepEqual(weeks[3].days[6], { date: '06/17', trained: true });
  assert.equal(axis(data, 'lower').ratio, 0, '有历史但近期未练');
  assert.ok(axis(data, 'pull').first && axis(data, 'pull').ratio === 1, '有实绩但无往期参照用空心点');
  const legacy = fresh();
  log(legacy, 0, { v: 5, w: 60 });
  assert.equal(axis(facts(legacy), 'lower').value, null, '旧记录不能反推计划组数');
  console.log('ok  跨计划同日、部分实记、跳过、零次、替换和旧记录');
}

function breakdown() {
  const db = fresh();
  for (const [i, ex] of ['平板卧推', '坐姿哑铃推肩', '绳索三头屈伸'].entries()) {
    log(db, i, { v: 5, ex, groups: groups(3 - i) });
  }
  const swapped = facts(db);
  assert.deepEqual(bars(axis(swapped, 'push')), [['平板卧推', 3], ['坐姿哑铃推肩', 2], ['绳索三头屈伸', 1]]);
  assert.deepEqual(axis(swapped, 'push').bars.map(b => b.percent), [100, 66.7, 33.3]);
  assert.equal(axis(swapped, 'growth').value, null, '仅替换记录无可用判定');
  G.saveRecord(db, { date: today, day: 'B1', entries: {
    B1_1: { v: 5, groups: groups(5) }, B1_3: { v: '完成', groups: groups(3, 10) }
  } });
  G.startProgram(db, G.templateDef(db, '531'));
  const d = db.days[0];
  G.saveRecord(db, { date: today, day: d.id, entries: {
    [d.slots[0].id]: { v: 12, groups: [{ reps: 5 }, { reps: 5 }, { reps: 12 }] }
  } });
  const growth = axis(facts(db), 'growth');
  assert.equal(growth.value, 3);
  for (const j of ['加重', '纪录', '建议负重']) assert.ok(growth.bars.some(b => b.name === j && b.value === 1));
  console.log('ok  全部动作来源、跨计划分项进阶');
}

function modalities() {
  const db = fresh();
  G.startProgram(db, { template: 'custom', name: '耐力', progression: 'dual', params: {},
    days: [{ id: 'D', slots: [
      { id: 'c', name: '固定单车', role: 'cardio', equip: '有氧', prog: 'cardio', cardioMin: 30 },
      { id: 'b', name: '引体向上', role: 'main', equip: '自重', prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 10 } }
    ] }] });
  const ride = (age, v) => G.saveRecord(db, { day: 'D', date: ago(age), entries: { c: { v } } });
  ride(65, 90);
  ride(21, 20);
  ride(14, 15);
  ride(7, 10);
  ride(0, 15);
  ride(0, 0);
  const cardio = facts(db);
  assert.deepEqual(cardio.training.axes.map(a => a.value), [null, null, null, null, 60, 4]);
  assert.ok(cardio.training.axes.slice(0, 4).every(a => a.ratio === null));
  assert.equal(axis(cardio, 'stamina').unit, '分钟');
  assert.equal(axis(cardio, 'stamina').label, '容量');
  assert.equal(cardio.training.comparable, false);
  assert.deepEqual(bars(axis(cardio, 'stamina')), [['固定单车', 60]]);
  assert.equal(axis(cardio, 'stamina').ratio, 2 / 3);
  assert.equal(cardio.training.title, '有氧耐力型');
  assert.equal(cardio.training.traits.length, 2);
  G.saveRecord(db, { day: 'D', date: today, entries: { b: { sets: [10, 9, 8] }, c: { v: 35 } } });
  const mixed = facts(db);
  assert.equal(mixed.cardioMinutes, 185);
  assert.equal(axis(mixed, 'stamina').unit, '次');
  assert.equal(axis(mixed, 'stamina').value, 27);
  assert.deepEqual(bars(axis(mixed, 'stamina')), [['引体向上', 27]]);
  assert.equal(axis(mixed, 'growth').value, 0, '有判定未推进是 0 而非缺失');
  assert.equal(axis(mixed, 'stamina').first, true, '不能用分钟作为次数的参照');
  assert.equal(axis(mixed, 'pull').value, 3);
  logVolume();
  console.log('ok  容量按重量、次数和有氧时长分开比较');
}

function logVolume() {
  const db = fresh();
  log(db, 28, { v: 5, groups: [{ weight: 100, reps: 20 }] });
  log(db, 0, { v: 5, groups: [{ weight: 62.5, reps: 8 }, { weight: 50, reps: 12 }] });
  const a = axis(facts(db), 'stamina');
  assert.deepEqual([a.value, a.unit, a.ratio], [1100, 'kg', 0.55]);
  assert.deepEqual([a.display.number, a.display.unit], ['1.1', '吨']);
  assert.deepEqual(bars(a), [['杠铃深蹲', 1100]]);
}

function traits() {
  const db = fresh();
  for (const [i, age] of [60, 22, 12, 4].entries()) {
    const date = ago(age);
    G.saveRecord(db, { day: 'A1', date, deload: i === 3,
      createdAt: Date.parse(`${date}T${i ? '22' : '06'}:01:00+08:00`),
      entries: {
        A1_1: { v: 5, w: 40 + i * 5, groups: groups(5) },
        A1_2: { v: '完成', w: 60 + i * 5, groups: groups(3, 10) },
        A1_3: { v: '完成', w: 30 + i * 5, groups: groups(3, 10) }
      } });
  }
  G.startProgram(db, G.templateDef(db, 'machine_two'));
  const d = db.days[0];
  G.saveRecord(db, { day: d.id, date: today, entries: { [d.slots[0].id]: { sets: [8, 8, 8] } } });
  const history = Goals.collectLifetime(db);
  const honors = Goals.computeSurprises(db, history).list.map(s => ({ ...s, kind: 'surprise' }));
  assert.equal(honors.length, 8);
  const original = G.replayAll;
  G.replayAll = () => assert.fail('已有回放时不得再次 replayAll');
  try {
    const { buildHonors, buildGoalsHub } = require('../source/utils/stats-goals');
    assert.deepEqual(buildHonors(db, history), buildGoalsHub(db, history).honors, '首页与目标页使用同一份跨计划荣誉');
    const all = facts(db, history), before = JSON.stringify(all);
    const summary = Character.summary(all, [...honors, honors[0], { kind: 'badge', id: 'ratio-squat', desc: '体重 72 kg' }]);
    assert.equal(summary.training.title, '下肢主导型');
    assert.deepEqual(summary.training.traits.map(t => [t.title, t.sub]), [
      ['稳步攀升', '连续 3 练加重'], ['破晓开练', '清晨完成训练']
    ]);
    assert.ok(summary.training.traits[0].desc.includes(ago(12)));
    assert.ok(summary.training.traits[1].desc.includes(ago(60)));
    const withoutStreak = Character.summary(all, honors.filter(h => h.id !== 'surp-streak3-lift'));
    assert.ok(!withoutStreak.training.traits.some(t => t.title === '稳步攀升'));
    assert.ok(summary.training.traits.every(t => t.id && t.desc && t.sub && ['growth', 'sun', 'medal'].includes(t.icon)));
    const { training, ...poster } = summary;
    assert.ok(!('planCounts' in poster) && !('days' in poster) && !('traits' in poster));
    assert.doesNotMatch(JSON.stringify(training), /72 kg|recordId|programId|groups|个惊喜/);
    assert.doesNotMatch(JSON.stringify(poster), /72 kg|稳步攀升|连续 3 练加重/);
    assert.equal(JSON.stringify(all), before);
  } finally {
    G.replayAll = original;
  }
  console.log('ok  真实八项惊喜、称号与特性、复用回放、摘要隐私');
}

function firstLegWindow() {
  const db = fresh();
  // 早期有训练但没有可确认的腿部组数；仅本期记录了臀腿。
  log(db, 42, { v: 5, w: 40 });
  for (const [ex, n] of [['平板卧推', 84], ['坐姿划船', 75], ['杠铃深蹲', 29], ['臀推', 21], ['提踵', 11]]) {
    log(db, 1, { ex, v: 8, groups: groups(n, 8) });
  }
  log(db, 2, { v: 8, ex: '腿举', skip: true, groups: groups(10) });
  const { training } = facts(db);
  const lower = training.axes[2];
  assert.deepEqual(training.axes.slice(0, 3).map(a => a.value), [84, 75, 61]);
  assert.ok(training.comparable && lower.first && lower.ratio === 1);
  assert.deepEqual(bars(lower), [['杠铃深蹲', 29], ['臀推', 21], ['提踵', 11]]);
  assert.match(lower.note, /仅本期/);
  const dots = [];
  const ctx = {
    save() {}, restore() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    createLinearGradient() { return { addColorStop() {} }; }, stroke() {},
    arc(x, y, r) { this.point = { x, y, r }; }, fill() { dots.push({ ...this.point, color: this.fillStyle }); }
  };
  Radar.draw(ctx, 180, 156, training.axes, 1, 'lower');
  assert.ok(dots.some(p => p.x < 90 && p.y > 78 && p.r > 3 && p.color === '#FFFFFF'), '左下角必须实际画出臀腿空心点');
  log(db, 38, { v: 8, groups: groups(90) });
  const comparable = axis(facts(db), 'lower');
  assert.ok(!comparable.first && comparable.ratio === 61 / 90);
  console.log('ok  84/75/61 组：首次臀腿空心点、完整来源与补录后真实比例');
}

catalog();
firstLegWindow();
windows();
partial();
breakdown();
modalities();
traits();
