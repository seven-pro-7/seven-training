/* 里程碑徽章：纯计算，不读写存储、不联网。
 * 输入是「有效训练」列表（由 share.js 整理），输出每枚徽章何时获得、每次训练新获得了哪些。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'));
  else root.GZBadges = factory(root.GZ);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ) {
  'use strict';

  // ---------- 徽章定义 ----------
  // rank 只决定徽章墙/候选列表的先后；卡片上展示哪一枚由「随机或手动选择」决定
  var GROUPS = [
    { id: 'strength', name: '主项重量', rank: 8 },
    { id: 'volume', name: '累计容量', rank: 7 },
    { id: 'session', name: '单次容量', rank: 6 },
    { id: 'progress', name: '加重进阶', rank: 5 },
    { id: 'count', name: '训练次数', rank: 4 },
    { id: 'streak', name: '坚持', rank: 3 }
  ];
  var COUNTS = [1, 5, 10, 25, 50, 75, 100, 150, 200, 300];
  var VOLUMES = [
    { kg: 5000, title: '一头非洲象', desc: '累计容量 5 t，约一头成年非洲象的体重', e: '🐘' },
    { kg: 12000, title: '一辆公交车', desc: '累计容量 12 t，约一辆公交车的重量', e: '🚌' },
    { kg: 25000, title: '累计 25 吨', desc: '累计容量 25 t', e: '📦' },
    { kg: 41000, title: '一架波音 737', desc: '累计容量 41 t，约一架空机波音 737', e: '✈️' },
    { kg: 75000, title: '累计 75 吨', desc: '累计容量 75 t', e: '🏗️' },
    { kg: 150000, title: '一头蓝鲸', desc: '累计容量 150 t，约一头蓝鲸的体重', e: '🐋' },
    { kg: 280000, title: '一架空客 A380', desc: '累计容量 280 t，约一架空载 A380（空重约 277 t）', e: '🛫' },
    { kg: 500000, title: '累计 500 吨', desc: '累计容量 500 t', e: '🚢' },
    { kg: 1000000, title: '千吨容量', desc: '累计容量 1,000 t', e: '⛰️' },
    { kg: 7300000, title: '一座埃菲尔铁塔', desc: '累计容量 7,300 t，约埃菲尔铁塔的钢铁结构', e: '🗼' }
  ];
  var SESSION_VOLS = [3000, 5000, 8000, 10000, 15000];          // 单次训练容量（kg）
  var ADDS = [10, 25, 50, 100, 200, 300];                        // 累计达到加重条件的动作数
  var MONTH_N = [8, 12, 16];                                     // 单个自然月的训练次数
  var LIFT_NAME = { squat: '深蹲', bench: '卧推', deadlift: '硬拉', ohp: '推举' };
  var LIFT_E = { squat: '🦵', bench: '🏋️', deadlift: '🏗️', ohp: '🚀' };
  var LIFT_KG = { squat: [80, 100, 120, 140, 160], bench: [60, 80, 100, 120], deadlift: [100, 120, 140, 160, 180, 200], ohp: [30, 40, 50, 60, 70] };
  var LIFT_ORDER = ['squat', 'bench', 'deadlift', 'ohp'];

  function defs(P) {
    var out = [];
    // m：进度指标名；t：目标值；u：单位。无 m 的徽章（完美一周等）没有进度条
    function add(group, id, title, desc, e, tier, repeat, m, t, u) { out.push({ id: id, group: group, title: title, desc: desc, e: e, tier: tier, repeat: !!repeat, m: m || null, t: t || 0, u: u || '' }); }
    COUNTS.forEach(function (n) { add('count', 'count-' + n, '第 ' + n + ' 次训练', '累计完成 ' + n + ' 次训练', '🎯', n, false, 'count', n, '次'); });
    ADDS.forEach(function (n) { add('progress', 'adds-' + n, '累计加重 ' + n + ' 次', '累计 ' + n + ' 次有动作达到加重条件（按计划规则判定）', '📈', n, false, 'adds', n, '次'); });
    VOLUMES.forEach(function (v, i) { add('volume', 'vol-' + v.kg, v.title, v.desc, v.e, i + 1, false, 'volume', v.kg / 1000, 't'); });
    SESSION_VOLS.forEach(function (kg) { add('session', 'sess-' + kg, '单次 ' + kg / 1000 + ' 吨', '单次训练的容量（重量 × 次数）达到 ' + kg / 1000 + ' t', '💥', kg, false, 'sess', kg / 1000, 't'); });
    LIFT_ORDER.forEach(function (k) {
      LIFT_KG[k].forEach(function (kg) {
        add('strength', 'lift-' + k + '-' + kg, LIFT_NAME[k] + ' ' + kg + ' kg', 'T1 ' + LIFT_NAME[k] + '的工作重量达到 ' + kg + ' kg，并完成目标（加重或保持）', LIFT_E[k], kg, false, 'lift-' + k, kg, 'kg');
      });
    });
    MONTH_N.forEach(function (n) { add('streak', 'month-' + n, '单月 ' + n + ' 练', '同一个自然月内训练 ' + n + ' 次', '📆', n, false, 'month', n, '次'); });
    return out;
  }
  function groupRank(g) { for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === g) return GROUPS[i].rank; return 0; }

  // ---------- 工具 ----------
  function r2(n) { return Math.round(n * 100) / 100; }

  // ---------- 核心计算 ----------
  /**
   * sessions：按时间先后的有效训练 [{id,date,day,week,volume,order,adds,lifts}]
   *   adds：这次达到加重条件的动作数；lifts：{squat,bench,deadlift,ohp} 这次 T1 完成目标（加重/保持）的工作重量
   * 里程碑只收「所有计划都通用」的：次数、加重、主项重量、容量、单次容量、单月训练。
   * 依赖计划周定义的（完美一周、连续全勤、完成周期、减载）不在这里——不同计划训练日数不同，无法跨计划比较。
   * sessions 应为全部计划的有效训练（按时间先后），即「终身」口径。
   * opts：{ params, today }
   * 返回 { defs, earned, bySession, progress, prog, nextGoals, ... }
   */
  function compute(sessions, opts) {
    opts = opts || {};
    var P = opts.params || {}, ds = defs(P), byId = {}, earned = {}, bySession = {}, events = [];
    ds.forEach(function (d) { byId[d.id] = d; });
    function award(id, sess, extra) {
      if (!byId[id]) return;
      var d = byId[id];
      if (!d.repeat && earned[id]) return;
      var cur = earned[id] || { id: id, count: 0 };
      cur.count += 1; cur.date = sess.date; cur.recordId = sess.id; cur.seq = sess.seq;
      earned[id] = cur;
      (bySession[sess.id] = bySession[sess.id] || []).push(id);
      events.push({ id: id, recordId: sess.id, extra: extra || null });
    }

    var list = sessions.slice().sort(function (a, b) { return a.order - b.order; });
    list.forEach(function (s, i) { s.seq = i + 1; });
    var M = {};                      // 各进度指标的当前值

    // 1) 训练次数、累计容量、单次容量、累计加重、主项重量
    var cum = 0, addsNow = 0, liftMax = { squat: 0, bench: 0, deadlift: 0, ohp: 0 }, sessMax = 0;
    list.forEach(function (s) {
      if (COUNTS.indexOf(s.seq) >= 0) award('count-' + s.seq, s);
      var before = cum; cum += Number(s.volume) || 0;
      VOLUMES.forEach(function (v) { if (before < v.kg && cum >= v.kg) award('vol-' + v.kg, s); });
      var sv = Number(s.volume) || 0; sessMax = Math.max(sessMax, sv);
      SESSION_VOLS.forEach(function (kg) { if (sv >= kg) award('sess-' + kg, s); });
      var ab = addsNow; addsNow += Number(s.adds) || 0;
      ADDS.forEach(function (n) { if (ab < n && addsNow >= n) award('adds-' + n, s); });
      LIFT_ORDER.forEach(function (k) {
        var w = Number(s.lifts && s.lifts[k]) || 0;
        if (w > liftMax[k]) liftMax[k] = w;
        LIFT_KG[k].forEach(function (kg) { if (w >= kg) award('lift-' + k + '-' + kg, s); });
      });
    });
    M.count = list.length; M.volume = cum / 1000; M.sess = sessMax / 1000; M.adds = addsNow;
    LIFT_ORDER.forEach(function (k) { M['lift-' + k] = liftMax[k]; });


    // 2) 单月训练次数（自然月，与计划无关）
    var monthCnt = {};
    list.forEach(function (s) {
      var ym = s.date.slice(0, 7); monthCnt[ym] = (monthCnt[ym] || 0) + 1;
      if (MONTH_N.indexOf(monthCnt[ym]) >= 0) award('month-' + monthCnt[ym], s);
    });
    var curYM = (opts.today || (list.length ? list[list.length - 1].date : '')).slice(0, 7);
    M.month = monthCnt[curYM] || 0;

    // 排序：候选列表先后（周期 > 主项重量 > 容量 > …）
    function prio(id) { var d = byId[id]; return groupRank(d.group) * 100000 + d.tier; }
    Object.keys(bySession).forEach(function (k) {
      // 同一次训练一口气跨过同一系列的多档（如单次 3 吨 + 5 吨）：候选里只留最高一档，徽章墙仍各自点亮
      var top = {};
      bySession[k].forEach(function (id) { var d = byId[id]; if (d.m && (!top[d.m] || d.tier > byId[top[d.m]].tier)) top[d.m] = id; });
      bySession[k] = bySession[k].filter(function (id) { var d = byId[id]; return !d.m || top[d.m] === id; });
      bySession[k].sort(function (a, b) { return prio(b) - prio(a); });
    });

    // 进度（徽章墙 + 「下一个目标」）
    function nextOf(arr, v) { for (var i = 0; i < arr.length; i++) if (v < arr[i]) return arr[i]; return null; }
    var progress = {
      count: { value: list.length, next: nextOf(COUNTS, list.length), unit: '次' },
      volume: { value: r2(cum / 1000), next: (function () { var n = nextOf(VOLUMES.map(function (v) { return v.kg; }), cum); return n ? n / 1000 : null; })(), unit: 't' }
    };
    var all = ds.concat(Object.keys(byId).filter(function (k) { return !ds.some(function (d) { return d.id === k; }); }).map(function (k) { return byId[k]; }));
    var prog = {};
    all.forEach(function (d) {
      if (!d.m) return;
      var v = Number(M[d.m]) || 0;
      prog[d.id] = { v: r2(v), t: d.t, u: d.u, pct: d.t ? Math.max(0, Math.min(1, v / d.t)) : 0 };
    });
    // 每一类里「最接近」的未达成目标，按完成度从高到低
    var best = {};
    all.forEach(function (d) {
      if (!d.m || earned[d.id] || !prog[d.id]) return;
      var cur = best[d.group], pg = prog[d.id];
      if (!cur || pg.pct > prog[cur.id].pct || (pg.pct === prog[cur.id].pct && d.tier < cur.tier)) best[d.group] = d;
    });
    var nextGoals = Object.keys(best).map(function (g) { return { id: best[g].id, group: g, pct: prog[best[g].id].pct }; })
      .filter(function (x) { return x.pct > 0; }).sort(function (a, b) { return b.pct - a.pct; });
    return { defs: all, byId: byId, earned: earned, bySession: bySession, progress: progress, prog: prog, nextGoals: nextGoals, metrics: M, events: events,
      total: ds.length, earnedCount: ds.filter(function (d) { return earned[d.id]; }).length };
  }

  /** 从候选里稳定地「随机」挑一枚：同一次训练、同一个 variant 永远得到同一个结果，点「换一个」则 variant+1 */
  function pickOne(ids, seed, variant) {
    if (!ids || !ids.length) return '';
    var h = 2166136261, str = String(seed || '') + '|' + ids.slice().sort().join(',');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var sorted = ids.slice().sort();
    return sorted[(h + (Number(variant) || 0)) % sorted.length];
  }

  return { GROUPS: GROUPS, defs: defs, compute: compute, pickOne: pickOne, groupRank: groupRank };
});
