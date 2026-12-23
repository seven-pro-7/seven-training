const Goals = require('./goals');

// 下标是距今天数；自然周出勤表会包含未来日期，不能用作滚动窗口。
const WINDOW = 28;
const HISTORY = 84;

function createTimeline() {
  const days = Array.from({ length: HISTORY }, () => ({
    push: 0, pull: 0, lower: 0, growth: 0, judged: 0, reps: 0, minutes: 0, sessions: 0, discipline: 0
  }));
  const sources = {};
  for (const key of ['push', 'pull', 'lower', 'growth', 'reps', 'minutes']) sources[key] = Object.create(null);
  return { days, sources };
}

// 每组至多归入一个方向。核心及未知动作仍计入发力、推进和出勤。
function direction(region, part) {
  if (region === 'quads' || region === 'glutes_ham' || region === 'calves') return 'lower';
  if (region === 'back' || part === '肩·后束' || part === '上肢·屈肘') return 'pull';
  if (region === 'chest' || region === 'shoulders' || part === '上肢·伸肘') return 'push';
  return '';
}

function addSource(map, name, count) {
  map[name] = (map[name] || 0) + count;
}

function addStrength({ days, sources }, age, dir, item, work, judgment) {
  const day = days[age];
  if (dir && work.sets) {
    day[dir] += work.sets;
    if (age < WINDOW) addSource(sources[dir], item.name, work.sets);
  }
  if (work.reps > 0 && Number.isFinite(work.reps)) {
    day.reps += work.reps;
    if (age < WINDOW) addSource(sources.reps, item.name, work.reps);
  }
  if (judgment !== 'skip') day.judged++;
  if (judgment === 'progress') {
    day.growth++;
    if (age < WINDOW) addSource(sources.growth, item.judgment, 1);
  }
}

function breakdown(map, unit) {
  const names = Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
  return names.map(name => `${name} ${map[name]} ${unit}`).join('，');
}

// 包括本期在内共 57 个完整窗口。是否有以往参照与本期实绩是否能画点是两件事。
function axis({ days, sources }, id, label, unit, key = id) {
  let sum = 0, value = 0, peak = 0, prior = false;
  for (let i = 0; i < days.length; i++) {
    sum += days[i][key];
    if (i >= WINDOW) {
      sum -= days[i - WINDOW][key];
      if (days[i][key] > 0) prior = true;
    }
    if (i === WINDOW - 1) value = sum;
    if (i >= WINDOW - 1) peak = Math.max(peak, sum);
  }
  // 有判定但没有推进是 0 次；只有有氧或无法判定的部分组则没有推进数据。
  if (!peak && !(id === 'growth' && days.some(d => d.judged))) value = null;
  const ratio = value == null ? null : peak ? value / peak : 0;
  const first = value > 0 && !prior;
  let detail;
  if (value == null) detail = `暂无可统计的${label}记录`;
  else if (!value) detail = `近 28 天${label} 0 ${unit}`;
  else if (id === 'discipline') {
    const sessions = days.slice(0, WINDOW).reduce((n, d) => n + d.sessions, 0);
    detail = `共训练 ${sessions} 次，同日去重后出勤 ${value} 天`;
  } else detail = breakdown(sources[key], unit);
  const note = first ? `只有本期记录，外圈按本期 ${value} ${unit} 计算`
    : peak ? `近 4 周 ${value} ${unit}，最高连续 4 周 ${peak} ${unit}`
      : value === 0 ? '有动作判定，尚无加重、纪录或建议负重' : '缺少可统计的记录，不按零计算';
  return { id, label, value, unit, peak, ratio, first, detail, note };
}

function titleFor(recent, directions) {
  const [first, second, last] = [...directions].sort((a, b) => b.value - a.value);
  if (recent.filter(d => d.push || d.pull || d.lower).length < 3) {
    return !recent.some(d => d.reps) && recent.filter(d => d.minutes).length >= 3 ? '有氧耐力型' : '';
  }
  // 用同单位的实际组数判断侧重，不能比较各自归一化后的峰值比例。
  if (last.value >= first.value * 0.8) return '均衡发展型';
  if (first.value < second.value * 1.2 || recent.filter(d => d[first.id]).length < 2) return '';
  return { push: '推力主导型', pull: '拉力主导型', lower: '下肢主导型' }[first.id];
}

function recentTraits(recent, growth, discipline) {
  const traits = [];
  if (recent.filter(d => d.growth).length >= 3) {
    traits.push({ id: 'progress', title: '稳步推进', sub: `${growth.value} 次推进`, icon: 'growth',
      desc: `近 28 天，动作判定为加重、纪录或建议负重共 ${growth.value} 次。` });
  }
  if (recent.filter(d => d.minutes).length >= 3) {
    const minutes = recent.reduce((n, d) => n + d.minutes, 0);
    traits.push({ id: 'cardio', title: '有氧积累', sub: `${minutes} 分钟`, icon: 'sun',
      desc: `近 28 天，各计划实际记录的有氧时长合计 ${minutes} 分钟。` });
  }
  if ([0, 7, 14, 21].every(i => recent.slice(i, i + 7).some(d => d.discipline))) {
    traits.push({ id: 'weekly', title: '周周开练', sub: `出勤 ${discipline.value} 天`, icon: 'medal',
      desc: '从今天往前数，连续 4 个 7 天都有训练，同一天只计一次。' });
  }
  return traits.slice(0, 2);
}

function build(timeline) {
  const { days } = timeline;
  const recent = days.slice(0, WINDOW);
  const directions = [
    axis(timeline, 'push', '推力', '组'),
    axis(timeline, 'pull', '拉力', '组'),
    axis(timeline, 'lower', '臀腿', '组')
  ];
  const growth = axis(timeline, 'growth', '进阶', '次');
  // 力量与有氧不折算。混合训练优先发力；本期为空时沿用历史模态。
  const mode = recent.some(d => d.discipline) ? recent : days;
  const cardio = mode.some(d => d.minutes) && !mode.some(d => d.reps);
  const stamina = cardio ? axis(timeline, 'stamina', '有氧时长', '分钟', 'minutes')
    : axis(timeline, 'stamina', '动作次数', '次', 'reps');
  const discipline = axis(timeline, 'discipline', '训练天数', '天');
  const axes = [...directions, growth, stamina, discipline];
  // 仅有两个可用方向（例如纯有氧）不绘制缺失大半的雷达。
  const comparable = discipline.value > 0 && !discipline.first && axes.filter(a => a.value > 0).length >= 3;
  return {
    axes,
    title: titleFor(recent, directions),
    comparable,
    note: comparable ? '外圈是各项在近 12 周内最高的连续 4 周记录' + (axes.some(a => a.first) ? '，空心点仅有本期数据' : '')
      : !discipline.value ? '近 4 周暂无训练记录' : '点指标查看训练明细',
    traits: recentTraits(recent, growth, discipline)
  };
}

// 只展示已点亮的具体惊喜，固定优先级，避免按计划遍历顺序改变结果。
const SURPRISE_TRAITS = [
  ['surp-streak3-lift', '连续 3 练加重', 'growth', '稳步攀升'],
  ['surp-early', '清晨完成训练', 'sun'],
  ['surp-night', '夜间完成训练', 'sun'],
  ['surp-double-pr', '单练多项新高', 'medal'],
  ['surp-all-add', '单练多项加重', 'growth'],
  ['surp-comeback', '休整后再开练', 'sun'],
  ['surp-deload', '完成减载训练', 'medal'],
  ['surp-explorer', '体验多套计划', 'medal']
];

function withHonors(training, honors, days) {
  if (!days.length) return training;
  const traits = [];
  for (const [id, sub, icon, title] of SURPRISE_TRAITS) {
    const honor = honors.find(h => h.kind === 'surprise' && h.id === id);
    if (!honor || (honor.date && !days.some(d => d.date === honor.date))) continue;
    const def = Goals.SURPRISE_DEFS.find(s => s.id === id);
    const desc = (honor.date ? `${honor.date} · ` : '') + (honor.desc || def.desc);
    traits.push({ id, title: title || def.title, sub, icon, desc });
    if (traits.length === 2) break;
  }
  const fallback = training.traits.filter(t => t.id !== 'progress' || !traits.some(h => h.icon === 'growth'));
  return { ...training, traits: traits.concat(fallback).slice(0, 2) };
}

module.exports = { WINDOW, createTimeline, direction, addStrength, addSource, build, withHonors };
