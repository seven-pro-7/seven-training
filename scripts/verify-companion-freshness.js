/**
 * node scripts/verify-companion-freshness.js [--verbose]
 * 两次独立实练回放：区间取下限 / 取上限，分别压测保持和加重。
 * 同一训练轨迹供各条前台路径复用，选词器、存储及滚动窗口互相独立。
 */
'use strict';
const assert = require('node:assert/strict');
const E = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const Home = require('../source/utils/home-copy');
const Coach = require('../source/utils/companion-coach');
const History = require('../source/utils/companion-history');
const legacyProgram = require('./legacy-program');

const WINDOW = 26, DAYS = 2 * WINDOW, seeds = [137, 2027];
const mixed = ['列表', '休息切回', '到时切回', '详情倒计时', '详情切回', '末段切回'];
const paths = [...mixed, '混合'];
const verbose = process.argv.includes('--verbose');
const catalog = E.templateCatalog();
const inputs = new Set(), progressions = new Set(), peaks = {};
const templates = new Map(), poolNames = new Map();
const shape = text => text.replace(/\{\w+\}/g, '').replace(/[\p{P}\p{S}\s]/gu, '');
for (const [name, pool] of Object.entries(Coach.POOLS)) {
  poolNames.set(pool, name);
  for (const t of pool) templates.set(t.id, { ...t, shape: shape(t.text) });
}
function capacity(pool, vars) {
  const eligible = pool.filter(t => t.tone !== 'egg' && (!vars || !t.fields?.some(k => vars[k] == null || vars[k] === '')));
  return new Set(eligible.map(t => templates.get(t.id).shape)).size;
}
function freshDB(needsMax = false) {
  const db = E.normalize(E.emptyProfile());
  assert.equal(E.activePid(db), null);
  assert(!db.programs.length && !db.records.length && !db.days.length);
  // 只有 5/3/1 建计划前要求录入四项最大重量；处方与实练使用同一底座。
  if (needsMax) db.params.oneRM = { squat: 100, bench: 80, deadlift: 120, ohp: 50 };
  return db;
}
function dateAt(n, frequency) {
  return new Date(Date.UTC(2025, 0, 6 + Math.floor(7 * n / frequency))).toISOString().slice(0, 10);
}

// 对每个实际槽位提交逐组处方。保留开练和结算两个 VM，组间只更新前缀进度，
// 不在每次 tick、切回或抽词时重放全部历史。
function train(db, vm, date, upper) {
  const { day, deload } = vm, programId = E.activePid(db);
  const history = db.records.filter(r => E.recPid(r) === programId);
  const slots = E.dayById(db, day).slots;
  assert(!vm.locked && vm.items.length && vm.items.length === slots.length, `${programId}/${day} 空课表或已锁定`);
  const program = E.activeProgram(db);
  assert.equal(vm.progression, program.progression);
  assert.equal(vm.week, history.filter(r => r.day === day).length + 1);
  assert.equal(vm.round.week, Math.floor(history.length / db.days.length) + 1);
  assert.equal(vm.round.done, history.length % db.days.length);
  assert.equal(vm.week, vm.round.week);
  if (program.trainingModel) assert.equal(vm.weekText, `第 ${vm.week} 轮`);
  const entries = {};
  vm.items.forEach((item, i) => {
    // 换项、Strong Curves 分段都可能改变动作及处方，不能沿用首轮槽位。
    const slot = E.effectiveSlot(db, slots[i], vm.week).slot, prog = E.progressionOf(db, slot).id;
    const { slotId, inputType, sets, scheme } = item;
    assert.equal(slotId, slot.id);
    assert.equal(item.name, slot.name);
    assert.equal(prog, slot.prog || program.progression);
    assert(E.ROLE_ORDER.includes(item.role) && item.role === slot.role, `${slotId} 角色错误`);
    assert.equal(item.badge, E.slotBadge(slot, prog));
    const expected = { gzclp: deload ? 'deload' : item.role === 'assist' ? 'done' : 'amrap',
      linear: 'linear', dual: 'sets', w531: 'wave', fixed: 'fixed', cardio: 'cardio' };
    assert(expected[prog] && inputType === expected[prog], `${programId}/${day}/${slotId} ${prog} 输入类型 ${inputType}`);
    assert.equal(item.isCardio, inputType === 'cardio');
    assert.equal(item.isCardio, item.role === 'cardio');
    assert(item.isCardio ? item.unitText === '分钟' : item.isBW ? item.unitText === '自重' :
      ['kg', 'kg 总重', 'kg 单只', 'kg 外加'].includes(item.unitText), `${slotId} 未验证的单位 ${item.unitText}`);
    assert.equal(item.unitText, E.unitOf(item.equip));
    assert(sets > 0 && item.dots.length === sets && !entries[slotId], slotId);
    progressions.add(prog);
    inputs.add(inputType);
    const actual = item.dots.map((dot, j) => {
      const target = SL.targetOf(item, j);
      assert.equal(target.amrap, dot.amrap, slotId);
      assert(Number.isInteger(target.reps) && target.reps > 0, `${slotId} 缺少目标`);
      if (inputType === 'sets') {
        assert(scheme.repMin > 0 && scheme.repMin <= scheme.repMax);
        assert.equal(target.reps, scheme.repMax, slotId);
        const range = scheme.repMin === scheme.repMax ? String(scheme.repMin) : `${scheme.repMin}–${scheme.repMax}`;
        assert.equal(Coach.targetText(item, j), range, slotId);
        return upper ? scheme.repMax : scheme.repMin;
      }
      assert.equal(target.reps, item.loads?.[j]?.reps ?? item.reps, slotId);
      assert.equal(Coach.targetText(item, j), target.text, slotId);
      return upper && target.amrap ? Math.max(target.reps, item.amrapTarget || 0, scheme?.doubleAt || 0) : target.reps;
    });
    const logged = SL.commitActuals({}, item, actual);
    assert(logged.ok && logged.entry.done === sets, slotId);
    assert.deepEqual(logged.entry.groups.map(g => g.reps), actual, slotId);
    entries[slotId] = logged.entry;
  });
  const end = E.buildTrain(db, { day, draft: entries, deload });
  assert.equal(end.filled, slots.length, `${programId}/${day} 有未记槽位`);
  const rec = E.saveRecord(db, { id: `${programId}-${date}`, date, day, deload, entries });
  assert.equal(E.recPid(rec), programId);
  const session = E.sessionResult(db, rec.id);
  assert.equal(session.week, vm.week);
  session.items.forEach((it, i) => {
    assert(it.judgment !== '跳过' && it.judgment !== '未完成', `${it.name} ${it.judgment}`);
    assert.equal(it.judgment, end.items[i].preview.judgment);
  });
  // 不加徽章、PR、周全勤等低频覆盖层，确保每天都真正考核普通庆祝。
  const result = Home.completionModel(session);
  result.recap = { seq: history.length + 1 };
  return { vm, end, next: E.buildTrain(db), result, recordId: rec.id,
    ctx: { date, programId, day, progRecords: history.length, totalRecords: db.records.length - 1,
      lastDate: history.at(-1)?.date, shanghai: () => ({ hour: 15, minute: 0 }) } };
}

function stats() {
  return { expected: 0, actual: 0, shape: 0, text: 0, fallback: 0, topic: 0, invalid: 0, capacity: Infinity };
}
function report(label, rows) {
  const sum = stats(), details = [];
  for (const [key, row] of rows) {
    for (const k of Object.keys(sum)) if (k !== 'capacity') sum[k] += row[k];
    if (verbose) details.push(`  ${key} ${summary(row)} 最少可选=${isFinite(row.capacity) ? row.capacity : '-'} ${row.first || ''}${row.repeat || ''}`);
  }
  const first = [...rows.values()].find(row => row.first)?.first;
  console.log(`${first ? 'FAIL' : 'ok'} ${label} ${summary(sum)}${first ? ` ${first}` : ''}`);
  if (verbose) console.log(details.join('\n'));
  if (first) process.exitCode = 1;
}
function summary(r) {
  return `预期/展示=${r.expected}/${r.actual} 重句式/整句=${r.shape}/${r.text} 兜底=${r.fallback} 连话题=${r.topic} 异常=${r.invalid}`;
}

function checkTask(item, bucket, text, fail) {
  if ((item.isBW || item.isCardio) && /kg|公斤/i.test(text)) fail(`错误负重: ${text}`);
  if (item.isCardio && /第\s*\d+\s*组|下一组|\d+\s*次(?!训练)/.test(text)) fail(`有氧误报记组: ${text}`);
  if (item.isCardio && ['homeRegular', 'homeNextCardio'].includes(bucket) &&
    Number(text.match(/(\d+)\s*分钟/)?.[1]) !== item.reps) fail(`计时任务缺失: ${text}`);
  if (!item.isCardio && /\d+\s*分钟/.test(text)) fail(`力量误报计时: ${text}`);
  if (item.done >= item.sets) return;
  if (!SL.isAmrapIndex(item, item.done) && /尽力组|冲刺组|AMRAP|\d+\+\s*次/i.test(text)) fail(`误报尽力组: ${text}`);
  if (item.inputType === 'wave' && !item.done && /kg/.test(text) &&
    Number(text.match(/(\d+(?:\.\d+)?)\s*kg/)?.[1]) !== item.loads[0].weight) fail(`波浪首组重量错误: ${text}`);
  if (bucket === 'homeStartedNext' && item.badge === 'BBB' && text.includes(Home.shortLift(item.name)) &&
    !text.includes(item.badge)) fail(`同名动作未区分任务: ${text}`);
  if (item.inputType === 'sets' && /\d+\s*次(?!训练)/.test(text)) {
    const { repMin, repMax } = item.scheme;
    const range = repMin === repMax ? String(repMin) : `${repMin}[–—~～至-]${repMax}`;
    if (!new RegExp(`(?:^|\\D)${range}次`).test(text.replace(/\s/g, ''))) fail(`次数区间错误: ${text}`);
  }
}

// 只在真实展示时推进独立判官；记录每句最后出现的训练序号（不按自然日或池分割）。
function replay(path, seed, rows) {
  let state, picker, previousTopic, gap = 0, n = 0, randomState = seed;
  const seenShape = new Map(), seenText = new Map(), recent = [], counts = {};
  const store = { get: () => state, set: v => { state = v; } };
  function restart() {
    if (state) state = JSON.parse(JSON.stringify(state));
    picker = Coach.createPicker({ store, disableEggs: true,
      random: () => ((randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0) / 4294967296) });
  }
  restart();
  return ({ vm, end, next, ctx, recordId, result }) => {
    n++;
    if (n === WINDOW) restart(); // 冷启动后仍须避开前 25 练
    const dayCounts = {};
    if (recent.length === WINDOW) {
      for (const [key, num] of Object.entries(recent.shift())) counts[key] -= num;
    }
    recent.push(dayCounts);
    let index = 0;
    const repeated = new Set();
    function show(bucket, line, args, item, low = false) {
      const key = `${ctx.programId}/${ctx.day}/${bucket}`, pos = `${path}:${seed}#${n}.${++index}/${key}`;
      if (!rows.has(key)) rows.set(key, stats());
      const row = rows.get(key);
      const fail = (why, kind = 'invalid') => { row[kind]++; row.first ||= `${pos} ${why}`; };
      row.expected++;
      // 场景与候选池不一定一一对应（例如末组和普通组共用倒计时池）。
      let poolName = bucket;
      const call = { ...ctx, quiet: Coach.quietDay(args.vm || vm), ...args, picker: { pick(...params) {
        const [, , pool, vars] = params;
        assert(pool?.length, `${pos} 缺少候选池`);
        poolName = poolNames.get(pool) || bucket;
        if (verbose) row.capacity = Math.min(row.capacity, capacity(pool, vars));
        return picker.pick(...params);
      } } };
      const cue = line(call);
      if (!low) {
        dayCounts[poolName] = (dayCounts[poolName] || 0) + 1;
        counts[poolName] = (counts[poolName] || 0) + 1;
        peaks[poolName] = Math.max(peaks[poolName] || 0, counts[poolName]);
      }
      const text = cue && (cue.text || cue.headline);
      if (!text || /[{}]|undefined|NaN/.test(text)) return fail(`空句/变量: ${text}`);
      if (cue.bucket === bucket) row.actual++;
      else fail(`误入 ${cue.bucket}: ${text}`);
      if (item) checkTask(item, bucket, text, fail);
      if (call.quiet && cue.tone && cue.tone !== 'normal') fail(`恢复周误用玩笑: ${text}`);
      if (item?.inputType === 'wave' && bucket === 'exUpgrade' && !text.includes('顶组')) fail(`波浪重量缺少顶组限定: ${text}`);
      if (args.returning && !repeated.has(bucket)) {
        repeated.add(bucket);
        const again = line({ ...call, returnSeq: 2 });
        if (again?.id !== cue.id || again?.text !== text) fail('同阶段切回换句');
      }
      if (low) return;
      const t = templates.get(cue.id);
      if (!t || t.tone === 'egg' || !t.topic || !t.tone || typeof cue.fallback !== 'boolean') fail(`模板或标记异常 ${cue.id}`);
      if (cue.fallback) fail(`重复兜底 ${cue.id}`, 'fallback');
      if (t?.topic && previousTopic === t.topic) row.topic++;
      previousTopic = t?.topic;
      function remember(map, value, kind) {
        const last = map.get(value);
        if (last && n - last.n < WINDOW) {
          row.repeat ||= ` 首次重复 ${last.pos} → ${pos}`;
          fail(`${kind} 重复: ${text}`, kind);
        }
        map.set(value, { n, pos });
      }
      if (t) remember(seenShape, t.shape, 'shape');
      remember(seenText, text, 'text');
    }

    const { deload } = vm;
    const first = !ctx.totalRecords ? 'homeFirstEver' : deload ? 'homeDeload' :
      !ctx.progRecords ? 'homeFirstPlan' : 'homeRegular';
    show(first, Coach.homeLine, { vm }, vm.items[0], first !== 'homeRegular');
    const live = { ...vm, items: vm.items.slice() };
    vm.items.forEach((it, i) => {
      for (let done = 1; done < it.sets; done++) {
        const item = live.items[i] = { ...it, done, dots: it.dots.map(d => ({ ...d, on: d.i < done })) };
        const target = SL.targetOf(item, done), last = done + 1 === it.sets;
        const suffix = target.amrap ? 'Amrap' : last ? 'Last' : '';
        const home = { vm: live, started: true, focusItem: item };
        const rest = { item, slotId: it.slotId, doneIndex: done, nextSet: done + 1, totalSets: it.sets,
          liftName: it.name, isCardio: it.isCardio, isAmrapNext: target.amrap, deload,
          targetText: target.text, unitWord: it.isCardio ? '分钟' : '次' };
        const returning = { returning: true, returnSeq: 1 };
        const route = path === '混合' ? mixed[gap++ % mixed.length] : path;
        const urgent = deload ? 'restUrgentDeload' : 'restUrgent' + suffix;
        if (route === '详情倒计时' || route === '详情切回') {
          const normal = deload ? 'restNormalDeload' : 'restNormal' + (suffix ? 'Before' + suffix : '');
          show(normal, Coach.restLine, rest, item, deload);
          if (route === '详情切回') show(deload ? normal : 'restReturn', Coach.restLine, { ...rest, ...returning }, item, deload);
          show(urgent, Coach.restLine, { ...rest, urgent: true }, item, deload);
        } else {
          show(deload ? 'restNormalDeload' : 'homeStartedPartial' + suffix, Coach.homeLine, home, item, deload);
          if (route !== '列表') {
            const restSeconds = route === '休息切回' ? 35 : route === '末段切回' ? 8 : 0;
            const bucket = restSeconds === 8 ? urgent : deload ? 'restNormalDeload' : restSeconds ? 'restReturn' : 'homeReturn';
            show(bucket, Coach.homeLine, { ...home, ...returning, restSeconds }, item, deload);
          }
        }
      }
      const item = live.items[i] = end.items[i];
      live.filled++;
      const up = item.preview.delta.startsWith('+') && !item.isBW;
      // GBR 周期末完成后按计划回退到工作重量的 85%，并非漏组。
      const reset = item.scheme?.gbr && item.preview.judgment === '完成' && item.preview.delta.startsWith('-');
      const bucket = deload ? 'exDeload' : item.isCardio ? 'exCardio' : reset ? 'exReset' : up ? 'exUpgrade' : 'exSteady';
      show(bucket, Coach.exerciseLine, { item, slotId: item.slotId, screen: 'done', deload }, item, deload);
      const focusItem = live.items[i + 1];
      if (focusItem) show(deload ? 'homeNextDeload' : focusItem.isCardio ? 'homeNextCardio' : 'homeStartedNext',
        Coach.homeLine, { vm: live, started: true, focusItem }, focusItem, deload);
    });
    show('homeReady', Coach.homeLine, { vm: end, started: true, ready: true });
    show(result.adds ? 'celAdds' : 'celSteady', Coach.celebrateLine, { recordId, result });
    show(next.deload ? 'homeTrainedTodayDeload' : 'homeTrainedToday', Coach.homeLine,
      { vm: next, trainedToday: true, progRecords: ctx.progRecords + 1, totalRecords: ctx.totalRecords + 1 }, next.items[0], next.deload);
    assert.equal(state.serial, n, `${path}:${seed} 实练日没有推进去重窗口`);
    assert.equal(state.days.length, Math.min(WINDOW, n));
  };
}

function run(label, defs, swap) {
  const rows = new Map();
  const frequency = Math.max(...defs.map(def => def.preferredFrequency || def.days.length));
  for (const seed of seeds) {
    const db = freshDB(defs.some(d => d.template === '531')), players = paths.map(path => replay(path, seed, rows));
    const programs = defs.map(def => E.startProgram(db, { ...def, id: `verify-${def.template}` }));
    programs.forEach((p, i) => {
      assert.equal(p.trainingModel, defs[i].trainingModel);
      assert.equal(p.ruleVersion, defs[i].ruleVersion);
    });
    const pending = new Map(), covered = new Set();
    for (let n = 0; n < DAYS; n++) {
      const p = programs[n % programs.length];
      E.switchProgram(db, p.id);
      const date = dateAt(n, frequency), records = db.records.filter(r => E.recPid(r) === p.id);
      let vm = programs.length === 1 && pending.has(p.id) ? pending.get(p.id) : E.buildTrain(db);
      assert.equal(vm.day, db.days[records.length % db.days.length].id, `${label} 训练日顺序错误`);
      if (programs.length > 1) {
        if (pending.has(p.id)) assert.deepEqual(vm.items, pending.get(p.id).items, `${label} 跨计划改变进阶`);
        if (n === WINDOW) {
          const changed = E.swapSlot(db, vm.day, vm.items[0].slotId, swap.name, swap.init.value);
          assert(changed.fromWeek > 1 && !changed.noop);
          vm = E.buildTrain(db);
          assert.equal(vm.items[0].name, swap.name);
        }
        // 两套课表故意复用日、槽位和动作名。过滤前后，可比成绩必须完全一致。
        const all = History.build(db, date), isolated = History.build({ ...db, records }, date);
        assert.equal(all.progRecords, records.length);
        assert.equal(all.lastDate, records.at(-1)?.date || '');
        for (const it of vm.items) {
          const facts = all.forItem(it, vm.day);
          assert.deepEqual(facts, isolated.forItem(it, vm.day), `${p.id}/${vm.day} 引用了别的计划`);
          if (n === 2 && it === vm.items[0]) assert(facts.length, '切回自定义计划后未找到本计划的可比成绩');
          if (n === WINDOW && it === vm.items[0]) assert.deepEqual(facts, [], '换项后引用原动作');
        }
      }
      covered.add(`${p.id}/${vm.day}`);
      const trace = train(db, vm, date, seed === seeds[1]);
      pending.set(p.id, trace.next);
      players.forEach(play => play(trace));
    }
    defs.forEach((def, i) => def.days.forEach(d => {
      assert(covered.has(`${programs[i].id}/${d.id}`), `${label} 遗漏 ${d.id}`);
    }));
  }
  report(label, rows);
}

assert(catalog.length && new Set(catalog.map(t => t.id)).size === catalog.length, '上架计划缺失或重复');
let dayCount = 0;
const defs = catalog.map(({ id, frequency, trainingModel, ruleVersion }) => {
  const def = E.templateDef(freshDB(id === '531'), id);
  assert(def && def.template === id && def.days?.length, `${id} 无法构造`);
  assert.equal(def.days.length, frequency);
  assert.equal(def.trainingModel, trainingModel);
  assert.equal(def.ruleVersion, ruleVersion);
  assert.equal(new Set(def.days.map(d => d.id)).size, def.days.length, `${id} 训练日重复`);
  dayCount += def.days.length;
  run(`${id} (每轮 ${def.days.length} 练)`, [def]);
  return def;
});

// 已下架的有氧课表仍可续练，不计入在架总数。
for (const id of ['liss3', 'hybrid4']) run(`历史/${id}`, [legacyProgram(id)]);

// 同档案轮流练：自定义日复用真实槽位但改变初重，追加计时项，半程换动作。
const base = defs.find(d => d.days.length >= 3 && d.days[0].slots.length > 1 &&
  d.days.every(day => day.slots.every(s => s.prog === 'dual')));
const slots = defs.flatMap(d => d.days.flatMap(day => day.slots));
// 目录已下架有氧计划，仍需验证自定义计时任务的开场、换项和结算。
const cardio = { id: 'walk', name: '步行', role: 'cardio', equip: '有氧', prog: 'cardio',
  init: { type: 'fixed', value: 0 }, scheme: { minutes: 30, rest: 0 } };
assert(base, '缺少构造自定义课表所需的区间槽位');
run('自定义/纯计时', [{ template: 'walk', progression: 'cardio', preferredFrequency: 3,
  days: [{ id: 'W', name: '步行', slots: [cardio] }] }]);
const day = base.days[0], lead = day.slots[0];
const swap = slots.find(s => s.prog === 'dual' && s.equip === lead.equip && !day.slots.some(x => x.name === s.name));
assert(swap, '缺少同器材换项样本');
const custom = { ...day, slots: [{ ...lead, init: { type: 'fixed', value: 37.5 }, scheme: { ...lead.scheme, weight: 37.5 } }, day.slots[1], cardio] };
run('自定义/换项/切计划', [{ template: 'custom', progression: 'dual', days: [custom] }, base], swap);
assert.deepEqual(progressions, new Set(Object.keys(E.PROGRESSIONS)));
console.log(`${catalog.length} 套 / ${dayCount} 日 / ${progressions.size} 类进阶 / 输入 ${[...inputs].join(',')}；${DAYS} 练 × ${seeds.length} 种子 × ${paths.length} 路径`);
console.log(`滚动 ${WINDOW} 练峰值`, peaks);
// 开场会拼接时段池；其余独立池即使字段全部齐备，也至少需要这么多非彩蛋句式。
for (const [name, peak] of Object.entries(peaks)) {
  if (name === 'homeRegular') continue;
  const available = capacity(Coach.POOLS[name]);
  if (peak > available) console.log(`${name} 峰值 ${peak} / 非彩蛋句式 ${available}，至少缺 ${peak - available}`);
}

// 超长自定义课表单独测容量边界。将负载分散在窗口内，避免先碰到单日存储上限。
const db = freshDB();
const long = { ...lead, scheme: { ...lead.scheme, sets: Math.ceil(templates.size / WINDOW) + 2 } };
E.startProgram(db, { progression: 'dual', days: [{ ...day, slots: [long] }] });
const picker = Coach.createPicker({ store: { get: () => ({}), set() {} }, random: () => 0.5, disableEggs: true });
const seen = new Set();
let exhausted = false;
for (let n = 0; n < WINDOW && !exhausted; n++) {
  const { vm, ctx } = train(db, E.buildTrain(db), dateAt(n, 1), false);
  const item = vm.items[0];
  for (item.done = 1; item.done < item.sets; item.done++) {
    const cue = Coach.homeLine({ ...ctx, vm, focusItem: item, started: true, returning: true, picker });
    const key = templates.get(cue.id)?.shape;
    assert(cue.bucket === 'homeReturn' && cue.text && key, '超长课表缺少切回提示');
    if (seen.has(key)) {
      assert(cue.fallback, `超长课表 #${seen.size + 1} 重复未标记兜底`);
      exhausted = true;
      break;
    }
    assert(!cue.fallback, '超长课表提前兜底');
    seen.add(key);
  }
}
assert(exhausted, '未触及超长课表容量边界');
console.log(`超长自定义课表：连续 ${seen.size} 条切回后触及兜底`);
