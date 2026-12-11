/* 里程碑成就陈列馆：纯计算，不读写存储、不联网。
 * 保留全部既有 54 枚徽章 ID 向后兼容，补齐相对体重俱乐部、三项总和、周期通关、有氧与自重系列。
 * 遵循零负反馈：全指标按历史最高水位线计算（只升不降），陈列馆支持按系列分阶揭示。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'));
  else root.GZBadges = factory(root.GZ);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ) {
  'use strict';

  // ---------- 成就分类与定义 ----------
  var GROUPS = [
    { id: 'bw_strength', name: '相对体重俱乐部', rank: 11 },
    { id: 'club', name: '三项总和俱乐部', rank: 10 },
    { id: 'cycle', name: '周期通关', rank: 9 },
    { id: 'strength', name: '主项重量', rank: 8 },
    { id: 'volume', name: '累计容量奇观', rank: 7 },
    { id: 'session', name: '单次容量', rank: 6 },
    { id: 'cardio', name: '有氧耐力', rank: 5.5 },
    { id: 'bodyweight', name: '自重掌控', rank: 5.2 },
    { id: 'progress', name: '加重进阶', rank: 5 },
    { id: 'count', name: '训练次数', rank: 4 },
    { id: 'streak', name: '单月专注', rank: 3 }
  ];

  // 既有 54 枚核心档位（ID 100% 保持不变）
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
  var SESSION_VOLS = [3000, 5000, 8000, 10000, 15000];
  var ADDS = [10, 25, 50, 100, 200, 300];
  var MONTH_N = [8, 12, 16];
  var LIFT_NAME = { squat: '深蹲', bench: '卧推', deadlift: '硬拉', ohp: '推举' };
  var LIFT_E = { squat: '🦵', bench: '🏋️', deadlift: '🏗️', ohp: '🚀' };
  var LIFT_KG = {
    squat: [80, 100, 120, 140, 160],
    bench: [60, 80, 100, 120],
    deadlift: [100, 120, 140, 160, 180, 200],
    ohp: [30, 40, 50, 60, 70]
  };
  var LIFT_ORDER = ['squat', 'bench', 'deadlift', 'ohp'];

  // 二期新增高社交价值与全人群兼容系列
  var BW_RATIOS = {
    squat: [1, 1.25, 1.5, 2],
    bench: [0.75, 1, 1.25],
    deadlift: [1.25, 1.5, 2],
    ohp: [0.5, 0.75]
  };
  var CLUB_KG = [200, 300, 400, 500];
  var CYCLES_N = [1, 3, 6, 12];
  var CARDIO_MINS = [60, 300, 600, 1500];
  var BW_REPS = [100, 500, 1000, 3000];

  function fmtRatio(r) {
    return Number(r).toFixed(2).replace(/\.00$/, '.0').replace(/(\.\d)0$/, '$1');
  }

  function defs(P) {
    var out = [];
    // series：分阶揭示的序列键，每个 series 在图鉴中只展示下一档未解锁项
    function add(group, id, title, desc, e, tier, repeat, m, t, u, series) {
      out.push({
        id: id, group: group, title: title, desc: desc, e: e,
        tier: tier, repeat: !!repeat, m: m || null, t: t || 0, u: u || '',
        series: series || m || group
      });
    }

    // 1) 相对体重力量俱乐部
    LIFT_ORDER.forEach(function (k) {
      BW_RATIOS[k].forEach(function (ratio) {
        var rText = fmtRatio(ratio) + '×';
        add(
          'bw_strength',
          'bw-' + k + '-' + ratio,
          LIFT_NAME[k] + ' ' + rText + ' 体重',
          LIFT_NAME[k] + '工作重量达到 ' + rText + ' 体重并完成目标',
          LIFT_E[k],
          Math.round(ratio * 100),
          false,
          'bw-' + k,
          ratio,
          '×BW',
          'bw-' + k
        );
      });
    });

    // 2) 力量三项总和俱乐部（深蹲 + 卧推 + 硬拉历史最高工作重量之和）
    CLUB_KG.forEach(function (kg) {
      add(
        'club',
        'club-' + kg,
        '三项 ' + kg + ' kg 俱乐部',
        '深蹲、卧推、硬拉历史最高工作重量之和达到 ' + kg + ' kg',
        '🏅',
        kg,
        false,
        'club',
        kg,
        'kg',
        'club'
      );
    });

    // 3) 跨计划周期通关
    CYCLES_N.forEach(function (n) {
      add(
        'cycle',
        'cycle-' + n,
        '周期通关 ×' + n,
        '跨计划完整跑完 ' + n + ' 轮训练周期',
        '🏁',
        n,
        false,
        'cycle',
        n,
        '轮',
        'cycle'
      );
    });

    // 4) 既有 54 枚完整保留
    COUNTS.forEach(function (n) {
      add('count', 'count-' + n, '第 ' + n + ' 次训练', '累计完成 ' + n + ' 次训练', '🎯', n, false, 'count', n, '次', 'count');
    });
    ADDS.forEach(function (n) {
      add('progress', 'adds-' + n, '累计加重 ' + n + ' 次', '累计 ' + n + ' 次有动作达到加重条件（按计划规则判定）', '📈', n, false, 'adds', n, '次', 'adds');
    });
    VOLUMES.forEach(function (v, i) {
      add('volume', 'vol-' + v.kg, v.title, v.desc, v.e, i + 1, false, 'volume', v.kg / 1000, 't', 'volume');
    });
    SESSION_VOLS.forEach(function (kg) {
      add('session', 'sess-' + kg, '单次 ' + kg / 1000 + ' 吨', '单次训练的容量（重量 × 次数）达到 ' + kg / 1000 + ' t', '💥', kg, false, 'sess', kg / 1000, 't', 'sess');
    });
    LIFT_ORDER.forEach(function (k) {
      LIFT_KG[k].forEach(function (kg) {
        add('strength', 'lift-' + k + '-' + kg, LIFT_NAME[k] + ' ' + kg + ' kg', '主项 ' + LIFT_NAME[k] + ' 的工作重量达到 ' + kg + ' kg，并完成当次目标', LIFT_E[k], kg, false, 'lift-' + k, kg, 'kg', 'lift-' + k);
      });
    });
    MONTH_N.forEach(function (n) {
      add('streak', 'month-' + n, '单月 ' + n + ' 练', '同一个自然月内训练 ' + n + ' 次', '📆', n, false, 'month', n, '次', 'month');
    });

    // 5) 有氧耐力与自重掌控
    CARDIO_MINS.forEach(function (mins) {
      var label = mins >= 60 && mins % 60 === 0 ? (mins / 60 + ' 小时') : (mins + ' 分钟');
      add('cardio', 'cardio-' + mins, '有氧累计 ' + label, '跨计划累计完成有氧训练 ' + mins + ' 分钟', '🫀', mins, false, 'cardio', mins, '分钟', 'cardio');
    });
    BW_REPS.forEach(function (reps) {
      add('bodyweight', 'bwreps-' + reps, '自重 ' + reps + ' 次', '累计完成自重动作 ' + reps + ' 次发力', '🤸', reps, false, 'bwreps', reps, '次', 'bwreps');
    });

    return out;
  }

  function groupRank(g) {
    for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === g) return GROUPS[i].rank;
    return 0;
  }

  function r1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  // ---------- 核心计算（纯函数、事件溯源、严格单调历史峰值） ----------
  function compute(sessions, opts) {
    opts = opts || {};
    var P = opts.params || {};
    var fallbackBW = Number(P.bodyWeight) || 0;
    var ds = defs(P), byId = {}, earned = {}, bySession = {}, events = [];
    ds.forEach(function (d) { byId[d.id] = d; });

    function award(id, sess, fact) {
      if (!byId[id]) return;
      var d = byId[id];
      if (!d.repeat && earned[id]) return;
      var cur = earned[id] || { id: id, count: 0 };
      cur.count += 1;
      cur.date = sess.date;
      cur.recordId = sess.id;
      cur.seq = sess.seq;
      if (fact) cur.fact = fact;
      earned[id] = cur;
      (bySession[sess.id] = bySession[sess.id] || []).push(id);
      events.push({ id: id, recordId: sess.id, fact: fact || '' });
    }

    var list = sessions.slice().sort(function (a, b) { return a.order - b.order; });
    list.forEach(function (s, i) { s.seq = i + 1; });
    var M = {};

    var cum = 0, addsNow = 0, sessMax = 0, cycleDone = 0, cardioNow = 0, bwRepsNow = 0;
    var liftMax = { squat: 0, bench: 0, deadlift: 0, ohp: 0 };
    var bwRatioMax = { squat: 0, bench: 0, deadlift: 0, ohp: 0 };
    var clubMax = 0;

    list.forEach(function (s) {
      var sv = Number(s.volume) || 0;
      if (COUNTS.indexOf(s.seq) >= 0) {
        award('count-' + s.seq, s, '终身累计第 ' + s.seq + ' 次有效训练');
      }

      var before = cum;
      cum += sv;
      VOLUMES.forEach(function (v) {
        if (before < v.kg && cum >= v.kg) {
          award('vol-' + v.kg, s, '终身累计容量达 ' + r2(cum / 1000) + ' t');
        }
      });

      if (sv > sessMax) sessMax = sv;
      SESSION_VOLS.forEach(function (kg) {
        if (sv >= kg) {
          award('sess-' + kg, s, '单次训练容量 ' + r2(sv / 1000) + ' t');
        }
      });

      var ab = addsNow;
      addsNow += Number(s.adds) || 0;
      ADDS.forEach(function (n) {
        if (ab < n && addsNow >= n) {
          award('adds-' + n, s, '累计完成 ' + addsNow + ' 次加重推进');
        }
      });

      var bw = Number(s.bw) > 0 ? Number(s.bw) : fallbackBW;
      LIFT_ORDER.forEach(function (k) {
        var w = Number(s.lifts && s.lifts[k]) || 0;
        if (w > liftMax[k]) liftMax[k] = w;
        LIFT_KG[k].forEach(function (kg) {
          if (w >= kg) {
            award('lift-' + k + '-' + kg, s, LIFT_NAME[k] + ' 工作重量 ' + r1(w) + ' kg');
          }
        });
        if (w > 0 && bw > 0) {
          var ratio = r2(w / bw);
          if (ratio > bwRatioMax[k]) bwRatioMax[k] = ratio;
          BW_RATIOS[k].forEach(function (targetR) {
            if (ratio >= targetR) {
              award('bw-' + k + '-' + targetR, s, LIFT_NAME[k] + ' ' + r1(w) + ' kg · 体重 ' + r1(bw) + ' kg（' + fmtRatio(ratio) + '×）');
            }
          });
        }
      });

      // 三项总和俱乐部：深蹲、卧推、硬拉三项均有真实完成纪录后按历史最高之和计算
      if (liftMax.squat > 0 && liftMax.bench > 0 && liftMax.deadlift > 0) {
        var sbd = r1(liftMax.squat + liftMax.bench + liftMax.deadlift);
        if (sbd > clubMax) clubMax = sbd;
        CLUB_KG.forEach(function (kg) {
          if (sbd >= kg) {
            award('club-' + kg, s, '蹲 ' + r1(liftMax.squat) + ' + 推 ' + r1(liftMax.bench) + ' + 拉 ' + r1(liftMax.deadlift) + ' = ' + sbd + ' kg');
          }
        });
      }

      if (s.cycleCompleted) {
        cycleDone += 1;
        CYCLES_N.forEach(function (n) {
          if (cycleDone >= n) {
            award('cycle-' + n, s, '累计完整通关第 ' + cycleDone + ' 轮训练周期');
          }
        });
      }

      var cm = Math.max(0, Number(s.cardioMins) || 0);
      if (cm > 0) {
        var cb = cardioNow;
        cardioNow += cm;
        CARDIO_MINS.forEach(function (m) {
          if (cb < m && cardioNow >= m) {
            award('cardio-' + m, s, '累计有氧训练达 ' + Math.round(cardioNow) + ' 分钟');
          }
        });
      }

      var br = Math.max(0, Number(s.bwReps) || 0);
      if (br > 0) {
        var bb = bwRepsNow;
        bwRepsNow += br;
        BW_REPS.forEach(function (n) {
          if (bb < n && bwRepsNow >= n) {
            award('bwreps-' + n, s, '累计自重发力达 ' + Math.round(bwRepsNow) + ' 次');
          }
        });
      }
    });

    M.count = list.length;
    M.volume = cum / 1000;
    M.sess = sessMax / 1000;
    M.adds = addsNow;
    M.club = r1(liftMax.squat + liftMax.bench + liftMax.deadlift);
    M.cycle = cycleDone;
    M.cardio = Math.round(cardioNow);
    M.bwreps = Math.round(bwRepsNow);
    LIFT_ORDER.forEach(function (k) {
      M['lift-' + k] = liftMax[k];
      M['bw-' + k] = bwRatioMax[k];
    });

    // 单月训练次数（历史最高单月水位线用于进度条，绝不随跨月清零倒退）
    var monthCnt = {}, monthMax = 0;
    list.forEach(function (s) {
      var ym = s.date.slice(0, 7);
      monthCnt[ym] = (monthCnt[ym] || 0) + 1;
      if (monthCnt[ym] > monthMax) monthMax = monthCnt[ym];
      if (MONTH_N.indexOf(monthCnt[ym]) >= 0) {
        award('month-' + monthCnt[ym], s, ym + ' 单月完成 ' + monthCnt[ym] + ' 次训练');
      }
    });
    M.month = monthMax;

    // 单次排序与同系列去重（只保留本次跨过的最高档）
    function prio(id) { var d = byId[id]; return groupRank(d.group) * 100000 + d.tier; }
    Object.keys(bySession).forEach(function (k) {
      var top = {};
      bySession[k].forEach(function (id) {
        var d = byId[id];
        if (d.m && (!top[d.m] || d.tier > byId[top[d.m]].tier)) top[d.m] = id;
      });
      bySession[k] = bySession[k].filter(function (id) { var d = byId[id]; return !d.m || top[d.m] === id; });
      bySession[k].sort(function (a, b) { return prio(b) - prio(a); });
    });

    function nextOf(arr, v) { for (var i = 0; i < arr.length; i++) if (v < arr[i]) return arr[i]; return null; }
    var progress = {
      count: { value: list.length, next: nextOf(COUNTS, list.length), unit: '次' },
      volume: { value: r2(cum / 1000), next: (function () { var n = nextOf(VOLUMES.map(function (v) { return v.kg; }), cum); return n ? n / 1000 : null; })(), unit: 't' }
    };

    var all = ds.slice();
    var prog = {};
    all.forEach(function (d) {
      if (!d.m) return;
      var v = Number(M[d.m]) || 0;
      prog[d.id] = { v: r2(v), t: d.t, u: d.u, pct: d.t ? Math.max(0, Math.min(1, v / d.t)) : 0 };
    });

    // 每个系列只揭示下一档未达成挑战（Progressive Disclosure，杜绝满屏灰格子）
    var seriesNext = {};
    all.forEach(function (d) {
      if (earned[d.id]) return;
      var sk = d.series || d.m || d.group;
      if (!seriesNext[sk] || d.tier < seriesNext[sk].tier) seriesNext[sk] = d;
    });
    var visibleNext = Object.keys(seriesNext).map(function (sk) { return seriesNext[sk]; })
      .sort(function (a, b) {
        var pa = prog[a.id] ? prog[a.id].pct : 0;
        var pb = prog[b.id] ? prog[b.id].pct : 0;
        if (pb !== pa) return pb - pa;
        return groupRank(b.group) - groupRank(a.group);
      });

    // 每一类里最接近的未达成目标
    var best = {};
    all.forEach(function (d) {
      if (!d.m || earned[d.id] || !prog[d.id]) return;
      var cur = best[d.group], pg = prog[d.id];
      if (!cur || pg.pct > prog[cur.id].pct || (pg.pct === prog[cur.id].pct && d.tier < cur.tier)) best[d.group] = d;
    });
    var nextGoals = Object.keys(best).map(function (g) { return { id: best[g].id, group: g, pct: prog[best[g].id].pct }; })
      .filter(function (x) { return x.pct > 0; })
      .sort(function (a, b) { return b.pct - a.pct; });

    return {
      defs: all,
      byId: byId,
      earned: earned,
      bySession: bySession,
      progress: progress,
      prog: prog,
      nextGoals: nextGoals,
      visibleNext: visibleNext,
      metrics: M,
      events: events,
      total: ds.length,
      earnedCount: ds.filter(function (d) { return earned[d.id]; }).length
    };
  }

  function pickOne(ids, seed, variant) {
    if (!ids || !ids.length) return '';
    var h = 2166136261, str = String(seed || '') + '|' + ids.slice().sort().join(',');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var sorted = ids.slice().sort();
    return sorted[(h + (Number(variant) || 0)) % sorted.length];
  }

  // ---------- 展示层精选（去杂、同系列峰值收敛、趣味吨位降级为点缀） ----------
  var TRIVIA_REFS = [
    { tons: 7300, unit: '座', name: '埃菲尔铁塔', e: '🗼' },
    { tons: 277, unit: '架', name: '空客 A380', e: '🛫' },
    { tons: 150, unit: '头', name: '成年蓝鲸', e: '🐋' },
    { tons: 41, unit: '架', name: '波音 737', e: '✈️' },
    { tons: 12, unit: '辆', name: '城市公交车', e: '🚌' },
    { tons: 5, unit: '头', name: '成年非洲象', e: '🐘' },
    { tons: 1.5, unit: '辆', name: '家用轿车', e: '🚗' }
  ];

  function buildVolumeTrivia(totalTons) {
    var t = r1(Number(totalTons) || 0);
    if (!(t > 0)) return null;
    for (var i = 0; i < TRIVIA_REFS.length; i++) {
      var ref = TRIVIA_REFS[i];
      if (t >= ref.tons) {
        var cnt = r1(t / ref.tons);
        var cntStr = cnt >= 10 ? String(Math.round(cnt)) : String(cnt);
        return {
          tons: t,
          e: ref.e,
          refName: ref.name,
          count: cnt,
          text: '累计已举起 ' + t + ' 吨 · 约 ' + cntStr + ' ' + ref.unit + ref.name
        };
      }
    }
    return {
      tons: t,
      e: '🏋️',
      refName: '',
      count: 0,
      text: '累计已举起 ' + t + ' 吨 · 力量正在一点点累积'
    };
  }

  var CORE_WALL_GROUPS = {
    bw_strength: 1,
    club: 1,
    cycle: 1,
    count: 1,
    cardio: 1,
    bodyweight: 1
  };

  /**
   * 为「目标 / 已点亮」界面提供做过减法的展示数据：
   *  - volumeTrivia：趣味吨位对照降级为顶部 1 行轻量点缀，不占徽章格子；
   *  - litPeak：仅保留核心高含金量系列，且同系列只展示当前达成的最高一档（若未填体重则以主项重量最高档平滑兜底）；
   *  - nextTargets：仅保留核心系列的紧邻下一档挑战（最多 6 枚），一屏可读完。
   */
  function curateWall(state, opts) {
    opts = opts || {};
    var st = state || {};
    var byId = st.byId || {};
    var earned = st.earned || {};
    var prog = st.prog || {};
    var metrics = st.metrics || {};

    var volumeTrivia = buildVolumeTrivia(metrics.volume);

    // 1) 已点亮峰值收敛：同 series 仅保留 tier 最高的那一枚
    var bwEarnedLift = {};
    Object.keys(earned).forEach(function (id) {
      var d = byId[id];
      if (d && d.group === 'bw_strength' && d.m && d.m.indexOf('bw-') === 0) {
        bwEarnedLift[d.m.slice(3)] = 1;
      }
    });

    var peakBySeries = {};
    var seriesCount = {};
    Object.keys(earned).forEach(function (id) {
      var d = byId[id], e = earned[id];
      if (!d || !e) return;
      var keep = !!CORE_WALL_GROUPS[d.group];
      // 未触发相对体重档位的主项（例如未填体重），用该主项的绝对重量最高档兜底，避免力量荣誉空白
      if (!keep && d.group === 'strength' && d.m && d.m.indexOf('lift-') === 0) {
        var lk = d.m.slice(5);
        if (!bwEarnedLift[lk]) keep = true;
      }
      if (!keep) return;
      var sk = d.series || d.m || d.group;
      seriesCount[sk] = (seriesCount[sk] || 0) + 1;
      if (!peakBySeries[sk] || d.tier > peakBySeries[sk].def.tier) {
        peakBySeries[sk] = { def: d, earned: e };
      }
    });

    var litPeak = Object.keys(peakBySeries).map(function (sk) {
      var item = peakBySeries[sk];
      return {
        id: item.def.id,
        group: item.def.group,
        series: sk,
        e: item.def.e,
        title: item.def.title,
        desc: item.earned.fact || item.def.desc,
        date: item.earned.date || '',
        seq: item.earned.seq || 0,
        tier: item.def.tier || 0,
        tiersCleared: seriesCount[sk] || 1,
        warm: item.def.group === 'bw_strength' || item.def.group === 'club' || item.def.group === 'cycle'
      };
    }).sort(function (a, b) {
      var ra = groupRank(a.group), rb = groupRank(b.group);
      if (rb !== ra) return rb - ra;
      if (b.date !== a.date) return b.date < a.date ? -1 : 1;
      return (b.tier || 0) - (a.tier || 0);
    });

    // 2) 下一步挑战（核心系列紧邻下一档，去掉趣味吨位/加重/单次容量/单月次数等噪音）
    var hasBWMetric = LIFT_ORDER.some(function (k) { return Number(metrics['bw-' + k]) > 0; });
    var nextTargets = (st.visibleNext || []).filter(function (d) {
      if (CORE_WALL_GROUPS[d.group]) return true;
      if (!hasBWMetric && d.group === 'strength') return true;
      return false;
    }).sort(function (a, b) {
      var pa = prog[a.id] ? prog[a.id].pct : 0;
      var pb = prog[b.id] ? prog[b.id].pct : 0;
      if ((pb > 0) !== (pa > 0)) return pb > 0 ? 1 : -1;
      if (pb !== pa) return pb - pa;
      return groupRank(b.group) - groupRank(a.group);
    }).slice(0, Number(opts.maxNext) || 6);

    return {
      volumeTrivia: volumeTrivia,
      litPeak: litPeak,
      litCount: litPeak.length,
      nextTargets: nextTargets
    };
  }

  return { GROUPS: GROUPS, defs: defs, compute: compute, pickOne: pickOne, groupRank: groupRank, curateWall: curateWall, buildVolumeTrivia: buildVolumeTrivia };
});
