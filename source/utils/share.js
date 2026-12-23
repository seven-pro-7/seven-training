/* 训练分享：纯数据聚合 + Canvas 海报。不调用外部服务，不读取同步令牌。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'), require('./badges'));
  else root.GZShare = factory(root.GZ, root.GZBadges);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GZ, Badges) {
  'use strict';
  var PROFILE = { name: '', handle: '', signature: '', avatar: '', showWeight: false };
  // ---------- 趣味换算：诚实的算术对照 + 数据彩蛋 ----------
  // 对照物：[emoji, 质量 kg, 名称, 量词, 动词, 质量说明, 占比用语]
  // 质量取常见典型值，说明里写明「约」或「按」；换算只是累计容量 ÷ 质量，不代表一次举起。
  var THINGS = [
    ['🧱', 2.5, '红砖', '块', '垒起', '约 2.5 kg', '重量'],
    ['💻', 1.5, '笔记本电脑', '台', '叠起', '约 1.5 kg', '重量'],
    ['🐈', 4.5, '家猫', '只', '抱起', '约 4.5 kg', '体重'],
    ['🍉', 5, '大西瓜', '个', '抱起', '约 5 kg', '重量'],
    ['🎳', 6, '保龄球', '个', '搬起', '约 6 kg', '重量'],
    ['📦', 10, '快递箱', '件', '搬走', '约 10 kg', '重量'],
    ['🐕', 12, '柯基', '只', '举起', '约 12 kg', '体重'],
    ['🎒', 15, '登山包', '个', '背起', '约 15 kg', '重量'],
    ['🚲', 15, '山地车', '辆', '扛上楼', '约 15 kg', '重量'],
    ['🧳', 20, '行李箱', '个', '提起', '约 20 kg', '重量'],
    ['🛢️', 30, '满瓶液化气钢瓶', '罐', '扛起', '约 30 kg', '重量'],
    ['🧊', 60, '家用冰箱', '台', '抬起', '约 60 kg', '重量'],
    ['🧑', 70, '成年人', '位', '背起', '按 70 kg 计', '体重'],
    ['🐼', 100, '大熊猫', '只', '抱起', '约 100 kg', '体重'],
    ['🦁', 190, '雄狮', '头', '抱起', '约 190 kg', '体重'],
    ['🏍️', 200, '摩托车', '辆', '抬起', '约 200 kg', '重量'],
    ['🎹', 250, '三角钢琴', '架', '抬起', '约 250 kg', '重量'],
    ['🐻', 350, '棕熊', '头', '抱起', '约 350 kg', '体重'],
    ['🐎', 500, '骏马', '匹', '举起', '约 500 kg', '体重'],
    ['🚗', 1000, '小型车', '辆', '托起', '约 1 t', '重量'],
    ['🦛', 1500, '河马', '头', '托起', '约 1.5 t', '体重'],
    ['🐘', 5000, '非洲象', '头', '托起', '约 5 t', '体重'],
    ['🚌', 12000, '公交车', '辆', '托起', '约 12 t', '重量'],
    ['✈️', 41000, '波音 737 客机（空机）', '架', '托起', '约 41 t', '重量'],
    ['🐋', 150000, '蓝鲸', '头', '托起', '约 150 t', '体重'],
    ['🗼', 7300000, '埃菲尔铁塔钢铁结构', '座', '托起', '约 7300 t', '重量']
  ];
  function num(n, digits) { return Number(n).toLocaleString('zh-CN', { maximumFractionDigits: digits === undefined ? 1 : digits }); }
  function hashSeed(s) { var h = 2166136261; Array.from(String(s)).forEach(function (c) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }); return h >>> 0; }
  /** 固定种子洗牌：同一次训练顺序稳定，翻页不会重复 */
  function shuffled(list, seed) {
    var a = list.slice(), s = seed || 1;
    function rnd() { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
  /** 把一个重量按对照物换算成「相当于…」；不合适（太多或太少）返回 null */
  // 每条只带一个 emoji，且只出现一次；文案本身说清数字与单位。
  function compare(volume, t, lead) {
    var r = volume / t[1], pre = lead || '';
    if (r >= 2 && r <= 3000) {
      var n = Math.round(r);
      return { e: t[0], tag: '重量对照',
        text: pre + '相当于' + t[4] + ' ' + num(n, 0) + ' ' + t[3] + t[2],
        basis: num(volume) + ' kg ÷ ' + t[5].replace(/^约 |^按 /, '') + '（' + t[2] + '）≈ ' + num(n, 0) };
    }
    if (r >= 0.05 && r < 2 && t[1] >= 100) {
      var pct = r * 100;
      return { e: t[0], tag: '重量对照',
        text: pre + '相当于 1 ' + t[3] + t[2] + t[6] + '的 ' + num(pct, pct < 10 ? 1 : 0) + '%',
        basis: num(volume) + ' kg ÷ ' + t[5].replace(/^约 |^按 /, '') + '（' + t[2] + '）' };
    }
    return null;
  }
  /** 数据彩蛋：只用本次或历史记录里的真实数字，不编造 */
  function eggs(d) {
    var out = [], v = d.volume;
    if (d.reps > 0) out.push({ e: '💪', tag: '数据彩蛋', text: num(d.reps, 0) + ' 次发力，每一次都算数', basis: '本次记录的组次合计' });
    if (v > 0 && d.reps > 0) out.push({ e: '⚖️', tag: '数据彩蛋', text: '平均每次发力 ' + num(v / d.reps) + ' kg', basis: num(v) + ' kg ÷ ' + num(d.reps, 0) + ' 次' });
    if (d.reps > 0) {
      var sec = d.reps * 3;
      out.push({ e: '⏱️', tag: '数据彩蛋', text: '按每次约 3 秒计，累计发力约 ' + (sec < 90 ? sec + ' 秒' : num(sec / 60) + ' 分钟'), basis: num(d.reps, 0) + ' 次 × 3 秒（估算）' });
    }
    if (d.sets > 0) out.push({ e: '🔁', tag: '数据彩蛋', text: d.sets + ' 组、' + d.rows.length + ' 项动作，都记在了账上', basis: '每组都有记录' });
    if (d.adds > 0) out.push({ e: '🔥', tag: '数据彩蛋', text: d.adds + ' 个动作达到加重条件', basis: '按计划规则判定' });
    if (v > 0 && d.rows.length > 1) {
      var top = d.rows.slice().sort(function (a, b) { return b.volume - a.volume; })[0], share = top.volume / v * 100;
      if (share >= 20) out.push({ e: '🏆', tag: '数据彩蛋', text: top.name + ' 贡献了 ' + Math.round(share) + '% 的训练容量', basis: num(top.volume) + ' kg ÷ ' + num(v) + ' kg' });
    }
    if (v > 0 && d.prevVolume > 0) {
      var diff = v - d.prevVolume, pct = Math.abs(diff) / d.prevVolume * 100;
      out.push(diff >= 0
        ? { e: '📈', tag: '和上次比', text: '比上次 ' + d.day + ' 多举了 ' + num(diff) + ' kg', basis: num(d.prevVolume) + ' → ' + num(v) + ' kg' }
        : { e: '🌿', tag: '和上次比', text: '比上次 ' + d.day + ' 少了 ' + num(-diff) + ' kg，恢复也是训练', basis: num(d.prevVolume) + ' → ' + num(v) + ' kg' });
    }
    if (d.totalVolume > 0 && d.seq > 0) {
      var lead = '历史累计 ' + num(d.totalVolume / 1000, 2) + ' t，', big = null;
      THINGS.slice().reverse().some(function (t) { big = compare(d.totalVolume, t, lead); return !!big; });
      out.push(big ? { e: big.e, tag: '累计里程', text: big.text, basis: '累计 ' + num(d.totalVolume) + ' kg ÷ ' + big.basis.split(' ÷ ')[1] }
        : { e: '🎯', tag: '累计里程', text: '第 ' + d.seq + ' 次训练，历史累计 ' + num(d.totalVolume / 1000, 2) + ' t', basis: '累计 ' + num(d.totalVolume) + ' kg' });
    }
    return out;
  }
  /** 全部可用说法（洗牌后的稳定顺序）。每换一次就翻到下一条，一轮内不重复 */
  function funPool(seedKey, d) {
    var items = THINGS.map(function (t) { return compare(d.volume, t); }).filter(Boolean).concat(eggs(d));
    return shuffled(items, hashSeed(seedKey));
  }
  function chooseFun(seedKey, opts, d) {
    opts = opts || {};
    var pool = funPool(seedKey, d), n = pool.length;
    if (!n) return { e: '💪', tag: '数据彩蛋', text: '认真练习的一天', basis: '', index: 0, total: 1 };
    var v = Number(opts.funVariant) || 0; v = Number.isFinite(v) ? Math.trunc(v) : 0;
    var idx = ((v % n) + n) % n, pick = pool[idx];
    return { e: pick.e, tag: pick.tag, text: pick.text, basis: pick.basis, index: idx, total: n };
  }
  function clean(v, n) { return String(v || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n); }
  function validAvatar(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    if (/^cloud:\/\/[^\s]+$/.test(s) && s.length < 512) return s;
    if (/^https:\/\/[^\s]+$/.test(s) && s.length < 512) return s;
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 180000) return s;
    return '';
  }
  function profile(p) {
    p = p || {};
    var g = p.gender;
    if (g !== 'male' && g !== 'female' && g !== 'undisclosed') g = '';
    return { name: clean(p.name, 18), handle: clean(p.handle, 24), signature: clean(p.signature, 48),
      avatar: validAvatar(p.avatar),
      gender: g, showWeight: p.showWeight === true };
  }
  function hasEntry(e, deload) {
    if (GZ && GZ.entryHasData) return GZ.entryHasData(e, deload);
    return !!e && !e.skip && (!!deload || (e.v !== null && e.v !== undefined && e.v !== '') || (Array.isArray(e.sets) && e.sets.some(function (n) { return n !== null && n !== undefined && n !== ''; })));
  }
  function cnDate(date) {
    if (!date || String(date).length < 10) return '';
    return (+String(date).slice(5, 7)) + '月' + (+String(date).slice(8, 10)) + '日';
  }
  function trimNum(n) {
    var x = Math.round(Number(n) * 100) / 100;
    if (!isFinite(x)) return '0';
    return (Math.abs(x - Math.round(x)) < 0.001) ? String(Math.round(x)) : String(x);
  }
  var STYLES = [
    { id: 'monolith', label: '题眼巨数' },
    { id: 'mosaic', label: '容量色块' },
    { id: 'score', label: '组次谱面' }
  ];
  var DEFAULT_STYLE = 'monolith';
  function normStyle(s) {
    return (s === 'mosaic' || s === 'score' || s === 'monolith') ? s : DEFAULT_STYLE;
  }
  function shortDate(date) {
    if (!date || String(date).length < 10) return String(date || '');
    return String(date).slice(2, 10).replace(/-/g, '.');
  }
  function honestVolumeFun(volume) {
    var v = Number(volume) || 0;
    if (!(v > 0)) return '本次无外加负荷容量记录。';
    var scales = [
      [150000, '头', '蓝鲸', '体重', '150 吨/头'],
      [41000, '架', '波音 737 空机', '重量', '41 吨/架'],
      [12000, '辆', '公交车', '重量', '12 吨/辆'],
      [1000, '辆', '小型车', '重量', '1 吨/辆'],
      [250, '架', '三角钢琴', '重量', '250 kg/架'],
      [60, '台', '家用冰箱', '重量', '60 kg/台'],
      [10, '件', '快递箱', '重量', '10 kg/件'],
      [2.5, '块', '红砖', '重量', '2.5 kg/块']
    ];
    var pick = scales[scales.length - 1];
    for (var i = 0; i < scales.length; i++) {
      if (v >= scales[i][0]) { pick = scales[i]; break; }
    }
    var ratio = v / pick[0];
    var digits = ratio >= 100 ? 0 : 1;
    var countText = Number(ratio.toFixed(digits)).toLocaleString('zh-CN', { maximumFractionDigits: digits });
    return '相当于约 ' + countText + ' ' + pick[1] + pick[2] + '的' + pick[3] + '。按约 ' + pick[4] + '计。这不是一次举起。';
  }
  function extractRowBreakdown(it, e, equip, w, nsets, nreps, recordedVolume, isCardio, bw) {
    if (isCardio) {
      var minText = (it.input || 0) + ' 分钟';
      return { setReps: [], setVols: [], setSummary: minText, metaLine: minText, shortMeta: minText };
    }
    var setReps = [];
    var setWeights = [];
    var lf = it.loadFactor || (GZ && GZ.loadFactor ? GZ.loadFactor(it.name, it.equip) : 1);
    var baseW = equip === '自重' ? (it.bodyweightUsed && bw > 0 ? bw : 0) : (Number(w) || 0);
    if (it.deload) {
      var dSets = Math.max(1, Number(nsets) || 1);
      var dReps = Number(it.reps) || 0;
      for (var di = 0; di < dSets; di++) { setReps.push(dReps); setWeights.push(baseW); }
    } else if (it.inputMode === 'wave' && Array.isArray(it.loads) && it.loads.length) {
      it.loads.forEach(function (ld, idx) {
        var r = idx === it.loads.length - 1 ? Number(it.input || 0) : Number(ld.reps || 0);
        setReps.push(Math.max(0, r));
        setWeights.push(Number(ld.weight) || baseW);
      });
    } else if (it.inputMode === 'sets' && Array.isArray(e && e.sets) && e.sets.length) {
      e.sets.forEach(function (v) {
        setReps.push(Math.max(0, Number(v) || 0));
        setWeights.push(baseW);
      });
    } else if (it.inputMode === 'fixed' || (it.role === 'assist' && !it.inputMode)) {
      if (e && e.v === '完成') {
        var t2Sets = Math.max(1, Number(nsets) || 1);
        var t2Reps = Number(it.reps) || 0;
        for (var t2i = 0; t2i < t2Sets; t2i++) { setReps.push(t2Reps); setWeights.push(baseW); }
      } else if (Array.isArray(e && e.groups) && e.groups.length) {
        e.groups.forEach(function (g) {
          setReps.push(Math.max(0, Number(g.reps) || 0));
          setWeights.push(g.weight != null && g.weight !== '' ? Number(g.weight) : baseW);
        });
      } else if (nreps > 0) {
        var cnt = Math.max(1, Number(nsets) || 1);
        var base = Math.floor(nreps / cnt), rem = nreps - base * cnt;
        for (var k = 0; k < cnt; k++) { setReps.push(base + (k < rem ? 1 : 0)); setWeights.push(baseW); }
      }
    } else {
      var groupsOk = Array.isArray(e && e.groups) && e.groups.length === nsets;
      if (groupsOk) {
        var gSum = e.groups.reduce(function (a, g) { return a + (Number(g.reps) || 0); }, 0);
        if (Math.abs(gSum - nreps) < 0.01) {
          e.groups.forEach(function (g) {
            setReps.push(Math.max(0, Number(g.reps) || 0));
            setWeights.push(g.weight != null && g.weight !== '' ? Number(g.weight) : baseW);
          });
        } else {
          groupsOk = false;
        }
      }
      if (!groupsOk) {
        var sCount = Math.max(1, Number(nsets) || 1);
        var leadReps = Number(it.reps) || 0;
        var lastReps = Math.max(0, Number(it.input || 0));
        for (var si = 0; si < sCount - 1; si++) { setReps.push(leadReps); setWeights.push(baseW); }
        setReps.push(lastReps);
        setWeights.push(baseW);
      }
    }
    var allSame = setReps.length > 0 && setReps.every(function (x) { return x === setReps[0]; });
    var setSummary = !setReps.length ? (nreps > 0 ? nreps + ' 次' : '未记次数')
      : allSame ? (setReps.length + '×' + setReps[0])
      : setReps.join('+');
    var setVols = setReps.map(function (r, idx) {
      return Math.max(0, (setWeights[idx] || 0) * lf * r);
    });
    var rawSum = setVols.reduce(function (a, b) { return a + b; }, 0);
    if (recordedVolume > 0 && rawSum > 0 && Math.abs(rawSum - recordedVolume) > 0.01) {
      var scale = recordedVolume / rawSum;
      setVols = setVols.map(function (v) { return Math.round(v * scale * 100) / 100; });
    } else if (recordedVolume <= 0) {
      setVols = setReps.map(function () { return 0; });
    }
    var wText = GZ.fmtW(w);
    var metaLine, shortMeta;
    if (equip === '自重') {
      metaLine = '自重 · ' + setSummary;
      shortMeta = '自重 · ' + setSummary;
    } else if (equip === '哑铃') {
      metaLine = wText + ' kg · ' + setSummary + ' · 单只';
      shortMeta = wText + ' · ' + setSummary;
    } else if (equip === '负重') {
      metaLine = wText + ' kg · ' + setSummary + ' · 外加';
      shortMeta = wText + ' · ' + setSummary;
    } else {
      metaLine = wText + ' kg · ' + setSummary;
      shortMeta = wText + ' · ' + setSummary;
    }
    return { setReps: setReps, setVols: setVols, setSummary: setSummary, metaLine: metaLine, shortMeta: shortMeta };
  }
  /** 海报上的推进徽章：加重写出公斤差，保持与降阶用原判定名 */
  function progMark(judgment, delta) {
    if (!judgment || judgment === '跳过') return '';
    if (judgment === '减载' || judgment === '减载完成') return '减载';
    if (judgment === '加重') return delta > 0 ? '↑ +' + trimNum(delta) + 'kg' : '加重';
    if (judgment === '保持') return '保持';
    if (judgment === '减轻') return delta < 0 ? '↓ ' + trimNum(delta) + 'kg' : '减轻';
    return judgment;
  }
  function volHero(kg) {
    kg = Number(kg) || 0;
    if (kg >= 1000) return { v: (kg / 1000).toFixed(2), u: 't' };
    return { v: trimNum(Math.round(kg)), u: 'kg' };
  }
  function dates(db) {
    var set = {};
    (db.records || []).forEach(function (r) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && Object.keys(r.entries || {}).some(function (id) { return hasEntry(r.entries[id], r.deload); })) set[r.date] = true;
    });
    return Object.keys(set).sort().reverse();
  }
  /** 可分享的训练记录（每次训练一条），最新在前。同一天练两次 = 两条，不合并 */
  function sessionList(db, rp) {
    rp = rp || GZ.replay(db);
    var out = [];
    rp.sessions.forEach(function (s, i) {
      var ok = s.items.some(function (it) { var e = (s.rec.entries || {})[it.slotId]; return hasEntry(e, s.rec.deload) && it.judgment !== '跳过'; });
      if (!ok || !/^\d{4}-\d{2}-\d{2}$/.test(s.rec.date || '')) return;
      out.push({ id: s.rec.id, date: s.rec.date, day: s.rec.day, dayName: s.dayName, week: s.week, order: i,
        label: s.rec.date.slice(5).replace('-', '月') + '日 · ' + s.rec.day + ' ' + s.dayName });
    });
    out.forEach(function (x, i) { x.seq = i + 1; });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.order - a.order; });
  }
  var CANON_LIFT = { '杠铃深蹲': 'squat', '平板卧推': 'bench', '传统硬拉': 'deadlift', '站姿杠铃推举': 'ohp' };
  /** 有效训练（时间先后）：徽章计算的输入，口径与分享卡片一致 */
  function validSessions(rp, ctx) {
    ctx = ctx || {};
    var out = [];
    var fallbackBW = Number(ctx.bodyWeight) || 0;
    var dayIds = Array.isArray(ctx.dayIds) ? ctx.dayIds : [];
    var weeksPerCycle = Math.max(1, Number(ctx.weeksPerCycle) || 4);
    var weekDaysSeen = {};
    var cycleAwarded = {};
    var dbRef = ctx.db || null;
    function zoneOf(name, equip) {
      var lb = GZ && GZ.libFindIn ? GZ.libFindIn(dbRef, name) : (GZ && GZ.libFind ? GZ.libFind(name) : null);
      var pat = lb && lb.pattern ? lb.pattern : '';
      var part = lb && lb.part ? lb.part : '';
      if (pat === 'squat' || pat === 'hinge' || pat === 'legs' || part.indexOf('下肢') === 0 || part.indexOf('下背') === 0) return 'lower';
      if (pat === 'hpush' || pat === 'vpush' || pat === 'shoulder' || part === '上肢·伸肘') return 'push';
      if (pat === 'hpull' || pat === 'vpull' || part === '上肢·屈肘') return 'pull';
      if (pat === 'cardio' || equip === '有氧') return 'cardio';
      return 'other';
    }

    rp.sessions.forEach(function (s, i) {
      var ok = s.items.some(function (it) { var e = (s.rec.entries || {})[it.slotId]; return hasEntry(e, s.rec.deload) && it.judgment !== '跳过'; });
      if (!ok || !/^\d{4}-\d{2}-\d{2}$/.test(s.rec.date || '')) return;
      // adds：这次达到加重条件的动作数；lifts：主项这次完成目标（加重/保持/完成）的工作重量，失败或降阶不算
      var adds = 0, lifts = {}, e1rm = {}, cardioMins = 0, bwReps = 0, bwMaxSetReps = 0;
      var setsPush = 0, setsPull = 0, setsLower = 0;
      var exMap = {}, eqMap = {}, addedEx = [];
      var bw = Number(s.rec.bw) > 0 ? Number(s.rec.bw) : fallbackBW;
      s.items.forEach(function (it) {
        var e = (s.rec.entries || {})[it.slotId];
        if (!hasEntry(e, s.rec.deload) || it.judgment === '跳过') return;
        var eq = GZ.equipOf(it.name, it.equip);
        if (it.name) exMap[it.name] = 1;
        if (eq) eqMap[eq] = 1;
        var isCardio = it.inputMode === 'cardio' || eq === '有氧';
        if (isCardio) {
          var mins = Math.max(0, Number(it.input != null ? it.input : (e && e.v)) || 0);
          cardioMins += mins;
          return;
        }
        var nsets = it.deload ? (it.dSets || it.sets || 1) : (it.sets || 1);
        var z = zoneOf(it.name, eq);
        if (z === 'push') setsPush += nsets;
        else if (z === 'pull') setsPull += nsets;
        else if (z === 'lower') setsLower += nsets;
        var repsTotal = 0;
        var bestSet = 0;
        if (it.deload) { repsTotal = nsets * (Number(it.reps) || 0); bestSet = Number(it.reps) || 0; }
        else if (it.workReps != null && !isNaN(Number(it.workReps))) {
          repsTotal = Number(it.workReps);
          if (Array.isArray(e && e.sets) && e.sets.length) e.sets.forEach(function (v) { bestSet = Math.max(bestSet, Number(v) || 0); });
          else if (Array.isArray(e && e.groups) && e.groups.length) e.groups.forEach(function (g) { bestSet = Math.max(bestSet, Number(g.reps) || 0); });
          else bestSet = Math.max(Number(it.input) || 0, Number(it.reps) || 0);
        } else if (Array.isArray(e && e.groups) && e.groups.length) {
          e.groups.forEach(function (g) { var gr = Math.max(0, Number(g.reps) || 0); repsTotal += gr; bestSet = Math.max(bestSet, gr); });
        } else if (Array.isArray(e && e.sets) && e.sets.length) {
          e.sets.forEach(function (v) { var vr = Math.max(0, Number(v) || 0); repsTotal += vr; bestSet = Math.max(bestSet, vr); });
        } else if (it.role === 'assist' && !it.inputMode) {
          repsTotal = e && e.v === '完成' ? nsets * (Number(it.reps) || 0) : (Number(it.actualReps) || 0);
          bestSet = e && e.v === '完成' ? (Number(it.reps) || 0) : Math.round(repsTotal / Math.max(1, nsets));
        } else {
          var lastR = Number(it.input) || 0;
          repsTotal = Math.max(0, (nsets - 1) * (Number(it.reps) || 0) + lastR);
          bestSet = Math.max(lastR, Number(it.reps) || 0);
        }
        if (eq === '自重') {
          bwReps += Math.max(0, Math.round(repsTotal));
          bwMaxSetReps = Math.max(bwMaxSetReps, Math.round(bestSet));
        }
        if (it.deload) return;
        if (it.judgment === '加重') {
          adds++;
          if (it.name && addedEx.indexOf(it.name) < 0) addedEx.push(it.name);
        }
        var liftKey = it.lift || CANON_LIFT[it.name] || '';
        var pass = it.judgment === '加重' || it.judgment === '保持' || it.judgment === '完成';
        if (liftKey && pass && eq !== '自重') {
          var w = Number(it.weight) || 0;
          if (w > 0) {
            if (it.role === 'main' || it.lift) {
              lifts[liftKey] = Math.max(lifts[liftKey] || 0, w);
            }
            var topReps = Number(it.input) || Number(it.reps) || 1;
            var rawEst = it.e1rm > 0 ? it.e1rm : (GZ && GZ.estimateE1RM ? GZ.estimateE1RM(w, topReps) : (topReps > 1 ? w * (1 + Math.min(10, topReps) / 30) : w));
            if (rawEst > 0) e1rm[liftKey] = Math.max(e1rm[liftKey] || 0, Math.round(rawEst * 10) / 10);
          }
        }
      });

      var cycleCompleted = false;
      if (dayIds.length > 0 && s.week > 0) {
        var wk = s.week;
        weekDaysSeen[wk] = weekDaysSeen[wk] || {};
        weekDaysSeen[wk][s.rec.day] = true;
        var cycIdx = Math.ceil(wk / weeksPerCycle);
        if (!cycleAwarded[cycIdx]) {
          var startW = (cycIdx - 1) * weeksPerCycle + 1;
          var endW = cycIdx * weeksPerCycle;
          var allDone = true;
          for (var wi = startW; wi <= endW; wi++) {
            var seenW = weekDaysSeen[wi] || {};
            for (var di = 0; di < dayIds.length; di++) {
              if (!seenW[dayIds[di]]) { allDone = false; break; }
            }
            if (!allDone) break;
          }
          if (allDone) {
            cycleAwarded[cycIdx] = true;
            cycleCompleted = true;
          }
        }
      }

      out.push({
        id: s.rec.id, date: s.rec.date, day: s.rec.day, week: s.week, order: i,
        volume: sessionVolume(s), adds: adds, lifts: lifts, e1rm: e1rm,
        cardioMins: Math.round(cardioMins), bwReps: Math.round(bwReps), bwMaxSetReps: Math.round(bwMaxSetReps),
        setsPush: setsPush, setsPull: setsPull, setsLower: setsLower,
        exercises: Object.keys(exMap), equips: Object.keys(eqMap), addedExercises: addedEx,
        bw: bw, deload: !!s.rec.deload, cycleCompleted: cycleCompleted
      });
    });
    return out;
  }
  function planContextOf(db) {
    var ctx = { push: false, pull: false, lower: false, cardio: false, bodyweight: false, barbellLifts: false };
    (db && db.days || []).forEach(function (d) {
      (d.slots || []).forEach(function (s) {
        var eq = GZ.equipOf(s.name, s.equip);
        if (eq === '有氧' || s.inputMode === 'cardio') ctx.cardio = true;
        if (eq === '自重') ctx.bodyweight = true;
        if (s.lift || CANON_LIFT[s.name]) ctx.barbellLifts = true;
        var lb = GZ.libFindIn ? GZ.libFindIn(db, s.name) : (GZ.libFind ? GZ.libFind(s.name) : null);
        var pat = lb && lb.pattern ? lb.pattern : '';
        var part = lb && lb.part ? lb.part : '';
        if (pat === 'squat' || pat === 'hinge' || pat === 'legs' || part.indexOf('下肢') === 0) ctx.lower = true;
        if (pat === 'hpush' || pat === 'vpush' || pat === 'shoulder' || part === '上肢·伸肘') ctx.push = true;
        if (pat === 'hpull' || pat === 'vpull' || part === '上肢·屈肘') ctx.pull = true;
      });
    });
    return ctx;
  }
  function badgeStateFrom(db, facts) {
    return Badges.compute(facts.map(function (f) { return Object.assign({}, f); }), { params: db.params, today: GZ.today(), planContext: planContextOf(db) });
  }
  /**
   * 终身口径的有效训练：所有计划（进行中、暂停、已结束）各自回放后合并，按日期先后重新编号。
   * 里程碑用它；「本计划累计 / 上次同训练日」仍只看当前计划。
   */
  function allFacts(db, replays) {
    var out = [];
    var fallbackBW = Number(db && db.params && db.params.bodyWeight) || 0;
    (replays || (GZ.replayAll ? GZ.replayAll(db) : [{ program: { id: '' }, rp: GZ.replay(db) }])).forEach(function (x) {
      var p = x.program || {};
      var snap = p.snap || {};
      var pDays = (x.active ? (db && db.days) : (snap.days || (db && db.days))) || [];
      var pParams = (x.active ? (db && db.params) : (snap.params || (db && db.params))) || {};
      var dayIds = pDays.map(function (d) { return d.id; }).filter(Boolean);
      var weeksPerCycle = Math.max(1, Number(pParams.weeksPerCycle) || (p.progression === 'gzclp' ? 8 : 4));
      validSessions(x.rp, { db: db, bodyWeight: fallbackBW, dayIds: dayIds, weeksPerCycle: weeksPerCycle }).forEach(function (f) {
        f.programId = p.id || '';
        f.createdAt = 0;
        out.push(f);
      });
    });
    var ca = {}; (db.records || []).forEach(function (r) { ca[r.id] = r.createdAt || 0; });
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (ca[a.id] || 0) - (ca[b.id] || 0); });
    out.forEach(function (f, i) {
      f.order = i;
      f.createdAt = ca[f.id] || 0;
    });
    return out;
  }
  /** 徽章墙与卡片用的完整状态（终身、跨计划） */
  function badgeState(db, replays) { return badgeStateFrom(db, allFacts(db, replays)); }
  function badgeBrief(state, id) { var d = state.byId[id]; return { id: id, title: d.title, e: d.e, desc: d.desc, group: d.group }; }
  /**
   * key：训练记录 id（推荐）；兼容旧调用传日期——取那天最后一次训练。
   * 不传：今天有训练取今天最后一次，否则取最近一次。
   */
  function build(db, key, opts) {
    opts = opts || {};
    var rp = GZ.replay(db), list = sessionList(db, rp), pick = null;
    if (key) pick = list.filter(function (x) { return x.id === key; })[0] || list.filter(function (x) { return x.date === key; })[0] || null;
    if (!pick) pick = list[0] || null;
    if (!pick) return null;
    var selected = pick.date;
    var sessions = rp.sessions.filter(function (s) { return s.rec.id === pick.id; });
    var rows = [], volume = 0, reps = 0, sets = 0, adds = 0, estimated = false, bw = null, included = [];
    sessions.forEach(function (s) {
      if (Number(s.rec.bw) > 0) bw = Number(s.rec.bw);
      s.items.forEach(function (it) {
        var e = (s.rec.entries || {})[it.slotId];
        if (!hasEntry(e, s.rec.deload) || it.judgment === '跳过') return;
        if (included.indexOf(s.rec.id) < 0) included.push(s.rec.id);
        var nsets = it.deload ? it.dSets : it.sets, nreps;
        if (it.inputMode === 'cardio') { nreps = 0; }
        else if (it.deload) { nreps = nsets * it.reps; estimated = true; }
        else if (it.workReps != null && !isNaN(Number(it.workReps))) { nreps = Number(it.workReps); }
        else if (!it.inputMode && it.role === 'assist') {
          nreps = it.actualReps;
          if (e.v !== '完成' && it.actualReps == null) nreps = 0;
        }
        else nreps = (nsets - 1) * it.reps + Number(it.input || 0);
        nreps = Math.max(0, Number(nreps) || 0);
        var equip = GZ.equipOf(it.name, it.equip), w = it.deload ? it.dWeight : it.weight;
        var isCardio = it.inputMode === 'cardio' || equip === '有氧';
        var load = isCardio ? (it.input + ' 分钟') : equip === '自重' ? '自重' : GZ.fmtW(w) + ' ' + GZ.unitOf(equip);
        var result = it.deload ? '减载完成'
          : isCardio ? (it.input + ' 分钟')
          : it.inputMode === 'sets' ? ('各组 ' + it.input)
          : it.inputMode === 'fixed' ? '完成'
          : (it.role === 'assist' && !it.inputMode) ? (e.v === '完成' ? '完成' : (it.actualReps == null ? '未完成 · 未记次数' : '实际 ' + it.actualReps + ' 次'))
          : '末组 ' + it.input + ' 次';
        if (it.judgment === '加重') adds++;
        var recordedVolume = Number(it.volume) || 0;
        volume += recordedVolume; reps += nreps; sets += isCardio ? 0 : nsets;
        var delta = 0;
        if (!it.deload && !isCardio && it.nextWeight != null && w !== '' && w != null && !isNaN(Number(it.nextWeight)) && !isNaN(Number(w))) {
          delta = Math.round((Number(it.nextWeight) - Number(w)) * 100) / 100;
        }
        var bd = extractRowBreakdown(it, e, equip, w, nsets, nreps, recordedVolume, isCardio, bw);
        var rk = isCardio ? 'cardio' : (it.role || 'accessory');
        rows.push({ day: s.rec.day, role: rk, badge: it.badge || (GZ.ROLE_NAME && GZ.ROLE_NAME[rk]) || rk, name: it.name, equip: equip, isCardio: isCardio,
          load: load, stage: it.stage, result: result, added: it.judgment === '加重',
          reps: nreps, sets: isCardio ? 0 : nsets, judgment: it.judgment, volume: recordedVolume, delta: delta, mark: progMark(it.judgment, delta),
          work: isCardio ? load : (load + (it.stage ? ' × ' + it.stage : '')),
          setReps: bd.setReps, setVols: bd.setVols, setSummary: bd.setSummary, metaLine: bd.metaLine, shortMeta: bd.shortMeta });
      });
    });
    if (!rows.length) return null;
    var p = profile(db.params.shareProfile);
    var summary = '记录了 ' + rows.length + ' 项动作、' + Math.round(reps) + ' 次训练动作。' +
      (sessions.some(function(x){return x.rec.deload;}) ? '减载也是计划的一部分。认真练习，也认真恢复。' : adds > 0 ? adds + ' 个动作达到加重条件。把进步留在记录里，把恢复留给接下来的自己。' : '加重不是每次训练的唯一答案。保持节奏，每次认真练习都算数。');
    // 历史累计（到本次为止）与「上一次同训练日」容量：只读已有记录，不改数据
    var facts = validSessions(rp), me = facts.filter(function (f) { return f.id === pick.id; })[0];
    var totalVolume = 0, prevVolume = 0;
    facts.forEach(function (f) {
      if (f.order <= me.order) totalVolume += f.volume;
      if (f.order < me.order && f.day === pick.day && f.volume > 0) prevVolume = f.volume;
    });
    var life = allFacts(db);
    var state = badgeStateFrom(db, life), cands = state.bySession[pick.id] || [];
    // 卡片只展示一枚：用户手选优先（可取消为 0 枚）；否则按「训练 id + 换一个次数」稳定随机
    var chosen = [];
    if (Array.isArray(opts.badgePick)) chosen = opts.badgePick.filter(function (id) { return cands.indexOf(id) >= 0; }).slice(0, 1);
    else if (cands.length) chosen = [Badges.pickOne(cands, pick.id, opts.badgeVariant)];
    var fn = chooseFun(selected + pick.id, opts, { volume: volume, reps: reps, sets: sets, rows: rows, adds: adds,
      day: pick.day, seq: pick.seq, totalVolume: totalVolume, prevVolume: prevVolume });
    var fun = fn.text;
    var weekText = GZ.weekText(pick.week, db.params);
    return { recordId: pick.id, day: pick.day, dayName: pick.dayName, week: pick.week, weekText: weekText, seq: pick.seq, label: pick.label,
      date: selected, shortDate: shortDate(selected), isToday: selected === GZ.today(), profile: p, name: p.name || '训练者', hasName: !!p.name,
      copy: summary, volume: Math.round(volume * 100) / 100, volumeText: (volume / 1000).toFixed(2),
      reps: Math.round(reps), sets: sets, adds: adds, estimated: estimated, rows: rows,
      sessions: 1, days: pick.day + ' ' + pick.dayName, trainingDays: pick.seq, weight: p.showWeight && bw !== null ? bw : null,
      fun: fun, honestFun: honestVolumeFun(volume), funEmoji: fn.e, funTag: fn.tag, funBasis: fn.basis, funIndex: fn.index, funTotal: fn.total,
      badges: chosen.map(function (id) { return badgeBrief(state, id); }), badgeCands: cands.map(function (id) { return badgeBrief(state, id); }),
      badgeEarned: state.earnedCount, badgeAll: state.total,
      caption: (p.name || '训练者') + (p.handle ? ' ' + p.handle : '') + ' · ' + selected + ' · ' + pick.day + ' ' + pick.dayName + ' · 第 ' + pick.seq + ' 次训练\n' +
        rows.length + ' 项动作 / ' + (estimated ? '估算 ' : '') + Math.round(reps) + ' 次 / ' + (estimated ? '估算' : '累计') + '容量 ' + Math.round(volume) + ' kg\n' +
        (chosen.length ? '里程碑：' + chosen.map(function (id) { return state.byId[id].title; }).join('、') + '\n' : '') +
        fn.e + ' ' + fun + '\n' + '训练小结：' + summary + '\n#训练打卡 #认真练习' };
  }
  /** 一次训练的计入容量（自重不计 kg，与卡片口径一致） */
  function sessionVolume(s) {
    var v = 0;
    s.items.forEach(function (it) {
      var e = (s.rec.entries || {})[it.slotId];
      if (!hasEntry(e, s.rec.deload) || it.judgment === '跳过') return;
      v += Number(it.volume) || 0;
    });
    return v;
  }

  function font(ctx, size, weight) { ctx.font = (weight || 400) + ' ' + size + 'px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; }
  function rounded(ctx, x, y, w, h, r, fill) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
  function text(ctx, value, x, y, size, color, weight) { font(ctx, size, weight); ctx.fillStyle = color; ctx.fillText(String(value), x, y); }
  function fit(ctx, value, width, size, min) { for (var n = size; n > min; n -= 2) { font(ctx,n,600); if (ctx.measureText(value).width <= width) return n; } return min; }
  function wrap(ctx, str, width) {
    var out = [], line = '';
    var NOHEAD = /[。，、！？；：”’）》」』…,.!?;:)]/;
    Array.from(str).forEach(function (c) {
      if (c === '\n') { out.push(line); line = ''; }
      else if (ctx.measureText(line+c).width > width && line) {
        // 避头点：标点不能单独起行，把上一个字带到下一行
        if (NOHEAD.test(c) && line.length > 1) { var arr = Array.from(line), last = arr.pop(); out.push(arr.join('')); line = last + c; }
        else { out.push(line); line = c; }
      } else line += c;
    });
    if (line) out.push(line); return out;
  }
  function loadImage(src) { return new Promise(function (resolve) { if (!src || typeof Image === 'undefined') return resolve(null); var i = new Image(); i.onload = function () { resolve(i); }; i.onerror = function () { resolve(null); }; i.src = src; }); }
  // 日 / 周 / 月海报共用 Apple Health 圆角卡片。输出 PNG 与预览同源，高度随内容增长。
  function secLabel(ctx, y, txt, muted) {
    rounded(ctx, 64, y + 4, 6, 30, 3, '#E06A3C');
    text(ctx, txt, 84, y, 26, muted, 650);
  }
  function ellipsis(ctx, str, width) {
    str = String(str || '');
    if (ctx.measureText(str).width <= width) return str;
    var s = str;
    while (s && ctx.measureText(s + '…').width > width) s = Array.from(s).slice(0, -1).join('');
    return (s || '') + '…';
  }
  function roundPath(ctx, x, y, w, h, r) {
    var rr = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function fillRound(ctx, x, y, w, h, r, color) {
    roundPath(ctx, x, y, w, h, r);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function palette(theme) {
    var warm = theme === 'warm';
    return {
      warm: warm,
      bg: '#F8F8F8',
      ink: '#141414',
      muted: '#6B7280',
      faint: '#9CA3AF',
      card: '#FFFFFF',
      line: '#E8E8EE',
      shadow: 'rgba(20,20,20,0.06)',
      accent: warm ? '#E06A3C' : '#2D8A5B',
      chip: warm ? '#FCEEE7' : '#E3F4EB',
      chipInk: warm ? '#B84A20' : '#2D8A5B',
      soft: '#F3F3F4',
      down: '#B84A20',
      role: (GZ && GZ.ROLE_COLORS) || { main: '#2D8A5B', assist: '#8CCFA9', accessory: '#CBD0D8', cardio: '#3B6E9C' }
    };
  }
  var PW = 1080, PX = 56, PGAP = 20, PIN = 1080 - 112, PR = 28;
  function bentoCard(ctx, pal, x, y, w, h, r) {
    ctx.save();
    ctx.shadowColor = pal.shadow;
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.shadowOffsetX = 0;
    roundPath(ctx, x, y, w, h, r || PR);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.restore();
    roundPath(ctx, x, y, w, h, r || PR);
    ctx.lineWidth = 2;
    ctx.strokeStyle = pal.line;
    ctx.stroke();
  }
  function cardHead(ctx, pal, x, y, w, icon, title, trail) {
    font(ctx, 28, 650);
    text(ctx, ellipsis(ctx, (icon ? icon + '  ' : '') + title, trail ? w - 180 : w), x, y, 28, pal.muted, 650);
    if (trail) {
      ctx.textAlign = 'right';
      text(ctx, trail, x + w, y + 2, 24, pal.faint, 600);
      ctx.textAlign = 'left';
    }
    return 48;
  }
  function heroNum(ctx, pal, x, y, value, unit) {
    var size = 84;
    font(ctx, size, 700);
    while (size > 52 && ctx.measureText(String(value)).width > 300) { size -= 4; font(ctx, size, 700); }
    text(ctx, value, x, y, size, pal.ink, 700);
    var nw = ctx.measureText(String(value)).width;
    text(ctx, unit || '', x + nw + 12, y + Math.round(size * 0.46), 30, pal.muted, 600);
    return size + 16;
  }
  function chip(ctx, pal, x, y, label, tone) {
    if (!label) return { w: 0, h: 0 };
    font(ctx, 26, 650);
    var tw = ctx.measureText(String(label)).width, w = Math.ceil(tw) + 36, h = 46;
    fillRound(ctx, x, y, w, h, 23, tone === 'down' ? '#FCEEE7' : pal.chip);
    text(ctx, label, x + 18, y + 10, 26, tone === 'down' ? pal.down : pal.chipInk, 650);
    return { w: w, h: h };
  }
  function paintMini(ctx, pal, x, y, w, h, spec) {
    bentoCard(ctx, pal, x, y, w, h, PR);
    var ix = x + 32, iy = y + 28, iw = w - 64;
    cardHead(ctx, pal, ix, iy, iw, spec.icon, spec.title, spec.trail || '');
    iy += 58;
    heroNum(ctx, pal, ix, iy, spec.value, spec.unit || '');
    iy += 108;
    if (spec.chip) chip(ctx, pal, ix, iy, spec.chip, spec.tone || 'up');
    if (spec.paint) spec.paint(ctx, pal, ix, iy + (spec.chip ? 62 : 8), iw);
  }
  function paintSection(ctx, pal, y, spec) {
    var inner = spec.inner || 0;
    var h = 28 + 56 + inner + 28;
    bentoCard(ctx, pal, PX, y, PIN, h, PR);
    cardHead(ctx, pal, PX + 32, y + 28, PIN - 64, spec.icon, spec.title, spec.trail || '');
    if (spec.paint) spec.paint(ctx, pal, PX + 32, y + 28 + 52, PIN - 64);
    return y + h;
  }
  function paintIdentity(ctx, pal, y, avatar, spec) {
    var AV = 112, ax = PX;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ax + AV / 2, y + AV / 2, AV / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = pal.chip;
    ctx.fillRect(ax, y, AV, AV);
    if (avatar) {
      var side = Math.min(avatar.width, avatar.height);
      ctx.drawImage(avatar, (avatar.width - side) / 2, (avatar.height - side) / 2, side, side, ax, y, AV, AV);
    } else {
      font(ctx, 52, 700);
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'center';
      ctx.fillText(Array.from(spec.name || '我')[0] || '我', ax + AV / 2, y + AV / 2 - 30);
      ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ax + AV / 2, y + AV / 2, AV / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
    var tx = ax + AV + 28;
    font(ctx, 44, 700);
    text(ctx, ellipsis(ctx, spec.name, PIN - AV - 40), tx, y + 10, 44, pal.ink, 700);
    if (spec.sub) text(ctx, ellipsis(ctx, spec.sub, PIN - AV - 40), tx, y + 64, 26, pal.muted, 500);
    y += AV + 32;
    font(ctx, 46, 750);
    var titleW = spec.tag ? PIN - 280 : PIN;
    text(ctx, ellipsis(ctx, spec.title, titleW), PX, y, 46, pal.ink, 750);
    if (spec.tag) {
      font(ctx, 26, 650);
      var tw = Math.ceil(ctx.measureText(spec.tag).width) + 36;
      fillRound(ctx, PW - PX - tw, y + 6, tw, 44, 22, pal.card);
      ctx.lineWidth = 2; ctx.strokeStyle = pal.line; roundPath(ctx, PW - PX - tw, y + 6, tw, 44, 22); ctx.stroke();
      text(ctx, spec.tag, PW - PX - tw + 18, y + 16, 26, pal.muted, 650);
    }
    return y + 46 + 28;
  }
  function paintBackdrop(ctx, pal, height) {
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, PW, height || 6400);
  }
  function roleColor(pal, role) { return (pal.role && pal.role[role]) || pal.accent; }
  function paintFun(ctx, pal, y, spec) {
    var width = PIN - 64;
    var raw = (spec.emoji ? spec.emoji + '  ' : '') + (spec.text || '');
    var fs = 42, lines;
    do { font(ctx, fs, 700); lines = wrap(ctx, raw, width); if (lines.length <= 3) break; fs -= 2; } while (fs > 30);
    font(ctx, 24, 400);
    var basis = spec.basis ? wrap(ctx, spec.basis, width).slice(0, 2) : [];
    var inner = 8 + lines.length * (fs + 14) + (basis.length ? 10 + basis.length * 34 : 0);
    return paintSection(ctx, pal, y, {
      icon: spec.icon || '⚡', title: spec.title, trail: spec.trail || '', inner: inner,
      paint: function (c, p, x, yy) {
        lines.forEach(function (l, i) { text(c, l, x, yy + i * (fs + 14), fs, p.ink, 700); });
        var by = yy + lines.length * (fs + 14) + 10;
        basis.forEach(function (l, i) { text(c, l, x, by + i * 34, 24, p.muted, 400); });
      }
    });
  }
  function paintBadges(ctx, pal, y, spec) {
    var items = (spec.items || []).slice(0, spec.limit || 8);
    if (!items.length) return y;
    var max = PIN - 64, rowH = 64, gap = 14;
    font(ctx, 26, 650);
    var rows = 1, cx = 0;
    var placed = items.map(function (b) {
      var label = (b.e ? b.e + ' ' : '') + b.title;
      var bw = Math.ceil(ctx.measureText(label).width) + 48;
      if (cx > 0 && cx + bw > max) { cx = 0; rows += 1; }
      var slot = { label: label, x: cx, row: rows - 1, w: Math.min(bw, max) };
      cx += slot.w + gap;
      return slot;
    });
    var inner = rows * rowH + (rows - 1) * 12;
    return paintSection(ctx, pal, y, {
      icon: '🏅', title: spec.title, trail: spec.trail || '', inner: inner,
      paint: function (c, p, x, yy) {
        placed.forEach(function (slot) {
          var py = yy + slot.row * (rowH + 12);
          fillRound(c, x + slot.x, py, slot.w, rowH, 32, p.chip);
          font(c, 26, 650);
          text(c, ellipsis(c, slot.label, slot.w - 36), x + slot.x + 22, py + 18, 26, p.ink, 650);
        });
      }
    });
  }
  function openPoster(canvas, theme) {
    var ctx = canvas.getContext('2d');
    var pal = palette(theme);
    canvas.width = PW;
    canvas.height = 6400;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    paintBackdrop(ctx, pal, 6400);
    return { ctx: ctx, pal: pal };
  }
  function closePoster(canvas, ctx, pal, height) {
    canvas.width = PW;
    canvas.height = Math.max(480, Math.ceil(height));
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    paintBackdrop(ctx, pal, canvas.height);
    return canvas.height;
  }
  var Poster = {
    PW: PW, PX: PX, PGAP: PGAP, PIN: PIN, PR: PR,
    palette: palette, bentoCard: bentoCard, cardHead: cardHead, heroNum: heroNum, chip: chip,
    paintMini: paintMini, paintSection: paintSection, paintIdentity: paintIdentity, paintFun: paintFun,
    paintBadges: paintBadges, openPoster: openPoster, closePoster: closePoster, fillRound: fillRound,
    ellipsis: ellipsis, roleColor: roleColor, volHero: volHero, progMark: progMark, trimNum: trimNum, cnDate: cnDate,
    roundPath: roundPath
  };

  // ===== 分享卡 v2：1080×1440（3:4）· 题眼巨数 / 容量色块 / 组次谱面 =====
  var V2_TOKENS = {
    W: 1080,
    H: 1440,
    PAD: 72,
    INW: 1080 - 144,
    paper: '#F8F8F8',
    ink: '#141414',
    mint: '#5BB887',
    mintMid: '#8CCFA9',
    mintSoft: '#E3F4EB',
    mintBorder: '#CBE5D6',
    rust: '#E06A3C',
    muted: '#6B7280',
    hairline: '#E8E8EE',
    selected: '#F3F3F4'
  };
  function v2Font(ctx, size, weight) {
    ctx.font = (weight || 400) + ' ' + size + 'px Inter, "Noto Sans SC", "PingFang SC", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
  }
  function v2Text(ctx, str, x, y, size, color, weight) {
    v2Font(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.fillText(String(str), x, y);
  }
  function v2Num(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('en-US');
  }
  function v2Hairline(ctx, x, y, w, h) {
    ctx.fillStyle = V2_TOKENS.hairline;
    ctx.fillRect(x, y, w, h || 1.5);
  }
  function v2DrawHeader(ctx, spec) {
    var T = V2_TOKENS;
    var hasBrand = !!(spec.brand && String(spec.brand).trim());
    if (hasBrand) {
      v2Text(ctx, spec.brand, T.PAD, 72, 28, T.ink, 700);
    }
    if (spec.isSample) {
      v2Font(ctx, 20, 500);
      var sw = Math.ceil(ctx.measureText('示例').width) + 28;
      fillRound(ctx, T.W - T.PAD - sw, 72, sw, 36, 10, T.selected);
      ctx.textAlign = 'center';
      v2Text(ctx, '示例', T.W - T.PAD - sw / 2, 80, 20, T.muted, 500);
      ctx.textAlign = 'left';
    }
    if (spec.meta) {
      v2Font(ctx, 24, 400);
      v2Text(ctx, ellipsis(ctx, spec.meta, T.INW), T.PAD, hasBrand ? 114 : 80, 24, T.muted, 400);
    }
    v2Font(ctx, 48, 700);
    v2Text(ctx, ellipsis(ctx, spec.title || '', T.INW), T.PAD, hasBrand ? 180 : 136, 48, T.ink, 700);
  }
  function v2DrawFooter(ctx, funLine, withDivider) {
    var T = V2_TOKENS;
    if (withDivider) v2Hairline(ctx, T.PAD, 1280, T.INW, 1.5);
    var textY = withDivider ? 1316 : 1348;
    v2Font(ctx, 25, 400);
    var lines = wrap(ctx, funLine || '', T.INW).slice(0, 2);
    lines.forEach(function (line, i) {
      v2Text(ctx, line, T.PAD, textY + i * 38, 25, T.muted, 400);
    });
  }
  function v2DrawRustTag(ctx, x, y, size, onMint) {
    var T = V2_TOKENS;
    v2Font(ctx, size, 700);
    var tw = Math.ceil(ctx.measureText('加重').width);
    if (onMint) {
      var ph = size + 12, pw = tw + 18;
      fillRound(ctx, x, y - 5, pw, ph, 8, T.paper);
      v2Text(ctx, '加重', x + 9, y + 1, size, T.rust, 700);
      return pw;
    }
    v2Text(ctx, '加重', x, y, size, T.rust, 700);
    return tw;
  }
  function v2DrawSubWithAdds(ctx, baseText, adds, x, y, size, maxW) {
    var T = V2_TOKENS;
    v2Font(ctx, size, 400);
    if (!(adds > 0)) {
      v2Text(ctx, ellipsis(ctx, baseText || '', maxW), x, y, size, T.muted, 400);
      return;
    }
    var tailNum = ' ' + adds + ' 项';
    v2Font(ctx, size, 700);
    var rustW = ctx.measureText('加重').width;
    v2Font(ctx, size, 400);
    var sepW = ctx.measureText(' · ').width;
    var tailW = ctx.measureText(tailNum).width;
    var baseTrim = ellipsis(ctx, baseText || '', Math.max(80, maxW - sepW - rustW - tailW));
    var cx = x;
    v2Text(ctx, baseTrim, cx, y, size, T.muted, 400);
    cx += ctx.measureText(baseTrim).width;
    v2Text(ctx, ' · ', cx, y, size, T.muted, 400);
    cx += sepW;
    v2Text(ctx, '加重', cx, y, size, T.rust, 700);
    cx += rustW;
    v2Text(ctx, tailNum, cx, y, size, T.muted, 400);
  }
  function v2PrepareRows(rows, maxCount) {
    var list = (rows || []).slice();
    if (list.length <= maxCount) return list;
    var kept = list.slice(0, maxCount - 1);
    var rest = list.slice(maxCount - 1);
    var restVol = 0, restAdded = false, restBars = [];
    rest.forEach(function (r) {
      restVol += Number(r.volume) || 0;
      if (r.added) restAdded = true;
      if (Array.isArray(r.bars)) restBars = restBars.concat(r.bars);
      else restBars.push(Number(r.volume) || 0);
    });
    kept.push({
      name: '其余 ' + rest.length + ' 项',
      shortName: '其余 ' + rest.length + ' 项',
      metaLine: rest.map(function (r) { return r.name; }).join('、'),
      shortMeta: rest.length + ' 项合计',
      volume: Math.round(restVol * 100) / 100,
      added: restAdded,
      bars: restBars
    });
    return kept;
  }
  function v2DrawMonolith(ctx, spec) {
    var T = V2_TOKENS;
    v2DrawHeader(ctx, spec);
    v2Text(ctx, spec.heroLabel || '本次容量', T.PAD, 280, 24, T.muted, 600);
    var valStr = v2Num(spec.totalVolume);
    var heroSize = 166;
    v2Font(ctx, heroSize, 700);
    while (heroSize > 96 && ctx.measureText(valStr).width > T.INW - 110) {
      heroSize -= 8;
      v2Font(ctx, heroSize, 700);
    }
    v2Text(ctx, valStr, T.PAD - 4, 322, heroSize, T.ink, 700);
    var nw = ctx.measureText(valStr).width;
    v2Text(ctx, 'kg', T.PAD - 4 + nw + 16, 322 + Math.round(heroSize * 0.64), 44, T.muted, 700);
    v2DrawSubWithAdds(ctx, spec.monolithSub || '', spec.adds || 0, T.PAD, 506, 25, T.INW);
    v2Hairline(ctx, T.PAD, 562, T.INW, 1.5);
    v2Text(ctx, spec.monolithSection || '各动作容量', T.PAD, 590, 22, T.muted, 600);

    var rows = v2PrepareRows(spec.rows, 8);
    var totalVol = Number(spec.totalVolume) || 0;
    var startY = 636, availH = 610;
    var n = rows.length || 1;
    var pitch = Math.min(118, Math.floor(availH / n));
    var compact = pitch < 96;
    var nameSz = compact ? 27 : 33;
    var metaSz = compact ? 20 : 23;
    var volSz = compact ? 30 : 36;
    var unitSz = compact ? 19 : 22;

    rows.forEach(function (r, idx) {
      var ry = startY + idx * pitch;
      var volStr = v2Num(r.volume);
      v2Font(ctx, unitSz, 500);
      var uw = ctx.measureText(' kg').width;
      v2Font(ctx, volSz, 700);
      var vw = ctx.measureText(volStr).width;
      var rightReserved = vw + uw + 28;
      var addReserved = r.added ? 64 : 0;
      var maxNameW = Math.max(160, T.INW - rightReserved - addReserved);

      v2Font(ctx, nameSz, 700);
      var dispName = ellipsis(ctx, r.name || '', maxNameW);
      v2Text(ctx, dispName, T.PAD, ry, nameSz, T.ink, 700);
      if (r.added) {
        var dnw = ctx.measureText(dispName).width;
        v2DrawRustTag(ctx, T.PAD + dnw + 14, ry + Math.round((nameSz - 20) / 2), 20, false);
      }

      var metaY = ry + nameSz + (compact ? 7 : 11);
      v2Font(ctx, metaSz, 400);
      v2Text(ctx, ellipsis(ctx, r.metaLine || '', T.INW - rightReserved), T.PAD, metaY, metaSz, T.muted, 400);

      ctx.textAlign = 'right';
      v2Text(ctx, 'kg', T.W - T.PAD, ry + (compact ? 18 : 26), unitSz, T.muted, 500);
      v2Text(ctx, volStr, T.W - T.PAD - uw - 2, ry + (compact ? 8 : 14), volSz, T.ink, 700);
      ctx.textAlign = 'left';

      var barY = metaY + metaSz + (compact ? 12 : 16);
      fillRound(ctx, T.PAD, barY, T.INW, 5, 2.5, T.hairline);
      var ratio = totalVol > 0 ? Math.max(0, Math.min(1, (Number(r.volume) || 0) / totalVol)) : 0;
      if (ratio > 0) {
        fillRound(ctx, T.PAD, barY, Math.max(10, Math.round(T.INW * ratio)), 5, 2.5, T.mint);
      }
    });

    v2DrawFooter(ctx, spec.funLine, true);
  }
  function v2DrawMosaic(ctx, spec) {
    var T = V2_TOKENS;
    v2DrawHeader(ctx, spec);
    var valStr = v2Num(spec.totalVolume);
    var heroSize = 104;
    v2Font(ctx, heroSize, 700);
    while (heroSize > 70 && ctx.measureText(valStr).width > T.INW - 220) {
      heroSize -= 6;
      v2Font(ctx, heroSize, 700);
    }
    v2Text(ctx, valStr, T.PAD - 2, 266, heroSize, T.ink, 700);
    var nw = ctx.measureText(valStr).width;
    v2Text(ctx, spec.heroLabel || '本次容量', T.PAD + nw + 18, 286, 22, T.muted, 600);
    v2Text(ctx, 'kg', T.PAD + nw + 18, 320, 36, T.muted, 700);

    if (spec.adds > 0) {
      var tailNum = ' ' + spec.adds + ' 项';
      v2Font(ctx, 23, 400);
      var tailW = ctx.measureText(tailNum).width;
      v2Font(ctx, 23, 700);
      var rustW = ctx.measureText('加重').width;
      var rx = T.W - T.PAD - tailW - rustW;
      v2Text(ctx, '加重', rx, 326, 23, T.rust, 700);
      v2Text(ctx, tailNum, rx + rustW, 326, 23, T.muted, 400);
    }

    v2Font(ctx, 22, 400);
    v2Text(ctx, ellipsis(ctx, spec.mosaicCaption || '色块高度 = 该动作容量占比 · 课次顺序 · 非排行', T.INW), T.PAD, 424, 22, T.muted, 400);

    var rows = v2PrepareRows(spec.rows, 8);
    var totalVol = Number(spec.totalVolume) || 0;
    var maxVol = 0;
    rows.forEach(function (r) { if ((Number(r.volume) || 0) > maxVol) maxVol = Number(r.volume) || 0; });

    var stageY = 466, stageH = 838;
    var n = rows.length || 1;
    var gap = n > 6 ? 10 : 14;
    var usable = stageH - gap * Math.max(0, n - 1);
    var minH = Math.min(72, Math.floor(usable / n * 0.65));
    var heights = [];
    if (totalVol > 0) {
      var remain = Math.max(0, usable - minH * n);
      var used = 0;
      for (var i = 0; i < n; i++) {
        var share = (Number(rows[i].volume) || 0) / totalVol;
        var h = i === n - 1 ? Math.max(minH, usable - used) : Math.round(minH + remain * share);
        heights.push(h);
        used += h;
      }
    } else {
      var eqH = Math.floor(usable / n);
      for (var j = 0; j < n; j++) heights.push(eqH);
    }

    var cy = stageY;
    rows.forEach(function (r, idx) {
      var bh = heights[idx];
      var vol = Number(r.volume) || 0;
      var rel = maxVol > 0 ? vol / maxVol : 0;
      var pct = totalVol > 0 ? Math.round(vol / totalVol * 100) : 0;
      var fill = rel >= 0.85 ? T.mint : rel >= 0.48 ? T.mintMid : T.mintSoft;
      var onFullMint = rel >= 0.85;
      fillRound(ctx, T.PAD, cy, T.INW, bh, 20, fill);

      var tight = bh < 92;
      var nameSz = tight ? 25 : 33;
      var subSz = tight ? 19 : 22;
      var volSz = tight ? 28 : 36;
      var unitSz = tight ? 18 : 22;
      var subColor = onFullMint ? '#1F3A2B' : '#4B5563';

      var volStr = v2Num(vol);
      v2Font(ctx, unitSz, 500);
      var uw = ctx.measureText(' kg').width;
      v2Font(ctx, volSz, 700);
      var vw = ctx.measureText(volStr).width;
      var rightPad = 32, leftPad = 32;
      var rightReserved = vw + uw + rightPad + 24;
      var addReserved = r.added ? 80 : 0;
      var textBlockH = nameSz + (tight ? 6 : 10) + subSz;
      var ty = cy + Math.max(10, Math.round((bh - textBlockH) / 2));

      v2Font(ctx, nameSz, 700);
      var dispName = ellipsis(ctx, r.name || '', Math.max(140, T.INW - leftPad - rightReserved - addReserved));
      v2Text(ctx, dispName, T.PAD + leftPad, ty, nameSz, T.ink, 700);
      if (r.added) {
        var dnw = ctx.measureText(dispName).width;
        v2DrawRustTag(ctx, T.PAD + leftPad + dnw + 14, ty + Math.round((nameSz - 19) / 2), 19, rel >= 0.48);
      }

      var subStr = (r.metaLine ? r.metaLine + ' · ' : '') + pct + '%';
      v2Font(ctx, subSz, 400);
      v2Text(ctx, ellipsis(ctx, subStr, T.INW - leftPad - rightReserved), T.PAD + leftPad, ty + nameSz + (tight ? 6 : 10), subSz, subColor, 400);

      var vy = cy + Math.round((bh - volSz) / 2);
      ctx.textAlign = 'right';
      v2Text(ctx, 'kg', T.W - T.PAD - rightPad, vy + Math.round(volSz - unitSz - 2), unitSz, subColor, 500);
      v2Text(ctx, volStr, T.W - T.PAD - rightPad - uw - 2, vy, volSz, T.ink, 700);
      ctx.textAlign = 'left';

      cy += bh + gap;
    });

    v2DrawFooter(ctx, spec.funLine, false);
  }
  function v2DrawScore(ctx, spec) {
    var T = V2_TOKENS;
    v2DrawHeader(ctx, spec);
    v2Text(ctx, spec.heroLabel || '本次容量', T.PAD, 264, 24, T.muted, 600);
    var valStr = v2Num(spec.totalVolume);
    var heroSize = 128;
    v2Font(ctx, heroSize, 700);
    while (heroSize > 86 && ctx.measureText(valStr).width > T.INW - 110) {
      heroSize -= 6;
      v2Font(ctx, heroSize, 700);
    }
    v2Text(ctx, valStr, T.PAD - 3, 300, heroSize, T.ink, 700);
    var nw = ctx.measureText(valStr).width;
    v2Text(ctx, 'kg', T.PAD - 3 + nw + 16, 300 + Math.round(heroSize * 0.62), 40, T.muted, 700);
    v2DrawSubWithAdds(ctx, spec.scoreSub || '柱高 = 单组容量 · 同课共用刻度', spec.adds || 0, T.PAD, 444, 24, T.INW);

    var groups = v2PrepareRows(spec.rows, 7).map(function (r) {
      var bars = Array.isArray(r.bars) && r.bars.length ? r.bars.slice() : [Number(r.volume) || 0];
      return {
        name: r.shortName || r.name || '',
        fullName: r.name || '',
        shortMeta: r.shortMeta || r.metaLine || '',
        volume: Number(r.volume) || 0,
        added: !!r.added,
        bars: bars,
        barNames: r.barNames || null
      };
    });

    var maxBar = 0, maxOwner = '';
    groups.forEach(function (g) {
      g.bars.forEach(function (b, bi) {
        if (b > maxBar) {
          maxBar = b;
          maxOwner = (g.barNames && g.barNames[bi]) ? g.barNames[bi] : g.fullName;
        }
      });
    });

    var caption = spec.scoreCaption || (
      maxBar > 0
        ? '组次谱面 · 从左到右按课次 · 最高柱 = ' + v2Num(maxBar) + ' kg' + (maxOwner ? '（' + maxOwner + (spec.scoreBarUnit || '单组') + '）' : '')
        : '组次谱面 · 从左到右按课次'
    );
    v2Font(ctx, 22, 400);
    v2Text(ctx, ellipsis(ctx, caption, T.INW), T.PAD, 502, 22, T.muted, 400);

    var yTop = 556, yBase = 1024, maxBarH = yBase - yTop;
    v2Hairline(ctx, T.PAD, yBase, T.INW, 1.5);

    var G = groups.length || 1;
    var totalBars = groups.reduce(function (a, g) { return a + g.bars.length; }, 0) || 1;
    var barGap = totalBars <= 18 ? 8 : totalBars <= 28 ? 5 : 3;
    var groupGap = G <= 4 ? 44 : G <= 5 ? 36 : G <= 6 ? 24 : 16;
    var availBarW = T.INW - groupGap * Math.max(0, G - 1) - barGap * Math.max(0, totalBars - G);
    var barW = Math.max(8, Math.min(46, Math.floor(availBarW / totalBars)));

    // Compute per-group horizontal span ensuring label readability
    var minLabelSlot = Math.min(130, Math.floor((T.INW - groupGap * Math.max(0, G - 1)) / G));
    var clusterWidths = groups.map(function (g) {
      return g.bars.length * barW + Math.max(0, g.bars.length - 1) * barGap;
    });
    var slotWidths = clusterWidths.map(function (cw) { return Math.max(cw, minLabelSlot); });
    var totalSpan = slotWidths.reduce(function (a, b) { return a + b; }, 0) + groupGap * Math.max(0, G - 1);
    if (totalSpan > T.INW) {
      var scaleW = (T.INW - groupGap * Math.max(0, G - 1)) / slotWidths.reduce(function (a, b) { return a + b; }, 0);
      slotWidths = slotWidths.map(function (sw, idx) { return Math.max(clusterWidths[idx], Math.floor(sw * scaleW)); });
      totalSpan = slotWidths.reduce(function (a, b) { return a + b; }, 0) + groupGap * Math.max(0, G - 1);
    }
    var extraGap = G > 1 ? Math.min(28, Math.floor(Math.max(0, T.INW - totalSpan) / (G - 1))) : 0;
    var effGroupGap = groupGap + extraGap;

    var gx = T.PAD;
    groups.forEach(function (g, gi) {
      var slotW = slotWidths[gi];
      var labelW = Math.max(76, slotW + Math.floor(effGroupGap * 0.65));
      var bx = gx;
      g.bars.forEach(function (v) {
        var bh = (maxBar > 0 && v > 0) ? Math.max(14, Math.round((v / maxBar) * maxBarH)) : 8;
        var by = yBase - bh;
        var rel = maxBar > 0 ? v / maxBar : 0;
        var fill = rel >= 0.58 ? T.mint : rel >= 0.30 ? T.mintMid : T.mintSoft;
        var rad = Math.min(8, Math.floor(barW / 2));
        fillRound(ctx, bx, by, barW, bh, rad, fill);
        if (rel < 0.30) {
          roundPath(ctx, bx + 0.75, by + 0.75, barW - 1.5, bh - 1.5, Math.max(0, rad - 0.5));
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = T.mintBorder;
          ctx.stroke();
        }
        bx += barW + barGap;
      });

      var nameSz = G >= 6 ? 20 : 23;
      var metaSz = G >= 6 ? 16 : 18;
      var volSz = G >= 6 ? 21 : 24;
      v2Font(ctx, nameSz, 700);
      v2Text(ctx, ellipsis(ctx, g.name, labelW), gx, yBase + 22, nameSz, T.ink, 700);
      v2Font(ctx, metaSz, 400);
      v2Text(ctx, ellipsis(ctx, g.shortMeta, labelW), gx, yBase + 22 + nameSz + 10, metaSz, T.muted, 400);
      v2Text(ctx, v2Num(g.volume), gx, yBase + 22 + nameSz + 10 + metaSz + 10, volSz, T.ink, 700);

      gx += slotW + effGroupGap;
    });

    if (spec.scoreNote) {
      fillRound(ctx, T.PAD, 1170, T.INW, 68, 16, T.selected);
      v2Font(ctx, 22, 400);
      v2Text(ctx, ellipsis(ctx, spec.scoreNote, T.INW - 48), T.PAD + 24, 1192, 22, T.muted, 400);
    }

    v2DrawFooter(ctx, spec.funLine, true);
  }
  function drawCardV2(canvas, spec, style) {
    var mode = normStyle(style);
    canvas.width = V2_TOKENS.W;
    canvas.height = V2_TOKENS.H;
    var ctx = canvas.getContext('2d');
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = V2_TOKENS.paper;
    ctx.fillRect(0, 0, V2_TOKENS.W, V2_TOKENS.H);
    if (mode === 'mosaic') v2DrawMosaic(ctx, spec);
    else if (mode === 'score') v2DrawScore(ctx, spec);
    else v2DrawMonolith(ctx, spec);
    return canvas;
  }
  var V2 = {
    TOKENS: V2_TOKENS,
    STYLES: STYLES,
    DEFAULT_STYLE: DEFAULT_STYLE,
    normStyle: normStyle,
    shortDate: shortDate,
    honestVolumeFun: honestVolumeFun,
    drawCard: drawCardV2
  };

  function buildDayScoreNote(rows) {
    var liftRow = null, liftLastReps = 0;
    var minRow = null, minAvg = Infinity, maxRow = null, maxPeak = 0;
    (rows || []).forEach(function (r) {
      var bars = r.setVols || [];
      if (!bars.length) return;
      var peak = Math.max.apply(null, bars);
      if (peak > maxPeak) { maxPeak = peak; maxRow = r; }
      var pos = bars.filter(function (v) { return v > 0; });
      if (pos.length) {
        var avg = pos.reduce(function (a, b) { return a + b; }, 0) / pos.length;
        if (avg < minAvg) { minAvg = avg; minRow = r; }
      }
      if (!liftRow && bars.length >= 2 && bars[bars.length - 1] > bars[0] && r.setReps && r.setReps.length === bars.length) {
        liftRow = r;
        liftLastReps = r.setReps[r.setReps.length - 1];
      }
    });
    if (liftRow && minRow && minRow !== liftRow) {
      return liftRow.name + '末组 ' + liftLastReps + ' 次把柱拉高；' + minRow.name + '柱矮是单组容量小，不是没做完。';
    }
    if (minRow && maxRow && minRow !== maxRow) {
      return minRow.name + '柱矮是单组容量小，不是没做完；最高单组来自' + maxRow.name + '。';
    }
    return '柱高按单组容量等比绘制，矮柱只代表单组容量较小，不是没做完。';
  }

  async function draw(canvas, data, style) {
    var metaParts = [data.hasName ? data.name : '', data.shortDate || shortDate(data.date), data.weekText, data.day].filter(Boolean);
    var rows = (data.rows || []).map(function (r) {
      return {
        name: r.name,
        shortName: r.name,
        metaLine: r.metaLine || r.work || r.load || '',
        shortMeta: r.shortMeta || r.metaLine || '',
        volume: Number(r.volume) || 0,
        added: !!r.added || r.judgment === '加重',
        bars: Array.isArray(r.setVols) && r.setVols.length ? r.setVols : [Number(r.volume) || 0]
      };
    });
    var spec = {
      brand: '',
      meta: metaParts.join(' · '),
      title: data.day + (data.dayName ? ' · ' + data.dayName : ''),
      heroLabel: '本次容量',
      totalVolume: Number(data.volume) || 0,
      adds: Number(data.adds) || 0,
      monolithSub: (data.rows ? data.rows.length : 0) + ' 项动作 · 重量 × 组 × 次之和',
      monolithSection: '各动作容量',
      mosaicCaption: '色块高度 = 该动作容量占比 · 课次顺序 · 非排行',
      scoreSub: '柱高 = 单组容量 · 同课共用刻度',
      scoreBarUnit: '单组',
      scoreNote: buildDayScoreNote(data.rows),
      rows: rows,
      funLine: data.honestFun || honestVolumeFun(data.volume),
      isSample: !!data.isSample
    };
    return drawCardV2(canvas, spec, style);
  }
  return { PROFILE: PROFILE, profile: profile, dates: dates, sessionList: sessionList, build: build, draw: draw, chooseFun: chooseFun, funPool: funPool, THINGS: THINGS, badgeState: badgeState, validSessions: validSessions, allFacts: allFacts, sessionVolume: sessionVolume, progMark: progMark, volHero: volHero,
    STYLES: STYLES, DEFAULT_STYLE: DEFAULT_STYLE, normStyle: normStyle, shortDate: shortDate, honestVolumeFun: honestVolumeFun, V2: V2,
    H: { font: font, rounded: rounded, text: text, fit: fit, wrap: wrap, loadImage: loadImage, secLabel: secLabel, compare: compare, num: num, hashSeed: hashSeed, shuffled: shuffled, hasEntry: hasEntry, Poster: Poster, volHero: volHero, progMark: progMark, cnDate: cnDate, trimNum: trimNum } };
});
