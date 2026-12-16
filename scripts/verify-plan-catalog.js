// node scripts/verify-plan-catalog.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = require('../source/utils/plan-catalog');

// 浏览器必须能在没有引擎、require 或用户档案时读取完整标准模板。
const context = vm.createContext({ window: {} });
function load(name) {
  vm.runInContext(fs.readFileSync(require.resolve('../source/utils/' + name), 'utf8'), context);
}
load('plan-catalog');
assert.equal(JSON.stringify(context.window.PlanCatalog.plans), JSON.stringify(C.plans));
assert.equal(context.window.PlanCatalog.days('machine_two').length, 2);
assert.deepEqual(C.days('unknown'), []);
assert.deepEqual(C.days('constructor'), []);
load('engine');
const G = require('../source/utils/engine');
const Guide = require('../source/utils/exercise-guide');
const catalog = G.templateCatalog(), db = G.defaults(false);
assert.equal(JSON.stringify(context.window.GZ.templateCatalog()), JSON.stringify(catalog));
for (const id of ['chair_walk', 'walk_three', 'park_four', 'light_start', 'db_build', 'walk_easy', 'hybrid4', 'liss3']) {
  assert.equal(C.isPublished(id), false);
  assert.equal(G.templateDef(db, id), null);
  assert.ok(!catalog.some(c => c.id === id));
}
assert.equal(new Set(catalog.map(c => c.id)).size, catalog.length);
assert.equal(new Set(catalog.map(c => c.name)).size, catalog.length);
assert.deepEqual(C.filters.map(f => f.key),
  ['goal', 'experience', 'place', 'equipment', 'frequency', 'minutes', 'part', 'type']);

// 保留的经典力量计划不改进阶、周期、总周数以及各日动作数。
const originals = {
  gzclp: ['gzclp', 8, 8, '5555'], sl5x5: ['linear', 12, 12, '333'],
  greyskull: ['linear', 12, 12, '333'], '531': ['w531', 4, 16, '4444'],
  fierce5: ['linear', 8, 8, '555'], gbr: ['dual', 8, 8, '5555'],
  phul: ['dual', 12, 12, '5555'], phat: ['dual', 8, 8, '55555'],
  ppl: ['linear', 8, 8, '555555'], strongcurves: ['dual', 12, 12, '5555']
};
const minWeight = { 自重: 0, 有氧: 0, 哑铃: 1, 器械: 2.5, 杠铃: 10 };
const slotIds = new Set(), weekSignatures = new Set();
const lib = new Map(G.LIB.map(x => [x.name, x]));
function gearFor(ex) {
  if (ex.equip === '有氧') return ex.name === '步行' ? null : ex.name.startsWith('跑步机') ? '跑步机' : ex.name;
  if (ex.equip !== '自重') return ex.equip;
  if (/引体向上|悬垂举腿/.test(ex.name)) return '单杠';
  if (ex.name === '山羊挺身') return '器械';
  return null;
}
function checkSlot(slot) {
  assert.ok(!slotIds.has(slot.id), slot.id);
  slotIds.add(slot.id);
  const ex = lib.get(slot.name), sc = slot.scheme;
  assert.equal(slot.role, ex.role, slot.id);
  assert.equal(slot.equip, ex.equip, slot.id);
  assert.equal(slot.lift, G.LIFTS[ex.base] === slot.name ? ex.base : null, slot.id);
  assert.deepEqual(slot.init, { type: 'fixed', value: minWeight[ex.equip] }, slot.id);
  assert.equal(sc.weight, slot.init.value);
  assert.equal(G.restForSlot(slot), sc.rest);
  if (ex.equip === '有氧') {
    assert.equal(slot.prog, 'cardio');
    assert.ok(sc.minutes > 0 && Number.isInteger(sc.minutes));
    assert.equal(sc.rest, 0);
    return sc.minutes * 60;
  }
  assert.equal(slot.prog, 'dual');
  assert.equal(sc.step, ex.inc, slot.id);
  assert.ok(sc.rest >= 30 && sc.rest <= 180);
  assert.ok(Number.isInteger(sc.sets) && sc.sets >= 1);
  assert.ok(sc.repMin > 0 && sc.repMax > sc.repMin);
  // 按示范节奏和组次上限估算，组间完整休息。分腿蹲需两侧都做。
  const sides = slot.name === '哑铃分腿蹲' ? 2 : 1;
  return sc.sets * sc.repMax * Guide.get(slot.name).tempo * sides + (sc.sets - 1) * sc.rest;
}
for (const c of catalog) {
  assert.ok(c.name && c.blurb && c.easier && c.focus && c.minutes > 0 && c.reference && c.requirement, c.id);
  assert.ok(C.isPublished(c.id));
  assert.equal(c.days, `每周 ${c.frequency} 练`);
  assert.deepEqual(C.enrich(c), c);
  for (const f of C.filters) {
    if (f.key === 'minutes') continue;
    const values = [].concat(f.key === 'goal' ? c.goals : c[f.key]);
    assert.ok(values.length && values.every(v => f.options.some(o => o.value === v)), c.id + ': ' + f.key);
  }
  const def = G.templateDef(db, c.id);
  assert.equal(def.name, c.name);
  assert.equal(def.days.length, c.frequency);
  const exercises = def.days.flatMap(day => day.slots).map(slot => lib.get(slot.name));
  assert.ok(exercises.every(Boolean), c.id);
  assert.ok(exercises.every(x => !Guide.get(x.name).fallback), c.id);
  const required = new Set(exercises.map(gearFor).filter(Boolean));
  if (!required.size) required.add('无需器械');
  assert.deepEqual(new Set(c.equipment), required, c.id);
  if (c.place.includes('在家')) assert.deepEqual(c.equipment, ['哑铃']);
  const cardio = exercises.filter(x => x.equip === '有氧').length;
  assert.equal(c.type === '纯有氧', cardio === exercises.length, c.id);
  assert.equal(c.type === '力量与有氧', cardio > 0 && cardio < exercises.length, c.id);
  const names = def.days.map(d => d.slots.map(s => s.name));
  const signature = JSON.stringify(names);
  assert.ok(!weekSignatures.has(signature), c.name);
  weekSignatures.add(signature);
  if (originals[c.id]) {
    assert.deepEqual([def.progression, def.params.weeksPerCycle, def.params.totalWeeks,
      def.days.map(d => d.slots.length).join('')], originals[c.id], c.id);
    continue;
  }
  const days = C.days(c.id);
  assert.equal(def.progression, 'dual');
  assert.deepEqual(days.map(d => d.slots.map(s => s.name)), names);
  for (const [i, day] of days.entries()) {
    assert.equal(day.id, 'ABCDEF'[i]);
    assert.ok(day.name && day.slots.length);
    assert.deepEqual(def.days[i].slots.map(s => G.restForSlot(s)), day.slots.map(s => s.scheme.rest));
    assert.equal(new Set(names[i]).size, names[i].length, day.name);
    const seconds = day.slots.reduce((n, s) => n + checkSlot(s), 45 * (day.slots.length - 1));
    assert.ok(seconds + 240 <= c.minutes * 60, c.id + ': ' + day.name);
  }
  days[0].slots[0].scheme.rest = -1;
  days[0].slots[0].init.value = -1;
  const fresh = C.days(c.id)[0].slots[0];
  assert.ok(fresh.scheme.rest >= 0 && fresh.init.value >= 0, c.id);
}

// 检索与匹配共用同一份目录；不能调整模板、向档案写入推荐结果或修改调用方的筛选项。
const before = JSON.stringify({ db, catalog });
const ids = items => items.map(c => c.id);
assert.deepEqual(ids(C.search(catalog, '  strongLIFTS 5x5 ')), ['sl5x5']);
assert.deepEqual(ids(C.search(catalog, '5/3/1')), ['531']);
assert.ok(C.search(catalog, '居家 死虫式').some(c => c.id === 'posture_db'));
assert.deepEqual(C.search(catalog, '不存在的模板'), []);
for (const f of C.filters) {
  for (const option of f.options) {
    const results = C.search(catalog, '', { [f.key]: option.value });
    assert.ok(results.length, f.label + ': ' + option.label);
    assert.deepEqual(results, catalog.filter(c => f.key === 'minutes' ? c.minutes <= option.value :
      [].concat(f.key === 'goal' ? c.goals : c[f.key]).includes(option.value)));
  }
}
const home = Object.freeze({ place: '在家', equipment: ['哑铃'], frequency: 2, minutes: 30 });
const gym = { place: '健身房', equipment: ['器械', '哑铃', '单杠', '杠铃'], minutes: 60 };
const prefs = Object.freeze({ ...home, goal: 'muscle_gain', experience: '零基础', secondary: 'reshape', secondaryPart: '臀腿' });
const pick = C.match(catalog, prefs);
assert.deepEqual(ids(pick.matches), ['db_two']);
assert.deepEqual(C.match(catalog, { ...prefs, gender: 'female', tab: 1 }), pick);
assert.deepEqual(C.match(catalog, { ...prefs, gender: 'male', tab: 0 }), pick);
const trained = { ...gym, experience: '有经验', goal: 'strength', barbell: true, frequency: 4 };
const first = p => C.match(catalog, p).matches[0]?.id;
assert.equal(first(trained), 'gzclp');
assert.equal(first({ ...trained, frequency: 3 }), 'sl5x5');
assert.ok(['phul', 'gbr'].includes(first({ ...trained, goal: 'muscle_gain' })));
assert.ok(C.match(catalog, trained).askBarbell);
assert.ok(!C.match(catalog, { ...trained, minutes: 30 }).askBarbell);
assert.ok(!C.match(catalog, { ...trained, barbell: false }).matches.some(p => p.barbell));
assert.equal(first({ ...trained, experience: '零基础' }), 'machine_two');
assert.equal(first({ ...gym, experience: '有经验', frequency: 0 }), 'machine_two');
const unsure = C.match(catalog, { ...home, frequency: 0, minutes: 20, experience: '初学者' });
assert.deepEqual(unsure.matches, []);
assert.deepEqual(unsure.adjustments, [{ key: 'minutes', value: 25 }]);
const advanced = { ...trained, goal: 'muscle_gain', experience: '高阶训练者' };
assert.equal(first({ ...advanced, frequency: 5 }), 'phat');
assert.equal(first({ ...advanced, frequency: 6 }), 'ppl');
assert.equal(first({ ...home, equipment: ['弹力带'] }), undefined);
assert.equal(first({ ...home, goal: 'strength', frequency: 3, experience: '初学者' }), 'db_strength');
assert.equal(first({ ...home, ...C.intents.hips, frequency: 3, experience: '初学者' }), 'hips_db');
assert.equal(C.match(catalog, { ...home, intent: 'hips', ...C.intents.hips }).related.plan.id, 'db_two');
assert.deepEqual(C.match(catalog, { ...prefs, minutes: 20 }).adjustments, [{ key: 'minutes', value: 25 }]);
assert.deepEqual(C.match(catalog, { ...prefs, frequency: 1 }).adjustments, [{ key: 'frequency', value: 2 }]);
for (const level of ['初学者', '零基础']) assert.ok(!C.search(catalog, '', { experience: level }).some(c => c.barbell));
assert.deepEqual(C.match([], prefs).matches, []);

// 回放 162 组零基础条件及其他力量经验分组；主推与每一个「换一个」均验收。
const counts = { direct: 0, related: 0, adjust: 0, none: 0 };
for (const experience of ['零基础', '初学者', '有经验', '高阶训练者']) {
  for (const setup of [home, gym]) for (const frequency of [2, 3, 4]) for (const minutes of [30, 45, 60]) {
    for (const [intent, { goal, part }] of Object.entries(C.intents)) {
      const p = { ...setup, intent, goal, part, frequency, minutes, experience, barbell: ['有经验', '高阶训练者'].includes(experience) };
      const result = C.match(catalog, p);
      if (experience === '零基础') counts[result.matches.length ? 'direct' : result.related ? 'related' : result.adjustments.length ? 'adjust' : 'none']++;
      if (!part) assert.ok(result.matches.length, JSON.stringify(p));
      for (const c of result.matches) {
        assert.ok(c.goals.includes(goal) && (!part || [].concat(part).every(name => c.part.includes(name))), c.id);
      }
      for (const c of result.matches.concat(result.related ? [result.related.plan] : [])) {
        assert.ok(c.place.includes(p.place) && c.equipment.every(e => p.equipment.includes(e)));
        assert.ok(c.experience.includes(experience) && (!c.barbell || p.barbell));
        assert.ok(c.frequency <= frequency && c.minutes <= minutes);
      }
      for (const a of result.adjustments) assert.ok(first({ ...p, [a.key]: a.value }));
    }
  }
}
assert.equal(Object.values(counts).reduce((n, x) => n + x, 0), 162);
assert.equal(JSON.stringify({ db, catalog }), before);
console.log(`计划目录通过：${catalog.length} 套，零基础组合：`, counts);
