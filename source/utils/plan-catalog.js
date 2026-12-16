// 公开计划目录。先于 engine.js 加载；只存模板，不读取档案、不保存匹配状态。
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlanCatalog = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var goals = {
    fat_loss: '减脂与体重管理', muscle_gain: '增肌与健康增重', reshape: '身材塑形',
    posture: '躯干与肩背控制', health: '恢复训练习惯', strength: '提升力量'
  };
  // 浏览方向只决定显示顺序。保留具体诉求，避免「胸肩背」退化成任意增肌计划。
  var intents = {
    fat: { label: '减脂', goal: 'fat_loss', why: '减脂期间，用全身力量训练维持肌肉和力量。' },
    muscle: { label: '增肌', goal: 'muscle_gain', why: '想增肌，先稳定完成每组次数，再逐步增加训练量。' },
    strength: { label: '力量', goal: 'strength', why: '想提高力量，每周重复练习主要动作，记录重量和次数。' },
    health: { label: '恢复习惯', goal: 'health', why: '先从每周两练恢复习惯，两次之间留一天休息。' },
    upper: { label: '胸肩背', goal: 'muscle_gain', part: ['胸肌', '肩背'], why: '这一周同时安排胸部推举、肩部和背部练习。' },
    hips: { label: '臀腿', goal: 'reshape', part: '臀腿', why: '每周两次以上练臀腿，分别练蹲起和伸髋。' },
    back: { label: '肩背', goal: 'reshape', part: '肩背', why: '每周多次练划船和肩部动作，重点在肩背。' },
    core: { label: '腰腹', goal: 'reshape', part: '腰腹', why: '用死虫式和鸟狗式练习四肢移动时保持躯干稳定。' },
    posture: { label: '体态', goal: 'posture', part: '肩背', why: '从肩背发力和躯干稳定练起，练习控制身体。' }
  };
  var experience = ['零基础', '初学者', '有经验', '高阶训练者'];
  var regular = experience.slice(1), advanced = experience.slice(2);
  var simple = ['健身房', '在家'], gym = ['健身房'];
  var equipment = ['器械', '哑铃', '杠铃', '单杠'];
  function filter(key, label, values, format) {
    return { key: key, label: label, options: values.map(function (value) {
      return { value: value, label: format ? format(value) : value };
    }) };
  }
  var filters = [
    filter('goal', '训练目标', Object.keys(goals), function (k) { return goals[k]; }),
    filter('experience', '适合人群', experience),
    filter('place', '场地', simple),
    filter('equipment', '器材', equipment, function (e) { return e === '器械' ? '固定器械' : e; }),
    filter('frequency', '每周频次', [2, 3, 4, 5, 6], function (n) { return '每周 ' + n + ' 练'; }),
    filter('minutes', '单次时长', [20, 25, 30, 45, 60, 75], function (n) { return n + ' 分钟内'; }),
    filter('part', '重点部位', ['全身', '肩背', '胸肌', '臀腿', '腰腹', '手臂']),
    filter('type', '训练类型', ['力量训练', '身体控制'])
  ];

  // 只列本目录使用的标准动作。初始档位与进阶步幅分别维护；个人器材由引擎在建计划时校准。
  var exercises = Object.create(null);
  function register(names, role, equip, weight, step) {
    names.split(' ').forEach(function (name) {
      exercises[name] = { role: role, equip: equip, weight: weight, step: step };
    });
  }
  register('肩背活动 跪姿俯卧撑 俯卧撑', 'assist', '自重', 0, 0);
  register('鸟狗式 站姿提踵 臀桥 死虫式 卷腹', 'accessory', '自重', 0, 0);
  register('高脚杯深蹲 哑铃罗马尼亚硬拉 哑铃俯身划船 站姿哑铃推肩 哑铃分腿蹲', 'assist', '哑铃', 1, 2);
  register('反向飞鸟 锤式弯举', 'accessory', '哑铃', 1, 1);
  register('腿举 坐姿器械推胸 坐姿器械推肩', 'assist', '器械', 2.5, 5);
  register('坐姿划船 高位下拉 胸部支撑划船', 'assist', '器械', 2.5, 2.5);
  register('坐姿腿弯举 面拉 绳索夹胸', 'accessory', '器械', 2.5, 2.5);
  register('腿外展 提踵 蝴蝶机反向飞鸟', 'accessory', '器械', 2.5, 5);
  register('杠铃深蹲', 'main', '杠铃', 10, 2.5);
  register('臀推 罗马尼亚硬拉', 'assist', '杠铃', 10, 2.5);
  var lifts = { 杠铃深蹲: 'squat' };

  var plans = [], weeks = Object.create(null);
  // 每行是固定训练日：[日名, [动作, 组数, 最少次数, 最多次数, 组间秒数], ...]。
  // 时长按一周较长的一练预留，包括组间休息、准备与换动作。周频次和器材从整周内容取得。
  function plan(id, name, blurb, targets, audience, places, minutes, parts, type, easier, week) {
    var names = [];
    week.forEach(function (day) {
      day.slice(1).forEach(function (row) {
        if (names.indexOf(row[0]) < 0) names.push(row[0]);
      });
    });
    weeks[id] = week;
    plans.push({
      id: id, name: name, blurb: blurb, goals: targets, focus: targets[0], progression: 'dual',
      days: '每周 ' + week.length + ' 练', frequency: week.length, minutes: minutes,
      experience: audience, place: places, part: parts,
      equipment: equipment.filter(function (eq) { return names.some(function (n) { return exercises[n].equip === eq; }); }),
      type: type, easier: easier, keywords: names
    });
  }

  plan('machine_two', '固定器械全身入门', '每次四个动作。先练腿举、推胸和划船，第二练换成下拉和推肩，两天都练到上下肢。',
    ['muscle_gain', 'strength', 'health', 'fat_loss'], experience, gym, 30, ['全身'], '力量训练', '腿举机被占用时，可先练推胸，或换成徒手深蹲。', [
      ['腿举与推胸', ['腿举', 3, 8, 12, 105], ['坐姿器械推胸', 3, 8, 12, 90], ['坐姿划船', 3, 8, 12, 90], ['坐姿腿弯举', 3, 10, 15, 60]],
      ['下拉与推肩', ['高位下拉', 3, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['腿举', 3, 10, 15, 90], ['提踵', 3, 10, 15, 60]]
    ]);
  plan('db_two', '一对哑铃练全身', '不用训练凳。第一练从高脚杯深蹲开始，第二练用哑铃硬拉练臀腿后侧，两天都安排划船。',
    ['muscle_gain', 'strength', 'health', 'fat_loss'], experience, simple, 25, ['全身'], '力量训练', '深蹲可先徒手做，跪姿俯卧撑可换成靠墙俯卧撑。', [
      ['蹲与推', ['高脚杯深蹲', 3, 8, 12, 90], ['站姿哑铃推肩', 3, 8, 10, 90], ['哑铃俯身划船', 3, 8, 12, 75], ['臀桥', 2, 10, 15, 60]],
      ['髋与拉', ['哑铃罗马尼亚硬拉', 3, 8, 12, 90], ['哑铃俯身划船', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 12, 75], ['锤式弯举', 2, 10, 15, 60]]
    ]);
  plan('db_strength', '哑铃基础力量', '三次分别先练深蹲、推肩和髋铰链，用较低次数练稳定发力。',
    ['strength', 'muscle_gain'], regular, simple, 30, ['全身'], '力量训练', '高脚杯深蹲可改为徒手深蹲，俯卧撑可改跪姿。', [
      ['蹲起发力', ['高脚杯深蹲', 4, 5, 8, 120], ['哑铃俯身划船', 3, 6, 8, 105], ['俯卧撑', 3, 5, 8, 90], ['死虫式', 2, 6, 10, 60]],
      ['推举发力', ['站姿哑铃推肩', 4, 5, 8, 120], ['哑铃分腿蹲', 3, 5, 8, 105], ['反向飞鸟', 3, 10, 12, 75], ['鸟狗式', 2, 6, 8, 60]],
      ['髋部发力', ['哑铃罗马尼亚硬拉', 4, 5, 8, 120], ['哑铃俯身划船', 4, 6, 8, 105], ['俯卧撑', 3, 5, 8, 90]]
    ]);
  plan('hips_db', '哑铃臀腿训练', '两次臀腿训练分别侧重深蹲和硬拉，中间穿插一次上肢与核心训练。',
    ['reshape', 'muscle_gain'], regular, simple, 30, ['臀腿'], '力量训练', '分腿蹲不稳时先去掉哑铃，扶墙浅蹲。', [
      ['深蹲与臀桥', ['高脚杯深蹲', 4, 8, 12, 90], ['哑铃分腿蹲', 3, 6, 8, 90], ['臀桥', 3, 12, 15, 60], ['站姿提踵', 3, 12, 15, 60]],
      ['上身与核心', ['哑铃俯身划船', 4, 8, 12, 90], ['站姿哑铃推肩', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 10, 75], ['死虫式', 3, 8, 10, 60]],
      ['髋与腿后侧', ['哑铃罗马尼亚硬拉', 4, 8, 12, 105], ['高脚杯深蹲', 3, 10, 12, 90], ['臀桥', 3, 10, 15, 75], ['鸟狗式', 3, 6, 10, 60]]
    ]);
  plan('hips_gym', '杠铃臀推与深蹲', '两次臀腿练习分别侧重臀推和深蹲，配一次上肢推拉。',
    ['reshape', 'muscle_gain', 'strength'], advanced, gym, 45, ['臀腿'], '力量训练', '臀推先改为徒手臀桥，深蹲可换腿举。', [
      ['臀推与腿后侧', ['臀推', 4, 6, 10, 135], ['罗马尼亚硬拉', 3, 8, 10, 120], ['坐姿腿弯举', 3, 10, 15, 90], ['腿外展', 3, 12, 15, 75], ['提踵', 3, 12, 15, 60]],
      ['背与胸肩', ['坐姿划船', 4, 8, 12, 105], ['坐姿器械推胸', 4, 8, 12, 105], ['高位下拉', 3, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['面拉', 3, 12, 15, 60]],
      ['深蹲与外展', ['杠铃深蹲', 4, 6, 10, 150], ['臀推', 3, 8, 12, 105], ['腿举', 3, 10, 12, 105], ['腿外展', 3, 12, 15, 60], ['卷腹', 3, 10, 15, 60]]
    ]);
  plan('upper_gym', '器械胸肩背训练', '从坐姿推胸和划船开始，再用下拉和推肩练不同方向的推拉。三练以上肢为主。',
    ['reshape', 'muscle_gain', 'posture'], regular, gym, 30, ['肩背', '胸肌'], '力量训练', '夹胸可换成坐姿器械推胸，减小手臂后展幅度。', [
      ['胸与背', ['坐姿器械推胸', 3, 8, 12, 90], ['坐姿划船', 3, 8, 12, 90], ['绳索夹胸', 3, 10, 15, 60], ['面拉', 3, 12, 15, 60]],
      ['背与肩', ['高位下拉', 4, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['蝴蝶机反向飞鸟', 3, 10, 15, 60], ['死虫式', 3, 8, 10, 60]],
      ['肩胛与推拉', ['胸部支撑划船', 4, 8, 12, 90], ['坐姿器械推胸', 3, 10, 12, 90], ['面拉', 3, 10, 15, 60], ['卷腹', 3, 10, 15, 60]]
    ]);
  plan('posture_db', '哑铃肩背与核心', '用轻哑铃练划船和后展，三次训练都安排死虫式或鸟狗式，练习躯干稳定。',
    ['posture', 'reshape'], regular, simple, 20, ['肩背', '腰腹'], '身体控制', '反向飞鸟先不拿哑铃，俯身时只向前倾一点。', [
      ['肩胛与划船', ['肩背活动', 2, 8, 12, 45], ['哑铃俯身划船', 3, 8, 12, 90], ['反向飞鸟', 2, 10, 15, 60], ['死虫式', 3, 6, 10, 60]],
      ['髋部与躯干', ['哑铃罗马尼亚硬拉', 3, 8, 10, 90], ['鸟狗式', 3, 6, 10, 60], ['臀桥', 3, 10, 15, 60]],
      ['推拉协调', ['哑铃俯身划船', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 10, 75], ['反向飞鸟', 2, 10, 15, 60], ['鸟狗式', 2, 6, 10, 60]]
    ]);

  function days(id) {
    return (weeks[id] || []).map(function (day, i) {
      var dayId = 'ABCDEF'[i];
      return { id: dayId, name: day[0], slots: day.slice(1).map(function (row, j) {
        var name = row[0], ex = exercises[name];
        return {
          id: id + '_' + dayId + (j + 1), name: name, role: ex.role, equip: ex.equip, lift: lifts[name] || null,
          init: { type: 'fixed', value: ex.weight }, step: null, roundProg: false, noRotate: true,
          prog: 'dual',
          scheme: { sets: row[1], repMin: row[2], repMax: row[3], rest: row[4], step: ex.step, weight: ex.weight }
        };
      }) };
    });
  }

  // 原有计划的名称、标识、简介、周次与训练内容仍由 engine 提供。这里只补充统一检索信息。
  var classic = Object.create(null);
  function describe(id, targets, audience, gear, minutes, parts, keywords, easier) {
    classic[id] = {
      goals: targets, experience: audience, equipment: gear, place: gym, minutes: minutes,
      part: parts, keywords: keywords.split(' '), easier: easier,
      type: '力量训练'
    };
  }
  var fullGym = ['哑铃', '杠铃', '器械'], withBar = fullGym.concat('单杠');
  describe('gzclp', ['strength', 'muscle_gain'], advanced, withBar, 60, ['全身'],
    '杠铃深蹲 平板卧推 站姿实力推 传统硬拉 引体向上 高位下拉 罗马尼亚硬拉',
    '引体向上可换高位下拉，深蹲可先徒手练轨迹。');
  describe('sl5x5', ['strength'], advanced, ['杠铃'], 60, ['全身'],
    '杠铃深蹲 平板卧推 潘德雷划船 站姿实力推 传统硬拉 线性',
    '先用轻杆熟悉轨迹，深蹲和卧推使用安全架。');
  describe('greyskull', ['strength', 'muscle_gain'], advanced, ['杠铃', '单杠'], 45, ['全身'],
    '杠铃深蹲 平板卧推 潘德雷划船 站姿实力推 传统硬拉 反握引体向上 线性',
    '反握引体向上可用稳固踏台支撑双脚来辅助。');
  describe('531', ['strength', 'muscle_gain'], advanced, ['杠铃', '器械', '单杠'], 60, ['全身'],
    '杠铃深蹲 平板卧推 站姿实力推 传统硬拉 引体向上 波浪 训练最大重量',
    '需先设置四项最大力量。悬垂举腿可先屈膝抬腿。');
  describe('fierce5', ['muscle_gain', 'strength'], advanced, withBar, 45, ['全身'],
    '杠铃深蹲 前蹲 平板卧推 站姿实力推 面拉 高位下拉 线性',
    '前蹲可先用高脚杯深蹲熟悉动作。');
  describe('gbr', ['muscle_gain', 'reshape'], advanced, withBar, 60, ['全身'],
    '杠铃深蹲 平板卧推 传统硬拉 腿举 引体向上 肌肥大 上下肢',
    '引体向上可改为高位下拉。');
  describe('phul', ['muscle_gain', 'strength', 'reshape'], advanced, fullGym, 60, ['全身'],
    '杠铃深蹲 前蹲 平板卧推 传统硬拉 杠铃划船 肌肥大 上下肢',
    '保加利亚分腿蹲可改为双脚着地的普通分腿蹲。');
  describe('phat', ['muscle_gain', 'strength'], ['高阶训练者'], withBar, 60, ['全身', '肩背', '胸肌', '手臂'],
    '哑铃卧推 引体向上 杠铃深蹲 哈克深蹲 肌肥大 分化',
    '单臂哑铃划船可换胸部支撑划船。');
  describe('ppl', ['muscle_gain', 'strength'], advanced, withBar, 60, ['全身'],
    '推拉腿 传统硬拉 平板卧推 杠铃深蹲 杠铃划船 引体向上 分化',
    '引体向上可换高位下拉，分腿蹲先不拿哑铃。');
  describe('strongcurves', ['reshape', 'muscle_gain'], advanced, fullGym, 60, ['臀腿', '全身'],
    '臀推 腿外展 杠铃深蹲 传统硬拉 高脚杯深蹲',
    '臀推可换成徒手臀桥，分腿蹲先扶稳支撑。');

  function isPublished(id) { return !!(classic[id] || weeks[id]); }
  var requirements = {
    gzclp: '需杠铃基础，能判断末组余力',
    '531': '需杠铃基础和四项最大重量',
    machine_two: '不需要杠铃经验',
    db_two: '一对哑铃，无需训练凳'
  };
  var notes = {
    machine_two: '在腿举机上调好靠背，让腰背贴紧、双脚踩稳踏板。推胸机把手对齐胸部中段。先试轻档，按器械实际配重记录。',
    db_two: '高脚杯深蹲用双手托住一只哑铃。推肩和划船各手一只，始终按单只重量记录。',
    gzclp: '本版固定每周四练、每练五项；末组保留一到两次余力。不同于作者三练轮转示例。',
    sl5x5: '本版每周固定蹲推划、蹲举拉、蹲推划三天，不是原版跨周交替的 A/B 轮换。'
  };
  var methods = {
    gzclp: 'Cody Lefever · GZCLP', sl5x5: 'StrongLifts · 5×5',
    greyskull: 'Phrak’s Greyskull LP', '531': 'Jim Wendler · 5/3/1 BBB',
    fierce5: 'Fierce 5', gbr: 'Lyle McDonald · Generic Bulking Routine',
    phul: 'Brandon Campbell · PHUL', phat: 'Layne Norton · PHAT',
    ppl: 'Reddit · Linear Progression PPL', strongcurves: 'Bret Contreras 与 Kellie Davis · Strong Curves'
  };
  function enrich(c) {
    var out = Object.assign({}, c, classic[c.id]);
    if (!isPublished(c.id)) return out;
    if (classic[c.id]) out.frequency = parseInt(out.days.replace(/\D/g, ''), 10);
    out.barbell = out.equipment.indexOf('杠铃') >= 0;
    out.requirement = requirements[c.id] || (out.barbell ? '需杠铃基础' : '适合练过基本动作的人');
    out.guidance = notes[c.id] || '';
    out.reference = methods[c.id] ? '参考 ' + methods[c.id] + '，按本版周表和进阶规则执行。' :
      (out.frequency === 2 ? '参考 Hevy 两日全身训练结构；动作、组次和休息按本版器材编排。' :
        '按 ACSM 力量训练原则编排，具体动作与周表为本版设计。');
    Object.keys(out).forEach(function (key) {
      if (Array.isArray(out[key])) out[key] = out[key].slice();
    });
    return out;
  }

  function list(value) {
    if (value == null || value === '') return [];
    return Array.isArray(value) ? value : [value];
  }
  function accepts(c, key, value) {
    var options = list(value);
    if (!options.length) return true;
    return options.some(function (v) {
      if (key === 'minutes') return c.minutes <= Number(v);
      if (key === 'frequency') return c.frequency === Number(v);
      return list(key === 'goal' ? c.goals : c[key]).indexOf(v) >= 0;
    });
  }
  function normalize(s) {
    return s.toLowerCase().replace(/[×✕]/g, 'x').replace(/[\s·/]+/g, '');
  }
  var synonyms = {
    fat_loss: '减肥 瘦身 控制体重 燃脂', muscle_gain: '长肌肉 增重 练壮 肌肥大',
    reshape: '线条 塑形', posture: '姿态 肩背控制', health: '健康 习惯', strength: '力气'
  };
  function searchable(c) {
    var text = [c.name, c.id, c.blurb, c.days, c.minutes + '分钟', c.type].concat(
      c.part, c.equipment, c.experience, c.place, c.keywords,
      c.goals.map(function (g) { return goals[g] + ' ' + synonyms[g]; }));
    if (c.place.indexOf('在家') >= 0) text.push('居家 家庭');
    if (c.equipment.indexOf('器械') >= 0) text.push('固定器械');
    if (c.part.indexOf('腰腹') >= 0) text.push('核心 腹肌');
    return text.map(normalize).join(' ');
  }
  function search(catalog, query, selected) {
    var words = (query || '').trim().split(/\s+/).filter(Boolean).map(normalize);
    return catalog.filter(function (c) {
      if (!isPublished(c.id)) return false;
      if (!filters.every(function (f) { return accepts(c, f.key, selected && selected[f.key]); })) return false;
      if (!words.length) return true;
      var text = searchable(c);
      return words.every(function (word) { return text.indexOf(word) >= 0; });
    });
  }

  function supports(c, goal, part) {
    return (!goal || c.goals.indexOf(goal) >= 0) &&
      list(part).every(function (name) { return c.part.indexOf(name) >= 0; });
  }
  // 仅在专项目标未命中时，允许用户主动查看有相关练习的全身方案。
  var relatedMoves = {
    machine_two: { hips: '腿举和腿弯举', upper: '推胸、推肩和划船', back: '划船和下拉', posture: '坐姿划船' },
    db_two: { hips: '深蹲和臀桥', upper: '俯卧撑、推肩和划船', back: '推肩和划船', posture: '哑铃划船' },
    db_strength: { hips: '深蹲和硬拉', upper: '俯卧撑、推肩和划船', back: '推肩和划船', core: '死虫式和鸟狗式' }
  };
  function foundation(c) { return c.id === 'machine_two' || c.id === 'db_two'; }
  // 库筛选使用精确频次、包含某件器材；伙伴必须能排下整周并备齐全部器材。
  function match(catalog, preferences) {
    var p = preferences || {}, place = p.place === '家里有简单器械' ? '在家' : p.place;
    var gear = list(p.equipment == null && place === '健身房' ? '器械' : p.equipment);
    var matches = [], related = [], adjustments = [], askBarbell = false;
    catalog.forEach(function (c) {
      // 「还不确定」只从两套入门全身计划起步，不因时长短而改推专项。
      if (!p.goal && !p.part && !foundation(c)) return;
      // 5/3/1 需先提供四项最大重量，保留主动选择入口。
      if (!isPublished(c.id) || c.id === '531' || !accepts(c, 'place', place) ||
          !accepts(c, 'experience', p.experience || '零基础') ||
          !c.equipment.every(function (e) { return gear.indexOf(e) >= 0; })) return;
      var overDays = p.frequency && c.frequency > p.frequency;
      var overTime = p.minutes && c.minutes > p.minutes;
      if (!supports(c, p.goal, p.part)) {
        var evidence = relatedMoves[c.id] && relatedMoves[c.id][p.intent];
        if (!overDays && !overTime && evidence) related.push({ plan: c, evidence: evidence });
        return;
      }
      if (c.barbell) {
        if (!overDays && !overTime && p.goal) askBarbell = true;
        if (p.barbell !== true || !p.goal) return;
      }
      if (!overDays && !overTime) matches.push(c);
      // 不建议放宽能力要求，不把需要同时改两项的方案说成只差一项。
      else if (!overDays) adjustments.push({ key: 'minutes', value: c.minutes });
      else if (!overTime) adjustments.push({ key: 'frequency', value: c.frequency });
    });
    function priority(c) {
      var primary = p.goal ? c.goals[0] === p.goal : foundation(c);
      var secondary = p.secondary && supports(c, p.secondary, p.secondaryPart);
      return [Number(primary), p.frequency ? c.frequency : -c.frequency, Number(!!secondary),
        Number(p.goal === 'strength' && c.barbell),
        Number(place === '健身房' && c.equipment.indexOf('器械') >= 0), Number(foundation(c)),
        -c.equipment.length, -c.minutes];
    }
    matches.sort(function (a, b) {
      var x = priority(a), y = priority(b);
      for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return 0;
    });
    var suggestions = [];
    if (!matches.length) ['minutes', 'frequency'].forEach(function (key) {
      var values = adjustments.filter(function (a) { return a.key === key; }).map(function (a) { return a.value; });
      if (values.length) suggestions.push({ key: key, value: Math.min.apply(null, values) });
    });
    return { matches: matches, askBarbell: askBarbell, adjustments: suggestions,
      related: matches.length ? null : related[0] || null };
  }

  return { plans: plans, days: days, filters: filters, enrich: enrich, search: search, match: match,
    intents: intents, supports: supports, isPublished: isPublished };
});
