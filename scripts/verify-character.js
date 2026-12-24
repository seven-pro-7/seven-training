'use strict';

const assert = require('assert');
const G = require('../source/utils/engine');
const Character = require('../source/utils/character');
const { buildFocus } = require('../source/utils/review-focus');
const Art = require('../source/utils/character-art');
const Insight = require('../source/utils/insight');
const legacy = require('./legacy-program');

const today = '2026-06-17'; // 星期三；日期窗口不依赖执行机器时区。
const facts = (db, range) => Character.buildLifetime(db, range, undefined, today);
const plans = G.templateCatalog();
const fresh = () => G.normalize(G.defaults(false));
const event = dataset => ({ currentTarget: { dataset } });
const groups = (n, weight, reps = 8) => Array.from({ length: n }, () => ({ reps, weight }));
const best = db => Character.bestRecords(G.buildStats(db, undefined, today), today);
const summary = db => Character.planSummary(G.buildStats(db, undefined, today));
const journey = db => Character.planJourney(G.buildStats(db, undefined, today, { timeline: true }));
const focus = db => {
  const rp = G.replay(db);
  return buildFocus(rp, G.derivePlanProfile(db, rp), today);
};

function logDay(db, day, date) {
  const entries = {};
  let sets = 0;
  for (const it of G.buildTrain(db, { day, date }).items) {
    if (it.inputType === 'cardio') {
      entries[it.slotId] = { v: 35 };
      continue;
    }
    const reps = (it.scheme && it.scheme.repMax) || Number(it.reps) || 8;
    const w = it.weight || 0;
    const v = ['fixed', 'done', 'deload'].includes(it.inputType) ? '完成' : reps;
    entries[it.slotId] = { w, v, sets: Array(it.sets).fill(reps), groups: groups(it.sets, w, reps) };
    sets += it.sets;
  }
  G.saveRecord(db, { day, date, entries });
  return sets;
}

function verifyCatalog() {
  assert.strictEqual(facts(G.emptyProfile()).sessions, 0);
  for (const { id } of plans) {
    const db = fresh();
    G.startProgram(db, G.templateDef(db, id));
    assert.strictEqual(summary(db), null);
    assert.strictEqual(journey(db), null);
    assert.deepStrictEqual(focus(db), { rows: [], loads: [] });
    let sets = 0;
    db.days.forEach((day, i) => {
      sets += logDay(db, day.id, `2026-06-${10 + i}`);
      if (!i) {
        assert.strictEqual(facts(db).sessions, 1, id);
        assert.ok(!best(db).some(p => p.gain), `${id} 首练不能声称增长`);
        assert.match(summary(db).title, /第一练/, id);
        assert.strictEqual(journey(db).points.length, 1, id);
        assert.ok(focus(db).loads.every(load => !load.hasReference), id);
      }
    });
    const before = JSON.stringify(db);
    const data = facts(db);
    assert.strictEqual(data.sessions, db.days.length, id);
    assert.strictEqual(data.totalSets, sets, id);
    const { kpi } = G.buildStats(db);
    const history = journey(db);
    const recent = focus(db);
    assert.ok(recent.rows.length && recent.loads.length, id);
    assert.ok(recent.rows.every(r => r.results.length === 5 && r.results[4].state === r.last), id);
    assert.ok(recent.loads.every(load => !load.hasReference), `${id} 不同训练日之间不直接比较`);
    assert.doesNotMatch(JSON.stringify(recent), /NaN|undefined|Infinity/, id);
    assert.strictEqual(history.points.length, db.days.length, id);
    assert.strictEqual(history.metrics[0].value, kpi.sessions, id);
    assert.strictEqual(history.points.at(-1).rate, kpi.overallRate, id);
    assert.strictEqual(Math.round(history.points.at(-1).volumeKg), kpi.volumeKg, id);
    assert.strictEqual(data.volume, kpi.volumeKg, id);
    assert.strictEqual(data.reps, kpi.reps, id);
    assert.strictEqual(data.regions.length, 8);
    assert.strictEqual(data.training.axes.length, 6);
    assert.strictEqual(data.regions.reduce((s, a) => s + a.sets, 0), sets, id);
    assert.strictEqual(data.training.axes[5].value, db.days.length);
    assert.strictEqual(data.training.comparable, false, '首周不自比满格');
    assert.strictEqual(data.attendance.length, 84);
    assert.strictEqual(data.attendance[0].date, '2026-03-30');
    assert.strictEqual(data.attendance.filter(d => d.future).length, 4);
    const highlights = { summary: summary(db), records: best(db) };
    assert.ok(highlights.summary.text.includes(`训练 ${db.days.length} 次`), id);
    assert.ok(highlights.records.length > 0 && highlights.records.length <= 4);
    for (const pr of highlights.records) {
      const detail = Insight.detail(db, pr.name, null, pr);
      assert.ok(detail.points.some(p => p.sid === pr.recordId && p.unit === pr.unit && p.basis === pr.basis), id);
    }
    if (id !== 'gzclp') assert.doesNotMatch(JSON.stringify(highlights), /\bT[123]\b/);
    assert.doesNotMatch(JSON.stringify(highlights), /NaN|undefined|Infinity/);
    assert.strictEqual(JSON.stringify(db), before, `${id} 回放不得改写档案`);
  }
  console.log(`ok  ${plans.length} 套公开计划：首练、各训练日、雷达与部位组数、亮点来源及只读回放`);
}

function verifyHistory() {
  const partial = fresh();
  G.saveRecord(partial, { date: today, day: 'A1', entries: {
    A1_1: { v: 5, w: 60, groups: groups(1, 60, 5) }
  } });
  const single = G.buildStats(partial);
  assert.strictEqual(single.kpi.volumeKg, 300);
  assert.strictEqual(single.volume.stacks.find(r => r.key === 'main').data[0], 300);
  assert.strictEqual(facts(partial).volume, 300);
  assert.strictEqual(Insight.detail(partial, '杠铃深蹲').volume, 300);
  const db = fresh();
  const save = (date, entry, deload = false) => G.saveRecord(db, {
    day: 'A1', date, deload, entries: { A1_1: entry }
  });
  const first = save('2026-05-18', { v: 4, w: 40 });
  assert.strictEqual(facts(db).totalSets, 0, '末组记录不能补齐为计划组数');
  assert.strictEqual(facts(db).partial, true);
  save('2026-05-19', { v: 6, w: 45, groups: [{ reps: 0, weight: 100 }, ...groups(1, 45, 6)] });
  save('2026-05-20', { v: 0, groups: groups(2, 100, 0) });
  save('2026-05-21', { v: 3, skip: true, groups: groups(3, 100) });
  const swapped = save(today, { ex: '坐姿划船', w: 30, v: 8, groups: groups(2, 30) });
  save(today, { v: '完成', w: 80, groups: groups(1, 80) }, true);
  const recent = facts(db, '30');
  assert.strictEqual(recent.firstDate, '2026-05-19');
  assert.strictEqual(recent.sessions, 3);
  assert.strictEqual(recent.totalSets, 4);
  assert.strictEqual(recent.attendance.filter(d => d.trained).length, 2);
  const back = recent.regions.find(r => r.id === 'back');
  assert.strictEqual(back.plans[0].actions[0].records[0].id, swapped.id);
  const squat = () => G.buildStats(db).prs.find(pr => pr.name === '杠铃深蹲');
  assert.strictEqual(squat().wn, 45, '减载、跳过和零次组不更新纪录');
  assert.strictEqual(squat().previous, 40);
  assert.strictEqual(best(db)[0].gain, '5 kg');
  assert.strictEqual(Character.bestRecords(G.buildStats(db), '2026-06-18')[0].gain, '');
  const backfill = save('2026-04-01', { v: 5, w: 60, groups: groups(5, 60, 3) });
  assert.strictEqual(squat().previous, null);
  assert.strictEqual(facts(db).firstDate, backfill.date);
  G.deleteRecord(db, backfill.id);
  assert.strictEqual(facts(db).firstDate, first.date);
  assert.strictEqual(squat().previous, 40);
  const oldId = G.activePid(db);
  G.startProgram(db, G.templateDef(db, 'machine_two'));
  const day = db.days[0], slot = day.slots.find(s => s.name === '坐姿划船');
  G.saveRecord(db, { date: today, day: day.id,
    entries: { [slot.id]: { sets: [7, null, null], groups: groups(1, 30, 7) } } });
  const all = facts(db);
  assert.strictEqual(all.totalSets, 5, '未完成整项仍保留确认组');
  assert.strictEqual(G.buildStats(db).kpi.volumeKg, 210);
  const sources = all.regions.find(r => r.id === 'back').plans;
  assert.deepStrictEqual(sources.map(p => p.id).sort(), [oldId, G.activePid(db)].sort());
  assert.strictEqual(best(G.planView(db, oldId))[0].wn, 45);
  assert.deepStrictEqual(best(db), []);
  assert.strictEqual(all.days.at(-1).count, 3);
  console.log('ok  跨计划同名动作、部分完成、跳过、减载、换动作、补录与删除、30 天边界与同日出勤');
}

function custom(slots) {
  const db = fresh();
  G.startProgram(db, { template: 'custom', name: '自定义', progression: 'dual', params: { totalWeeks: 8 },
    days: [{ id: 'D', slots: slots.map((slot, i) => ({
      id: 's' + i, role: 'main', prog: 'dual', scheme: { sets: 3, repMin: 6, repMax: 10, weight: 0 }, ...slot
    })) }] });
  return db;
}

function verifyModalities() {
  const units = custom(['杠铃', '哑铃', '负重'].map(equip => ({ name: '自选划船', equip, prog: 'fixed' })));
  G.saveRecord(units, { day: 'D', date: today, entries: {
    s0: { v: '完成', w: 50 }, s1: { v: '完成', w: 20 }, s2: { v: '完成', w: 5 }
  } });
  const prs = G.buildStats(units).prs;
  assert.deepStrictEqual(prs.map(p => p.unit), ['kg 总重', 'kg 单只', 'kg 外加']);
  for (const pr of prs) {
    const detail = Insight.detail(units, pr.name, null, pr);
    assert.strictEqual(detail.n, 1);
    assert.strictEqual(detail.bestWeight.v, pr.wn);
  }
  const mixed = fresh();
  G.startProgram(mixed, legacy('liss3'));
  logDay(mixed, mixed.days[0].id, today);
  assert.ok(facts(mixed).totalSets && facts(mixed).cardioMinutes);
  assert.match(summary(mixed).text, /有氧/);
  assert.ok(journey(mixed).metrics.some(m => m.key === 'cardioMinutes'));
  assert.ok(journey(mixed).metrics.some(m => m.key === 'volumeKg' || m.key === 'reps'));
  assert.strictEqual(focus(mixed).loads.length, 2, '有氧与力量分开计算');
  const cardio = custom([{ name: '固定单车', equip: '有氧', prog: 'cardio', role: 'cardio', cardioMin: 30 }]);
  for (const v of [25, 45]) G.saveRecord(cardio, { day: 'D', date: today, entries: { s0: { v } } });
  const endurance = facts(cardio);
  assert.strictEqual(endurance.totalSets, 0);
  assert.strictEqual(endurance.weeklyMinutes.at(-1), 70);
  assert.strictEqual(best(cardio)[0].wn, 45);
  assert.match(summary(cardio).text, /有氧时长 70 分钟/);
  const ride = journey(cardio);
  assert.strictEqual(ride.points.length, 1, '同日两练只有一个日终点');
  assert.strictEqual(ride.points[0].sessions, 2);
  assert.strictEqual(ride.points[0].cardioMinutes, 70);
  assert.strictEqual(ride.metrics[1].unit, '分钟');
  const rides = focus(cardio).loads[0];
  assert.strictEqual(rides.unit, '分钟');
  assert.strictEqual(rides.bars.length, 2, '同日两练按单次显示');
  assert.strictEqual(rides.bars[1].baseline, rides.bars[0].amount);
  assert.strictEqual(Character.primaryMetric(endurance).unit, '分钟');
  const body = custom([{ name: '引体向上', equip: '自重' }]);
  const log = bw => G.saveRecord(body, { day: 'D', date: today, bw, entries: { s0: { v: 8, sets: [10, 9, 8] } } });
  log(null);
  assert.strictEqual(facts(body).reps, 27);
  assert.strictEqual(facts(body).totalSets, 3);
  assert.strictEqual(best(body)[0].basis, '总次数');
  const last = G.recordMetric({ name: '引体向上', equip: '自重', role: 'main', input: 8, workReps: 27 }, { v: 8 });
  assert.strictEqual(last.basis, '末组');
  assert.strictEqual(last.value, 8);
  assert.match(summary(body).text, /动作次数 27 次/);
  log(73);
  assert.strictEqual(journey(body).metrics[1].key, 'reps', '纯自重计划按动作次数显示历程');
  assert.strictEqual(focus(body).loads[0].bars[1].baseline, 27, '纯自重有无体重记录均可对比次数');
  assert.strictEqual(facts(body).volume, 73 * 27);
  console.log('ok  同名三种重量单位、历史混合计划、有氧与纯自重（含未记体重）');
  return { body, cardio };
}

function canvasSpy() {
  const texts = [];
  const ctx = new Proxy({
    measureText: t => ({ width: Array.from(t).length * 12 }),
    fillText: t => texts.push(t)
  }, { get: (target, key) => target[key] || (() => {}) });
  return { texts, getContext: () => ctx };
}

async function verifyPoster({ body, cardio }) {
  const profile = { name: '很长的微信昵称'.repeat(5), avatar: 'cloud://invalid', showWeight: true };
  const lifetime = Character.summary(facts(body), [
    { id: 'ratio-squat', kind: 'badge', title: '体重倍数' },
    { id: 'volume-1000', kind: 'badge', title: '累计吨位' },
    ...Array.from({ length: 5 }, (_, i) => ({ id: `count-${i}`, kind: 'badge', title: '已完成', desc: '73 kg' }))
  ]);
  assert.strictEqual(lifetime.showcase.length, 4);
  assert.ok(!lifetime.days && !lifetime.regions[0].plans);
  for (const theme of ['light', 'dark']) {
    const canvas = canvasSpy();
    Art.drawPoster(canvas, profile, lifetime, theme, null);
    assert.deepStrictEqual([canvas.width, canvas.height], [1080, 1440]);
    assert.ok(canvas.texts.includes('很') && canvas.texts.some(t => t.endsWith('…')));
    assert.doesNotMatch(canvas.texts.join(' '), /73 kg|1,971|体重|容量|累计吨位/);
  }
  const portrait = canvasSpy();
  Art.drawPoster(portrait, profile, Character.summary(facts(cardio), []), 'light', null);
  assert.ok(portrait.texts.includes('70 分钟'));
  let component, saves = 0, hidden = false;
  const pending = [], notices = [], menus = [];
  global.Component = c => { component = c; };
  global.wx = {
    cloud: { downloadFile: o => o.fail() },
    getAppBaseInfo: () => ({ SDKVersion: '3.8.2' }),
    showShareImageMenu: o => menus.push(o),
    hideTabBar: () => { hidden = true; }, showTabBar: () => { hidden = false; },
    canvasToTempFilePath: o => pending.push(o),
    saveImageToPhotosAlbum(o) {
      assert.strictEqual(o.filePath, 'dark.png');
      if (++saves === 1) o.fail({ errMsg: 'auth deny' });
      else o.success();
    },
    showToast: o => notices.push(o.title),
    showModal: o => o.success({ confirm: true }),
    openSetting: o => o.success({ authSetting: { 'scope.writePhotosAlbum': true } })
  };
  require('../source/components/character-sheet/character-sheet');
  const sheet = {
    ...component.methods, data: { ...component.data }, properties: { show: true, profile, lifetime },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    createSelectorQuery() {
      return { select() { return this; }, fields() { return this; }, exec(cb) { cb([{ node: canvasSpy() }]); } };
    }
  };
  component.lifetimes.ready.call(sheet);
  await new Promise(setImmediate);
  assert.ok(hidden && pending.length === 1);
  sheet.onTheme(event({ theme: 'dark' }));
  await new Promise(setImmediate);
  pending[1].success({ tempFilePath: 'dark.png' });
  pending[0].success({ tempFilePath: 'light.png' });
  assert.strictEqual(sheet.data.image, 'dark.png', '旧主题不得覆盖新图');
  sheet.onShare();
  assert.strictEqual(menus[0].path, 'dark.png');
  menus[0].fail({ errMsg: 'cancel' });
  assert.strictEqual(saves, 0);
  sheet.onSave();
  assert.strictEqual(saves, 2);
  assert.deepStrictEqual(notices, ['已保存到相册']);
  component.lifetimes.detached.call(sheet);
  sheet.onShare();
  assert.strictEqual(menus.length, 1);
  assert.strictEqual(hidden, false);
  console.log('ok  双主题、隐私、长昵称与头像失败、异步导出竞态、相册授权重试');
}

verifyCatalog();
verifyHistory();
verifyPoster(verifyModalities()).catch(err => { console.error(err); process.exitCode = 1; });
