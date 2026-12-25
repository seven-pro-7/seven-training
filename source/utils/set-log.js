/**
 * 单动作记组草稿。只决定「这一组记没记下」，不计算进阶和下次重量。
 * 次数沿用现有上限：力量 0–60，有氧 0–300。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SetLog = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function repCap(inputType) { return inputType === 'cardio' ? 300 : 60; }

  function clampReps(raw, inputType) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'string' && raw.trim() === '') return null;
    var n = Math.round(Number(raw));
    if (isNaN(n)) return null;
    return Math.max(0, Math.min(repCap(inputType), n));
  }

  function isAmrapIndex(it, index) {
    if (!it || index < 0) return false;
    if (it.inputType === 'done' || it.inputType === 'fixed' || it.inputType === 'deload' || it.inputType === 'sets') return false;
    if (it.dots && it.dots[index]) return !!it.dots[index].amrap;
    return index === (it.sets || 1) - 1 && it.inputType !== 'done';
  }

  function targetOf(it, index) {
    var pr = prescribedReps(it, index);
    var reps = pr != null ? pr : (it && it.reps != null ? it.reps : 0);
    var amrap = isAmrapIndex(it, index);
    return { reps: reps, amrap: amrap, text: amrap ? (reps + '+') : String(reps) };
  }

  function groupsOf(en) { return (en && en.groups) || []; }

  /** 旧草稿只有 done 前缀或 sets 数组时，补出可显示的组，不另造一条训练记录。 */
  function migrate(en, it) {
    en = en || {};
    if (!en.groups) en.groups = [];
    if (!en.groups.length && it && it.inputType === 'sets' && Array.isArray(en.sets) && en.sets.length) {
      for (var si = 0; si < en.sets.length && si < (it.sets || en.sets.length); si++) {
        var sn = en.sets[si];
        if (sn === null || sn === undefined || sn === '' || isNaN(Number(sn))) break;
        en.groups.push({ reps: Number(sn), weight: setWeight(it, en, si) });
      }
      en.done = en.groups.length;
      return en;
    }
    var done = en.done || 0;
    if (!en.groups.length && done === 0 && it && !en.skip && en.v !== null && en.v !== undefined && en.v !== '' && en.v !== '未完成') {
      done = it.sets || 1;
    }
    if (!en.groups.length && done > 0 && it) {
      for (var i = 0; i < done && i < (it.sets || done); i++) {
        var last = i === (it.sets || done) - 1;
        var baseReps = prescribedReps(it, i);
        var reps = last && en.v != null && en.v !== '完成' && en.v !== '未完成' ? Number(en.v) : (baseReps != null ? baseReps : (it.reps || 0));
        en.groups.push({ reps: reps, weight: setWeight(it, en, i) });
      }
    }
    en.done = en.groups.length;
    return en;
  }

  function syncEngine(en, it) {
    var n = groupsOf(en).length;
    en.done = n;
    var sets = it && it.sets || 0;
    if (it && it.inputType === 'sets') {
      if (n < sets) {
        en.sets = null;
        en.v = null;
      } else {
        en.sets = en.groups.map(function (g) { return g.reps; });
        en.v = null;
      }
      return en;
    }
    if (n < sets) {
      if (it && (it.inputType === 'done' || it.inputType === 'fixed' || it.inputType === 'deload')) {
        en.v = null;
        delete en.reps;
      } else {
        en.v = null;
        delete en.miss;
      }
      return en;
    }
    var last = en.groups[n - 1];
    if (it && (it.inputType === 'done' || it.inputType === 'fixed' || it.inputType === 'deload')) {
      var used = en.groups.slice(0, sets);
      var allHit = used.every(function (g, i) {
        var goal = prescribedReps(it, i);
        return goal == null || (Number(g && g.reps) || 0) >= goal;
      });
      if (allHit) {
        en.v = '完成';
        delete en.reps;
      } else {
        var sum = 0;
        used.forEach(function (g) { sum += Number(g && g.reps) || 0; });
        en.v = '未完成';
        en.reps = sum;
      }
    } else if (it && (it.inputType === 'linear' || it.inputType === 'wave')) {
      en.v = last ? last.reps : null;
      var anyMiss = en.groups.slice(0, sets).some(function (g, i) {
        var goal = prescribedReps(it, i);
        return goal != null && (Number(g && g.reps) || 0) < goal;
      });
      if (anyMiss) en.miss = true;
      else delete en.miss;
    } else {
      en.v = last ? last.reps : null;
      delete en.miss;
    }
    return en;
  }

  function defaultPending(en, it) {
    var index = groupsOf(en).length;
    var maxIdx = Math.max(0, ((it && it.sets) || 1) - 1);
    var weight = setWeight(it, en, Math.min(index, maxIdx));
    if (en && en.pending && (en.pending.touched || en.pending.weightTouched || (en.pending.reps !== undefined && en.pending.reps !== null && en.pending.reps !== ''))) {
      if (!en.pending.weightTouched) en.pending.weight = weight;
      return en.pending;
    }
    var target = targetOf(it, Math.min(index, maxIdx));
    // 末组 AMRAP 必须填实际次数，不能把规定次数预填进去。
    return { reps: target.amrap ? '' : target.reps, weight: weight };
  }

  /** 把单动作页改过的工作重量写回 en.w，让列表、草稿持久化与后续记组立即一致。波浪组不写 en.w。 */
  function syncWeight(en, it, rawWeight) {
    if (!en || !it || it.inputType === 'wave') return null;
    var isSub = !!(it.sub || en.ex);
    var refRaw = (!isSub && !it.editing && it.baseWeight != null) ? it.baseWeight : it.autoWeight;
    var hasRef = refRaw != null && !isNaN(Number(refRaw));
    var empty = rawWeight === null || rawWeight === undefined || String(rawWeight).trim() === '';
    var n = empty ? NaN : Number(rawWeight);
    if (isNaN(n) || n < 0) {
      if (isSub && it.autoWeight != null && !isNaN(Number(it.autoWeight))) en.w = Number(it.autoWeight);
      else if (!isSub) delete en.w;
      return null;
    }
    var clean = Math.round(n * 100) / 100;
    if (!isSub && hasRef && Math.abs(clean - Number(refRaw)) < 1e-9) {
      delete en.w;
    } else if (!isSub && !hasRef && en.w == null && it.weight != null && Math.abs(clean - Number(it.weight)) < 1e-9) {
      return clean;
    } else {
      en.w = clean;
    }
    return clean;
  }

  /**
   * 纯计算。write 返回 false 时不采用新草稿。
   * 返回 { ok, reason, entry, index, last }
   */
  function commitGroup(en, it, pending, write) {
    en = migrate(Object.assign({}, en), it);
    var index = en.groups.length;
    if (!it || index >= it.sets) return { ok: false, reason: 'full', entry: en };
    var reps = clampReps(pending && pending.reps, it.inputType);
    if (reps == null) return { ok: false, reason: 'empty', entry: en };
    var defW = setWeight(it, en, index);
    var weight = pending && pending.weight != null && pending.weight !== '' ? Number(pending.weight) : defW;
    if (isNaN(weight) || weight < 0) weight = defW;
    var next = Object.assign({}, en, {
      groups: en.groups.concat([{ reps: reps, weight: weight }]),
      pending: null
    });
    syncWeight(next, it, weight);
    syncEngine(next, it);
    if (write && write(next) === false) return { ok: false, reason: 'write', entry: en, pending: { reps: pending.reps, weight: weight } };
    return { ok: true, entry: next, index: index, last: index === it.sets - 1 };
  }

  function undoLast(en, it, opts) {
    en = migrate(Object.assign({}, en, { groups: groupsOf(en).slice() }), it);
    if (!en.groups.length) return null;
    var removed = en.groups[en.groups.length - 1];
    var next = Object.assign({}, en, {
      groups: en.groups.slice(0, -1),
      pending: { reps: removed.reps, weight: removed.weight, touched: true }
    });
    delete next.effort;
    if (opts && opts.oneOnly) {
      next.pending.weightTouched = true;
      next.pending.oneOnly = true;
      if (en.pending) next.pending.next = en.pending;
      if (!next.groups.length) delete next.trialDone;
    } else if (it && it.inputType !== 'wave') {
      syncWeight(next, it, removed.weight);
      if (next.w != null) next.pending.weightTouched = true;
    }
    syncEngine(next, it);
    return { entry: next, removed: removed };
  }

  /** 只改这一组。后面的组原样保留。 */
  function correctGroup(en, it, index, reps, weight, opts) {
    en = migrate(Object.assign({}, en, { groups: groupsOf(en).slice() }), it);
    if (index < 0 || index >= en.groups.length) return null;
    var clean = clampReps(reps, it && it.inputType);
    if (clean == null) return null;
    var w = weight != null && weight !== '' ? Number(weight) : en.groups[index].weight;
    if (isNaN(w) || w < 0) w = en.groups[index].weight;
    var prev = en.groups[index];
    var groups = en.groups.map(function (g, i) {
      if (i !== index) return g;
      var orig = prev.correctedFrom != null ? prev.correctedFrom : prev.reps;
      var nextG = { reps: clean, weight: w };
      if (clean !== orig) nextG.correctedFrom = orig;
      return nextG;
    });
    var next = Object.assign({}, en, { groups: groups });
    if (!(opts && opts.oneOnly) && it && it.inputType !== 'wave' && index === groups.length - 1) {
      syncWeight(next, it, w);
      if (next.pending) {
        next.pending = Object.assign({}, next.pending, { weight: w, weightTouched: next.w != null });
      }
    }
    syncEngine(next, it);
    return next;
  }

  /** 这一组的规定次数。波浪组用该组次数；区间组用达到上限的次数。不另算进阶。 */
  function prescribedReps(it, index) {
    var load = it && it.loads && it.loads[index];
    if (load && load.reps != null && load.reps !== '' && !isNaN(Number(load.reps))) return Number(load.reps);
    if (it && it.inputType === 'sets' && it.scheme && it.scheme.repMax != null && !isNaN(Number(it.scheme.repMax))) return Number(it.scheme.repMax);
    var n = Number(it && it.reps);
    return isNaN(n) ? null : n;
  }

  /** 这一组的工作重量。波浪组用该组重量，否则用本次调整重量或计划重量。 */
  function setWeight(it, en, index) {
    var waveLoad = it && it.inputType === 'wave' && it.loads && it.loads[index];
    if (waveLoad && waveLoad.weight != null && waveLoad.weight !== '' && !isNaN(Number(waveLoad.weight))) return Number(waveLoad.weight);
    if (en && en.w != null && en.w !== '' && !isNaN(Number(en.w))) return Number(en.w);
    var load = it && it.loads && it.loads[index];
    if (load && load.weight != null && load.weight !== '' && !isNaN(Number(load.weight))) return Number(load.weight);
    return it && it.weight != null ? (Number(it.weight) || 0) : 0;
  }

  // 当前目标沿用 pending；预调后续某一组、连续撤销时按组顺序串起，绝不填进 groups。
  function pendingAt(en, index) {
    var p = en && en.pending;
    for (var i = groupsOf(en).length; p && i < index; i++) p = p.next;
    return p || null;
  }

  function groupTarget(it, en, index) {
    var target = targetOf(it, index);
    var p = index >= groupsOf(en).length && pendingAt(en, index);
    target.weight = setWeight(it, en, index);
    // 现场试重只填了首组目标就批量补齐时，沿用同一参考重量，不补 0 kg。
    if (it.trial && !(target.weight > 0) && en && en.pending && en.pending.weightTouched) {
      target.weight = Number(en.pending.weight) || 0;
    }
    if (p && p.weightTouched) target.weight = Number(p.weight) || 0;
    if (p && p.touched && p.reps != null && p.reps !== '') {
      target.reps = Number(p.reps);
      target.text = String(target.reps) + (target.amrap ? '+' : '');
    }
    return target;
  }

  // 只复制尚未消费的输入，保留各组次数。普通动作不能用 en.w 做本次覆盖：
  // 引擎会从 en.w 计算下次加重。只有试重本身需要建立工作重量。
  function remainingTargets(p, count, weight, override) {
    if (count <= 0 || (!override && !p)) return null;
    return Object.assign({}, p, {
      weight: weight, weightTouched: override, oneOnly: true,
      next: remainingTargets(p && p.next, count - 1, weight, override)
    });
  }

  function applyGroupScope(next, it, scope, weight, index) {
    if (scope === 'plan') delete next.w; // 计划已设为新重量，不再用旧的本次覆盖值。
    if (scope === 'remaining' && it.trial) next.w = weight;
    if (scope === 'one' && it.trial && !(it.trial.weight > 0) && !(next.w > 0) && weight > 0) {
      // 现场试重尚无工作重量，第一次有效输入供首组反馈和后续试重使用。
      next.w = weight;
    }
    if (scope !== 'remaining' && scope !== 'plan') return;
    var done = groupsOf(next).length;
    // 首组前设重仍要问体感；首组后主动改剩余重量才算已处理试重。
    if (it.trial && index === 1) next.trialDone = true;
    next.pending = remainingTargets(next.pending, it.sets - done, weight, scope === 'remaining' && !it.trial);
  }

  function setGroupTarget(en, it, index, target) {
    var next = Object.assign({}, en);
    if (target.scope !== 'one') applyGroupScope(next, it, target.scope, target.weight, index);
    var p = next.pending = Object.assign({}, next.pending, { touched: true, oneOnly: true });
    for (var i = groupsOf(en).length; i < index; i++) {
      p.next = Object.assign({}, p.next, { oneOnly: true });
      p = p.next;
    }
    Object.assign(p, {
      reps: target.reps, touched: true, weight: target.weight, weightTouched: target.scope !== 'plan'
    });
    return next;
  }

  function mirrorShape(next, it) {
    if (it && it.inputType === 'sets') {
      next.sets = (next.groups || []).length >= (it.sets || 0) ? (next.groups || []).map(function (g) { return g.reps; }) : null;
    }
    return next;
  }

  /**
   * 一次补上若干尚未记下的组。已有组不改。write 返回 false 时整批不采用。
   * additions: [{ index, reps, weight }]，index 必须从当前组数连续接上。
   */
  function commitBatch(en, it, additions, write) {
    en = migrate(Object.assign({}, en), it);
    if (!it || !additions || !additions.length) return { ok: false, reason: 'empty', entry: en };
    var groups = groupsOf(en).slice();
    var start = groups.length;
    var i;
    for (i = 0; i < additions.length; i++) {
      if (additions[i].index !== start + i) return { ok: false, reason: 'order', entry: en };
      if (start + i >= it.sets) return { ok: false, reason: 'full', entry: en };
      var reps = clampReps(additions[i].reps, it.inputType);
      if (reps == null) return { ok: false, reason: 'empty', entry: en };
      var defW = setWeight(it, en, start + i);
      var weight = additions[i].weight != null && additions[i].weight !== '' ? Number(additions[i].weight) : defW;
      if (isNaN(weight) || weight < 0) weight = defW;
      groups.push({ reps: reps, weight: weight });
    }
    var next = Object.assign({}, en, { groups: groups, pending: pendingAt(en, groups.length) });
    var lastW = groups[groups.length - 1].weight;
    var scope = additions[0].scope;
    if (scope || (en.pending && en.pending.oneOnly)) {
      applyGroupScope(next, it, scope || 'one', groups[start].weight, start);
    } else {
      syncWeight(next, it, lastW);
    }
    syncEngine(next, it);
    mirrorShape(next, it);
    if (write && write(next) === false) return { ok: false, reason: 'write', entry: en, pending: additions };
    return { ok: true, entry: next, from: start, count: additions.length, last: groups.length >= it.sets };
  }

  /**
   * 按每组实际次数整段记下。空值拒绝，0 保留为 0。已记组只有次数变了才标更正。
   * opts.miss：完成类（T2 / 固定 / 减载）不写成「完成」，实际总次数交给引擎原有的未完成入口；
   * 线性与波浪沿用已有的 miss 标记。其余类型仍把末组次数交给引擎自行判定。
   */
  function commitActuals(en, it, actuals, opts, write) {
    en = migrate(Object.assign({}, en), it);
    opts = opts || {};
    if (!it || !actuals || actuals.length !== it.sets) return { ok: false, reason: 'empty', entry: en };
    var prev = groupsOf(en);
    var groups = [];
    var i;
    for (i = 0; i < it.sets; i++) {
      var reps = clampReps(actuals[i], it.inputType);
      if (reps == null) return { ok: false, reason: 'empty', entry: en };
      var weight = prev[i] && prev[i].weight != null ? prev[i].weight : setWeight(it, en, i);
      var g = { reps: reps, weight: weight };
      if (prev[i]) {
        if (prev[i].reps !== reps) g.correctedFrom = prev[i].correctedFrom != null ? prev[i].correctedFrom : prev[i].reps;
        else if (prev[i].correctedFrom != null) g.correctedFrom = prev[i].correctedFrom;
      }
      groups.push(g);
    }
    var next = Object.assign({}, en, { groups: groups, pending: null });
    syncEngine(next, it);
    mirrorShape(next, it);
    if (opts.miss) {
      if (it.inputType === 'done' || it.inputType === 'fixed' || it.inputType === 'deload') {
        var sum = 0;
        groups.forEach(function (g) { sum += g.reps; });
        next.v = '未完成';
        next.reps = sum;
      } else if (it.inputType === 'linear' || it.inputType === 'wave') {
        next.miss = true;
      }
    }
    if (write && write(next) === false) return { ok: false, reason: 'write', entry: en };
    return { ok: true, entry: next, last: true, miss: !!opts.miss };
  }

  /** 换动作时把已记组和预调目标留在原动作名下，不计入新动作。 */
  function holdForSwap(en, fromName) {
    en = en || {};
    var held = Object.assign({}, en.held || {});
    var hasSets = Array.isArray(en.sets) && en.sets.length > 0;
    if ((en.groups && en.groups.length) || (en.v != null && en.v !== '') || en.done || hasSets || (en.pending && en.pending.oneOnly)) {
      held[fromName] = {
        groups: (en.groups || []).slice(),
        done: en.done || 0,
        v: en.v,
        pending: en.pending || null,
        w: en.w,
        effort: en.effort,
        sets: hasSets ? en.sets.slice() : null,
        miss: !!en.miss,
        reps: en.reps
      };
    }
    var next = Object.assign({}, en, { held: held, groups: [], done: 0, v: null, pending: null, sets: null, miss: false });
    delete next.reps;
    delete next.effort;
    return next;
  }

  function restoreHeld(en, name) {
    var bag = en && en.held && en.held[name];
    if (!bag) {
      var clean = Object.assign({}, en, { groups: [], done: 0, v: null, pending: null, sets: null, miss: false });
      delete clean.reps;
      delete clean.effort;
      return clean;
    }
    var restored = Object.assign({}, en, {
      groups: (bag.groups || []).slice(),
      done: bag.done || (bag.groups || []).length,
      v: bag.v,
      pending: bag.pending || null,
      w: bag.w,
      sets: bag.sets ? bag.sets.slice() : null,
      miss: !!bag.miss
    });
    if (bag.reps !== undefined) restored.reps = bag.reps;
    else delete restored.reps;
    if (bag.effort) restored.effort = bag.effort;
    else delete restored.effort;
    return restored;
  }

  var ICON_HINT = '点组图标只选中末组，不按目标记下。';

  /**
   * 组图标点按。不写草稿。
   * opts.index：点中的组（0 起）
   * opts.stepperDirty / stepperReps：详情当前组的步进器。只有「当前未记组」会用它。
   * opts.closesSession：这一记会写完本节最后一项。非明确提交时改成确认。
   * opts.explicit：主按钮「记下第 n 组」是明确提交，不因收口整节再确认。AMRAP 末组仍只开门禁。
   */
  function planIconTap(it, en, opts) {
    opts = opts || {};
    var index = Number(opts.index);
    var logged = groupsOf(en).length;
    if (!it || isNaN(index) || index < 0 || index >= (it.sets || 0)) return { kind: 'noop', index: index };
    if (index < logged) return { kind: 'select', index: index };
    var i;
    for (i = logged; i <= index; i++) {
      if (isAmrapIndex(it, i)) return { kind: 'gate', index: i, hint: ICON_HINT };
    }
    var additions = [];
    for (i = logged; i <= index; i++) {
      var reps = (i === logged && opts.stepperDirty) ? opts.stepperReps : prescribedReps(it, i);
      if (reps == null || reps === '') return { kind: 'noop', index: index, reason: 'target' };
      additions.push({ index: i, reps: reps, weight: setWeight(it, en, i) });
    }
    var last = index === it.sets - 1;
    if (!opts.explicit && opts.closesSession && last) return { kind: 'confirm', index: index, additions: additions };
    return { kind: 'write', index: index, additions: additions, last: last };
  }

  /** 除 slotId 这一项外，其余都已记下或跳过。 */
  function othersSettled(items, slotId) {
    if (!items || !items.length) return false;
    var any = false;
    var i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.slotId === slotId) continue;
      any = true;
      if (!(it.skip || it.logged)) return false;
    }
    return any || items.length === 1;
  }

  /** 点这个组图标会写完本节，且这一下不是 AMRAP 门禁。 */
  function iconWouldClose(items, it, en, index) {
    if (!it || index == null || index < 0) return false;
    var logged = groupsOf(en).length;
    if (index < logged || index !== (it.sets || 0) - 1) return false;
    var i;
    for (i = logged; i <= index; i++) if (isAmrapIndex(it, i)) return false;
    return othersSettled(items, it.slotId);
  }

  function skipWouldClose(items, it) {
    if (!it || it.skip) return false;
    return othersSettled(items, it.slotId);
  }

  /** 第一次真正写入记录表才庆祝。改历史、补记、写入失败都不播 happy。 */
  function shouldCelebrate(opts) {
    opts = opts || {};
    if (!opts.persisted) return false;
    if (opts.editing || opts.redo || opts.backfill) return false;
    return true;
  }

  return {
    repCap: repCap,
    clampReps: clampReps,
    isAmrapIndex: isAmrapIndex,
    targetOf: targetOf,
    groupTarget: groupTarget,
    setGroupTarget: setGroupTarget,
    migrate: migrate,
    syncEngine: syncEngine,
    defaultPending: defaultPending,
    prescribedReps: prescribedReps,
    setWeight: setWeight,
    syncWeight: syncWeight,
    commitGroup: commitGroup,
    commitBatch: commitBatch,
    commitActuals: commitActuals,
    undoLast: undoLast,
    correctGroup: correctGroup,
    holdForSwap: holdForSwap,
    restoreHeld: restoreHeld,
    planIconTap: planIconTap,
    othersSettled: othersSettled,
    iconWouldClose: iconWouldClose,
    skipWouldClose: skipWouldClose,
    shouldCelebrate: shouldCelebrate,
    ICON_HINT: ICON_HINT
  };
});
