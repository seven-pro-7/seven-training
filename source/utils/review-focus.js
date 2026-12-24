// 复盘只读当前所选计划的回放。动作看最近的判定，单次训练量只和自己同课的历史比。
const GZ = require('./engine');

const LABELS = { progress: '进阶', steady: '达标', warn: '未达标' };
const LOADS = { kg: '训练容量', reps: '动作次数', minutes: '有氧时长' };

function movementRows(sessions) {
  const groups = new Map();
  for (let i = sessions.length - 1; i >= 0; i--) {
    const { rec, items } = sessions[i];
    if (rec.deload) continue;
    for (const item of items) {
      if (item.deload || item.sub || item.detach) continue;
      const result = GZ.classifyJudgment(item, false);
      if (result === 'skip') continue;
      const key = JSON.stringify([rec.day, item.slotId, item.name, item.equip]);
      if (!groups.has(key)) groups.set(key, { key, day: rec.day, name: item.name, results: [] });
      const row = groups.get(key);
      if (row.results.length < 5) row.results.unshift(result);
    }
  }
  const rows = Array.from(groups.values());
  for (const row of rows) {
    const last = row.results[row.results.length - 1];
    let streak = 1;
    while (row.results[row.results.length - 1 - streak] === last) streak++;
    row.streak = streak;
    row.last = last;
    row.caption = streak > 1 ? `连续 ${streak} 次${LABELS[last]}` : `上次${LABELS[last]}`;
    if (streak === 1 && row.results[row.results.length - 2] === 'warn' && last !== 'warn') {
      row.caption = last === 'progress' ? '未达标后进阶' : '重新达标';
      row.recovered = true;
    }
    row.description = row.results.map(k => LABELS[k]).join('、');
    while (row.results.length < 5) row.results.unshift('empty');
    row.results = row.results.map((state, index) => ({ state, index }));
  }
  // 首屏兼顾反复未达标、持续进阶和稳定完成，避免同一类表现占满列表。
  const buckets = ['progress', 'warn', 'steady'].map(k =>
    rows.filter(row => row.last === k).sort((a, b) =>
      Number(!!b.recovered) - Number(!!a.recovered) || b.streak - a.streak));
  const ordered = [];
  for (let i = 0; ordered.length < rows.length; i++) {
    for (const bucket of buckets) if (bucket[i]) ordered.push(bucket[i]);
  }
  return ordered;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function format(key, amount) {
  if (key === 'kg' && amount >= 1000) return `${GZ.fmtW(amount / 1000)} 吨`;
  return `${GZ.fmtW(amount)} ${{ kg: 'kg', reps: '次', minutes: '分钟' }[key]}`;
}

function sessionLoads(sessions, mode) {
  const history = new Map(), series = { kg: [], reps: [], minutes: [] };
  for (const { rec, items, dayName } of sessions) {
    const totals = { kg: 0, reps: 0, minutes: 0 };
    const strength = [], cardio = [];
    let deload = !!rec.deload, missingLoad = false;
    for (const item of items) {
      const work = GZ.recordActivity(item, rec);
      if (!work) continue;
      const identity = [item.slotId, item.name, item.equip];
      if (item.deload) deload = true;
      if (work.minutes) {
        totals.minutes += work.minutes;
        cardio.push(identity);
      } else {
        totals.kg += work.volume;
        totals.reps += work.reps;
        if (work.reps && !work.volume) missingLoad = true;
        strength.push(identity);
      }
    }
    // 不把少记体重等造成的部分容量与完整容量比较。
    const loadKey = mode === 'bodyweight' || !totals.kg || missingLoad ? 'reps' : 'kg';
    for (const key of [loadKey, 'minutes']) {
      const amount = Math.round(totals[key] * 100) / 100;
      if (!amount) continue;
      const signature = JSON.stringify([rec.day, key, key === 'minutes' ? cardio : strength]);
      const prior = history.get(signature) || [];
      const baseline = !deload && prior.length ? median(prior) : null;
      const change = baseline ? Math.round((amount / baseline - 1) * 1000) / 10 : null;
      const comparison = baseline
        ? `${prior.length === 1 ? '上次' : `前 ${prior.length} 次中位数`} ${format(key, baseline)}`
        : deload ? '计划减载，不参与比较' : '暂无相同训练日和动作组合的记录';
      if (series[key].length === 6) series[key].shift();
      series[key].push({
        id: rec.id, day: rec.day, name: dayName, date: rec.date, stamp: rec.date.slice(5).replace('-', '/'),
        amount, baseline, value: format(key, amount), comparison,
        delta: change == null ? '' : amount === baseline ? '持平'
          : change === 0 ? '变化不足 0.1%' : `${change > 0 ? '+' : ''}${change}%`
      });
      if (!deload) history.set(signature, prior.concat(amount).slice(-4));
    }
  }
  return Object.keys(series).filter(key => series[key].length).map(key => {
    const bars = series[key];
    const max = Math.max(...bars.map(b => Math.max(b.amount, b.baseline || 0)));
    for (const b of bars) {
      b.height = 100 * b.amount / max;
      b.reference = b.baseline && 100 * b.baseline / max;
      b.label = key === 'kg' && max >= 1000 ? (b.amount < 100 ? '<0.1' : (b.amount / 1000).toFixed(1)) : GZ.fmtW(b.amount);
    }
    const unit = key === 'kg' ? (max >= 1000 ? '吨' : 'kg') : key === 'minutes' ? '分钟' : '次';
    return { key, label: LOADS[key], unit, bars, hasReference: bars.some(b => b.baseline) };
  });
}

function buildFocus(rp, profile, today = GZ.today()) {
  const end = Date.parse(today + 'T00:00:00Z');
  const sessions = rp.sessions.filter(s => GZ.trainingAge(s.rec.date, end) >= 0);
  return { rows: movementRows(sessions), loads: sessionLoads(sessions, profile.mode) };
}

module.exports = { buildFocus };
