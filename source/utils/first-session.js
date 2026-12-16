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

  return { summary: summary, metrics: metrics, advice: advice };
});
