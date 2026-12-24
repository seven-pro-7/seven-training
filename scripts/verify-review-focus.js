'use strict';

const assert = require('node:assert/strict');
const { buildFocus } = require('../source/utils/review-focus');

const today = '2026-12-24';
function session(id, weight, judgment, { day = 'A', name = '杠铃深蹲', date = today, deload = false, sub = false } = {}) {
  return {
    rec: { id, day, date, deload, entries: { lift: { groups: [{ weight, reps: 10 }] } } },
    items: [{ slotId: 'lift', name, equip: '杠铃', judgment, sub }]
  };
}
const sessions = [
  session('a', 10, '保持'),
  session('b', 20, '加重'),
  session('c', 40, '保持'),
  session('d', 90, '未完成'),
  session('e', 100, '重置'),
  session('other', 300, '加重', { day: 'B' }),
  session('swap', 200, '替换', { name: '传统硬拉', sub: true }),
  session('light', 5, '减载', { deload: true }),
  session('f', 78, '加重'),
  session('future', 200, '未完成', { date: '2026-12-25' })
];

const before = JSON.stringify(sessions);
const { rows, loads } = buildFocus({ sessions }, { mode: 'strength' }, today);
assert.equal(JSON.stringify(sessions), before);
assert.equal(rows.length, 2, '同名不同训练日分开，临时替换与减载不污染动作判定');
const squat = rows.find(r => r.day === 'A');
assert.deepEqual(squat.results.map(cell => cell.state), ['progress', 'steady', 'warn', 'warn', 'progress']);
assert.equal(squat.caption, '未达标后进阶');
assert.equal(rows.find(r => r.day === 'B').results[3].state, 'empty', '记录不足不补未达标');
const bars = loads[0].bars;
assert.deepEqual(bars.map(b => b.id), ['d', 'e', 'other', 'swap', 'light', 'f']);
assert.equal(bars[0].baseline, 200, '使用最多四次历史的中位数，不包含自身');
assert.equal(bars[2].baseline, null);
assert.equal(bars[3].baseline, null);
assert.equal(bars[4].baseline, null);
assert.match(bars[4].comparison, /减载/);
assert.equal(bars[5].baseline, 650, '只取同训练日同动作前四次，排除减载、换动作和未来记录');
assert.equal(bars[5].delta, '+20%');
assert.ok(bars.every(b => b.height > 0 && b.height <= 100 && (!b.reference || b.reference <= 100)));
assert.ok(bars[5].height > bars[5].reference);
assert.ok(bars[0].height > bars[0].reference);

const repeated = [session('1', 80, '保持'), session('2', 64, '保持')];
repeated[1].items[0].inputMode = 'linear';
repeated[1].items[0].nextFail = 1;
const down = buildFocus({ sessions: repeated }, { mode: 'strength' }, today);
assert.equal(down.rows[0].last, 'warn', '保留重量但累计失败沿用引擎预警');
assert.equal(down.loads[0].bars[1].delta, '-20%');
assert.ok(down.loads[0].bars[1].height < down.loads[0].bars[1].reference);
console.log('ok  复盘动作近况、恢复进阶、基准中位数、动作替换和减载隔离');
