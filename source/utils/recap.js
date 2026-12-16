/* 战报洞察与可视化数据层：纯计算，不读写存储、不联网，供 Web 与小程序共用。
 * 所有突破、对比、部位热力、力量爬坡曲线与周期出勤矩阵均来自真实引擎回放，不编造任何指标。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine'), require('./badges'), require('./share'), require('./weekly'), require('./monthly'), require('./goals'));
  } else {
    root.GZRecap = factory(root.GZ, root.GZBadges, root.GZShare, root.GZWeekly, root.GZMonthly, root.GZGoals);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ, Badges, Share, Weekly, Monthly, Goals) {
  'use strict';

  var THEMES = [
    { id: 'dark', label: '曜黑' },
    { id: 'light', label: '纸白' }
  ];
  var DEFAULT_THEME = 'dark';

  var PAGES = [
    { id: 'cover', short: 'P1 封面', label: '突破封面' },
    { id: 'body', short: 'P2 部位负荷', label: '部位热力与负荷' },
    { id: 'cycle', short: 'P3 周期走势', label: '计划周期与走势' }
  ];
  var DEFAULT_PAGE = 'cover';

  var MUSCLE_REGIONS = [
    { id: 'quads', label: '股四头', view: 'front', parts: ['下肢·蹲', '下肢·单腿', '下肢·伸膝', '下肢·髋内收'] },
    { id: 'glutes_ham', label: '臀与后链', view: 'back', parts: ['下肢·髋铰链', '下肢·髋伸', '下肢·屈膝', '下肢·髋外展', '下背·伸髋'] },
    { id: 'calves', label: '小腿', view: 'both', parts: ['下肢·踝'] },
    { id: 'chest', label: '胸', view: 'front', parts: ['上肢·水平推', '上肢·水平内收'] },
    { id: 'back', label: '背', view: 'back', parts: ['上肢·水平拉', '上肢·垂直拉', '肩·斜方'] },
    { id: 'shoulders', label: '肩', view: 'both', parts: ['上肢·垂直推', '肩·前束', '肩·中束', '肩·后束'] },
    { id: 'arms', label: '手臂', view: 'both', parts: ['上肢·屈肘', '上肢·伸肘'] },
    { id: 'core', label: '核心', view: 'front', parts: ['核心·屈曲', '核心·屈髋', '核心·抗伸展', '核心·旋转', '核心'] }
  ];

  function normTheme(id) {
    return id === 'light' ? 'light' : DEFAULT_THEME;
  }
  function normPage(id) {
    for (var i = 0; i < PAGES.length; i++) if (PAGES[i].id === id) return id;
    return DEFAULT_PAGE;
  }
  function r1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
  function r0(n) { return Math.round(Number(n) || 0); }
  function comma(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function fmtW(w) { return GZ && GZ.fmtW ? GZ.fmtW(w) : String(r1(w)); }
  function nextWeightOf(it) {
    if (!it) return null;
    var raw = it.barNext != null ? it.barNext : (it.nextWeight != null ? it.nextWeight : (it.next && it.next.weight));
    return Number(raw) > 0 ? Number(raw) : null;
  }

  function regionOfPart(part) {
    if (!part) return null;
    for (var i = 0; i < MUSCLE_REGIONS.length; i++) {
      if (MUSCLE_REGIONS[i].parts.indexOf(part) >= 0) return MUSCLE_REGIONS[i].id;
    }
    if (part.indexOf('下肢') === 0) return 'quads';
    if (part.indexOf('肩') === 0) return 'shoulders';
    if (part.indexOf('核心') === 0) return 'core';
    if (part.indexOf('背') >= 0) return 'back';
    if (part.indexOf('胸') >= 0) return 'chest';
    return null;
  }

  function partOfExercise(db, name) {
    if (!name) return '';
    var found = GZ && GZ.libFindIn ? GZ.libFindIn(db, name) : null;
    if (found && found.part) return found.part;
    if (GZ && Array.isArray(GZ.LIB)) {
      for (var i = 0; i < GZ.LIB.length; i++) {
        if (GZ.LIB[i].name === name) return GZ.LIB[i].part || '';
      }
    }
    return '';
  }

  function isValidItem(s, it) {
    if (!it || it.judgment === '跳过') return false;
    var e = (s.rec && s.rec.entries) ? s.rec.entries[it.slotId] : null;
    return Share.H.hasEntry(e, s.rec && s.rec.deload);
  }

  function validPlanSessions(rp) {
    var all = [];
    var dated = [];
    ((rp && rp.sessions) || []).forEach(function (s, idx) {
      var valid = (s.items || []).some(function (it) { return isValidItem(s, it); });
      if (!valid) return;
      var item = { sess: s, idx: idx, vol: Share.sessionVolume(s) };
      all.push(item);
      if (/^\d{4}-\d{2}-\d{2}$/.test((s.rec && s.rec.date) || '')) dated.push(item);
    });
    return dated.length ? dated : all;
  }

  function aggregateMuscles(db, sessionList) {
    var map = {};
    MUSCLE_REGIONS.forEach(function (m) {
      map[m.id] = { id: m.id, label: m.label, view: m.view, sets: 0, volume: 0, exercises: [], level: 0, share: 0 };
    });
    var totalSets = 0;
    var cardioMins = 0;
    (sessionList || []).forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (!isValidItem(s, it)) return;
        if (it.inputMode === 'cardio') {
          cardioMins += Number(it.input) || 0;
          return;
        }
        var part = partOfExercise(db, it.name);
        var rid = regionOfPart(part);
        var sets = Number(it.deload ? it.dSets : it.sets) || 0;
        var vol = Number(it.volume) || 0;
        if (!rid || sets <= 0) return;
        var bucket = map[rid];
        bucket.sets += sets;
        bucket.volume += vol;
        if (bucket.exercises.indexOf(it.name) < 0) bucket.exercises.push(it.name);
        totalSets += sets;
      });
    });

    var maxSets = 0;
    var list = MUSCLE_REGIONS.map(function (m) {
      var b = map[m.id];
      b.volume = r0(b.volume);
      if (b.sets > maxSets) maxSets = b.sets;
      return b;
    });

    list.forEach(function (b) {
      b.share = totalSets > 0 ? Math.round(b.sets / totalSets * 100) : 0;
      if (b.sets <= 0) b.level = 0;
      else if (maxSets > 0 && b.sets >= Math.max(4, Math.ceil(maxSets * 0.72))) b.level = 3;
      else if (b.sets >= 3 || (maxSets > 0 && b.sets >= maxSets * 0.4)) b.level = 2;
      else b.level = 1;
    });

    var ranked = list.filter(function (b) { return b.sets > 0; }).sort(function (a, b) {
      return b.sets - a.sets || b.volume - a.volume;
    });
    var byId = {};
    list.forEach(function (b) { byId[b.id] = b; });

    return {
      regions: list,
      byId: byId,
      ranked: ranked,
      totalSets: totalSets,
      activeCount: ranked.length,
      cardioMins: r0(cardioMins)
    };
  }

  function planIdentity(db) {
    var prog = GZ.activeProgram ? GZ.activeProgram(db) : null;
    var progDef = GZ.progressionOf ? GZ.progressionOf(db) : { id: 'gzclp', name: 'GZCLP' };
    var days = db.days || [];
    var name = (prog && prog.name) || progDef.name || '训练计划';
    var isGzclp = progDef.id === 'gzclp';
    var splitLabel = days.length ? (days.length + ' 天分化') : '';
    var badge = progDef.name || (isGzclp ? 'GZCLP' : '周期计划');
    return {
      programId: prog ? prog.id : '',
      rolling: !!(prog && prog.trainingModel),
      name: name,
      progId: progDef.id || 'gzclp',
      progName: badge,
      isGzclp: isGzclp,
      daysPerWeek: days.length,
      splitLabel: splitLabel,
      fullLabel: name + (splitLabel && name.indexOf('天') < 0 ? ' · ' + splitLabel : '')
    };
  }

  function buildCycleMatrix(db, rp, highlightRecordId, focusWeek) {
    var days = db.days || [];
    var sessions = (rp && rp.sessions) || [];
    var maxWeek = focusWeek || 1;
    sessions.forEach(function (s) { if (s.week > maxWeek) maxWeek = s.week; });
    var rolling = !!db.params.__rounds;
    var totalWeeks = Math.max(maxWeek, Number(db.params && db.params.weeksPerCycle) || (rolling ? 1 : 4));
    var endW = Math.min(totalWeeks, Math.max(maxWeek, 4));
    var startW = Math.max(1, endW - 5);
    if (focusWeek && focusWeek < startW) {
      startW = Math.max(1, focusWeek - 1);
      endW = Math.min(totalWeeks, Math.max(startW + 5, focusWeek));
    }
    var recNext = GZ.recommend ? GZ.recommend(db, rp) : null;

    var byKey = {};
    sessions.forEach(function (s) {
      var valid = (s.items || []).some(function (it) { return isValidItem(s, it); });
      if (!valid) return;
      var key = s.week + '|' + s.rec.day;
      var prev = byKey[key];
      byKey[key] = {
        week: s.week,
        day: s.rec.day,
        recordId: s.rec.id,
        date: s.rec.date,
        deload: !!s.rec.deload,
        isToday: !!(highlightRecordId && s.rec.id === highlightRecordId) || !!(prev && prev.isToday)
      };
    });

    var rows = [];
    for (var w = startW; w <= endW; w++) {
      var cells = days.map(function (d) {
        var hit = byKey[w + '|' + d.id];
        if (hit) {
          return {
            day: d.id,
            status: hit.isToday ? 'today' : (hit.deload ? 'deload' : 'done'),
            date: hit.date
          };
        }
        var isNext = recNext && recNext.week === w && recNext.day === d.id;
        return {
          day: d.id,
          status: isNext ? 'next' : 'empty',
          date: ''
        };
      });
      rows.push({
        week: w,
        label: rolling ? w + '轮' : 'W' + w,
        deload: GZ.isDeloadWeek ? GZ.isDeloadWeek(w, db.params) : false,
        cells: cells
      });
    }

    var focusDone = 0;
    if (focusWeek) {
      days.forEach(function (d) { if (byKey[focusWeek + '|' + d.id]) focusDone++; });
    }

    return {
      dayIds: days.map(function (d) { return d.id; }),
      startWeek: startW,
      endWeek: endW,
      focusWeek: focusWeek || maxWeek,
      weekDone: focusDone,
      weekTotal: days.length,
      rows: rows
    };
  }

  function buildExerciseCurves(db, rp, targetSess, maxCurves) {
    maxCurves = maxCurves || 2;
    var sessions = (rp && rp.sessions) || [];
    var targetIdx = sessions.indexOf(targetSess);
    if (targetIdx < 0) targetIdx = sessions.length - 1;
    var progId = GZ.progressionOf ? GZ.progressionOf(db).id : 'gzclp';

    var candidates = (targetSess.items || []).filter(function (it) {
      return isValidItem(targetSess, it) && it.inputMode !== 'cardio' && Number(it.weight) > 0;
    });
    candidates.sort(function (a, b) {
      var rankA = (GZ.ROLE_RANK && GZ.ROLE_RANK[a.role]) || 9;
      var rankB = (GZ.ROLE_RANK && GZ.ROLE_RANK[b.role]) || 9;
      if (rankA !== rankB) return rankA - rankB;
      if ((a.judgment === '加重') !== (b.judgment === '加重')) return a.judgment === '加重' ? -1 : 1;
      return (Number(b.volume) || 0) - (Number(a.volume) || 0);
    });

    var picked = [];
    var seenNames = {};
    for (var ci = 0; ci < candidates.length && picked.length < maxCurves; ci++) {
      var cand = candidates[ci];
      if (seenNames[cand.name]) continue;
      seenNames[cand.name] = 1;
      var pts = [];
      for (var si = 0; si <= targetIdx; si++) {
        var s = sessions[si];
        (s.items || []).forEach(function (it) {
          if (!isValidItem(s, it) || it.inputMode === 'cardio') return;
          var same = (it.slotId === cand.slotId && it.name === cand.name);
          if (!same || !(Number(it.weight) > 0)) return;
          pts.push({
            week: s.week,
            date: s.rec.date,
            shortDate: Share.shortDate(s.rec.date),
            weight: Number(it.weight),
            e1rm: it.e1rm ? r1(it.e1rm) : null,
            added: it.judgment === '加重',
            isToday: si === targetIdx && it.slotId === cand.slotId
          });
        });
      }
      if (!pts.length) continue;
      if (pts.length > 8) pts = pts.slice(pts.length - 8);
      var firstW = pts[0].weight;
      var curW = Number(cand.weight);
      var nextW = nextWeightOf(cand);
      var deltaFromStart = r1(curW - firstW);
      var deltaToNext = nextW !== null ? r1(nextW - curW) : 0;
      picked.push({
        name: cand.name,
        slotId: cand.slotId,
        badge: cand.badge || (GZ.roleLabel ? GZ.roleLabel(progId, cand.role || 'main') : '主项'),
        unit: 'kg',
        currentWeight: curW,
        startWeight: firstW,
        nextWeight: nextW,
        deltaFromStart: deltaFromStart,
        deltaToNext: deltaToNext,
        added: cand.judgment === '加重',
        e1rm: cand.e1rm ? r1(cand.e1rm) : null,
        points: pts
      });
    }
    return picked;
  }

  function buildWeeklyCurves(db, rp, sessionsInScope, maxCurves) {
    maxCurves = maxCurves || 2;
    var sessions = (rp && rp.sessions) || [];
    var progId = GZ.progressionOf ? GZ.progressionOf(db).id : 'gzclp';
    var nameMap = {};
    (sessionsInScope || []).forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (!isValidItem(s, it) || it.inputMode === 'cardio' || !(Number(it.weight) > 0)) return;
        var prev = nameMap[it.name];
        var rk = it.role || 'accessory';
        var curRank = (GZ.ROLE_RANK && GZ.ROLE_RANK[rk]) || 9;
        var prevRank = prev ? ((GZ.ROLE_RANK && GZ.ROLE_RANK[prev.role]) || 9) : 99;
        if (!prev || curRank < prevRank || (curRank === prevRank && Number(it.weight) > prev.weight)) {
          nameMap[it.name] = { name: it.name, slotId: it.slotId, role: rk, badge: it.badge || (GZ.roleLabel ? GZ.roleLabel(progId, rk) : '主项'), weight: Number(it.weight), nextW: nextWeightOf(it), added: it.judgment === '加重' };
        }
      });
    });
    var list = Object.keys(nameMap).map(function (k) { return nameMap[k]; }).sort(function (a, b) {
      var ra = (GZ.ROLE_RANK && GZ.ROLE_RANK[a.role]) || 9;
      var rb = (GZ.ROLE_RANK && GZ.ROLE_RANK[b.role]) || 9;
      return ra - rb || b.weight - a.weight;
    }).slice(0, maxCurves);

    var scopeIds = {};
    (sessionsInScope || []).forEach(function (s) { scopeIds[s.rec.id] = 1; });

    return list.map(function (cand) {
      var pts = [];
      sessions.forEach(function (s) {
        (s.items || []).forEach(function (it) {
          if (!isValidItem(s, it) || it.name !== cand.name || (cand.slotId && it.slotId !== cand.slotId) || !(Number(it.weight) > 0)) return;
          pts.push({
            week: s.week,
            date: s.rec.date,
            shortDate: Share.shortDate(s.rec.date),
            weight: Number(it.weight),
            e1rm: it.e1rm ? r1(it.e1rm) : null,
            added: it.judgment === '加重',
            isToday: !!scopeIds[s.rec.id]
          });
        });
      });
      if (pts.length > 8) pts = pts.slice(pts.length - 8);
      var firstW = pts.length ? pts[0].weight : cand.weight;
      var curW = pts.length ? pts[pts.length - 1].weight : cand.weight;
      return {
        name: cand.name,
        badge: cand.badge,
        unit: 'kg',
        currentWeight: curW,
        startWeight: firstW,
        nextWeight: cand.nextW,
        deltaFromStart: r1(curW - firstW),
        deltaToNext: cand.nextW ? r1(cand.nextW - curW) : 0,
        added: cand.added,
        points: pts
      };
    });
  }

  function computeHighlights(db, rp, validList, pos, dayData, badges, curves) {
    var entry = validList[pos];
    var sess = entry.sess;
    var vol = entry.vol;
    var priorList = validList.slice(0, pos);
    var highlights = [];

    // 1. 真实 PR 检测（仅限此前至少有 1 次同动作或同计划历史记录时触发）
    var priorExMaxW = {};
    var priorExMaxE1 = {};
    var priorMaxVol = 0;
    var lastSameDay = null;
    priorList.forEach(function (p) {
      if (p.vol > priorMaxVol) priorMaxVol = p.vol;
      if (p.sess.rec.day === sess.rec.day) lastSameDay = p;
      (p.sess.items || []).forEach(function (it) {
        if (!isValidItem(p.sess, it) || it.deload || it.inputMode === 'cardio') return;
        var w = Number(it.weight) || 0;
        if (w > 0 && (!priorExMaxW[it.name] || w > priorExMaxW[it.name])) priorExMaxW[it.name] = w;
        if (it.e1rm && (!priorExMaxE1[it.name] || it.e1rm > priorExMaxE1[it.name])) priorExMaxE1[it.name] = it.e1rm;
      });
    });

    var prs = [];
    if (!sess.rec.deload) {
      (sess.items || []).forEach(function (it) {
        if (!isValidItem(sess, it) || it.inputMode === 'cardio') return;
        var w = Number(it.weight) || 0;
        if (w > 0 && priorExMaxW[it.name] && w > priorExMaxW[it.name]) {
          prs.push({
            kind: 'pr',
            metric: 'weight',
            name: it.name,
            prev: priorExMaxW[it.name],
            now: w,
            delta: r1(w - priorExMaxW[it.name]),
            tag: '新纪录',
            headline: it.name + ' ' + fmtW(w) + ' kg',
            detail: '刷新本计划最高工作重量（+' + fmtW(r1(w - priorExMaxW[it.name])) + ' kg）'
          });
        } else if (it.e1rm && priorExMaxE1[it.name] && it.e1rm > priorExMaxE1[it.name] + 0.4) {
          prs.push({
            kind: 'pr',
            metric: 'e1rm',
            name: it.name,
            prev: r1(priorExMaxE1[it.name]),
            now: r1(it.e1rm),
            delta: r1(it.e1rm - priorExMaxE1[it.name]),
            tag: '新纪录',
            headline: it.name + ' 估算1RM ' + fmtW(r1(it.e1rm)) + ' kg',
            detail: '刷新本计划最高估算 1RM（+' + fmtW(r1(it.e1rm - priorExMaxE1[it.name])) + ' kg）'
          });
        }
      });
    }
    if (prs.length) {
      highlights.push(prs[0]);
    } else if (priorList.length >= 1 && priorMaxVol > 0 && vol > priorMaxVol) {
      highlights.push({
        kind: 'pr',
        metric: 'volume',
        tag: '新纪录',
        headline: '单次容量新高 ' + comma(vol) + ' kg',
        detail: '超过此前最高单次 ' + comma(priorMaxVol) + ' kg（+' + comma(vol - priorMaxVol) + ' kg）'
      });
    }

    // 2. 同课次环比（较上一次同训练日）
    var vsSameDay = null;
    if (lastSameDay && lastSameDay.vol > 0 && vol > 0) {
      var diff = r0(vol - lastSameDay.vol);
      var pct = Math.round((vol - lastSameDay.vol) / lastSameDay.vol * 1000) / 10;
      vsSameDay = {
        prevVol: r0(lastSameDay.vol),
        prevDate: Share.shortDate(lastSameDay.sess.rec.date),
        diff: diff,
        pct: pct,
        up: diff >= 0,
        text: (diff >= 0 ? '+' : '') + comma(diff) + ' kg（' + (pct >= 0 ? '+' : '') + pct + '%）',
        shortText: '较上次 ' + sess.rec.day + ' ' + (pct >= 0 ? '+' : '') + pct + '%'
      };
      if (diff > 0) {
        highlights.push({
          kind: 'delta',
          tag: '同课提升',
          headline: '较上次 ' + sess.rec.day + ' +' + pct + '%',
          detail: comma(lastSameDay.vol) + ' → ' + comma(vol) + ' kg（+' + comma(diff) + ' kg）'
        });
      }
    }

    // 3. 真实加重跃迁
    var upgrades = [];
    (sess.items || []).forEach(function (it) {
      if (!isValidItem(sess, it) || it.judgment !== '加重') return;
      var curW = Number(it.weight) || 0;
      var nextW = nextWeightOf(it) || 0;
      var step = nextW > curW ? r1(nextW - curW) : 0;
      upgrades.push({
        name: it.name,
        curW: curW,
        nextW: nextW,
        step: step,
        text: step > 0 ? (it.name + ' ' + fmtW(curW) + ' → ' + fmtW(nextW) + ' kg') : (it.name + ' 达标加重')
      });
    });
    if (upgrades.length) {
      highlights.push({
        kind: 'upgrade',
        tag: '加重',
        count: upgrades.length,
        headline: upgrades[0].text,
        detail: upgrades.length > 1 ? ('本次共 ' + upgrades.length + ' 项动作达成加重条件') : '按计划规则判定，下次自动加重'
      });
    }

    // 4. 当次新点亮里程碑
    var newBadges = [];
    if (badges && badges.bySession && badges.bySession[sess.rec.id]) {
      newBadges = badges.bySession[sess.rec.id].map(function (id) {
        var d = badges.byId[id];
        return d ? { id: d.id, title: d.title, desc: d.desc, group: d.group } : null;
      }).filter(Boolean);
    }
    if (newBadges.length) {
      highlights.push({
        kind: 'badge',
        tag: '里程碑',
        headline: '解锁「' + newBadges[0].title + '」',
        detail: newBadges[0].desc || '本机真实记录累计达成'
      });
    }

    // 5. 首次记录或平稳完成时的诚实兜底
    if (!highlights.length) {
      if (priorList.length === 0) {
        highlights.push({
          kind: 'baseline',
          tag: '首记基准',
          headline: '完成计划第 1 练',
          detail: '本次重量与组次已存为起点基准，下次同课即可对比涨幅'
        });
      } else {
        highlights.push({
          kind: 'steady',
          tag: '稳步推进',
          headline: '完成 ' + sess.rec.day + (sess.dayName ? ' · ' + sess.dayName : ''),
          detail: '累计 ' + (dayData ? dayData.sets : 0) + ' 组有效训练，按计划节奏落盘'
        });
      }
    }

    // 下一个最接近的未解锁里程碑（目标梯度拉动）
    var nextGoal = null;
    if (badges && Array.isArray(badges.nextGoals) && badges.nextGoals.length) {
      var ng = badges.nextGoals[0];
      var def = badges.byId && badges.byId[ng.id];
      var pg = badges.prog && badges.prog[ng.id];
      if (def && pg && pg.t > 0) {
        var remain = Math.max(0, r1(pg.t - pg.v));
        nextGoal = {
          id: def.id,
          title: def.title,
          current: pg.v,
          target: pg.t,
          remain: remain,
          unit: pg.u || '',
          pct: Math.round(pg.pct * 100),
          summary: '距离「' + def.title + '」还差 ' + remain + (pg.u || '') + '（' + Math.round(pg.pct * 100) + '%）'
        };
      }
    }

    return {
      primary: highlights[0],
      list: highlights.slice(0, 3),
      prs: prs,
      upgrades: upgrades,
      vsSameDay: vsSameDay,
      newBadges: newBadges,
      nextGoal: nextGoal,
      isFirstSession: priorList.length === 0
    };
  }

  function buildCaptions(recap) {
    var id = recap.identity;
    var hl = recap.highlights;
    var lines1 = [];
    var titleLine = id.name + ' #' + recap.seq + '｜' + recap.title;
    lines1.push(titleLine);
    lines1.push('');
    lines1.push('本次总容量 ' + comma(recap.volume) + ' kg（' + recap.sets + ' 组 · ' + recap.rows.length + ' 项动作）' + (hl.vsSameDay ? '，' + hl.vsSameDay.shortText : '') + '。');
    if (hl.prs.length) {
      lines1.push('今日突破：' + hl.prs.map(function (p) { return p.headline; }).slice(0, 2).join('、') + '。');
    } else if (hl.upgrades.length) {
      lines1.push('今日加重：' + hl.upgrades.map(function (u) { return u.text; }).slice(0, 3).join('；') + '。');
    }
    if (hl.periodDone) {
      lines1.push('达成' + hl.periodDone.label + '：' + hl.periodDone.title + '（' + hl.periodDone.progressText + '）。');
    }
    if (hl.challengeDone && hl.challenge) {
      lines1.push('达成挑战标杆：' + hl.challenge.title + '（' + hl.challenge.progressText + '）。');
    }
    if (hl.newSurprises && hl.newSurprises.length) {
      lines1.push('意外惊喜：' + hl.newSurprises[0].title + '——' + hl.newSurprises[0].desc + '。');
    }
    if (hl.newCycleStamp) {
      lines1.push('周期通关：' + hl.newCycleStamp.title + '（' + hl.newCycleStamp.desc + '）。');
    }
    if (hl.newBadges.length) {
      lines1.push('达成里程碑：' + hl.newBadges[0].title + '。');
    }
    if (recap.muscles.ranked.length) {
      lines1.push('主要刺激：' + recap.muscles.ranked.slice(0, 3).map(function (m) { return m.label + ' ' + m.sets + ' 组'; }).join(' · ') + '。');
    }
    lines1.push('');
    lines1.push(recap.honestFun);
    var tags = ['#力量训练', '#训练打卡', '#健身记录', '#' + id.progName.replace(/\s+/g, '')];
    lines1.push(tags.join(' '));

    var lines2 = [
      titleLine + '（' + recap.weekText + '）',
      '',
      '【今日课表与推进】'
    ];
    recap.rows.forEach(function (r) {
      var tail = r.added ? ' [加重' + (r.nextWeight ? '→' + fmtW(r.nextWeight) + 'kg' : '') + ']' : '';
      lines2.push('· ' + r.name + '：' + r.metaLine + '（' + comma(r.volume) + ' kg）' + tail);
    });
    lines2.push('');
    lines2.push('【周期进度】累计第 ' + recap.seq + ' 练，' + recap.weekText + '已完成 ' + recap.matrix.weekDone + '/' + recap.matrix.weekTotal + ' 练。');
    lines2.push(recap.honestFun);
    lines2.push(tags.concat(['#训练计划']).join(' '));

    return {
      concise: lines1.join('\n'),
      detailed: lines2.join('\n')
    };
  }

  function buildSessionRecap(db, recordId, opts) {
    opts = opts || {};
    var rp = GZ.replay(db);
    var validList = validPlanSessions(rp);
    if (!validList.length) return null;

    var pos = validList.length - 1;
    if (recordId) {
      for (var i = 0; i < validList.length; i++) {
        if (validList[i].sess.rec.id === recordId) { pos = i; break; }
      }
    }
    var target = validList[pos];
    var sess = target.sess;
    var dayData = Share.build(db, sess.rec.id, opts);
    if (!dayData) return null;
    if (dayData.recordId && dayData.recordId !== sess.rec.id) {
      for (var j = 0; j < validList.length; j++) {
        if (validList[j].sess.rec.id === dayData.recordId) {
          pos = j;
          target = validList[j];
          sess = target.sess;
          break;
        }
      }
    }

    var identity = planIdentity(db);
    var badges = Share.badgeState(db);
    var muscles = aggregateMuscles(db, [sess]);
    var curves = buildExerciseCurves(db, rp, sess, 2);
    var matrix = buildCycleMatrix(db, rp, sess.rec.id, sess.week);
    var highlights = computeHighlights(db, rp, validList, pos, dayData, badges, curves);
    if (Goals && Goals.computeSessionMoment) {
      var gm = Goals.computeSessionMoment(db, sess.rec.id, { badgeState: badges });
      highlights.challenge = gm.challenge;
      highlights.challengeDone = gm.challengeDone;
      highlights.periodChallenges = gm.periodChallenges || null;
      highlights.periodDone = gm.periodDone || null;
      highlights.newSurprises = gm.newSurprises || [];
      highlights.newCycleStamp = gm.newCycleStamp || null;
      highlights.socialStamp = gm.socialStamp || null;
    } else {
      highlights.challenge = null;
      highlights.challengeDone = false;
      highlights.periodChallenges = null;
      highlights.periodDone = null;
      highlights.newSurprises = [];
      highlights.newCycleStamp = null;
      highlights.socialStamp = null;
    }

    // 累计统计（截至本次）
    var cumVol = 0, cumAdds = 0;
    for (var k = 0; k <= pos; k++) {
      cumVol += validList[k].vol;
      (validList[k].sess.items || []).forEach(function (it) {
        if (isValidItem(validList[k].sess, it) && it.judgment === '加重') cumAdds++;
      });
    }

    var rows = (dayData.rows || []).map(function (r) {
      var orig = null;
      (sess.items || []).forEach(function (it) { if (it.name === r.name && !orig) orig = it; });
      var nextW = nextWeightOf(orig);
      return {
        name: r.name,
        badge: r.badge || '',
        metaLine: r.metaLine || '',
        shortMeta: r.shortMeta || '',
        volume: r0(r.volume),
        sets: (r.setReps && r.setReps.length) ? r.setReps.length : (orig ? Number(orig.deload ? orig.dSets : orig.sets) || 0 : 0),
        setVols: Array.isArray(r.setVols) && r.setVols.length ? r.setVols : [r0(r.volume)],
        added: !!r.added,
        nextWeight: nextW,
        part: partOfExercise(db, r.name),
        region: regionOfPart(partOfExercise(db, r.name))
      };
    });

    var recap = {
      kind: 'day',
      recordId: sess.rec.id,
      seq: pos + 1,
      totalSessions: validList.length,
      date: sess.rec.date,
      shortDate: Share.shortDate(sess.rec.date),
      week: sess.week,
      weekText: GZ.weekText ? GZ.weekText(sess.week, db.params) : dayData.weekText,
      day: sess.rec.day,
      dayName: sess.dayName || '',
      title: sess.rec.day + (sess.dayName ? ' · ' + sess.dayName : ''),
      deload: !!sess.rec.deload,
      identity: identity,
      profile: dayData.profile,
      volume: r0(dayData.volume),
      sets: Number(dayData.sets) || 0,
      reps: Number(dayData.reps) || 0,
      adds: Number(dayData.adds) || 0,
      cumVolume: r0(cumVol),
      cumAdds: cumAdds,
      honestFun: dayData.honestFun || Share.honestVolumeFun(dayData.volume),
      rows: rows,
      muscles: muscles,
      curves: curves,
      matrix: matrix,
      highlights: highlights
    };
    recap.captions = buildCaptions(recap);
    return recap;
  }

  function buildWeekRecap(db, week, opts) {
    var wk = Weekly.build(db, week, opts || {});
    if (!wk) return null;
    var rp = GZ.replay(db);
    var cur = rp.sessions.filter(function (s) { return s.week === wk.week; });
    var validList = validPlanSessions(rp);
    var identity = planIdentity(db);
    var muscles = aggregateMuscles(db, cur);
    var curves = buildWeeklyCurves(db, rp, cur, 2);
    var matrix = buildCycleMatrix(db, rp, cur.length ? cur[cur.length - 1].rec.id : '', wk.week);
    var current = identity.rolling ? '本轮' : '本周', prior = identity.rolling ? '较上轮' : '较上周';
    var report = identity.rolling ? '训练复盘' : '训练周报';
    var vsPrev = wk.volDelta !== null ? {
      pct: wk.volDelta,
      up: wk.volDelta >= 0,
      shortText: prior + ' ' + (wk.volDelta >= 0 ? '+' : '') + wk.volDelta + '%'
    } : null;

    var primaryHl = vsPrev && vsPrev.up
      ? { kind: 'delta', tag: '容量提升', headline: current + prior + ' +' + vsPrev.pct + '%', detail: '完成 ' + wk.sessions + '/' + wk.total + ' 次训练，累计 ' + comma(wk.volume) + ' kg' }
      : wk.adds > 0
        ? { kind: 'upgrade', tag: '加重', headline: current + ' ' + wk.adds + ' 项达成加重', detail: '完成 ' + wk.sessions + '/' + wk.total + ' 次训练，共 ' + wk.sets + ' 组' }
        : { kind: 'steady', tag: '训练进度', headline: wk.weekText + ' · ' + wk.sessions + '/' + wk.total + ' 练', detail: '累计容量 ' + comma(wk.volume) + ' kg，按周期推进' };

    var rows = (wk.sessionRows || []).map(function (s) {
      return {
        name: s.day + (s.dayName ? ' · ' + s.dayName : ''),
        metaLine: s.shortDate + ' · ' + s.itemsCount + ' 项 · ' + s.sets + ' 组',
        shortMeta: s.shortDate + ' · ' + s.sets + ' 组',
        volume: r0(s.volume),
        sets: s.sets,
        setVols: (s.exBars || []).map(function (b) { return Number(b.volume) || 0; }),
        added: s.adds > 0,
        nextWeight: null
      };
    });

    var recap = {
      kind: 'week',
      week: wk.week,
      weeks: wk.weeks,
      seq: wk.week,
      seqPrefix: identity.rolling ? 'R' : 'W',
      totalSessions: validList.length,
      shortDate: wk.range || wk.weekText,
      weekText: wk.weekText,
      title: wk.weekText + ' · ' + report,
      identity: identity,
      profile: wk.profile,
      volume: r0(wk.volume),
      sets: wk.sets,
      reps: wk.reps,
      adds: wk.adds,
      cumVolume: r0(wk.volume),
      cumAdds: wk.adds,
      honestFun: wk.honestFun || Share.honestVolumeFun(wk.volume),
      rows: rows,
      muscles: muscles,
      curves: curves,
      matrix: matrix,
      highlights: {
        primary: primaryHl,
        list: [primaryHl],
        prs: [],
        upgrades: [],
        vsSameDay: vsPrev,
        newBadges: [],
        nextGoal: null,
        isFirstSession: false
      },
      raw: wk
    };
    recap.captions = {
      concise: identity.name + ' · ' + wk.weekText + report + '\n完成 ' + wk.sessions + '/' + wk.total + ' 练，累计容量 ' + comma(wk.volume) + ' kg' + (vsPrev ? '（' + vsPrev.shortText + '）' : '') + (wk.adds ? '，加重 ' + wk.adds + ' 项' : '') + '。\n' + recap.honestFun + '\n#力量训练 #训练复盘 #' + identity.progName.replace(/\s+/g, ''),
      detailed: wk.caption || ''
    };
    return recap;
  }

  function buildMonthRecap(db, ym, opts) {
    var mo = Monthly.build(db, ym, opts || {});
    if (!mo) return null;
    var rp = GZ.replay(db);
    var cur = rp.sessions.filter(function (s) { return s.rec && s.rec.date && s.rec.date.slice(0, 7) === mo.ym; });
    var validList = validPlanSessions(rp);
    var identity = planIdentity(db);
    var muscles = aggregateMuscles(db, cur);
    var curves = buildWeeklyCurves(db, rp, cur, 2);
    var lastWeek = cur.length ? cur[cur.length - 1].week : 1;
    var matrix = buildCycleMatrix(db, rp, cur.length ? cur[cur.length - 1].rec.id : '', lastWeek);
    var vsPrev = mo.volDelta !== null ? {
      pct: mo.volDelta,
      up: mo.volDelta >= 0,
      shortText: '较上月 ' + (mo.volDelta >= 0 ? '+' : '') + mo.volDelta + '%'
    } : null;

    var ymLabel = mo.title || (Monthly.ymText ? Monthly.ymText(mo.ym) : mo.ym);
    var sessionCount = Number(mo.n) || cur.length;
    var primaryHl = vsPrev && vsPrev.up
      ? { kind: 'delta', tag: '月度提升', headline: '本月较上月 +' + vsPrev.pct + '%', detail: '出勤 ' + sessionCount + ' 练 / ' + mo.days + ' 天，累计 ' + comma(mo.volume) + ' kg' }
      : mo.adds > 0
        ? { kind: 'upgrade', tag: '加重', headline: '本月累计加重 ' + mo.adds + ' 项', detail: '出勤 ' + sessionCount + ' 练 / ' + mo.days + ' 天，共 ' + mo.sets + ' 组' }
        : { kind: 'steady', tag: '月度完成', headline: ymLabel + ' · 出勤 ' + sessionCount + ' 练', detail: '累计容量 ' + comma(mo.volume) + ' kg' };

    var rows = [];
    if (sessionCount <= 6) {
      cur.forEach(function (s) {
        var sv = Share.sessionVolume(s), ss = 0, sa = 0;
        var bars = [];
        s.items.forEach(function (it) {
          if (!isValidItem(s, it)) return;
          ss += Number(it.deload ? it.dSets : it.sets) || 0;
          if (it.judgment === '加重') sa++;
          bars.push(Number(it.volume) || 0);
        });
        rows.push({
          name: s.rec.day + (s.dayName ? ' · ' + s.dayName : ''),
          metaLine: Share.shortDate(s.rec.date) + ' · ' + ss + ' 组',
          shortMeta: Share.shortDate(s.rec.date),
          volume: r0(sv),
          sets: ss,
          setVols: bars.length ? bars : [r0(sv)],
          added: sa > 0,
          nextWeight: null
        });
      });
    } else {
      var byW = {};
      cur.forEach(function (s) {
        var b = byW[s.week] || { week: s.week, n: 0, vol: 0, sets: 0, adds: 0, bars: [] };
        var sv = Share.sessionVolume(s);
        b.n++; b.vol += sv; b.bars.push(r0(sv));
        s.items.forEach(function (it) {
          if (!isValidItem(s, it)) return;
          b.sets += Number(it.deload ? it.dSets : it.sets) || 0;
          if (it.judgment === '加重') b.adds++;
        });
        byW[s.week] = b;
      });
      Object.keys(byW).map(Number).sort(function (a, b) { return a - b; }).forEach(function (w) {
        var b = byW[w];
        rows.push({
          name: GZ.weekText(w, db.params),
          metaLine: b.n + ' 练 · ' + b.sets + ' 组',
          shortMeta: b.n + ' 练',
          volume: r0(b.vol),
          sets: b.sets,
          setVols: b.bars,
          added: b.adds > 0,
          nextWeight: null
        });
      });
    }

    var recap = {
      kind: 'month',
      ym: mo.ym,
      months: mo.months,
      seq: sessionCount,
      seqPrefix: '×',
      totalSessions: validList.length,
      shortDate: ymLabel,
      weekText: ymLabel,
      title: ymLabel + ' · 训练月报',
      identity: identity,
      profile: mo.profile,
      volume: r0(mo.volume),
      sets: mo.sets,
      reps: mo.reps,
      adds: mo.adds,
      cumVolume: r0(mo.volume),
      cumAdds: mo.adds,
      honestFun: mo.honestFun || Share.honestVolumeFun(mo.volume),
      rows: rows,
      muscles: muscles,
      curves: curves,
      matrix: matrix,
      highlights: {
        primary: primaryHl,
        list: [primaryHl],
        prs: [],
        upgrades: [],
        vsSameDay: vsPrev,
        newBadges: (mo.milestones || []).slice(0, 2),
        nextGoal: null,
        isFirstSession: false
      },
      raw: mo
    };
    recap.captions = {
      concise: identity.name + ' · ' + ymLabel + '月报\n出勤 ' + sessionCount + ' 练 / ' + mo.days + ' 天，累计容量 ' + comma(mo.volume) + ' kg' + (vsPrev ? '（' + vsPrev.shortText + '）' : '') + (mo.adds ? '，加重 ' + mo.adds + ' 项' : '') + '。\n' + recap.honestFun + '\n#力量训练 #月度复盘 #' + identity.progName.replace(/\s+/g, ''),
      detailed: mo.caption || ''
    };
    return recap;
  }

  /** 在 这次 / 周报 / 月报 之间切换时，锚定到当前正在查看的同一训练阶段，避免跳到其他周或首周 */
  function syncKindTarget(db, cur, nextKind) {
    if (!cur || !db) return {};
    var rp = GZ.replay(db);
    var validList = validPlanSessions(rp);
    if (nextKind === 'week') {
      if (cur.kind === 'day' && cur.week) return { week: cur.week };
      if (cur.kind === 'month' && cur.ym) {
        for (var i = validList.length - 1; i >= 0; i--) {
          var d = validList[i].sess.rec && validList[i].sess.rec.date;
          if (d && d.slice(0, 7) === cur.ym) return { week: validList[i].sess.week };
        }
      }
      return { week: cur.week || null };
    }
    if (nextKind === 'month') {
      if (cur.kind === 'day' && cur.date) return { ym: cur.date.slice(0, 7) };
      if (cur.kind === 'week' && cur.week) {
        for (var j = validList.length - 1; j >= 0; j--) {
          var s = validList[j].sess;
          if (s.week === cur.week && s.rec && s.rec.date) return { ym: s.rec.date.slice(0, 7) };
        }
      }
      return { ym: cur.ym || null };
    }
    if (nextKind === 'day') {
      if (cur.kind === 'week' && cur.week) {
        for (var k = validList.length - 1; k >= 0; k--) {
          if (validList[k].sess.week === cur.week) return { id: validList[k].sess.rec.id };
        }
      }
      if (cur.kind === 'month' && cur.ym) {
        for (var m = validList.length - 1; m >= 0; m--) {
          var dm = validList[m].sess.rec && validList[m].sess.rec.date;
          if (dm && dm.slice(0, 7) === cur.ym) return { id: validList[m].sess.rec.id };
        }
      }
      return { id: cur.recordId || null };
    }
    return {};
  }

  return {
    THEMES: THEMES,
    DEFAULT_THEME: DEFAULT_THEME,
    PAGES: PAGES,
    DEFAULT_PAGE: DEFAULT_PAGE,
    MUSCLE_REGIONS: MUSCLE_REGIONS,
    normTheme: normTheme,
    normPage: normPage,
    regionOfPart: regionOfPart,
    aggregateMuscles: aggregateMuscles,
    buildSessionRecap: buildSessionRecap,
    buildWeekRecap: buildWeekRecap,
    buildMonthRecap: buildMonthRecap,
    syncKindTarget: syncKindTarget
  };
});
