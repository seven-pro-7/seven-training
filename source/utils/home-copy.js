/**
 * 首页文案。只从训练视图和日期推导，不写示例重量、组次或日期。
 * 计划周用周期内的 weekInCycle，不用日历周。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HomeCopy = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function shortLift(name) {
    var n = String(name || '').trim();
    var stripped = n.replace(/^(杠铃|哑铃|壶铃|史密斯|绳索|器械)/, '');
    return stripped || n || '这个动作';
  }

  /** 训练日名称里的方向，供伙伴一句话使用。 */
  function dayFocus(name) {
    var n = String(name || '').trim();
    if (!n) return '今天';
    var regions = ['下肢', '上肢', '全身', '核心'];
    for (var i = 0; i < regions.length; i++) {
      if (n.indexOf(regions[i]) === 0) return regions[i];
    }
    return n.replace(/[·•].*$/, '').replace(/(主导|优先)$/, '').trim() || n;
  }

  function sessionStamp(date, weekInCycle, cycle, dayId, opts) {
    var week = Math.max(1, Number(weekInCycle) || 1);
    var cyc = Number(cycle) || 1;
    var weekText = cyc > 1 ? ('第' + cyc + '轮第' + week + '周') : ('第' + week + '周');
    if (opts && opts.isNextWeek) {
      return '下周训练 · ' + weekText + ' · ' + (dayId || '');
    }
    var p = String(date || '').split('-');
    if (p.length < 3 || !p[0] || !p[1] || !p[2]) return String(dayId || '');
    return p[0].slice(-2) + '.' + p[1] + '.' + p[2] + ' · ' + weekText + ' · ' + (dayId || '');
  }

  function schemeLine(it) {
    if (!it) return '';
    var badge = it.badge || '';
    var repsText = String(it.repsText || '');
    var body;
    if (it.isCardio) body = repsText;
    else if (repsText.indexOf('–') >= 0 || repsText.indexOf('%') >= 0 || repsText.indexOf(' · ') >= 0) body = repsText;
    else {
      var plus = /\+$/.test(repsText);
      body = (it.sets != null ? it.sets : '') + ' 组 × ' + (it.reps != null ? it.reps : '') + (plus ? '+' : '');
    }
    return badge ? (badge + ' · ' + body) : body;
  }

  function weightQualifier(it) {
    if (!it || it.isBW || it.isCardio) return '';
    if (it.equip === '哑铃') return '单只';
    if (it.equip === '负重') return '外加';
    var u = String(it.unitText || '').trim();
    if (u.indexOf('单只') >= 0) return '单只';
    if (u.indexOf('外加') >= 0) return '外加';
    return '';
  }

  function weightUnit(it) {
    if (!it || it.isBW) return '';
    if (it.isCardio) return '分钟';
    return 'kg';
  }

  function listSchemeLine(it) {
    var base = schemeLine(it);
    var q = weightQualifier(it);
    if (!q) return base;
    return base ? (base + ' · ' + q) : q;
  }

  function sessionStarted(vm) {
    if (!vm || !vm.items) return false;
    if (vm.editing) return true;
    if (vm.filled > 0) return true;
    return vm.items.some(function (it) { return (it.done || 0) > 0 || it.logged || it.skip; });
  }

  function focusItem(vm, slotId) {
    if (!vm || !vm.items || !vm.items.length) return null;
    var hit = null;
    vm.items.forEach(function (it) { if (it.slotId === slotId) hit = it; });
    return hit || vm.items[0];
  }

  function positionOf(vm, slotId) {
    var items = (vm && vm.items) || [];
    var index = 1;
    items.forEach(function (it, i) { if (it.slotId === slotId) index = i + 1; });
    return { index: index, total: items.length };
  }

  /** 按今日列表顺序推荐下一个未记完动作：优先从当前动作往后找，后面都已记完或跳过再从头回绕。 */
  function nextExercise(vm, currentSlotId) {
    var items = (vm && vm.items) || [];
    if (!items.length) return null;
    var curIdx = -1;
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].slotId === currentSlotId) { curIdx = i; break; }
    }
    var pending = function (x) {
      return !!(x && x.slotId !== currentSlotId && !x.skip && !x.logged);
    };
    if (curIdx >= 0) {
      for (var j = curIdx + 1; j < items.length; j++) if (pending(items[j])) return items[j];
      for (var k = 0; k < curIdx; k++) if (pending(items[k])) return items[k];
      return null;
    }
    for (var m = 0; m < items.length; m++) if (pending(items[m])) return items[m];
    return null;
  }

  /**
   * 伙伴一句话。单行、辅助，不重复训练日标题。
   * o: { dayName, name, done, sets, logged, skipped, ready, started, editing }
   */
  function guidePrompt(o) {
    o = o || {};
    var name = shortLift(o.name);
    if (o.skipped) return name + '先跳过，接着下一项。';
    if (o.ready) return o.isNextWeek ? '下周这一练的动作都记好了。' : '今天的动作都记好了。';
    if (o.logged) return name + '已经记完。';
    var done = Number(o.done) || 0;
    var sets = Number(o.sets) || 0;
    if (done > 0 && sets > 0 && done < sets) return name + '已记下 ' + done + ' 组，接着第 ' + (done + 1) + ' 组。';
    if (done > 0 && sets > 0 && done >= sets) return name + '的组数已点完，记下结果就能完成。';
    if (o.editing) return '正在修改这次记录。';
    if (o.started) return '接着练' + name + '。';
    if (o.isNextWeek) return '本周训练已完成，下面展示下周的' + dayFocus(o.dayName) + '计划。';
    return '今天练' + dayFocus(o.dayName) + '，先从' + name + '开始。';
  }

  function ctaLabel(o) {
    o = o || {};
    if (o.ready) return o.editing ? '保存修改' : '完成训练';
    return (o.started ? '继续' : '开始') + shortLift(o.name);
  }

  function completionResultText(it) {
    if (!it || it.judgment === '跳过' || it.input == null || it.input === '') return '已跳过';
    var side = it.equip === '哑铃' ? '单只' : (it.equip === '负重' ? '外加' : '');
    var tail = side ? (' · ' + side) : '';
    if (it.deload) return '减载完成' + tail;
    if (it.inputMode === 'cardio') return String(it.input).replace(/\+/g, '') + ' 分钟';
    if (it.input === '未完成') {
      if (it.actualReps == null || it.actualReps === '') return '未完成' + tail;
      return '未完成 · 实际 ' + it.actualReps + ' 次' + tail;
    }
    if (it.input === '完成') {
      return String(it.stage || '完成').replace(/\+/g, '').replace(/×/g, ' × ') + tail;
    }
    var n = Number(it.input);
    if (!isNaN(n) && String(it.input).indexOf('/') < 0) {
      var sets = Number(it.sets) || 0;
      if (sets > 1) return sets + ' 组 · 末组 ' + n + ' 次' + tail;
      return n + ' 次' + tail;
    }
    return String(it.input).replace(/\+/g, '') + tail;
  }

  /** 下次重量只透传引擎字段。没有数值就不编。 */
  function completionNext(it) {
    if (!it || it.judgment === '跳过' || it.detach || it.sub) return null;
    if (it.inputMode === 'cardio') return it.nextStage ? { kind: 'stage', text: String(it.nextStage) } : null;
    var raw = it.barNext != null ? it.barNext : it.nextWeight;
    if (raw == null || raw === '' || isNaN(Number(raw))) return it.nextStage ? { kind: 'stage', text: String(it.nextStage) } : null;
    if ((it.equip === '自重' || it.equip === '有氧') && !(Number(raw) > 0)) {
      return it.nextStage ? { kind: 'stage', text: String(it.nextStage) } : null;
    }
    var unit = it.equip === '哑铃' ? 'kg 单只' : (it.equip === '负重' ? 'kg 外加' : 'kg');
    return { kind: 'kg', value: Number(raw), unit: unit };
  }

  function completionTitle(flags) {
    flags = flags || {};
    if (flags.cycleDone) return '第 ' + flags.cycle + ' 轮完成';
    if (flags.weekDone) return '本周完成';
    return '训练完成';
  }

  /** 落地页只排列引擎已经算好的容量、加重和下次重量。 */
  function completionModel(session, flags) {
    var items = (session && session.items) || [];
    var adds = 0;
    var rows = items.map(function (it) {
      if (it && it.judgment === '加重') adds += 1;
      return {
        slotId: it && it.slotId || '',
        name: it && it.name || '',
        result: completionResultText(it),
        added: !!(it && it.judgment === '加重'),
        next: completionNext(it)
      };
    });
    return {
      title: completionTitle(flags),
      volume: Math.round(Number(session && session.volume) || 0),
      adds: adds,
      rows: rows
    };
  }

  return {
    shortLift: shortLift,
    dayFocus: dayFocus,
    sessionStamp: sessionStamp,
    schemeLine: schemeLine,
    weightQualifier: weightQualifier,
    weightUnit: weightUnit,
    listSchemeLine: listSchemeLine,
    sessionStarted: sessionStarted,
    focusItem: focusItem,
    positionOf: positionOf,
    nextExercise: nextExercise,
    guidePrompt: guidePrompt,
    ctaLabel: ctaLabel,
    completionResultText: completionResultText,
    completionNext: completionNext,
    completionTitle: completionTitle,
    completionModel: completionModel
  };
});
