/** 伙伴历史：回放只核对任务口径；成绩只读落盘的实记值。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'));
  else root.CompanionHistory = factory(root.GZ);
})(typeof window !== 'undefined' ? window : this, function (GZ) {
  'use strict';

  var seedIds = Object.create(null);
  GZ.excelSeedRecords().forEach(function (r) { seedIds[r.id] = true; });

  function validDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }

  function number(v) {
    if (typeof v !== 'number' && !(typeof v === 'string' && v.trim())) return NaN;
    return isFinite(v) ? Number(v) : NaN;
  }
  function count(v, cap) {
    var n = number(v);
    return n >= 0 && n <= cap && n === Math.floor(n) ? n : NaN;
  }

  // 次数按已保存的训练场次计，不按动作数或不同日期计。仅有重量、空白减载、全跳过不算。
  function trained(r) {
    return Object.keys(r.entries || {}).some(function (k) {
      var e = r.entries[k];
      if (!e || e.skip) return false;
      return e.v === '完成' || count(e.v, 300) > 0 || (e.v === '未完成' && number(e.reps) > 0) ||
        (Array.isArray(e.sets) && e.sets.some(function (v) { return count(v, 60) > 0; })) ||
        (Array.isArray(e.groups) && e.groups.some(function (g) { return g && count(g.reps, 300) > 0; }));
    });
  }

  function comparable(it, slot, prog, old, e) {
    // 不能把当前课表套回无快照的旧记录。仅本次替换还要同时匹配原槽位和换入的动作。
    if (!old || old.detach || old.deload || old.slotId !== it.slotId || !it.role || old.role !== it.role ||
        !e.slotName || e.slotName !== it.planName || e.slotRole !== it.role ||
        (e.ex || e.slotName) !== it.name || old.name !== it.name || !!old.sub !== !!it.sub) return false;
    if (old.equip !== it.equip || (e.equip && e.equip !== it.equip) ||
        (e.slotLift && e.slotLift !== it.lift) || (!it.sub && e.slotEquip && e.slotEquip !== it.equip) ||
        (e.unitText && e.unitText !== it.unitText) || (e.inputType && e.inputType !== it.inputType)) return false;
    var type = old.inputMode || (prog.amrapLast(old.role, slot) ? 'amrap' : 'done');
    if (type !== it.inputType || old.sets !== it.sets) return false;
    if (type === 'sets') {
      var sc = it.scheme;
      return sc && slot.scheme && sc.repMin === slot.scheme.repMin && sc.repMax === slot.scheme.repMax &&
        old.loads && old.loads.length === it.sets && old.loads.every(function (load) { return load.reps === it.reps; });
    }
    if (type === 'linear' && (!it.scheme || !slot.scheme || it.scheme.amrap !== slot.scheme.amrap)) return false;
    return old.reps === it.reps;
  }

  // 负重动作可以从空手起步，实记外加 0 kg 与缺失重量不同。
  function validWeight(it, kg) {
    return kg > 0 || (kg === 0 && it.equip === '负重');
  }

  // groups 是逐组实记；w 是整项手动重量（临时替换时引擎也会预填 w，不能单独作证）。
  function actual(it, e) {
    var groups = e.groups || [], n = it.sets, type = it.inputType;
    if (!Array.isArray(groups) || (groups.length && groups.length !== n) || (e.done && e.done !== n)) return null;
    if (type === 'cardio') {
      var mins = count(e.v, 300);
      if (!(mins > 0) || (groups.length && (!groups[0] || number(groups[0].reps) !== mins))) return null;
      return { text: '上次实记 ' + mins + ' 分钟' };
    }

    var reps = [], w = null, last = null, total = 0;
    if (type === 'sets' && (!Array.isArray(e.sets) || e.sets.length !== n)) return null;
    for (var i = 0; i < n; i++) {
      if (groups.length) {
        var g = groups[i];
        if (!g || isNaN(count(g.reps, 60))) return null;
        reps[i] = Number(g.reps);
        // 任一组变重或缺失重量，不把末组重量当成全程重量。
        if (!it.isBW) {
          var kg = number(g.weight);
          if (!validWeight(it, kg) || (i && kg !== w)) return null;
          w = kg;
        }
      }
      if (type === 'sets') {
        var v = count(e.sets[i], 60);
        if (isNaN(v) || (groups.length && v !== reps[i])) return null;
        reps[i] = v;
      }
    }
    if (!it.isBW && e.w != null) {
      var manual = number(e.w);
      if (!validWeight(it, manual) || (w != null && w !== manual)) return null;
      if (!it.sub) w = manual;
    }
    if (reps.length) total = reps.reduce(function (sum, x) { return sum + x; }, 0);
    if (type === 'amrap' || type === 'linear') {
      last = count(e.v, 60);
      if (isNaN(last) || (reps.length && last !== reps[n - 1])) return null;
    } else if (type === 'fixed' || type === 'done') {
      if (e.v === '未完成') {
        var logged = count(e.reps, 60 * n);
        if (!isNaN(logged) && reps.length && total !== logged) return null;
        if (!reps.length) total = logged;
        if (!(total > 0)) return null;
      } else if (e.v !== '完成' && !(type === 'fixed' && number(e.v) === 1)) return null;
    }
    if ((reps.length || last != null) && !(total > 0 || last > 0)) return null;
    var goal = type === 'sets' ? it.scheme.repMin : it.reps;
    // 旧版明确勾选了整项完成也可计连续次数，但不能据此推算总次数。
    var complete = !e.miss && e.v !== '未完成' && (reps.length === n
      ? reps.every(function (x) { return x >= goal; })
      : type === 'fixed' || type === 'done');
    var text = last > 0 ? '上次末组实记 ' + last + ' 次' : total > 0 ? '上次共记 ' + total + ' 次' : '';
    return { text: text, weight: w, complete: complete };
  }

  function facts(db, sessions, day, it) {
    if (!it || it.skip || it.deload || !sessions || !sessions.length || !it.slotId || !(it.sets > 0) ||
        ['amrap', 'done', 'linear', 'sets', 'fixed', 'cardio'].indexOf(it.inputType) < 0) return [];
    if (it.loads && it.loads.some(function (load) { return !load || load.weight !== it.weight; })) return [];
    if (it.unitText !== GZ.unitOf(it.equip) || !!it.isBW !== (it.equip === '自重') ||
        !!it.isCardio !== (it.equip === '有氧') || !!it.isCardio !== (it.inputType === 'cardio')) return [];
    // 内置动作器材固定；自定义动作可删除后同名重建，旧记录没存器材时不能核实。
    var lib = GZ.libFindIn(null, it.name);
    if (lib && lib.equip !== it.equip) return [];
    var d = GZ.dayById(db, day);
    if (!d) return [];
    var slots = d.slots;
    var index = slots.findIndex(function (s) { return s.id === it.slotId; });
    if (index < 0) return [];
    var slot = slots[index], prog = GZ.progressionOf(db, slot);
    var latest, streak = 0;
    for (var i = sessions.length - 1; i >= 0; i--) {
      var s = sessions[i], e = (s.rec.entries || {})[it.slotId];
      // 不跨缺记、跳过、减载、换动作或失败拼接连续完成，也不拿更早的成绩冒充上次。
      if (!e || e.skip || s.rec.deload || (!lib && !e.equip)) break;
      // 分段计划同一槽位会换组次区间，核对回放当轮的处方，不能一直套用首轮。
      var previousSlot = slot.blocks ? GZ.effectiveSlot(db, slot, s.week, null).slot : slot;
      if (!comparable(it, previousSlot, prog, s.items[index], e)) break;
      var a = actual(it, e);
      if (!a) break;
      if (!latest) latest = a;
      if (!a.complete || a.weight == null || a.weight !== latest.weight) break;
      streak++;
    }
    var out = [];
    if (!latest) return out;
    if (latest.weight != null) {
      var load = GZ.fmtW(latest.weight) + ' ' + it.unitText;
      out.push('上次实记 ' + load);
      if (streak >= 2) out.push('用 ' + load + ' 已连续完成 ' + streak + ' 次');
    }
    if (latest.text) out.push(latest.text);
    return out;
  }

  function build(db, date, excludeRecordId) {
    var pid = GZ.activePid(db), byDay = Object.create(null), records = [];
    var result = {
      totalRecords: 0, progRecords: 0, trainedToday: false, todayRecId: '', lastDate: '', monthCount: 0,
      forItem: function (it, day) {
        var id = day && day.id || day;
        return GZ.activePid(db) === pid ? facts(db, byDay[id], id, it) : [];
      }
    };
    if (!db || !Array.isArray(db.records) || !validDate(date)) return result;
    var latestTime = -1;
    db.records.forEach(function (r) {
      if (!r || !r.id || !r.day || seedIds[r.id] || r.isSample || r.sample || r.id === excludeRecordId ||
          !validDate(r.date) || r.date > date) return;
      var current = GZ.recPid(r) === pid;
      if (current) records.push(r); // 保留跳过对周序及连续性的影响。
      if (!trained(r)) return;
      result.totalRecords++;
      if (!current) return;
      result.progRecords++;
      if (r.date > result.lastDate) result.lastDate = r.date;
      if (r.date.slice(0, 7) === date.slice(0, 7)) result.monthCount++;
      if (r.date === date && (Number(r.createdAt) || 0) >= latestTime) {
        result.trainedToday = true;
        result.todayRecId = r.id;
        latestTime = Number(r.createdAt) || 0;
      }
    });
    if (result.progRecords && db.params && Array.isArray(db.days)) {
      GZ.replay(Object.assign({}, db, { records: records })).sessions.forEach(function (s) {
        var day = s.rec.day;
        (byDay[day] || (byDay[day] = [])).push(s);
      });
    }
    return result;
  }

  return { build: build };
});
