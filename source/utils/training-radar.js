const Goals = require('./goals');

// 下标是距今天数；自然周出勤表会包含未来日期，不能用作滚动窗口。
const WINDOW = 28;
const HISTORY = 84;
const HELP = {
  push: '推力：胸、肩推举和伸肘等推类动作的有效组数。',
  pull: '拉力：背部、肩后束和屈肘等拉类动作的有效组数。',
  lower: '蹲力：深蹲、硬拉、提踵等下肢动作的有效组数，不是深蹲最大重量。',
  growth: '进阶：动作判定为加重、纪录或建议负重的次数。',
  volume: '容量：按各组重量 × 次数累加。自重动作按当次记录的体重计算，无法计重的组不计入。',
  reps: '本期没有可计算重量的训练，容量按实际完成次数统计。',
  minutes: '纯有氧训练的容量按实际训练分钟数统计。',
  discipline: '自律：近 28 天里有训练的天数。同一天练多次也只计一天。'
};

function createTimeline() {
  const days = Array.from({ length: HISTORY }, () => ({
    push: 0, pull: 0, lower: 0, growth: 0, judged: 0, reps: 0, volume: 0, minutes: 0, discipline: 0
  }));
  const sources = {};
  for (const key of ['push', 'pull', 'lower', 'growth', 'reps', 'volume', 'minutes']) sources[key] = Object.create(null);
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
  // 以百分之一 kg 累加，滑窗移出小数重量后不会残留一个伪峰值。
  if (work.volume > 0 && Number.isFinite(work.volume)) {
    const volume = Math.round(work.volume * 100);
    day.volume += volume;
    if (age < WINDOW) addSource(sources.volume, item.name, volume);
  }
  if (judgment !== 'skip') day.judged++;
  if (judgment === 'progress') {
    day.growth++;
    if (age < WINDOW) addSource(sources.growth, item.judgment, 1);
  }
}

function display(value, unit) {
  if (unit === 'kg' && value >= 1000) return { number: (value / 1000).toFixed(1), unit: '吨', compact: value >= 100000 };
  return { number: value, unit, compact: String(value).length + unit.length > 5 };
}

function breakdown(map, unit, scale) {
  const names = Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
  return names.map(name => ({
    name, value: map[name] / scale,
    percent: Math.round(map[name] / map[names[0]] * 1000) / 10
  }));
}

// 与雷达完全一致的 28 天，按时间从左到右排，不借用跨自然周的 12 周点阵。
function attendanceRows(recent, today) {
  const end = Date.parse(today + 'T00:00:00Z');
  const md = age => new Date(end - age * 86400000).toISOString().slice(5, 10).replace('-', '/');
  return [27, 20, 13, 6].map(age => {
    const days = recent.slice(age - 6, age + 1).reverse().map((d, i) => ({ date: md(age - i), trained: !!d.discipline }));
    return { range: `${days[0].date} – ${days[6].date}`, days, count: days.filter(d => d.trained).length };
  });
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
  const scale = key === 'volume' ? 100 : 1;
  if (value != null) value /= scale;
  peak /= scale;
  const ratio = value == null ? null : peak ? value / peak : 0;
  const first = value > 0 && !prior;
  const bars = sources[key] ? breakdown(sources[key], unit, scale) : [];
  const best = display(peak, unit);
  const note = value == null ? '暂无可统计的记录' : first ? '仅本期有记录'
    : peak ? `最高 ${best.number} ${best.unit}` : '本期暂无进阶';
  return { id, label, value, unit, display: display(value, unit), peak, ratio, first, bars, note, help: HELP[key] };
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

function build(timeline, today) {
  const { days } = timeline;
  const recent = days.slice(0, WINDOW);
  const directions = [
    axis(timeline, 'push', '推力', '组'),
    axis(timeline, 'pull', '拉力', '组'),
    axis(timeline, 'lower', '蹲力', '组')
  ];
  const growth = axis(timeline, 'growth', '进阶', '次');
  // 优先使用实际容量。未记录体重等无法计重的训练用次数，纯有氧用分钟，峰值不混用。
  const mode = recent.some(d => d.discipline) ? recent : days;
  const stamina = mode.some(d => d.volume) ? axis(timeline, 'stamina', '容量', 'kg', 'volume')
    : mode.some(d => d.reps) ? axis(timeline, 'stamina', '容量', '次', 'reps')
      : axis(timeline, 'stamina', '容量', '分钟', 'minutes');
  const discipline = axis(timeline, 'discipline', '自律', '天');
  discipline.weeks = attendanceRows(recent, today);
  const axes = [...directions, growth, stamina, discipline];
  // 仅有两个可用方向（例如纯有氧）不绘制缺失大半的雷达。
  const comparable = discipline.value > 0 && !discipline.first && axes.filter(a => a.value > 0).length >= 3;
  return {
    axes,
    title: titleFor(recent, directions),
    comparable,
    empty: !discipline.value,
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
