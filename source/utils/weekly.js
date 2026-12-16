/* 周报：按计划周汇总训练，并绘制可分享的周度战报。只读已有记录。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'), require('./share'));
  else root.GZWeekly = factory(root.GZ, root.GZShare);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ, Share) {
  'use strict';
  var H = Share.H;

  function weeksOf(db, rp) {
    rp = rp || GZ.replay(db);
    var set = {};
    rp.sessions.forEach(function (s) { set[s.week] = 1; });
    return Object.keys(set).map(function (n) { return +n; }).sort(function (a, b) { return b - a; });
  }
  function sumVol(list) {
    var v = 0;
    list.forEach(function (s) { v += Share.sessionVolume(s); });
    return Math.round(v * 100) / 100;
  }
  function rangeText(list) {
    var dates = list.map(function (s) { return s.rec.date; }).filter(Boolean).sort();
    if (!dates.length) return '';
    var a = H.cnDate(dates[0]), b = H.cnDate(dates[dates.length - 1]);
    return a === b ? a : a + ' – ' + b;
  }

  function build(db, week, opts) {
    opts = opts || {};
    var rp = GZ.replay(db), weeks = weeksOf(db, rp);
    if (!weeks.length) return null;
    week = Number(week);
    if (!week || weeks.indexOf(week) < 0) week = weeks[0];
    var cur = rp.sessions.filter(function (s) { return s.week === week; });
    var prevSessions = rp.sessions.filter(function (s) { return s.week === week - 1; });
    var volume = sumVol(cur), prevVol = prevSessions.length ? sumVol(prevSessions) : 0;
    var volDelta = prevVol > 0 ? Math.round((volume - prevVol) / prevVol * 100) : null;
    var adds = 0, reps = 0, sets = 0;
    var mains = {};
    var sessionRows = [];
    cur.forEach(function (s) {
      var sVol = 0, sSets = 0, sReps = 0, sAdds = 0, exBars = [];
      s.items.forEach(function (it) {
        var e = (s.rec.entries || {})[it.slotId];
        if (!H.hasEntry(e, s.rec.deload) || it.judgment === '跳过') return;
        var iv = Number(it.volume) || 0;
        var isets = Number(it.deload ? it.dSets : it.sets) || 0;
        var ireps = Number(it.workReps) || 0;
        sVol += iv;
        sSets += isets;
        sReps += ireps;
        if (it.judgment === '加重') { adds++; sAdds++; }
        sets += isets;
        reps += ireps;
        exBars.push({ name: it.name, volume: iv });
        if (it.role !== 'main' || it.deload) return;
        var w = Number(it.weight) || 0;
        var row = mains[it.name] || { name: it.name, badge: it.badge || GZ.roleLabel(GZ.progressionOf(db).id, 'main'), role: it.role, weight: 0, e1: 0, adds: 0 };
        if (w >= row.weight) row.weight = w;
        if (it.e1rm && it.e1rm > row.e1) row.e1 = Math.round(it.e1rm * 10) / 10;
        if (it.judgment === '加重') row.adds++;
        mains[it.name] = row;
      });
      if (exBars.length) {
        sessionRows.push({
          id: s.rec.id,
          day: s.rec.day,
          dayName: s.dayName || '',
          date: s.rec.date || '',
          shortDate: Share.shortDate(s.rec.date || ''),
          volume: Math.round(sVol * 100) / 100,
          sets: sSets,
          reps: sReps,
          adds: sAdds,
          itemsCount: exBars.length,
          exBars: exBars
        });
      }
    });
    var mainRows = Object.keys(mains).map(function (k) { return mains[k]; });
    var days = (db.days || []).map(function (d) {
      return { id: d.id, on: cur.some(function (s) { return s.rec.day === d.id; }) };
    });
    var prog = GZ.progressionOf(db).id;
    var mainLabel = GZ.roleLabel(prog, 'main');
    var weekText = GZ.weekText(week, db.params);
    var rolling = !!db.params.__rounds, report = rolling ? '训练复盘' : '训练周报';
    var compareTo = rolling ? '较上轮 ' : '较上周 ';
    var p = Share.profile(db.params.shareProfile);
    var volT = (volume / 1000).toFixed(2);
    var pool = Share.THINGS.map(function (th) { return H.compare(volume, th, '本周累计 ' + volT + ' t，'); }).filter(Boolean);
    var eggs = [];
    eggs.push({ e: '📅', tag: '数据彩蛋', text: '本周完成 ' + cur.length + ' / ' + (db.days || []).length + ' 次训练', basis: '计划周内已记录的训练日' });
    if (cur.length && volume > 0) eggs.push({ e: '⚖️', tag: '数据彩蛋', text: '平均每次 ' + H.num(volume / cur.length / 1000, 2) + ' t', basis: H.num(volume) + ' kg ÷ ' + cur.length + ' 次' });
    if (volDelta !== null) eggs.push(volDelta >= 0
      ? { e: '📈', tag: '和上周比', text: '比上周多举了 ' + H.num(volume - prevVol) + ' kg', basis: H.num(prevVol) + ' → ' + H.num(volume) + ' kg（+' + volDelta + '%）' }
      : { e: '🌿', tag: '和上周比', text: '比上周少了 ' + H.num(prevVol - volume) + ' kg，恢复也是训练', basis: H.num(prevVol) + ' → ' + H.num(volume) + ' kg（' + volDelta + '%）' });
    if (adds) eggs.push({ e: '🔥', tag: '数据彩蛋', text: '本周 ' + adds + ' 个动作达到加重条件', basis: '按计划规则判定' });
    var items = H.shuffled(pool.concat(eggs), H.hashSeed('week|' + week));
    var nFun = items.length, fv = Number(opts.funVariant) || 0;
    var fi = nFun ? ((Math.trunc(fv) % nFun) + nFun) % nFun : 0;
    var fp = items[fi] || { e: '💪', tag: '数据彩蛋', text: '认真练习的一周', basis: '' };
    if (rolling) {
      fp = Object.assign({}, fp);
      ['text', 'tag', 'basis'].forEach(function (k) { fp[k] = (fp[k] || '').replace(/周/g, '轮'); });
    }
    var summary = weekText + '完成 ' + cur.length + ' / ' + (db.days || []).length + ' 次，累计容量 ' + volT + ' t' +
      (volDelta === null ? '。' : '，' + compareTo + (volDelta >= 0 ? '+' : '') + volDelta + '%。') +
      (adds ? '有 ' + adds + ' 项达到加重条件。' : (rolling ? '本轮' : '本周') + '没有动作达到加重条件。');
    var caption = (p.name || '训练者') + (p.handle ? ' ' + p.handle : '') + ' · ' + weekText + report + '\n' +
      cur.length + ' / ' + (db.days || []).length + ' 次 / 累计容量 ' + Math.round(volume) + ' kg' +
      (volDelta === null ? '' : '（' + compareTo + (volDelta >= 0 ? '+' : '') + volDelta + '%）') + '\n' +
      fp.e + ' ' + fp.text + '\n' + summary + '\n#训练打卡 ' + (rolling ? '#训练复盘' : '#周度回顾');
    return {
      week: week, weeks: weeks, weekText: weekText, title: weekText + report, range: rangeText(cur), rolling: rolling,
      profile: p, name: p.name || '训练者', hasName: !!p.name,
      sessions: cur.length, total: (db.days || []).length, days: days, deload: GZ.isDeloadWeek(week, db.params),
      volume: volume, volumeText: volT, volDelta: volDelta, adds: adds, reps: reps, sets: sets,
      mains: mainRows, mainLabel: mainLabel,
      sessionRows: sessionRows, honestFun: Share.honestVolumeFun(volume),
      fun: fp.text, funEmoji: fp.e, funTag: fp.tag, funBasis: fp.basis, funIndex: fi, funTotal: nFun,
      copy: summary, caption: caption
    };
  }

  async function draw(canvas, data, style) {
    var metaParts = [data.hasName ? data.name : '', data.range || '', data.rolling ? '训练复盘' : '周报'].filter(Boolean);
    var rows = (data.sessionRows || []).map(function (s) {
      var bars = (s.exBars || []).map(function (b) { return Number(b.volume) || 0; });
      var barNames = (s.exBars || []).map(function (b) { return b.name; });
      return {
        name: s.day + (s.dayName ? ' · ' + s.dayName : ''),
        shortName: s.day,
        metaLine: (s.shortDate || Share.shortDate(s.date)) + ' · ' + s.itemsCount + ' 项 · ' + s.sets + ' 组',
        shortMeta: (s.shortDate || Share.shortDate(s.date)) + ' · ' + s.itemsCount + '项',
        volume: Number(s.volume) || 0,
        added: (s.adds || 0) > 0,
        bars: bars.length ? bars : [Number(s.volume) || 0],
        barNames: barNames.length ? barNames : [s.day]
      };
    });
    var sub = '完成 ' + data.sessions + '/' + data.total + ' 次训练 · ' + (data.sets || 0) + ' 组' +
      (data.volDelta !== null && data.volDelta !== undefined ? ' · 较上周 ' + (data.volDelta >= 0 ? '+' : '') + data.volDelta + '%' : '');
    var spec = {
      brand: '',
      meta: metaParts.join(' · '),
      title: data.weekText + (data.rolling ? ' · 训练复盘' : ' · 训练周报'),
      heroLabel: data.rolling ? '本轮容量' : '本周容量',
      totalVolume: Number(data.volume) || 0,
      adds: Number(data.adds) || 0,
      monolithSub: sub,
      monolithSection: '各课次容量',
      mosaicCaption: '色块高度 = 该课次容量占比 · 训练顺序 · 非排行',
      scoreSub: '柱高 = 单项动作容量 · 共用刻度',
      scoreBarUnit: '动作',
      scoreNote: '每组柱对应一节训练里的各动作容量，柱矮只代表该动作容量较小。',
      rows: rows,
      funLine: data.honestFun || Share.honestVolumeFun(data.volume)
    };
    return Share.V2.drawCard(canvas, spec, style);
  }

  return { weeks: weeksOf, build: build, draw: draw };
});
