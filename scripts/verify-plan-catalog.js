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
for (const id of ['upper_gym', 'chair_walk', 'walk_three', 'park_four', 'light_start', 'db_build', 'walk_easy', 'hybrid4', 'liss3']) {
  assert.equal(C.isPublished(id), false);
  assert.equal(G.templateDef(db, id), null);
  assert.ok(!catalog.some(c => c.id === id));
}
// 旧实例即使已下架，也能从原有槽位、记录和进度继续，不会被新版全身模板替换。
{
  const profile = G.emptyProfile();
  const old = G.templateDef(profile, 'machine_two');
  old.template = 'upper_gym';
  old.name = '旧版器械胸肩背';
  old.days[0].slots = old.days[0].slots.slice(1, 3);
  old.days[0].slots[0].id = 'upper_gym_A1';
  const instance = G.startProgram(profile, old);
  const record = G.saveRecord(profile, { day: 'A', entries: { upper_gym_A1: { w: 10, sets: [10, 10, 10] } } });
  G.startProgram(profile, G.templateDef(profile, 'machine_build'));
  const restored = G.normalize(JSON.parse(JSON.stringify(profile)));
  const preview = G.templatePreview(restored, 'upper_gym');
  assert.equal(preview.status, 'paused');
  assert.deepEqual(preview.days[0].slots.map(s => s.name), ['坐姿器械推胸', '坐姿划船']);
  G.resumeProgram(restored, instance.id);
  assert.equal(G.sessionResult(restored, record.id).rec.programId, instance.id);
  assert.equal(G.recommend(restored).day, 'B');
}
assert.equal(new Set(catalog.map(c => c.id)).size, catalog.length);
assert.equal(new Set(catalog.map(c => c.name)).size, catalog.length);
assert.deepEqual(C.filters.map(f => f.key),
  ['goal', 'experience', 'place', 'equipment', 'frequency', 'minutes', 'part', 'type']);
const frequencyFilter = C.filters.find(f => f.key === 'frequency');
assert.equal(frequencyFilter.label, '每轮几练');
for (const option of frequencyFilter.options) assert.equal(option.label, `每轮 ${option.value} 练`);
assert.deepEqual(Object.keys(C.intents), ['muscle', 'fat', 'strength', 'hips', 'upper']);
assert.deepEqual(Object.values(C.intents).map(i => i.label), ['增肌', '减脂', '提升力量', '塑造臀腿', '强化胸肩背']);

// 每轮的训练日数量和每个训练日的处方长度由各方法独立决定。
const originals = {
  gzclp: ['gzclp', '5555'], sl5x5: ['linear', '33'],
  greyskull: ['linear', '333333'], '531': ['w531', '4444'],
  fierce5: ['linear', '666666'], gbr: ['dual', '5555'],
  phul: ['dual', '5555'], phat: ['dual', '55555'],
  ppl: ['linear', '665665'], strongcurves: ['dual', '8888']
};
for (const id of Object.keys(originals)) assert.ok(catalog.some(c => c.id === id), id);
const minWeight = { 自重: 0, 有氧: 0, 哑铃: 1, 器械: 2.5, 杠铃: 10 };
const slotIds = new Set(), weekSignatures = new Set();
const lib = new Map(G.LIB.map(x => [x.name, x]));
function gearFor(ex) {
  if (ex.name === '负重引体向上') return '单杠';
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
  assert.ok(c.guidance && /休息|隔一天|隔天|加休/.test(c.recovery), c.id);
  assert.ok(Number.isInteger(c.frequencyMin) && Number.isInteger(c.frequencyMax), c.id);
  const preferred = c.preferredFrequency || c.frequency;
  assert.ok(2 <= c.frequencyMin && c.frequencyMin <= preferred && preferred <= c.frequencyMax && c.frequencyMax <= 6, c.id);
  assert.ok(['foundation', 'linear', 'volume', 'strength', 'wave', 'gzclp'].includes(c.trainingModel), c.id);
  if (c.barbell) assert.match(c.requirement, /杠铃基础/, c.id);
  assert.ok(C.isPublished(c.id));
  assert.equal(c.days, `每轮 ${c.frequency} 练`);
  assert.doesNotMatch(c.blurb + c.guidance, /每周/, c.id);
  assert.deepEqual(C.enrich(c), c);
  for (const f of C.filters) {
    if (f.key === 'minutes') continue;
    const values = [].concat(f.key === 'goal' ? c.goals : c[f.key]);
    assert.ok(values.length && values.every(v => f.options.some(o => o.value === v)), c.id + ': ' + f.key);
  }
  const def = G.templateDef(db, c.id);
  assert.equal(def.name, c.name);
  assert.equal(def.trainingModel, c.trainingModel);
  assert.equal(def.params.totalWeeks, undefined);
  assert.equal(def.params.weeksPerCycle, { 531: 4, gbr: 8, phul: 12, strongcurves: 12 }[c.id]);
  assert.equal(def.ruleVersion, c.ruleVersion);
  assert.equal(def.days.length, c.frequency);
  const exercises = def.days.flatMap(day => day.slots).map(slot => lib.get(slot.name));
  assert.ok(exercises.every(Boolean), c.id);
  assert.ok(exercises.every(x => !Guide.get(x.name).fallback), c.id);
  const required = new Set(exercises.map(gearFor).filter(Boolean));
  if (!required.size) required.add('无需器械');
  assert.deepEqual(new Set(c.equipment), required, c.id);
  if (c.place.includes('在家')) {
    assert.deepEqual(c.equipment, ['哑铃']);
    assert.match(c.requirement, /哑铃.*无需训练凳/);
    for (const ex of exercises) assert.doesNotMatch(Guide.get(ex.name).equipLabel, /凳|椅/, ex.name);
  }
  const cardio = exercises.filter(x => x.equip === '有氧').length;
  assert.equal(c.type === '纯有氧', cardio === exercises.length, c.id);
  assert.equal(c.type === '力量与有氧', cardio > 0 && cardio < exercises.length, c.id);
  const names = def.days.map(d => d.slots.map(s => s.name));
  const signature = JSON.stringify(names);
  assert.ok(!weekSignatures.has(signature), c.name);
  weekSignatures.add(signature);
  if (originals[c.id]) {
    assert.deepEqual([def.progression,
      def.days.map(d => d.slots.length).join('')], originals[c.id], c.id);
    continue;
  }
  const days = C.days(c.id);
  if (['machine_build', 'upper_db'].includes(c.id)) {
    assert.equal(days.length, 3);
    assert.ok(C.supports(c, 'muscle_gain', ['全身', '胸肌', '肩背']) && C.supports(c, 'fat_loss'));
    for (const day of names) assert.ok(day.some(name => /腿|深蹲|硬拉|臀桥/.test(name)), c.id);
    for (const group of [/推胸|俯卧撑/, /划船|下拉/, /推肩|侧平举/]) {
      assert.ok(names.filter(day => day.some(name => group.test(name))).length >= 2, c.id + ': ' + group);
    }
  }
  if (c.id === 'db_strength') {
    assert.equal(c.trainingModel, 'strength');
    assert.equal(days.length, 3);
    assert.ok(days.every(d => d.slots[0].scheme.repMax <= 8 && d.slots[0].scheme.rest >= 120));
  }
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
const home = { place: '在家', experience: '初学者', frequency: 3 };
const gym = { ...home, place: '健身房' };
const trained = Object.freeze({ ...gym, experience: '有经验', goal: 'strength', frequency: 4 });
const first = p => C.match(catalog, p).matches[0]?.id;
assert.deepEqual(C.match(catalog, { ...trained, gender: 'female', equipment: [], minutes: 10, barbell: false,
  secondary: 'reshape', secondaryPart: '臀腿' }), C.match(catalog, trained));
assert.deepEqual(C.match([], trained), { matches: [], related: null, adjustments: [] });
assert.equal(first(trained), 'gzclp');
assert.equal(first({ ...trained, frequency: 3 }), 'sl5x5');
assert.ok(['phul', 'gbr'].includes(first({ ...trained, goal: 'muscle_gain' })));
assert.equal(first({ ...trained, experience: '零基础' }), 'machine_two');
assert.equal(first({ ...gym, experience: '有经验', frequency: 0 }), 'machine_two');
for (const intent of ['muscle', 'fat', 'upper']) {
  assert.equal(first({ ...gym, intent }), 'machine_build');
  assert.equal(first({ ...home, intent }), 'upper_db');
}
assert.equal(first({ ...gym, intent: 'strength' }), 'db_strength');
assert.equal(first({ ...home, intent: 'strength' }), 'db_strength');
assert.equal(first({ ...home, intent: 'hips' }), 'hips_db');
assert.equal(first({ ...home, intent: 'muscle', frequency: 2 }), 'db_two');
assert.equal(first({ ...home, intent: 'upper', frequency: 2 }), 'upper_db'); // 三日轮转可跨周
assert.ok(ids(C.match(catalog, { ...trained, frequency: 3 }).matches).includes('gzclp'));
assert.ok(ids(C.match(catalog, { ...trained, frequency: 5 }).matches).includes('ppl'));
assert.deepEqual(C.match(catalog.filter(c => c.id === 'ppl'), { ...trained, frequency: 2 }),
  { matches: [], related: null, adjustments: [{ key: 'frequency', value: 5 }] });
for (const level of ['初学者', '零基础']) assert.ok(!C.search(catalog, '', { experience: level }).some(c => c.barbell));

// 三档经验 × 两种场地 × 六档频次 × 五个单选目标，连同所有备选一起检查。
const counts = { direct: 0, related: 0, adjust: 0 };
for (const experience of ['零基础', '初学者', '有经验']) {
  for (const place of ['在家', '健身房']) for (const frequency of [0, 1, 2, 3, 4, 5]) {
    for (const [intent, { goal, part }] of Object.entries(C.intents)) {
      const p = Object.freeze({ intent, goal, part, frequency, place, experience });
      const result = C.match(catalog, p);
      assert.deepEqual(Object.keys(result).sort(), ['adjustments', 'matches', 'related']);
      const { matches, related, adjustments } = result;
      if (frequency === 1) {
        assert.deepEqual(result, { matches: [], related: null, adjustments: [{ key: 'frequency', value: 2 }] });
        const retry = C.match(catalog, { ...p, frequency: adjustments[0].value });
        assert.ok(retry.matches.length || retry.related);
        counts.adjust++;
        continue;
      }
      assert.deepEqual(adjustments, []);
      if (part && experience === '零基础') {
        assert.deepEqual(matches, []);
        assert.equal(related.plan.id, place === '在家' ? 'db_two' : 'machine_two');
        assert.ok(!C.supports(related.plan, goal, part));
        for (const move of related.evidence.split(/[、和]/)) assert.ok(related.plan.keywords.includes(move), move);
        counts.related++;
      } else {
        assert.ok(matches.length, JSON.stringify(p));
        assert.equal(related, null);
        for (const c of matches) assert.ok(C.supports(c, goal, part || '全身'), c.id);
        if (matches.some(c => c.frequencyMax >= frequency)) assert.ok(matches[0].frequencyMax >= frequency);
        counts.direct++;
      }
      for (const c of related ? [related.plan] : matches) {
        assert.notEqual(c.id, '531');
        assert.ok(c.place.includes(place) && c.experience.includes(experience));
        assert.ok(!c.barbell || (experience === '有经验' && place === '健身房'));
        assert.ok(!frequency || c.frequencyMin <= frequency, c.id);
        if (frequency === 2) assert.ok((c.preferredFrequency || c.frequency) <= 3, c.id);
      }
    }
  }
}
assert.deepEqual(counts, { direct: 130, related: 20, adjust: 30 });
assert.equal(JSON.stringify({ db, catalog }), before);
console.log(`计划目录通过：${catalog.length} 套，180 组推荐组合：`, counts);
