// 档案只读回放结果。首页、角色卡共用轻量摘要；逐条来源只在详情页使用。
const GZ = require('./engine');
const Goals = require('./goals');
const Recap = require('./recap');
const Training = require('./training-radar');

const DAY = 86400000;
const dateAt = ms => new Date(ms).toISOString().slice(0, 10);
const bySets = (a, b) => b.sets - a.sets;

function addSource(region, program, name, record, sets, volume) {
  region.sets += sets;
  region.volume += volume;
  let plan = region.plans.find(p => p.id === program.id);
  if (!plan) {
    plan = { id: program.id, name: program.name, actions: [] };
    region.plans.push(plan);
  }
  let action = plan.actions.find(a => a.name === name);
  if (!action) {
    action = { name, sets: 0, records: [] };
    plan.actions.push(action);
  }
  action.sets += sets;
  const last = action.records[action.records.length - 1];
  if (last && last.id === record.id) last.sets += sets;
  else action.records.push({ id: record.id, date: record.date, sets });
}

function topAction(region) {
  const totals = Object.create(null);
  region.plans.forEach(p => p.actions.forEach(a => {
    totals[a.name] = (totals[a.name] || 0) + a.sets;
  }));
  return Object.keys(totals).sort((a, b) => totals[b] - totals[a])[0];
}

function buildLifetime(db, range = 'all', lifetime = Goals.collectLifetime(db), today = GZ.today()) {
  const windowDays = ['28', '30'].includes(String(range)) ? Number(range) : 0;
  const recent = windowDays > 0;
  const end = Date.parse(today + 'T00:00:00Z');
  const weekday = (new Date(end).getUTCDay() + 6) % 7;
  const firstMonday = end - (weekday + 77) * DAY;
  const regions = Recap.MUSCLE_REGIONS.map(m => ({ ...m, sets: 0, volume: 0, plans: [] }));
  const byId = Object.create(null);
  regions.forEach(r => { byId[r.id] = r; });
  const byDate = Object.create(null);
  const mapped = Object.create(null);
  const timeline = recent ? null : Training.createTimeline();
  let sessions = 0, volume = 0, reps = 0, cardioMinutes = 0, advances = 0;
  let hasBodyweight = false, partial = false;

  lifetime.replays.forEach(({ program, rp }) => {
    rp.sessions.forEach(({ rec, items }) => {
      const age = GZ.trainingAge(rec.date, end);
      if (age < 0 || (recent && age >= windowDays)) return;
      const bucket = timeline && timeline.days[age];
      let trained = false, minutes = 0;
      items.forEach(it => {
        const work = GZ.recordActivity(it, rec);
        if (!work) return;
        trained = true;
        if (work.minutes) {
          minutes += work.minutes;
          if (bucket && age < Training.WINDOW) Training.addSource(timeline.sources.minutes, it.name, work.minutes);
          return;
        }
        const { sets, judgment } = work;
        if (GZ.equipOf(it.name, it.equip) === '自重') hasBodyweight = true;
        volume += work.volume;
        reps += work.reps;
        if (judgment === 'progress') advances++;
        if (mapped[it.name] === undefined) {
          const exercise = GZ.libFindIn(db, it.name);
          const part = (exercise && exercise.part) || '';
          const region = Recap.regionOfPart(part);
          mapped[it.name] = { region, direction: Training.direction(region, part) };
        }
        const target = mapped[it.name];
        if (bucket) Training.addStrength(timeline, age, target.direction, it, work, judgment);
        const region = byId[target.region];
        if (!region || sets === null) { partial = true; return; }
        addSource(region, program, it.name, rec, sets, work.volume);
      });
      if (!trained) return;
      if (bucket) {
        bucket.discipline = 1;
        bucket.minutes += minutes;
      }
      sessions++;
      cardioMinutes += minutes;
      const day = byDate[rec.date] || (byDate[rec.date] = { date: rec.date, count: 0, minutes: 0, records: [] });
      day.count++;
      day.minutes += minutes;
      day.records.push({ id: rec.id, pid: program.id, name: program.name });
    });
  });

  const days = Object.keys(byDate).sort().map(date => byDate[date]);
  const weeklyMinutes = Array(12).fill(0);
  const attendance = Array.from({ length: 84 }, (_, i) => {
    const date = dateAt(firstMonday + i * DAY);
    const day = byDate[date];
    if (day) weeklyMinutes[Math.floor(i / 7)] += day.minutes;
    return { date, trained: !!day, future: date > today };
  });
  const totalSets = regions.reduce((sum, r) => sum + r.sets, 0);
  const focus = regions.filter(r => r.sets).sort(bySets)[0];
  regions.forEach(r => {
    r.level = r.sets ? Math.ceil(3 * r.sets / focus.sets) : 0;
    r.volume = Math.round(r.volume);
    r.plans.forEach(p => p.actions.sort(bySets));
  });
  let headline = recent ? `近 ${windowDays} 天没有训练记录` : '完成首次训练后生成个人画像';
  if (focus) headline = `${focus.label}练了 ${focus.sets} 组，最多的是${topAction(focus)}`;
  else if (cardioMinutes) headline = `有氧 ${cardioMinutes} 分钟 · 共训练 ${days.length} 天`;
  else if (sessions) headline = '已有训练记录，暂无可确认的部位组数';
  return {
    sessions, firstDate: days.length ? days[0].date : '', days, attendance, recent,
    weeklyMinutes: recent ? weeklyMinutes.slice(weekday === 0 ? -6 : -5) : weeklyMinutes,
    ...(timeline ? { training: Training.build(timeline, today) } : {}),
    regions, totalSets, partial, focus: focus ? focus.id : '', headline,
    hasBodyweight, volume: Math.round(volume), reps, cardioMinutes, advances
  };
}

function summary(facts, honors = []) {
  const { days, regions, attendance, ...data } = facts;
  if (data.training) data.training = Training.withHonors(data.training, honors, days);
  data.trainedDays = attendance.filter(day => day.trained).length;
  data.regions = regions.map(({ id, label, sets, level }) => ({ id, label, sets, level }));
  // 仅从不涉及体重、相对重量或含体重容量的荣誉中选取公开字段，不复制描述或日志。
  data.showcase = honors.filter(h => h.kind === 'surprise' || h.kind === 'cycle' ||
    (h.kind === 'badge' && /^(count|cycle|lift|club|cardio|bwreps|activewk|exdiv|equipdiv)-/.test(h.id)))
    .slice(0, 4).map(h => ({ title: h.title, value: h.date || '已点亮' }));
  data.honorCount = honors.length;
  return data;
}

function primaryMetric(facts) {
  if (facts.volume) return facts.volume >= 1000
    ? { label: '累计容量', value: (facts.volume / 1000).toFixed(1), unit: '吨' }
    : { label: '累计容量', value: facts.volume, unit: 'kg' };
  if (facts.reps) return { label: '累计发力', value: facts.reps, unit: '次' };
  if (facts.cardioMinutes) return { label: '累计有氧', value: facts.cardioMinutes, unit: '分钟' };
  return { label: '动作推进', value: facts.advances, unit: '次' };
}

function loadMetric(key, n) {
  if (key === 'volumeKg' && n >= 1000) return { value: (n / 1000).toFixed(1), unit: '吨', divisor: 1000 };
  return { value: GZ.fmtW(n), unit: { volumeKg: 'kg', cardioMinutes: '分钟', reps: '次' }[key] };
}

function quantity(key, n) {
  const { value, unit } = loadMetric(key, n);
  return `${value} ${unit}`;
}

// 时间轴点留在复盘页实例上，只把可见的指标和连续训练周数传到视图层。
function planJourney({ timeline, profile, kpi }) {
  if (!timeline || !timeline.length || !kpi.sessions) return null;
  let prevWeek, streak = 0, longest = 0;
  const points = timeline.map(row => {
    const day = Date.parse(row.date + 'T00:00:00Z') / DAY;
    const week = Math.floor((day + 3) / 7); // 1970-01-01 是周四，周一开始新一周
    if (!row.judgedOnly && week !== prevWeek) {
      streak = week === prevWeek + 1 ? streak + 1 : 1;
      longest = Math.max(longest, streak);
      prevWeek = week;
    }
    return { ...row, day };
  });
  const metrics = [{ key: 'sessions', label: '累计训练', value: kpi.sessions, unit: '次' }];
  const notes = { sessions: planSummary({ kpi, profile }) };
  function addLoad(key, label) {
    let peak = 0, peakDate, days = 0, previous = 0;
    for (const row of points) {
      const amount = Math.round((row[key] - previous) * 100) / 100;
      previous = row[key];
      if (amount > 0) days++;
      if (amount > peak) {
        peak = amount;
        peakDate = row.date;
      }
    }
    if (!days) return;
    metrics.push({ key, label, ...loadMetric(key, kpi[key]), peakDate });
    notes[key] = {
      title: `单日最高${key === 'volumeKg' ? '容量' : label} ${quantity(key, peak)}`,
      text: `${peakDate.replace(/-/g, '/')} 创下这项纪录。共 ${days} 天有记录，平均每天 ${quantity(key, previous / days)}。`
    };
  }
  if (kpi.volumeKg && profile.mode !== 'bodyweight') addLoad('volumeKg', '累计容量');
  else if (kpi.reps) addLoad('reps', '动作次数');
  if (kpi.cardioMinutes) addLoad('cardioMinutes', '有氧时长');
  if (kpi.overallRate != null) {
    metrics.push({ key: 'rate', label: '累计达标率', value: kpi.overallRate, unit: '%' });
    notes.rate = {
      title: `${kpi.judgedCount} 项动作记录中，${kpi.hitCount} 项达标`,
      text: '每个点统计截至当天的全部可判定动作。跳过和计划减载不计入达标率。'
    };
  }
  return { points, metrics, longest, notes };
}

// 只描述两个等长窗口内真实发生的变化。容量降低不等于退步，也可能是计划内减载。
function planSummary({ kpi, profile }) {
  if (!kpi || !kpi.sessions) return null;
  const [current, previous] = kpi.periods;
  if (!current.sessions) {
    return { title: '近 4 周没有训练记录', text: '以下是上次训练时的计划进度。' };
  }
  const diff = current.sessions - previous.sessions;
  let title = previous.sessions
    ? diff ? `比前 4 周${diff > 0 ? '多' : '少'}练了 ${Math.abs(diff)} 次` : '训练次数持平'
    : kpi.sessions === 1 ? '完成了这套计划的第一练' : `近 4 周平均每周练 ${(current.sessions / 4).toFixed(1)} 次`;
  const key = current.volumeKg && profile.mode !== 'bodyweight' ? 'volumeKg'
    : current.reps ? 'reps' : current.cardioMinutes ? 'cardioMinutes' : '';
  let text = `近 4 周训练 ${current.sessions} 次`;
  let average = '';
  if (key) {
    const label = { volumeKg: '容量', reps: '动作次数', cardioMinutes: '有氧时长' }[key];
    text += `，${label} ${quantity(key, current[key])}`;
    if (current.sessions > 1 || previous.sessions > 1) {
      const perSession = quantity(key, current[key] / current.sessions);
      const prior = previous.sessions && previous[key] ? quantity(key, previous[key] / previous.sessions) : '';
      average = `单次平均${label}` + (prior && prior !== perSession ? `从 ${prior} 变为 ${perSession}` : `为 ${perSession}`);
    }
    if (previous[key]) {
      const delta = Math.round((current[key] - previous[key]) * 100) / 100;
      if (!diff) title += `，${label}${delta > 0 ? '增加' : delta < 0 ? '减少' : '不变'}`;
      if (delta) text += `，比前 4 周${delta > 0 ? '多' : '少'} ${quantity(key, Math.abs(delta))}`;
    }
    if (key !== 'cardioMinutes' && current.cardioMinutes) text += `，另有有氧 ${current.cardioMinutes} 分钟`;
  }
  const frequency = previous.sessions && current.sessions > 1 ? `平均每周训练 ${(current.sessions / 4).toFixed(1)} 次` : '';
  const detail = [frequency, average].filter(Boolean).join('，');
  return { title, text: text + '。' + (detail ? detail + '。' : '') };
}

function bestRecords({ kpi, prs }, today = GZ.today()) {
  if (!kpi || !kpi.sessions || !prs.length) return [];
  // 纪录沿用近 30 天窗口；previous 已由引擎按动作、单位和口径分组，排除同一课次。
  const since = dateAt(Date.parse(today + 'T00:00:00Z') - 29 * DAY);
  const improved = p => {
    if (!(Number.isFinite(p.previous) && p.previous > 0 && Number.isFinite(p.wn) && p.wn > p.previous)) return false;
    const time = Date.parse(p.fullDate + 'T00:00:00Z');
    return p.fullDate >= since && p.fullDate <= today && Number.isFinite(time) && dateAt(time) === p.fullDate;
  };
  const best = prs.reduce((top, p) =>
    improved(p) && (!top || p.fullDate > top.fullDate) ? p : top, null) || prs[0];
  return [best].concat(prs.filter(p => p !== best)).slice(0, 4).map(p => ({
    ...p, gain: improved(p) ? `${GZ.fmtW(p.wn - p.previous)} ${p.kind === 'weight' ? 'kg' : p.unit}` : ''
  }));
}

function exerciseUrl({ name, pid, basis, unit, recordId }, planId) {
  const args = { name, pid: pid || planId, basis, unit, recordId };
  return '/pages/exercise-detail/exercise-detail?' + Object.keys(args)
    .filter(k => args[k]).map(k => `${k}=${encodeURIComponent(args[k])}`).join('&');
}

module.exports = { buildLifetime, summary, primaryMetric, planJourney, planSummary, bestRecords, exerciseUrl };
