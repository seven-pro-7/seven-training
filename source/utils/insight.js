/* 动作洞察：每个动作的历史曲线、容量与估算 1RM。纯数据，不改训练记录。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'));
  else root.GZInsight = factory(root.GZ);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ) {
  'use strict';

  var REP_CAP = (GZ && GZ.E1RM_REP_CAP) || 10;   // 标准 Epley 有效区间上限（2–10 次）
  var MAX_REPS = (GZ && GZ.E1RM_MAX_REPS) || 15; // 高次数分段衰减硬上限
  var ROLE_ORDER = (GZ && GZ.ROLE_RANK) || { main: 1, assist: 2, accessory: 3, cardio: 4 };

  function r1(v) { return Math.round(v * 10) / 10; }
  function hasEntry(e, deload) {
    if (GZ && GZ.entryHasData) return GZ.entryHasData(e, deload);
    return !!e && !e.skip && (!!deload || (e.v !== null && e.v !== undefined && e.v !== '') || (Array.isArray(e.sets) && e.sets.some(function (n) { return n !== null && n !== undefined && n !== ''; })));
  }
  function md(date) { return date.slice(5).replace('-', '/'); }

  function calcE1(w, reps) {
    if (GZ && GZ.estimateE1RM) return GZ.estimateE1RM(w, reps);
    if (!(w > 0) || !(reps >= 1)) return null;
    if (reps <= 1) return w;
    if (reps <= REP_CAP) return w * (1 + reps / 30);
    return w * (1 + REP_CAP / 30 + (Math.min(reps, MAX_REPS) - REP_CAP) * 0.015);
  }

  /**
   * 单次估算 1RM（与引擎共用 GZ.estimateE1RM 修正分段 Epley 口径）：
   *   引擎已产出 it.e1rm（主项 AMRAP / 线性 / 5/3/1 / 双重进阶）：直接复用，保证趋势首页与动作详情页完全一致
   *   固定组次或无末组 AMRAP 的辅助槽位：用「实际完成次数 ÷ 组数」按同一分段公式估算
   *   其余带末组 AMRAP 的槽位：用末组次数按同一分段公式估算
   * 自重与有氧动作没有外加重量，不估算。返回 null 表示这次不能估。
   */
  function estimate(it) {
    if (!it || it.deload || it.waveDeload || it.judgment === '跳过' || it.inputMode === 'cardio') return null;
    var equip = GZ.equipOf(it.name, it.equip), w = Number(it.weight) || 0;
    if (equip === '自重' || equip === '有氧' || w <= 0) return null;
    var rk = GZ.normalizeRole ? GZ.normalizeRole(it.role, equip) : (it.role || 'accessory');
    if (it.e1rm > 0) {
      if (it.inputMode === 'sets') {
        var maxSet = 0;
        if (Array.isArray(it.loads)) {
          it.loads.forEach(function (ld) { var v = Number(ld && ld.value) || 0; if (v > maxSet) maxSet = v; });
        }
        if (!(maxSet > 0)) maxSet = r1((Number(it.workReps) || 0) / (Number(it.sets) || 1));
        return {
          v: r1(it.e1rm),
          kind: '最佳工作组',
          conf: maxSet <= REP_CAP ? 'high' : (maxSet <= MAX_REPS ? 'mid' : 'low'),
          reps: maxSet,
          capped: maxSet > REP_CAP
        };
      }
      var a = Number(it.input) || 0;
      var kind = (it.inputMode === 'linear' && it.stage && it.stage.indexOf('+') < 0) ? '最佳工作组' : '末组 AMRAP';
      return {
        v: r1(it.e1rm),
        kind: kind,
        conf: a <= REP_CAP ? 'high' : (a <= MAX_REPS ? 'mid' : 'low'),
        reps: a,
        capped: a > REP_CAP
      };
    }
    if (it.inputMode === 'sets' || it.inputMode === 'fixed') {
      var perDual = (Number(it.workReps) || 0) / (Number(it.sets) || 1);
      var evDual = calcE1(w, perDual);
      if (!(evDual > 0)) return null;
      return { v: r1(evDual), kind: '完成次数折算', conf: perDual > MAX_REPS ? 'low' : 'mid', reps: r1(perDual), capped: perDual > REP_CAP };
    }
    if (!it.inputMode && rk === 'main') return null;
    if (!it.inputMode && rk === 'assist') {
      var tot = it.actualReps != null ? it.actualReps : it.workReps;
      var per = (Number(tot) || 0) / (Number(it.sets) || 1);
      var ev2 = calcE1(w, per);
      if (!(ev2 > 0)) return null;
      return { v: r1(ev2), kind: '完成次数折算', conf: per > MAX_REPS ? 'low' : 'mid', reps: r1(per), capped: per > REP_CAP };
    }
    var t = Number(it.input) || 0;
    var ev3 = calcE1(w, t);
    if (!(ev3 > 0)) return null;
    return { v: r1(ev3), kind: '末组次数', conf: t > REP_CAP ? 'low' : 'mid', reps: t, capped: t > REP_CAP };
  }

  /** 一次动作的总次数 */
  function repsOf(it) {
    if (!it || it.inputMode === 'cardio') return 0;
    if (it.workReps != null && !isNaN(Number(it.workReps))) return Math.max(0, Number(it.workReps));
    if (!it.inputMode && it.role === 'assist') return Math.max(0, Number(it.actualReps) || 0);
    return Math.max(0, (Number(it.sets) - 1) * Number(it.reps) + (Number(it.input) || 0));
  }

  /**
   * 从回放结果里整理出每个动作的全部记录点（按训练先后）。
   * 口径与「最高重量」一致：以实际做过的动作名为准（含替换后的动作），跳过与减载不计。
   */
  function collect(rp) {
    var byName = Object.create(null), order = [];
    rp.sessions.forEach(function (s, idx) {
      s.items.forEach(function (it) {
        var e = (s.rec.entries || {})[it.slotId];
        if (!hasEntry(e, s.rec.deload) || it.deload || it.judgment === '跳过') return;
        var equip = GZ.equipOf(it.name, it.equip);
        var isCardio = it.inputMode === 'cardio' || equip === '有氧';
        var bw = equip === '自重';
        var rk = isCardio ? 'cardio' : (GZ.normalizeRole ? GZ.normalizeRole(it.role, equip) : (it.role || 'accessory'));
        var est = isCardio || it.waveDeload ? null : estimate(it);
        var metric = GZ.recordMetric(it, e);
        var work = GZ.recordWork(it, e, s.rec.bw);
        var last = (isCardio || (!it.inputMode && rk === 'assist') || it.inputMode === 'sets' || it.inputMode === 'fixed') ? null : (Number(it.input) || 0);
        var minutes = isCardio ? Math.max(0, Number(it.minutes != null ? it.minutes : it.input) || 0) : 0;
        var pt = {
          sid: s.rec.id, date: s.rec.date, md: md(s.rec.date), day: s.rec.day, week: s.week, order: idx,
          role: rk, badge: it.badge || (GZ.ROLE_NAME && GZ.ROLE_NAME[rk]) || rk, stage: it.stage, equip: equip,
          bw: bw, isCardio: isCardio, modality: isCardio ? 'cardio' : (bw ? 'bodyweight' : 'weighted'),
          waveDeload: !!it.waveDeload, minutes: minutes,
          basis: metric.basis, unit: metric.unit,
          weight: metric.kind === 'weight' ? metric.value : 0,
          sets: work.sets, reps: isCardio ? 0 : work.reps, last: last, volume: isCardio ? 0 : work.volume,
          e1rm: est ? est.v : null, e1kind: est ? est.kind : '', e1conf: est ? est.conf : '', e1capped: est ? est.capped : false,
          judgment: it.judgment, input: it.input, lift: it.lift || '', sub: !!it.sub
        };
        if (!byName[it.name]) { byName[it.name] = []; order.push(it.name); }
        byName[it.name].push(pt);
      });
    });
    return { byName: byName, order: order };
  }

  function dayNum(d) { var p = d.split('-'); return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }

  /** 动作清单：按角色（主项 → 辅助 → 孤立 → 有氧）、再按最近练的先后 */
  function list(db, rp) {
    rp = rp || GZ.replay(db);
    var c = collect(rp), out = [];
    c.order.forEach(function (name) {
      var pts = c.byName[name], lastPt = pts[pts.length - 1], bestW = 0, bestE = 0, vol = 0, bestMin = 0;
      pts.forEach(function (p) {
        if (!p.waveDeload && p.weight > bestW) bestW = p.weight;
        if (p.e1rm && p.e1rm > bestE) bestE = p.e1rm;
        if (p.minutes > bestMin) bestMin = p.minutes;
        vol += p.volume;
      });
      out.push({ name: name, role: lastPt.role, equip: lastPt.equip, bw: lastPt.bw, isCardio: lastPt.isCardio,
        modality: lastPt.modality, n: pts.length, lastDate: lastPt.date,
        lastWeight: lastPt.weight, bestWeight: bestW, bestMinutes: bestMin, bestE1: bestE ? r1(bestE) : null, volume: Math.round(vol) });
    });
    out.sort(function (a, b) {
      var ra = ROLE_ORDER[a.role] || 9, rb = ROLE_ORDER[b.role] || 9;
      if (ra !== rb) return ra - rb;
      return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0;
    });
    return out;
  }

  /** 当前计划里这个动作出现在哪些训练日。没有练过也要能打开同一张趋势页。 */
  function appearances(db, name, rp) {
    var prog = GZ.progressionOf(db).id, hits = [], seen = {};
    (db.days || []).forEach(function (day) {
      var nw = ((rp.counts && rp.counts[day.id]) || 0) + 1;
      (day.slots || []).forEach(function (s0) {
        var s = GZ.effectiveSlot(db, s0, nw, rp.hist).slot;
        if (!s || s.name !== name) return;
        var rk = GZ.slotRole ? GZ.slotRole(s) : (s.role || 'accessory');
        var key = rk + '|' + day.id;
        if (seen[key]) return;
        seen[key] = 1;
        hits.push({
          role: rk, badge: GZ.slotBadge(s, prog), day: day.id, lift: s.lift || '',
          equip: GZ.equipOf(s.name, s.equip), isCardio: s.prog === 'cardio' || rk === 'cardio'
        });
      });
    });
    return hits;
  }

  /** 还没有训练记录时也返回完整详情，图表序列留空，由同一张趋势页画出「暂无数据」。 */
  function blankDetail(db, name, rp) {
    var P = (db && db.params) || {}, hits = appearances(db, name, rp);
    var lib = GZ.libFindIn(db, name);
    var roles = [], labelOf = {}, days = [], lift = '';
    hits.forEach(function (h) {
      if (roles.indexOf(h.role) < 0) { roles.push(h.role); labelOf[h.role] = h.badge || h.role; }
      if (days.indexOf(h.day) < 0) days.push(h.day);
      if (h.lift && (h.role === 'main' || !lift)) lift = h.lift;
    });
    roles.sort(function (a, b) { return (ROLE_ORDER[a] || 9) - (ROLE_ORDER[b] || 9); });
    var primaryRole = roles[0] || '';
    var primaryHit = hits.filter(function (h) { return h.role === primaryRole; })[0] || hits[0];
    var equip = (lib && lib.equip) || (primaryHit && primaryHit.equip) || GZ.equipOf(name, '');
    var bw = equip === '自重';
    var isCardio = equip === '有氧' || hits.some(function (h) { return h.isCardio; });
    var ref = lift && P.oneRM && P.oneRM[lift] ? P.oneRM[lift] : null;
    var byRole = {};
    roles.forEach(function (rk) { byRole[rk] = { perf: [], e1rm: [], volume: [] }; });
    var series = { labels: [], byRole: byRole, primaryRole: primaryRole, perf: [], volume: [], e1rm: [], reg: null };
    var tip = isCardio ? '完成第一次训练后，这里会显示每次时长。'
      : bw ? '自重动作没有外加重量，不估算 1RM。完成第一次训练后，这里会显示次数走势。'
      : '完成第一次训练后，这里会生成重量走势、每次容量和估算 1RM。';
    var modality = isCardio ? 'cardio' : (bw ? 'bodyweight' : 'weighted');
    return {
      name: name, role: primaryRole, roleLabel: labelOf, roles: roles, primaryRole: primaryRole, days: days, equip: equip, bw: bw, isCardio: isCardio, modality: modality,
      unit: GZ.unitOf(equip || '杠铃'), n: 0, firstDate: '', lastDate: '',
      bestWeight: null, lastWeight: null, bestMinutes: null, totalMinutes: 0, avgMinutes: 0, okCount: 0,
      bestE1: null, bestE1rm: null, latestE1: null,
      e1Delta: null, delta: null, e1Count: 0, e1Kind: '', e1Capped: false,
      slope: null, r2: null, ref: ref, vsRef: null,
      volume: 0, avgVolume: 0, reps: 0, adds: 0, bestVolume: null,
      series: series, points: [], recent: [], sessions: [],
      labels: [], weights: [], e1rms: [], volumes: [], tip: tip
    };
  }

  /** 单个动作的详情：曲线、容量、估算 1RM 趋势（支持负重 / 自重 / 有氧三模态）。没有记录时也返回同一结构。 */
  function detail(db, name, rp, filter) {
    if (!name) return null;
    rp = rp || GZ.replay(db);
    var c = collect(rp), pts = c.byName[name];
    if (pts && filter) pts = pts.filter(function (p) {
      return (!filter.unit || p.unit === filter.unit) && (!filter.basis || p.basis === filter.basis);
    });
    if (!pts || !pts.length) return blankDetail(db, name, rp);
    var P = db.params || {}, first = pts[0], lastPt = pts[pts.length - 1];
    var bw = lastPt.bw, isCardio = !!lastPt.isCardio, modality = isCardio ? 'cardio' : (bw ? 'bodyweight' : 'weighted');
    var roleMap = {}, days = {};
    var labelOf = {};
    pts.forEach(function (p) { if (!labelOf[p.role]) labelOf[p.role] = p.badge || p.role; roleMap[p.role] = 1; days[p.day] = 1; });
    var roleList = Object.keys(roleMap).sort(function (a, b) { return (ROLE_ORDER[a] || 9) - (ROLE_ORDER[b] || 9); });
    var allE1 = pts.filter(function (p) { return p.e1rm; });
    // 同一个动作可能同时出现在多个角色（如主项与辅助）。估算 1RM 以最可靠的角色为准（主项 > 辅助 > 孤立）；
    // 其他角色的点仍画在图上做参考，但不参与最佳值、变化量与趋势线
    var primaryRole = roleList.filter(function (rk) { return allE1.some(function (p) { return p.role === rk; }); })[0] || lastPt.role;
    var bestW = null, bestE = null, bestMin = null, vol = 0, reps = 0, adds = 0, bestV = null, totalMinutes = 0, okCount = 0;
    pts.forEach(function (p) {
      if (!isCardio && !p.waveDeload && (!bestW || p.weight >= bestW.weight)) bestW = p;
      if (isCardio && p.minutes > 0 && (!bestMin || p.minutes >= bestMin.minutes)) bestMin = p;
      if (p.e1rm && p.role === primaryRole && (!bestE || p.e1rm >= bestE.e1rm)) bestE = p;
      if (!isCardio && (!bestV || p.volume > bestV.volume)) bestV = p;
      vol += p.volume; reps += p.reps; totalMinutes += p.minutes || 0;
      if (p.judgment === '加重') adds++;
      if (p.judgment === '完成') okCount++;
    });
    var e1pts = allE1.filter(function (p) { return p.role === primaryRole; });
    // 趋势：以相隔天数（周）为横轴，至少 3 个点才给回归，避免两点连线被当成规律
    var reg = null;
    if (!isCardio && !bw && e1pts.length >= 3) {
      var d0 = dayNum(e1pts[0].date);
      reg = GZ.linreg(e1pts.map(function (p) { return [(dayNum(p.date) - d0) / 7, p.e1rm]; }));
      if (reg && dayNum(e1pts[e1pts.length - 1].date) === d0) reg = null;
    }
    var latestE = e1pts.length ? e1pts[e1pts.length - 1] : null, firstE = e1pts.length ? e1pts[0] : null;
    var lift = lastPt.lift, ref = !isCardio && !bw && lift && P.oneRM && P.oneRM[lift] ? P.oneRM[lift] : null;
    var tip = '';
    if (isCardio) tip = '有氧动作按每次实际时长记录，不估算 1RM、不计力量吨位。';
    else if (bw) tip = '自重动作没有外加重量，不估算 1RM；曲线显示' + (lastPt.last === null ? '总次数' : '末组次数') + '。';
    else if (!e1pts.length) tip = '这个动作还没有可以估算 1RM 的记录。';
    else if (e1pts.length < 2) tip = '再练一次就能看到估算 1RM 的变化。';
    else if (e1pts.length < 4) tip = '样本较少，趋势仅供参考。';
    if (!isCardio && !bw && roleList.length > 1 && allE1.length) tip = (tip ? tip + ' ' : '') + '这个动作同时出现在 ' + roleList.map(function (rk) { return labelOf[rk] || rk; }).join('、') + '，最佳值与趋势以 ' + (labelOf[primaryRole] || primaryRole) + ' 为准，其他角色的点仅作参考。';
    var capped = e1pts.some(function (p) { return p.e1capped; });
    function perfOf(p) {
      if (isCardio) return p.minutes;
      if (bw) return p.last !== null ? p.last : p.reps;
      return p.waveDeload ? null : p.weight;
    }
    var byRole = {};
    roleList.forEach(function (rk) {
      byRole[rk] = {
        perf: pts.map(function (p) { return p.role === rk ? perfOf(p) : null; }),
        e1rm: pts.map(function (p) { return p.role === rk ? p.e1rm : null; }),
        volume: pts.map(function (p) { return p.role === rk ? Math.round(p.volume) : 0; })
      };
    });
    var series = {
      labels: pts.map(function (p) { return p.md; }), byRole: byRole, primaryRole: primaryRole,
      perf: pts.map(perfOf),
      volume: pts.map(function (p) { return Math.round(p.volume); }),
      e1rm: pts.map(function (p) { return p.e1rm; }),
      reg: reg ? pts.map(function (p) { return p.e1rm && p.role === primaryRole ? r1(reg.predict((dayNum(p.date) - dayNum(e1pts[0].date)) / 7)) : null; }) : null
    };
    return {
      name: name, role: lastPt.role, roleLabel: labelOf, roles: roleList, primaryRole: primaryRole, days: Object.keys(days), equip: lastPt.equip,
      bw: bw, isCardio: isCardio, modality: modality,
      unit: GZ.unitOf(lastPt.equip), n: pts.length, firstDate: first.date, lastDate: lastPt.date,
      bestWeight: bestW ? { v: bestW.weight, date: bestW.date } : null,
      lastWeight: lastPt.weight,
      bestMinutes: bestMin ? { v: bestMin.minutes, date: bestMin.date } : null,
      totalMinutes: Math.round(totalMinutes),
      avgMinutes: pts.length ? Math.round(totalMinutes / pts.length) : 0,
      okCount: okCount,
      bestE1: bestE ? { v: bestE.e1rm, date: bestE.date } : null,
      latestE1: latestE ? { v: latestE.e1rm, date: latestE.date, kind: latestE.e1kind } : null,
      e1Delta: latestE && firstE && e1pts.length >= 2 ? r1(latestE.e1rm - firstE.e1rm) : null,
      e1Count: e1pts.length, e1Kind: latestE ? latestE.e1kind : '', e1Capped: capped,
      slope: reg ? Math.round(reg.slope * 100) / 100 : null, r2: reg ? Math.round(reg.r2 * 100) / 100 : null,
      ref: ref, vsRef: ref && bestE ? Math.round((bestE.e1rm / ref - 1) * 1000) / 10 : null,
      volume: Math.round(vol), avgVolume: Math.round(vol / pts.length), reps: reps, adds: adds,
      bestVolume: bestV && bestV.volume > 0 ? { v: Math.round(bestV.volume), date: bestV.date } : null,
      series: series, points: pts, recent: pts.slice(-8).reverse(), sessions: pts,
      labels: series.labels, weights: series.perf, e1rms: series.e1rm, volumes: series.volume,
      bestE1rm: bestE ? { v: bestE.e1rm, date: bestE.date } : null,
      delta: latestE && firstE && e1pts.length >= 2 ? r1(latestE.e1rm - firstE.e1rm) : null,
      tip: tip
    };
  }

  if (GZ) GZ.exerciseDetail = detail;
  return { REP_CAP: REP_CAP, MAX_REPS: MAX_REPS, estimate: estimate, collect: collect, list: list, detail: detail, repsOf: repsOf };
});
