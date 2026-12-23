// 档案只读回放结果。首页、角色卡共用轻量摘要；逐条来源只在详情页使用。
const GZ = require('./engine');
const Goals = require('./goals');
const Recap = require('./recap');

const DAY = 86400000;
const dateAt = ms => new Date(ms).toISOString().slice(0, 10);
const bySets = (a, b) => b.sets - a.sets;

function recordedReps(e) {
  if (Array.isArray(e.groups) && e.groups.length) {
    return e.groups.map(g => Number(g && g.reps)).filter(n => n > 0);
  }
  if (Array.isArray(e.sets) && e.sets.length) return e.sets.map(Number).filter(n => n > 0);
  // 老版本整项完成/末组输入无法还原所有组，不能把处方当作实绩。
  return null;
}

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
  const recent = String(range) === '30';
  const end = Date.parse(today + 'T00:00:00Z');
  const start = recent ? dateAt(end - 29 * DAY) : '';
  const weekday = (new Date(end).getUTCDay() + 6) % 7;
  const firstMonday = end - (weekday + 77) * DAY;
  const regions = Recap.MUSCLE_REGIONS.map(m => ({ ...m, sets: 0, volume: 0, plans: [] }));
  const byId = Object.create(null);
  regions.forEach(r => { byId[r.id] = r; });
  const byDate = Object.create(null);
  const mapped = Object.create(null);
  let sessions = 0, volume = 0, reps = 0, cardioMinutes = 0, advances = 0, cardioHits = 0;
  let hasBodyweight = false, hasStrength = false, partial = false;

  lifetime.replays.forEach(({ program, rp }) => {
    rp.sessions.forEach(({ rec, items }) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date) || rec.date < start || rec.date > today) return;
      let trained = false, minutes = 0;
      items.forEach(it => {
        const entry = (rec.entries || {})[it.slotId];
        if (!entry || entry.skip) return;
        const equip = GZ.equipOf(it.name, it.equip);
        if (it.inputMode === 'cardio' || equip === '有氧') {
          const n = Number(it.minutes != null ? it.minutes : it.input);
          if (!(n > 0) || it.judgment === '跳过') return;
          minutes += n;
          if (GZ.isHitOk(it, rec.deload)) cardioHits++;
          trained = true;
          return;
        }
        const logged = recordedReps(entry);
        const sets = logged && logged.length;
        // 部分实记组也有来源；引擎未判定的动作不产生推进或虚构容量。
        const judged = it.judgment !== '跳过' && GZ.entryHasData(entry, rec.deload);
        if (sets === 0 || (sets === null && !judged)) return;
        trained = true;
        hasStrength = true;
        if (equip === '自重') hasBodyweight = true;
        const actualReps = logged ? logged.reduce((sum, n) => sum + n, 0) : Number(it.workReps) || 0;
        const kg = judged && (!logged || actualReps === it.workReps) ? Number(it.volume) || 0 : 0;
        volume += kg;
        reps += actualReps;
        if (judged) {
          if (GZ.classifyJudgment(it, rec.deload) === 'progress') advances++;
        }
        if (mapped[it.name] === undefined) {
          const exercise = GZ.libFindIn(db, it.name);
          mapped[it.name] = exercise ? Recap.regionOfPart(exercise.part || '') : null;
        }
        const region = byId[mapped[it.name]];
        if (!region || sets === null) { partial = true; return; }
        addSource(region, program, it.name, rec, sets, kg);
      });
      if (!trained) return;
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
  const radar = ['chest', 'back', 'shoulders', 'arms', 'core'].map(id => ({
    label: byId[id].label, sets: byId[id].sets
  }));
  radar.push({ label: '下肢', sets: byId.quads.sets + byId.glutes_ham.sets + byId.calves.sets });
  let headline = recent ? '近 30 天没有训练记录' : '完成首次训练后生成个人画像';
  if (focus) headline = `${focus.label}练了 ${focus.sets} 组，最多的是${topAction(focus)}`;
  else if (cardioMinutes) headline = `有氧 ${cardioMinutes} 分钟 · 共训练 ${days.length} 天`;
  else if (sessions) headline = '已有训练记录，暂无可确认的部位组数';
  return {
    sessions, firstDate: days.length ? days[0].date : '', days, attendance, recent,
    weeklyMinutes: recent ? weeklyMinutes.slice(weekday === 0 ? -6 : -5) : weeklyMinutes,
    regions, radar, totalSets, partial, focus: focus ? focus.id : '', headline,
    hasBodyweight, hasStrength, volume: Math.round(volume), reps, cardioMinutes, advances, cardioHits
  };
}

function summary(facts, honors) {
  const { days, regions, attendance, ...data } = facts;
  data.trainedDays = attendance.filter(day => day.trained).length;
  data.regions = regions.map(({ id, label, sets, level }) => ({ id, label, sets, level }));
  // 仅从不涉及体重、相对重量或含体重容量的荣誉中选取公开字段，不复制描述或日志。
  data.showcase = honors.filter(h => h.kind === 'surprise' || h.kind === 'cycle' ||
    (h.kind === 'badge' && /^(count|cycle|lift|club|cardio|bwreps|activewk|exdiv|equipdiv)-/.test(h.id)))
    .slice(0, 4).map(h => ({ title: h.title, value: h.date || '已点亮' }));
  data.honorCount = honors.length;
  return data;
}

function metrics(facts) {
  const rows = [{ label: '累计训练', value: facts.sessions, unit: '练' }];
  if (facts.volume) rows.push(facts.volume >= 1000
    ? { label: '累计容量', value: (facts.volume / 1000).toFixed(1), unit: '吨' }
    : { label: '累计容量', value: facts.volume, unit: 'kg' });
  else if (facts.reps) rows.push({ label: '累计发力', value: facts.reps, unit: '次' });
  if (facts.cardioMinutes) rows.push({ label: '累计有氧', value: facts.cardioMinutes, unit: '分钟' });
  rows.push(facts.hasStrength ? { label: '动作推进', value: facts.advances, unit: '次' }
    : { label: '有氧达标', value: facts.cardioHits, unit: '次' });
  return rows;
}

function planHighlights(vm) {
  const { kpi, prs } = vm;
  if (!kpi || !kpi.sessions) return [];
  const cards = [];
  if (prs.length) {
    const best = prs.filter(p => p.previous != null).sort((a, b) => b.fullDate.localeCompare(a.fullDate))[0] || prs[0];
    const gain = best.previous == null ? '' : `，比上次纪录多 ${GZ.fmtW(best.wn - best.previous)} ${best.unit}`;
    cards.push({
      scope: 'plan', tab: 'power', title: '动作纪录', link: '全部纪录',
      headline: `${best.name} ${best.basis} ${best.w} ${best.unit}${gain}`,
      breakthrough: !!gain, records: [best].concat(prs.filter(p => p !== best)).slice(0, 4)
    });
  }
  const progress = kpi.cards[0], rate = kpi.cards[3];
  const load = [];
  if (kpi.volumeKg) load.push(`容量 ${kpi.volume.replace(' t', ' 吨')}`);
  else if (kpi.reps) load.push(`发力 ${kpi.reps} 次`);
  if (kpi.cardioMinutes) load.push(`有氧 ${kpi.cardioMinutes} 分钟`);
  const details = [];
  if (kpi.reps && kpi.volumeKg) details.push(`发力 ${kpi.reps} 次`);
  if (vm.bw.length) details.push(`最近体重 ${vm.bw[vm.bw.length - 1].v} kg`);
  cards.push({
    scope: 'plan', tab: 'load', title: '训练负荷', link: '查看走势',
    headline: load.length ? `本计划累计${load.join(' · ')}` : '暂无可统计的负荷', sub: details.join(' · ')
  });
  const completed = kpi.planned == null ? progress.sub : `完成 ${kpi.sessions}/${kpi.planned} 练`;
  cards.push({
    scope: 'plan', tab: 'quality', title: '计划执行', link: '查看判定',
    headline: completed + (rate.value ? ` · ${rate.label} ${rate.value}` : ''),
    progress: kpi.progress, sub: `${kpi.cards[2].label} ${kpi.cards[2].value} 次 · ${kpi.cards[2].sub}`
  });
  return cards;
}

function exerciseUrl({ name, pid, basis, unit, recordId }, planId) {
  const args = { name, pid: pid || planId, basis, unit, recordId };
  return '/pages/exercise-detail/exercise-detail?' + Object.keys(args)
    .filter(k => args[k]).map(k => `${k}=${encodeURIComponent(args[k])}`).join('&');
}

module.exports = { buildLifetime, summary, metrics, planHighlights, exerciseUrl };
