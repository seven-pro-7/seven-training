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
assert.equal(context.window.PlanCatalog.days('light_start').length, 3);
assert.deepEqual(C.days('unknown'), []);
assert.deepEqual(C.days('constructor'), []);
load('engine');
const G = require('../source/utils/engine');
const Guide = require('../source/utils/exercise-guide');
const catalog = G.templateCatalog(), db = G.defaults(false);
assert.equal(JSON.stringify(context.window.GZ.templateCatalog()), JSON.stringify(catalog));
assert.equal(catalog.length, 44);
assert.equal(C.plans.length, 32);
assert.equal(new Set(catalog.map(c => c.id)).size, catalog.length);
assert.equal(new Set(catalog.map(c => c.name)).size, catalog.length);
const counts = {};
for (const c of C.plans) counts[c.goals[0]] = (counts[c.goals[0]] || 0) + 1;
assert.deepEqual(counts, { fat_loss: 6, muscle_gain: 5, reshape: 8, posture: 5, health: 5, strength: 3 });
assert.deepEqual(C.filters.map(f => f.key),
  ['goal', 'experience', 'place', 'equipment', 'frequency', 'minutes', 'part', 'type']);

// 原有 12 套的进阶、周期、总周数以及各日动作数。
const originals = {
  gzclp: ['gzclp', 8, 8, '5555'], sl5x5: ['linear', 12, 12, '333'],
  greyskull: ['linear', 12, 12, '333'], '531': ['w531', 4, 16, '4444'],
  fierce5: ['linear', 8, 8, '555'], gbr: ['dual', 8, 8, '5555'],
  phul: ['dual', 12, 12, '5555'], phat: ['dual', 8, 8, '55555'],
  ppl: ['linear', 8, 8, '555555'], strongcurves: ['dual', 12, 12, '5555'],
  liss3: ['dual', 8, 8, '555'], hybrid4: ['dual', 8, 8, '5151']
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
  assert.ok(c.name && c.blurb && c.easier && c.focus && c.minutes > 0, c.id);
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
  if (c.place.includes('居家徒手')) assert.deepEqual(c.equipment, ['无需器械']);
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
    assert.ok(seconds <= c.minutes * 60, c.id + ': ' + day.name);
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
assert.ok(C.search(catalog, '圆肩 死虫式').some(c => c.id === 'light_start'));
assert.deepEqual(C.search(catalog, '不存在的模板'), []);
for (const f of C.filters) {
  for (const option of f.options) {
    const results = C.search(catalog, '', { [f.key]: option.value });
    assert.ok(results.length, f.label + ': ' + option.label);
    assert.deepEqual(results, catalog.filter(c => f.key === 'minutes' ? c.minutes <= option.value :
      [].concat(f.key === 'goal' ? c.goals : c[f.key]).includes(option.value)));
  }
}
const home = Object.freeze({ place: '居家徒手', frequency: 3, minutes: 15 });
const prefs = Object.freeze({ ...home, goal: 'posture', experience: '零基础', secondary: 'reshape',
  part: '肩背', secondaryPart: '臀腿' });
const pick = C.match(catalog, prefs);
assert.equal(pick.matches[0].id, 'light_start');
assert.ok(pick.matches.length > 1);
assert.deepEqual(C.days('light_start')[0].slots.map(s => s.name), ['肩背活动', '靠墙俯卧撑', '臀桥', '死虫式']);
assert.deepEqual(new Set(pick.matches), new Set(C.search(catalog, '', home)));
assert.deepEqual(C.match(catalog, { ...prefs, gender: 'female', tab: 1 }), pick);
assert.deepEqual(C.match(catalog, { ...prefs, gender: 'male', tab: 0 }), pick);
assert.deepEqual(ids(C.search(catalog, '肩背', { ...prefs, type: '身体控制', equipment: '无需器械' })), ['light_start']);
assert.equal(C.match(catalog, { ...home, goal: 'reshape', part: '腰腹' }).matches[0].id, 'core_three');
assert.equal(C.match(catalog, { ...home, goal: 'health' }).matches[0].id, 'walk_easy');
const dumbbells = C.match(catalog, { place: '家里有简单器械', equipment: ['哑铃'], frequency: 3, minutes: 30, goal: 'strength' });
assert.equal(dumbbells.matches[0].id, 'db_strength');
assert.ok(dumbbells.matches.every(c => c.equipment.every(e => e === '哑铃' || e === '无需器械')));
assert.ok(!C.match(catalog, { equipment: ['杠铃'] }).matches.some(c => c.id === 'gzclp'));
assert.ok(C.match(catalog, { place: '户外', equipment: ['单杠'] }).matches.some(c => c.id === 'pullup_three'));
const miss = C.match(catalog, { ...home, minutes: 10 });
assert.deepEqual(miss.matches, []);
assert.ok(miss.relax.includes('minutes') && miss.relax.includes('frequency'));
assert.match(miss.reason, /15 分钟/);
assert.deepEqual(C.match(catalog, { ...home, frequency: 6 }).relax, ['frequency']);
assert.deepEqual(C.match([], prefs).matches, []);
assert.equal(JSON.stringify({ db, catalog }), before);
console.log(`计划目录通过：${catalog.length} 套，${C.plans.length} 套新增，${slotIds.size} 个新增动作槽，8 类筛选与条件匹配。`);
