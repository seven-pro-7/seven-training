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
  // 推荐只选一个目标。计划库仍按目标、部位等独立筛选。
  var intents = {
    muscle: { label: '增肌', goal: 'muscle_gain', why: '想增肌，先稳定完成每组次数，再逐步增加训练量。' },
    fat: { label: '减脂', goal: 'fat_loss', why: '减脂期间，用全身力量训练维持肌肉和力量，配合饮食和日常活动。' },
    strength: { label: '提升力量', goal: 'strength', why: '反复练习主要动作，动作稳定后再加重。' },
    hips: { label: '塑造臀腿', goal: 'reshape', part: '臀腿', why: '每轮安排多次臀腿练习，分别练蹲起和伸髋。' },
    upper: { label: '强化胸肩背', goal: 'muscle_gain', part: ['胸肌', '肩背'], why: '每轮重点练胸、肩和背，也保留下肢训练。' }
  };
  var experience = ['零基础', '初学者', '有经验'];
  var regular = experience.slice(1), advanced = experience.slice(2);
  var simple = ['健身房', '在家'], gym = ['健身房'];
  var equipment = ['器械', '哑铃', '杠铃', '单杠'];
  function roundLabel(n) { return '每轮 ' + n + ' 练'; }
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
    filter('frequency', '每轮几练', [2, 3, 4, 5, 6], roundLabel),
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
  register('反向飞鸟 锤式弯举 哑铃侧平举', 'accessory', '哑铃', 1, 1);
  register('腿举 坐姿器械推胸 坐姿器械推肩', 'assist', '器械', 2.5, 5);
  register('坐姿划船 高位下拉 胸部支撑划船', 'assist', '器械', 2.5, 2.5);
  register('坐姿腿弯举 面拉', 'accessory', '器械', 2.5, 2.5);
  register('腿外展 提踵 蝴蝶机反向飞鸟', 'accessory', '器械', 2.5, 5);
  register('杠铃深蹲', 'main', '杠铃', 10, 2.5);
  register('臀推 罗马尼亚硬拉', 'assist', '杠铃', 10, 2.5);
  var lifts = { 杠铃深蹲: 'squat' };

  var plans = [], weeks = Object.create(null);
  // 每行是固定训练日：[日名, [动作, 组数, 最少次数, 最多次数, 组间秒数], ...]。
  // 时长按较长的一练预留，包括组间休息、准备与换动作。frequency 保留标准一轮天数。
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
      days: roundLabel(week.length), frequency: week.length, minutes: minutes,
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
  plan('machine_build', '固定器械全身增肌', '重点练胸肩背。两次推胸配合划船、下拉和推肩，每次也练腿举或腿弯举。',
    ['muscle_gain', 'fat_loss'], regular, gym, 40, ['全身', '胸肌', '肩背'], '力量训练', '推肩时若腰背离开靠垫，先减轻一档，缩小下放幅度。', [
      ['推胸与划船', ['坐姿器械推胸', 4, 8, 12, 120], ['坐姿划船', 3, 8, 12, 105], ['腿举', 3, 8, 12, 120], ['坐姿腿弯举', 2, 10, 15, 75], ['蝴蝶机反向飞鸟', 2, 12, 15, 60]],
      ['下拉与推肩', ['高位下拉', 4, 8, 12, 105], ['坐姿器械推肩', 3, 8, 12, 105], ['腿举', 3, 10, 15, 120], ['面拉', 2, 12, 15, 60], ['死虫式', 2, 6, 10, 60]],
      ['划船与推胸', ['胸部支撑划船', 3, 8, 12, 105], ['坐姿器械推胸', 4, 8, 12, 120], ['坐姿腿弯举', 3, 10, 15, 75], ['坐姿器械推肩', 2, 10, 12, 90], ['提踵', 2, 12, 15, 60]]
    ]);
  plan('upper_db', '哑铃全身增肌', '不用训练凳。俯卧撑练胸，划船练背，推肩和侧平举练肩。下肢轮流练深蹲、硬拉和分腿蹲。',
    ['muscle_gain', 'fat_loss'], regular, simple, 35, ['全身', '胸肌', '肩背'], '力量训练', '俯卧撑可改为跪姿；分腿蹲先徒手扶墙练稳。', [
      ['推胸与蹲起', ['俯卧撑', 4, 6, 12, 105], ['哑铃俯身划船', 3, 8, 12, 105], ['高脚杯深蹲', 3, 8, 12, 105], ['哑铃侧平举', 2, 12, 15, 60]],
      ['推肩与伸髋', ['站姿哑铃推肩', 3, 8, 12, 105], ['哑铃罗马尼亚硬拉', 3, 8, 12, 120], ['死虫式', 2, 6, 10, 60], ['反向飞鸟', 3, 10, 15, 75], ['臀桥', 2, 12, 15, 60]],
      ['划船与分腿蹲', ['哑铃俯身划船', 4, 8, 12, 105], ['俯卧撑', 4, 6, 12, 105], ['哑铃分腿蹲', 3, 8, 10, 105], ['哑铃侧平举', 2, 12, 15, 60]]
    ]);
  plan('db_strength', '哑铃基础力量', '三练分别以深蹲、推肩和硬拉开场。首个动作每组做 5–8 次，组间充分休息，练习稳定发力。',
    ['strength', 'muscle_gain'], regular, simple, 35, ['全身'], '力量训练', '高脚杯深蹲可改为徒手深蹲，俯卧撑可改跪姿。', [
      ['蹲起发力', ['高脚杯深蹲', 4, 5, 8, 150], ['哑铃俯身划船', 3, 6, 8, 120], ['俯卧撑', 3, 5, 8, 120], ['死虫式', 2, 6, 10, 60]],
      ['推举发力', ['站姿哑铃推肩', 4, 5, 8, 150], ['哑铃分腿蹲', 3, 5, 8, 120], ['哑铃俯身划船', 3, 6, 8, 120], ['鸟狗式', 2, 6, 8, 60]],
      ['髋部发力', ['哑铃罗马尼亚硬拉', 4, 5, 8, 150], ['俯卧撑', 3, 5, 8, 120], ['哑铃俯身划船', 3, 6, 8, 120], ['站姿提踵', 2, 10, 15, 75]]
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

  // 经典计划的名称、标识、轮次与训练内容仍由 engine 提供。目录按轮说明训练安排。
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
  describe('fierce5', ['muscle_gain', 'strength', 'fat_loss'], advanced, ['杠铃', '器械', '单杠'], 60, ['全身'],
    '杠铃深蹲 前蹲 平板卧推 站姿实力推 面拉 高位下拉 线性',
    '前蹲可先用高脚杯深蹲熟悉动作。');
  describe('gbr', ['muscle_gain', 'reshape', 'fat_loss'], advanced, withBar, 60, ['全身'],
    '杠铃深蹲 平板卧推 传统硬拉 腿举 引体向上 肌肥大 上下肢',
    '引体向上可改为高位下拉。');
  describe('phul', ['muscle_gain', 'strength', 'reshape'], advanced, fullGym, 60, ['全身'],
    '杠铃深蹲 前蹲 平板卧推 传统硬拉 杠铃划船 肌肥大 上下肢',
    '保加利亚分腿蹲可改为双脚着地的普通分腿蹲。');
  describe('phat', ['muscle_gain', 'strength'], advanced, withBar, 60, ['全身', '肩背', '胸肌', '手臂'],
    '哑铃卧推 引体向上 杠铃深蹲 哈克深蹲 肌肥大 分化',
    '单臂哑铃划船可换胸部支撑划船。');
  describe('ppl', ['muscle_gain', 'strength'], advanced, withBar, 75, ['全身'],
    '推拉腿 传统硬拉 平板卧推 杠铃深蹲 杠铃划船 引体向上 分化',
    '引体向上可换高位下拉，分腿蹲先不拿哑铃。');
  describe('strongcurves', ['reshape', 'muscle_gain'], advanced, withBar, 60, ['臀腿', '全身'],
    '臀推 腿外展 杠铃深蹲 相扑硬拉 高脚杯深蹲 Gluteal Goddess',
    '臀推可换成徒手臀桥，分腿蹲先扶稳支撑。');
  classic.gzclp.blurb = '四练一轮，依次以深蹲、实力推、卧推和硬拉为主，每练五项。需有杠铃基础，能在末组判断何时停下。';
  classic['531'].blurb = '以四项最大重量的 90% 向下取整得到训练最大重量。主项每四轮一个波浪，第四轮减载。';
  classic.ppl.blurb = '六练一轮，按拉、推、腿的顺序练两遍。主项末组尽量多做，适合有高频训练经验的人。';

  function isPublished(id) { return !!(classic[id] || weeks[id]); }
  // 范围只描述每周能排几次；跨周接着做下一练，不改槽位、进阶或周期长度。
  function schedule(model, min, max, recovery, requirement, guidance) {
    return { trainingModel: model, frequencyMin: min, frequencyMax: max,
      recovery: recovery, requirement: requirement, guidance: guidance };
  }
  var fullRest = '两练之间至少休息一天，跨周接着练。';
  var splitRest = '上下肢交替练，连练两天后休息一天。';
  var dbGear = '一对哑铃，无需训练凳';
  var schedules = {
    machine_two: schedule('foundation', 2, 3, fullRest, '健身房固定器械，不需要杠铃经验',
      '腿举时腰背贴紧靠垫，双脚踩稳踏板。推胸机把手对齐胸部中段。先试轻档，按器械实际配重记录。'),
    db_two: schedule('foundation', 2, 3, fullRest, dbGear,
      '高脚杯深蹲用双手托住一只哑铃。推肩和划船各手一只，始终按单只重量记录。'),
    machine_build: schedule('volume', 2, 3, fullRest, '健身房固定器械和绳索，需熟悉基本推拉动作',
      '先调好座椅和靠背，记下档位。推胸和划船时控制回程，全程保持肩膀放松、不耸肩。'),
    upper_db: schedule('volume', 2, 3, fullRest, dbGear,
      '俯卧撑时躯干和腿一起移动。侧平举和反向飞鸟用轻重量，避免摆动借力。'),
    db_strength: schedule('strength', 2, 3, fullRest, dbGear + '，需掌握蹲起和屈髋',
      '先用轻重量热身，正式组结束时保留一到两次余力。哑铃太轻时可换更重的规格，不必追求力竭。'),
    hips_db: schedule('volume', 2, 3, '两次臀腿训练之间至少隔一天，跨轮也一样。', dbGear,
      '分腿蹲两侧都做完算一组。硬拉时先向后推髋，哑铃贴腿下放。'),
    hips_gym: schedule('volume', 2, 3, '臀腿日之间至少隔一天，深蹲日后先休息再练臀推。', '需杠铃基础、深蹲架、臀推凳和固定器械',
      '臀推前固定好凳子，顶端收紧臀部。深蹲先设置好保护杆，再逐组热身。'),
    posture_db: schedule('volume', 2, 3, fullRest, dbGear,
      '先用轻哑铃，躯干稳定后再扩大动作幅度。鸟狗式和死虫式左右交替做。'),
    gzclp: schedule('gzclp', 3, 4, '实力推和卧推之间至少休息一天，硬拉后休息再练深蹲。', '需杠铃基础，能判断末组余力',
      '末组保留一到两次余力。这一轮只练了前三次，下周就从第四练接着做。'),
    sl5x5: schedule('linear', 2, 3, fullRest, '需杠铃基础、深蹲架和卧推凳',
      '第一周练 A、B、A，下一周从 B 继续。各动作独立加重，同动作连续三次未达标减重 10%。'),
    greyskull: schedule('linear', 2, 3, fullRest, '需杠铃基础和单杠，能判断末组余力',
      '卧推和实力推逐练交替，下肢按蹲、拉、蹲循环。反握引体从自重起步，只记额外负重。'),
    '531': schedule('wave', 4, 4, splitRest, '需杠铃基础和四项最大重量',
      '主项按百分比调整，随后用较轻重量做同一动作。减载时不追加次数。'),
    fierce5: schedule('linear', 2, 3, fullRest, '需杠铃基础，能独立完成前蹲',
      'A、B 交替。每三练算一个训练周，同周不重复加重。上肢加 2.5 kg，下肢加 5 kg，腹部动作先加次数。'),
    gbr: schedule('volume', 3, 4, splitRest, '需杠铃基础，能完成深蹲和硬拉',
      '本版默认八轮一周期。前两轮按同组次工作重量的 85%、95% 起步，之后逐步加次数和重量。'),
    phul: schedule('volume', 3, 4, splitRest, '需杠铃基础，熟悉低次数训练',
      '力量日和增肌日分开记重，每组至少留一次余力。第十二轮复盘，不强制结束或重置。'),
    phat: schedule('volume', 4, 5, '两个力量日后休息一天，后三练结束再休息。', '需杠铃基础和高频、大训练量经验',
      '增肌日先用力量日同动作重量的 65% 做 6 组 3 次速度练习。第 6–12 轮留意恢复，按需减载。'),
    ppl: schedule('linear', 5, 6, '每轮至少休息一天，疲劳时在腿日后加休。', '需杠铃基础，能稳定完成高频分化训练',
      '拉、推、腿各有两种编排。这一轮只练了前五次，第六练顺延到下周，不跳过腿日。'),
    strongcurves: schedule('volume', 3, 4, '优先隔天练，连续训练后安排休息。', '需杠铃基础、单杠、训练凳和固定器械，后续阶段会用到健腹轮',
      '参考 Gluteal Goddess，按 A、B、A、C 轮换。每四轮调整动作和组次，十二轮后复盘。')
  };
  var methods = {
    gzclp: 'Cody Lefever · GZCLP', sl5x5: 'StrongLifts · 5×5',
    greyskull: 'Phrak’s Greyskull LP', '531': 'Jim Wendler · 5/3/1 BBB',
    fierce5: 'Fierce 5', gbr: 'Lyle McDonald · Generic Bulking Routine',
    phul: 'Brandon Campbell · PHUL', phat: 'Layne Norton · PHAT',
    ppl: 'Reddit · Linear Progression PPL', strongcurves: 'Bret Contreras 与 Kellie Davis · Strong Curves'
  };
  function enrich(c) {
    var out = Object.assign({}, c, classic[c.id], schedules[c.id]);
    if (!isPublished(c.id)) return out;
    if (classic[c.id]) {
      out.ruleVersion = 1;
      out.frequency = parseInt(out.days.replace(/\D/g, ''), 10);
      out.days = roundLabel(out.frequency);
      // A/B 和跨两周编排的轮长不等于建议周频次。
      if (['sl5x5', 'greyskull', 'fierce5'].indexOf(c.id) >= 0) out.preferredFrequency = 3;
    }
    out.barbell = out.equipment.indexOf('杠铃') >= 0;
    out.reference = methods[c.id] ? '参考 ' + methods[c.id] + '，按本版编排和进阶规则执行。' :
      (out.frequency === 2 ? '参考 Hevy 两日全身训练结构；动作、组次和休息按本版器材编排。' :
        '按 ACSM 力量训练原则编排，具体动作与组次为本版设计。');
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
    machine_two: { hips: '腿举和坐姿腿弯举', upper: '坐姿器械推胸、坐姿器械推肩和坐姿划船' },
    db_two: { hips: '高脚杯深蹲和臀桥', upper: '跪姿俯卧撑、站姿哑铃推肩和哑铃俯身划船' }
  };
  // 库按标准一轮天数精确筛选；推荐按每周可练次数排序。5 代表 5 练及以上。
  function match(catalog, preferences) {
    var p = preferences || {}, intent = intents[p.intent] || {};
    var goal = intent.goal || p.goal, part = intent.part || p.part;
    var frequency = Math.min(5, Number(p.frequency) || 0);
    var matches = [], related = [], minimum = Infinity;
    catalog.forEach(function (c) {
      if (!isPublished(c.id) || c.id === '531' || !accepts(c, 'place', p.place) ||
          !accepts(c, 'experience', p.experience || '零基础')) return;
      if (!goal && !part && c.trainingModel !== 'foundation') return;
      // 没有部位偏好时只推全身计划；不能只因臀腿计划也能增肌就当成全身方案。
      var direct = supports(c, goal, list(part).length ? part : '全身');
      var evidence = relatedMoves[c.id] && relatedMoves[c.id][p.intent];
      if (!direct && !evidence) return;
      // 可用天数不足时不压缩一轮；有额外时间也不要求超过建议上限。
      if (frequency && frequency < c.frequencyMin) minimum = Math.min(minimum, c.frequencyMin);
      else if (direct) matches.push(c);
      else related.push(c);
    });
    function priority(c) {
      // 频次未定先从短轮次开始。频次相同时优先主目标，再看场地与经验。
      return [Math.min(frequency, c.frequencyMax), -Math.abs(frequency - Math.min(5, c.preferredFrequency || c.frequency)),
        Number(c.goals[0] === goal), Number(c.barbell), Number(c.place.length === 1)];
    }
    function compare(a, b) {
      var x = priority(a), y = priority(b);
      for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return 0;
    }
    var alternative = !matches.length && related.sort(compare)[0];
    return { matches: matches.sort(compare),
      related: alternative ? { plan: alternative, evidence: relatedMoves[alternative.id][p.intent] } : null,
      adjustments: !matches.length && !alternative && minimum < Infinity ? [{ key: 'frequency', value: minimum }] : [] };
  }

  return { plans: plans, days: days, filters: filters, enrich: enrich, search: search, match: match,
    intents: intents, supports: supports, isPublished: isPublished };
});
