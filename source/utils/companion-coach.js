/**
 * 训练伙伴教练文案与防重复选词层（Web / 小程序通用纯逻辑）。
 * 只消费引擎、recap、badges 既有计算结果，不另算进阶规则，不写训练记录。
 * 绝不出现 T1/T2/T3 硬编码，兼容杠铃 / 哑铃 / 负重 / 自重 / 有氧与全部计划模板。
 */
(function (root, factory) {
  var home = (typeof module === 'object' && module.exports) ? require('./home-copy.js') : (root && root.HomeCopy);
  var api = factory(home);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CompanionCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Home) {
  'use strict';

  var STORAGE_KEY = 'training_companion_coach_v1';
  var MAX_RECENT = 5;

  function shortLift(name) {
    if (Home && Home.shortLift) return Home.shortLift(name);
    var n = String(name || '').trim();
    return n.replace(/^(杠铃|哑铃|壶铃|史密斯|绳索|器械)/, '') || n || '这个动作';
  }

  function dayFocus(name) {
    if (Home && Home.dayFocus) return Home.dayFocus(name);
    var n = String(name || '').trim();
    return n ? n.replace(/[·•].*$/, '').replace(/(主导|优先)$/, '').trim() || n : '今天';
  }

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
    if (!it || it.isBW || it.isCardio) return '';
    var w = String(it.weightText || '').trim();
    if (!w || w === '自重') return '';
    var q = Home && Home.weightQualifier ? Home.weightQualifier(it) : (it.equip === '哑铃' ? '单只' : it.equip === '负重' ? '外加' : '');
    if (q) return ' ' + q + ' ' + w + ' kg';
    return ' ' + w + ' kg';
  }

  function hashStr(str) {
    var h = 2166136261;
    var s = String(str || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function fill(tpl, vars) {
    return String(tpl || '').replace(/\{(\w+)\}/g, function (_, k) {
      return vars && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : '';
    });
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

  function defaultStore() {
    return {
      get: function () {
        try {
          if (typeof localStorage === 'undefined') return {};
          return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
        } catch (e) { return {}; }
      },
      set: function (v) {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
        } catch (e) {}
      }
    };
  }

  /**
   * 四维防重复选词器：
   * - sessionCache：同一上下文键在当前会话内锁定同一条模板，重绘不闪烁；
   * - recent：按桶记录最近用过的模板 ID（持久化到本机），优先避开近期已展示文案。
   */
  function createPicker(opt) {
    opt = opt || {};
    var store = opt.store || defaultStore();
    var state = store.get() || {};
    if (!state.recent || typeof state.recent !== 'object') state.recent = {};
    if (typeof state.seq !== 'number') state.seq = 0;
    var sessionCache = {};

    function pick(bucket, contextKey, pool) {
      if (!pool || !pool.length) return { id: '', text: '' };
      if (pool.length === 1) return pool[0];
      var cKey = bucket + '|' + contextKey;
      if (sessionCache[cKey]) {
        for (var i = 0; i < pool.length; i++) {
          if (pool[i].id === sessionCache[cKey]) return pool[i];
        }
      }
      var rec = Array.isArray(state.recent[bucket]) ? state.recent[bucket] : [];
      var fresh = pool.filter(function (item) { return rec.indexOf(item.id) < 0; });
      if (!fresh.length) {
        // 全轮过一圈：只排除刚刚最近那 1 条，其余重新参与轮换
        var lastId = rec.length ? rec[rec.length - 1] : '';
        fresh = pool.filter(function (item) { return item.id !== lastId; });
        if (!fresh.length) fresh = pool;
      }
      state.seq = (state.seq + 1) % 1000000;
      var idx;
      if (typeof opt.random === 'function') {
        var u = opt.random();
        if (!(u >= 0)) u = 0;
        if (u >= 1) u = 0.999999;
        idx = Math.floor(u * fresh.length);
      } else {
        idx = hashStr(cKey + '#' + state.seq) % fresh.length;
      }
      var chosen = fresh[idx];
      sessionCache[cKey] = chosen.id;
      var cap = Math.min(MAX_RECENT, Math.max(1, pool.length - 1));
      var nextRec = rec.filter(function (id) { return id !== chosen.id; });
      nextRec.push(chosen.id);
      if (nextRec.length > cap) nextRec = nextRec.slice(nextRec.length - cap);
      state.recent[bucket] = nextRec;
      store.set(state);
      return chosen;
    }

    function resetSession() { sessionCache = {}; }

    return { pick: pick, resetSession: resetSession, snapshot: function () { return state; } };
  }

  var sharedPicker = createPicker();

  // ================= 文案模板池 =================
  var POOLS = {
    homeLocked: [
      { id: 'hl1', text: '本周 {day} 已完成，好好吃睡等恢复。' },
      { id: 'hl2', text: '这一课稳稳落盘，记得补充蛋白和睡眠。' },
      { id: 'hl3', text: '本周 {day} 打卡完毕，肌肉是在休息时长的。' },
      { id: 'hl4', text: '{day} 已收工，把体力留给下一次训练。' }
    ],
    homeReady: [
      { id: 'hr1', text: '今天的动作都记好了。' },
      { id: 'hr2', text: '全部动作已完成，准备收官。' }
    ],
    homeReadyNextWeek: [
      { id: 'hrnw1', text: '下周这一练的动作都记好了。' },
      { id: 'hrnw2', text: '全部动作已完成，准备收官。' }
    ],
    homeNextWeek: [
      { id: 'hnw1', text: '本周训练已全部完成，下面先看看下周的{focus}安排。' },
      { id: 'hnw2', text: '这周圆满收官！以下是下周 {weekText} 的计划，先好好恢复。' },
      { id: 'hnw3', text: '本周任务已清空，下周从{lift}{load}起步，想提前练也可以。' },
      { id: 'hnw4', text: '这周稳稳达标，下面展示的是下周训练，不急着今天开练。' },
      { id: 'hnw5', text: '本周全勤达成，下周轮到{focus}，好好吃睡等下一周。' }
    ],
    homeNextWeekDeload: [
      { id: 'hnwd1', text: '本周训练已完成，下周是减载周，先好好恢复。' },
      { id: 'hnwd2', text: '这周任务圆满收官，下周减载轻重量打磨技术。' },
      { id: 'hnwd3', text: '本周已全部练完，下周安排了减载恢复，不着急开练。' }
    ],
    homeStartedPartial: [
      { id: 'hsp1', text: '{lift}已记 {done}/{sets} 组，接着第 {nextSet} 组。' },
      { id: 'hsp2', text: '节奏在线，{lift}还剩 {leftSets} 组收尾。' },
      { id: 'hsp3', text: '{lift}状态不错，稳住呼吸上第 {nextSet} 组。' },
      { id: 'hsp4', text: '已拿下 {done} 组，保持动作幅度接着来。' }
    ],
    homeStartedNext: [
      { id: 'hsn1', text: '已完成 {filled}/{total} 项，接下来轮到{lift}。' },
      { id: 'hsn2', text: '前面收得很稳，切到{lift}继续推进。' },
      { id: 'hsn3', text: '热身已经到位，接着把{lift}安排上。' },
      { id: 'hsn4', text: '节奏很顺，下一项是{lift}{load}。' }
    ],
    homeStartedHalf: [
      { id: 'hsh1', text: '进度过半，下一站是{lift}{load}。' },
      { id: 'hsh2', text: '已经拿下 {filled}/{total} 项，继续保持这个势头。' }
    ],
    homeStartedLast: [
      { id: 'hsl1', text: '还剩最后 1 项{lift}，稳稳收官。' },
      { id: 'hsl2', text: '冲刺最后一关，把{lift}漂亮收尾。' }
    ],
    homeComeback: [
      { id: 'hcb1', text: '欢迎回来，今天先按舒服的节奏找回手感。' },
      { id: 'hcb2', text: '隔了 {gapDays} 天重新开练，站上场就已经赢了。' },
      { id: 'hcb3', text: '停过几天很正常，今天重在唤醒肌肉，不硬顶。' },
      { id: 'hcb4', text: '回来就好，先把第一组做顺，状态会热起来。' },
      { id: 'hcb5', text: '久违的一练，热身多给两组，循序渐进。' }
    ],
    homeDeload: [
      { id: 'hdl1', text: '这周减载，重点放在发力轨迹，不抢重。' },
      { id: 'hdl2', text: '减载是为了下一轮更强，把每一组做干净。' },
      { id: 'hdl3', text: '轻重量周最适合打磨技术，控制好离心节奏。' },
      { id: 'hdl4', text: '给关节和神经系统喘口气，轻松收完这节。' },
      { id: 'hdl5', text: '减载日不看大重量，看动作质量和恢复感。' }
    ],
    homeNearGoal: [
      { id: 'hng1', text: '练完今天，距「{goalTitle}」只差一步了。' },
      { id: 'hng2', text: '「{goalTitle}」进度 {goalPct}%，今天顺势冲线。' },
      { id: 'hng3', text: '再推进一点就解锁「{goalTitle}」，稳稳拿下。' },
      { id: 'hng4', text: '离「{goalTitle}」还差 {goalRemain}{goalUnit}，今天很有机会。' },
      { id: 'hng5', text: '里程碑就在眼前，把今天 {total} 项踏实收完。' }
    ],
    homeWeekFinal: [
      { id: 'hwf1', text: '今天是本周最后 1 练，稳稳拿下就收官。' },
      { id: 'hwf2', text: '收完今天这一节，本周节奏就圆满了。' },
      { id: 'hwf3', text: '本周收官日，按自己的节奏把今天做干净。' }
    ],
    homeFirstPlan: [
      { id: 'hfp1', text: '计划第 1 练，从{lift}{load}稳稳起步。' },
      { id: 'hfp2', text: '今天是起点基准，{lift}{load}找准动作节奏。' },
      { id: 'hfp3', text: '新周期启程，先拿下{lift}第一组。' },
      { id: 'hfp4', text: '第 1 练不急着拼极限，先把{lift}轨迹做顺。' },
      { id: 'hfp5', text: '新计划开局，今天先把{focus}基本盘打稳。' }
    ],
    homeRegular: [
      { id: 'hreg1', text: '今天练{focus}，先从{lift}{load}开局。' },
      { id: 'hreg2', text: '首项是{lift}{load}，充分热身后直接上。' },
      { id: 'hreg3', text: '本节共 {total} 个动作，先把{lift}稳稳拿下。' },
      { id: 'hreg4', text: '准备好了吗？今天先攻克{lift}{load}。' },
      { id: 'hreg5', text: '按计划推进{focus}日，把第一组质量立住。' },
      { id: 'hreg6', text: '今天{lift}{load}，专注呼吸与核心稳定。' }
    ],
    homeTimeMorning: [
      { id: 'htm1', text: '早安，晨练先把关节活动开，再上{lift}。' },
      { id: 'htm2', text: '一早开练，今天拿下{focus}会很爽。' }
    ],
    homeTimeNoon: [
      { id: 'htn1', text: '午间抽空来一练，节奏紧凑，专注{lift}质量。' }
    ],
    homeTimeEvening: [
      { id: 'hte1', text: '忙完一天来换换脑子，今天练{focus}。' },
      { id: 'hte2', text: '晚练状态通常在线，{lift}{load}稳住发挥。' }
    ],
    homeTimeNight: [
      { id: 'htl1', text: '练得比较晚，量力而行，练完早点休息。' }
    ],
    restNormal: [
      { id: 'rn1', text: '深呼吸，把心率和气息稳下来。' },
      { id: 'rn2', text: '抖松肩膀和前臂，别让上一组疲劳积着。' },
      { id: 'rn3', text: '喝一小口水，顺便在脑子里过一遍下组动作。' },
      { id: 'rn4', text: '组间休够了，下一组质量才会高。' },
      { id: 'rn5', text: '让神经系统缓一缓，下一组稳稳发力。' },
      { id: 'rn6', text: '呼吸放慢，吸气沉到腹腔，准备迎接下组。' }
    ],
    restUrgent: [
      { id: 'ru1', text: '准备上场，第 {nextSet} 组目标 {target}。' },
      { id: 'ru2', text: '还有几秒，收紧核心准备开第 {nextSet} 组。' },
      { id: 'ru3', text: '回到位置，第 {nextSet} 组按目标 {target} 稳推。' },
      { id: 'ru4', text: '休息快结束了，专注第 {nextSet} 组发力。' },
      { id: 'ru5', text: '调整站姿和握距，第 {nextSet} 组马上开始。' }
    ],
    restUrgentCardio: [
      { id: 'ruc1', text: '准备出发，第 {nextSet} 组目标 {target}。' },
      { id: 'ruc2', text: '休息快结束了，稳住步频开启下一段。' },
      { id: 'ruc3', text: '还有几秒，调整呼吸准备继续。' }
    ],
    exUpgrade: [
      { id: 'eu1', text: '稳！下次{lift}直接上到 {nextWeight} kg。' },
      { id: 'eu2', text: '这组质量够硬，下次如期加到 {nextWeight} kg。' },
      { id: 'eu3', text: '突破达成，{lift}下次正式解锁 {nextWeight} kg。' },
      { id: 'eu4', text: '干得漂亮，重量稳步走高，下次 {nextWeight} kg。' },
      { id: 'eu5', text: '实打实的进步，下次{lift}升级到 {nextWeight} kg。' },
      { id: 'eu6', text: '力量又长一截，{nextWeight} kg 下次见。' }
    ],
    exSteady: [
      { id: 'es1', text: '节奏很稳，这几组有效容量都吃下来了。' },
      { id: 'es2', text: '动作收得扎实，继续把状态带到下一项。' },
      { id: 'es3', text: '稳扎稳打，这一项按计划圆满完成。' },
      { id: 'es4', text: '表现很稳，维持住这个重量控制感就对了。' },
      { id: 'es5', text: '高质量收尾，喝口水准备切下一个动作。' },
      { id: 'es6', text: '每一组都没糊弄，这份积累都会算数。' }
    ],
    exDeload: [
      { id: 'ed1', text: '减载组收得干净，好状态留给下一周。' },
      { id: 'ed2', text: '轻重打磨技术，这几组完成度很舒服。' },
      { id: 'ed3', text: '恢复节奏拿捏得不错，继续轻松推进。' }
    ],
    exCardio: [
      { id: 'ec1', text: '有氧时长达标，心肺底子又厚了一层。' },
      { id: 'ec2', text: '稳稳跑完这段心肺，恢复能力会跟着涨。' },
      { id: 'ec3', text: '有氧收官，让呼吸慢慢平复下来。' }
    ],
    exStageChange: [
      { id: 'esc1', text: '没拉满很正常，下次切到 {nextStage} 换节奏冲。' },
      { id: 'esc2', text: '卡在临界点说明强度够了，下次用 {nextStage} 破局。' },
      { id: 'esc3', text: '按计划切到 {nextStage}，这是科学进阶，不是退步。' },
      { id: 'esc4', text: '这一阶潜能已经挖深了，下回 {nextStage} 重新发力。' }
    ],
    exReset: [
      { id: 'er1', text: '主动退一档到 {nextWeight} kg 蓄力，下轮冲更高。' },
      { id: 'er2', text: '回调重量是为了消疲劳，回头再把这关吃掉。' },
      { id: 'er3', text: '懂得顺势减重蓄力，才是长期变强的节奏。' }
    ],
    exMiss: [
      { id: 'em1', text: '今天状态偏紧很正常，如实记下就是好训练。' },
      { id: 'em2', text: '不是每天都在峰值，能顶完这几组已经很棒。' },
      { id: 'em3', text: '身体今天给了反馈，稳住呼吸，别和自己较劲。' },
      { id: 'em4', text: '记下真实数据比硬凑次数更重要，下次再来。' }
    ],
    celChallenge: [
      { id: 'cch1', text: '挑战标杆达成：{goalTitle}！' },
      { id: 'cch2', text: '正式拿下「{goalTitle}」，这份实力值得纪念' },
      { id: 'cch3', text: '水到渠成，「{goalTitle}」达成！' }
    ],
    celSurprise: [
      { id: 'csp1', text: '意外惊喜：「{surpriseTitle}」点亮！' },
      { id: 'csp2', text: '收获彩蛋纪念：{surpriseTitle}' },
      { id: 'csp3', text: '藏在记录里的惊喜——「{surpriseTitle}」' }
    ],
    celGrowth: [
      { id: 'cgr1', text: '第 {n} 练到了，不知不觉陪你走了这么远' },
      { id: 'cgr2', text: '刚好第 {n} 次训练，今天值得悄悄记住' },
      { id: 'cgr3', text: '跨过第 {n} 练节点，状态越来越稳了' }
    ],
    celBadge: [
      { id: 'cb1', text: '解锁「{badgeTitle}」！' },
      { id: 'cb2', text: '新里程碑达成：{badgeTitle}' },
      { id: 'cb3', text: '一路坚持，正式点亮「{badgeTitle}」' },
      { id: 'cb4', text: '「{badgeTitle}」到手，继续往上走' },
      { id: 'cb5', text: '实打实的积累，解锁「{badgeTitle}」' }
    ],
    celPR: [
      { id: 'cp1', text: '{prLift}破纪录！今天太硬了' },
      { id: 'cp2', text: '{prLift}刷新个人新高！' },
      { id: 'cp3', text: '新纪录诞生：{prLift}再上一台阶' },
      { id: 'cp4', text: '突破自己！{prLift}创下新高' },
      { id: 'cp5', text: '汗水兑现，{prLift}迎来新 PR' },
      { id: 'cp6', text: '状态拉满，{prLift}刷新最好成绩' }
    ],
    celCycle: [
      { id: 'cc1', text: '第 {cycle} 轮完美收官！' },
      { id: 'cc2', text: '整整一轮稳稳拿下，准备下一阶段' },
      { id: 'cc3', text: '第 {cycle} 轮全周期达成，漂亮' },
      { id: 'cc4', text: '周期收官！你的底子又厚了一截' }
    ],
    celWeek: [
      { id: 'cw1', text: '本周全勤拿下！' },
      { id: 'cw2', text: '这周计划一个不落，完美收工' },
      { id: 'cw3', text: '本周满勤达成，好好吃睡恢复' },
      { id: 'cw4', text: '一周训练全部打卡，节奏太稳了' }
    ],
    celAdds: [
      { id: 'ca1', text: '{adds} 个动作达成加重！' },
      { id: 'ca2', text: '稳步变强，今天解锁 {adds} 项加重' },
      { id: 'ca3', text: '效率拉满，{adds} 个动作如期升级' },
      { id: 'ca4', text: '今天状态在线，{adds} 项顺势加重' },
      { id: 'ca5', text: '进步看得见，下次有 {adds} 项上新重' }
    ],
    celFirst: [
      { id: 'cf1', text: '第 1 练打卡成功，好戏刚开始' },
      { id: 'cf2', text: '起点基准已落盘，下回就能看涨幅' }
    ],
    celSteady: [
      { id: 'cs1', text: '这一练稳稳拿下！' },
      { id: 'cs2', text: '训练收工，辛苦了' },
      { id: 'cs3', text: '今天的汗没有白流，干得漂亮' },
      { id: 'cs4', text: '第 #{seq} 练落盘，又赢过昨天一点' },
      { id: 'cs5', text: '按计划漂亮收尾，记得补充营养' },
      { id: 'cs6', text: '全套动作收官，好好恢复' }
    ]
  };

  function choose(picker, bucket, key, pool, vars) {
    var p = picker || sharedPicker;
    var item = p.pick(bucket, key, pool);
    return { id: item.id, bucket: bucket, text: fill(item.text, vars) };
  }

  /**
   * 1. 今日列表页开场白
   * ctx: { vm, focusItem, started, ready, date, totalRecords, progRecords, lastDate, nextGoal, nowMs, shanghai, picker }
   */
  function homeLine(ctx) {
    ctx = ctx || {};
    var vm = ctx.vm || {};
    var picker = ctx.picker || sharedPicker;
    var date = ctx.date || '';
    var day = vm.day || '';
    var focus = ctx.focusItem || (vm.items && vm.items[0]) || null;
    var lead = (vm.items && vm.items.filter(function (x) { return !x.skip && !x.logged; })[0]) || focus;
    var targetIt = ctx.started ? (focus && !focus.skip && !focus.logged ? focus : lead) : (lead || focus);

    if (vm.locked) {
      var rLock = choose(picker, 'homeLocked', date + '|' + day, POOLS.homeLocked, { day: day });
      return { text: rLock.text, mood: 'idle', bucket: rLock.bucket, id: rLock.id };
    }
    if (vm.editing) {
      var editText = Home && Home.guidePrompt ? Home.guidePrompt({ editing: true, name: focus && focus.name }) : '正在修改这次记录。';
      return { text: editText, mood: 'idle', bucket: 'homeEditing', id: 'edit' };
    }
    if (ctx.ready) {
      var readyPool = vm.isNextWeek ? POOLS.homeReadyNextWeek : POOLS.homeReady;
      var readyBucket = vm.isNextWeek ? 'homeReadyNextWeek' : 'homeReady';
      var rReady = choose(picker, readyBucket, date + '|' + day + '|ready', readyPool, {});
      return { text: rReady.text, mood: 'idle', bucket: rReady.bucket, id: rReady.id };
    }
    if (ctx.started) {
      var done = Number(focus && focus.done) || 0;
      var sets = Number(focus && focus.sets) || 0;
      if (focus && !focus.skip && !focus.logged && done > 0 && sets > 0 && done < sets) {
        var rPart = choose(picker, 'homeStartedPartial', date + '|' + day + '|' + focus.slotId + '|' + done, POOLS.homeStartedPartial, {
          lift: shortLift(focus.name), done: done, sets: sets, nextSet: done + 1, leftSets: sets - done
        });
        return { text: rPart.text, mood: 'idle', bucket: rPart.bucket, id: rPart.id };
      }
      var filled = Number(vm.filled) || 0;
      var total = Number(vm.total) || ((vm.items && vm.items.length) || 0);
      var nextName = shortLift(targetIt && targetIt.name);
      var nextLoad = loadPhrase(targetIt);
      var poolS = POOLS.homeStartedNext.slice();
      if (total > 1 && total - filled === 1) poolS = POOLS.homeStartedLast.concat(poolS);
      else if (total >= 3 && filled >= Math.ceil(total / 2)) poolS = POOLS.homeStartedHalf.concat(poolS);
      var rNext = choose(picker, 'homeStartedNext', date + '|' + day + '|' + filled + '|' + (targetIt ? targetIt.slotId : ''), poolS, {
        filled: filled, total: total, lift: nextName, load: nextLoad
      });
      return { text: rNext.text, mood: 'idle', bucket: rNext.bucket, id: rNext.id };
    }

    var totalRecords = Number(ctx.totalRecords) || 0;
    if (totalRecords === 0) {
      return { text: '练完一组，再点亮对应组。', mood: 'idle', bucket: 'homeFirstEver', id: 'onboard' };
    }

    if (vm.isNextWeek) {
      var nwVars = {
        focus: dayFocus(vm.dayName || day),
        lift: shortLift(targetIt && targetIt.name),
        load: loadPhrase(targetIt),
        weekText: vm.weekText || ('第' + (vm.weekInCycle || vm.week || 2) + '周'),
        total: Number(vm.total) || ((vm.items && vm.items.length) || 0)
      };
      var nwPool = vm.deload ? POOLS.homeNextWeekDeload : POOLS.homeNextWeek;
      var nwBucket = vm.deload ? 'homeNextWeekDeload' : 'homeNextWeek';
      var rNw = choose(picker, nwBucket, date + '|' + day + '|nw|' + (vm.week || ''), nwPool, nwVars);
      return { text: rNw.text, mood: 'idle', bucket: rNw.bucket, id: rNw.id };
    }

    var progRecords = Number(ctx.progRecords) || 0;
    var gapDays = ctx.gapDays != null ? Number(ctx.gapDays) : (ctx.lastDate && date ? daysBetween(ctx.lastDate, date) : 0);
    if (totalRecords > 0 && gapDays >= 7) {
      var rCb = choose(picker, 'homeComeback', date + '|' + day + '|cb', POOLS.homeComeback, { gapDays: gapDays });
      return { text: rCb.text, mood: 'comfort', bucket: rCb.bucket, id: rCb.id };
    }

    if (vm.deload) {
      var rDl = choose(picker, 'homeDeload', date + '|' + day + '|dl', POOLS.homeDeload, {});
      return { text: rDl.text, mood: 'idle', bucket: rDl.bucket, id: rDl.id };
    }

    var hint = ctx.homeHint || null;
    var ng = ctx.nextGoal || null;
    var totalItems = Number(vm.total) || ((vm.items && vm.items.length) || 0);
    if (hint && hint.kind === 'week_final') {
      var rWf = choose(picker, 'homeWeekFinal', date + '|' + day + '|' + (hint.id || 'wf'), POOLS.homeWeekFinal, {
        total: totalItems
      });
      return { text: rWf.text, mood: 'idle', bucket: rWf.bucket, id: rWf.id };
    }
    var nearObj = (hint && (hint.kind === 'challenge_near' || hint.kind === 'badge_near')) ? hint : ng;
    if (nearObj && Number(nearObj.pct) >= 85 && nearObj.title) {
      var rNg = choose(picker, 'homeNearGoal', date + '|' + day + '|' + (nearObj.id || nearObj.title), POOLS.homeNearGoal, {
        goalTitle: nearObj.title,
        goalPct: Math.round(Number(nearObj.pct) || 0),
        goalRemain: nearObj.remain != null ? nearObj.remain : '',
        goalUnit: nearObj.unit || '',
        total: totalItems
      });
      return { text: rNg.text, mood: 'idle', bucket: rNg.bucket, id: rNg.id };
    }

    var leadVars = {
      focus: dayFocus(vm.dayName || day),
      lift: shortLift(targetIt && targetIt.name),
      load: loadPhrase(targetIt),
      total: totalItems
    };

    if (progRecords === 0) {
      var rFp = choose(picker, 'homeFirstPlan', date + '|' + day + '|fp', POOLS.homeFirstPlan, leadVars);
      return { text: rFp.text, mood: 'idle', bucket: rFp.bucket, id: rFp.id };
    }

    var tb = timeBucket(ctx.nowMs || Date.now(), ctx.shanghai);
    var regPool = POOLS.homeRegular.slice();
    if (tb === 'morning') regPool = POOLS.homeTimeMorning.concat(regPool);
    else if (tb === 'noon') regPool = POOLS.homeTimeNoon.concat(regPool);
    else if (tb === 'evening') regPool = POOLS.homeTimeEvening.concat(regPool);
    else if (tb === 'night') regPool = POOLS.homeTimeNight.concat(regPool);
    var rReg = choose(picker, 'homeRegular', date + '|' + day + '|' + tb, regPool, leadVars);
    return { text: rReg.text, mood: 'idle', bucket: rReg.bucket, id: rReg.id };
  }

  /**
   * 2. 组间休息页教练短句
   * ctx: { date, day, slotId, doneIndex, nextSet, targetText, unitWord, isCardio, urgent, picker }
   */
  function restLine(ctx) {
    ctx = ctx || {};
    var picker = ctx.picker || sharedPicker;
    var phase = ctx.urgent ? 'urgent' : 'normal';
    var key = (ctx.date || '') + '|' + (ctx.day || '') + '|' + (ctx.slotId || '') + '|' + (ctx.doneIndex || 0) + '|' + phase;
    var target = (ctx.targetText || '') + (ctx.unitWord ? (' ' + ctx.unitWord) : '');
    if (ctx.urgent) {
      var pool = ctx.isCardio ? POOLS.restUrgentCardio : POOLS.restUrgent;
      var rU = choose(picker, ctx.isCardio ? 'restUrgentCardio' : 'restUrgent', key, pool, {
        nextSet: ctx.nextSet || ((ctx.doneIndex || 0) + 1),
        target: target.trim()
      });
      return { text: rU.text, mood: 'listen', bucket: rU.bucket, id: rU.id };
    }
    var rN = choose(picker, 'restNormal', key, POOLS.restNormal, {});
    return { text: rN.text, mood: 'idle', bucket: rN.bucket, id: rN.id };
  }

  /**
   * 3. 单动作完成 / 未完成页教练短句与姿态（方案 A：仅加重 happy，未完成/降阶/减重 comfort，其余 idle）
   * ctx: { date, day, slotId, item, screen, deload, picker }
   */
  function exerciseLine(ctx) {
    ctx = ctx || {};
    var picker = ctx.picker || sharedPicker;
    var it = ctx.item || {};
    var p = it.preview || null;
    var screen = ctx.screen || 'done';
    var delta = p ? parseDelta(p.delta) : 0;
    var isStageDrop = !!(p && p.stageChanged && delta <= 0);
    var isReset = !!(p && delta < 0);
    var isUpgrade = screen === 'done' && !!(p && delta > 0 && !it.isCardio && !it.isBW);
    var lift = shortLift(it.name);
    var baseKey = (ctx.date || '') + '|' + (ctx.day || '') + '|' + (ctx.slotId || it.slotId || '');

    if (screen === 'miss' || isStageDrop || isReset) {
      if (isReset && p && p.nextWeight) {
        var rRs = choose(picker, 'exReset', baseKey + '|reset', POOLS.exReset, {
          lift: lift, nextWeight: p.nextWeight
        });
        return { text: rRs.text, mood: 'comfort', bucket: rRs.bucket, id: rRs.id };
      }
      if (isStageDrop && p && p.nextStage) {
        var rSc = choose(picker, 'exStageChange', baseKey + '|stage', POOLS.exStageChange, {
          lift: lift, nextStage: p.nextStage
        });
        return { text: rSc.text, mood: 'comfort', bucket: rSc.bucket, id: rSc.id };
      }
      var rMs = choose(picker, 'exMiss', baseKey + '|miss', POOLS.exMiss, { lift: lift });
      return { text: rMs.text, mood: 'comfort', bucket: rMs.bucket, id: rMs.id };
    }

    if (isUpgrade && p && p.nextWeight) {
      var rUp = choose(picker, 'exUpgrade', baseKey + '|up', POOLS.exUpgrade, {
        lift: lift, nextWeight: p.nextWeight
      });
      return { text: rUp.text, mood: 'happy', bucket: rUp.bucket, id: rUp.id };
    }

    if (ctx.deload) {
      var rDl = choose(picker, 'exDeload', baseKey + '|dl', POOLS.exDeload, { lift: lift });
      return { text: rDl.text, mood: 'idle', bucket: rDl.bucket, id: rDl.id };
    }

    if (it.isCardio) {
      var rCd = choose(picker, 'exCardio', baseKey + '|cd', POOLS.exCardio, { lift: lift });
      return { text: rCd.text, mood: 'idle', bucket: rCd.bucket, id: rCd.id };
    }

    var rSt = choose(picker, 'exSteady', baseKey + '|st', POOLS.exSteady, { lift: lift });
    return { text: rSt.text, mood: 'idle', bucket: rSt.bucket, id: rSt.id };
  }

  /**
   * 4. 练后庆祝过场主行 + levelUp 判定
   * ctx: { recordId, result, picker }
   */
  function celebrateLine(ctx) {
    ctx = ctx || {};
    var picker = ctx.picker || sharedPicker;
    var res = ctx.result || {};
    var rc = res.recap || null;
    var hl = rc && rc.highlights ? rc.highlights : null;
    var recId = ctx.recordId || res.logId || 'session';
    var subline = '已记在本机';

    var chDone = (hl && hl.challengeDone && hl.challenge) ? hl.challenge : (ctx.challengeDone && typeof ctx.challengeDone === 'object' ? ctx.challengeDone : null);
    if (chDone && chDone.title) {
      var rCh = choose(picker, 'celChallenge', recId + '|ch|' + (chDone.id || chDone.title), POOLS.celChallenge, { goalTitle: chDone.title });
      return { headline: rCh.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rCh.bucket, id: rCh.id };
    }

    var sp = (hl && hl.newSurprises && hl.newSurprises[0]) || (ctx.newSurprises && ctx.newSurprises[0]);
    if (sp && sp.title) {
      var rSp = choose(picker, 'celSurprise', recId + '|surp|' + (sp.id || sp.title), POOLS.celSurprise, { surpriseTitle: sp.title });
      return { headline: rSp.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rSp.bucket, id: rSp.id };
    }

    var nb = hl && hl.newBadges && hl.newBadges[0];
    if (nb && nb.title) {
      var rB = choose(picker, 'celBadge', recId + '|badge|' + nb.id, POOLS.celBadge, { badgeTitle: nb.title });
      return { headline: rB.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rB.bucket, id: rB.id };
    }

    var gm = Number(ctx.growthMilestone) || 0;
    if (gm > 0) {
      var rG = choose(picker, 'celGrowth', recId + '|growth|' + gm, POOLS.celGrowth, { n: gm });
      return { headline: rG.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rG.bucket, id: rG.id };
    }

    var pr = hl && hl.prs && hl.prs[0];
    if (pr && pr.name) {
      var rP = choose(picker, 'celPR', recId + '|pr|' + pr.name, POOLS.celPR, { prLift: shortLift(pr.name) });
      return { headline: rP.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rP.bucket, id: rP.id };
    }

    if (res.cycleDone) {
      var rC = choose(picker, 'celCycle', recId + '|cycle', POOLS.celCycle, { cycle: res.cycle || 1 });
      return { headline: rC.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rC.bucket, id: rC.id };
    }

    if (res.weekDone) {
      var rW = choose(picker, 'celWeek', recId + '|week', POOLS.celWeek, {});
      return { headline: rW.text, subline: subline, levelUp: false, mood: 'happy', bucket: rW.bucket, id: rW.id };
    }

    var adds = Number(res.adds) || 0;
    if (adds > 0) {
      var rA = choose(picker, 'celAdds', recId + '|adds', POOLS.celAdds, { adds: adds });
      return { headline: rA.text, subline: subline, levelUp: false, mood: 'happy', bucket: rA.bucket, id: rA.id };
    }

    if (hl && hl.isFirstSession) {
      var rF = choose(picker, 'celFirst', recId + '|first', POOLS.celFirst, {});
      return { headline: rF.text, subline: subline, levelUp: false, mood: 'happy', bucket: rF.bucket, id: rF.id };
    }

    var seq = (rc && rc.seq) || 1;
    var rS = choose(picker, 'celSteady', recId + '|steady', POOLS.celSteady, { seq: seq });
    return { headline: rS.text, subline: subline, levelUp: false, mood: 'happy', bucket: rS.bucket, id: rS.id };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    POOLS: POOLS,
    createPicker: createPicker,
    timeBucket: timeBucket,
    loadPhrase: loadPhrase,
    daysBetween: daysBetween,
    homeLine: homeLine,
    restLine: restLine,
    exerciseLine: exerciseLine,
    celebrateLine: celebrateLine
  };
});
