// node scripts/verify-first-session.js
'use strict';
const assert = require('node:assert/strict');
const GZ = require('../source/utils/engine');
const SL = require('../source/utils/set-log');
const { summary, metrics, advice } = require('../source/utils/first-session');

// 用真实记组及保存路径验证：自重不依赖 kg；组数不叠加 sets/done；分钟不算组。
const db = GZ.normalize(GZ.defaults(false));
GZ.startProgram(db, require('./legacy-program')('liss3'));
const day = db.days[0].id;
const items = GZ.buildTrain(db, { day }).items;
const bw = items.find(it => GZ.equipOf(it.name) === '自重');
const cardio = items.find(it => it.inputType === 'cardio');
const enteredAt = new Date(2026, 11, 28, 12).getTime();
const dayMs = 86400000;
const cutoff = enteredAt + 7 * dayMs;
const first = GZ.saveRecord(db, {
  id: 'first', day, date: '2026-12-29', createdAt: enteredAt + dayMs,
  entries: {
    [bw.slotId]: SL.commitActuals({}, bw, Array.from({ length: bw.sets }, (_, i) => i ? 8 : 0)).entry,
    [cardio.slotId]: SL.commitGroup({}, cardio, { reps: 13 }).entry
  }
});
assert.deepEqual(summary(first), { valid: true, sets: bw.sets - 1, minutes: 13 });
assert.ok(advice(GZ.sessionResult(db, first.id)).includes(bw.name), '不对跳过的首项提建议');
assert.match(advice({
  rec: { entries: { a: { groups: [{ reps: 8 }] } } },
  items: [{ slotId: 'a', inputMode: 'sets', name: '腿举', reps: 12 }]
}), /逐步练到每组 12 次/);
assert.deepEqual(summary({ entries: {
  a: { groups: [{ reps: 1, weight: 0 }], v: null },
  b: { sets: [null, 0, '12', ''] }, c: { v: '完成', done: 2 },
  d: { slotRole: 'assist', ex: '单车', v: '8' }
} }), { valid: true, sets: 4, minutes: 8 });
const empty = { id: 'empty', date: '2026-12-30', createdAt: enteredAt + 2 * dayMs, entries: {
  a: { skip: true, groups: [{ reps: 8 }], v: '完成' },
  b: { v: null, pending: { reps: 5 }, w: 20 },
  c: { slotRole: 'cardio', v: 0, groups: [{ reps: 0 }], done: 1 },
  d: { groups: [{ reps: 0 }, { reps: null }], v: '完成', done: 2 },
  e: { slotRole: 'cardio', skip: true, v: 20 },
  f: { sets: [false, '', ' ', null, -1, Infinity] }
} };
assert.deepEqual(summary(empty), { valid: false, sets: 0, minutes: 0 });

// 同样做满上限，有下一档才建议加重；建议引用引擎结果，不能把下一练误称为同一动作。
function finishDumbbell(reps, step) {
  const profile = GZ.emptyProfile();
  const plan = require('./legacy-program')('liss3');
  const last = plan.days.at(-1);
  const slot = last.slots.find(s => s.equip === '哑铃');
  slot.scheme.step = step;
  GZ.startProgram(profile, plan);
  const item = GZ.buildTrain(profile, { day: last.id }).items.find(i => i.slotId === slot.id);
  const record = GZ.saveRecord(profile, { day: last.id, entries: {
    [slot.id]: SL.commitActuals({}, item, reps).entry
  } });
  const session = GZ.sessionResult(profile, record.id);
  const result = session.items.find(i => i.slotId === slot.id);
  const hint = advice(session);
  assert.ok(hint.includes(`下次练${slot.name}`));
  assert.ok(hint.includes(`${GZ.fmtW(result.nextWeight)} kg 单只`));
  assert.doesNotMatch(hint, /下一练/);
  return hint;
}
assert.match(finishDumbbell([12, 11, 10], 2), /保持.*每组 12 次/);
assert.match(finishDumbbell([12, 12, 12], 2), /动作稳定再试/);
assert.match(finishDumbbell([12, 12, 12], 0), /保持/);
assert.match(finishDumbbell([8, 7, 5], 2), /减到/);

const second = { id: 'second', date: '2027-01-04', createdAt: cutoff - 1,
  entries: { a: { slotRole: 'cardio', v: 9 } } };
const event = r => ({ id: r.id, date: r.date, at: r.createdAt });
const direct = { cohort: 'new', enteredAt, startedAt: enteredAt + 3000 };
const miss = { at: enteredAt + 1000, matched: false };
const state = { ...direct, attempts: [miss, miss, { at: enteredAt + 2000, matched: true }],
  firstLogAt: enteredAt + 3500, saves: [event(second), event(first), event(first)] };
const records = [second, empty, first, first];
const before = JSON.stringify([state, records]);
assert.deepEqual(metrics(state, records), {
  eligible: true, source: null, attempts: 2, noMatchCount: 1, noMatchRate: 0.5,
  matchToFirstLogMs: 1500, firstSaved: true, repeat7d: true
});
assert.equal(JSON.stringify([state, records]), before);
assert.equal(metrics({ ...state, saves: [] }, records).firstSaved, false);
assert.equal(metrics({ ...state, saves: null }, records).firstSaved, false);
assert.equal(metrics(state, []).repeat7d, true);
assert.equal(metrics(state, [first, { ...second, entries: {} }]).repeat7d, true);
assert.equal(metrics({ ...state, startedAt: null }, records).matchToFirstLogMs, null);
assert.equal(metrics({ ...state, firstLogAt: enteredAt + 2500 }, records).matchToFirstLogMs, null);
assert.deepEqual(metrics({ ...state, cohort: 'restored' }, records), {
  eligible: false, source: null, attempts: 0, noMatchCount: 0, noMatchRate: null,
  matchToFirstLogMs: null, firstSaved: false, repeat7d: false
});
assert.equal(metrics({}, records).eligible, false);

// 换条件后重新匹配，计时从最终方案开始；看过推荐后改为自选或相关方案，不能归因给之前的推荐。
const matchedAgain = { ...state, source: 'recommendation',
  attempts: [{ at: enteredAt + 2600, matched: true }, ...state.attempts] };
assert.equal(metrics(matchedAgain).matchToFirstLogMs, 900);
assert.equal(metrics(matchedAgain).source, 'recommendation');
assert.equal(metrics({ ...matchedAgain, startedAt: null }).source, null);
for (const source of ['library', 'related']) {
  const m = metrics({ ...matchedAgain, source });
  assert.equal(m.source, source);
  assert.equal(m.matchToFirstLogMs, null);
  assert.equal(m.noMatchRate, 1 / 3);
  assert.equal(m.firstSaved, true);
  assert.equal(m.repeat7d, true);
}

// 同日多练、改日期、重复保存、跳过不算复练；直接选计划也能统计首练。
const sameDay = { ...second, date: first.date, createdAt: first.createdAt + 1000 };
const edited = { ...sameDay, date: second.date, updatedAt: second.createdAt };
assert.equal(metrics({ ...state, saves: [event(first), event(sameDay), event(second)] }, [first, edited]).repeat7d, false);
assert.equal(metrics(direct, [empty, { ...first, createdAt: enteredAt - 1, updatedAt: cutoff }]).firstSaved, false);
assert.equal(metrics(direct, [first]).firstSaved, true);
assert.equal(metrics(direct, [first]).noMatchRate, null);
assert.equal(metrics(direct, [first, second]).repeat7d, true);
assert.equal(metrics(direct, [first, empty, sameDay, { ...second, id: first.id }]).repeat7d, false);

// 七天从首次进入起算，而非从次日首练起算。边界按保存毫秒判定，补录日期不能把保存搬进窗口。
const late = { ...second, createdAt: cutoff };
assert.equal(metrics(direct, [first, late]).repeat7d, false);
assert.equal(metrics({ ...state, saves: [event(first), event(late)] }, records).repeat7d, false);
assert.equal(metrics(direct, [late]).firstSaved, true);
assert.equal(metrics(direct, [first, { ...late, date: '2026-12-30' }]).repeat7d, false);
assert.equal(metrics(direct, [first, { ...sameDay, date: '2026-12-28' }]).repeat7d, false);
assert.equal(metrics({ ...direct, enteredAt: null }, records).repeat7d, false);
assert.equal(metrics({ ...direct, startedAt: enteredAt - 1000 }, [
  { ...first, date: '2026-12-28', createdAt: enteredAt - 1 }, second
]).repeat7d, false);
assert.equal(metrics({ ...direct, startedAt: enteredAt }, [
  { ...first, date: '2026-12-28', createdAt: enteredAt }, second
]).repeat7d, true);

const window = { GZ };
require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../source/utils/first-session'), 'utf8'), { window });
assert.equal(window.FirstSession.summary(first).minutes, 13);
assert.equal(window.FirstSession.metrics(state, records).repeat7d, true);
console.log('首练摘要、本地转化、去重与七天复练验证通过');
