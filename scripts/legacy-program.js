// 已下架计划的最小历史编排。用真实训练日和槽位 ID 验证有氧、力量和自重记录，
// 不通过生产目录重新开放创建入口。
const G = require('../source/utils/engine');

function day(id, name, exercises, minutes) {
  return { id, name, slots: exercises.map((exercise, i) => {
    const { equip, role, inc } = G.LIB.find(ex => ex.name === exercise);
    const cardio = equip === '有氧';
    const weight = cardio || equip === '自重' ? 0 : 20;
    return {
      id: id + (i + 1), name: exercise, role, equip, prog: cardio ? 'cardio' : 'dual',
      init: { type: 'fixed', value: weight },
      scheme: cardio ? { minutes, weight } : { sets: 3, repMin: 8, repMax: 12, step: inc, weight }
    };
  }) };
}

module.exports = function legacyProgram(template) {
  const params = { progression: 'dual', totalWeeks: 8, weeksPerCycle: 8 };
  if (template === 'liss3') return { template, name: '力量 + 坡走燃脂', progression: 'dual', params, days: [
    day('LA3', '全身 A', ['杠铃深蹲', '平板卧推', '杠铃划船', '悬垂举腿', '跑步机坡走'], 25),
    day('LB3', '全身 B', ['罗马尼亚硬拉', '站姿实力推', '高位下拉', '坐姿腿弯举', '单车'], 25),
    day('LC3', '全身 C', ['腿举', '上斜哑铃卧推', '单臂哑铃划船', '哑铃侧平举', '跑步机坡走'], 25)
  ] };
  if (template === 'hybrid4') return { template, name: '力量 + Zone 2 有氧', progression: 'dual', params, days: [
    day('HU', '上肢力量', ['平板卧推', '杠铃划船', '站姿实力推', '高位下拉', '面拉']),
    day('HZ1', 'Zone 2 有氧 A', ['跑步机坡走'], 40),
    day('HL', '下肢力量', ['杠铃深蹲', '罗马尼亚硬拉', '保加利亚分腿蹲', '坐姿腿弯举', '卷腹']),
    day('HZ2', 'Zone 2 有氧 B', ['单车'], 40)
  ] };
  throw new Error('未知历史计划 ' + template);
};
