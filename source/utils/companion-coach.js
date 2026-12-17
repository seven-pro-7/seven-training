/**
 * 训练伙伴教练文案与防重复选词层（Web / 小程序通用纯逻辑）。
 * 只消费引擎、recap、badges 既有计算结果，不另算进阶规则，不写训练记录。
 * 绝不出现 T1/T2/T3 硬编码，兼容杠铃 / 哑铃 / 负重 / 自重 / 有氧与全部计划模板。
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./home-copy') : root.HomeCopy, node ? require('./set-log') : root.SetLog,
    node ? require('./companion-copy') : root.CompanionCopy,
    node ? require('./companion-picker') : root.CompanionPicker);
  if (node) module.exports = api;
  else root.CompanionCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Home, SetLog, Copy, Picker) {
  'use strict';
  var POOLS = Copy.pools;
  var sharedPicker = Picker.createPicker();
  var shortLift = Home.shortLift;

  function shanghaiClock(ms, fn) {
    if (typeof fn === 'function') return fn(ms);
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

  function timeBucket(ms, clockFn) {
    var t = shanghaiClock(ms || Date.now(), clockFn);
    var mins = (t.hour || 0) * 60 + (t.minute || 0);
    if (mins >= 5 * 60 && mins < 9 * 60 + 30) return 'morning';
    if (mins >= 11 * 60 + 30 && mins < 14 * 60) return 'noon';
    if (mins >= 18 * 60 && mins < 22 * 60) return 'evening';
    if (mins >= 22 * 60 || mins < 2 * 60) return 'night';
    return 'day';
  }

  /** 返回带前导空格的负重短语，避免自重/有氧拼出「0 kg」。 */
  function loadPhrase(it) {
    if (!it || it.isBW || cardio(it)) return '';
    var w = String(it.weightText || '').trim();
    if (!w || w === '自重') return '';
    var q = Home.weightQualifier(it);
    if (q) return ' ' + q + ' ' + w + ' kg';
    return ' ' + w + ' kg';
  }

  function cardio(it) { return !!(it && (it.isCardio || it.inputType === 'cardio')); }
  function liftLabel(it) { return shortLift(it.name) + (it.badge === 'BBB' ? ' BBB' : ''); }
  // 波浪恢复周由逐组处方表达，并不设置通用的 vm.deload。
  function quietDay(vm) {
    return vm.deload || (vm.items || []).some(function (it) {
      return it.inputType === 'wave' && it.loads && it.loads.length &&
        it.loads.every(function (load) { return !load.amrap; });
    });
  }

  // 记组键盘预填上限，伙伴应展示课表的完整区间，不把上限说成唯一目标。
  function targetText(it, index) {
    var sc = it.scheme;
    if (it.inputType === 'sets' && sc && sc.repMin != null && sc.repMax != null) {
      return sc.repMin === sc.repMax ? String(sc.repMin) : sc.repMin + '–' + sc.repMax;
    }
    var target = SetLog.targetOf(it, index);
    return target.reps > 0 ? (cardio(it) ? String(target.reps) : target.text) : '';
  }

  function taskVars(ctx, it) {
    var vm = ctx.vm, vars = { filled: vm.filled || 0, total: vm.total || (vm.items || []).length };
    if (!it) return Object.assign(vars, { task: '今天的课表' });
    var first = it.inputType === 'wave' && it.loads && it.loads[0];
    var load = loadPhrase(first && first.weight != null ? Object.assign({}, it, { weightText: first.weight }) : it);
    var target = targetText(it, 0);
    vars.lift = liftLabel(it);
    vars.goal = cardio(it) ? target + ' 分钟' : load.trim() || (target ? target + ' 次' : '');
    vars.task = vars.lift + (cardio(it) ? ' ' + vars.goal : load + (target ? '，首组 ' + target + ' 次' : ''));
    return vars;
  }

  // nextGoals 已经按类别折叠，不能拿它判断今天能否解锁。同 share.validSessions，
  // 主项需有机会判为「加重/保持」；固定组只判完成，波浪组在恢复周才结算。
  function reachableGoal(badges, lead, date) {
    if (!badges || !badges.prog || !badges.earned || !lead || lead.skip || lead.logged) return null;
    var strength = lead.role === 'main' && lead.lift && !lead.sub && !lead.isBW &&
      !lead.isCardio && lead.equip !== '自重' && lead.inputType !== 'cardio' &&
      lead.inputType !== 'fixed' && lead.inputType !== 'wave' && lead.inputType !== 'deload';
    var best = null;
    (badges.defs || []).forEach(function (def) {
      var pg = badges.prog[def.id];
      if (!pg || badges.earned[def.id] || !(pg.pct >= 0.85 && pg.pct < 1)) return;
      var match = strength && def.m === 'lift-' + lead.lift && lead.weight >= pg.t;
      var oneAway = def.m === 'count' && pg.t - pg.v === 1;
      if (def.m === 'month' && badges.monthCounts && date) oneAway = pg.t - badges.monthCounts[date.slice(0, 7)] === 1;
      if ((match || oneAway) && (!best || pg.pct > best.pct)) {
        best = { id: def.id, title: def.title, pct: pg.pct, strength: match };
      }
    });
    return best;
  }

  function parseDelta(delta) {
    if (delta === null || delta === undefined || delta === '') return 0;
    var s = String(delta).replace(/±/g, '0').replace(/−/g, '-').trim();
    var n = Number(s);
    return isNaN(n) ? 0 : n;
  }

  function daysBetween(dateA, dateB) {
    var m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateA || ''));
    var m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateB || ''));
    if (!m1 || !m2) return 0;
    var t1 = Date.UTC(+m1[1], +m1[2] - 1, +m1[3]);
    var t2 = Date.UTC(+m2[1], +m2[2] - 1, +m2[3]);
    return Math.round((t2 - t1) / 86400000);
  }

  function choose(ctx, bucket, key, vars, options) {
    options = options || {};
    var pool = options.pool || POOLS[bucket];
    var item = (ctx.picker || sharedPicker).pick(bucket, key, pool, vars, ctx);
    return {
      id: item.id, bucket: bucket, text: Picker.fill(item.text, vars), topic: item.topic,
      tone: item.tone, mood: options.mood || 'idle', fallback: !!item.fallback
    };
  }

  function withHistory(ctx, it, vars, pool) {
    if (!ctx.history || !it || !vars.goal) return pool;
    var facts = ctx.history.forItem(it, ctx.vm.day);
    if (facts.length) {
      vars.history = facts[ctx.history.progRecords % facts.length];
      pool = pool.concat(POOLS.history);
    }
    if (ctx.history.monthCount > 0 && !ctx.started) {
      vars.count = ctx.history.monthCount;
      pool = pool.concat(POOLS.month);
    }
    return pool;
  }

  function homeLine(ctx) {
    var vm = ctx.vm || {}, day = vm.day || '', items = vm.items || [];
    var focus = ctx.focusItem || items[0];
    var lead = items.find(function (x) { return !x.skip && !x.logged; });
    var it = ctx.started && focus && !focus.skip && !focus.logged ? focus : lead || focus;
    var key = [ctx.date, day, it && it.slotId, it && it.name].join('|');
    ctx = Object.assign({}, ctx, { quiet: quietDay(vm), preview: !ctx.started || vm.locked || !items.some(function (x) {
      return !x.skip && (x.done > 0 || x.logged);
    }) });
    if (vm.locked) return choose(ctx, 'homeLocked', key, { day: day });
    if (vm.editing) return { text: Home.guidePrompt({ editing: true, name: focus && focus.name }), mood: 'idle', bucket: 'homeEditing', id: 'edit' };
    if (ctx.ready) return choose(ctx, vm.isNextWeek ? 'homeReadyNextWeek' : 'homeReady', key, {});
    if (ctx.started && it && !it.skip && !it.logged && it.done > 0 && it.done < it.sets) {
      return between(ctx, it, !ctx.returning || !(ctx.restSeconds > 0));
    }
    var vars = taskVars(ctx, it);
    if (ctx.started) {
      var next = vm.deload ? 'homeNextDeload' : cardio(it) ? 'homeNextCardio' : 'homeStartedNext';
      var nextPool = vm.deload ? POOLS[next] : withHistory(ctx, it, vars, POOLS[next]);
      return choose(ctx, next, key + '|' + vars.filled, vars, { pool: nextPool });
    }
    if (vm.isNextWeek) return choose(ctx, vm.deload ? 'homeNextWeekDeload' : 'homeNextWeek', key, vars);
    if (ctx.trainedToday) return choose(ctx, vm.deload ? 'homeTrainedTodayDeload' : 'homeTrainedToday', key, vars);
    if (!ctx.totalRecords) {
      return { text: cardio(it) ? vars.task + '，练完后记实际分钟。' :
        (it && it.reps ? vars.task + '。' : '') + '练完一组，再点亮对应组。',
        mood: 'idle', bucket: 'homeFirstEver', id: 'onboard' };
    }
    vars.gapDays = ctx.gapDays != null ? ctx.gapDays : daysBetween(ctx.lastDate, ctx.date);
    if (ctx.progRecords && vars.gapDays >= 7) return choose(ctx, 'homeComeback', key, vars, { mood: 'comfort' });
    if (vm.deload) return choose(ctx, 'homeDeload', key, vars);
    if (!ctx.progRecords) return choose(ctx, 'homeFirstPlan', key, vars);
    var hint = ctx.homeHint;
    // 自选挑战由 Goals 核对今日课表。档案级勋章还需核验当前动作和本月进度。
    if (hint && hint.kind === 'challenge_near' && hint.title && hint.remain > 0 && hint.unit) {
      return choose(ctx, 'homeChallenge', key + '|' + hint.id,
        { goalTitle: hint.title, remain: hint.remain + ' ' + hint.unit });
    }
    if (hint && hint.kind === 'week_final' && !vm.trainingModel) return choose(ctx, 'homeWeekFinal', key, vars);
    var goal = reachableGoal(ctx.badges, lead, ctx.date);
    if (goal) {
      return choose(ctx, goal.strength ? 'homeNearGoal' : 'homeNearCount', key + '|' + goal.id,
        { goalTitle: goal.title, lift: shortLift(lead.name) });
    }
    var time = timeBucket(ctx.nowMs, ctx.shanghai);
    var timed = POOLS['homeTime' + time[0].toUpperCase() + time.slice(1)] || [];
    var pool = withHistory(ctx, it, vars, POOLS.homeRegular.concat(timed));
    return choose(ctx, 'homeRegular', key, vars, { pool: pool });
  }

  // 列表、详情及回前台共用处方。切回和倒计时各有独立展示阶段，不以切回次数换句。
  function between(ctx, it, list) {
    var vm = ctx.vm || {};
    var done = Number(ctx.vm ? it.done : ctx.doneIndex) || 0;
    var sets = Number(it.sets || ctx.totalSets) || done + 1;
    var timed = cardio(it) || ctx.isCardio;
    var deload = vm.deload || ctx.deload || it.inputType === 'deload';
    var urgent = !list && (ctx.vm ? ctx.restSeconds <= 10 : ctx.urgent);
    var amrap = !timed && !deload && (it.dots ? SetLog.isAmrapIndex(it, done) :
      ctx.isAmrapNext || (it.amrap && done + 1 === sets));
    var target = targetText(it, done) || ctx.targetText;
    var vars = {
      lift: it.name ? liftLabel(it) : shortLift(ctx.liftName), done: done, sets: sets,
      nextSet: done + 1, leftSets: sets - done, target: target ? target + (timed ? ' 分钟' : ' 次') : ''
    };
    var key = [ctx.date, vm.day || ctx.day, it.slotId || ctx.slotId, vars.lift, done, sets, vars.target].join('|');
    var suffix = amrap ? 'Amrap' : done + 1 === sets ? 'Last' : '';
    var bucket, pool;
    if (timed) bucket = list ? 'homeStartedPartialCardio' : urgent ? 'restUrgentCardio' : 'restNormalCardio';
    else if (deload) bucket = urgent ? 'restUrgentDeload' : 'restNormalDeload';
    else if (urgent) {
      bucket = 'restUrgent' + suffix;
      pool = POOLS.restUrgent;
    } else if (ctx.returning) bucket = list ? 'homeReturn' : 'restReturn';
    else if (list) bucket = 'homeStartedPartial' + suffix;
    else bucket = suffix ? 'restNormalBefore' + suffix : 'restNormal';
    return choose(ctx, bucket, key, vars, { pool: pool, mood: urgent ? 'listen' : 'idle' });
  }

  function restLine(ctx) {
    return between(ctx, ctx.item || {}, false);
  }

  function exerciseLine(ctx) {
    var it = ctx.item || {}, p = it.preview || {}, delta = parseDelta(p.delta);
    var key = [ctx.date, ctx.day, ctx.slotId || it.slotId, it.name].join('|');
    var vars = { lift: liftLabel(it), nextStage: p.nextStage };
    if (Number(p.nextWeight) > 0) vars.nextWeight = loadPhrase(Object.assign({}, it, { weightText: p.nextWeight })).trim();
    var bucket = 'exSteady', mood = 'idle';
    if (delta < 0 && vars.nextWeight && p.judgment === '完成' && !it.miss && ctx.screen !== 'miss') {
      // 完成周期后的计划性回调不是失败，不触发安慰表情。
      bucket = 'exReset';
    } else if (ctx.screen === 'miss' || it.miss || p.judgment === '未完成' || delta < 0) {
      mood = 'comfort';
      if (it.inputType === 'wave' && vars.nextWeight) vars.nextWeight = '顶组 ' + vars.nextWeight;
      bucket = delta < 0 && vars.nextWeight ? 'exReset' : p.stageChanged && p.nextStage ? 'exStageChange' : 'exMiss';
    } else if (ctx.deload) bucket = 'exDeload';
    else if (cardio(it)) bucket = 'exCardio';
    else if (delta > 0 && vars.nextWeight) {
      mood = 'happy';
      bucket = 'exUpgrade';
    }
    var pool = bucket === 'exUpgrade' && it.inputType === 'wave' ? POOLS.waveUpgrade : POOLS[bucket];
    return choose(ctx, bucket, key, vars, { mood: mood, pool: pool });
  }

  function celebrateLine(ctx) {
    var res = ctx.result || {}, hl = (res.recap || {}).highlights || {};
    var challenge = hl.challengeDone && hl.challenge || ctx.challengeDone;
    var surprise = (hl.newSurprises || ctx.newSurprises || [])[0];
    var badge = hl.newBadges && hl.newBadges[0], pr = hl.prs && hl.prs[0];
    var bucket = challenge && challenge.title ? 'celChallenge' : surprise && surprise.title ? 'celSurprise' :
      badge && badge.title ? 'celBadge' : ctx.growthMilestone > 0 ? 'celGrowth' : pr && pr.name ? 'celPR' :
      res.cycleDone ? 'celCycle' : res.weekDone ? (res.roundProgress ? 'celRound' : 'celWeek') : res.adds > 0 ? 'celAdds' :
      hl.isFirstSession ? 'celFirst' : 'celSteady';
    var levelUp = ['celChallenge', 'celSurprise', 'celBadge', 'celGrowth', 'celPR', 'celCycle'].indexOf(bucket) >= 0;
    var cue = choose(ctx, bucket, ctx.recordId || res.logId || 'session', {
      goalTitle: challenge && challenge.title, surpriseTitle: surprise && surprise.title, n: ctx.growthMilestone,
      badgeTitle: badge && badge.title, prLift: pr && shortLift(pr.name), cycle: res.cycle || 1, adds: res.adds
    }, { mood: levelUp ? 'surprise' : 'happy' });
    return Object.assign(cue, { headline: cue.text, subline: '已记在本机', levelUp: levelUp });
  }

  return {
    STORAGE_KEY: Picker.STORAGE_KEY, POOLS: POOLS, createPicker: Picker.createPicker,
    timeBucket: timeBucket, loadPhrase: loadPhrase, daysBetween: daysBetween, targetText: targetText, quietDay: quietDay,
    homeLine: homeLine, restLine: restLine, exerciseLine: exerciseLine, celebrateLine: celebrateLine
  };
});
