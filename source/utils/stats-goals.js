const Share = require('./share.js');
const Badges = require('./badges.js');
const Goals = require('./goals.js');

function fmtProg(p) {
  const v = Number(p && p.v) || 0;
  const t = Number(p && p.t) || 0;
  const vStr = Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1).replace(/\.?0+$/, '');
  if (p.u === '×BW') return `${vStr} / ${t} 倍体重`;
  const target = String(t).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return vStr + ' / ' + target + (p.u ? ' ' + p.u : '');
}

function buildPeriodCard(p, scope) {
  if (!p) return null;
  const primary = p.primary || {};
  const secondary = p.secondary || null;
  const secPos = secondary && secondary.pctPos != null ? Math.max(0, Math.min(100, Math.round(Number(secondary.pctPos) || 0))) : null;
  const secLabel = secondary ? secondary.targetText : '';
  const priLabel = primary.targetText || p.targetText || (p.target != null ? (p.target + ' 练') : '');
  const curNum = Number(p.current) || 0;
  const tgtNum = Number(p.target) || 0;
  // Goals.evaluatePeriodSpec 的 p.pct 已是 0..100 整数，禁止再次乘 100
  const rawPct = Math.max(0, Math.min(100, Math.round(Number(p.pct) || 0)));
  const barPct = curNum > 0 ? Math.max(6, rawPct) : 0;
  const valueText = p.kind === 'sessions'
    ? (Math.round(curNum) + ' / ' + Math.round(tgtNum) + ' 练')
    : ((p.valueText || '0') + (priLabel ? (' / ' + priLabel) : ''));
  return {
    scope,
    key: p.key || '',
    e: p.e || (scope === 'week' ? '🎯' : '🗓️'),
    label: p.label || (scope === 'week' ? '本周挑战' : '本月挑战'),
    title: p.title || (scope === 'week' ? '本周训练目标' : '本月训练目标'),
    periodText: p.rangeText || p.periodText || '',
    current: curNum,
    target: tgtNum,
    valueText,
    rawPct,
    pct: barPct,
    achieved: !!p.achieved,
    secondaryAchieved: !!p.secondaryAchieved,
    hasSecondary: !!(secondary && secPos != null && secPos < 100 && Number(secondary.target) < tgtNum),
    secPos: secPos || 0,
    secLabel,
    priLabel,
    statusText: p.progressText || p.statusText || (p.achieved ? '主目标已达成' : (p.secondaryAchieved ? '已过基础线，冲主目标' : '进行中')),
    isCustom: !!p.isCustom,
    alternatives: Array.isArray(p.alternatives) ? p.alternatives : []
  };
}

function collectHonors(db, lt, curated) {
  const pStamps = Goals.computePeriodStamps(db, lt);
  const surp = Goals.computeSurprises(db, lt);
  const cyc = Goals.computeCycleStamps(db, lt);

  const honors = [];
  (curated.litPeak || []).forEach((c) => {
    honors.push({
      id: c.id,
      kind: 'badge',
      tag: c.warm ? '巅峰突破' : '成就纪念',
      e: c.e,
      title: c.title,
      desc: c.desc,
      date: c.date || '',
      sub: (c.tiersCleared > 1 ? ('已跃 ' + c.tiersCleared + ' 阶 · ') : '') + (c.date ? c.date.slice(5).replace('-', '月') + '日' : '已点亮')
    });
  });
  (pStamps.stamps || []).forEach((p) => {
    honors.push({
      id: p.id,
      kind: 'challenge',
      tag: p.tier === 'primary' ? '月度满贯' : '月度达标',
      e: p.e,
      title: p.title,
      desc: p.desc,
      date: p.date || '',
      sub: (p.tier === 'primary' ? '月度满贯' : '月度达标') + (p.date ? ' · ' + p.date.slice(5).replace('-', '月') + '日' : '')
    });
  });
  (surp.list || []).forEach((s) => {
    honors.push({
      id: s.id,
      kind: 'surprise',
      tag: '意外惊喜',
      e: s.e,
      title: s.title,
      desc: s.desc,
      date: s.date || '',
      sub: '惊喜' + (s.date ? ' · ' + s.date.slice(5).replace('-', '月') + '日' : '')
    });
  });
  (cyc.stamps || []).forEach((c) => {
    honors.push({
      id: c.id,
      kind: 'cycle',
      tag: '周期通关',
      e: c.e,
      title: c.title,
      desc: c.desc,
      date: c.endDate || '',
      sub: '周期通关' + (c.endDate ? ' · ' + c.endDate.slice(5).replace('-', '月') + '日' : '')
    });
  });

  return honors.map((h, i) => Object.assign({}, h, { _idx: i }));
}

// 首页只取已点亮的徽章，使用分享卡片的有效训练口径，复用各计划的回放。
function buildHonors(db, history = Goals.collectLifetime(db)) {
  const curated = Badges.curateWall(Share.badgeState(db, history.replays));
  return collectHonors(db, history, curated);
}

function buildGoalsHub(db, history = Goals.collectLifetime(db)) {
  const bs = Share.badgeState(db, history.replays);
  const curated = Badges.curateWall(bs);
  const honors = collectHonors(db, history, curated);
  const periods = Goals.computePeriodChallenges(db, history);

  const nextTargets = (curated.nextTargets || []).map((d) => {
    const p = bs.prog[d.id];
    const pct = p ? Math.max(0, Math.min(100, Math.round((Number(p.pct) || 0) * 100))) : 0;
    const barPct = pct > 0 ? Math.max(4, pct) : 0;
    const sub = p && p.v > 0 ? fmtProg(p) : d.desc;
    return { id: d.id, e: d.e, title: d.title, sub, pct, barPct, pctText: pct > 0 ? (pct + '%') : '待开启' };
  });

  const weekCard = buildPeriodCard(periods.week, 'week');
  const monthCard = buildPeriodCard(periods.month, 'month');

  return {
    periodCards: [weekCard, monthCard].filter(Boolean),
    nextTargets,
    trivia: curated.volumeTrivia ? { text: curated.volumeTrivia } : null,
    honors,
    litCount: honors.length
  };
}

module.exports = { buildGoalsHub, buildHonors };
