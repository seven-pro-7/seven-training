// 公开计划目录。先于 engine.js 加载；只存模板，不读取档案、不保存匹配状态。
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlanCatalog = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var goals = {
    fat_loss: '减脂与体重管理', muscle_gain: '增肌与健康增重', reshape: '身材塑形',
    posture: '体态与身体控制', health: '心肺与日常健康', strength: '力量与运动表现'
  };
  var experience = ['零基础', '初学者', '有经验', '高阶训练者'];
  var start = experience.slice(0, 2), regular = experience.slice(1, 3), advanced = experience.slice(2);
  var home = ['居家徒手', '家里有简单器械', '健身房'], portable = home.concat('户外');
  var simple = ['家里有简单器械', '健身房'], gym = ['健身房'];
  var equipment = ['无需器械', '哑铃', '杠铃', '器械', '单杠', '跑步机', '单车', '椭圆机'];
  function filter(key, label, values, format) {
    return { key: key, label: label, options: values.map(function (value) {
      return { value: value, label: format ? format(value) : value };
    }) };
  }
  var filters = [
    filter('goal', '训练目标', Object.keys(goals), function (k) { return goals[k]; }),
    filter('experience', '适合人群', experience),
    filter('place', '场地', portable),
    filter('equipment', '器材', equipment),
    filter('frequency', '每周频次', [1, 2, 3, 4, 5, 6], function (n) { return '每周 ' + n + ' 练'; }),
    filter('minutes', '单次时长', [10, 15, 20, 30, 45, 60, 75], function (n) { return n + ' 分钟内'; }),
    filter('part', '重点部位', ['全身', '肩背', '胸肌', '臀腿', '腰腹', '手臂']),
    filter('type', '训练类型', ['力量训练', '徒手训练', '身体控制', '纯有氧', '力量与有氧'])
  ];

  // 只列本目录使用的标准动作。初始档位与进阶步幅分别维护；个人器材由引擎在建计划时校准。
  var exercises = Object.create(null);
  function register(names, role, equip, weight, step) {
    names.split(' ').forEach(function (name) {
      exercises[name] = { role: role, equip: equip, weight: weight, step: step };
    });
  }
  register('椅子起坐 靠墙俯卧撑 肩背活动 徒手深蹲 跪姿俯卧撑 俯卧撑 引体向上 反握引体向上', 'assist', '自重', 0, 0);
  register('鸟狗式 站姿提踵 臀桥 死虫式 卷腹 仰卧举腿', 'accessory', '自重', 0, 0);
  register('步行 单车 跑步机坡走 跑步机匀速 椭圆机', 'cardio', '有氧', 0, 0);
  register('高脚杯深蹲 哑铃罗马尼亚硬拉 哑铃俯身划船 站姿哑铃推肩 哑铃分腿蹲 哑铃卧推 上斜哑铃卧推', 'assist', '哑铃', 1, 2);
  register('哑铃侧平举 反向飞鸟 哑铃弯举 锤式弯举 哑铃颈后臂屈伸', 'accessory', '哑铃', 1, 1);
  register('腿举 坐姿器械推胸 坐姿器械推肩', 'assist', '器械', 2.5, 5);
  register('坐姿划船 高位下拉 胸部支撑划船', 'assist', '器械', 2.5, 2.5);
  register('坐姿腿弯举 面拉 绳索夹胸 绳索下压', 'accessory', '器械', 2.5, 2.5);
  register('腿外展 提踵 蝴蝶机反向飞鸟', 'accessory', '器械', 2.5, 5);
  register('杠铃深蹲 传统硬拉 平板卧推 站姿实力推', 'main', '杠铃', 10, 2.5);
  register('杠铃划船 臀推 罗马尼亚硬拉', 'assist', '杠铃', 10, 2.5);
  var lifts = { 杠铃深蹲: 'squat', 传统硬拉: 'deadlift', 平板卧推: 'bench', 站姿实力推: 'ohp' };

  // 器材筛选表示实际需要准备的器材，不把自重引体归入「无需器械」。
  function requiredGear(names) {
    var needed = names.map(function (name) {
      if (name === '引体向上' || name === '反握引体向上') return '单杠';
      if (name.indexOf('跑步机') === 0) return '跑步机';
      if (name === '步行') return null;
      var eq = exercises[name].equip;
      return eq === '有氧' ? name : eq;
    });
    var list = equipment.filter(function (e) { return needed.indexOf(e) >= 0; });
    return list.length ? list : ['无需器械'];
  }

  var plans = [], weeks = Object.create(null);
  // 每行是固定训练日：[日名, [动作, 组数, 最少次数, 最多次数, 组间秒数], [有氧动作, 分钟], ...]。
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
      experience: audience, place: places, equipment: requiredGear(names), part: parts,
      type: type, easier: easier, keywords: names
    });
  }

  // 减脂与体重管理
  plan('chair_walk', '起身走走', '准备一把稳固的椅子，练习起身和推墙，再走一小段路。',
    ['fat_loss', 'health'], start, home, 15, ['全身', '臀腿'], '力量与有氧', '起身时双手扶住椅子两侧，走路时放慢脚步。', [
      ['起坐与步行', ['椅子起坐', 2, 6, 8, 45], ['靠墙俯卧撑', 2, 6, 8, 45], ['步行', 8]],
      ['小腿与步行', ['肩背活动', 2, 6, 8, 30], ['站姿提踵', 2, 8, 10, 45], ['步行', 8]]
    ]);
  plan('walk_three', '快走与徒手小练', '用能说完整句话的速度走，穿插两次短小的全身练习。',
    ['fat_loss', 'health'], start, portable, 15, ['全身'], '力量与有氧', '深蹲只蹲到舒服的深度，快走改为轻松走。', [
      ['蹲起后走', ['徒手深蹲', 2, 6, 10, 45], ['站姿提踵', 2, 8, 12, 45], ['步行', 8]],
      ['持续快走', ['步行', 15]],
      ['推墙后走', ['肩背活动', 2, 6, 10, 30], ['靠墙俯卧撑', 2, 6, 10, 45], ['步行', 8]]
    ]);
  plan('park_four', '公园里的四次练习', '两次连续快走和两次站姿练习交替安排，不用躺地或跑跳。',
    ['fat_loss', 'health', 'reshape'], regular, ['户外'], 20, ['臀腿', '全身'], '力量与有氧', '腿累时缩小蹲幅，提踵可以扶墙。', [
      ['平路匀速走', ['步行', 20]],
      ['腿部耐力', ['徒手深蹲', 3, 10, 12, 60], ['站姿提踵', 3, 12, 15, 45], ['步行', 8]],
      ['轻松走', ['步行', 15]],
      ['肩背和蹲起', ['肩背活动', 2, 8, 12, 30], ['徒手深蹲', 3, 8, 12, 60], ['步行', 10]]
    ]);
  plan('db_walk', '哑铃练完再走走', '两次全身哑铃练习后接短走，另留一练专心快走。',
    ['fat_loss', 'muscle_gain', 'health'], regular, simple, 30, ['全身'], '力量与有氧', '高脚杯深蹲可先放下哑铃，练徒手深蹲。', [
      ['蹲与划船', ['高脚杯深蹲', 3, 8, 12, 75], ['哑铃俯身划船', 3, 8, 12, 75], ['跪姿俯卧撑', 2, 6, 10, 60], ['步行', 12]],
      ['持续快走', ['步行', 30]],
      ['髋与推肩', ['哑铃罗马尼亚硬拉', 3, 8, 12, 90], ['站姿哑铃推肩', 3, 8, 10, 75], ['死虫式', 2, 6, 10, 45], ['步行', 12]]
    ]);
  plan('gym_spin', '器械全身与轻骑', '每次练三个固定器械动作，再用单车平稳收尾。',
    ['fat_loss', 'health'], start, gym, 30, ['全身'], '力量与有氧', '单车先调低阻力，腿举只做能控制的幅度。', [
      ['推胸与骑行', ['腿举', 3, 8, 12, 90], ['坐姿器械推胸', 2, 8, 12, 75], ['坐姿划船', 2, 8, 12, 75], ['单车', 12]],
      ['下拉与骑行', ['高位下拉', 3, 8, 12, 75], ['坐姿腿弯举', 2, 10, 12, 60], ['坐姿器械推肩', 2, 8, 12, 75], ['单车', 12]]
    ]);
  plan('walk_five', '一周五次快走', '在平路上交替安排长走和短走，前后几分钟放慢速度。',
    ['fat_loss', 'health'], regular, portable, 30, ['全身'], '纯有氧', '快走换成散步，按实际走完的分钟记录。', [
      ['轻快起步', ['步行', 20]], ['平路长走', ['步行', 30]], ['舒缓走', ['步行', 15]],
      ['匀速快走', ['步行', 25]], ['周末长走', ['步行', 30]]
    ]);

  // 增肌与健康增重
  plan('db_two', '两练哑铃全身', '一对哑铃练遍全身，蹲与推、髋与拉各有侧重。',
    ['muscle_gain', 'strength'], regular, simple, 25, ['全身'], '力量训练', '跪姿俯卧撑可换成靠墙俯卧撑。', [
      ['蹲与推', ['高脚杯深蹲', 3, 8, 12, 90], ['站姿哑铃推肩', 3, 8, 10, 90], ['哑铃俯身划船', 3, 8, 12, 75], ['臀桥', 2, 10, 15, 60]],
      ['髋与拉', ['哑铃罗马尼亚硬拉', 3, 8, 12, 90], ['哑铃俯身划船', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 12, 75], ['锤式弯举', 2, 10, 15, 60]]
    ]);
  plan('db_build', '哑铃增肌三练', '全身练习之间穿插肩臂重点日，在家也能逐组积累次数。',
    ['muscle_gain', 'reshape'], regular, simple, 30, ['全身', '肩背', '手臂'], '力量训练', '分腿蹲先徒手扶墙，俯卧撑可改为跪姿。', [
      ['蹲与水平推拉', ['高脚杯深蹲', 4, 8, 12, 90], ['哑铃俯身划船', 3, 8, 12, 90], ['俯卧撑', 3, 6, 12, 90], ['死虫式', 2, 8, 12, 45]],
      ['肩与手臂', ['站姿哑铃推肩', 3, 8, 12, 90], ['反向飞鸟', 3, 10, 15, 60], ['哑铃弯举', 3, 8, 12, 60], ['哑铃颈后臂屈伸', 3, 10, 12, 60]],
      ['髋与单腿', ['哑铃罗马尼亚硬拉', 3, 8, 12, 90], ['哑铃分腿蹲', 3, 6, 8, 90], ['哑铃俯身划船', 3, 8, 12, 90], ['站姿提踵', 3, 12, 15, 60]]
    ]);
  plan('machine_two', '固定器械增肌基础', '用靠背和固定轨迹帮助稳定身体，两次全身练习熟悉推、拉和蹬腿。',
    ['muscle_gain', 'strength'], start, gym, 30, ['全身'], '力量训练', '腿举可先用椅子起坐熟悉蹬地发力。', [
      ['腿举与推胸', ['腿举', 3, 8, 12, 105], ['坐姿器械推胸', 3, 8, 12, 90], ['坐姿划船', 3, 8, 12, 90], ['坐姿腿弯举', 3, 10, 15, 60]],
      ['下拉与推肩', ['高位下拉', 3, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['腿举', 3, 10, 15, 90], ['提踵', 3, 10, 15, 60]]
    ]);
  plan('chest_back', '胸肩背增肌三练', '两次上肢推拉配一次下肢练习，分别用平板和上斜角度练胸。',
    ['muscle_gain', 'reshape'], advanced, gym, 45, ['胸肌', '肩背'], '力量训练', '哑铃卧推不稳时改用坐姿器械推胸。', [
      ['胸背对练', ['哑铃卧推', 4, 6, 10, 120], ['胸部支撑划船', 4, 8, 12, 105], ['绳索夹胸', 3, 10, 15, 75], ['面拉', 3, 12, 15, 60], ['绳索下压', 2, 10, 15, 60]],
      ['下肢与核心', ['腿举', 4, 8, 12, 120], ['哑铃罗马尼亚硬拉', 4, 8, 10, 105], ['坐姿腿弯举', 3, 10, 15, 75], ['提踵', 3, 12, 15, 60], ['卷腹', 3, 10, 15, 60]],
      ['上胸与肩背', ['上斜哑铃卧推', 4, 8, 12, 105], ['高位下拉', 4, 8, 12, 105], ['坐姿器械推肩', 3, 8, 12, 90], ['哑铃侧平举', 3, 12, 15, 60], ['哑铃弯举', 2, 10, 12, 60]]
    ]);
  plan('floor_build', '徒手增肌起步', '用深蹲、臀桥和两种俯卧撑练大肌群，先把每次动作做稳。',
    ['muscle_gain', 'strength', 'reshape'], start, home, 20, ['胸肌', '臀腿'], '徒手训练', '深蹲改为椅子起坐，跪姿俯卧撑改为推墙。', [
      ['蹲起与推墙', ['徒手深蹲', 3, 8, 12, 75], ['靠墙俯卧撑', 3, 8, 15, 60], ['臀桥', 3, 10, 15, 60], ['鸟狗式', 2, 6, 8, 45]],
      ['上身与腰腹', ['肩背活动', 2, 8, 10, 45], ['跪姿俯卧撑', 3, 5, 8, 90], ['死虫式', 3, 6, 10, 60], ['卷腹', 2, 8, 12, 60]],
      ['臀腿与推撑', ['臀桥', 3, 10, 15, 75], ['徒手深蹲', 3, 10, 15, 75], ['跪姿俯卧撑', 2, 5, 8, 75], ['站姿提踵', 2, 12, 15, 45]]
    ]);

  // 身材塑形
  plan('hips_home', '从起坐到深蹲', '从稳固椅子上起身，再练习独立蹲起，用臀桥补充伸髋。',
    ['reshape', 'health'], start, home, 15, ['臀腿'], '徒手训练', '用高一点的稳固椅子练起坐，双手可扶腿。', [
      ['起坐与伸髋', ['椅子起坐', 3, 8, 10, 60], ['臀桥', 3, 8, 12, 60], ['站姿提踵', 2, 10, 15, 45]],
      ['蹲起与稳定', ['徒手深蹲', 3, 6, 10, 60], ['鸟狗式', 2, 6, 10, 45], ['臀桥', 3, 10, 12, 60]]
    ]);
  plan('hips_db', '哑铃臀腿线条', '用深蹲、髋铰链和分腿蹲练臀腿，中间一天照顾上身。',
    ['reshape', 'muscle_gain'], regular, simple, 30, ['臀腿'], '力量训练', '分腿蹲不稳时先去掉哑铃，扶墙浅蹲。', [
      ['深蹲与臀桥', ['高脚杯深蹲', 4, 8, 12, 90], ['哑铃分腿蹲', 3, 6, 8, 90], ['臀桥', 3, 12, 15, 60], ['站姿提踵', 3, 12, 15, 60]],
      ['上身与核心', ['哑铃俯身划船', 4, 8, 12, 90], ['站姿哑铃推肩', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 10, 75], ['死虫式', 3, 8, 10, 60]],
      ['髋与腿后侧', ['哑铃罗马尼亚硬拉', 4, 8, 12, 105], ['高脚杯深蹲', 3, 10, 12, 90], ['臀桥', 3, 10, 15, 75], ['鸟狗式', 3, 6, 10, 60]]
    ]);
  plan('hips_gym', '臀推与腿部塑形', '两次臀腿练习分别侧重臀推和深蹲，配一次上肢推拉。',
    ['reshape', 'muscle_gain', 'strength'], advanced, gym, 45, ['臀腿'], '力量训练', '臀推先改为徒手臀桥，深蹲可换腿举。', [
      ['臀推与腿后侧', ['臀推', 4, 6, 10, 135], ['罗马尼亚硬拉', 3, 8, 10, 120], ['坐姿腿弯举', 3, 10, 15, 90], ['腿外展', 3, 12, 15, 75], ['提踵', 3, 12, 15, 60]],
      ['背与胸肩', ['坐姿划船', 4, 8, 12, 105], ['坐姿器械推胸', 4, 8, 12, 105], ['高位下拉', 3, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['面拉', 3, 12, 15, 60]],
      ['深蹲与外展', ['杠铃深蹲', 4, 6, 10, 150], ['臀推', 3, 8, 12, 105], ['腿举', 3, 10, 12, 105], ['腿外展', 3, 12, 15, 60], ['卷腹', 3, 10, 15, 60]]
    ]);
  plan('core_three', '腰腹与骨盆控制', '仰卧和四点支撑交替，练习四肢移动时稳住躯干。',
    ['reshape', 'posture'], start, home, 15, ['腰腹'], '身体控制', '死虫式只移动一条腿，鸟狗式先只抬手。', [
      ['仰卧控制', ['死虫式', 3, 6, 10, 60], ['臀桥', 3, 8, 12, 60], ['卷腹', 2, 8, 12, 45]],
      ['四点支撑', ['鸟狗式', 3, 6, 10, 60], ['跪姿俯卧撑', 2, 5, 8, 75], ['死虫式', 3, 6, 10, 60]],
      ['卷腹与伸髋', ['卷腹', 3, 8, 12, 60], ['鸟狗式', 3, 6, 8, 60], ['臀桥', 2, 10, 15, 60]]
    ]);
  plan('shoulder_db', '一对哑铃练肩背', '俯身划船和推肩打底，侧平举和反向飞鸟分别练肩侧与肩后。',
    ['reshape', 'posture', 'muscle_gain'], regular, simple, 20, ['肩背'], '力量训练', '反向飞鸟先空手练习，保持背部稳定。', [
      ['划船与肩后侧', ['哑铃俯身划船', 3, 8, 12, 90], ['反向飞鸟', 3, 10, 15, 60], ['哑铃侧平举', 2, 10, 15, 60], ['鸟狗式', 2, 6, 8, 45]],
      ['推肩与肩外侧', ['站姿哑铃推肩', 3, 8, 10, 90], ['哑铃俯身划船', 3, 8, 12, 75], ['哑铃侧平举', 3, 10, 15, 60], ['肩背活动', 2, 8, 10, 30]]
    ]);
  plan('upper_gym', '肩背与胸肌线条', '从坐姿器械推拉开始，换不同角度练背部与胸肩。',
    ['reshape', 'muscle_gain', 'posture'], regular, gym, 30, ['肩背', '胸肌'], '力量训练', '夹胸可换成坐姿器械推胸，减小手臂后展幅度。', [
      ['胸与背', ['坐姿器械推胸', 3, 8, 12, 90], ['坐姿划船', 3, 8, 12, 90], ['绳索夹胸', 3, 10, 15, 60], ['面拉', 3, 12, 15, 60]],
      ['背与肩', ['高位下拉', 4, 8, 12, 90], ['坐姿器械推肩', 3, 8, 12, 90], ['蝴蝶机反向飞鸟', 3, 10, 15, 60], ['死虫式', 3, 8, 10, 60]],
      ['肩胛与推拉', ['胸部支撑划船', 4, 8, 12, 90], ['坐姿器械推胸', 3, 10, 12, 90], ['面拉', 3, 10, 15, 60], ['卷腹', 3, 10, 15, 60]]
    ]);
  plan('arms_two', '肩臂轮廓双练', '先练推肩或划船，再用弯举和臂屈伸分别练手臂前后侧。',
    ['reshape', 'muscle_gain'], regular, simple, 20, ['手臂', '肩背'], '力量训练', '颈后臂屈伸可改为靠墙俯卧撑。', [
      ['推肩与伸肘', ['站姿哑铃推肩', 3, 8, 12, 90], ['哑铃弯举', 3, 10, 12, 60], ['哑铃颈后臂屈伸', 2, 10, 12, 60], ['哑铃侧平举', 2, 10, 15, 60]],
      ['划船与屈肘', ['哑铃俯身划船', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 10, 75], ['锤式弯举', 3, 8, 12, 60], ['反向飞鸟', 2, 10, 15, 60]]
    ]);
  plan('floor_four', '徒手分区四练', '上身与下身轮流练，每次用一个腰腹动作收尾。',
    ['reshape', 'strength', 'posture'], regular, home, 15, ['全身', '腰腹', '臀腿'], '徒手训练', '俯卧撑改成跪姿，仰卧举腿改为屈膝举腿。', [
      ['上身推撑', ['肩背活动', 2, 8, 12, 45], ['俯卧撑', 3, 5, 10, 90], ['鸟狗式', 3, 6, 10, 60]],
      ['蹲与核心', ['徒手深蹲', 3, 10, 15, 75], ['站姿提踵', 2, 12, 15, 45], ['卷腹', 3, 8, 12, 60]],
      ['肩背与腰腹', ['肩背活动', 2, 8, 12, 45], ['跪姿俯卧撑', 3, 8, 12, 75], ['死虫式', 3, 8, 12, 60]],
      ['臀与腹', ['臀桥', 3, 10, 15, 60], ['徒手深蹲', 2, 10, 15, 60], ['仰卧举腿', 3, 6, 10, 75]]
    ]);

  // 体态与身体控制
  plan('light_start', '轻盈起步 · 肩背与臀腿基础', '这套计划兼顾肩背和臀腿，在家就能完成。',
    ['posture', 'reshape', 'health'], start, home, 15, ['肩背', '臀腿', '腰腹'], '身体控制', '推墙时双脚靠近墙面，死虫式先只动腿。', [
      ['肩背与臀桥', ['肩背活动', 2, 6, 10, 45], ['靠墙俯卧撑', 2, 6, 10, 60], ['臀桥', 2, 8, 12, 60], ['死虫式', 2, 6, 10, 45]],
      ['起坐与躯干稳定', ['椅子起坐', 2, 6, 10, 60], ['站姿提踵', 2, 8, 12, 45], ['鸟狗式', 2, 6, 8, 60], ['臀桥', 2, 8, 12, 45]],
      ['肩背与蹲起', ['肩背活动', 2, 6, 10, 45], ['徒手深蹲', 2, 6, 10, 60], ['靠墙俯卧撑', 2, 6, 10, 60], ['鸟狗式', 2, 6, 8, 45]]
    ]);
  plan('desk_break', '久坐后的十分钟', '站起来活动肩背，用墙面和稳固椅子练身体控制，全程不用躺地。',
    ['posture', 'health'], start, home, 10, ['肩背'], '身体控制', '肩背活动缩小幅度，起坐时用双手支撑。', [
      ['肩背舒展', ['肩背活动', 2, 6, 10, 30], ['靠墙俯卧撑', 2, 6, 10, 45], ['站姿提踵', 2, 8, 12, 45]],
      ['起坐与推墙', ['椅子起坐', 2, 6, 8, 45], ['肩背活动', 2, 8, 10, 30], ['靠墙俯卧撑', 2, 6, 10, 45]]
    ]);
  plan('control_four', '四次短练稳住腰背', '一天练对侧手脚协调，一天练髋部和躯干稳定，交替进行。',
    ['posture', 'health'], start, home, 10, ['腰腹', '臀腿'], '身体控制', '鸟狗式先只抬一只手，臀桥不必顶到最高。', [
      ['四点支撑', ['鸟狗式', 3, 6, 8, 60], ['肩背活动', 2, 8, 12, 45]],
      ['仰卧伸髋', ['臀桥', 3, 8, 12, 60], ['死虫式', 2, 6, 10, 45]],
      ['手脚协调', ['死虫式', 3, 6, 10, 60], ['鸟狗式', 2, 6, 8, 45]],
      ['蹲与伸髋', ['徒手深蹲', 2, 8, 10, 60], ['臀桥', 3, 10, 12, 60]]
    ]);
  plan('posture_db', '轻哑铃肩背控制', '用轻哑铃练划船和后展，再用徒手动作练习躯干稳定。',
    ['posture', 'reshape'], regular, simple, 20, ['肩背', '腰腹'], '身体控制', '反向飞鸟先不拿哑铃，俯身时只向前倾一点。', [
      ['肩胛与划船', ['肩背活动', 2, 8, 12, 45], ['哑铃俯身划船', 3, 8, 12, 90], ['反向飞鸟', 2, 10, 15, 60], ['死虫式', 3, 6, 10, 60]],
      ['髋部与躯干', ['哑铃罗马尼亚硬拉', 3, 8, 10, 90], ['鸟狗式', 3, 6, 10, 60], ['臀桥', 3, 10, 15, 60]],
      ['推拉协调', ['哑铃俯身划船', 3, 8, 12, 90], ['跪姿俯卧撑', 3, 6, 10, 75], ['反向飞鸟', 2, 10, 15, 60], ['鸟狗式', 2, 6, 10, 60]]
    ]);
  plan('posture_gym', '坐姿划船与肩胛控制', '从有支撑的划船开始，把背部发力和躯干控制分开练。',
    ['posture', 'reshape'], start, gym, 25, ['肩背', '腰腹'], '身体控制', '坐姿划船改为胸部支撑划船，先减少躯干晃动。', [
      ['支撑与后展', ['肩背活动', 2, 8, 12, 45], ['胸部支撑划船', 3, 8, 12, 90], ['蝴蝶机反向飞鸟', 3, 10, 15, 60], ['死虫式', 3, 6, 10, 60]],
      ['坐姿推拉', ['坐姿划船', 3, 8, 12, 90], ['坐姿器械推胸', 3, 8, 12, 90], ['面拉', 3, 10, 15, 60], ['鸟狗式', 2, 6, 10, 60]]
    ]);

  // 心肺与日常健康
  plan('once_a_week', '每周先动一次', '用几个站姿动作热身，再轻松走一段，给一周留一个运动时段。',
    ['health', 'fat_loss'], start, portable, 10, ['全身'], '力量与有氧', '扶墙提踵，步行按能轻松聊天的速度走。', [
      ['活动与散步', ['肩背活动', 2, 6, 8, 30], ['站姿提踵', 2, 8, 10, 45], ['步行', 5]]
    ]);
  plan('treadmill_two', '跑步机双练', '一次缓坡快走、一次平路匀速，按能说话的速度练耐力。',
    ['health', 'fat_loss'], regular, simple, 25, ['全身'], '纯有氧', '减小坡度，匀速跑可先改成平路走。', [
      ['缓坡健走', ['跑步机坡走', 20]], ['平路匀速', ['跑步机匀速', 25]]
    ]);
  plan('walk_easy', '散步养成三练', '从十分钟开始，逐次多走一点，室内外都能完成。',
    ['health', 'fat_loss'], start, portable, 15, ['全身'], '纯有氧', '可以放慢速度，累了就停，记录实际走过的分钟。', [
      ['轻松散步', ['步行', 10]], ['平路散步', ['步行', 12]], ['延长步行', ['步行', 15]]
    ]);
  plan('easy_spin', '单车轻松骑', '低阻力起步，中间一次稍长，最后一次轻松骑。',
    ['health', 'fat_loss'], start, simple, 20, ['臀腿'], '纯有氧', '降低单车阻力，保持呼吸平稳。', [
      ['熟悉踏频', ['单车', 15]], ['匀速耐力', ['单车', 20]], ['轻松恢复', ['单车', 12]]
    ]);
  plan('cardio_mix', '椭圆机与单车交替练', '在椭圆机踏步和坐姿骑行之间切换，长短练习交错安排。',
    ['health', 'fat_loss'], regular, gym, 30, ['全身'], '纯有氧', '缩短椭圆机步幅，骑行时把阻力调低。', [
      ['全身协调', ['椭圆机', 20]], ['持续骑行', ['单车', 30]], ['连续踏步', ['椭圆机', 25]], ['轻松骑行', ['单车', 20]]
    ]);

  // 力量与运动表现
  plan('bar_two', '杠铃力量双练', '两天分练深蹲与硬拉，各配一次上身推拉，组间充分休息。',
    ['strength', 'muscle_gain'], advanced, gym, 45, ['全身'], '力量训练', '深蹲先徒手练轨迹，卧推使用安全架或请人保护。', [
      ['蹲推划', ['杠铃深蹲', 4, 4, 6, 180], ['平板卧推', 4, 4, 6, 150], ['杠铃划船', 3, 6, 8, 120], ['死虫式', 2, 8, 12, 60]],
      ['硬拉与推举', ['传统硬拉', 3, 4, 6, 180], ['站姿实力推', 4, 4, 6, 150], ['杠铃划船', 4, 6, 8, 120], ['臀桥', 2, 10, 15, 60]]
    ]);
  plan('db_strength', '哑铃基础力量', '三次分别先练深蹲、推肩和髋铰链，用较低次数练稳定发力。',
    ['strength', 'muscle_gain'], regular, simple, 30, ['全身'], '力量训练', '高脚杯深蹲可改为徒手深蹲，俯卧撑可改跪姿。', [
      ['蹲起发力', ['高脚杯深蹲', 4, 5, 8, 120], ['哑铃俯身划船', 3, 6, 8, 105], ['俯卧撑', 3, 5, 8, 90], ['死虫式', 2, 6, 10, 60]],
      ['推举发力', ['站姿哑铃推肩', 4, 5, 8, 120], ['哑铃分腿蹲', 3, 5, 8, 105], ['反向飞鸟', 3, 10, 12, 75], ['鸟狗式', 2, 6, 8, 60]],
      ['髋部发力', ['哑铃罗马尼亚硬拉', 4, 5, 8, 120], ['哑铃俯身划船', 4, 6, 8, 105], ['俯卧撑', 3, 5, 8, 90]]
    ]);
  plan('pullup_three', '单杠推拉力量', '需要能独立完成引体向上。正握和反握分开练，中间一天练下肢。',
    ['strength', 'muscle_gain'], advanced, ['户外', '健身房', '家里有简单器械'], 25, ['肩背', '胸肌', '手臂'], '徒手训练', '引体向上可用脚踩稳固踏台辅助，俯卧撑可改跪姿。', [
      ['正握与推撑', ['引体向上', 4, 3, 6, 150], ['俯卧撑', 4, 6, 12, 90], ['死虫式', 2, 8, 12, 60]],
      ['下肢与躯干', ['徒手深蹲', 4, 12, 15, 90], ['臀桥', 3, 12, 15, 75], ['站姿提踵', 3, 12, 15, 60], ['鸟狗式', 2, 8, 10, 60]],
      ['反握与推撑', ['反握引体向上', 4, 4, 8, 135], ['俯卧撑', 4, 8, 12, 90], ['仰卧举腿', 3, 6, 10, 75]]
    ]);

  function days(id) {
    return (weeks[id] || []).map(function (day, i) {
      var dayId = 'ABCDEF'[i];
      return { id: dayId, name: day[0], slots: day.slice(1).map(function (row, j) {
        var name = row[0], ex = exercises[name], cardio = ex.role === 'cardio';
        return {
          id: id + '_' + dayId + (j + 1), name: name, role: ex.role, equip: ex.equip, lift: lifts[name] || null,
          init: { type: 'fixed', value: ex.weight }, step: null, roundProg: false, noRotate: true,
          prog: cardio ? 'cardio' : 'dual',
          scheme: cardio ? { minutes: row[1], weight: 0, rest: 0 } :
            { sets: row[1], repMin: row[2], repMax: row[3], rest: row[4], step: ex.step, weight: ex.weight }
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
      type: id === 'hybrid4' || id === 'liss3' ? '力量与有氧' : '力量训练'
    };
  }
  var fullGym = ['哑铃', '杠铃', '器械'], withBar = fullGym.concat('单杠');
  describe('gzclp', ['strength', 'muscle_gain'], regular, withBar, 60, ['全身'],
    '杠铃深蹲 平板卧推 站姿实力推 传统硬拉 引体向上 高位下拉 罗马尼亚硬拉',
    '引体向上可换高位下拉，深蹲可先徒手练轨迹。');
  describe('sl5x5', ['strength'], regular, ['杠铃'], 60, ['全身'],
    '杠铃深蹲 平板卧推 潘德雷划船 站姿实力推 传统硬拉 线性',
    '先用轻杆熟悉轨迹，深蹲和卧推使用安全架。');
  describe('greyskull', ['strength', 'muscle_gain'], regular, ['杠铃', '单杠'], 45, ['全身'],
    '杠铃深蹲 平板卧推 潘德雷划船 站姿实力推 传统硬拉 反握引体向上 线性',
    '反握引体向上可用稳固踏台支撑双脚来辅助。');
  describe('531', ['strength', 'muscle_gain'], advanced, ['杠铃', '器械', '单杠'], 60, ['全身'],
    '杠铃深蹲 平板卧推 站姿实力推 传统硬拉 引体向上 波浪 训练最大重量',
    '需先设置四项最大力量。悬垂举腿可先屈膝抬腿。');
  describe('fierce5', ['muscle_gain', 'strength', 'fat_loss'], regular, withBar, 45, ['全身'],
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
  describe('strongcurves', ['reshape', 'muscle_gain'], regular, fullGym, 60, ['臀腿', '全身'],
    '臀推 腿外展 杠铃深蹲 传统硬拉 高脚杯深蹲',
    '臀推可换成徒手臀桥，分腿蹲先扶稳支撑。');
  describe('liss3', ['fat_loss', 'health'], regular, withBar.concat('跑步机', '单车'), 60, ['全身'],
    '跑步机坡走 单车 杠铃深蹲 平板卧推 罗马尼亚硬拉 稳态有氧',
    '降低跑步机坡度或单车阻力，保持能说话的强度。');
  describe('hybrid4', ['fat_loss', 'health', 'strength'], regular, fullGym.concat('跑步机', '单车'), 45, ['全身'],
    '跑步机坡走 单车 杠铃深蹲 平板卧推 站姿实力推 稳态有氧',
    '分腿蹲可先双脚着地，单车从低阻力开始。');

  function enrich(c) {
    var out = Object.assign({}, c, classic[c.id]);
    if (classic[c.id]) out.frequency = parseInt(out.days.replace(/\D/g, ''), 10);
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
    reshape: '线条 塑形', posture: '姿态 圆肩 含胸 挺拔', health: '体能 耐力 习惯', strength: '力气'
  };
  function searchable(c) {
    var text = [c.name, c.id, c.blurb, c.days, c.minutes + '分钟', c.type].concat(
      c.part, c.equipment, c.experience, c.place, c.keywords,
      c.goals.map(function (g) { return goals[g] + ' ' + synonyms[g]; }));
    if (c.equipment[0] === '无需器械') text.push('徒手 自重 无器械');
    if (c.part.indexOf('腰腹') >= 0) text.push('核心 腹肌');
    return text.map(normalize).join(' ');
  }
  function search(catalog, query, selected) {
    var words = (query || '').trim().split(/\s+/).filter(Boolean).map(normalize);
    return catalog.filter(function (c) {
      if (!filters.every(function (f) { return accepts(c, f.key, selected && selected[f.key]); })) return false;
      if (!words.length) return true;
      var text = searchable(c);
      return words.every(function (word) { return text.indexOf(word) >= 0; });
    });
  }

  // 列表按「包含某器材」筛选；匹配时必须能备齐全部器材，徒手计划不额外要求器材。
  function match(catalog, preferences) {
    var p = preferences || {}, gear = list(p.equipment);
    var constraints = ['place', 'equipment', 'frequency', 'minutes'];
    var matches = [], nearest = [], gaps = Infinity;
    catalog.forEach(function (c) {
      var missing = constraints.filter(function (key) {
        if (key === 'equipment') return gear.length && c.equipment.some(function (e) {
          return e !== '无需器械' && gear.indexOf(e) < 0;
        });
        return !accepts(c, key, p[key]);
      });
      if (!missing.length) matches.push(c);
      else if (missing.length <= gaps) {
        if (missing.length < gaps) nearest = [];
        gaps = missing.length;
        nearest.push({ plan: c, missing: missing });
      }
    });
    // 每个维度的权重大于后续各项总和。同分保留发布顺序，不使用性别、浏览入口或历史数据。
    function score(c) {
      var primary = c.goals.indexOf(p.goal);
      var n = primary >= 0 ? 128 : 0;
      if (c.experience.indexOf(p.experience) >= 0) n += 64;
      if (p.secondary !== p.goal && c.goals.indexOf(p.secondary) >= 0) n += 32;
      if (c.part.indexOf(p.part) >= 0) n += 16;
      if (c.part.indexOf(p.secondaryPart) >= 0) n += 8;
      if (primary === 0) n += 4;
      if (gear.length && gear.indexOf(c.equipment[0]) >= 0) n += 2;
      if (!p.minutes && c.minutes <= 15) n += 1;
      return n;
    }
    matches.sort(function (a, b) { return score(b) - score(a); });
    if (matches.length) return { matches: matches, reason: '', relax: [] };

    // 仅提示最少需要改动的条件，不自动放宽限制或替换训练日。
    var relax = constraints.filter(function (key) {
      return nearest.some(function (item) { return item.missing.indexOf(key) >= 0; });
    });
    var labels = { place: '场地', equipment: '器材', frequency: '每周频次', minutes: '单次时长' };
    var reason = '当前计划库中没有可选计划。';
    if (gaps === 1) {
      var suggestions = relax.map(function (key) {
        var values = nearest.filter(function (item) { return item.missing[0] === key; })
          .map(function (item) { return item.plan[key]; });
        if (key === 'minutes') return '每次留出至少 ' + Math.min.apply(null, values) + ' 分钟';
        if (key === 'frequency') {
          values.sort(function (a, b) { return Math.abs(a - p.frequency) - Math.abs(b - p.frequency); });
          return '改为每周 ' + values[0] + ' 练';
        }
        return '调整' + labels[key];
      });
      reason = '其他条件不变，可以' + suggestions.join('，或') + '。';
    } else if (nearest.length) {
      reason = '最接近的计划也需要同时调整' + nearest[0].missing.map(function (k) { return labels[k]; }).join('和') + '。';
    }
    return { matches: matches, reason: reason, relax: relax };
  }

  return { plans: plans, days: days, filters: filters, enrich: enrich, search: search, match: match };
});

