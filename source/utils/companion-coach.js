/**
 * 训练伙伴教练文案与防重复选词层（Web / 小程序通用纯逻辑）。
 * 只消费引擎、recap、badges 既有计算结果，不另算进阶规则，不写训练记录。
 * 绝不出现 T1/T2/T3 硬编码，兼容杠铃 / 哑铃 / 负重 / 自重 / 有氧与全部计划模板。
 */
(function (root, factory) {
  var home = (typeof module === 'object' && module.exports) ? require('./home-copy.js') : (root && root.HomeCopy);
  var setLog = (typeof module === 'object' && module.exports) ? require('./set-log.js') : (root && root.SetLog);
  var api = factory(home, setLog);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CompanionCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Home, SetLog) {
  'use strict';

  var STORAGE_KEY = 'training_companion_coach_v1';
  var MAX_RECENT = 120;

  function inferMovement(name, isCardio) {
    if (isCardio) return 'cardio';
    var n = String(name || '');
    if (/(有氧|跑步|慢跑|单车|动感|划船机|椭圆|爬坡|楼梯机|跳绳|快走|游泳|HIIT|间歇跑)/i.test(n)) return 'cardio';
    if (/(卷腹|平板支撑|举腿|腹肌|核心|死虫|鸟狗|俄式转体|侧桥|健腹轮)/.test(n)) return 'core';
    if (/(蹲|硬拉|腿|臀|弓步|箭步|提踵|蹬|髋|哈克|股二|股四|早安式|山羊挺身)/.test(n)) return 'lower';
    if (/(直臂下压|反向飞鸟|架上拉|划船|下拉|引体|弯举|面拉|耸肩|背|二头|高位拉|坐姿拉)/.test(n)) return 'pull';
    if (/(卧推|推举|实力推|推肩|肩推|飞鸟|夹胸|下压|臂屈伸|三头屈伸|侧平举|前平举|俯卧撑|三头|双杠|上斜推|胸推)/.test(n)) return 'push';
    return 'general';
  }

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

  // 波浪组的汇总重量是顶组重量；开场报第一组，与记组页使用同一份处方。
  function openingTask(it) {
    if (!it) return '按今日课表热身';
    var lift = shortLift(it.name);
    var target = SetLog.targetOf(it, 0);
    if (it.isCardio || it.inputType === 'cardio') return lift + ' ' + target.reps + ' 分钟';
    var first = it.loads && it.loads[0];
    var load = loadPhrase(first && first.weight != null ? Object.assign({}, it, { weightText: first.weight }) : it);
    return lift + load + (target.reps > 0 ? '，首组 ' + target.text + ' 次' : '');
  }

  // nextGoals 已经按类别折叠，不能拿它判断今天能否解锁。同 share.validSessions，
  // 主项需有机会判为「加重/保持」；固定组只判完成，波浪组在恢复周才结算。
  function reachableGoal(badges, lead) {
    if (!badges || !badges.prog || !badges.earned || !lead || lead.skip || lead.logged) return null;
    var strength = lead.tier === 'T1' && lead.lift && !lead.sub && !lead.isBW &&
      !lead.isCardio && lead.equip !== '自重' && lead.inputType !== 'cardio' &&
      lead.inputType !== 'fixed' && lead.inputType !== 'wave' && lead.inputType !== 'deload';
    var best = null;
    (badges.defs || []).forEach(function (def) {
      var pg = badges.prog[def.id];
      if (!pg || badges.earned[def.id] || !(pg.pct >= 0.85 && pg.pct < 1)) return;
      var match = strength && def.m === 'lift-' + lead.lift && lead.weight >= pg.t;
      var oneAway = (def.m === 'count' || def.m === 'month') && pg.t - pg.v === 1;
      if ((match || oneAway) && (!best || pg.pct > best.pct)) {
        best = { id: def.id, title: def.title, pct: pg.pct, strength: match };
      }
    });
    return best;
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
        // 整副牌轮完一圈：优先避开最近 2 条，其余全部重新洗入候选
        var avoidN = pool.length >= 4 ? 2 : 1;
        var tail = rec.slice(Math.max(0, rec.length - avoidN));
        fresh = pool.filter(function (item) { return tail.indexOf(item.id) < 0; });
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
      { id: 'hl4', text: '{day} 已收工，把体力留给下一次训练。' },
      { id: 'hl5', text: '本节 {day} 已经交卷，今晚安心放松。' },
      { id: 'hl6', text: '{day} 任务清空，下回带着满电状态再来。' }
    ],
    homeReady: [
      { id: 'hr1', text: '今天的动作都记好了。' },
      { id: 'hr2', text: '全部动作已完成，准备收官。' },
      { id: 'hr3', text: '整节课清盘完毕，随时可以交卷。' },
      { id: 'hr4', text: '所有组数都已落盘，点收尾就大功告成。' }
    ],

    // ---- 列表页点亮组后 · 通用大池（42条，专业为主 + 约 20% 铁馆老友轻幽默）----
    homeStartedPartial: [
      { id: 'hsp1', text: '{lift}已记 {done}/{sets} 组，接着第 {nextSet} 组。' },
      { id: 'hsp2', text: '节奏在线，{lift}还剩 {leftSets} 组收尾。' },
      { id: 'hsp3', text: '{lift}状态不错，稳住呼吸上第 {nextSet} 组。' },
      { id: 'hsp4', text: '已拿下 {done} 组，保持动作幅度接着来。' },
      { id: 'hsp5', text: '第 {done} 组稳稳落盘，喘匀了开第 {nextSet} 组。' },
      { id: 'hsp6', text: '{lift}进度 {done}/{sets}，歇够了再上，不急。' },
      { id: 'hsp7', text: '我来记组数，你安心歇一会儿。' },
      { id: 'hsp8', text: '这组质量在线，把这份控制感带进下组。' },
      { id: 'hsp9', text: '先喝一小口水，给{lift}第 {nextSet} 组回回血。' },
      { id: 'hsp10', text: '已点亮 {done} 组，下组照样把离心放慢。' },
      { id: 'hsp11', text: '趁组间松口气，别把上一组的紧张攥着。' },
      { id: 'hsp12', text: '先歇一歇，下一组是第 {nextSet} 组。' },
      { id: 'hsp13', text: '{lift}越做越顺，还有 {leftSets} 组就收工。' },
      { id: 'hsp14', text: '这组完成得很干脆，保持节奏推进第 {nextSet} 组。' },
      { id: 'hsp15', text: '休息不是偷懒，是为了第 {nextSet} 组更有力。' },
      { id: 'hsp16', text: '已稳收 {done}/{sets} 组，呼吸放慢等恢复。' },
      { id: 'hsp17', text: '刚才那组稳得像教科书，下组继续复制。' },
      { id: 'hsp18', text: '把呼吸沉下来，{lift}第 {nextSet} 组准备接力。' },
      { id: 'hsp19', text: '还剩 {leftSets} 组，稳扎稳打比抢速度划算。' },
      { id: 'hsp20', text: '神经系统缓一缓，第 {nextSet} 组发力更干脆。' },
      { id: 'hsp21', text: '喝口水吧，{lift}还剩 {leftSets} 组。' },
      { id: 'hsp22', text: '{lift}记到第 {done} 组，动作轨迹越来越稳。' },
      { id: 'hsp23', text: '每一组都在攒容量，歇好再冲第 {nextSet} 组。' },
      { id: 'hsp24', text: '感觉顺手就趁热推进，下组依然核心先稳。' },
      { id: 'hsp25', text: '第 {done} 组过关，松一松肩颈准备下一组。' },
      { id: 'hsp26', text: '这节奏挺舒服，{lift}还有 {leftSets} 组。' },
      { id: 'hsp27', text: '别小看这一分钟恢复，下组会轻快不少。' },
      { id: 'hsp28', text: '第 {done} 组已记好，休息也算训练的一部分。' },
      { id: 'hsp29', text: '动作质量没掉线，稳稳拿捏第 {nextSet} 组。' },
      { id: 'hsp30', text: '已落盘 {done} 组，专注发力点，不借力糊弄。' },
      { id: 'hsp31', text: '按自己的节奏来，{lift}还有 {leftSets} 组。' },
      { id: 'hsp32', text: '不赶时间，把第 {nextSet} 组也做得漂漂亮亮。' },
      { id: 'hsp33', text: '刚才那组很扎实，歇够直接切第 {nextSet} 组。' },
      { id: 'hsp34', text: '在铁馆里最怕歇着歇着忘了组数，我帮你记着。' },
      { id: 'hsp35', text: '{lift}稳步推进中，剩余 {leftSets} 组。' },
      { id: 'hsp36', text: '呼气放长一点，慢慢调整节奏。' },
      { id: 'hsp37', text: '组数一点点变少，实力一点点变厚。' },
      { id: 'hsp38', text: '第 {done} 组搞定，下组起手前先找好支撑。' },
      { id: 'hsp39', text: '稳住这份专注度，{lift}今天状态挺硬。' },
      { id: 'hsp40', text: '第 {nextSet} 组不赶，先把呼吸调匀。' },
      { id: 'hsp41', text: '已经啃下 {done}/{sets} 组，后程照样稳推。' },
      { id: 'hsp42', text: '把状态维持住，{lift}第 {nextSet} 组继续。' }
    ],
    homeStartedPartialFirst: [
      { id: 'hspf1', text: '{lift}第 1 组开张顺利，手感已经热起来了。' },
      { id: 'hspf2', text: '首组落盘，摸准今天这重量了，接着第 2 组。' },
      { id: 'hspf3', text: '万事开头稳，{lift}第 1 组交出好底子。' },
      { id: 'hspf4', text: '第 1 组试出节奏了，后面几组照着这个打。' },
      { id: 'hspf5', text: '开门红拿下，歇一口气把第 2 组做更顺。' },
      { id: 'hspf6', text: '第一组最难启动，你已经把开关按下了。' },
      { id: 'hspf7', text: '{lift}首组到位，关节和发力线都唤醒了。' },
      { id: 'hspf8', text: '起手这组很干净，喝口水准备第 2 组。' },
      { id: 'hspf9', text: '第一组稳稳入账，今天这状态有戏。' },
      { id: 'hspf10', text: '开局顺手了，保持这个轨迹进第 2 组。' }
    ],
    homeStartedPartialHalf: [
      { id: 'hsph1', text: '{lift}已经过半，后半程稳住动作不散架。' },
      { id: 'hsph2', text: '进度过半，还有 {leftSets} 组就把这项吃掉。' },
      { id: 'hsph3', text: '一半容量到手，歇够了稳稳收后半段。' },
      { id: 'hsph4', text: '过了中点最见功夫，第 {nextSet} 组守住轨迹。' },
      { id: 'hsph5', text: '{lift}过半了，疲劳上来更要稳住核心。' },
      { id: 'hsph6', text: '半程达成，喝口水把剩余 {leftSets} 组打漂亮。' },
      { id: 'hsph7', text: '已经翻过山顶，剩下 {leftSets} 组顺坡拿下。' },
      { id: 'hsph8', text: '过半不松懈，第 {nextSet} 组依然按标准走。' }
    ],
    homeStartedPartialLast: [
      { id: 'hspl1', text: '{lift}只剩最后 1 组，歇满把这一项漂亮收尾。' },
      { id: 'hspl2', text: '最后 1 组了，把存货留给第 {nextSet} 组。' },
      { id: 'hspl3', text: '拿下这最后 1 组，{lift}就正式交卷。' },
      { id: 'hspl4', text: '收官组在眼前，多喘两口气，一次过关。' },
      { id: 'hspl5', text: '还差最后 1 组，动作守住别在终点线变形。' },
      { id: 'hspl6', text: '{lift}临门一脚，第 {nextSet} 组稳稳落袋。' },
      { id: 'hspl7', text: '下组做完，{lift}就能收尾了。' },
      { id: 'hspl8', text: '最后 1 组最考验专注，吸气锁核心再起手。' },
      { id: 'hspl9', text: '就差这最后 1 组，干脆利落收了它。' },
      { id: 'hspl10', text: '终点线就在面前，把第 {nextSet} 组打成代表作。' },
      { id: 'hspl11', text: '前面 {done} 组铺垫够稳，末组直接收网。' },
      { id: 'hspl12', text: '只剩 1 组收尾，回回血给{lift}画个句号。' }
    ],
    homeStartedPartialAmrap: [
      { id: 'hspa1', text: '下组是{lift}冲刺组，歇够再上，守住动作多做。' },
      { id: 'hspa2', text: '最后 1 组不设上限，深呼吸攒足一口气。' },
      { id: 'hspa3', text: '下一组是冲刺组，按实际完成次数记录。' },
      { id: 'hspa4', text: '下组就是刷表现的末组，把今天余力全交出来。' },
      { id: 'hspa5', text: '准备迎战冲刺组，保持发力干净，尽量拉满。' },
      { id: 'hspa6', text: '{lift}末组冲刺前多缓一缓，别带着喘上场。' },
      { id: 'hspa7', text: '下组按力竭边缘稳冲，留 1 下安全余量。' },
      { id: 'hspa8', text: '到了最过瘾的冲刺组，调整好状态放开干。' },
      { id: 'hspa9', text: '把前面攒的手感全押给最后这组冲刺。' },
      { id: 'hspa10', text: '冲刺组在即，核心收紧，每次发力都算数。' }
    ],
    homeStartedPartialLower: [
      { id: 'hsplw1', text: '站起来走两步抖松大腿，别一直坐着。' },
      { id: 'hsplw2', text: '大肌群耗氧高，呼吸完全平顺再开下组。' },
      { id: 'hsplw3', text: '顺一顺髋部和下背，第 {nextSet} 组脚掌踩实。' },
      { id: 'hsplw4', text: '下肢组间多歇十几秒不亏，下组起得更稳。' }
    ],
    homeStartedPartialPush: [
      { id: 'hsppu1', text: '甩松手腕和肩颈，下组记得沉肩再发力。' },
      { id: 'hsppu2', text: '活动两下肩胛，第 {nextSet} 组推出去更干脆。' },
      { id: 'hsppu3', text: '别让三头和肩膀一直绷着，垂手抖松几秒。' },
      { id: 'hsppu4', text: '下组起手先把胸挺出来，推举路线更稳。' }
    ],
    homeStartedPartialPull: [
      { id: 'hsppl1', text: '张开手掌抖松前臂，把握力留给第 {nextSet} 组。' },
      { id: 'hsppl2', text: '甩一甩手指和小臂，下组继续用背发力。' },
      { id: 'hsppl3', text: '拉类最怕前臂先酸，趁休息把手完全放空。' },
      { id: 'hsppl4', text: '下组起拉前先沉肩，背阔肌的发力感会更足。' }
    ],
    homeStartedPartialCore: [
      { id: 'hspco1', text: '用腹式呼吸把肚子彻底放松，再开第 {nextSet} 组。' },
      { id: 'hspco2', text: '核心恢复很快，顺两口气就能继续控稳。' },
      { id: 'hspco3', text: '伸直上身舒展两下，下组卷收更有感。' },
      { id: 'hspco4', text: '别憋气太久，下组发力时记得配合吐气。' }
    ],
    homeStartedPartialCardio: [
      { id: 'hspca1', text: '{lift}已记 {done} 段，接下来是第 {nextSet} 段。' },
      { id: 'hspca2', text: '小口抿水润润喉，准备好再进下一段。' },
      { id: 'hspca3', text: '还剩 {leftSets} 段有氧，按自己的节奏来。' },
      { id: 'hspca4', text: '下一段{lift}，记得按实际分钟数记录。' }
    ],

    // ---- 仅提示记录进度，不猜测离开期间的行为和恢复状态 ----
    homeReturn: [
      { id: 'hret1', text: '欢迎回来，接下来是{lift}第 {nextSet} 组。' },
      { id: 'hret2', text: '进度在这儿：{lift}已记 {done} 组。' },
      { id: 'hret3', text: '不赶时间，准备好再做第 {nextSet} 组。' },
      { id: 'hret4', text: '{lift}刚记到第 {done} 组，从这里接着来。' },
      { id: 'hret5', text: '还有 {leftSets} 组{lift}，按自己的节奏来。' },
      { id: 'hret6', text: '回来就对了，{lift}进度 {done}/{sets} 等你续上。' },
      { id: 'hret7', text: '组数我记着呢，下一组是第 {nextSet} 组。' },
      { id: 'hret8', text: '第 {nextSet} 组，先想好这组的动作要点。' },
      { id: 'hret9', text: '第 {nextSet} 组做完，再点亮对应圆圈。' },
      { id: 'hret10', text: '继续之前，先看一眼第 {nextSet} 组目标。' },
      { id: 'hret11', text: '接着练{lift}，第 {nextSet} 组从容一点。' },
      { id: 'hret12', text: '重新聚焦，{lift}还剩 {leftSets} 组收尾。' },
      { id: 'hret13', text: '一共 {sets} 组，前 {done} 组都记下了。' },
      { id: 'hret14', text: '下一组{lift}，先确认起始位置。' },
      { id: 'hret15', text: '没忘组数，现在轮到{lift}第 {nextSet} 组。' },
      { id: 'hret16', text: '回来顺口气，第 {nextSet} 组按目标来。' }
    ],

    // ---- 动作切换提示 ----
    homeNextCardio: [
      { id: 'hnc1', text: '接下来是有氧：{task}。' },
      { id: 'hnc2', text: '下一项{task}，按实际时长记。' },
      { id: 'hnc3', text: '轮到{task}，按自己的节奏来。' }
    ],
    homeNextDeload: [
      { id: 'hnd1', text: '减载日，接下来练{task}。' },
      { id: 'hnd2', text: '减载不赶进度，下一项{task}。' },
      { id: 'hnd3', text: '按减载安排，下一项{task}。' }
    ],
    homeStartedNext: [
      { id: 'hsn1', text: '已完成 {filled}/{total} 项，接下来轮到{lift}。' },
      { id: 'hsn2', text: '前面收得很稳，切到{lift}继续推进。' },
      { id: 'hsn3', text: '轮到{lift}了，先看第一组目标。' },
      { id: 'hsn4', text: '节奏很顺，下一项是{lift}{load}。' },
      { id: 'hsn5', text: '上一项漂亮交卷，顺势切进{lift}。' },
      { id: 'hsn6', text: '喝口水调好器械，准备开{lift}{load}。' },
      { id: 'hsn7', text: '无缝衔接，下面把{lift}第 1 组立住。' },
      { id: 'hsn8', text: '已经清掉 {filled} 项，接下来专攻{lift}。' },
      { id: 'hsn9', text: '接下来练{lift}，按自己的节奏来。' },
      { id: 'hsn10', text: '下一关是{lift}{load}，先做顺第一组。' },
      { id: 'hsn11', text: '换个动作换份新鲜感，{lift}准备起手。' },
      { id: 'hsn12', text: '前面完成度很硬，接着拿下{lift}。' },
      { id: 'hsn13', text: '按菜单走，现在轮到{lift}{load}登场。' },
      { id: 'hsn14', text: '进场调一下重量，{lift}马上开练。' },
      { id: 'hsn15', text: '步调稳得很，下一站去把{lift}收了。' },
      { id: 'hsn16', text: '换场不用赶，下一项是{lift}。' },
      { id: 'hsn17', text: '进度条稳步拉升，现在专心打{lift}。' },
      { id: 'hsn18', text: '一项接一项地啃，接下来看{lift}。' }
    ],
    homeStartedHalf: [
      { id: 'hsh1', text: '进度过半，下一站是{lift}{load}。' },
      { id: 'hsh2', text: '已经拿下 {filled}/{total} 项，继续保持这个势头。' },
      { id: 'hsh3', text: '整节课过半了，{lift}接着把质量稳住。' },
      { id: 'hsh4', text: '前半程很扎实，后半段从{lift}开启。' },
      { id: 'hsh5', text: '过半就快看到终点了，稳稳攻克{lift}。' },
      { id: 'hsh6', text: '已经完成一半以上，喝口水迎战{lift}。' },
      { id: 'hsh7', text: '半场已过状态在线，{lift}继续推进。' },
      { id: 'hsh8', text: '拿下一大半了，把{lift}也顺手收进账。' }
    ],
    homeStartedLast: [
      { id: 'hsl1', text: '还剩最后 1 项{lift}，稳稳收官。' },
      { id: 'hsl2', text: '冲刺最后一关，把{lift}漂亮收尾。' },
      { id: 'hsl3', text: '终点线就在前面，做完{lift}今天圆满。' },
      { id: 'hsl4', text: '最后 1 个动作了，给{lift}留出好状态。' },
      { id: 'hsl5', text: '收官战是{lift}{load}，干完就放学。' },
      { id: 'hsl6', text: '只差{lift}就能打卡下班，稳住最后几组。' },
      { id: 'hsl7', text: '压轴动作{lift}登场，用高质量画句号。' },
      { id: 'hsl8', text: '拿下这最后的{lift}，今晚可以放心干饭。' }
    ],

    // ---- 练后明日预告 ----
    homeTrainedToday: [
      { id: 'htt1', text: '今日已打卡，下次轮到{focus}的{lift}{load}。' },
      { id: 'htt2', text: '一日一练刚好，提前看看下回{lift}{load}。' },
      { id: 'htt3', text: '今天任务已完成，明天再战{lift}{load}。' },
      { id: 'htt4', text: '今日已落盘，先瞄一眼下节 {day}，好好恢复。' },
      { id: 'htt5', text: '今天练得很到位，下次是{focus}日，留好体力。' },
      { id: 'htt6', text: '今日已收官，下回主攻{lift}{load}，记得补蛋白。' },
      { id: 'htt7', text: '今天稳稳打卡了，肌肉是在吃睡休息时长的。' },
      { id: 'htt8', text: '今日任务清零，下次 {day} 带着满电再来。' },
      { id: 'htt9', text: '练完就别给自己加戏了，吃好睡好等下回{lift}。' },
      { id: 'htt10', text: '今天交出漂亮答卷，下节{focus}日已就位。' },
      { id: 'htt11', text: '一日一练最可持续，明天再把{lift}安排上。' },
      { id: 'htt12', text: '今日打卡落袋，今晚早点睡就是最好的补剂。' }
    ],
    homeTrainedTodayDeload: [
      { id: 'httd1', text: '今日已打卡，下次进入减载周，好好休整。' },
      { id: 'httd2', text: '今天完成得很稳，下回是轻重减载日，先恢复。' },
      { id: 'httd3', text: '今日已落盘，下节减载用来打磨动作，早点睡。' },
      { id: 'httd4', text: '今天任务已收工，下回减载轻松练，安心养神。' }
    ],
    homeComeback: [
      { id: 'hcb1', text: '欢迎回来，今天先按舒服的节奏找回手感。' },
      { id: 'hcb2', text: '隔了 {gapDays} 天重新开练，站上场就已经赢了。' },
      { id: 'hcb3', text: '停过几天很正常，今天重在唤醒肌肉，不硬顶。' },
      { id: 'hcb4', text: '回来就好，先把第一组做顺，状态会热起来。' },
      { id: 'hcb5', text: '久违的一练，热身多给两组，循序渐进。' },
      { id: 'hcb6', text: '隔了 {gapDays} 天回归，顺着体感来就是好训练。' },
      { id: 'hcb7', text: '重新踩回训练轨道，今天只求顺手不求蛮力。' },
      { id: 'hcb8', text: '好久不见，老规矩先把动作轨迹找回来。' }
    ],
    homeDeload: [
      { id: 'hdl1', text: '这周减载，重点放在发力轨迹，不抢重。' },
      { id: 'hdl2', text: '减载是为了下一轮更强，把每一组做干净。' },
      { id: 'hdl3', text: '轻重量周最适合打磨技术，控制好离心节奏。' },
      { id: 'hdl4', text: '给关节和神经系统喘口气，轻松收完这节。' },
      { id: 'hdl5', text: '减载日不看大重量，看动作质量和恢复感。' },
      { id: 'hdl6', text: '这周蓄力为主，练完应该比开练前更精神。' },
      { id: 'hdl7', text: '轻重慢做最见功底，享受这套丝滑节奏。' }
    ],
    homeNearGoal: [
      { id: 'hng1', text: '按目标完成{lift}，有机会解锁「{goalTitle}」。' },
      { id: 'hng2', text: '{lift}按计划达标，就有机会拿到「{goalTitle}」。' },
      { id: 'hng3', text: '今天{lift}达标，有望点亮「{goalTitle}」。' }
    ],
    homeNearCount: [
      { id: 'hng4', text: '先练{lift}，完成本次训练有望解锁「{goalTitle}」。' },
      { id: 'hng5', text: '从{lift}开始，离「{goalTitle}」还差一练。' }
    ],
    homeFirstPlan: [
      { id: 'hfp1', text: '计划第 1 练，先做{task}。' },
      { id: 'hfp2', text: '新计划第一项：{task}。' },
      { id: 'hfp3', text: '新周期起步，先练{task}。' },
      { id: 'hfp4', text: '首练不赶，先来{task}。' },
      { id: 'hfp5', text: '新计划开场：{task}。' }
    ],
    homeRegular: [
      { id: 'hreg1', text: '今天先练{task}。' },
      { id: 'hreg2', text: '热身后先做{task}。' },
      { id: 'hreg3', text: '今天 {total} 项，先练{task}。' },
      { id: 'hreg4', text: '准备好了吗？先来{task}。' },
      { id: 'hreg5', text: '第一项：{task}。' },
      { id: 'hreg6', text: '{task}，注意呼吸。' },
      { id: 'hreg7', text: '今天的开胃菜：{task}。' },
      { id: 'hreg8', text: '先看开场目标：{task}。' },
      { id: 'hreg9', text: '{task}，慢慢找节奏。' },
      { id: 'hreg10', text: '按课表来，先练{task}。' },
      { id: 'hreg11', text: '热好身再开始：{task}。' },
      { id: 'hreg12', text: '{task}，按自己的节奏来。' },
      { id: 'hreg13', text: '打头阵的是{task}。' },
      { id: 'hreg14', text: '一项项来，先做{task}。' }
    ],
    homeTimeMorning: [
      { id: 'htm1', text: '早安，热身后先练{task}。' },
      { id: 'htm2', text: '晨练第一项：{task}。' },
      { id: 'htm3', text: '早起开练，先来{task}。' }
    ],
    homeTimeNoon: [
      { id: 'htn1', text: '午间第一项：{task}。' },
      { id: 'htn2', text: '中午好，先练{task}。' }
    ],
    homeTimeEvening: [
      { id: 'hte1', text: '晚上好，先来{task}。' },
      { id: 'hte2', text: '晚练第一项：{task}。' },
      { id: 'hte3', text: '今晚开场练{task}。' }
    ],
    homeTimeNight: [
      { id: 'htl1', text: '夜练先做{task}，量力而行。' },
      { id: 'htl2', text: '夜深了，先按计划练{task}。' }
    ],

    // ---- 组间休息页 · 常规休息大池（42条通用 + 阶段 + 部位 + 切回，共 119 条）----
    restNormal: [
      { id: 'rn1', text: '深呼吸，把心率和气息稳下来。' },
      { id: 'rn2', text: '松一松肩膀和脖子，别把上一组紧张留着。' },
      { id: 'rn3', text: '喝一小口水，顺便在脑子里过一遍下组动作。' },
      { id: 'rn4', text: '组间休够了，下一组质量才会高。' },
      { id: 'rn5', text: '让神经系统缓一缓，下一组稳稳发力。' },
      { id: 'rn6', text: '呼吸放慢，吸气沉到腹腔，准备迎接下组。' },
      { id: 'rn7', text: '吐气比吸气更长一点，心率降得更快。' },
      { id: 'rn8', text: '这组已经记好，安心歇一会儿。' },
      { id: 'rn9', text: '第 {done} 组收得挺稳，保持这份控制感。' },
      { id: 'rn10', text: '趁休息复盘一下刚才的发力点准不准。' },
      { id: 'rn11', text: '组间时间留给自己，下一组不急。' },
      { id: 'rn12', text: '不用一直盯着倒计时，走两步放松更解乏。' },
      { id: 'rn13', text: '小口补水别猛灌，免得下组核心不好发力。' },
      { id: 'rn14', text: '刚才那组很扎实，喘匀了直接复制。' },
      { id: 'rn15', text: '肌肉正在回充能量，再给它一点时间。' },
      { id: 'rn16', text: '留意呼吸，感觉准备好了再继续。' },
      { id: 'rn17', text: '好的休息也是训练的一部分，不必赶秒。' },
      { id: 'rn18', text: '放松面部和牙关，上一组的紧绷全卸掉。' },
      { id: 'rn19', text: '已拿下 {done}/{sets} 组，节奏拿捏得很稳。' },
      { id: 'rn20', text: '脑海里预演一遍下组起手，上场会更顺。' },
      { id: 'rn21', text: '这组稳得像教科书，喝口水接着保持。' },
      { id: 'rn22', text: '稳住情绪不急躁，力量训练最怕抢节奏。' },
      { id: 'rn23', text: '感觉呼吸顺畅了，下组发力自然更干脆。' },
      { id: 'rn24', text: '还剩 {leftSets} 组，体力分配得刚刚好。' },
      { id: 'rn25', text: '鼻吸口呼三轮，你会发现累意散掉一大半。' },
      { id: 'rn26', text: '先让肩膀松一松，再准备第 {nextSet} 组。' },
      { id: 'rn27', text: '每次认真歇完，都是给下一组买保险。' },
      { id: 'rn28', text: '肩膀自然垂下，把刚才的酸胀慢慢散开。' },
      { id: 'rn29', text: '下组依然守住离心控制，不靠惯性弹起。' },
      { id: 'rn30', text: '这一组的有效容量已经吃进去了，干得漂亮。' },
      { id: 'rn31', text: '歇着的时候挺直背，呼吸通道会更舒展。' },
      { id: 'rn32', text: '别怀疑，认真组间休息的人进步都更快。' },
      { id: 'rn33', text: '换首提神的歌，马上准备{lift}第 {nextSet} 组。' },
      { id: 'rn34', text: '上组完成得很干净，下组照旧稳扎稳打。' },
      { id: 'rn35', text: '心率回落的过程，就是力量重新攒起来的时候。' },
      { id: 'rn36', text: '不追求喘着粗气硬上，稳稳拿捏才高级。' },
      { id: 'rn37', text: '抹把汗缓一缓，第 {nextSet} 组照样按目标走。' },
      { id: 'rn38', text: '休息也在计划里，放心歇会儿。' },
      { id: 'rn39', text: '每一组都在打磨神经募集，越做越稳。' },
      { id: 'rn40', text: '把注意力收回到呼吸上，下组专注度更高。' },
      { id: 'rn41', text: '刚才的节奏很舒服，{lift}今天状态在线。' },
      { id: 'rn42', text: '慢慢回血，第 {nextSet} 组目标 {target} 没难度。' }
    ],
    restNormalFirst: [
      { id: 'rnf1', text: '第 1 组顺滑落盘，今天重量和轨迹都很合手。' },
      { id: 'rnf2', text: '首组已经把状态点着了，歇匀准备第 2 组。' },
      { id: 'rnf3', text: '第一组摸清底细了，第 2 组可以发力更果断。' },
      { id: 'rnf4', text: '开张这组质量很稳，喝口水保持住手感。' },
      { id: 'rnf5', text: '首组启动最花心思，接下来会越做越顺。' },
      { id: 'rnf6', text: '第一组给整项定了好调子，放松等第 2 组。' },
      { id: 'rnf7', text: '感觉关节全热开了，第 2 组轨迹会更丝滑。' },
      { id: 'rnf8', text: '万事开头稳，缓口气迎接第 2 组。' },
      { id: 'rnf9', text: '第 1 组已入账，稍微回想下刚才哪里最顺手。' },
      { id: 'rnf10', text: '首组过关，心率落稳直接上第 2 组。' }
    ],
    restNormalBeforeLast: [
      { id: 'rnbl1', text: '下组就是最后 1 组了，把存货全留给它。' },
      { id: 'rnbl2', text: '只剩收官 1 组，歇满歇透再一鼓作气拿下。' },
      { id: 'rnbl3', text: '马上给{lift}收尾，深呼吸把状态调到最满。' },
      { id: 'rnbl4', text: '最后 1 组前别赶时间，恢复越足收得越漂亮。' },
      { id: 'rnbl5', text: '休息后是{lift}的最后一组。' },
      { id: 'rnbl6', text: '终点线就在眼前，下组守住动作绝不凑合。' },
      { id: 'rnbl7', text: '前面 {done} 组都稳过，末组顺势画个圆满句号。' },
      { id: 'rnbl8', text: '最后 1 组目标 {target}，喝口水准备稳稳收网。' },
      { id: 'rnbl9', text: '把今天对{lift}最好的专注度留给最后这组。' },
      { id: 'rnbl10', text: '就差这最后 1 组，喘匀了直接干脆拿下。' },
      { id: 'rnbl11', text: '末组前彻底放松肩背，起手时再一口气绷紧。' },
      { id: 'rnbl12', text: '收官战在即，用最稳的一组结束{lift}。' }
    ],
    restNormalBeforeAmrap: [
      { id: 'rnba1', text: '下组是冲刺组，多歇一会攒满电，放开拉满。' },
      { id: 'rnba2', text: '最后 1 组不设上限，先把呼吸彻底拉平。' },
      { id: 'rnba3', text: '冲刺组看的是扎实余量，动作品质永远排第一。' },
      { id: 'rnba4', text: '马上迎来{lift}末组冲刺，喝口水把专注度拉高。' },
      { id: 'rnba5', text: '把前面几组攒的节奏感，全兑现到下组冲刺里。' },
      { id: 'rnba6', text: '冲刺组前别赶时间，按实际次数记录。' },
      { id: 'rnba7', text: '下组冲刺留 1 下安全余量，既过瘾又稳妥。' },
      { id: 'rnba8', text: '休息后是冲刺组，目标 {target}，量力而行。' },
      { id: 'rnba9', text: '深吸两口气，下组{lift}看看今天能刷到几下。' },
      { id: 'rnba10', text: '末组冲刺在即，守住发力线，稳稳往上冲。' }
    ],
    restNormalDeload: [
      { id: 'rndl1', text: '减载周歇得轻松些，下组继续精雕动作细节。' },
      { id: 'rndl2', text: '轻重量最适合找发力感，呼吸平稳就能接着做。' },
      { id: 'rndl3', text: '这周重在养状态，把每一下都做得像示范视频。' },
      { id: 'rndl4', text: '减载日不追重量，注意动作节奏。' },
      { id: 'rndl5', text: '减载组间放空大脑，给神经系统彻底充个电。' },
      { id: 'rndl6', text: '动作干净比重量更值钱，下组继续稳控。' },
      { id: 'rndl7', text: '轻松恢复的一课，下组顺手把节奏打满。' },
      { id: 'rndl8', text: '蓄力期不急不躁，下组照样注重呼吸配合。' }
    ],
    restNormalLower: [
      { id: 'rnlw1', text: '站起来慢走几步抖松大腿，比坐着恢复快。' },
      { id: 'rnlw2', text: '下肢大肌群耗氧多，气息彻底匀了再进下组。' },
      { id: 'rnlw3', text: '轻轻晃松髋部和脚踝，下组蹲起轨迹会更顺。' },
      { id: 'rnlw4', text: '深呼吸放松腰背，下组起手记得脚掌抓地。' },
      { id: 'rnlw5', text: '腿有点发飘很正常，多给神经十几秒回血。' }
    ],
    restNormalPush: [
      { id: 'rnpu1', text: '甩松手腕和前臂，下组推起前先沉肩稳位。' },
      { id: 'rnpu2', text: '转两圈肩膀卸掉斜方紧张，下组发力更纯粹。' },
      { id: 'rnpu3', text: '把胸腔打开深吸气，下组推举路线会更稳。' },
      { id: 'rnpu4', text: '垂手放松三头和肩前束，别在组间一直架着。' },
      { id: 'rnpu5', text: '刚才推得很稳，歇好再把下组底部控制住。' }
    ],
    restNormalPull: [
      { id: 'rnpl1', text: '张合手掌甩松前臂，把握力留给下一组。' },
      { id: 'rnpl2', text: '拉类先松小臂，下组才能继续用背部主导发力。' },
      { id: 'rnpl3', text: '轻轻拉伸一下背阔，顺两口气准备第 {nextSet} 组。' },
      { id: 'rnpl4', text: '把手指完全放空几秒，握力恢复比你想得快。' },
      { id: 'rnpl5', text: '下组起拉记得先沉肩胛，背部泵感会更扎实。' }
    ],
    restNormalCore: [
      { id: 'rnco1', text: '用腹式呼吸把腹部彻底松开，别一直绷着。' },
      { id: 'rnco2', text: '站直舒展一下躯干，下组卷收更有张力。' },
      { id: 'rnco3', text: '核心小肌群恢复快，气顺了就能高质量开下组。' },
      { id: 'rnco4', text: '下组发力记得配吐气，别把脖子憋太紧。' },
      { id: 'rnco5', text: '刚才控得很稳，下组继续放慢回落节奏。' }
    ],
    restNormalCardio: [
      { id: 'rnca1', text: '有氧间歇，先把节奏放慢一些。' },
      { id: 'rnca2', text: '小口抿水润喉，把呼吸拉长到深而慢。' },
      { id: 'rnca3', text: '有氧还剩 {leftSets} 段，先调整呼吸。' },
      { id: 'rnca4', text: '休息一下，下一段{lift}目标 {target}。' },
      { id: 'rnca5', text: '第 {done} 段已记好，有氧间歇不用赶。' }
    ],
    restReturn: [
      { id: 'rret1', text: '回来啦，休息还没到点，再稳两口气。' },
      { id: 'rret2', text: '计时还在走，下一组是第 {nextSet} 组。' },
      { id: 'rret3', text: '组间休息中，{lift}已记 {done}/{sets} 组。' },
      { id: 'rret4', text: '先休息，下一组目标 {target}。' },
      { id: 'rret5', text: '还在休息，趁现在喝一小口水。' },
      { id: 'rret6', text: '第 {done} 组已记下，休息后接着练{lift}。' },
      { id: 'rret7', text: '倒计时还没结束，下一组不赶。' },
      { id: 'rret8', text: '趁休息，想想第 {nextSet} 组的起始位置。' },
      { id: 'rret9', text: '再歇一会儿，{lift}还剩 {leftSets} 组。' },
      { id: 'rret10', text: '休息计时中，可以先看看下组目标。' },
      { id: 'rret11', text: '我来看表，你先歇着。下组 {target}。' },
      { id: 'rret12', text: '休息结束后，轮到{lift}第 {nextSet} 组。' }
    ],

    // ---- 组间末 10 秒倒计时 ----
    restUrgentDeload: [
      { id: 'rud1', text: '休息快结束了，减载组关注动作节奏。' },
      { id: 'rud2', text: '减载日，下一组按计划轻松做。' },
      { id: 'rud3', text: '减载第 {nextSet} 组，不必额外加量。' }
    ],
    restUrgent: [
      { id: 'ru1', text: '准备上场，第 {nextSet} 组目标 {target}。' },
      { id: 'ru2', text: '还有几秒，收紧核心准备开第 {nextSet} 组。' },
      { id: 'ru3', text: '回到位置，第 {nextSet} 组按目标 {target} 稳推。' },
      { id: 'ru4', text: '休息快结束了，专注第 {nextSet} 组发力。' },
      { id: 'ru5', text: '调整站姿和支撑，第 {nextSet} 组马上开始。' },
      { id: 'ru6', text: '倒计时最后几秒，放下手机归位开练。' },
      { id: 'ru7', text: '深吸一口气，第 {nextSet} 组干脆利落拿下。' },
      { id: 'ru8', text: '时间差不多了，{lift}第 {nextSet} 组就位。' },
      { id: 'ru9', text: '收心入位，盯紧第 {nextSet} 组目标 {target}。' },
      { id: 'ru10', text: '倒计时还剩几秒，第 {nextSet} 组准备发车。' },
      { id: 'ru11', text: '第 {nextSet} 组快到了，留意起始位置。' },
      { id: 'ru12', text: '最后几秒调整呼吸，起手要稳不要急。' },
      { id: 'ru13', text: '回到发力位，把第 {nextSet} 组动作做干净。' },
      { id: 'ru14', text: '休息见底，锁好核心迎接第 {nextSet} 组。' },
      { id: 'ru15', text: '倒计时快结束了，第 {nextSet} 组目标 {target}。' },
      { id: 'ru16', text: '准备起手，把上一组的好手感续上。' },
      { id: 'ru17', text: '倒数几秒，集中精神拿下这 {target}。' },
      { id: 'ru18', text: '还有几秒，准备{lift}第 {nextSet} 组。' },
      { id: 'ru19', text: '先确认起始位置，第 {nextSet} 组快到了。' },
      { id: 'ru20', text: '计时将尽，稳住节奏把第 {nextSet} 组吃掉。' }
    ],
    restUrgentLast: [
      { id: 'rul1', text: '最后 1 组倒计时，收紧核心漂亮收尾。' },
      { id: 'rul2', text: '只剩最后 {target}，拿下来{lift}就收工。' },
      { id: 'rul3', text: '收官组上场，拿出今天最稳的一次发挥。' },
      { id: 'rul4', text: '最后 1 组马上开始，动作守住绝不散架。' },
      { id: 'rul5', text: '倒数几秒进末组，干脆利落给{lift}画句号。' },
      { id: 'rul6', text: '终点线前的最后 1 组，深吸一口气直接拿下。' },
      { id: 'rul7', text: '准备末组，{lift}目标 {target}。' },
      { id: 'rul8', text: '最后 1 组就位，用干净的节奏完美收网。' }
    ],
    restUrgentAmrap: [
      { id: 'rua1', text: '冲刺组倒计时，守住动作底线尽量多做。' },
      { id: 'rua2', text: '最后这组不设上限，深吸气放开拉满。' },
      { id: 'rua3', text: '休息将结束，{lift}冲刺组按实际次数记。' },
      { id: 'rua4', text: '冲刺组上场，稳住轨迹多抠出一两下。' },
      { id: 'rua5', text: '全副精神收回来，末组冲刺看看今天上限。' },
      { id: 'rua6', text: '准备冲刺，记住核心全程锁紧，稳中求多。' },
      { id: 'rua7', text: '最燃的一组来了，第 {nextSet} 组上场检验实力。' },
      { id: 'rua8', text: '末组冲刺就位，做到留 1 下余量漂亮收官。' }
    ],
    restUrgentCardio: [
      { id: 'ruc1', text: '准备出发，第 {nextSet} 组目标 {target}。' },
      { id: 'ruc2', text: '休息快结束了，准备接上下一段有氧。' },
      { id: 'ruc3', text: '还有几秒，调整呼吸准备继续。' },
      { id: 'ruc4', text: '间歇快结束了，接下来是第 {nextSet} 段有氧。' },
      { id: 'ruc5', text: '倒数几秒，下一段从舒服的节奏开始。' },
      { id: 'ruc6', text: '回到节奏里，下一段目标 {target} 稳稳拿下。' },
      { id: 'ruc7', text: '深吸一口气，准备顺滑接上下一段。' },
      { id: 'ruc8', text: '间歇将结束，下一段记实际时长。' }
    ],

    // ---- 单动作完成 / 进阶 / 回调 / 未完成（70条）----
    exUpgrade: [
      { id: 'eu1', text: '稳！下次{lift}直接上到 {nextWeight} kg。' },
      { id: 'eu2', text: '这组质量够硬，下次如期加到 {nextWeight} kg。' },
      { id: 'eu3', text: '突破达成，{lift}下次正式解锁 {nextWeight} kg。' },
      { id: 'eu4', text: '干得漂亮，重量稳步走高，下次 {nextWeight} kg。' },
      { id: 'eu5', text: '实打实的进步，下次{lift}升级到 {nextWeight} kg。' },
      { id: 'eu6', text: '力量又长一截，{nextWeight} kg 下次见。' },
      { id: 'eu7', text: '拿捏得很轻松，下回{lift}往 {nextWeight} kg 迈进。' },
      { id: 'eu8', text: '这重量已经装不下你了，下次直接 {nextWeight} kg。' },
      { id: 'eu9', text: '稳稳达标，{lift}下节顺利升档 {nextWeight} kg。' },
      { id: 'eu10', text: '每次加片都是勋章，下次挑战 {nextWeight} kg。' },
      { id: 'eu11', text: '动作干脆容量扎实，{nextWeight} kg 实至名归。' },
      { id: 'eu12', text: '力量曲线又抬头了，下回{lift}上 {nextWeight} kg。' },
      { id: 'eu13', text: '漂亮收官，铁片已经替你准备到 {nextWeight} kg。' },
      { id: 'eu14', text: '今天这表现配得上加重，下次 {nextWeight} kg。' },
      { id: 'eu15', text: '顺利通关本档位，下节{lift}开 {nextWeight} kg。' },
      { id: 'eu16', text: '稳中有进，下回带着好状态上 {nextWeight} kg。' }
    ],
    exSteady: [
      { id: 'es1', text: '节奏很稳，这几组有效容量都吃下来了。' },
      { id: 'es2', text: '动作收得扎实，继续把状态带到下一项。' },
      { id: 'es3', text: '稳扎稳打，这一项按计划圆满完成。' },
      { id: 'es4', text: '表现很稳，维持住这个重量控制感就对了。' },
      { id: 'es5', text: '高质量收尾，喝口水准备切下一个动作。' },
      { id: 'es6', text: '每一组都没糊弄，这份积累都会算数。' },
      { id: 'es7', text: '{lift}稳稳落袋，整套发力轨迹很干净。' },
      { id: 'es8', text: '没有花哨动作，全是实打实的有效组。' },
      { id: 'es9', text: '这项收得很利落，喘口气切换下一关。' },
      { id: 'es10', text: '控制感越来越好，下一次会更轻松。' },
      { id: 'es11', text: '{lift}打卡成功，基本功又夯实了一层。' },
      { id: 'es12', text: '稳住这份节奏，力量都是这样一点点磨出来的。' },
      { id: 'es13', text: '全组在线没掉链子，漂亮交卷。' },
      { id: 'es14', text: '干脆利落收完{lift}，喝口水继续推进。' },
      { id: 'es15', text: '这几组做得很老道，肌肉刺激给够了。' },
      { id: 'es16', text: '按部就班完成{lift}，今天的执行力满分。' }
    ],
    exDeload: [
      { id: 'ed1', text: '减载组收得干净，好状态留给下一周。' },
      { id: 'ed2', text: '轻重打磨技术，这几组完成度很舒服。' },
      { id: 'ed3', text: '恢复节奏拿捏得不错，继续轻松推进。' },
      { id: 'ed4', text: '{lift}减载收官，动作流畅度明显更丝滑。' },
      { id: 'ed5', text: '这几组收放自如，身体越练越松快。' },
      { id: 'ed6', text: '轻重量练出高质量，这就是减载的意义。' },
      { id: 'ed7', text: '技术细节全部到位，轻松切下一项。' }
    ],
    exCardio: [
      { id: 'ec1', text: '有氧时长达标，心肺底子又厚了一层。' },
      { id: 'ec2', text: '稳稳跑完这段心肺，恢复能力会跟着涨。' },
      { id: 'ec3', text: '有氧收官，让呼吸慢慢平复下来。' },
      { id: 'ec4', text: '心肺任务顺利交卷，慢走两分钟拉伸更好。' },
      { id: 'ec5', text: '配速和耐力都在线，这段有氧很值。' },
      { id: 'ec6', text: '有氧坚持下来了，组间恢复速度会越来越快。' },
      { id: 'ec7', text: '汗出得很透，记得小口补水补电解质。' }
    ],
    exStageChange: [
      { id: 'esc1', text: '没拉满很正常，下次切到 {nextStage} 换节奏冲。' },
      { id: 'esc2', text: '卡在临界点说明强度够了，下次用 {nextStage} 破局。' },
      { id: 'esc3', text: '按计划切到 {nextStage}，这是科学进阶，不是退步。' },
      { id: 'esc4', text: '这一阶潜能已经挖深了，下回 {nextStage} 重新发力。' },
      { id: 'esc5', text: '碰壁正好换挡，下次用 {nextStage} 继续往上顶。' },
      { id: 'esc6', text: '已记录真实表现，下节切 {nextStage} 会顺很多。' },
      { id: 'esc7', text: '敢于如实记未满，按计划进 {nextStage} 才是高手。' },
      { id: 'esc8', text: '强度已经摸到边了，下回 {nextStage} 蓄力再破。' }
    ],
    exReset: [
      { id: 'er1', text: '主动退一档到 {nextWeight} kg 蓄力，下轮冲更高。' },
      { id: 'er2', text: '回调重量是为了消疲劳，回头再把这关吃掉。' },
      { id: 'er3', text: '懂得顺势减重蓄力，才是长期变强的节奏。' },
      { id: 'er4', text: '退到 {nextWeight} kg 重新起跑，动作会比上次更稳。' },
      { id: 'er5', text: '短暂回调不是倒退，是给下一次破纪录腾助跑。' },
      { id: 'er6', text: '下节从 {nextWeight} kg 重建势能，很快就会冲回来。' },
      { id: 'er7', text: '把疲劳清一清，{nextWeight} kg 重新把节奏打顺。' }
    ],
    exMiss: [
      { id: 'em1', text: '今天状态偏紧很正常，如实记下就是好训练。' },
      { id: 'em2', text: '不是每天都在峰值，能顶完这几组已经很棒。' },
      { id: 'em3', text: '身体今天给了反馈，稳住呼吸，别和自己较劲。' },
      { id: 'em4', text: '记下真实数据比硬凑次数更重要，下次再来。' },
      { id: 'em5', text: '谁都有手感偏沉的一天，安全收尾最明智。' },
      { id: 'em6', text: '把这组经验记在本机，睡眠补足下回就能过。' },
      { id: 'em7', text: '不硬借力、不赌受伤，这份克制比多做两下珍贵。' },
      { id: 'em8', text: '今天先记到这，喝口水调整心态切下一项。' },
      { id: 'em9', text: '低谷日也能坚持到场，本身就已经赢了大多数人。' }
    ],

    // ---- 练后庆祝过场 ----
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
      { id: 'cp6', text: '状态拉满，{prLift}刷新最好成绩' },
      { id: 'cp7', text: '高光时刻，{prLift}正式写下新纪录' },
      { id: 'cp8', text: '今天值得记一笔，{prLift}成功破新高' }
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
      { id: 'ca5', text: '进步看得见，下次有 {adds} 项上新重' },
      { id: 'ca6', text: '实打实涨力量，今天拿下 {adds} 项升档' },
      { id: 'ca7', text: '铁片又加厚了，{adds} 个动作顺利进阶' },
      { id: 'ca8', text: '满载而归，{adds} 项动作下回见新重' }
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
      { id: 'cs6', text: '全套动作收官，好好恢复' },
      { id: 'cs7', text: '第 #{seq} 练稳健入账，今晚安心干饭' },
      { id: 'cs8', text: '打卡收工，肌肉接下来交给吃睡去长' },
      { id: 'cs9', text: '踏实练完这一课，状态越来越稳' },
      { id: 'cs10', text: '整节清盘完毕，洗个热水澡好好歇着' },
      { id: 'cs11', text: '第 #{seq} 练交卷，长期主义又进一格' },
      { id: 'cs12', text: '今天执行得很到位，下节训练见' }
    ]
  };

  function choose(picker, bucket, key, pool, vars) {
    var p = picker || sharedPicker;
    var item = p.pick(bucket, key, pool);
    return { id: item.id, bucket: bucket, text: fill(item.text, vars) };
  }

  /**
   * 1. 今日列表页开场白
   * ctx: { vm, focusItem, started, ready, date, totalRecords, progRecords, lastDate, badges, nowMs, shanghai, picker }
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
      var rReady = choose(picker, 'homeReady', date + '|' + day + '|ready', POOLS.homeReady, {});
      return { text: rReady.text, mood: 'idle', bucket: rReady.bucket, id: rReady.id };
    }
    if (ctx.started) {
      var done = Number(focus && focus.done) || 0;
      var sets = Number(focus && focus.sets) || 0;
      var retSuffix = ctx.returning ? ('|ret|' + (ctx.returnSeq || 1)) : '';
      if (focus && !focus.skip && !focus.logged && done > 0 && sets > 0 && done < sets) {
        var nextSet = done + 1;
        var partVars = {
          lift: shortLift(focus.name), done: done, sets: sets, nextSet: nextSet, leftSets: sets - done
        };
        var partKey = date + '|' + day + '|' + focus.slotId + '|' + done + retSuffix;
        var cardio = !!(focus.isCardio || focus.inputType === 'cardio');
        var isFocusAmrapNext = !vm.deload && !cardio && (focus.dots || focus.inputType
          ? SetLog.isAmrapIndex(focus, done) : nextSet === sets && focus.amrap);
        if (ctx.returning && ctx.restSeconds > 0) {
          return restLine({
            date: date, day: day, slotId: focus.slotId, doneIndex: done, totalSets: sets,
            liftName: focus.name, isCardio: cardio, deload: vm.deload, isAmrapNext: isFocusAmrapNext,
            targetText: SetLog.targetOf(focus, done).text, unitWord: cardio ? '分钟' : '次',
            urgent: ctx.restSeconds <= 10, returning: true, returnSeq: ctx.returnSeq, picker: picker
          });
        }
        if (cardio || vm.deload) {
          var special = cardio ? 'homeStartedPartialCardio' : 'restNormalDeload';
          var rSpecial = choose(picker, special, partKey, POOLS[special], partVars);
          return { text: rSpecial.text, mood: 'idle', bucket: rSpecial.bucket, id: rSpecial.id };
        }
        if (isFocusAmrapNext) {
          var rAmp = choose(picker, 'homeStartedPartialAmrap', partKey + '|amrap', POOLS.homeStartedPartialAmrap, partVars);
          return { text: rAmp.text, mood: 'idle', bucket: rAmp.bucket, id: rAmp.id };
        }
        if (nextSet === sets) {
          var rLst = choose(picker, 'homeStartedPartialLast', partKey + '|last', POOLS.homeStartedPartialLast, partVars);
          return { text: rLst.text, mood: 'idle', bucket: rLst.bucket, id: rLst.id };
        }
        if (ctx.returning) {
          var rRet = choose(picker, 'homeReturn', partKey, POOLS.homeReturn, partVars);
          return { text: rRet.text, mood: 'idle', bucket: rRet.bucket, id: rRet.id };
        }
        var partPool = POOLS.homeStartedPartial.slice();
        var mv = inferMovement(focus.name, cardio);
        if (mv === 'lower') partPool = POOLS.homeStartedPartialLower.concat(partPool);
        else if (mv === 'push') partPool = POOLS.homeStartedPartialPush.concat(partPool);
        else if (mv === 'pull') partPool = POOLS.homeStartedPartialPull.concat(partPool);
        else if (mv === 'core') partPool = POOLS.homeStartedPartialCore.concat(partPool);
        else if (mv === 'cardio') partPool = POOLS.homeStartedPartialCardio.concat(partPool);
        if (done === 1) partPool = POOLS.homeStartedPartialFirst.concat(partPool);
        else if (sets >= 4 && done >= Math.ceil(sets / 2)) partPool = POOLS.homeStartedPartialHalf.concat(partPool);
        var rPart = choose(picker, 'homeStartedPartial', partKey, partPool, partVars);
        return { text: rPart.text, mood: 'idle', bucket: rPart.bucket, id: rPart.id };
      }
      var filled = Number(vm.filled) || 0;
      var total = Number(vm.total) || ((vm.items && vm.items.length) || 0);
      var nextKey = date + '|' + day + '|' + filled + '|' + (targetIt ? targetIt.slotId : '') + retSuffix;
      if (targetIt && (targetIt.isCardio || targetIt.inputType === 'cardio' || vm.deload)) {
        var nextBucket = vm.deload ? 'homeNextDeload' : 'homeNextCardio';
        var task = choose(picker, nextBucket, nextKey, POOLS[nextBucket], { task: openingTask(targetIt) });
        return { text: task.text, mood: 'idle', bucket: task.bucket, id: task.id };
      }
      var nextName = shortLift(targetIt && targetIt.name);
      var nextLoad = loadPhrase(targetIt);
      var poolS = POOLS.homeStartedNext.slice();
      if (total > 1 && total - filled === 1) poolS = POOLS.homeStartedLast.concat(poolS);
      else if (total >= 3 && filled >= Math.ceil(total / 2)) poolS = POOLS.homeStartedHalf.concat(poolS);
      var rNext = choose(picker, 'homeStartedNext', nextKey, poolS, {
        filled: filled, total: total, lift: nextName, load: nextLoad
      });
      return { text: rNext.text, mood: 'idle', bucket: rNext.bucket, id: rNext.id };
    }

    if (ctx.trainedToday) {
      var prevVars = {
        day: day,
        focus: dayFocus(vm.dayName || day),
        lift: shortLift(targetIt && targetIt.name),
        load: loadPhrase(targetIt)
      };
      if (vm.deload) {
        var rTtd = choose(picker, 'homeTrainedTodayDeload', date + '|' + day + '|nextpreview-dl', POOLS.homeTrainedTodayDeload, prevVars);
        return { text: rTtd.text, mood: 'idle', bucket: rTtd.bucket, id: rTtd.id };
      }
      var rTt = choose(picker, 'homeTrainedToday', date + '|' + day + '|nextpreview', POOLS.homeTrainedToday, prevVars);
      return { text: rTt.text, mood: 'idle', bucket: rTt.bucket, id: rTt.id };
    }

    var totalRecords = Number(ctx.totalRecords) || 0;
    if (totalRecords === 0) {
      return { text: '练完一组，再点亮对应组。', mood: 'idle', bucket: 'homeFirstEver', id: 'onboard' };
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

    var leadVars = {
      task: openingTask(targetIt),
      total: Number(vm.total) || ((vm.items && vm.items.length) || 0)
    };

    if (progRecords === 0) {
      var rFp = choose(picker, 'homeFirstPlan', date + '|' + day + '|fp', POOLS.homeFirstPlan, leadVars);
      return { text: rFp.text, mood: 'idle', bucket: rFp.bucket, id: rFp.id };
    }

    var ng = reachableGoal(ctx.badges, lead);
    if (ng) {
      var bucket = ng.strength ? 'homeNearGoal' : 'homeNearCount';
      var rNg = choose(picker, bucket, date + '|' + day + '|' + ng.id, POOLS[bucket], {
        goalTitle: ng.title, lift: shortLift(lead.name)
      });
      return { text: rNg.text, mood: 'idle', bucket: rNg.bucket, id: rNg.id };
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
   * ctx: { date, day, slotId, doneIndex, nextSet, totalSets, liftName, targetText, unitWord, isCardio, isAmrapNext, deload, urgent, returning, returnSeq, picker }
   */
  function restLine(ctx) {
    ctx = ctx || {};
    var picker = ctx.picker || sharedPicker;
    var done = Number(ctx.doneIndex) || 0;
    var nextSet = Number(ctx.nextSet) || (done + 1);
    var totalSets = Number(ctx.totalSets) || 0;
    var isLastNext = totalSets > 1 && nextSet === totalSets;
    var isAmrapNext = !ctx.deload && !!ctx.isAmrapNext;
    var phase = ctx.urgent ? 'urgent' : 'normal';
    var retSuffix = ctx.returning ? ('|ret|' + (ctx.returnSeq || 1)) : '';
    var key = (ctx.date || '') + '|' + (ctx.day || '') + '|' + (ctx.slotId || '') + '|' + done + '|' + phase + retSuffix;
    var target = (ctx.targetText || '') + (ctx.unitWord ? (' ' + ctx.unitWord) : '');
    var vars = {
      lift: shortLift(ctx.liftName),
      done: done,
      sets: totalSets || Math.max(nextSet, done + 1),
      nextSet: nextSet,
      leftSets: totalSets > done ? (totalSets - done) : 1,
      target: target.trim()
    };

    if (ctx.deload && !ctx.isCardio) {
      var dl = ctx.urgent ? 'restUrgentDeload' : 'restNormalDeload';
      var rDl = choose(picker, dl, key, POOLS[dl], vars);
      return { text: rDl.text, mood: ctx.urgent ? 'listen' : 'idle', bucket: rDl.bucket, id: rDl.id };
    }
    if (ctx.urgent) {
      if (ctx.isCardio) {
        var rUc = choose(picker, 'restUrgentCardio', key, POOLS.restUrgentCardio, vars);
        return { text: rUc.text, mood: 'listen', bucket: rUc.bucket, id: rUc.id };
      }
      if (isAmrapNext) {
        var rUa = choose(picker, 'restUrgentAmrap', key + '|amrap', POOLS.restUrgentAmrap, vars);
        return { text: rUa.text, mood: 'listen', bucket: rUa.bucket, id: rUa.id };
      }
      if (isLastNext) {
        var rUl = choose(picker, 'restUrgentLast', key + '|last', POOLS.restUrgentLast, vars);
        return { text: rUl.text, mood: 'listen', bucket: rUl.bucket, id: rUl.id };
      }
      var rU = choose(picker, 'restUrgent', key, POOLS.restUrgent, vars);
      return { text: rU.text, mood: 'listen', bucket: rU.bucket, id: rU.id };
    }

    if (ctx.isCardio) {
      var rNc = choose(picker, 'restNormalCardio', key, POOLS.restNormalCardio, vars);
      return { text: rNc.text, mood: 'idle', bucket: rNc.bucket, id: rNc.id };
    }
    if (isAmrapNext) {
      var rNa = choose(picker, 'restNormalBeforeAmrap', key + '|amrap', POOLS.restNormalBeforeAmrap, vars);
      return { text: rNa.text, mood: 'idle', bucket: rNa.bucket, id: rNa.id };
    }
    if (isLastNext) {
      var rNl = choose(picker, 'restNormalBeforeLast', key + '|last', POOLS.restNormalBeforeLast, vars);
      return { text: rNl.text, mood: 'idle', bucket: rNl.bucket, id: rNl.id };
    }

    if (ctx.returning) {
      var rRt = choose(picker, 'restReturn', key, POOLS.restReturn, vars);
      return { text: rRt.text, mood: 'idle', bucket: rRt.bucket, id: rRt.id };
    }
    var nPool = POOLS.restNormal.slice();
    var mv = inferMovement(ctx.liftName, !!ctx.isCardio);
    if (mv === 'lower') nPool = POOLS.restNormalLower.concat(nPool);
    else if (mv === 'push') nPool = POOLS.restNormalPush.concat(nPool);
    else if (mv === 'pull') nPool = POOLS.restNormalPull.concat(nPool);
    else if (mv === 'core') nPool = POOLS.restNormalCore.concat(nPool);
    if (done === 1) nPool = POOLS.restNormalFirst.concat(nPool);
    var rN = choose(picker, 'restNormal', key, nPool, vars);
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

    var nb = hl && hl.newBadges && hl.newBadges[0];
    if (nb && nb.title) {
      var rB = choose(picker, 'celBadge', recId + '|badge|' + nb.id, POOLS.celBadge, { badgeTitle: nb.title });
      return { headline: rB.text, subline: subline, levelUp: true, mood: 'surprise', bucket: rB.bucket, id: rB.id };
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
    inferMovement: inferMovement,
    timeBucket: timeBucket,
    loadPhrase: loadPhrase,
    daysBetween: daysBetween,
    homeLine: homeLine,
    restLine: restLine,
    exerciseLine: exerciseLine,
    celebrateLine: celebrateLine
  };
});
