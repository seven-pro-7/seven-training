/* 目标、隐藏惊喜与周期印章：纯计算模块，不读写存储、不联网，供 Web 与小程序共用。
 * 核心产品不变量（零负反馈）：
 *  1. 不输出截止倒计时、落后提醒或波动的达成时间预测；
 *  2. 所有挑战标杆均按「历史最高水位线」单调计算，减载或状态波动绝不倒退进度；
 *  3. 隐藏惊喜达成前绝不暴露在未解锁列表或进度提示中；
 *  4. 所有计划通用，不硬编码 T1/T2/T3 文案。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine'), require('./share'), require('./badges'));
  } else {
    root.GZGoals = factory(root.GZ, root.GZShare, root.GZBadges);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ, Share, Badges) {
  'use strict';

  var LIFT_LABEL = { squat: '深蹲', bench: '卧推', deadlift: '硬拉', ohp: '推举' };
  var LIFT_CANONICAL = { squat: '杠铃深蹲', bench: '平板卧推', deadlift: '传统硬拉', ohp: '站姿实力推' };
  var BW_RATIOS = {
    squat: [1.0, 1.25, 1.5, 1.75, 2.0],
    bench: [0.75, 1.0, 1.25, 1.5],
    deadlift: [1.25, 1.5, 1.75, 2.0, 2.25],
    ohp: [0.5, 0.75, 1.0]
  };

  var SURPRISE_DEFS = [
    { id: 'surp-comeback', e: '🌤️', title: '重新出发', desc: '间隔 14 天以上重新回到训练场，站上场本身就是态度' },
    { id: 'surp-deload', e: '🌿', title: '懂得休整', desc: '认真执行了一次减载训练，会收力才会走得更远' },
    { id: 'surp-all-add', e: '⚡', title: '状态拉满', desc: '单次训练有 3 项及以上动作同时达成加重' },
    { id: 'surp-double-pr', e: '🔥', title: '双线突破', desc: '同一次训练刷新 2 项及以上动作的个人新高' },
    { id: 'surp-explorer', e: '🧭', title: '多面探索', desc: '在 2 套及以上不同训练计划中都留下了真实足迹' },
    { id: 'surp-streak3-lift', e: '🪜', title: '连进三步', desc: '同一个动作连续 3 次有效训练都达成加重' },
    { id: 'surp-early', e: '🌅', title: '破晓开练', desc: '在清晨 05:00–07:30 完成一次训练记录' },
    { id: 'surp-night', e: '🌙', title: '夜幕收工', desc: '在晚间 21:30–24:00 仍留出时间给自己完成训练' }
  ];

  var SURPRISE_BY_ID = {};
  SURPRISE_DEFS.forEach(function (d) { SURPRISE_BY_ID[d.id] = d; });

  function r1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function fmtW(w) { return GZ && GZ.fmtW ? GZ.fmtW(w) : String(r1(w)); }

  function hasEntry(e, deload) {
    if (GZ && GZ.entryHasData) return GZ.entryHasData(e, deload);
    if (Share && Share.H && Share.H.hasEntry) return Share.H.hasEntry(e, deload);
    return !!e && !e.skip && (!!deload || (e.v !== null && e.v !== undefined && e.v !== ''));
  }

  function daysBetween(dateA, dateB) {
    var m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateA || ''));
    var m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateB || ''));
    if (!m1 || !m2) return 0;
    var t1 = Date.UTC(+m1[1], +m1[2] - 1, +m1[3]);
    var t2 = Date.UTC(+m2[1], +m2[2] - 1, +m2[3]);
    return Math.round((t2 - t1) / 86400000);
  }

  function shanghaiClock(ms) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      }).formatToParts(new Date(ms));
      var hour = 0, minute = 0;
      parts.forEach(function (p) {
        if (p.type === 'hour') hour = parseInt(p.value, 10) % 24;
        if (p.type === 'minute') minute = parseInt(p.value, 10);
      });
      return { hour: hour, minute: minute };
    } catch (e) {
      var d = new Date(ms);
      return { hour: d.getHours(), minute: d.getMinutes() };
    }
  }

  function extractMaxSetReps(it, e) {
    if (!it || it.inputMode === 'cardio') return 0;
    var best = 0;
    if (Array.isArray(e && e.sets) && e.sets.length) {
      e.sets.forEach(function (v) { best = Math.max(best, Number(v) || 0); });
    }
    if (Array.isArray(e && e.groups) && e.groups.length) {
      e.groups.forEach(function (g) { best = Math.max(best, Number(g && g.reps) || 0); });
    }
    if (!best) {
      var numIn = Number(it.input);
      if (isFinite(numIn) && numIn > 0) best = Math.max(best, numIn);
      if (it.input === '完成' || it.deload) best = Math.max(best, Number(it.reps) || 0);
      if (!best && Number(it.reps) > 0 && e && e.v !== '未完成') best = Math.max(best, Number(it.reps) || 0);
    }
    return Math.round(best);
  }

  function inferLiftKey(it) {
    if (!it) return '';
    if (it.lift && LIFT_LABEL[it.lift]) return it.lift;
    var n = String(it.name || '').trim();
    if (n === '杠铃深蹲') return 'squat';
    if (n === '平板卧推') return 'bench';
    if (n === '传统硬拉') return 'deadlift';
    if (n === '站姿实力推') return 'ohp';
    return '';
  }

  /**
   * 汇总全计划终身有效训练事实（纯计算，按日期与创建时间排序）。
   */
  function collectLifetime(db) {
    var createdMap = {};
    (db && db.records || []).forEach(function (r) {
      if (r && r.id) createdMap[r.id] = Number(r.createdAt) || 0;
    });
    var replays = GZ && GZ.replayAll
      ? GZ.replayAll(db)
      : [{ program: (GZ && GZ.activeProgram && GZ.activeProgram(db)) || { id: 'p_init', name: '训练计划', progression: 'gzclp' }, rp: GZ.replay(db) }];

    var sessions = [];
    replays.forEach(function (entry) {
      var prog = entry.program || { id: 'p_init', name: '训练计划', progression: 'gzclp' };
      var rp = entry.rp || { sessions: [] };
      (rp.sessions || []).forEach(function (s, idx) {
        if (!s || !s.rec || !/^\d{4}-\d{2}-\d{2}$/.test(s.rec.date || '')) return;
        var validItems = [];
        var adds = 0, vol = 0, cardioMins = 0;
        (s.items || []).forEach(function (it) {
          var e = (s.rec.entries || {})[it.slotId];
          if (!hasEntry(e, s.rec.deload) || it.judgment === '跳过') return;
          var equip = GZ && GZ.equipOf ? GZ.equipOf(it.name, it.equip) : (it.equip || '');
          var isCardio = it.inputMode === 'cardio' || equip === '有氧';
          var cMins = isCardio ? (Number(it.input) || 0) : 0;
          var w = it.deload ? Number(it.dWeight || it.weight) || 0 : (Number(it.weight) || 0);
          var maxSetReps = isCardio ? 0 : extractMaxSetReps(it, e);
          var iv = Number(it.volume) || 0;
          vol += iv;
          cardioMins += cMins;
          if (!it.deload && it.judgment === '加重') adds++;
          validItems.push({
            slotId: it.slotId,
            name: it.name,
            lift: inferLiftKey(it),
            role: it.role || (isCardio ? 'cardio' : 'accessory'),
            equip: equip,
            isCardio: isCardio,
            cardioMins: cMins,
            weight: w,
            e1rm: it.e1rm ? r1(it.e1rm) : 0,
            maxSetReps: maxSetReps,
            judgment: it.judgment || '',
            deload: !!it.deload || !!s.rec.deload,
            volume: iv
          });
        });
        if (!validItems.length) return;
        sessions.push({
          id: s.rec.id,
          programId: prog.id || 'p_init',
          programName: prog.name || '训练计划',
          progression: prog.progression || 'gzclp',
          date: s.rec.date,
          day: s.rec.day,
          week: s.week || 1,
          deload: !!s.rec.deload,
          createdAt: createdMap[s.rec.id] || Number(s.rec.createdAt) || 0,
          orderInProg: idx,
          volume: r2(vol),
          adds: adds,
          cardioMins: Math.round(cardioMins),
          items: validItems
        });
      });
    });

    sessions.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.orderInProg - b.orderInProg;
    });
    sessions.forEach(function (s, i) { s.seq = i + 1; });
    return { replays: replays, sessions: sessions };
  }

  /**
   * 隐藏惊喜彩蛋计算：达成前完全保密，达成即永久记录为正向纪念。
   */
  function computeSurprises(db, lifetime) {
    lifetime = lifetime || collectLifetime(db);
    var earned = {};
    var bySession = {};
    var events = [];

    function award(id, sess, extraDesc) {
      if (!SURPRISE_BY_ID[id] || earned[id]) return;
      var def = SURPRISE_BY_ID[id];
      var item = {
        id: id,
        e: def.e,
        title: def.title,
        desc: extraDesc || def.desc,
        date: sess.date,
        recordId: sess.id,
        seq: sess.seq
      };
      earned[id] = item;
      (bySession[sess.id] = bySession[sess.id] || []).push(item);
      events.push(item);
    }

    var seenPrograms = {};
    var priorExW = {};
    var priorExE1 = {};
    var addStreakByEx = {};
    var prevDate = '';

    lifetime.sessions.forEach(function (s) {
      // 1) 重新出发：间隔 >= 14 天回到训练场
      if (prevDate && daysBetween(prevDate, s.date) >= 14) {
        var gap = daysBetween(prevDate, s.date);
        award('surp-comeback', s, '间隔 ' + gap + ' 天后重返训练场，站上场本身就是态度');
      }
      prevDate = s.date;

      // 2) 懂得休整：认真执行减载训练
      if (s.deload) {
        award('surp-deload', s);
      }

      // 3) 状态拉满：单次 >= 3 项达成加重
      if (!s.deload && s.adds >= 3) {
        award('surp-all-add', s, '本次共 ' + s.adds + ' 项动作同时达成加重');
      }

      // 4) 多面探索：体验过 >= 2 套不同训练计划
      seenPrograms[s.programId] = 1;
      if (Object.keys(seenPrograms).length >= 2) {
        award('surp-explorer', s);
      }

      // 5) 双线突破 & 连进三步（仅统计非减载有效动作）
      var prNames = [];
      s.items.forEach(function (it) {
        if (it.deload || it.isCardio) return;
        var name = it.name;
        var hitPr = false;
        if (it.weight > 0) {
          if (priorExW[name] && it.weight > priorExW[name]) hitPr = true;
          priorExW[name] = Math.max(priorExW[name] || 0, it.weight);
        }
        if (!hitPr && it.e1rm > 0) {
          if (priorExE1[name] && it.e1rm > priorExE1[name] + 0.4) hitPr = true;
          priorExE1[name] = Math.max(priorExE1[name] || 0, it.e1rm);
        } else if (it.e1rm > 0) {
          priorExE1[name] = Math.max(priorExE1[name] || 0, it.e1rm);
        }
        if (hitPr && prNames.indexOf(name) < 0) prNames.push(name);

        if (it.judgment === '加重') {
          addStreakByEx[name] = (addStreakByEx[name] || 0) + 1;
          if (addStreakByEx[name] >= 3) {
            award('surp-streak3-lift', s, name + ' 连续 3 次有效训练稳步加重');
          }
        } else {
          addStreakByEx[name] = 0;
        }
      });
      if (prNames.length >= 2) {
        award('surp-double-pr', s, '同一次训练刷新 ' + prNames.slice(0, 2).join('、') + ' 等 ' + prNames.length + ' 项个人新高');
      }

      // 6) 破晓开练 / 夜幕收工（仅对真实时间戳生效，排除测试种子 1..4）
      if (s.createdAt > 1e11) {
        var clk = shanghaiClock(s.createdAt);
        var mins = clk.hour * 60 + clk.minute;
        if (mins >= 5 * 60 && mins <= 7 * 60 + 30) {
          award('surp-early', s);
        } else if (mins >= 21 * 60 + 30 && mins < 24 * 60) {
          award('surp-night', s);
        }
      }
    });

    return {
      earned: earned,
      bySession: bySession,
      list: events,
      byId: SURPRISE_BY_ID,
      count: events.length
    };
  }

  /**
   * 计划周期通关印章：完整跑完一整轮计划周期时沉淀的成就印章。
   */
  function computeCycleStamps(db, lifetime) {
    lifetime = lifetime || collectLifetime(db);
    var stamps = [];
    var bySession = {};

    lifetime.replays.forEach(function (entry) {
      var prog = entry.program || {};
      var rp = entry.rp || { sessions: [] };
      var pid = prog.id || 'p_init';
      var isActive = GZ && GZ.activePid ? GZ.activePid(db) === pid : true;
      var progDays = isActive ? (db.days || []) : ((prog.snap && prog.snap.days) || []);
      var progParams = isActive ? (db.params || {}) : ((prog.snap && prog.snap.params) || {});
      // 滚动计划只有显式规定了周期才颁发周期徽章。
      if (prog.trainingModel && !(progParams.weeksPerCycle > 0)) return;
      var dayIds = progDays.map(function (d) { return d.id; });
      if (!dayIds.length) return;
      var wpc = Math.max(1, Number(progParams.weeksPerCycle) || (prog.progression === 'gzclp' ? 8 : 4));

      var byWeek = {};
      var maxW = 0;
      (rp.sessions || []).forEach(function (s, idx) {
        if (!s || !s.rec || !/^\d{4}-\d{2}-\d{2}$/.test(s.rec.date || '')) return;
        var hasValid = (s.items || []).some(function (it) {
          return hasEntry((s.rec.entries || {})[it.slotId], s.rec.deload) && it.judgment !== '跳过';
        });
        if (!hasValid) return;
        var w = Number(s.week) || 1;
        if (w > maxW) maxW = w;
        if (!byWeek[w]) byWeek[w] = { days: {}, list: [] };
        byWeek[w].days[s.rec.day] = 1;
        byWeek[w].list.push({ sess: s, idx: idx });
      });

      var totalCycles = Math.floor(maxW / wpc);
      for (var c = 1; c <= totalCycles; c++) {
        var startW = (c - 1) * wpc + 1;
        var endW = c * wpc;
        var allComplete = true;
        var cycleSessions = [];
        for (var w = startW; w <= endW; w++) {
          var wk = byWeek[w];
          if (!wk) { allComplete = false; break; }
          for (var di = 0; di < dayIds.length; di++) {
            if (!wk.days[dayIds[di]]) { allComplete = false; break; }
          }
          if (!allComplete) break;
          cycleSessions = cycleSessions.concat(wk.list);
        }
        if (!allComplete || !cycleSessions.length) continue;

        cycleSessions.sort(function (a, b) {
          if (a.sess.rec.date !== b.sess.rec.date) return a.sess.rec.date < b.sess.rec.date ? -1 : 1;
          return a.idx - b.idx;
        });
        var first = cycleSessions[0].sess;
        var last = cycleSessions[cycleSessions.length - 1].sess;
        var vol = 0;
        var firstW = {}, lastW = {};
        cycleSessions.forEach(function (wrap) {
          var s = wrap.sess;
          (s.items || []).forEach(function (it) {
            if (!hasEntry((s.rec.entries || {})[it.slotId], s.rec.deload) || it.judgment === '跳过') return;
            vol += Number(it.volume) || 0;
            if (!it.deload && it.inputMode !== 'cardio' && Number(it.weight) > 0) {
              if (firstW[it.name] === undefined) firstW[it.name] = Number(it.weight);
              lastW[it.name] = Number(it.weight);
            }
          });
        });
        var bestGainName = '', bestGain = 0;
        Object.keys(lastW).forEach(function (name) {
          var g = r1(lastW[name] - (firstW[name] || 0));
          if (g > bestGain) { bestGain = g; bestGainName = name; }
        });
        var detail = '完整跑完 ' + wpc + (prog.trainingModel ? ' 轮 · ' : ' 周 · ') + cycleSessions.length + ' 练' +
          (bestGain > 0 ? (' · ' + bestGainName + ' +' + fmtW(bestGain) + ' kg') : (' · 累计 ' + (vol / 1000).toFixed(1) + ' t'));
        var stamp = {
          id: 'cycle:' + pid + ':' + c,
          programId: pid,
          programName: prog.name || '训练计划',
          cycle: c,
          weeks: wpc,
          sessions: cycleSessions.length,
          volume: Math.round(vol),
          startDate: first.rec.date,
          endDate: last.rec.date,
          recordId: last.rec.id,
          title: (prog.name || '训练计划') + ' 第 ' + c + (prog.trainingModel === 'wave' ? ' 个波浪完成' : prog.trainingModel ? ' 个周期完成' : ' 轮通关'),
          desc: detail
        };
        stamps.push(stamp);
        bySession[last.rec.id] = stamp;
      }
    });

    stamps.sort(function (a, b) { return a.endDate < b.endDate ? 1 : a.endDate > b.endDate ? -1 : b.cycle - a.cycle; });
    return { stamps: stamps, bySession: bySession, count: stamps.length };
  }

  /**
   * 评估单个可选挑战标杆（严格历史最高水位线，绝不倒退、无倒计时、无波动时间预测）。
   */
  function evaluateGoal(db, goal, lifetime, opts) {
    opts = opts || {};
    var norm = GZ && GZ.normalizeGoals ? GZ.normalizeGoals({ pinned: [goal] }).pinned[0] : goal;
    if (!norm) return null;
    lifetime = lifetime || collectLifetime(db);
    var bw = Number(db && db.params && db.params.bodyWeight) || 0;
    var atRecordId = opts.recordId || '';

    var target = 0, unit = '', title = norm.title || '', subLabel = '';
    if (norm.type === 'bw_ratio') {
      var lName = LIFT_LABEL[norm.lift] || norm.lift;
      target = bw > 0 ? r1(bw * norm.ratio) : 0;
      unit = 'kg';
      title = title || (lName + ' ' + norm.ratio + '× 体重');
      subLabel = bw > 0 ? ('目标工作重量 ' + fmtW(target) + ' kg（按体重 ' + fmtW(bw) + ' kg）') : '在设置中填写体重后自动换算目标重量';
    } else if (norm.type === 'exercise_weight') {
      target = r1(norm.target);
      unit = 'kg';
      title = title || (norm.name + ' ' + fmtW(target) + ' kg');
      subLabel = '最高完成工作重量标杆';
    } else if (norm.type === 'exercise_reps') {
      target = Math.round(norm.target);
      unit = '次';
      title = title || (norm.name + ' 单组 ' + target + ' 次');
      subLabel = '单组最高完成次数标杆';
    } else if (norm.type === 'cardio_monthly') {
      target = Math.round(norm.target);
      unit = '分钟';
      title = title || ('单月有氧 ' + target + ' 分钟');
      subLabel = '单自然月累计有氧时长标杆';
    }

    var highWater = 0;
    var beforeTargetHigh = 0;
    var achieved = false;
    var achievedDate = '';
    var achievedRecordId = '';
    var monthTotals = {};
    var monthTotalsBefore = {};
    var seenAt = false;
    var todayYM = (GZ && GZ.today ? GZ.today() : '').slice(0, 7);

    lifetime.sessions.forEach(function (s) {
      var isAt = !!(atRecordId && s.id === atRecordId);
      if (atRecordId && seenAt) return; // 评估截至某次训练的状态时，不混入其后记录

      var val = 0;
      if (norm.type === 'bw_ratio') {
        s.items.forEach(function (it) {
          if (it.deload || it.isCardio || it.equip === '自重') return;
          if (it.lift === norm.lift || it.name === LIFT_CANONICAL[norm.lift]) {
            if (it.judgment === '加重' || it.judgment === '保持' || it.judgment === '完成') {
              val = Math.max(val, it.weight);
            }
          }
        });
      } else if (norm.type === 'exercise_weight') {
        s.items.forEach(function (it) {
          if (it.deload || it.isCardio || it.equip === '自重') return;
          if (it.name === norm.name && it.weight > 0) val = Math.max(val, it.weight);
        });
      } else if (norm.type === 'exercise_reps') {
        s.items.forEach(function (it) {
          if (it.deload || it.isCardio) return;
          if (it.name === norm.name && it.maxSetReps > 0) val = Math.max(val, it.maxSetReps);
        });
      } else if (norm.type === 'cardio_monthly') {
        var ym = s.date.slice(0, 7);
        if (!isAt) monthTotalsBefore[ym] = (monthTotalsBefore[ym] || 0) + s.cardioMins;
        monthTotals[ym] = (monthTotals[ym] || 0) + s.cardioMins;
        val = monthTotals[ym];
      }

      if (!isAt && val > beforeTargetHigh) beforeTargetHigh = val;
      if (val > highWater) highWater = val;
      if (!achieved && target > 0 && highWater >= target) {
        achieved = true;
        achievedDate = s.date;
        achievedRecordId = s.id;
      }
      if (isAt) seenAt = true;
    });

    var current = r1(highWater);
    var pct = target > 0 ? Math.max(0, Math.min(100, Math.round((current / target) * 100))) : 0;
    var remain = target > 0 ? Math.max(0, r1(target - current)) : 0;
    var deltaInSession = atRecordId && seenAt ? Math.max(0, r1(highWater - beforeTargetHigh)) : 0;
    var unlockedInSession = !!(atRecordId && achieved && achievedRecordId === atRecordId);
    var curMonthMins = norm.type === 'cardio_monthly' && todayYM ? (monthTotals[todayYM] || 0) : 0;

    var progressText;
    if (target <= 0) {
      progressText = subLabel;
    } else if (achieved) {
      progressText = '已达成 · 历史最高 ' + fmtW(current) + ' ' + unit + (achievedDate ? '（' + achievedDate.slice(5).replace('-', '月') + '日）' : '');
    } else if (norm.type === 'cardio_monthly') {
      progressText = '单月最高 ' + Math.round(current) + ' / ' + target + ' 分钟' + (curMonthMins > 0 && curMonthMins < current ? (' · 本月已累计 ' + curMonthMins + ' 分钟') : '');
    } else {
      progressText = '历史最高 ' + fmtW(current) + ' / ' + fmtW(target) + ' ' + unit;
    }

    return {
      id: norm.id,
      type: norm.type,
      spec: norm,
      title: title,
      subLabel: subLabel,
      current: current,
      target: target,
      unit: unit,
      pct: pct,
      remain: remain,
      achieved: achieved,
      achievedDate: achievedDate,
      achievedRecordId: achievedRecordId,
      deltaInSession: deltaInSession,
      unlockedInSession: unlockedInSession,
      progressText: progressText
    };
  }

  function getPinnedChallenge(db, lifetime, opts) {
    var pinned = (db && db.goals && Array.isArray(db.goals.pinned)) ? db.goals.pinned : [];
    if (!pinned.length) return null;
    return evaluateGoal(db, pinned[0], lifetime, opts);
  }

  /**
   * 精选可选挑战推荐（最多 3 条，供用户自愿挑选；绝不强迫开启，绝不推荐已达成项）。
   */
  function recommendChallenges(db, lifetime) {
    lifetime = lifetime || collectLifetime(db);
    var out = [];
    var seen = {};
    var seenEx = {};
    var bw = Number(db && db.params && db.params.bodyWeight) || 0;
    var oneRM = (db && db.params && db.params.oneRM) || {};

    function exKeyOf(spec) {
      if (!spec) return '';
      if (spec.type === 'bw_ratio') return LIFT_CANONICAL[spec.lift] || spec.lift;
      if (spec.type === 'cardio_monthly') return '__cardio__';
      return spec.name || '';
    }
    function tryAdd(spec, reason) {
      if (out.length >= 3) return;
      var ev = evaluateGoal(db, spec, lifetime);
      var ek = exKeyOf(ev && ev.spec);
      if (!ev || ev.achieved || seen[ev.id] || (ek && seenEx[ek])) return;
      seen[ev.id] = 1;
      if (ek) seenEx[ek] = 1;
      out.push({ id: ev.id, spec: ev.spec, title: ev.title, current: ev.current, target: ev.target, unit: ev.unit, pct: ev.pct, progressText: ev.progressText, reason: reason });
    }

    // 识别当前计划偏向与动作
    var prog = GZ && GZ.activeProgram ? GZ.activeProgram(db) : null;
    var tpl = prog && prog.template ? prog.template : '';
    var hasCardio = false, bwExercises = [], leadExercises = [];
    (db && db.days || []).forEach(function (d) {
      (d.slots || []).forEach(function (s) {
        var eq = GZ && GZ.equipOf ? GZ.equipOf(s.name, s.equip) : s.equip;
        if (s.prog === 'cardio' || eq === '有氧') hasCardio = true;
        else if (eq === '自重' && bwExercises.indexOf(s.name) < 0) bwExercises.push(s.name);
        else if ((GZ && GZ.slotRole ? GZ.slotRole(s) : s.role) === 'main' && leadExercises.indexOf(s.name) < 0) leadExercises.push(s.name);
      });
    });

    // 1) 有氧类计划优先推荐月有氧时长标杆
    if (hasCardio || tpl === 'liss3' || tpl === 'hybrid4') {
      var cTargets = [150, 300, 500];
      for (var ci = 0; ci < cTargets.length; ci++) {
        var cEv = evaluateGoal(db, { type: 'cardio_monthly', target: cTargets[ci] }, lifetime);
        if (cEv && !cEv.achieved) {
          tryAdd(cEv.spec, '契合当前有氧计划节奏');
          break;
        }
      }
    }

    // 2) 有体重数据时，推荐极具社交含金量的相对体重俱乐部标杆
    if (bw > 0) {
      var liftOrder = tpl === 'strongcurves' ? ['squat', 'deadlift', 'bench'] : ['bench', 'squat', 'deadlift', 'ohp'];
      for (var li = 0; li < liftOrder.length && out.length < 2; li++) {
        var lk = liftOrder[li];
        var ratios = BW_RATIOS[lk] || [];
        for (var ri = 0; ri < ratios.length; ri++) {
          var rEv = evaluateGoal(db, { type: 'bw_ratio', lift: lk, ratio: ratios[ri] }, lifetime);
          if (rEv && !rEv.achieved && rEv.target > 0) {
            tryAdd(rEv.spec, '力量圈经典体重倍数标杆');
            break;
          }
        }
      }
    }

    // 3) 当前计划主打非四大项动作（如臀推、哑铃卧推、划船）或自重动作
    for (var ei = 0; ei < leadExercises.length && out.length < 3; ei++) {
      var exName = leadExercises[ei];
      var base = evaluateGoal(db, { type: 'exercise_weight', name: exName, target: 999 }, lifetime);
      var refW = base && base.current > 0 ? base.current : (oneRM.squat ? oneRM.squat * 0.65 : 50);
      var step = refW >= 80 ? 10 : 5;
      var targetW = Math.ceil((refW * 1.15) / step) * step;
      if (targetW <= (base ? base.current : 0)) targetW += step;
      tryAdd({ type: 'exercise_weight', name: exName, target: targetW }, '当前计划核心动作进阶');
    }

    if (bwExercises.length && out.length < 3) {
      var bName = bwExercises[0];
      var bCur = evaluateGoal(db, { type: 'exercise_reps', name: bName, target: 99 }, lifetime);
      var repTiers = [8, 10, 12, 15, 20];
      for (var bi = 0; bi < repTiers.length; bi++) {
        if (!bCur || repTiers[bi] > bCur.current) {
          tryAdd({ type: 'exercise_reps', name: bName, target: repTiers[bi] }, '自重掌控力标杆');
          break;
        }
      }
    }

    // 兜底：若还不足 2 条（例如未填体重的新手），按四大项给温和阶梯
    var fallbackLifts = [
      { name: '平板卧推', ref: Number(oneRM.bench) || 50 },
      { name: '杠铃深蹲', ref: Number(oneRM.squat) || 70 },
      { name: '传统硬拉', ref: Number(oneRM.deadlift) || 90 }
    ];
    for (var fi = 0; fi < fallbackLifts.length && out.length < 3; fi++) {
      var fl = fallbackLifts[fi];
      var curF = evaluateGoal(db, { type: 'exercise_weight', name: fl.name, target: 999 }, lifetime);
      var baseF = Math.max(curF ? curF.current : 0, fl.ref * 0.85);
      var tgtF = Math.ceil((baseF * 1.15) / 5) * 5;
      if (curF && tgtF <= curF.current) tgtF = curF.current + 5;
      tryAdd({ type: 'exercise_weight', name: fl.name, target: tgtF }, '循序渐进的阶段标杆');
    }

    return out;
  }

  /**
   * 上海时区自然日 / 自然周（周一至周日）/ 自然月工具（纯计算）。
   */
  function todayShanghai(dateInput) {
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return dateInput;
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(new Date());
      var y = '', m = '', d = '';
      parts.forEach(function (p) {
        if (p.type === 'year') y = p.value;
        if (p.type === 'month') m = p.value;
        if (p.type === 'day') d = p.value;
      });
      if (y && m && d) return y + '-' + m + '-' + d;
    } catch (e) {}
    var now = new Date();
    var mm = String(now.getMonth() + 1); if (mm.length < 2) mm = '0' + mm;
    var dd = String(now.getDate()); if (dd.length < 2) dd = '0' + dd;
    return now.getFullYear() + '-' + mm + '-' + dd;
  }

  function parseYMD(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3], ms: Date.UTC(+m[1], +m[2] - 1, +m[3]) };
  }

  function fmtYMD(ms) {
    var dt = new Date(ms);
    var y = dt.getUTCFullYear();
    var m = String(dt.getUTCMonth() + 1); if (m.length < 2) m = '0' + m;
    var d = String(dt.getUTCDate()); if (d.length < 2) d = '0' + d;
    return y + '-' + m + '-' + d;
  }

  function addDays(dateStr, delta) {
    var p = parseYMD(dateStr);
    if (!p) return dateStr;
    return fmtYMD(p.ms + delta * 86400000);
  }

  function weekRangeOf(dateStr) {
    var p = parseYMD(dateStr);
    if (!p) return { key: '', monday: '', sunday: '', label: '本周挑战', rangeText: '' };
    var dow = (new Date(p.ms).getUTCDay() + 6) % 7; // 0=Mon .. 6=Sun
    var monMs = p.ms - dow * 86400000;
    var sunMs = monMs + 6 * 86400000;
    // ISO week number via Thursday of this week
    var thu = new Date(monMs + 3 * 86400000);
    var isoYear = thu.getUTCFullYear();
    var jan4 = Date.UTC(isoYear, 0, 4);
    var jan4Dow = (new Date(jan4).getUTCDay() + 6) % 7;
    var wk1Mon = jan4 - jan4Dow * 86400000;
    var wkNo = Math.floor((monMs - wk1Mon) / (7 * 86400000)) + 1;
    var wkStr = wkNo < 10 ? ('0' + wkNo) : String(wkNo);
    var mon = fmtYMD(monMs), sun = fmtYMD(sunMs);
    return {
      key: isoYear + '-W' + wkStr,
      monday: mon,
      sunday: sun,
      label: '本周挑战',
      rangeText: mon.slice(5).replace('-', '/') + '–' + sun.slice(5).replace('-', '/')
    };
  }

  function monthRangeOf(dateStr) {
    var p = parseYMD(dateStr);
    if (!p) return { key: '', year: 0, month: 0, day: 1, daysInMonth: 30, start: '', end: '', label: '本月挑战' };
    var daysInMonth = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
    var ym = dateStr.slice(0, 7);
    var ddEnd = daysInMonth < 10 ? ('0' + daysInMonth) : String(daysInMonth);
    return {
      key: ym,
      year: p.y,
      month: p.m,
      day: p.d,
      daysInMonth: daysInMonth,
      start: ym + '-01',
      end: ym + '-' + ddEnd,
      label: p.m + '月挑战'
    };
  }

  function hashStr(s) {
    var h = 2166136261;
    var str = String(s || '');
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  function roundStep(val, step) {
    step = step || 1;
    return Math.ceil(val / step) * step;
  }

  function planProfile(db) {
    var days = (db && Array.isArray(db.days)) ? db.days : [];
    var program = db && GZ && GZ.activeProgram && GZ.activeProgram(db);
    var planDays = Math.max(2, Math.min(6, (program && program.preferredFrequency) || days.length || 4));
    var cardioSlots = 0, weightedSlots = 0;
    days.forEach(function (d) {
      (d.slots || []).forEach(function (s) {
        var eq = GZ && GZ.equipOf ? GZ.equipOf(s.name, s.equip) : (s.equip || '');
        if (eq === '有氧' || s.inputMode === 'cardio') cardioSlots++;
        else if (eq !== '自重') weightedSlots++;
      });
    });
    return { planDays: planDays, hasCardio: cardioSlots > 0, hasWeighted: weightedSlots > 0 };
  }

  function fmtPeriodValue(kind, val) {
    if (kind === 'sessions') return Math.round(val) + ' 练';
    if (kind === 'adds') return Math.round(val) + ' 项加重';
    if (kind === 'cardio') return Math.round(val) + ' 分钟';
    if (kind === 'volume') {
      if (val >= 1000) return r1(val / 1000) + ' t';
      return Math.round(val) + ' kg';
    }
    return String(r1(val));
  }

  function periodSpecTitle(kind, target) {
    if (kind === 'sessions') return '完成 ' + Math.round(target) + ' 次训练';
    if (kind === 'volume') return '累计容量 ' + (target >= 1000 ? (r1(target / 1000) + ' t') : (Math.round(target) + ' kg'));
    if (kind === 'adds') return '推进 ' + Math.round(target) + ' 项加重';
    if (kind === 'cardio') return '累计有氧 ' + Math.round(target) + ' 分钟';
    return '阶段挑战';
  }

  function periodSpecIcon(kind) {
    if (kind === 'sessions') return '🎯';
    if (kind === 'volume') return '⚡';
    if (kind === 'adds') return '📈';
    if (kind === 'cardio') return '🫀';
    return '🎯';
  }

  /**
   * 为指定周或月生成「跳一跳够得着」的候选列表（严格仅读取本周期之前的历史，周期内目标稳定不漂移）。
   */
  function buildPeriodCandidates(db, lifetime, scope, dateStr) {
    lifetime = lifetime || collectLifetime(db);
    var prof = planProfile(db);
    var sessions = lifetime.sessions || [];
    var out = [], seen = {};
    function pushCand(kind, target, reason) {
      target = kind === 'volume' ? Math.round(target) : Math.round(target);
      if (!(target > 0) || seen[kind]) return;
      seen[kind] = 1;
      out.push({
        kind: kind,
        target: target,
        title: periodSpecTitle(kind, target),
        e: periodSpecIcon(kind),
        reason: reason || ''
      });
    }

    if (scope === 'week') {
      var wk = weekRangeOf(dateStr);
      var winStart = addDays(wk.monday, -28);
      var byWk = {};
      sessions.forEach(function (s) {
        if (s.date >= winStart && s.date < wk.monday) {
          var k = weekRangeOf(s.date).key;
          if (!byWk[k]) byWk[k] = { sessions: 0, volume: 0, adds: 0, cardio: 0 };
          byWk[k].sessions += 1;
          byWk[k].volume += Number(s.volume) || 0;
          byWk[k].adds += Number(s.adds) || 0;
          byWk[k].cardio += Number(s.cardioMins) || 0;
        }
      });
      var wkKeys = Object.keys(byWk);
      var activeWeeks = wkKeys.length;

      if (activeWeeks === 0) {
        var starter = Math.max(2, Math.min(3, Math.ceil(prof.planDays * 0.75)));
        pushCand('sessions', starter, '贴合当前计划的轻松起步节奏');
        if (prof.hasCardio) pushCand('cardio', 50, '本计划有氧节奏');
        if (prof.hasWeighted) pushCand('adds', 2, '本周尝试推进 2 项加重');
      } else {
        var sumS = 0, sumV = 0, sumA = 0, sumC = 0;
        wkKeys.forEach(function (k) {
          sumS += byWk[k].sessions;
          sumV += byWk[k].volume;
          sumA += byWk[k].adds;
          sumC += byWk[k].cardio;
        });
        var avgS = sumS / activeWeeks;
        var avgV = sumV / activeWeeks;
        var avgA = sumA / activeWeeks;
        var avgC = sumC / activeWeeks;

        var tgtS = Math.max(2, Math.min(prof.planDays, Math.round(avgS + 0.35)));
        pushCand('sessions', tgtS, '按近 4 周频率温和设定');

        if (avgV >= 1000) {
          var vStep = avgV >= 10000 ? 1000 : (avgV >= 4000 ? 500 : 200);
          var tgtV = Math.max(1000, roundStep(avgV * 1.08, vStep));
          pushCand('volume', tgtV, '较近 4 周均量温和上浮约 8%');
        }
        if (avgA >= 1.5) {
          var tgtA = Math.max(2, Math.min(12, Math.round(avgA * 1.15)));
          pushCand('adds', tgtA, '按近期加重节奏设定的小挑战');
        }
        if (prof.hasCardio || avgC >= 20) {
          var tgtC = Math.max(30, roundStep(Math.max(30, avgC) * 1.1, 10));
          pushCand('cardio', tgtC, '稳态心肺耐力积累');
        }
      }
      return { period: wk, activeHistory: activeWeeks, candidates: out };
    }

    // scope === 'month'
    var mo = monthRangeOf(dateStr);
    // 计算本月有效起步日：一旦本月已有第 1 练即固定，确保月内目标永不跳动；月末新开也按剩余周数封顶
    var firstDayInMonth = 0;
    sessions.forEach(function (s) {
      if (s.date >= mo.start && s.date <= mo.end) {
        var dNum = parseInt(s.date.slice(8, 10), 10) || 1;
        if (!firstDayInMonth || dNum < firstDayInMonth) firstDayInMonth = dNum;
      }
    });
    var anchorDay = firstDayInMonth || mo.day || 1;
    var availDays = Math.max(1, mo.daysInMonth - anchorDay + 1);
    var availWeeks = Math.max(0.5, Math.min(4.3, availDays / 7));
    var scale = Math.min(1, availWeeks / 4);

    // 读取前 3 个自然月的历史
    var byMo = {};
    var prevStart = addDays(mo.start, -95);
    sessions.forEach(function (s) {
      if (s.date >= prevStart && s.date < mo.start) {
        var k = s.date.slice(0, 7);
        if (!byMo[k]) byMo[k] = { sessions: 0, volume: 0, adds: 0, cardio: 0 };
        byMo[k].sessions += 1;
        byMo[k].volume += Number(s.volume) || 0;
        byMo[k].adds += Number(s.adds) || 0;
        byMo[k].cardio += Number(s.cardioMins) || 0;
      }
    });
    var moKeys = Object.keys(byMo);
    var activeMonths = moKeys.length;
    var maxFeasible = Math.max(1, Math.min(prof.planDays * 4, Math.ceil(prof.planDays * availWeeks)));
    if (availDays <= 5 && firstDayInMonth === 0) maxFeasible = Math.min(maxFeasible, Math.max(1, Math.min(2, availDays)));

    if (activeMonths === 0) {
      var baseMonthS = Math.round(Math.max(2, prof.planDays * 0.75) * Math.min(4, Math.max(1, availWeeks)));
      var starterM = Math.max(1, Math.min(maxFeasible, baseMonthS));
      pushCand('sessions', starterM, availWeeks < 3.5 ? '按本月剩余时间贴心校准' : '贴合当前计划的月度节奏');
      if (prof.hasCardio) pushCand('cardio', Math.max(40, roundStep(160 * scale, 20)), '本计划月度有氧积累');
      if (prof.hasWeighted) pushCand('adds', Math.max(2, Math.round(6 * scale)), '本月稳步推进加重');
    } else {
      var mSumS = 0, mSumV = 0, mSumA = 0, mSumC = 0;
      moKeys.forEach(function (k) {
        mSumS += byMo[k].sessions;
        mSumV += byMo[k].volume;
        mSumA += byMo[k].adds;
        mSumC += byMo[k].cardio;
      });
      var mAvgS = mSumS / activeMonths;
      var mAvgV = mSumV / activeMonths;
      var mAvgA = mSumA / activeMonths;
      var mAvgC = mSumC / activeMonths;

      var tgtMS = Math.max(1, Math.min(maxFeasible, Math.round(Math.max(2, mAvgS * 1.08) * scale)));
      pushCand('sessions', tgtMS, '基于近期月度出勤温和上浮');

      if (mAvgV >= 3000) {
        var mvStep = mAvgV >= 30000 ? 2000 : 1000;
        var tgtMV = Math.max(2000, roundStep(mAvgV * 1.08 * scale, mvStep));
        pushCand('volume', tgtMV, '较近期月均容量温和提升约 8%');
      }
      if (mAvgA >= 4) {
        var tgtMA = Math.max(2, Math.round(mAvgA * 1.12 * scale));
        pushCand('adds', tgtMA, '按近期加重节奏设定的月度目标');
      }
      if (prof.hasCardio || mAvgC >= 60) {
        var tgtMC = Math.max(40, roundStep(Math.max(80, mAvgC) * 1.1 * scale, 20));
        pushCand('cardio', tgtMC, '月度有氧耐力进阶');
      }
    }

    return { period: mo, activeHistory: activeMonths, candidates: out };
  }

  function pickAutoCandidate(pack, scope) {
    var cands = pack.candidates || [];
    if (!cands.length) return { kind: 'sessions', target: scope === 'week' ? 2 : 6, title: periodSpecTitle('sessions', scope === 'week' ? 2 : 6), e: '🎯', reason: '轻松起步' };
    // 新手期（历史活跃周期少）默认给最直观的「训练次数」零负担入门
    var minHist = scope === 'week' ? 2 : 1;
    if (pack.activeHistory < minHist || cands.length === 1) return cands[0];
    // 稳定期像 Apple Watch 一样按周期 key 确定性轮换不同维度
    var idx = hashStr(scope + ':' + pack.period.key) % Math.min(cands.length, 3);
    return cands[idx] || cands[0];
  }

  function calcSecondaryTarget(primaryTarget) {
    if (primaryTarget <= 1) return 1;
    if (primaryTarget === 2) return 1;
    return Math.max(1, Math.min(primaryTarget - 1, Math.round(primaryTarget * 0.72)));
  }

  function dualPeriodTargets(db, lifetime, scope, dateStr) {
    var prof = planProfile(db);
    var sessions = (lifetime && lifetime.sessions) || [];
    if (scope === 'week') {
      var wk = weekRangeOf(dateStr);
      var primaryW = prof.planDays;
      var secondaryW = calcSecondaryTarget(primaryW);
      return { period: wk, primaryTarget: primaryW, secondaryTarget: secondaryW };
    }
    var mo = monthRangeOf(dateStr);
    var firstDayInMonth = 0;
    sessions.forEach(function (s) {
      if (s.date >= mo.start && s.date <= mo.end) {
        var dNum = parseInt(s.date.slice(8, 10), 10) || 1;
        if (!firstDayInMonth || dNum < firstDayInMonth) firstDayInMonth = dNum;
      }
    });
    var anchorDay = firstDayInMonth || mo.day || 1;
    var availDays = Math.max(1, mo.daysInMonth - anchorDay + 1);
    var availWeeks = Math.max(0.5, Math.min(4, availDays / 7));
    var primaryM = anchorDay <= 7
      ? prof.planDays * 4
      : Math.max(2, Math.min(prof.planDays * 4, Math.round(prof.planDays * availWeeks)));
    if (availDays <= 5 && firstDayInMonth === 0) {
      primaryM = Math.max(2, Math.min(3, availDays));
    }
    var secondaryM = calcSecondaryTarget(primaryM);
    return { period: mo, primaryTarget: primaryM, secondaryTarget: secondaryM };
  }

  function evaluatePeriodSpec(scope, period, spec, sessionsInPeriod, opts) {
    opts = opts || {};
    var kind = spec.kind || 'sessions';
    var target = Math.max(1, Number(spec.target) || 1);
    var secondaryTarget = kind === 'sessions'
      ? (Number(spec.secondaryTarget) || calcSecondaryTarget(target))
      : Math.max(1, Math.round(target * 0.72));
    if (secondaryTarget >= target && target > 1) secondaryTarget = target - 1;

    var sum = 0, primaryDate = '', secondaryDate = '';
    var unlockedPrimary = false, unlockedSecondary = false;
    var sorted = sessionsInPeriod.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (a.seq || 0) - (b.seq || 0);
    });

    sorted.forEach(function (s) {
      var delta = kind === 'sessions' ? 1
        : kind === 'volume' ? (Number(s.volume) || 0)
        : kind === 'adds' ? (Number(s.adds) || 0)
        : (Number(s.cardioMins) || 0);
      var before = sum;
      sum += delta;
      if (before < secondaryTarget && sum >= secondaryTarget) {
        if (!secondaryDate) secondaryDate = s.date;
        if (opts.recordId && s.id === opts.recordId) unlockedSecondary = true;
      }
      if (before < target && sum >= target) {
        if (!primaryDate) primaryDate = s.date;
        if (opts.recordId && s.id === opts.recordId) unlockedPrimary = true;
      }
    });

    var achieved = sum >= target;
    var secondaryAchieved = sum >= secondaryTarget;
    var pct = target > 0 ? Math.min(100, Math.round((sum / target) * 100)) : 0;
    var remain = Math.max(0, r1(target - sum));
    var secRemain = Math.max(0, r1(secondaryTarget - sum));
    var valueText = fmtPeriodValue(kind, sum);
    var targetText = fmtPeriodValue(kind, target);
    var remainText = fmtPeriodValue(kind, remain);
    var secRemainText = fmtPeriodValue(kind, secRemain);
    var secTargetText = fmtPeriodValue(kind, secondaryTarget);
    var title = periodSpecTitle(kind, target);
    var primaryLabel = scope === 'week' ? '本周满勤' : '月度满贯';
    var secondaryLabel = scope === 'week' ? '本周达标' : '月度达标';

    var progressText = achieved
      ? (primaryLabel + ' · ' + valueText)
      : secondaryAchieved
        ? ('已达次目标 ' + secTargetText + ' · 再差 ' + remainText + ' ' + primaryLabel)
        : (sum > 0
          ? ('距次目标还差 ' + secRemainText + ' · 主目标 ' + targetText)
          : ('次目标 ' + secTargetText + ' · 主目标 ' + targetText));

    var unlockedTier = unlockedPrimary ? 'primary' : (unlockedSecondary ? 'secondary' : '');
    return {
      id: scope + ':' + period.key + ':' + kind + ':' + target,
      scope: scope,
      key: period.key,
      label: period.label,
      rangeText: period.rangeText || (period.month ? (period.year + '年' + period.month + '月') : ''),
      kind: kind,
      e: scope === 'month' ? '🗓️' : periodSpecIcon(kind),
      title: title,
      current: r1(sum),
      target: target,
      pct: pct,
      remain: remain,
      achieved: achieved,
      secondaryAchieved: secondaryAchieved,
      tier: achieved ? 'primary' : (secondaryAchieved ? 'secondary' : 'none'),
      achievedDate: primaryDate || secondaryDate,
      unlockedInSession: !!(unlockedPrimary || unlockedSecondary),
      unlockedTier: unlockedTier,
      primary: {
        label: primaryLabel,
        target: target,
        targetText: targetText,
        remain: remain,
        remainText: remainText,
        achieved: achieved,
        achievedDate: primaryDate
      },
      secondary: {
        label: secondaryLabel,
        target: secondaryTarget,
        targetText: secTargetText,
        remain: secRemain,
        remainText: secRemainText,
        pctPos: target > 0 ? Math.min(92, Math.max(15, Math.round((secondaryTarget / target) * 100))) : 72,
        achieved: secondaryAchieved,
        achievedDate: secondaryDate
      },
      valueText: valueText,
      targetText: targetText,
      progressText: progressText,
      isCustom: !!opts.isCustom
    };
  }

  /**
   * 计算当前周与当前月的双档挑战（主目标=完整计划满勤，次目标=约 2/3–3/4 达标）。
   */
  function computePeriodChallenges(db, lifetime, nowDate, opts) {
    lifetime = lifetime || collectLifetime(db);
    opts = opts || {};
    var dateStr = todayShanghai(nowDate);
    var goals = GZ && GZ.normalizeGoals ? GZ.normalizeGoals(db && db.goals) : { pinned: [], periodOverrides: { week: null, month: null } };
    var po = goals.periodOverrides || { week: null, month: null };
    var allSessions = lifetime.sessions || [];

    function evalScope(scope) {
      var dual = dualPeriodTargets(db, lifetime, scope, dateStr);
      var pack = buildPeriodCandidates(db, lifetime, scope, dateStr);
      var period = dual.period;
      var ov = po[scope];
      var isCustom = !!(ov && ov.key === period.key);
      var chosen = isCustom
        ? ov
        : { kind: 'sessions', target: dual.primaryTarget, secondaryTarget: dual.secondaryTarget };
      var inPeriod = allSessions.filter(function (s) {
        if (scope === 'week') return s.date >= period.monday && s.date <= period.sunday;
        return s.date >= period.start && s.date <= period.end;
      });
      var ev = evaluatePeriodSpec(scope, period, chosen, inPeriod, { recordId: opts.recordId, isCustom: isCustom });
      ev.alternatives = pack.candidates.map(function (c) {
        return {
          key: period.key,
          kind: c.kind,
          target: c.target,
          title: c.title,
          e: c.e,
          reason: c.reason,
          active: c.kind === chosen.kind && Number(c.target) === Number(chosen.target)
        };
      });
      return ev;
    }

    return {
      date: dateStr,
      week: evalScope('week'),
      month: evalScope('month')
    };
  }

  /**
   * 获取指定周期（week / month）的可切换候选挑战列表。
   */
  function periodAlternatives(db, scope, lifetime, nowDate) {
    var sc = scope === 'month' ? 'month' : 'week';
    var res = computePeriodChallenges(db, lifetime, nowDate);
    return (res && res[sc] && Array.isArray(res[sc].alternatives)) ? res[sc].alternatives : [];
  }

  /**
   * 历史月度挑战达成印章：主目标满贯与次目标达标均沉淀为月度印章；未达标月份自然翻篇。
   */
  function computePeriodStamps(db, lifetime) {
    lifetime = lifetime || collectLifetime(db);
    var goals = GZ && GZ.normalizeGoals ? GZ.normalizeGoals(db && db.goals) : { periodOverrides: { month: null } };
    var poMonth = goals.periodOverrides && goals.periodOverrides.month;
    var allSessions = lifetime.sessions || [];
    var monthsMap = {};
    allSessions.forEach(function (s) {
      var ym = s.date.slice(0, 7);
      (monthsMap[ym] = monthsMap[ym] || []).push(s);
    });
    var yms = Object.keys(monthsMap).sort();
    var stamps = [];
    yms.forEach(function (ym) {
      var sampleDate = ym + '-15';
      var dual = dualPeriodTargets(db, lifetime, 'month', sampleDate);
      var isCustom = !!(poMonth && poMonth.key === ym);
      var chosen = isCustom ? poMonth : { kind: 'sessions', target: dual.primaryTarget, secondaryTarget: dual.secondaryTarget };
      var ev = evaluatePeriodSpec('month', dual.period, chosen, monthsMap[ym], { isCustom: isCustom });
      if (ev.achieved || ev.secondaryAchieved) {
        var isFull = ev.achieved;
        stamps.push({
          id: 'pm-' + ym,
          kind: 'period',
          scope: 'month',
          tier: isFull ? 'primary' : 'secondary',
          key: ym,
          e: isFull ? '🏆' : '🗓️',
          title: dual.period.month + (isFull ? '月满贯' : '月达标'),
          desc: (isFull ? ('完成 ' + ev.primary.targetText) : ('完成次目标 ' + ev.secondary.targetText)) + ' · 实际 ' + ev.valueText,
          date: ev.achievedDate || monthsMap[ym][monthsMap[ym].length - 1].date
        });
      }
    });
    return { count: stamps.length, stamps: stamps };
  }

  /**
   * 一次训练的高光事件与社交印章收敛：
   * 永远只挑 1 件最值得高兴的事包装，普通训练日温和兜底、绝不硬凑。
   */
  function computeSessionMoment(db, recordId, opts) {
    opts = opts || {};
    var lifetime = opts.lifetime || collectLifetime(db);
    var surprises = computeSurprises(db, lifetime);
    var cycles = computeCycleStamps(db, lifetime);
    var badgeState = opts.badgeState || (Share && Share.badgeState ? Share.badgeState(db) : null);

    var sessObj = null;
    if (recordId) {
      for (var si = 0; si < lifetime.sessions.length; si++) {
        if (lifetime.sessions[si].id === recordId) { sessObj = lifetime.sessions[si]; break; }
      }
    }
    var periods = computePeriodChallenges(db, lifetime, sessObj ? sessObj.date : null, { recordId: recordId });
    var periodDone = (periods.month && periods.month.unlockedInSession) ? periods.month
      : ((periods.week && periods.week.unlockedInSession) ? periods.week : null);

    var challenge = getPinnedChallenge(db, lifetime, { recordId: recordId });
    var newSurprises = (recordId && surprises.bySession[recordId]) ? surprises.bySession[recordId] : [];
    var newCycleStamp = (recordId && cycles.bySession[recordId]) ? cycles.bySession[recordId] : null;
    var newBadges = [];
    if (recordId && badgeState && badgeState.bySession && badgeState.bySession[recordId]) {
      newBadges = badgeState.bySession[recordId].map(function (id) {
        var d = badgeState.byId[id];
        return d ? { id: d.id, title: d.title, desc: d.desc, e: d.e, group: d.group } : null;
      }).filter(Boolean);
    }

    // 社交战报 P1 封面印章（优先级：周期通关 > 月度满贯 > 长期标杆 > 意外惊喜 > 月度达标 > 本周满勤/达标 > 里程碑）
    var socialStamp = null;
    if (newCycleStamp) {
      socialStamp = {
        kind: 'cycle',
        tag: '周期通关',
        e: '🏅',
        title: newCycleStamp.title,
        desc: newCycleStamp.desc
      };
    } else if (periods.month && periods.month.unlockedInSession && periods.month.unlockedTier === 'primary') {
      socialStamp = {
        kind: 'period',
        scope: 'month',
        tag: '月度满贯',
        e: '🏆',
        title: periods.month.label + ' · ' + periods.month.primary.targetText,
        desc: periods.month.progressText
      };
    } else if (challenge && challenge.unlockedInSession) {
      socialStamp = {
        kind: 'challenge',
        tag: '挑战标杆达成',
        e: '🏆',
        title: challenge.title,
        desc: challenge.progressText
      };
    } else if (newSurprises.length) {
      var sp0 = newSurprises[0];
      socialStamp = {
        kind: 'surprise',
        tag: '意外惊喜',
        e: sp0.e,
        title: sp0.title,
        desc: sp0.desc
      };
    } else if (periods.month && periods.month.unlockedInSession) {
      socialStamp = {
        kind: 'period',
        scope: 'month',
        tag: '月度达标',
        e: '🗓️',
        title: periods.month.label + ' · 次目标 ' + periods.month.secondary.targetText,
        desc: periods.month.progressText
      };
    } else if (periods.week && periods.week.unlockedInSession) {
      var wFull = periods.week.unlockedTier === 'primary';
      socialStamp = {
        kind: 'period',
        scope: 'week',
        tag: wFull ? '本周满勤' : '本周达标',
        e: wFull ? '🏆' : '🎯',
        title: wFull ? ('本周完成 ' + periods.week.primary.targetText) : ('本周达成次目标 ' + periods.week.secondary.targetText),
        desc: periods.week.progressText
      };
    } else if (newBadges.length) {
      var nb0 = newBadges[0];
      socialStamp = {
        kind: 'badge',
        tag: '里程碑',
        e: nb0.e || '🏅',
        title: nb0.title,
        desc: nb0.desc || '由本机真实训练累计解锁'
      };
    }

    return {
      challenge: challenge,
      challengeDone: !!(challenge && challenge.unlockedInSession),
      periodChallenges: periods,
      periodDone: periodDone,
      newSurprises: newSurprises,
      newCycleStamp: newCycleStamp,
      socialStamp: socialStamp,
      surprisesTotal: surprises.count,
      cycleStampsTotal: cycles.count
    };
  }

  /**
   * 首页极轻提示（零任务压力）：
   * 普通日子返回 null；仅在「自选标杆临门一脚」「本周最后 1 练收官」或「里程碑 >= 90%」时给 1 句轻提醒。
   */
  function computeHomeHint(db, vm, badgeState) {
    if (!db || !vm || vm.locked || vm.editing || vm.deload) return null;
    var lifetime = collectLifetime(db);

    // 1) 自选挑战标杆临门一脚（>= 90% 且未达成，且今日课表包含对应动作/有氧）
    var challenge = getPinnedChallenge(db, lifetime);
    if (challenge && !challenge.achieved && challenge.pct >= 90 && challenge.target > 0 && challenge.remain > 0) {
      var items = vm.items || [];
      var relevant = false;
      if (challenge.type === 'cardio_monthly') {
        relevant = items.some(function (it) { return !!it.isCardio; });
      } else if (challenge.type === 'bw_ratio') {
        var cname = LIFT_CANONICAL[challenge.spec.lift];
        relevant = items.some(function (it) { return it.lift === challenge.spec.lift || it.name === cname; });
      } else {
        relevant = items.some(function (it) { return it.name === challenge.spec.name; });
      }
      if (relevant) {
        return {
          kind: 'challenge_near',
          id: challenge.id,
          title: challenge.title,
          pct: challenge.pct,
          remain: challenge.remain,
          unit: challenge.unit
        };
      }
    }

    // 2) 本周收官日（还剩最后 1 练即完成本周）
    if (vm.round && vm.round.total >= 2 && vm.round.done === vm.round.total - 1) {
      return {
        kind: 'week_final',
        id: 'week-final-' + vm.week,
        title: '本周收官',
        done: vm.round.done,
        total: vm.round.total
      };
    }

    // 3) 里程碑临门一脚（提高到 >= 90% 避免频繁打扰）
    var bs = badgeState || (Share && Share.badgeState ? Share.badgeState(db) : null);
    var ng0 = bs && Array.isArray(bs.nextGoals) && bs.nextGoals[0];
    var def = ng0 && bs.byId && bs.byId[ng0.id];
    var pg = ng0 && bs.prog && bs.prog[ng0.id];
    if (def && pg && pg.t > 0) {
      var bPct = Math.min(99, Math.floor((pg.pct || 0) * 100));
      var bRemain = Math.max(0, r1(pg.t - pg.v));
      if (bPct >= 90 && bRemain > 0) {
        return {
          kind: 'badge_near',
          id: def.id,
          title: def.title,
          pct: bPct,
          remain: bRemain,
          unit: pg.u || ''
        };
      }
    }

    return null;
  }

  /**
   * 动作候选列表（供用户自定义挑战标杆时选择：当前计划动作 + 近期练过动作 + 常用动作库）。
   */
  function exerciseChoices(db, lifetime) {
    lifetime = lifetime || collectLifetime(db);
    var map = {}, order = [];
    function pushEx(name, equip, source) {
      if (!name || map[name]) return;
      var eq = GZ && GZ.equipOf ? GZ.equipOf(name, equip) : (equip || '');
      if (eq === '有氧') return;
      map[name] = { name: name, equip: eq, isBW: eq === '自重', source: source, best: 0 };
      order.push(name);
    }
    (db && db.days || []).forEach(function (d) {
      (d.slots || []).forEach(function (s) { pushEx(s.name, s.equip, 'plan'); });
    });
    lifetime.sessions.slice().reverse().forEach(function (s) {
      s.items.forEach(function (it) { if (!it.isCardio) pushEx(it.name, it.equip, 'history'); });
    });
    ['杠铃深蹲', '平板卧推', '传统硬拉', '站姿实力推', '臀推', '引体向上', '双杠臂屈伸', '哑铃卧推', '罗马尼亚硬拉', '高位下拉'].forEach(function (n) {
      pushEx(n, '', 'lib');
    });
    lifetime.sessions.forEach(function (s) {
      s.items.forEach(function (it) {
        if (it.deload || it.isCardio || !map[it.name]) return;
        var m = map[it.name];
        m.best = Math.max(m.best, m.isBW ? it.maxSetReps : it.weight);
      });
    });
    return order.map(function (n) { return map[n]; });
  }

  return {
    SURPRISE_DEFS: SURPRISE_DEFS,
    BW_RATIOS: BW_RATIOS,
    LIFT_LABEL: LIFT_LABEL,
    collectLifetime: collectLifetime,
    computeSurprises: computeSurprises,
    computeCycleStamps: computeCycleStamps,
    computePeriodChallenges: computePeriodChallenges,
    computePeriodStamps: computePeriodStamps,
    periodAlternatives: periodAlternatives,
    weekRangeOf: weekRangeOf,
    monthRangeOf: monthRangeOf,
    todayShanghai: todayShanghai,
    evaluateGoal: evaluateGoal,
    getPinnedChallenge: getPinnedChallenge,
    recommendChallenges: recommendChallenges,
    computeSessionMoment: computeSessionMoment,
    computeHomeHint: computeHomeHint,
    exerciseChoices: exerciseChoices
  };
});
