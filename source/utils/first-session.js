/** 首练本地观测。只读传入的事件和记录，不读时钟、存储或网络。 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./engine'));
  else root.FirstSession = factory(root.GZ);
})(typeof window !== 'undefined' ? window : this, function (GZ) {
  'use strict';

  function positive(v) {
    return (typeof v === 'number' || typeof v === 'string') && isFinite(v) && Number(v) > 0;
  }

  function summary(record) {
    var entries = record && record.entries || {}, sets = 0, minutes = 0;
    Object.keys(entries).forEach(function (key) {
      var e = entries[key];
      if (!e || e.skip) return;
      // 临时换入的动作优先于原槽位；有氧的 v 和 groups[0].reps 是同一笔分钟。
      var role = e.slotRole || e.slotTier;
      var cardio = role === 'cardio' || role === 'C';
      if (GZ && (e.ex || e.slotName)) {
        cardio = GZ.equipOf(e.ex || e.slotName, cardio ? '有氧' : '') === '有氧';
      }
      if (cardio) {
        if (positive(e.v)) minutes += Number(e.v);
      } else if (Array.isArray(e.groups) && e.groups.length) {
        e.groups.forEach(function (g) { if (g && positive(g.reps)) sets++; });
      } else if (Array.isArray(e.sets) && e.sets.length) {
        sets += e.sets.filter(positive).length;
      } else if (e.v === '完成' || positive(e.v) || (e.v === '未完成' && positive(e.reps))) {
        // 旧记录只有末组或完成标记时，不按处方猜测组数。
        sets += Number.isInteger(e.done) && e.done > 0 ? e.done : 1;
      }
    });
    return { valid: sets > 0 || minutes > 0, sets: sets, minutes: minutes };
  }

  // 只解释已保存的进阶结果；动作下次出现在哪一练、是否加重都不在这里推算。
  function advice(session) {
    var entries = session.rec.entries;
    var it = session.items.find(function (item) {
      return item.judgment !== '跳过' && summary({ entries: { slot: entries[item.slotId] } }).valid;
    });
    if (!it) return '';
    if (it.sub || it.detach) return '本次换了' + it.name + '，原动作仍按原计划练。';
    if (it.effort === 'hard' && it.judgment === '保持') return '末组吃力，下次练' + it.name + '先保持重量，做稳再增加负荷。';
    var prefix = '下次练' + it.name + '，';
    if (it.inputMode === 'cardio') return prefix + '目标 ' + it.nextStage + '。';
    var weight = it.barNext != null ? it.barNext : it.nextWeight;
    var load = positive(weight) ? GZ.fmtW(weight) + ' ' + GZ.unitOf(it.equip) : '';
    if (load && it.judgment === '加重') return prefix + '动作稳定再试 ' + load + '。';
    if (load && it.judgment === '减轻') return prefix + '先减到 ' + load + '，稳住动作。';
    if (it.inputMode === 'sets') {
      var hold = load ? '保持 ' + load + '，' : '';
      var sets = entries[it.slotId].sets;
      var capped = Array.isArray(sets) && sets.length && sets.every(function (n) { return n >= it.reps; });
      return prefix + hold + (capped ? '每组 ' + it.reps + ' 次，保持动作稳定。' : '逐步练到每组 ' + it.reps + ' 次。');
    }
    return prefix + '按 ' + it.nextStage + ' 练' + (load ? '，' + (it.inputMode === 'wave' ? '顶组 ' : '') + load : '') + '。';
  }

  // 比较同一计划、训练日、动作位置及处方。混合重量和临时换动作不视为同一表现。
  function progress(db, session, intent) {
    var history = GZ.replay(db).sessions;
    var idx = history.findIndex(function (s) { return s.rec.id === session.rec.id; });
    var previous;
    while (--idx >= 0) {
      if (!history[idx].rec.deload && history[idx].rec.day === session.rec.day) {
        previous = history[idx];
        break;
      }
    }
    if (!previous || session.rec.deload) return '';
    function comparable(s, it) {
      if (!it || it.sub || it.detach || it.deload || it.judgment === '跳过') return false;
      var groups = (s.rec.entries[it.slotId] || {}).groups;
      return Array.isArray(groups) && groups.length === it.sets && groups.every(function (g) {
        return g && positive(g.reps) && Number(g.weight) === it.weight;
      });
    }
    var progressNote = '', maintained = '';
    var focus = intent === 'hips' ? ['squat', 'hinge', 'legs'] :
      intent === 'upper' ? ['hpull', 'vpull', 'hpush', 'vpush', 'shoulder'] : null;
    var items = session.items.filter(function (it) {
      if (!focus) return true;
      var exercise = GZ.libFindIn(db, it.name);
      return exercise && focus.indexOf(GZ.patternOfPart(exercise.part).id) >= 0;
    });
    items.some(function (it) {
      if (!comparable(session, it)) return false;
      var old = previous.items.find(function (x) { return x.slotId === it.slotId && x.name === it.name; });
      if (!comparable(previous, old) || old.stage !== it.stage || old.sets !== it.sets || old.reps !== it.reps) return false;
      var delta = it.workReps - old.workReps;
      if (it.weight === old.weight && delta > 0) {
        progressNote = it.name + (it.weight ? '同重量' : '') + '比上次多做了 ' + delta + ' 次。';
      } else if (it.weight > old.weight && delta >= 0) {
        progressNote = it.name + '从 ' + GZ.fmtW(old.weight) + ' 提高到 ' + GZ.fmtW(it.weight) + ' ' + GZ.unitOf(it.equip) + '。';
      } else if (intent === 'fat' && it.weight === old.weight && delta === 0) {
        maintained = it.name + '保持了上次的重量和次数。';
      }
      return !!progressNote;
    });
    return progressNote || maintained;
  }

  // 用日期键计算已结束的三个周一到周日，忽略当前周、暂停和同一天的重复训练。
  // 只对持续低于建议范围的高频计划提示，不替用户切计划。
  function cadenceAdvice(db, minimum, today) {
    var p = GZ.activeProgram(db);
    if (!p || !p.trainingModel || p.status !== 'active' || !(minimum > 2)) return '';
    var date = new Date(today + 'T00:00:00Z'), week = 7 * 86400000;
    var monday = date.getTime() - (date.getUTCDay() + 6) % 7 * 86400000;
    var counts = [0, 0, 0], seen = {};
    db.records.forEach(function (r) {
      if (GZ.recPid(r) !== p.id || seen[r.date]) return;
      var index = Math.ceil((monday - Date.parse(r.date + 'T00:00:00Z')) / week) - 1;
      if (index >= 0 && index < 3 && summary(r).valid) {
        counts[index]++;
        seen[r.date] = true;
      }
    });
    if (!counts.every(function (n) { return n > 0 && n < minimum; })) return '';
    return '过去 3 个完整周，每周都少于 ' + minimum + ' 个训练日。可以考虑每周 2–3 练的全身计划，不用补课。';
  }

  function timestamp(t) { return Number.isFinite(t) && t > 0; }

  // 与 GZ.today() 一致，日期和实际保存日不符的补录不算复练。
  function savedOnDate(s) {
    var d = new Date(s.at);
    return s.date === [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')].join('-');
  }

  /**
   * cohort: 'new' 才进分母；attempts: [{at, matched}] 每次明确匹配一次。
   * source: 成功开练的入口。旧数据不根据浏览记录猜测来源。
   * enteredAt: 首次进入；startedAt: 首次开练；firstLogAt: 首次有效记组或记分钟，均为毫秒时间戳。
   * saves: [{id, date, at}] 只在有效记录新建落盘后追加；只有未提供该字段时才从 records 回推。
   */
  function metrics(state, records) {
    state = state || {};
    var out = { eligible: state.cohort === 'new', source: null, attempts: 0, noMatchCount: 0,
      noMatchRate: null, matchToFirstLogMs: null, firstSaved: false, repeat7d: false };
    if (!out.eligible) return out;

    var attempts = new Set(), latest = null, start = state.startedAt;
    (state.attempts || []).forEach(function (a) {
      if (!a || !timestamp(a.at) || typeof a.matched !== 'boolean' || attempts.has(a.at)) return;
      attempts.add(a.at);
      if (!a.matched) out.noMatchCount++;
      if (a.at <= start && (!latest || a.at > latest.at)) latest = a;
    });
    out.attempts = attempts.size;
    if (attempts.size) out.noMatchRate = out.noMatchCount / attempts.size;
    if (!timestamp(start)) return out;
    if (['recommendation', 'related', 'library'].indexOf(state.source) >= 0) out.source = state.source;
    // 换过条件以最后一次匹配为准；自选和确认相关方案都不是一次命中。
    if ((!out.source || out.source === 'recommendation') && latest && latest.matched &&
        timestamp(state.firstLogAt) && state.firstLogAt >= start) {
      out.matchToFirstLogMs = state.firstLogAt - latest.at;
    }

    // 已观测的保存事件不受后来修改、删除或导入影响。每个 id 只取首次保存。
    var saved = new Map();
    function remember(s) {
      if (!s || !s.id || !timestamp(s.at)) return;
      if (!saved.has(s.id) || s.at < saved.get(s.id).at) saved.set(s.id, s);
    }
    if (Object.prototype.hasOwnProperty.call(state, 'saves')) {
      if (Array.isArray(state.saves)) state.saves.forEach(remember);
    } else {
      (records || []).forEach(function (r) {
        if (summary(r).valid) remember({ id: r.id, date: r.date, at: r.createdAt });
      });
    }
    var days = new Set(), entered = state.enteredAt;
    saved.forEach(function (s) {
      if (s.at < start || (timestamp(entered) && s.at < entered)) return;
      out.firstSaved = true;
      if (timestamp(entered) && s.at < entered + 7 * 86400000 && savedOnDate(s)) days.add(s.date);
    });
    out.repeat7d = days.size >= 2;
    return out;
  }

  return { summary: summary, metrics: metrics, advice: advice, progress: progress, cadenceAdvice: cadenceAdvice };
});
