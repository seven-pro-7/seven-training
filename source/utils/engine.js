/**
 * 综合力量与体能训练计划引擎（小程序 / H5 共用）
 *
 * 架构边界：
 *  1. 共享用户基础数据底座（BASE_KEYS）：oneRM（四大项基础 1RM）、bodyWeight、heightCm、barWeight、plates、rounding、shareProfile
 *     —— 全计划共用，切换计划保持不变，作为所有计划的统一换算基础。
 *  2. 底座通用换算层（weightFromBase / baseOneRM / repRangePct）：
 *     —— 完全脱离 GZCLP 与任何具体计划，按「基础 1RM × 动作生物力学系数 × 计划声明的目标强度」换算并按器材物理档位取整。
 *  3. 多计划独立运行层（PLAN_KEYS + 可插拔进阶策略）：
 *     —— GZCLP、StrongLifts 5×5、Greyskull LP、5/3/1 BBB、Fierce 5、GBR、PHUL、PHAT、PPL、Strong Curves
 *        各自独立维护训练日、槽位、参数与历史记录，互不以 GZCLP 逻辑或历史记录推导其他计划。
 *  4. 事件溯源：每次仅记录真实完成的重量与次数，所有下次目标与统计由该计划自己的记录回放得出。
 */
(function (root, factory) {
  var api = factory(typeof module !== 'undefined' && module.exports ? require('./plan-catalog') : root.PlanCatalog,
    typeof module !== 'undefined' && module.exports ? require('./first-load-reference') : null);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GZ = api;
})(typeof window !== 'undefined' ? window : this, function (Catalog, FirstLoad) {
  'use strict';

  // ---------- 基础常量 ----------
  var VERSION = 1;
  var DAYS_VERSION = 8; // v7：T1/T2 交错配对。v8 不改动作名单，只把 T2/T3 首周改成与 modelWeight 同一公式。已练过的槽位沿用当时重量。
  var LIFTS = { squat: '杠铃深蹲', bench: '平板卧推', deadlift: '传统硬拉', ohp: '站姿实力推' };
  var LIFT_ORDER = ['squat', 'bench', 'deadlift', 'ohp'];
  var STEP_KEYS = [
    { key: 't1u', label: 'T1 上肢加重步幅', note: '默认 2.5 kg' },
    { key: 't1l', label: 'T1 下肢加重步幅', note: '默认 5 kg' },
    { key: 't2u', label: 'T2 上肢加重步幅', note: '' },
    { key: 't2l', label: 'T2 下肢加重步幅', note: '' },
    { key: 't3u', label: 'T3 上肢加重步幅', note: '按档位取整' },
    { key: 't3l', label: 'T3 下肢加重步幅', note: '' }
  ];

  // 全局通用槽位角色（全计划统一：main 主项 / assist 辅助 / accessory 孤立 / cardio 有氧）
  var ROLE_ORDER = ['main', 'assist', 'accessory', 'cardio'];
  var ROLE_RANK = { main: 1, assist: 2, accessory: 3, cardio: 4 };
  var ROLE_COLORS = { main: '#2D8A5B', assist: '#8CCFA9', accessory: '#CBD0D8', cardio: '#3B6E9C' };
  var ROLE_REST = { main: 180, assist: 150, accessory: 75, cardio: 0 };
  var LEGACY_ROLE_MAP = {
    main: 'main', assist: 'assist', accessory: 'accessory', cardio: 'cardio',
    T1: 'main', T2: 'assist', T3: 'accessory', C: 'cardio'
  };
  function normalizeRole(v, fallbackEquip, prog) {
    if (v && LEGACY_ROLE_MAP[v]) return LEGACY_ROLE_MAP[v];
    if (prog === 'cardio' || fallbackEquip === '有氧') return 'cardio';
    return 'accessory';
  }
  function slotRole(s) {
    if (!s) return 'accessory';
    return normalizeRole(s.role || s.tier, s.equip, s.prog);
  }

  // GZCLP 专属阶段定义（仅 gzclp 进阶使用，按通用 role 键控）
  var STAGES = {
    main: {
      // 原版 GZCLP 基础总次数：5×3+=15、6×2+=12、10×1+=10；达到即加重并留在本阶，未达即降阶。
      '5×3+': { sets: 5, reps: 3, add: 3, hold: 3, next: '6×2+' },
      '6×2+': { sets: 6, reps: 2, add: 2, hold: 2, next: '10×1+' },
      '10×1+': { sets: 10, reps: 1, add: 1, hold: 1, next: null }
    },
    assist: {
      '3×10': { sets: 3, reps: 10, next: '3×8' },
      '3×8': { sets: 3, reps: 8, next: '3×6' },
      '3×6': { sets: 3, reps: 6, next: '3×10' }
    },
    accessory: { '3×15+': { sets: 3, reps: 15 } }
  };
  var FIRST_STAGE = { main: '5×3+', assist: '3×10', accessory: '3×15+' };

  // 统一语义色板（Paper / Ink / Mint / Rust 去荧光化映射，见 DESIGN.md）
  var JUDGE_COLORS = {
    '加重': '#E06A3C', '建议负重': '#7A5C99', '保持': '#2D8A5B', '建议降阶': '#C97A18',
    '降阶': '#7A5C99', '退阶': '#7A5C99', '重置': '#C83E3B', '减载': '#3B6E9C', '跳过': '#9CA3AF', '替换': '#7A5C99',
    '减轻': '#C97A18', '未完成': '#C97A18', '纪录': '#E06A3C', '完成': '#2D8A5B'
  };
  var JUDGE_ICON = { '加重': '↑', '建议负重': '＋', '保持': '=', '建议降阶': '!', '降阶': '↓', '退阶': '↓', '重置': '↺', '减载': '~', '跳过': '–', '替换': '⇄', '减轻': '↓', '未完成': '!', '纪录': '↑', '完成': '=' };
  var INS_ICON = { info: 'i', up: '↑', warn: '!', tip: '→', trend: '↗' };
  function dateLabel(d) {
    if (!d) return '';
    var p = d.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return (+p[1]) + '月' + (+p[2]) + '日 周' + '日一二三四五六'.charAt(dt.getDay());
  }
  function shortMonthDay(d) {
    if (!d) return '';
    var s = String(d).trim();
    var m = s.match(/(?:^\d{4}-)?0?(\d{1,2})[-/]0?(\d{1,2})$/);
    if (m) return Number(m[1]) + '/' + Number(m[2]);
    return s.replace(/^0/, '').replace(/-0?/g, '/');
  }
  function backupLabel(ts) {
    if (!ts) return '从未备份';
    var d = Math.floor((Date.now() - ts) / 86400000);
    return d <= 0 ? '今天已备份' : d + ' 天前备份';
  }
  function fmtRest(s) { var m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }

  /**
   * 动作库 —— 每个动作归入 5 类器械：杠铃 / 哑铃 / 自重 / 负重 / 器械（固定器械·绳索）
   * 列：[层级, 名称, 部位, 器械, 说明, 基准主项, 系数, 取整档]
   *  - 基准主项：该动作的重量挂在四大项哪一项的 1RM 上（squat/bench/deadlift/ohp）
   *  - 系数：该动作「推荐重量」占基准主项 1RM 的比例（杠铃=总重；哑铃=单只；器械=配重片；负重=外加重量）
   *  - 取整档：该器械的最小可加重量（杠铃 2.5 / 哑铃见哑铃阶梯 / 器械 5 / 负重 1.25 或 2.5）
   *  依据：NSCA %1RM–次数表（10RM≈75%、15RM≈65%）、Strength Level / Symmetric Strength / ExRx 的动作间强度比例，
   *  哑铃单只≈杠铃 1RM×(0.36~0.40)、变式相对主项 0.75~0.85 等，见 RULES_WEIGHT 的说明。
   */
  var LIB = [
    // ---- main：四大项核心复合主项 ----
    ['main', '杠铃深蹲', '下肢·蹲', '杠铃', '主项；末组 AMRAP ≥ 3 次加重，低于 3 次进入 6×2+', 'squat', 1, 2.5],
    ['main', '传统硬拉', '下肢·髋铰链', '杠铃', '主项；髋主导拉起', 'deadlift', 1, 2.5],
    ['main', '平板卧推', '上肢·水平推', '杠铃', '主项；胸大肌主导', 'bench', 1, 2.5],
    ['main', '站姿实力推', '上肢·垂直推', '杠铃', '主项；站姿推举', 'ohp', 1, 2.5],
    // ---- assist：次级复合与主项变式 ----
    ['assist', '前蹲', '下肢·蹲', '杠铃', '股四头肌与核心；约为深蹲的 82%', 'squat', 0.82, 2.5],
    ['assist', '箱式深蹲', '下肢·蹲', '杠铃', '坐箱停顿，强化底部发力；约为深蹲的 90%', 'squat', 0.9, 2.5],
    ['assist', '泽奇深蹲', '下肢·蹲', '杠铃', '肘托杠深蹲，躯干承重更强；约为深蹲的 80%', 'squat', 0.8, 2.5],
    ['assist', '史密斯深蹲', '下肢·蹲', '器械', '固定轨道深蹲，稳定性高，适合新手与股四强化；约为深蹲的 90%', 'squat', 0.9, 2.5],
    ['assist', '罗马尼亚硬拉', '下肢·髋铰链', '杠铃', '腘绳肌主导；约为硬拉的 75%', 'deadlift', 0.75, 2.5],
    ['assist', '直腿硬拉', '下肢·髋铰链', '杠铃', '膝关节微屈的髋铰链变式；约为硬拉的 70%', 'deadlift', 0.7, 2.5],
    ['assist', '赤字硬拉', '下肢·髋铰链', '杠铃', '站垫高平台拉，强化起拉段；约为硬拉的 90%', 'deadlift', 0.9, 2.5],
    ['assist', '架上拉', '下肢·髋铰链', '杠铃', '膝上起拉，强化锁定段；约为硬拉的 105%', 'deadlift', 1.05, 2.5],
    ['assist', '相扑硬拉', '下肢·髋铰链', '杠铃', '宽站距窄握距硬拉，髋外展与臀腿参与更高；约为硬拉的 98%', 'deadlift', 0.98, 2.5],
    ['assist', '六角杠硬拉', '下肢·髋铰链', '杠铃', '中立握六角杠起拉，躯干更直、下背负荷更友好；约为硬拉的 102%', 'deadlift', 1.02, 2.5],
    ['assist', '哑铃罗马尼亚硬拉', '下肢·髋铰链', '哑铃', '哑铃贴腿下放的髋铰链，活动自由；单只≈硬拉的 30%', 'deadlift', 0.3, 2],
    ['assist', '杠铃早安式', '下肢·髋铰链', '杠铃', '扛杠屈髋体前屈，强化腘绳肌与竖脊肌；约为硬拉的 45%', 'deadlift', 0.45, 2.5],
    ['assist', '臀推', '下肢·髋伸', '杠铃', '臀大肌主导；可达硬拉的 100%', 'deadlift', 1, 2.5],
    ['assist', '暂停卧推', '上肢·水平推', '杠铃', '触胸停顿1秒，消除反弹借力；约为卧推的 92%', 'bench', 0.92, 2.5],
    ['assist', '窄距卧推', '上肢·水平推', '杠铃', '三头侧重；约为卧推的 85%', 'bench', 0.85, 2.5],
    ['assist', '上斜卧推', '上肢·水平推', '杠铃', '上胸侧重；约为卧推的 80%', 'bench', 0.8, 2.5],
    ['assist', '史密斯卧推', '上肢·水平推', '器械', '固定轨道卧推，无需平衡杠铃，方便力竭安全锁定；约为卧推的 90%', 'bench', 0.9, 2.5],
    ['assist', '坐姿器械推胸', '上肢·水平推', '器械', '固定轨迹坐姿推胸，专注胸大肌发力；配重约为卧推的 85%', 'bench', 0.85, 5],
    ['assist', '俯卧撑', '上肢·水平推', '自重', '经典自重水平推，兼顾胸大肌、前束与核心稳定', 'bench', 0, 0],
    ['assist', '杠铃推举', '上肢·垂直推', '杠铃', '坐姿杠铃推举，靠背稳定躯干强化肩部推力；约为站姿实力推的 110%', 'ohp', 1.1, 2.5],
    ['assist', '坐姿器械推肩', '上肢·垂直推', '器械', '固定轨迹坐姿推肩，稳定安全；配重约为实力推的 85%', 'ohp', 0.85, 5],
    ['assist', '站姿哑铃推肩', '上肢·垂直推', '哑铃', '站姿双臂哑铃推举，兼顾核心抗伸展；单只≈实力推的 38%', 'ohp', 0.38, 2],
    ['assist', '潘德雷划船', '上肢·水平拉', '杠铃', '躯干平行地面、每下回落地面停顿爆发拉起；约为卧推的 90%', 'bench', 0.9, 2.5],
    ['assist', '杠铃划船', '上肢·水平拉', '杠铃', '45° 俯身正握杠铃划船，发展背部厚度；约为卧推的 95%', 'bench', 0.95, 2.5],
    ['assist', 'T杠划船', '上肢·水平拉', '杠铃', '窄握对握 T 杠划船，专注中背厚度；约为卧推的 80%', 'bench', 0.8, 2.5],
    ['assist', '胸部支撑划船', '上肢·水平拉', '器械', '胸靠消除腰部借力的水平拉；配重约为卧推的 70%', 'bench', 0.7, 2.5],
    ['assist', '坐姿哑铃推肩', '上肢·垂直推', '哑铃', '坐姿靠背肩部容量；单只≈实力推的 45%', 'ohp', 0.45, 2],
    ['assist', '阿诺德推举', '上肢·垂直推', '哑铃', '掌心由内向外旋转推举，三角肌前中束；单只≈实力推的 38%', 'ohp', 0.38, 2],
    ['assist', '哑铃卧推', '上肢·水平推', '哑铃', '活动范围大；单只≈卧推的 38%', 'bench', 0.38, 2],
    ['assist', '上斜哑铃卧推', '上肢·水平推', '哑铃', '上胸容量；单只≈卧推的 30%', 'bench', 0.3, 2],
    ['assist', '单臂哑铃划船', '上肢·水平拉', '哑铃', '单手扶凳单侧背阔；单只≈卧推的 35%', 'bench', 0.35, 2],
    ['assist', '哑铃俯身划船', '上肢·水平拉', '哑铃', '双手持哑铃同时俯身划船；单只≈卧推的 32%', 'bench', 0.32, 2],
    ['assist', '反向划船', '上肢·水平拉', '自重', '低杠仰卧拉胸触杠，新手友好的自重水平拉', 'bench', 0, 0],
    ['assist', '引体向上', '上肢·垂直拉', '自重', '正握宽距垂直拉复合动作；以体重做次数，无外加重量', 'bench', 0, 0],
    ['assist', '负重引体向上', '上肢·垂直拉', '负重', '腰挂负重片正握引体；外加重量≈卧推的 10%，起步附加体重 5~10%', 'bench', 0.1, 2.5],
    ['assist', '反握引体向上', '上肢·垂直拉', '自重', '掌心朝内的反握垂直拉，二头参与更高；以体重做次数', 'bench', 0, 0],
    ['assist', '助力引体向上', '上肢·垂直拉', '器械', '跪垫辅助引体机（配重越大助力越多）；配重约为卧推的 45%', 'bench', 0.45, 5],
    ['assist', '高位下拉', '上肢·垂直拉', '器械', '正握宽距垂直拉复合动作；配重约为卧推的 78%', 'bench', 0.78, 2.5],
    ['assist', '对握高位下拉', '上肢·垂直拉', '器械', '中立握垂直拉；配重约为卧推的 72%', 'bench', 0.72, 2.5],
    ['assist', '反握高位下拉', '上肢·垂直拉', '器械', '反握垂直拉，肘部更靠近身体；配重约为卧推的 70%', 'bench', 0.7, 2.5],
    ['assist', '俯身划船', '上肢·水平拉', '杠铃', '反握/低角度俯身杠铃划船，下背阔参与更高；约为卧推的 85%', 'bench', 0.85, 2.5],
    ['assist', '山羊挺身', '下背·伸髋', '自重', '45° 罗马椅伸髋辅助；以体重做次数，需要时再手动加重', 'deadlift', 0, 0],
    ['assist', '高脚杯深蹲', '下肢·蹲', '哑铃', '胸前捧哑铃深蹲变式，躯干直立；单只≈深蹲的 35%', 'squat', 0.35, 2],
    ['assist', '保加利亚分腿蹲', '下肢·单腿', '哑铃', '后脚垫高单腿蹲变式；单只≈深蹲的 20%', 'squat', 0.2, 2],
    ['assist', '哑铃分腿蹲', '下肢·单腿', '哑铃', '前后脚原地分腿下蹲，稳定易上手；单只≈深蹲的 24%', 'squat', 0.24, 2],
    ['assist', '哑铃弓步蹲', '下肢·单腿', '哑铃', '双手持哑铃跨步弓步下蹲；单只≈深蹲的 22%', 'squat', 0.22, 2],
    ['assist', '杠铃弓步', '下肢·单腿', '杠铃', '背杠跨步弓步蹲；约为深蹲的 50%', 'squat', 0.5, 2.5],
    ['assist', '双杠臂屈伸', '上肢·水平推', '自重', '下胸与三头；以体重做次数', 'bench', 0, 0],
    ['assist', '负重双杠臂屈伸', '上肢·水平推', '负重', '腰挂负重片双杠臂屈伸；外加重量≈卧推的 12%', 'bench', 0.12, 2.5],
    ['assist', '腿举', '下肢·蹲', '器械', '45° 倒蹬腿举机；配重约为深蹲的 140%', 'squat', 1.4, 5],
    ['assist', '哈克深蹲', '下肢·蹲', '器械', '斜靠滑轨哈克深蹲机，股四头肌容量；配重约为深蹲的 90%', 'squat', 0.9, 5],
    ['assist', '坐姿划船', '上肢·水平拉', '器械', '低位绳索坐姿划船，背部厚度；配重约为卧推的 70%', 'bench', 0.7, 2.5],
    // ---- accessory：单关节孤立与核心补充（引体、下拉、划船等复合拉归入 assist） ----
    ['accessory', '直臂下压', '上肢·垂直拉', '器械', '高位绳索直臂下压，背阔孤立；配重约为卧推的 25%', 'bench', 0.25, 2.5],
    ['accessory', '绳索下压', '上肢·伸肘', '器械', '直杆/V杆高位下压，三头外侧头主项；配重约为卧推的 30%', 'bench', 0.3, 2.5],
    ['accessory', '绳索三头屈伸', '上肢·伸肘', '器械', '麻绳分叉下拉屈伸，底部外展充分收缩三头；配重约为卧推的 25%', 'bench', 0.25, 2.5],
    ['accessory', '过头绳索臂屈伸', '上肢·伸肘', '器械', '拉长位练三头长头，增肌优于下压（Maeo 2023）；配重约为卧推的 22%', 'bench', 0.22, 2.5],
    ['accessory', '仰卧臂屈伸', '上肢·伸肘', '杠铃', 'EZ 杆仰卧臂屈伸，三头长头；约为卧推的 30%', 'bench', 0.3, 2.5],
    ['accessory', '哑铃颈后臂屈伸', '上肢·伸肘', '哑铃', '坐姿或站姿过头颈后伸肘，拉长三头长头；单只≈卧推的 18%', 'bench', 0.18, 1],
    ['accessory', '仰卧哑铃臂屈伸', '上肢·伸肘', '哑铃', '仰卧双哑铃耳侧屈伸，手腕压力小；单只≈卧推的 16%', 'bench', 0.16, 1],
    ['accessory', '面拉', '肩·后束', '器械', '龙门架麻绳拉向额头外旋，肩袖与后束；配重约为卧推的 22%', 'bench', 0.22, 2.5],
    ['accessory', '绳索夹胸', '上肢·水平内收', '器械', '龙门架双侧夹胸，胸大肌持续张力；单侧配重约为卧推的 15%', 'bench', 0.15, 2.5],
    ['accessory', '蝴蝶机夹胸', '上肢·水平内收', '器械', '固定轨迹坐姿夹胸，胸大肌孤立收缩；配重约为卧推的 45%', 'bench', 0.45, 5],
    ['accessory', '平板哑铃飞鸟', '上肢·水平内收', '哑铃', '胸大肌拉长位孤立；单只≈卧推的 16%', 'bench', 0.16, 2],
    ['accessory', '俯卧腿弯举', '下肢·屈膝', '器械', '俯卧垫上屈膝，腘绳肌容量；配重约为深蹲的 30%', 'squat', 0.3, 2.5],
    ['accessory', '坐姿腿弯举', '下肢·屈膝', '器械', '屈髋位拉长腘绳肌，增肌优于俯卧位（Maeo 2021）；配重约为深蹲的 35%', 'squat', 0.35, 2.5],
    ['accessory', '坐姿腿屈伸', '下肢·伸膝', '器械', '股四头肌容量；配重约为深蹲的 40%', 'squat', 0.4, 2.5],
    ['accessory', '单腿腿屈伸', '下肢·伸膝', '器械', '单侧股四头肌；配重约为深蹲的 25%', 'squat', 0.25, 2.5],
    ['accessory', '腿外展', '下肢·髋外展', '器械', '坐姿外展机，臀中肌与臀小肌；配重约为深蹲的 40%', 'squat', 0.4, 5],
    ['accessory', '腿内收', '下肢·髋内收', '器械', '坐姿内收机，大腿内侧内收肌群；配重约为深蹲的 40%', 'squat', 0.4, 5],
    ['accessory', '臀桥', '下肢·髋伸', '自重', '仰卧屈膝顶髋，激活与强化臀大肌；以体重做次数', 'deadlift', 0, 0],
    ['accessory', '绳索后踢', '下肢·髋伸', '器械', '低位绳索绑踝向后伸髋，臀大肌孤立；配重约为硬拉的 14%', 'deadlift', 0.14, 2.5],
    ['accessory', '提踵', '下肢·踝', '器械', '站姿提踵机，直膝侧重小腿腓肠肌；配重约为深蹲的 60%', 'squat', 0.6, 5],
    ['accessory', '坐姿提踵', '下肢·踝', '器械', '坐姿屈膝提踵机，侧重小腿比目鱼肌；配重约为深蹲的 45%', 'squat', 0.45, 5],
    ['accessory', '腿举提踵', '下肢·踝', '器械', '腿举机前脚掌蹬伸提踵；配重约为深蹲的 90%', 'squat', 0.9, 5],
    ['accessory', '杠铃弯举', '上肢·屈肘', '杠铃', '站姿直杆二头主项；约为卧推的 40%', 'bench', 0.4, 2.5],
    ['accessory', 'EZ杆弯举', '上肢·屈肘', '杠铃', 'EZ 杆半旋握，腕部压力更小；约为卧推的 38%', 'bench', 0.38, 2.5],
    ['accessory', '牧师凳弯举', '上肢·屈肘', '杠铃', '上臂贴斜板锁定防借力，强化二头短头与肱肌；约为卧推的 34%', 'bench', 0.34, 2.5],
    ['accessory', '绳索弯举', '上肢·屈肘', '器械', '低位绳索直杆弯举，全程张力稳定；配重约为卧推的 25%', 'bench', 0.25, 2.5],
    ['accessory', '哑铃弯举', '上肢·屈肘', '哑铃', '站姿交替/同步旋后弯举，二头容量；单只≈卧推的 15%', 'bench', 0.15, 1],
    ['accessory', '锤式弯举', '上肢·屈肘', '哑铃', '对握屈肘，强化肱桡肌与二头；单只≈卧推的 17%', 'bench', 0.17, 1],
    ['accessory', '上斜哑铃弯举', '上肢·屈肘', '哑铃', '仰靠上斜凳肩伸位拉长二头长头；单只≈卧推的 12%', 'bench', 0.12, 1],
    ['accessory', '哑铃侧平举', '肩·中束', '哑铃', '三角肌中束；单只≈卧推的 14%', 'bench', 0.14, 1],
    ['accessory', '绳索侧平举', '肩·中束', '器械', '低位绳索单侧外展，底部仍有张力；单侧配重约为卧推的 7%', 'bench', 0.07, 1.25],
    ['accessory', '哑铃前平举', '肩·前束', '哑铃', '直臂向前抬至肩高，三角肌前束孤立；单只≈实力推的 16%', 'ohp', 0.16, 1],
    ['accessory', '反向飞鸟', '肩·后束', '哑铃', '俯身哑铃外展，三角肌后束；单只≈卧推的 12%', 'bench', 0.12, 1],
    ['accessory', '蝴蝶机反向飞鸟', '肩·后束', '器械', '面朝靠垫坐姿后展，精准孤立三角肌后束；配重约为卧推的 30%', 'bench', 0.3, 5],
    ['accessory', '哑铃耸肩', '肩·斜方', '哑铃', '双手垂握哑铃垂直耸肩，斜方肌上束；单只≈硬拉的 30%', 'deadlift', 0.3, 2],
    ['accessory', '杠铃耸肩', '肩·斜方', '杠铃', '直杆垂握耸肩，可承更大负荷；约为硬拉的 75%', 'deadlift', 0.75, 2.5],
    ['accessory', '卷腹', '核心·屈曲', '自重', '仰卧卷起肩胛骨，专注腹直肌上段；以体重做次数', 'squat', 0, 0],
    ['accessory', '绳索跪姿卷腹', '核心·屈曲', '器械', '高位麻绳跪姿含胸卷腹，最易渐进负重练腹；配重约为深蹲的 30%', 'squat', 0.3, 2.5],
    ['accessory', '悬垂举腿', '核心·屈髋', '自重', '单杠悬垂收腿卷骨盆，下腹与髋屈肌；以体重做次数', 'squat', 0, 0],
    ['accessory', '仰卧举腿', '核心·屈髋', '自重', '仰卧直腿/微屈膝抬腿，强化下腹与骨盆后倾；以体重做次数', 'squat', 0, 0],
    ['accessory', '健腹轮', '核心·抗伸展', '自重', '跪姿滚轮前推保持腰椎中立，高效核心抗伸展；以体重做次数', 'squat', 0, 0],
    ['accessory', '死虫式', '核心·抗伸展', '自重', '仰卧对侧手脚交替伸展贴地护腰，深层核心稳定；以体重做次数', 'squat', 0, 0],
    ['accessory', '绳索伐木', '核心·旋转', '器械', '中/高位绳索斜向转体拉动，腹斜肌与核心抗旋转；配重约为卧推的 20%', 'bench', 0.2, 2.5],
    ['assist', '椅子起坐', '下肢·蹲', '自重', '用稳固的椅子辅助，坐稳再站起', 'squat', 0, 0],
    ['assist', '靠墙俯卧撑', '上肢·水平推', '自重', '双手扶墙，离墙越近越轻松', 'bench', 0, 0],
    ['assist', '肩背活动', '上肢·水平拉', '自重', '在舒适范围内活动肩背，轻轻收拢肩胛', 'bench', 0, 0],
    ['assist', '徒手深蹲', '下肢·蹲', '自重', '脚掌踏实，蹲到能稳定控制的深度', 'squat', 0, 0],
    ['assist', '跪姿俯卧撑', '上肢·水平推', '自重', '双膝着地，肩到膝保持直线', 'bench', 0, 0],
    ['accessory', '鸟狗式', '核心·抗伸展', '自重', '四点支撑，对侧手脚交替伸展', 'squat', 0, 0],
    ['accessory', '站姿提踵', '下肢·踝', '自重', '扶稳支撑，缓慢抬起和放下脚跟', 'squat', 0, 0],
    // ---- 有氧：只记分钟，不记重量，不挂 1RM ----
    ['cardio', '步行', '有氧·跑步', '有氧', '选平坦路面，以能轻松交谈的速度行走', 'bench', 0, 0],
    ['cardio', '跑步机匀速', '有氧·跑步', '有氧', '能完整说话的配速匀速跑；记实际分钟', 'bench', 0, 0],
    ['cardio', '跑步机坡走', '有氧·跑步', '有氧', '加坡度快走，能说话但略喘；记实际分钟', 'bench', 0, 0],
    ['cardio', '单车', '有氧·骑行', '有氧', '匀速骑行，能完整说话；记实际分钟', 'bench', 0, 0],
    ['cardio', '椭圆机', '有氧·椭圆', '有氧', '匀速踩踏，能完整说话；记实际分钟', 'bench', 0, 0],
    ['cardio', '划船机', '有氧·划船', '有氧', '匀速划船，能完整说话；记实际分钟', 'bench', 0, 0],
    ['cardio', '楼梯机', '有氧·台阶', '有氧', '匀速登阶，能说话但略喘；记实际分钟', 'bench', 0, 0]
  ].map(function (r) { return { role: r[0], name: r[1], part: r[2], equip: r[3], desc: r[4], base: r[5], ratio: r[6], inc: r[7] }; });

  var LIB_ALIAS = Object.assign(Object.create(null), { '早安式体前屈': '杠铃早安式' });
  var OLD_NAME = Object.create(null);
  Object.keys(LIB_ALIAS).forEach(function (key) { OLD_NAME[LIB_ALIAS[key]] = key; });
  // 查询时兼容两个名字，不改写旧记录、已暂停的计划或备份中的键。
  function libKey(map, name) {
    if (Object.prototype.hasOwnProperty.call(map, name)) return name;
    var alternate = LIB_ALIAS[name] || OLD_NAME[name];
    return alternate && Object.prototype.hasOwnProperty.call(map, alternate) ? alternate : name;
  }
  function libValue(map, name) {
    if (!map) return;
    var key = libKey(map, name);
    if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  }
  function libFind(name) {
    var key = LIB_ALIAS[name] || name;
    for (var i = 0; i < LIB.length; i++) if (LIB[i].name === key) return LIB[i];
    return null;
  }
  var PARTS = ['下肢·蹲', '下肢·髋铰链', '下肢·髋伸', '下肢·屈膝', '下肢·伸膝', '下肢·单腿', '下肢·踝', '下肢·髋外展', '下肢·髋内收',
    '上肢·水平推', '上肢·水平内收', '上肢·垂直推', '上肢·水平拉', '上肢·垂直拉', '上肢·屈肘', '上肢·伸肘',
    '肩·前束', '肩·中束', '肩·后束', '肩·斜方', '下背·伸髋', '核心·屈曲', '核心·屈髋', '核心·抗伸展', '核心·旋转', '核心',
    '有氧·跑步', '有氧·骑行', '有氧·划船', '有氧·椭圆', '有氧·台阶', '其他'];
  /** 动作库的筛选模式。部位仍保留，用来在同一个模式里再收窄。 */
  var PATTERNS = [
    { id: 'squat', label: '蹲', parts: ['下肢·蹲', '下肢·单腿'] },
    { id: 'hinge', label: '髋铰链', parts: ['下肢·髋铰链', '下肢·髋伸', '下背·伸髋'] },
    { id: 'legs', label: '腿部孤立', parts: ['下肢·屈膝', '下肢·伸膝', '下肢·踝', '下肢·髋外展', '下肢·髋内收'] },
    { id: 'hpush', label: '水平推', parts: ['上肢·水平推', '上肢·水平内收'] },
    { id: 'vpush', label: '垂直推', parts: ['上肢·垂直推'] },
    { id: 'hpull', label: '水平拉', parts: ['上肢·水平拉'] },
    { id: 'vpull', label: '垂直拉', parts: ['上肢·垂直拉'] },
    { id: 'arm', label: '手臂', parts: ['上肢·屈肘', '上肢·伸肘'] },
    { id: 'shoulder', label: '肩', parts: ['肩·前束', '肩·中束', '肩·后束', '肩·斜方'] },
    { id: 'core', label: '核心', parts: ['核心·屈曲', '核心·屈髋', '核心·抗伸展', '核心·旋转', '核心'] },
    { id: 'cardio', label: '有氧', parts: ['有氧·跑步', '有氧·骑行', '有氧·划船', '有氧·椭圆', '有氧·台阶'] },
    { id: 'other', label: '其他', parts: ['其他'] }
  ];
  function patternOfPart(part) {
    for (var i = 0; i < PATTERNS.length; i++) if (PATTERNS[i].parts.indexOf(part) >= 0) return PATTERNS[i];
    return PATTERNS[PATTERNS.length - 1];
  }
  function stampLib(x) { if (x && !x.pattern) x.pattern = patternOfPart(x.part).id; return x; }
  // 器械是负重的记法，不代表场地条件。例如自重划船要低杠，哑铃划船不一定要凳。
  // level 只表示动作的技术与稳定要求，不比较公斤数。用途不同，即使同部位也不互相推荐。
  LIB.forEach(function (x) {
    stampLib(x);
    x.requires = [];
    x.level = x.equip === '器械' || x.equip === '有氧' ? 1 : 2;
    x.purpose = x.role === 'cardio' ? '有氧' : x.pattern === 'core' ? '核心控制' :
      x.role === 'accessory' ? '局部强化' : '复合力量';
  });
  function exerciseTraits(names, traits) {
    names.split(' ').forEach(function (name) { Object.assign(libFind(name), traits); });
  }
  exerciseTraits('肩背活动', { purpose: '活动准备', level: 1 });
  exerciseTraits('臀桥 臀推', { purpose: '伸髋发力' });
  exerciseTraits('助力引体向上', { purpose: '助力训练' }); // 配重是助力，不能套普通加重。
  exerciseTraits('史密斯深蹲 史密斯卧推', { level: 2 });
  exerciseTraits('徒手深蹲 椅子起坐 高脚杯深蹲 臀桥 靠墙俯卧撑 跪姿俯卧撑 站姿提踵 死虫式 鸟狗式 卷腹 哑铃弯举 锤式弯举', { level: 1 });
  exerciseTraits('前蹲 泽奇深蹲 赤字硬拉 杠铃早安式 潘德雷划船 杠铃弓步 保加利亚分腿蹲 引体向上 反握引体向上 双杠臂屈伸 悬垂举腿 健腹轮 负重引体向上 负重双杠臂屈伸', { level: 3 });
  exerciseTraits('椅子起坐', { requires: ['稳固椅子'] });
  exerciseTraits('靠墙俯卧撑', { requires: ['墙面'] });
  exerciseTraits('杠铃深蹲 前蹲 泽奇深蹲 架上拉 杠铃早安式 杠铃弓步 站姿实力推', { requires: ['深蹲架'] });
  exerciseTraits('箱式深蹲', { requires: ['深蹲架', '跳箱'] });
  exerciseTraits('赤字硬拉', { requires: ['踏板'] });
  exerciseTraits('六角杠硬拉', { requires: ['六角杠'] });
  exerciseTraits('T杠划船', { requires: ['T杠'] });
  exerciseTraits('平板卧推 暂停卧推 窄距卧推 上斜卧推', { requires: ['卧推架'] });
  exerciseTraits('臀推 史密斯卧推 哑铃卧推 单臂哑铃划船 保加利亚分腿蹲 仰卧哑铃臂屈伸 平板哑铃飞鸟', { requires: ['训练凳'] });
  exerciseTraits('上斜哑铃卧推 上斜哑铃弯举', { requires: ['上斜凳'] });
  exerciseTraits('杠铃推举 坐姿哑铃推肩 阿诺德推举', { requires: ['靠背凳'] });
  exerciseTraits('反向划船', { requires: ['低杠'] });
  exerciseTraits('引体向上 反握引体向上 悬垂举腿', { requires: ['单杠'] });
  exerciseTraits('双杠臂屈伸', { requires: ['双杠'] });
  exerciseTraits('负重引体向上', { requires: ['单杠', '负重腰带'] });
  exerciseTraits('负重双杠臂屈伸', { requires: ['双杠', '负重腰带'] });
  exerciseTraits('山羊挺身', { requires: ['罗马椅'] });
  exerciseTraits('健腹轮', { requires: ['健腹轮'] });
  exerciseTraits('EZ杆弯举', { requires: ['EZ杆'] });
  exerciseTraits('牧师凳弯举', { requires: ['EZ杆', '牧师凳'] });
  exerciseTraits('仰卧臂屈伸', { requires: ['EZ杆', '训练凳'] });
  exerciseTraits('跑步机匀速 跑步机坡走', { requires: ['跑步机'] });
  exerciseTraits('单车 椭圆机 划船机 楼梯机', { requires: ['有氧器械'] });
  var EQUIPS = ['杠铃', '哑铃', '自重', '负重', '器械', '有氧'];
  // 器械类别说明（显示在动作库顶部与标签 tooltip）
  var EQUIP_NOTE = {
    '杠铃': '杠铃动作 · 重量=杠铃总重（含杆）',
    '哑铃': '哑铃动作 · 重量=单只哑铃',
    '自重': '自重动作 · 以体重做次数，无外加重量',
    '负重': '负重动作 · 重量=外加重量（腰带/背心），不含体重',
    '器械': '固定器械/绳索 · 重量=配重片',
    '有氧': '有氧 · 记分钟，不记重量'
  };
  // 旧数据迁移：历史自定义动作里的 绳索/自重/负重/壶铃/其他 归并到新分类
  function normEquip(e) {
    if (EQUIPS.indexOf(e) >= 0) return e;
    if (e === '自重/负重') return '负重';
    if (e === '绳索' || e === '器械/自重') return '器械';
    if (e === '壶铃') return '哑铃';
    return '杠铃';
  }
  // 自定义动作缺省推算档案：按器械给一个保守的起步比例
  var DEF_PROFILE = {
    '杠铃': { base: 'bench', ratio: 0.4, inc: 2.5 },
    '哑铃': { base: 'bench', ratio: 0.15, inc: 1 },
    '自重': { base: 'bench', ratio: 0, inc: 0 },
    '负重': { base: 'bench', ratio: 0.1, inc: 2.5 },
    '器械': { base: 'bench', ratio: 0.3, inc: 2.5 },
    '有氧': { base: 'bench', ratio: 0, inc: 0 }
  };
  // 动作库 = 内置 + 自定义
  function libAll(db) {
    var custom = (db && db.customLib) || [];
    return custom.map(function (x) { return stampLib(Object.assign({ custom: true }, x)); }).concat(LIB.map(stampLib));
  }
  function libUnique(db) {
    var seen = Object.create(null), out = [];
    libAll(db).forEach(function (x) { if (seen[x.name]) return; seen[x.name] = 1; out.push(x); });
    return out;
  }
  function libFindIn(db, name) {
    var all = libAll(db);
    for (var i = 0; i < all.length; i++) if (all[i].name === name) return all[i];
    return LIB_ALIAS[name] ? libFind(name) : null;
  }
  function addCustomEx(db, ex) {
    var name = String(ex.name || '').trim();
    if (!name) return '请填写动作名称';
    if (name.length > 16) return '名称最多 16 个字';
    if (libFindIn(db, name)) return '动作库里已有「' + name + '」';
    db.customLib = db.customLib || [];
    var eq = normEquip(ex.equip), part = ex.part || '其他';
    var d0 = DEF_PROFILE[eq] || DEF_PROFILE['杠铃'];
    db.customLib.unshift({ name: name, part: part, pattern: patternOfPart(part).id, equip: eq, desc: String(ex.desc || '').trim() || '自定义动作',
      base: ex.base || d0.base, ratio: ex.ratio !== undefined ? ex.ratio : d0.ratio, inc: ex.inc !== undefined ? ex.inc : d0.inc });
    return '';
  }
  function removeCustomEx(db, name) { db.customLib = (db.customLib || []).filter(function (x) { return x.name !== name; }); }

  // ---------- 默认训练日与初始参数 ----------
  function slot(id, role, name, init, step, roundProg, lift) {
    var lib = libFind(name);
    var eq = lib ? lib.equip : normEquip('');
    return {
      id: id, role: normalizeRole(role, eq), name: name, equip: eq, init: init,
      step: step, roundProg: !!roundProg, lift: lift || null
    };
  }
  function pct(base, p) { return { type: 'pct', base: base, pct: p }; }
  /** GZCLP 辅助/孤立槽位首周与 modelWeight 同一条公式，不把动作系数当成 TM 百分比，也不写死公斤。 */
  function modelInit() { return { type: 'model' }; }

  /**
   * GZCLP 四天编排（每天 1×主项 + 2×辅助 + 2×孤立，GZCLP 界面显示为 T1/T2/T3），主项与辅助交错配对。
   */
  function defaultDays() {
    return [
      { id: 'A1', name: '下肢蹲主导', slots: [
        slot('A1_1', 'main', '杠铃深蹲', pct('squat', 0.85), 't1l', false, 'squat'),
        slot('A1_2', 'assist', '罗马尼亚硬拉', modelInit(), 't2l'),
        slot('A1_3', 'assist', '高位下拉', modelInit(), 't2u'),
        slot('A1_4', 'accessory', '坐姿腿屈伸', modelInit(), 't3l', false),
        slot('A1_5', 'accessory', '哑铃侧平举', modelInit(), 't3u', true)
      ] },
      { id: 'B1', name: '垂直推主导', slots: [
        slot('B1_1', 'main', '站姿实力推', pct('ohp', 0.85), 't1u', false, 'ohp'),
        slot('B1_2', 'assist', '上斜哑铃卧推', modelInit(), 't2u'),
        slot('B1_3', 'assist', '引体向上', modelInit(), 't2u', true),
        slot('B1_4', 'accessory', '绳索夹胸', modelInit(), 't3u', true),
        slot('B1_5', 'accessory', '面拉', modelInit(), 't3u', true)
      ] },
      { id: 'A2', name: '水平推主导', slots: [
        slot('A2_1', 'main', '平板卧推', pct('bench', 0.85), 't1u', false, 'bench'),
        slot('A2_2', 'assist', '坐姿哑铃推肩', modelInit(), 't2u'),
        slot('A2_3', 'assist', '坐姿划船', modelInit(), 't2u'),
        slot('A2_4', 'accessory', '绳索三头屈伸', modelInit(), 't3u', true),
        slot('A2_5', 'accessory', '杠铃弯举', modelInit(), 't3u', true)
      ] },
      { id: 'B2', name: '髋铰链主导', slots: [
        slot('B2_1', 'main', '传统硬拉', pct('deadlift', 0.85), 't1l', false, 'deadlift'),
        slot('B2_2', 'assist', '前蹲', modelInit(), 't2l'),
        slot('B2_3', 'assist', '单臂哑铃划船', modelInit(), 't2u'),
        slot('B2_4', 'accessory', '坐姿腿弯举', modelInit(), 't3l', false),
        slot('B2_5', 'accessory', '哑铃弯举', modelInit(), 't3u', true)
      ] }
    ];
  }

  // 器材起始档与动作加重步幅独立。杠铃总重优先取本人设置的杆重。
  var START_LOAD = { '杠铃': 10, '哑铃': 1, '器械': 2.5, '负重': 0 };
  function lightest(P, equip) {
    return equip === '杠铃' && P.barWeight > 0 ? Number(P.barWeight) : START_LOAD[equip] || 0;
  }
  function defaultParams() {
    return {
      oneRM: { bench: null, deadlift: null, squat: null, ohp: null },
      tmRatio: 0.9,
      steps: { t1u: 2.5, t1l: 5, t2u: 2.5, t2l: 5, t3u: 1.25, t3l: 2.5 },
      t3Threshold: 25,
      rounding: 2.5,
      barWeight: START_LOAD['杠铃'],
      bodyWeight: null,
      heightCm: null,
      plates: [25, 20, 15, 10, 5, 2.5, 1.25],
      totalWeeks: 8,
      deloadEnabled: true,
      deloadEvery: 6,
      t1FailLimit: 2, // 兼容旧档案保留字段；原版 GZCLP 一次未达基础总次数即降阶
      adaptive: false, // 原版 GZCLP 默认固定步幅；用户可在设置里按需开启末组 AMRAP 自适应多档加重
      autoRotate: false // 保留兼容旧档案字段；GZCLP 按原版持续进阶，不按 8 周自动轮换
    };
  }

  // 第 1 周（A1/B1/A2/B2 各一次）初始示例数据（用于演示与自动化验证）
  function excelSeedRecords() {
    return [
      { id: "xls_A1_w1", date: "2026-10-13", day: "A1", deload: false, note: "示例记录（日期可编辑）", bw: null, createdAt: 1,
        entries: {"A1_1": {"v": 10}, "A1_2": {"v": "完成", "w": 42.5, "ex": "泽奇深蹲"}, "A1_3": {"v": "完成", "w": 17.5, "ex": "坐姿哑铃推肩"}, "A1_4": {"v": 15, "w": 50}, "A1_5": {"v": 19, "w": 10}} },
      { id: "xls_B1_w1", date: "2026-10-14", day: "B1", deload: false, note: "示例记录（日期可编辑）", bw: null, createdAt: 2,
        entries: {"B1_1": {"v": 12}, "B1_2": {"v": "完成", "w": 17.5}, "B1_3": {"v": "完成"}, "B1_4": {"v": 17, "w": 45, "ex": "俯身划船"}, "B1_5": {"v": 18, "w": 10, "ex": "反向飞鸟"}} },
      { id: "rmvahlea74du2", date: "2026-10-15", day: "A2", deload: false, note: "", bw: null, createdAt: 3,
        entries: {"A2_1": {"v": 17}, "A2_2": {"v": "完成"}, "A2_3": {"v": "完成"}, "A2_4": {"v": 17, "w": 50, "ex": "高位下拉"}, "A2_5": {"v": 16, "w": 10}} },
      { id: "rmvaj5j6l5hq3", date: "2026-10-16", day: "B2", deload: false, note: "", bw: null, createdAt: 4,
        entries: {"B2_1": {"v": 11}, "B2_2": {"v": "完成"}, "B2_3": {"v": "完成", "w": 35, "ex": "上斜哑铃卧推"}, "B2_4": {"v": 25}, "B2_5": {"v": 25, "w": 6}} }
    ];
  }
  /** 空白档案默认无记录。withSeed 为 true 时写入第 1 周示例记录。 */
  // 旧版小程序与历史回放测试所用的 GZCLP 档案，不作为公开 H5 的初始数据。
  function defaults(withSeed) {
    // 旧版单计划样本，仅用于复现旧版和小程序；公开 H5 新建走 emptyProfile。
    var sample = Object.assign(defaultParams(), { oneRM: { bench: 70, deadlift: 100, squat: 80, ohp: 30 }, barWeight: 20, bodyWeight: 70 });
    return { version: VERSION, daysVersion: DAYS_VERSION, params: sample, days: defaultDays(), records: withSeed ? excelSeedRecords() : [], exerciseBaselines: {}, goals: { pinned: [], periodOverrides: { week: null, month: null } }, onboarding: { profileDone: false, directionDone: false, direction: {}, completedAt: '' } };
  }
  function emptyProfile() {
    var base = pickKeys(defaultParams(), BASE_KEYS);
    return { version: VERSION, daysVersion: DAYS_VERSION, params: base, programs: [], activeProgramId: null,
      days: [], records: [], customLib: [], exerciseBaselines: {}, goals: normalizeGoals(null) };
  }

  /**
   * 档案级可选挑战标杆配置（与 customLib、exerciseBaselines 同级，绝不进入计划 snap）。
   * 不设截止时间，进度由纯函数按历史最高水位线计算。
   */
  var GOAL_TYPES = { bw_ratio: 1, exercise_weight: 1, exercise_reps: 1, cardio_monthly: 1 };
  function normalizeGoalItem(item) {
    if (!item || typeof item !== 'object') return null;
    var type = String(item.type || '').trim();
    if (!GOAL_TYPES[type]) return null;
    var title = String(item.title || '').trim().slice(0, 32);
    if (type === 'bw_ratio') {
      var lift = String(item.lift || '').trim();
      var ratio = Math.round((Number(item.ratio) || 0) * 100) / 100;
      if (LIFT_ORDER.indexOf(lift) < 0 || !(ratio > 0 && ratio <= 5)) return null;
      return { id: String(item.id || ('bw_ratio:' + lift + ':' + ratio)), type: type, lift: lift, ratio: ratio, title: title };
    }
    if (type === 'exercise_weight') {
      var nameW = String(item.name || '').trim().slice(0, 32);
      var targetW = Math.round((Number(item.target) || 0) * 10) / 10;
      if (!nameW || !(targetW > 0 && targetW <= 1000)) return null;
      return { id: String(item.id || ('exercise_weight:' + nameW + ':' + targetW)), type: type, name: nameW, target: targetW, title: title };
    }
    if (type === 'exercise_reps') {
      var nameR = String(item.name || '').trim().slice(0, 32);
      var targetR = Math.round(Number(item.target) || 0);
      if (!nameR || !(targetR > 0 && targetR <= 500)) return null;
      return { id: String(item.id || ('exercise_reps:' + nameR + ':' + targetR)), type: type, name: nameR, target: targetR, title: title };
    }
    if (type === 'cardio_monthly') {
      var targetC = Math.round(Number(item.target) || 0);
      if (!(targetC > 0 && targetC <= 10000)) return null;
      return { id: String(item.id || ('cardio_monthly:' + targetC)), type: type, target: targetC, title: title };
    }
    return null;
  }
  function normalizePeriodOverride(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var key = String(raw.key || '').trim().slice(0, 16);
    var kind = String(raw.kind || '').trim();
    var target = Math.round((Number(raw.target) || 0) * 10) / 10;
    if (!key) return null;
    if (['sessions', 'volume', 'adds', 'cardio'].indexOf(kind) < 0) return null;
    if (!(target > 0 && target <= 1000000)) return null;
    return { key: key, kind: kind, target: target };
  }
  function normalizeGoals(raw) {
    var src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var list = Array.isArray(src.pinned) ? src.pinned : [];
    var out = [], seen = {};
    list.forEach(function (it) {
      if (out.length >= 2) return;
      var norm = normalizeGoalItem(it);
      if (!norm || seen[norm.id]) return;
      seen[norm.id] = 1;
      out.push(norm);
    });
    var po = src.periodOverrides && typeof src.periodOverrides === 'object' ? src.periodOverrides : {};
    return {
      pinned: out,
      periodOverrides: {
        week: normalizePeriodOverride(po.week),
        month: normalizePeriodOverride(po.month)
      }
    };
  }
  function setPinnedGoal(db, goal) {
    if (!db) return null;
    var cur = normalizeGoals(db.goals);
    if (!goal) { db.goals = { pinned: [], periodOverrides: cur.periodOverrides }; return null; }
    var norm = normalizeGoalItem(goal);
    if (!norm) return null;
    db.goals = { pinned: [norm], periodOverrides: cur.periodOverrides };
    return norm;
  }
  function clearPinnedGoals(db) {
    if (!db) return;
    var cur = normalizeGoals(db.goals);
    db.goals = { pinned: [], periodOverrides: cur.periodOverrides };
  }
  function setPeriodChallenge(db, scope, spec) {
    if (!db || (scope !== 'week' && scope !== 'month')) return null;
    var cur = normalizeGoals(db.goals);
    var norm = spec ? normalizePeriodOverride(spec) : null;
    cur.periodOverrides[scope] = norm;
    db.goals = cur;
    return norm;
  }
  function clearPeriodChallenge(db, scope) {
    if (!db || (scope !== 'week' && scope !== 'month')) return;
    var cur = normalizeGoals(db.goals);
    cur.periodOverrides[scope] = null;
    db.goals = cur;
  }

  // ================= 新用户切入：资料 + 训练方向（档案层，可上云） =================
  var ONBOARD_GENDER = [
    { id: 'male', label: '男' }, { id: 'female', label: '女' }, { id: 'undisclosed', label: '不愿透露' }
  ];
  var ONBOARD_GOAL = [
    { id: 'fat_loss', label: '减脂', hint: '降低体脂，力量训练保住肌肉' },
    { id: 'reshape', label: '塑形体态', hint: '线条、体态与围度，不只看体重秤' },
    { id: 'muscle_gain', label: '增肌', hint: '增加肌肉量与围度' },
    { id: 'strength', label: '提升力量', hint: '深蹲、卧推、硬拉等主项变强' },
    { id: 'recomp', label: '减脂增肌兼顾', hint: '体脂与肌肉一起管，进步会慢一些' }
  ];
  var ONBOARD_EXPERIENCE = [
    { id: 'beginner', label: '刚开始' },
    { id: 'intermediate', label: '规律训练不到一年' },
    { id: 'advanced', label: '一年以上' }
  ];
  var ONBOARD_DAYS = [
    { id: '2_3', label: '每周 2–3 天' },
    { id: '4', label: '每周 4 天' },
    { id: '5_6', label: '每周 5–6 天' }
  ];
  var ONBOARD_EQUIP = [
    { id: 'full_gym', label: '完整健身房' },
    { id: 'barbell', label: '杠铃架为主' },
    { id: 'dumbbell_machine', label: '哑铃与器械为主' }
  ];
  function onboardIds(list) { return list.map(function (x) { return x.id; }); }
  function hasAvatar(sp) {
    return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test((sp && sp.avatar) || '') && String(sp.avatar).length < 180000;
  }
  function profileReady(db) {
    var sp = (db && db.params && db.params.shareProfile) || {};
    return hasAvatar(sp) && !!String(sp.name || '').trim() && onboardIds(ONBOARD_GENDER).indexOf(sp.gender) >= 0;
  }
  function directionReady(db) {
    var d = (db && db.onboarding && db.onboarding.direction) || {};
    return onboardIds(ONBOARD_GOAL).indexOf(d.goal) >= 0
      && onboardIds(ONBOARD_EXPERIENCE).indexOf(d.experience) >= 0
      && onboardIds(ONBOARD_DAYS).indexOf(d.daysPerWeek) >= 0
      && onboardIds(ONBOARD_EQUIP).indexOf(d.equipment) >= 0;
  }
  /** 已有训练记录的老档案视为完成。资料与训练方向流程已下架，不再拦截进入。 */
  function onboardingComplete(db) {
    if (!db) return true;
    if ((db.records || []).length > 0) return true;
    return profileReady(db) && directionReady(db);
  }
  function needsOnboarding(db) {
    return usableDb(db) && !db.days.length && !(db.programs || []).length && !(db.records || []).length;
  }
  function labelOf(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
    return '';
  }
  function directionSummary(db) {
    var d = (db && db.onboarding && db.onboarding.direction) || {};
    if (!directionReady(db)) return '';
    return [labelOf(ONBOARD_GOAL, d.goal), labelOf(ONBOARD_EXPERIENCE, d.experience), labelOf(ONBOARD_DAYS, d.daysPerWeek), labelOf(ONBOARD_EQUIP, d.equipment)].join(' · ');
  }
  function normalizeOnboarding(db) {
    var o = db.onboarding || {};
    var d = o.direction || {};
    var goal = onboardIds(ONBOARD_GOAL).indexOf(d.goal) >= 0 ? d.goal : '';
    var experience = onboardIds(ONBOARD_EXPERIENCE).indexOf(d.experience) >= 0 ? d.experience : '';
    var daysPerWeek = onboardIds(ONBOARD_DAYS).indexOf(d.daysPerWeek) >= 0 ? d.daysPerWeek : '';
    var equipment = onboardIds(ONBOARD_EQUIP).indexOf(d.equipment) >= 0 ? d.equipment : '';
    db.onboarding = {
      profileDone: !!o.profileDone || profileReady(db),
      directionDone: !!o.directionDone || directionReady(db),
      direction: { goal: goal, experience: experience, daysPerWeek: daysPerWeek, equipment: equipment },
      completedAt: o.completedAt || ''
    };
    if (profileReady(db) && directionReady(db) && !db.onboarding.completedAt) db.onboarding.completedAt = today();
    return db;
  }

  // 模板迁移写过的动作（含当前与以往默认模板）。有 tier/step/tpl 的 changes 一定是模板生成的；没有这些字段、但名字落在这张表里的，也是旧模板留下的，不是用户手动更换。
  var TPL_EX = {
    '前蹲': 1, '上斜卧推': 1, '上斜哑铃卧推': 1, '高位下拉': 1, '俯卧腿弯举': 1, '坐姿哑铃推肩': 1, '罗马尼亚硬拉': 1,
    '引体向上': 1, '哑铃侧平举': 1, '窄距卧推': 1, '杠铃弯举': 1, '绳索三头屈伸': 1, '绳索夹胸': 1,
    '潘德雷划船': 1, '坐姿划船': 1, '单臂哑铃划船': 1, '面拉': 1, '哑铃弯举': 1, '箱式深蹲': 1, '坐姿腿屈伸': 1, '坐姿腿弯举': 1
  };
  function changeIsTemplate(c) {
    if (!c || c.auto) return false;
    if (c.tpl || c.role || c.tier || c.step) return true;
    return !!TPL_EX[c.name];
  }
  function changeIsManual(c) { return !!(c && !c.auto && !changeIsTemplate(c)); }
  function carriedNum(weightMap, name) {
    if (!weightMap || weightMap[name] === undefined || weightMap[name] === null || weightMap[name] === '') return null;
    var n = Number(weightMap[name]);
    return isNaN(n) ? null : n;
  }
  /**
   * 升级模板前，记下每个已经练过的动作下一次该用的重量，换槽位时带着走。
   * 先记非替换、非减载、非跳过的历史实际重量，再用该动作下一次的有效重量覆盖。
   * 没练过的计划重量不进这张表：否则旧的偏重默认值会被冻成 fixed，盖掉新的模型起点。
   * 仅本次替换（it.sub）不进这张表：旧记录里一次性替换的重量不能当成新模板槽位的起点。
   */
  function nextExerciseWeights(db) {
    var rp = replay(db);
    var map = {}, seen = {};
    rp.sessions.forEach(function (x) {
      x.items.forEach(function (it) {
        if (it.deload || it.sub || it.judgment === '跳过') return;
        seen[it.name] = 1;
        map[it.name] = it.weight;
      });
    });
    db.days.forEach(function (d) {
      var wk = (rp.counts[d.id] || 0) + 1;
      d.slots.forEach(function (s) {
        var ef = effectiveSlot(db, s, wk, rp.hist);
        if (!seen[ef.slot.name]) return;
        map[ef.slot.name] = startState(s, rp.states[s.id], ef, wk, progressionOf(db, s)).weight;
      });
    });
    return map;
  }
  // v7 写进新档案的 T2/T3 首周。升级时只有这些出厂值、且这个槽位没练过，才换成模型；用户改过的固定重量或 TM% 留着。
  var V7_SLOT_INIT = {
    A1_2: { type: 'pct', base: 'deadlift', pct: 0.6 },
    A1_3: { type: 'pct', base: 'bench', pct: 0.55 },
    A1_4: { type: 'pct', base: 'squat', pct: 0.35 },
    A1_5: { type: 'fixed', value: 8 },
    B1_2: { type: 'pct', base: 'bench', pct: 0.3 },
    B1_3: { type: 'fixed', value: 0 },
    B1_4: { type: 'pct', base: 'bench', pct: 0.15 },
    B1_5: { type: 'fixed', value: 15 },
    A2_2: { type: 'pct', base: 'ohp', pct: 0.6 },
    A2_3: { type: 'pct', base: 'bench', pct: 0.55 },
    A2_4: { type: 'pct', base: 'bench', pct: 0.25 },
    A2_5: { type: 'fixed', value: 20 },
    B2_2: { type: 'pct', base: 'squat', pct: 0.6 },
    B2_3: { type: 'pct', base: 'bench', pct: 0.35 },
    B2_4: { type: 'pct', base: 'squat', pct: 0.3 },
    B2_5: { type: 'fixed', value: 12 }
  };
  function sameInit(a, b) {
    if (!a || !b || a.type !== b.type) return false;
    if (a.type === 'fixed') return Number(a.value) === Number(b.value);
    if (a.type === 'pct') return a.base === b.base && Number(a.pct) === Number(b.pct);
    return a.type === 'model';
  }
  function stockSlotInit(s) {
    if (!s.init || s.init.type === 'model') return true;
    return !!(V7_SLOT_INIT[s.id] && sameInit(s.init, V7_SLOT_INIT[s.id]));
  }
  /**
   * 第 1 周样例记录写下时，各槽位的动作（days v3）。
   * 记录只存槽位 id。模板后来改名之后，没有 ex 的输入会被当成新动作的手动重量，
   * 有 ex 的会被当成对新动作的临时替换。这里记下当时真正练的动作。
   */
  var SEED_SLOTS = {
    A1_1: { name: '杠铃深蹲', role: 'main', step: 't1l', lift: 'squat', init: { type: 'pct', base: 'squat', pct: 0.85 } },
    A1_2: { name: '前蹲', role: 'assist', step: 't2l', init: { type: 'pct', base: 'squat', pct: 0.6 } },
    A1_3: { name: '上斜卧推', role: 'assist', step: 't2u', init: { type: 'pct', base: 'bench', pct: 0.55 } },
    A1_4: { name: '高位下拉', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 30 } },
    A1_5: { name: '俯卧腿弯举', role: 'accessory', step: 't3l', init: { type: 'fixed', value: 20 } },
    B1_1: { name: '站姿实力推', role: 'main', step: 't1u', lift: 'ohp', init: { type: 'pct', base: 'ohp', pct: 0.85 } },
    B1_2: { name: '坐姿哑铃推肩', role: 'assist', step: 't2u', init: { type: 'pct', base: 'ohp', pct: 0.6 } },
    B1_3: { name: '罗马尼亚硬拉', role: 'assist', step: 't2l', init: { type: 'pct', base: 'deadlift', pct: 0.6 } },
    B1_4: { name: '引体向上', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 0 } },
    B1_5: { name: '哑铃侧平举', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 8 } },
    A2_1: { name: '平板卧推', role: 'main', step: 't1u', lift: 'bench', init: { type: 'pct', base: 'bench', pct: 0.85 } },
    A2_2: { name: '窄距卧推', role: 'assist', step: 't2u', init: { type: 'pct', base: 'bench', pct: 0.65 } },
    A2_3: { name: '杠铃深蹲', role: 'assist', step: 't2l', init: { type: 'pct', base: 'squat', pct: 0.7 } },
    A2_4: { name: '杠铃弯举', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 20 } },
    A2_5: { name: '绳索三头屈伸', role: 'accessory', step: 't3u', init: { type: 'pct', base: 'bench', pct: 0.5 } },
    B2_1: { name: '传统硬拉', role: 'main', step: 't1l', lift: 'deadlift', init: { type: 'pct', base: 'deadlift', pct: 0.85 } },
    B2_2: { name: '潘德雷划船', role: 'assist', step: 't2u', init: { type: 'pct', base: 'deadlift', pct: 0.55 } },
    B2_3: { name: '坐姿划船', role: 'assist', step: 't2u', init: { type: 'fixed', value: 35 } },
    B2_4: { name: '面拉', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 15 } },
    B2_5: { name: '哑铃弯举', role: 'accessory', step: 't3u', init: { type: 'fixed', value: 12 } }
  };
  var SEED_RECORD_IDS = { xls_A1_w1: 1, xls_B1_w1: 1, rmvahlea74du2: 1, rmvaj5j6l5hq3: 1 };
  function findSlot(db, id) {
    var found = null;
    (db.days || []).forEach(function (d) { (d.slots || []).forEach(function (s) { if (s.id === id) found = s; }); });
    return found;
  }
  function writeProgrammed(e, meta) {
    e.slotName = meta.name;
    e.slotRole = normalizeRole(meta.role || meta.tier);
    if ('slotTier' in e) delete e.slotTier;
    e.slotStep = meta.step;
    if (meta.lift) e.slotLift = meta.lift;
    if (meta.init) e.slotInit = clone(meta.init);
  }
  /**
   * 样例记录对上当前槽位已经不是当时的动作时，把当时的动作名写进记录。
   * 槽位名还留着旧动作时不写：回放本身就是对的，避免盖掉后来的迁移。
   */
  function stampKnownSeed(db) {
    (db.records || []).forEach(function (rec) {
      if (!SEED_RECORD_IDS[rec.id] || !rec.entries) return;
      Object.keys(SEED_SLOTS).forEach(function (id) {
        var e = rec.entries[id];
        if (!e || e.slotName) return;
        var meta = SEED_SLOTS[id], slot = findSlot(db, id);
        if (!slot) { writeProgrammed(e, meta); return; }
        var efName = effectiveSlot(db, slot, 1, null).slot.name;
        if (efName === meta.name) return;
        if (e.ex && e.ex === efName) return;
        writeProgrammed(e, meta);
      });
    });
  }
  /** 改模板之前，把这一周实际执行的动作名冻在记录上。之后槽位改名，也不会把旧成绩算到新动作上。 */
  function stampProgrammedOnDays(db, days, pid) {
    var byDay = {};
    sortRecords((db.records || []).filter(function (r) { return recPid(r) === pid; })).forEach(function (r) {
      if (!byDay[r.day]) byDay[r.day] = [];
      byDay[r.day].push(r);
    });
    (days || []).forEach(function (d) {
      var list = byDay[d.id] || [];
      list.forEach(function (rec, idx) {
        var week = idx + 1;
        (d.slots || []).forEach(function (s) {
          var e = rec.entries && rec.entries[s.id];
          if (!e || e.slotName) return;
          var ef = effectiveSlot(db, s, week, null);
          writeProgrammed(e, { name: ef.slot.name, role: slotRole(ef.slot), step: ef.slot.step, lift: ef.slot.lift, init: ef.slot.init });
        });
      });
    });
  }
  /** 把一套 GZCLP 训练日对齐到当前模板。练过的槽位不改历史动作名，只从下一次训练起更换。 */
  function applyGzclpTemplate(db, days, pid, weightMap) {
    stampProgrammedOnDays(db, days, pid);
    var fresh = defaultDays(), counts = {};
    (db.records || []).forEach(function (r) {
      if (recPid(r) !== pid || !r.day) return;
      counts[r.day] = (counts[r.day] || 0) + 1;
    });
    days.forEach(function (d) {
      var nd = fresh.filter(function (x) { return x.id === d.id; })[0];
      if (!nd) return;
      if (nd.name) d.name = nd.name;
      var done = counts[d.id] || 0;
      d.slots.forEach(function (s) {
        var ns = nd.slots.filter(function (x) { return x.id === s.id; })[0];
        if (!ns) return;
        var nextWeek = done + 1;
        // 用户已经为下一次训练手动换好的动作保留。模板自己写下的 changes 不挡这次升级。
        if ((s.changes || []).some(function (c) { return changeIsManual(c) && c.fromWeek > done; })) return;
        var curEf = effectiveSlot(db, s, nextWeek, null);
        if (curEf.auto || (curEf.change && changeIsManual(curEf.change))) return;
        var cur = curEf.slot;
        var carried = carriedNum(weightMap, ns.name);
        if (cur.name === ns.name && slotRole(cur) === slotRole(ns) && (cur.step || s.step) === ns.step) {
          s.roundProg = ns.roundProg;
          s.lift = ns.lift;
          if (!done) {
            var keepCustom = !stockSlotInit(s);
            s.name = ns.name; s.equip = ns.equip; s.role = ns.role; if ('tier' in s) delete s.tier; s.step = ns.step;
            if (!keepCustom) s.init = clone(ns.init);
            s.roundProg = ns.roundProg; s.lift = ns.lift;
            if (carried !== null) s.init = { type: 'fixed', value: carried };
            delete s.changes;
          }
          return;
        }
        if (!done) {
          var adjusts = s.adjusts;
          s.name = ns.name; s.equip = ns.equip; s.role = ns.role; if ('tier' in s) delete s.tier;
          s.init = clone(ns.init); s.step = ns.step; s.roundProg = ns.roundProg; s.lift = ns.lift;
          if (adjusts && adjusts.length) s.adjusts = adjusts;
          delete s.changes;
          if (carried !== null) s.init = { type: 'fixed', value: carried };
          return;
        }
        // 已练过的周次继续用当时的动作名、角色和步幅回放，不改 s.name / s.role / s.step。
        s.roundProg = ns.roundProg;
        var hist = (s.changes || []).filter(function (c) { return c.fromWeek <= done; });
        var w = carried !== null ? carried : initWeight(ns, db.params);
        hist.push({ fromWeek: nextWeek, name: ns.name, equip: ns.equip, weight: Number(w), role: ns.role, step: ns.step, tpl: true });
        s.changes = hist;
      });
    });
  }

  /** 将历史档案中的旧分层字段（tier / slotTier / lastTier）幂等迁移为通用角色 role / slotRole / lastRole。 */
  function migrateRolesInDays(days) {
    (days || []).forEach(function (d) {
      (d.slots || []).forEach(function (s) {
        s.equip = equipOf(s.name, s.equip);
        s.role = normalizeRole(s.role || s.tier, s.equip, s.prog);
        if ('tier' in s) delete s.tier;
        (s.changes || []).forEach(function (c) {
          if (c && (c.role || c.tier)) {
            c.role = normalizeRole(c.role || c.tier, c.equip, s.prog);
            if ('tier' in c) delete c.tier;
          }
        });
      });
    });
  }
  function migrateRolesInDb(db) {
    migrateRolesInDays(db.days);
    (db.programs || []).forEach(function (p) {
      if (p && p.snap && p.snap.days) migrateRolesInDays(p.snap.days);
    });
    (db.records || []).forEach(function (r) {
      if (!r || !r.entries) return;
      Object.keys(r.entries).forEach(function (k) {
        var e = r.entries[k];
        if (!e) return;
        if (e.slotRole || e.slotTier) {
          e.slotRole = normalizeRole(e.slotRole || e.slotTier);
          if ('slotTier' in e) delete e.slotTier;
        }
      });
    });
  }

  function normalize(db) {
    if (!usableDb(db)) return emptyProfile();
    normalizePrograms(db);
    var cm = db.params.heightCm;
    db.params.heightCm = Number.isFinite(cm) && cm >= 50 && cm <= 260 ? Math.round(cm * 10) / 10 : null;
    if (!db.programs.length) {
      var empty = emptyProfile();
      db.params = Object.assign({}, empty.params, pickKeys(db.params, BASE_KEYS));
      db.params.oneRM = Object.assign(empty.params.oneRM, db.params.oneRM);
      db.records = [];
      db.customLib = db.customLib || [];
      db.exerciseBaselines = db.exerciseBaselines || {};
      db.goals = normalizeGoals(db.goals);
      db.daysVersion = DAYS_VERSION;
      return db;
    }
    var activeP = activeProgram(db);
    var activeProg = (activeP && activeP.progression) || (db.params && db.params.progression) || 'gzclp';
    var dp = planDefaults(activeP);
    if (activeProg === 'gzclp') {
      db.params = Object.assign(dp, db.params);
      db.params.oneRM = Object.assign(defaultParams().oneRM, db.params.oneRM);
      db.params.steps = Object.assign(defaultParams().steps, db.params.steps);
    } else {
      var allow = BASE_KEYS.concat(planKeysFor(activeProg));
      db.params = Object.assign(pickKeys(dp, allow), pickKeys(db.params, allow), { progression: activeProg });
      db.params.oneRM = Object.assign(defaultParams().oneRM, db.params.oneRM);
    }
    applyTrainingModel(db.params, activeP);
    if (db.params.watch !== undefined) delete db.params.watch;
    db.records = db.records || [];
    db.customLib = db.customLib || [];
    if (db.params.shareProfile) {
      var g = db.params.shareProfile.gender;
      if (g !== 'male' && g !== 'female' && g !== 'undisclosed') delete db.params.shareProfile.gender;
    }
    normalizeOnboarding(db);
    // 日期校正：A2 这条记录实际是 10-15 完成，早期误记为 10-16（与 B2 同日）。
    // 只改这一条，重复执行无副作用；同步时以更新后的 updatedAt 为准，两台设备都会跟随。
    (db.records || []).forEach(function (r) {
      if (r.id === 'rmvahlea74du2' && r.date === '2026-10-16') {
        r.date = '2026-10-15';
        r.updatedAt = Math.max(r.updatedAt || r.createdAt || 0, Date.now());
      }
    });
    // 器械与角色迁移：旧值统一到 杠铃/哑铃/自重/负重/器械/有氧 与通用角色 role；自定义动作不占四大项 main
    db.customLib.forEach(function (x) {
      x.equip = normEquip(x.equip);
      var cr = normalizeRole(x.role || x.tier, x.equip);
      x.role = cr === 'main' ? 'assist' : cr;
      if ('tier' in x) delete x.tier;
      var dp = DEF_PROFILE[x.equip] || DEF_PROFILE['杠铃'];
      if (!x.base) x.base = dp.base;
      if (x.ratio === undefined || x.ratio === null) x.ratio = dp.ratio;
      if (x.inc === undefined || x.inc === null) x.inc = dp.inc;
    });
    db.exerciseBaselines = normalizeBaselines(db, db.exerciseBaselines);
    db.goals = normalizeGoals(db.goals);
    migrateRolesInDb(db);
    // 仅为缺失体重的旧档回填；历史训练日的读数不能覆盖后来更新的档案。
    if (!(Number(db.params.bodyWeight) > 0)) {
      sortRecords(db.records).forEach(function (r) {
        var kg = Number(r.bw);
        if (Number.isFinite(kg) && kg > 0) db.params.bodyWeight = kg;
      });
    }
    // 第 1 周样例如果还按槽位 id 挂在新模板上，先把当时的动作名写回记录，避免回放污染新槽位。
    stampKnownSeed(db);
    // 模板升级：未手动更换的槽位对齐最新编排。已经练过的位置保留原动作名，从下一次训练起换成新动作，避免把旧记录回放成另一个动作。
    if (db.daysVersion !== DAYS_VERSION) {
      var carried = nextExerciseWeights(db);
      applyGzclpTemplate(db, db.days, activePid(db), carried);
      (db.programs || []).forEach(function (p) {
        if (!p.snap || !p.snap.days || p.progression !== 'gzclp') return;
        applyGzclpTemplate(db, p.snap.days, p.id, carried);
        p.snap.daysVersion = DAYS_VERSION;
      });
      db.daysVersion = DAYS_VERSION;
      db.cfgAt = Math.max(db.cfgAt || 0, Date.now());
    }
    return db;
  }

  // ---------- 数学工具 ----------
  function fix(n) { return Math.round(n * 100) / 100; }
  // 四舍五入远离 0，对齐到档位 inc
  function roundTo(x, inc) {
    inc = inc || 2.5;
    var q = x / inc;
    var r = q >= 0 ? Math.floor(q + 0.5 + 1e-9) : -Math.floor(-q + 0.5 + 1e-9);
    return fix(r * inc);
  }
  // ---------- 器械感知的取整档位与加重步幅 ----------
  /**
   * 不同器械能加的最小重量完全不同：杠铃按配重片 2.5kg、
   * 哑铃按阶梯（10kg 及以下沿用动作细档，10–20kg 每 2kg，20kg 起每 2.5kg）、
   * 固定器械按配重销 2.5~5kg、负重（腰带/背心）按 1.25~2.5kg。
   * 取整档位 = 该器械的最小可加重量；步幅 = 一次加重实际跨几档。
   * 哑铃的 inc 只表示 10kg 及以下的细档，更高重量走 dumbbellWeights。
   */
  var EQUIP_RULE = {
    '杠铃': { inc: 2.5, step: 2.5, incL: 2.5, stepL: 5 },
    '哑铃': { inc: 1, step: 1, incL: 2, stepL: 2 },
    '器械': { inc: 2.5, step: 2.5, incL: 5, stepL: 5 },
    '负重': { inc: 1.25, step: 1.25, incL: 2.5, stepL: 2.5 },
    '自重': { inc: 0, step: 0, incL: 0, stepL: 0 },
    '有氧': { inc: 0, step: 0, incL: 0, stepL: 0 }
  };
  // 动作的真实器械类别：以动作库为准，库里没有的（旧数据/自定义）归并到新分类
  function equipOf(name, fallback) {
    var lb = libFindIn(null, name);
    return lb ? lb.equip : normEquip(fallback);
  }
  function isLowerSlot(s) {
    if (s.lift) return s.lift === 'squat' || s.lift === 'deadlift';
    var lb = libFindIn(null, s.name);
    return !!(lb && (lb.base === 'squat' || lb.base === 'deadlift') ||
      /深蹲|硬拉|腿|臀|小腿|提踵|分腿|台阶/.test(s.name || ''));
  }
  /**
   * 杠铃弯举、EZ杆弯举、仰卧臂屈伸必须两侧同时加片。
   * 最小片是 1.25kg，所以总重一档是 2.5kg，不能按 1.25kg 总重去加。
   * 动作库 inc 已是 2.5；这里再兜住模板或自定义步幅仍写成 1.25 的情况。
   */
  var PAIRED_BAR = { '杠铃弯举': 1, 'EZ杆弯举': 1, '仰卧臂屈伸': 1 };
  function pairedBarInc(name) {
    if (!PAIRED_BAR[name]) return 0;
    var lb = libFind(name);
    return lb && lb.inc > 0 ? lb.inc : 2.5;
  }
  function atLeastPair(name, step) {
    var pair = pairedBarInc(name), n = Number(step) || 0;
    if (pair && n < pair - 1e-9) return pair;
    return n;
  }
  /** 该槽位的取整档位（优先用动作库声明的 inc） */
  function incOf(s, P) {
    var lb = libFindIn(null, s.name);
    if (lb && lb.inc) return lb.inc;
    var r = EQUIP_RULE[s.equip]; if (!r) return P.rounding || 2.5;
    return isLowerSlot(s) ? r.incL : r.inc;
  }
  /**
   * 该槽位的加重步幅
   *  - main/assist：按器械和上下肢取（杠铃上肢 2.5、下肢 5；哑铃细档 1~2，更高走阶梯；器械 2.5~5；负重 1.25~2.5）
   *  - accessory：孤立动作肌群小，一律只跨 1 个最小档位，避免一次加得太猛
   *  - 杠铃弯举 / EZ杆弯举 / 仰卧臂屈伸：双侧加片最小档是 2.5kg
   *  - 自重：没有"加重"，步幅为 0（想加重请换成「负重」版本）
   */
  function stepOf(s, P) {
    if (s && s.scheme && s.scheme.step !== undefined && s.scheme.step !== null) {
      return s.scheme.step > 0 ? atLeastPair(s.name, s.scheme.step) : 0;
    }
    var legacy = P && P.steps && P.steps[s.step];
    var lb = libFindIn(null, s.name);
    var eq = (lb && lb.equip) || normEquip(s.equip);
    var r = EQUIP_RULE[eq];
    if (!r) return legacy || 2.5;
    if (eq === '自重') return 0;
    var inc = (lb && lb.inc) || r.inc;
    // 关键：步幅不得小于取整档位，否则「加完再取整」会回到原值，永远加不上去
    if (slotRole(s) === 'accessory') return inc;
    return Math.max(inc, isLowerSlot(s) ? r.stepL : r.step);
  }
  // 把结果按该器械的档位对齐
  function alignTo(w, inc) {
    if (!inc || inc <= 0) return fix(w);
    return roundTo(w, inc);
  }
  function tm(P, lift) { return fix(P.oneRM[lift] * (P.tmRatio || 0.9)); }
  function initWeight(s, P) {
    if (!s.init) return 0;
    if (s.init.type === 'fixed') return Number(s.init.value) || 0;
    if (s.init.type === 'model') return modelWeight(P, libFind(s.name), slotRole(s)).weight;
    if (s.init.type !== 'pct' || !s.init.base) return 0;
    if (!(P.oneRM[s.init.base] > 0)) return lightest(P, equipOf(s.name, s.equip));
    var raw = tm(P, s.init.base) * s.init.pct;
    if (equipOf(s.name, s.equip) === '哑铃') return dumbbellSnap(raw, dumbbellFineInc(s.name, s.equip), 'round') || 0;
    return roundTo(raw, P.rounding);
  }
  function fmtW(w) {
    if (w === null || w === undefined || isNaN(w)) return '—';
    return (Math.round(w * 100) / 100).toString();
  }
  /**
   * 哑铃可选重量（单只）。
   * 10kg 及以下：沿用该动作原来的细档（动作库 inc，常见 1kg 或 2kg），不改这一段。
   * 超过 10kg、直到 20kg：+2kg，即 10 → 12 → 14 → 16 → 18 → 20。
   * 从 20kg 起：+2.5kg，即 20 → 22.5 → 25 → 27.5 → …
   * 0 只是减号的下限，不是商品哑铃。
   */
  var DB_FINE_UNTIL = 10, DB_COARSE_UNTIL = 20, DB_MID_STEP = 2, DB_HIGH_STEP = 2.5;
  function dumbbellFineInc(name, equip, fallback) {
    if (equipOf(name, equip) !== '哑铃') return 0;
    var lb = libFindIn(null, name);
    if (lb && lb.inc > 0) return lb.inc;
    if (fallback > 0) return fallback;
    return EQUIP_RULE['哑铃'].inc || 1;
  }
  function dumbbellWeights(fineInc, maxKg) {
    fineInc = fineInc > 0 ? fineInc : 1;
    maxKg = maxKg > DB_FINE_UNTIL ? maxKg : 50;
    var out = [0], guard = 0;
    while (out[out.length - 1] < maxKg - 1e-9 && guard < 400) {
      var w = out[out.length - 1];
      var step = w < DB_FINE_UNTIL - 1e-9 ? fineInc : (w < DB_COARSE_UNTIL - 1e-9 ? DB_MID_STEP : DB_HIGH_STEP);
      var next = fix(w + step);
      if (w < DB_FINE_UNTIL - 1e-9 && next > DB_FINE_UNTIL + 1e-9) next = DB_FINE_UNTIL;
      else if (w < DB_COARSE_UNTIL - 1e-9 && next > DB_COARSE_UNTIL + 1e-9) next = DB_COARSE_UNTIL;
      if (!(next > w + 1e-9)) break;
      out.push(next);
      guard++;
    }
    return out;
  }
  function dumbbellListPast(fineInc, w) {
    var list = dumbbellWeights(fineInc, Math.max(50, (Number(w) || 0) + DB_HIGH_STEP + 5));
    var guard = 0;
    while (list[list.length - 1] < (Number(w) || 0) + DB_HIGH_STEP - 1e-9 && guard < 80) {
      list.push(fix(list[list.length - 1] + DB_HIGH_STEP));
      guard++;
    }
    return list;
  }
  function dumbbellSnap(w, fineInc, mode) {
    w = Number(w);
    if (isNaN(w) || w <= 1e-9) return 0;
    var list = dumbbellListPast(fineInc, w);
    if (mode === 'ceil') {
      for (var i = 0; i < list.length; i++) if (list[i] >= w - 1e-9) return list[i];
      return list[list.length - 1];
    }
    if (mode === 'floor') {
      var f = 0;
      for (var j = 0; j < list.length; j++) if (list[j] <= w + 1e-9) f = list[j];
      return f;
    }
    var best = list[0], bestD = Math.abs(w - best);
    for (var k = 1; k < list.length; k++) {
      var d = Math.abs(list[k] - w);
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && list[k] > best)) { best = list[k]; bestD = d; }
    }
    return best;
  }
  function dumbbellNudge(w, dir, fineInc) {
    w = Math.max(0, Number(w) || 0);
    var list = dumbbellListPast(fineInc, w + (dir > 0 ? DB_HIGH_STEP : 0));
    if (dir > 0) {
      for (var i = 0; i < list.length; i++) if (list[i] > w + 1e-9) return list[i];
      return fix(list[list.length - 1] + DB_HIGH_STEP);
    }
    for (var j = list.length - 1; j >= 0; j--) if (list[j] < w - 1e-9) return list[j];
    return 0;
  }
  function dumbbellMove(w, rungs, fineInc) {
    var n = Math.abs(Math.round(rungs));
    var dir = rungs < 0 ? -1 : 1;
    var cur = Math.max(0, Number(w) || 0);
    if (!n) return dumbbellSnap(cur, fineInc, 'round');
    for (var i = 0; i < n; i++) cur = dumbbellNudge(cur, dir, fineInc);
    return cur;
  }
  /** 杠铃总重按固定档对齐。已经在档上就加减一档；夹在两档之间则跳到下一档或上一档，不留下配不平的零头。 */
  function gridNudge(w, dir, step) {
    w = Math.max(0, Number(w) || 0);
    if (!(step > 0)) return w;
    var q = w / step, nearest = Math.round(q);
    if (Math.abs(w - nearest * step) <= 1e-6 * Math.max(1, step)) return Math.max(0, fix((nearest + dir) * step));
    var rung = dir > 0 ? Math.ceil(q - 1e-9) : Math.floor(q + 1e-9);
    return Math.max(0, fix(rung * step));
  }
  function nudgeWeight(name, equip, w, dir, kgStep) {
    w = Math.max(0, Number(w) || 0);
    dir = Number(dir) < 0 ? -1 : 1;
    if (equipOf(name, equip) === '哑铃') return dumbbellNudge(w, dir, dumbbellFineInc(name, equip, kgStep));
    var step = kgStep > 0 ? Number(kgStep) : 1;
    var raised = atLeastPair(name, step);
    if (raised > step) step = raised;
    if (equipOf(name, equip) === '杠铃') return gridNudge(w, dir, step);
    return Math.max(0, fix(w + dir * step));
  }
  /** 训练卡「每次」文案。哑铃在 10kg、20kg 两边的加减步长不同，分开写。杠铃写档位本身，不把跳档的零头写成步幅。 */
  function weightStepView(name, equip, w, kgStep) {
    var grid = kgStep > 0 ? Number(kgStep) : 1;
    var raised = atLeastPair(name, grid);
    if (raised > grid) grid = raised;
    var upW = nudgeWeight(name, equip, w, 1, grid);
    var up = fix(upW - (Number(w) || 0));
    if (!(up > 0)) up = grid;
    if (equipOf(name, equip) === '哑铃') {
      var downW = nudgeWeight(name, equip, w, -1, grid);
      var down = fix((Number(w) || 0) - downW);
      var text = down > 1e-9 && Math.abs(up - down) > 1e-9 ? ('+' + fmtW(up) + ' / −' + fmtW(down)) : fmtW(up);
      return { wStep: up, text: text };
    }
    if (equipOf(name, equip) === '杠铃') return { wStep: grid, text: fmtW(grid) };
    return { wStep: up, text: fmtW(up) };
  }
  function dumbbellStepText(fineInc) {
    fineInc = fineInc > 0 ? fineInc : 1;
    if (Math.abs(fineInc - DB_MID_STEP) < 1e-9) return '哑铃档：直到 20 kg 每 2 kg，20 kg 起每 2.5 kg';
    return '哑铃档：10 kg 及以下每 ' + fmtW(fineInc) + ' kg，直到 20 kg 每 2 kg，20 kg 起每 2.5 kg';
  }
  /**
   * 一次进阶的下一档。杠铃等仍是「加 kg 再按 inc 取整」。
   * 哑铃把这次加减折成若干档，再沿阶梯走，避免 20kg 之后还在加 2kg。
   */
  function advanceWeight(name, equip, w, kgDelta, inc) {
    if (equipOf(name, equip) !== '哑铃') return alignTo(fix(Number(w) + kgDelta), inc);
    var fine = dumbbellFineInc(name, equip, inc);
    var unit = inc > 0 ? inc : (Math.abs(kgDelta) || fine);
    var rungs = Math.round(kgDelta / unit);
    if (!rungs) rungs = kgDelta > 0 ? 1 : (kgDelta < 0 ? -1 : 0);
    return Math.max(0, dumbbellMove(w, rungs, fine));
  }
  function platesFor(weight, P, equip) {
    if (equip !== '杠铃') return '';
    var side = (weight - P.barWeight) / 2;
    if (side < -1e-9) return '轻于空杆';
    if (side < 1e-9) return '空杆';
    var list = [], left = side;
    var plates = (P.plates || []).slice().sort(function (a, b) { return b - a; });
    for (var i = 0; i < plates.length; i++) {
      while (left + 1e-9 >= plates[i]) { list.push(plates[i]); left = fix(left - plates[i]); }
    }
    var txt = '每侧 ' + list.join('+');
    if (left > 1e-9) txt += '（差' + fmtW(left) + '）';
    return txt;
  }

  // ---------- 推荐重量（按器械类型科学推算） ----------
  /**
   * 档位目标 %1RM（NSCA %1RM–次数表）：
   *   3 次 ≈ 93%  → T1 用 TM×0.85 已覆盖
   *   10 次 ≈ 75% → T2 取 70%（留 1~2 次余量，GZCLP 要求 3×10 能干净完成）
   *   15 次 ≈ 65% → T3 取 55%（末组要冲 15~25 次 AMRAP，起手不能太重）
   */
  // 仅用于 GZCLP：主项=TM(90%)×85%，辅助≈3×10，孤立≈3×15+
  var GZCLP_ROLE_PCT = { main: 0.765, assist: 0.65, accessory: 0.5 };
  /**
   * 个人动作基线：档案级，跟 customLib 一样不进某一套计划。
   * 键是动作显示名。自重和有氧不记。新计划播种、换动作、设置「采用推荐」在没有本计划历史时先用这里。
   */
  function ensureBaselines(db) {
    var root = rootOf(db);
    if (!root.exerciseBaselines || typeof root.exerciseBaselines !== 'object' || Array.isArray(root.exerciseBaselines)) root.exerciseBaselines = {};
    return root.exerciseBaselines;
  }
  function baselineEquip(db, name, fallback) {
    var lb = libFindIn(db, name);
    if (lb && lb.equip) return lb.equip;
    return normEquip(fallback);
  }
  function baselineSkipped(equip) { return equip === '自重' || equip === '有氧'; }
  function normalizeBaselines(db, raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (name) {
      if (!name) return;
      var b = raw[name];
      if (!b || typeof b !== 'object') return;
      var w = Number(b.lastWeight);
      if (!(w > 0) || isNaN(w)) return;
      var equip = baselineEquip(db, name, b.equip);
      if (baselineSkipped(equip)) return;
      var role = normalizeRole(b.lastRole || b.lastTier, equip);
      if (role === 'cardio') role = 'accessory';
      var source = b.source === 'manual' || b.source === 'imported' || b.source === 'trained' ? b.source : 'trained';
      out[name] = {
        lastWeight: fix(w),
        lastDate: /^\d{4}-\d{2}-\d{2}$/.test(b.lastDate || '') ? b.lastDate : '',
        lastRole: role,
        equip: equip,
        source: source,
        updatedAt: Number(b.updatedAt) > 0 ? Number(b.updatedAt) : 0
      };
    });
    return out;
  }
  function baselineList(db) {
    var map = (db && db.exerciseBaselines) || {};
    return Object.keys(map).map(function (name) {
      var b = map[name];
      var lb = libFindIn(db, name);
      var part = (lb && lb.part) || '';
      var pat = patternOfPart(part);
      return {
        name: name, lastWeight: b.lastWeight, weightText: fmtW(b.lastWeight),
        lastDate: b.lastDate || '', lastRole: b.lastRole || normalizeRole(b.lastTier, b.equip), equip: b.equip, source: b.source, unit: unitOf(b.equip),
        part: part, pattern: pat.id, patternLabel: pat.label
      };
    }).sort(function (a, b) {
      if (a.lastDate !== b.lastDate) return a.lastDate < b.lastDate ? 1 : -1;
      return a.name < b.name ? -1 : 1;
    });
  }
  function setBaseline(db, name, weight, opts) {
    opts = opts || {};
    name = String(name || '').trim();
    if (!name) return { error: '请填写动作名' };
    var lb = libFindIn(db, name);
    var equip = (lb && lb.equip) || normEquip(opts.equip);
    if (baselineSkipped(equip)) return { error: '自重和有氧不记基线' };
    var w = Number(weight);
    if (!(w > 0) || isNaN(w)) return { error: '重量需要大于 0' };
    var map = ensureBaselines(db);
    // 已有旧名基线时沿用原键，避免从图解页编辑后出现两份不同的重量。
    name = libKey(map, name);
    var prev = map[name] || {};
    var role = normalizeRole(opts.role || opts.tier || prev.lastRole || prev.lastTier || (lb && lb.role), equip);
    if (role === 'cardio') role = 'accessory';
    map[name] = {
      lastWeight: fix(w),
      lastDate: /^\d{4}-\d{2}-\d{2}$/.test(opts.date || '') ? opts.date : today(),
      lastRole: role,
      equip: equip,
      source: opts.source === 'trained' || opts.source === 'imported' ? opts.source : 'manual',
      updatedAt: Date.now()
    };
    return map[name];
  }
  /** 保存成功后，把这次非跳过、非减载、有重量的工作组写进基线。更晚的日期才覆盖。 */
  function touchBaselines(db, rec) {
    if (!rec || rec.deload) return;
    var root = rootOf(db);
    var owner = rec.programId || LEGACY_PID;
    var view = owner === activePid(root) ? root : planView(root, owner);
    if (!view) return;
    var sess = null;
    replay(view).sessions.forEach(function (s) { if (s.rec && s.rec.id === rec.id) sess = s; });
    if (!sess) return;
    var map = ensureBaselines(db);
    var date = rec.date || today();
    sess.items.forEach(function (it) {
      if (!it || it.deload || it.judgment === '跳过' || !(it.weight > 0)) return;
      if (it.inputMode === 'wave' && it.stage === '第4周') return;
      var equip = baselineEquip(db, it.name, it.equip);
      if (baselineSkipped(equip)) return;
      var key = libKey(map, it.name);
      var prev = map[key];
      if (prev && prev.lastDate && date < prev.lastDate) return;
      var role = normalizeRole(it.role || it.tier, equip);
      if (role === 'cardio') role = 'accessory';
      map[key] = { lastWeight: fix(it.weight), lastDate: date, lastRole: role, equip: equip, source: 'trained', updatedAt: Date.now() };
    });
  }
  var REC_SOURCE_LABEL = { last: '上次', baseline: '个人基线', model: '公式' };
  /**
   * 算出某个动作的推荐重量（含单位说明）。
   * 优先级：有氧 / 自重沿用原逻辑 → 当前计划上次工作重量 → 个人基线 → 1RM 公式。
   * preferLast === false 时跳过本计划历史（新计划播种、设置「采用推荐」），仍会用个人基线。
   * @return { weight, unit, text, note, source, sourceLabel, inc, equip }
   */
  /**
   * 纯模型推算（不读训练历史）：1RM × 动作系数 × 档位比例，再按器械档位取整。
   * e1rm（可选）：训练中由 T1 末组 AMRAP 估算出的 1RM（Epley）。只取其 90% 参与，抵消高次数 AMRAP 的高估；
   * 且只在高于设置里填的 1RM 时才采用——体现「随训练变强，换入的新动作起点跟着变高」。
   */
  /**
   * 通用次数区间 → 周期起步强度表（面向 8–12 周渐进，第 1 周留足 3–4 次余量）。
   * 计划无关，独立于 GZCLP 的三阶强度比例。
   */
  function repRangePct(lo, hi) {
    lo = Number(lo) || 8;
    hi = Number(hi) || lo;
    if (hi <= 5) return 0.70;
    if (hi <= 8 && lo >= 6) return 0.62;
    if (hi <= 8) return 0.65;
    if (hi <= 10) return 0.58;
    if (hi <= 12 && lo >= 10) return 0.52;
    if (hi <= 12) return 0.55;
    if (hi <= 15 && lo >= 12) return 0.46;
    if (hi <= 15) return 0.48;
    return 0.42;
  }
  function slotTargetPct(s, progId) {
    if (!s) return 0;
    var pid = progId || s.prog || '';
    var sc = s.scheme;
    if (sc && sc.pct > 0) return sc.pct;
    if (pid === 'dual' && sc) return repRangePct(sc.repMin, sc.repMax);
    if (pid === 'linear' && sc) return sc.sets === 1 ? 0.55 : (sc.sets >= 5 && sc.reps >= 5 ? 0.50 : 0.60);
    if (pid === 'fixed') return 0.45;
    if (pid === 'w531') return 0.70;
    if (pid === 'gzclp') return GZCLP_ROLE_PCT[slotRole(s)] || 0.65;
    return sc ? repRangePct(sc.repMin || sc.reps, sc.repMax || sc.reps) : 0.55;
  }
  /**
   * 通用底座换算（完全脱离 GZCLP 与任何具体计划）：
   * 仅以用户共享底座 P（oneRM / bodyWeight / barWeight / rounding）× 动作库生物力学系数 × 计划声明的目标强度 pct，
   * 按器材物理档位（杠铃最小杆重与配重片 / 哑铃阶梯 / 器械配重销 / 负重下限 / 自重）输出重量。
   */
  function weightFromBase(P, lb, pct, opts) {
    opts = opts || {};
    var equip = (lb && lb.equip) || opts.equip || '杠铃';
    var base = (lb && lb.base) || 'bench';
    var inc = (lb && lb.inc) || (EQUIP_RULE[equip] ? EQUIP_RULE[equip].inc : 2.5);
    if (equip === '有氧') return { weight: 0, base: base, oneRM: 0, inc: 0, equip: equip, cardio: true };
    if (equip === '自重' || !lb || !lb.ratio) return { weight: 0, base: base, oneRM: P.oneRM[base], inc: 0, equip: equip, bw: true };
    var rm = Number(P.oneRM && P.oneRM[base]) || 0;
    var est = opts.e1rm && opts.e1rm[base] ? fix(opts.e1rm[base] * 0.9) : 0;
    var fromE = est > rm;
    if (fromE) rm = est;
    if (!(rm > 0) || !isFinite(rm)) {
      return { weight: lightest(P, equip), base: base, oneRM: null, inc: inc, equip: equip, lightest: true };
    }
    var ratioPct = pct > 0 ? pct : 0.55;
    var w = rm * lb.ratio * ratioPct;
    if (equip === '负重' && P.bodyWeight > 0) w = Math.max(w, Number(P.bodyWeight) * 0.05);
    if (equip === '杠铃') {
      var minBar = PAIRED_BAR[lb.name] ? 10 : lightest(P, equip);
      w = Math.max(w, minBar); // 曲杆/手臂孤立杆最低 10 kg，其余杠铃动作不低于奥杆
    }
    if (opts.minWeight > 0) w = Math.max(w, opts.minWeight);
    var snapped = equip === '哑铃' ? dumbbellSnap(w, inc, 'round') : alignTo(w, inc);
    return { weight: snapped || 0, base: base, oneRM: fix(rm), fromE1rm: fromE, ratio: lb.ratio, pct: ratioPct, inc: inc, equip: equip };
  }
  /** GZCLP 模型周及兼容入口（内部直接复用通用底座换算 weightFromBase）。 */
  function modelWeight(P, lb, role, e1rm, pctOverride, minWeight) {
    var roleKey = normalizeRole(role || (lb && lb.role), lb && lb.equip);
    var pct = pctOverride > 0 ? pctOverride : (GZCLP_ROLE_PCT[roleKey] || 0.65);
    return weightFromBase(P, lb, pct, { e1rm: e1rm, minWeight: minWeight });
  }
  function recommendWeight(db, name, role, opts) {
    opts = opts || {};
    var P = db.params, lb = libFindIn(db, name);
    var equip = (lb && lb.equip) || normEquip(opts.equip);
    if (equip === '有氧') return { weight: 0, unit: '分钟', text: '—', source: 'cardio', sourceLabel: '', equip: equip, inc: 0, note: '记分钟，不记重量' };
    var scoped = opts.preferLast !== false && opts.slot && assistedLoad(db, opts.slot);
    if (opts.preferLast !== false && equip !== '自重') {
      var last = libValue(lastWeights(opts.rp || replay(db), scoped ? opts.slot : null), name);
      if (last !== undefined && last !== null) {
        return { weight: fix(last), unit: unitOf(equip), text: fmtW(last), source: 'last', sourceLabel: REC_SOURCE_LABEL.last, equip: equip, inc: (lb && lb.inc) || 0,
          note: '沿用上次 ' + fmtW(last) + ' kg' };
      }
    }
    // 训练自动写入的基线不带处方，不能当作另一组次的“上次”。新计划播种仍读完整基线。
    var baseMode = opts.baselineMode || (scoped ? 'manual' : 'all');
    if (equip !== '自重' && baseMode !== 'none') {
      var base = libValue(db.exerciseBaselines, name);
      if (base && base.lastWeight > 0 && (baseMode !== 'manual' || base.source === 'manual')) {
        return { weight: fix(base.lastWeight), unit: unitOf(equip), text: fmtW(base.lastWeight), source: 'baseline', sourceLabel: REC_SOURCE_LABEL.baseline, equip: equip, inc: (lb && lb.inc) || 0,
          note: '个人基线' + (base.lastDate ? ' · ' + base.lastDate : '') };
      }
    }
    var progId = opts.slot ? progressionOf(db, opts.slot).id : progressionOf(db).id;
    var isGz = progId === 'gzclp';
    var pct = opts.pct > 0 ? opts.pct : (opts.slot ? slotTargetPct(opts.slot, progId) : (isGz ? (GZCLP_ROLE_PCT[normalizeRole(role || (lb && lb.role), equip)] || 0.65) : 0.55));
    var m = weightFromBase(P, lb, pct, { e1rm: isGz ? opts.e1rm : null, minWeight: opts.minWeight, equip: equip });
    if (m.bw) return { weight: 0, unit: unitOf(equip), text: '自重', source: 'bodyweight', sourceLabel: '', equip: equip, inc: 0,
      note: opts.slot && opts.slot.scheme && opts.slot.scheme.fixedDumbbells ? '按自重练习，逐组记录实际次数' : '以体重做次数，达到次数上限后再加重' };
    if (m.lightest) return { weight: m.weight, unit: unitOf(equip), text: fmtW(m.weight), source: 'lightest', sourceLabel: '最轻档', equip: equip, inc: m.inc,
      note: '按器材起始档预填，可直接调整' };
    return { weight: m.weight, unit: unitOf(equip), text: fmtW(m.weight), source: 'model', sourceLabel: REC_SOURCE_LABEL.model, equip: equip, inc: m.inc,
      note: LIFTS[m.base] + (m.fromE1rm ? ' 估算 1RM ' : ' 1RM ') + fmtW(m.oneRM) + ' × ' + Math.round(m.ratio * 100) + '% × ' + Math.round(m.pct * 100) + '%' };
  }
  /** 重量单位：哑铃按单只，负重按外加，自重无重量 */
  function unitOf(equip) {
    return equip === '杠铃' ? 'kg 总重' : equip === '哑铃' ? 'kg 单只' : equip === '负重' ? 'kg 外加' : equip === '自重' ? '自重' : equip === '有氧' ? '分钟' : 'kg';
  }
  var E1RM_REP_CAP = 10;   // 标准 Epley 有效区间上限（2–10 次）
  var E1RM_MAX_REPS = 15;  // 高次数分段衰减上限（10–15 次按 +1.5%/次，超过 15 次封顶）
  var E1RM_DECAY_SLOPE = 0.015;

  /**
   * 统一估算 1RM（修正分段 Epley）：
   * - w <= 0 或 reps < 1：无法估算，返回 null
   * - reps === 1：实测 1RM，直接返回重量本身
   * - 1 < reps <= 10：标准 Epley w × (1 + reps / 30)
   * - reps > 10：10 次以上按 +1.5%/次衰减，并在 15 次封顶，避免轻重量高次数虚高
   */
  function estimateE1RM(weight, reps) {
    var w = Number(weight), r = Number(reps);
    if (!(w > 0) || !(r >= 1)) return null;
    if (r <= 1) return fix(w);
    if (r <= E1RM_REP_CAP) return fix(w * (1 + r / 30));
    var extra = Math.min(r, E1RM_MAX_REPS) - E1RM_REP_CAP;
    return fix(w * (1 + E1RM_REP_CAP / 30 + extra * E1RM_DECAY_SLOPE));
  }

  /** 从当次训练的所有有效工作组中取最高单组 e1RM */
  function bestSetE1RM(sets) {
    if (!Array.isArray(sets) || !sets.length) return null;
    var best = null;
    for (var i = 0; i < sets.length; i++) {
      var s = sets[i];
      if (!s) continue;
      var v = estimateE1RM(s.weight, s.reps);
      if (v !== null && (best === null || v > best)) best = v;
    }
    return best;
  }

  function linreg(points) {
    var n = points.length;
    if (n < 2) return null;
    var sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    points.forEach(function (p) { sx += p[0]; sy += p[1]; sxx += p[0] * p[0]; sxy += p[0] * p[1]; syy += p[1] * p[1]; });
    var den = n * sxx - sx * sx;
    if (Math.abs(den) < 1e-12) return null;
    var slope = (n * sxy - sx * sy) / den;
    var intercept = (sy - slope * sx) / n;
    var ssTot = syy - sy * sy / n, ssRes = 0;
    points.forEach(function (p) { var e = p[1] - (slope * p[0] + intercept); ssRes += e * e; });
    var r2 = ssTot < 1e-12 ? 1 : Math.max(0, 1 - ssRes / ssTot);
    return { slope: slope, intercept: intercept, r2: r2, n: n, predict: function (x) { return slope * x + intercept; } };
  }

  // ---------- 判定（核心规则） ----------
  function gzStageDef(role, stage) {
    var rk = normalizeRole(role);
    var tbl = STAGES[rk] || STAGES.accessory;
    return tbl[stage] || tbl[FIRST_STAGE[rk] || '3×15+'];
  }
  function hasValue(e) { return e && e.v !== null && e.v !== undefined && e.v !== '' && !e.skip; }
  /** 这一项是否已经填完。双重进阶看每一组次数，固定组次看是否标记完成。 */
  function logged(s, e) {
    if (!e || e.skip) return false;
    if (s.prog === 'cardio' || equipOf(e.ex || s.name, s.equip) === '有氧') return hasValue(e) && !isNaN(Number(e.v));
    if (s.prog === 'dual') {
      var n = (s.scheme && s.scheme.sets) || 0, arr = e.sets || [], i;
      if (!n) return false;
      for (i = 0; i < n; i++) if (arr[i] === null || arr[i] === undefined || arr[i] === '') return false;
      return true;
    }
    if (s.prog === 'fixed') return e.v === '完成' || e.v === '未完成' || e.v === 1 || e.v === '1';
    return hasValue(e);
  }

  /**
   * @param s 槽位  @param st 当前状态 {stage, weight, fail}  @param e 本次输入 {v, reps, new5RM, skip}
   * @return 结果对象（含判定、下次阶段、下次重量、容量、e1RM）
   */
  function manualW(e) {
    if (!e || e.w === undefined || e.w === null || e.w === '') return null;
    var n = Number(e.w);
    return isNaN(n) || n < 0 ? null : fix(n);
  }
  /**
   * 按最后一组 AMRAP 次数自适应加重（可选增强开关；默认关闭，遵循原版 GZCLP 固定步幅）。
   * 原理：次数 ↔ 强度有稳定的对应关系（NSCA %1RM–次数表；Epley 公式 1RM = w × (1 + 次数/30)）。
   * 末组次数远超「加重线」，说明这个重量其实比计划偏轻。把重量调到「刚好做到加重线次数」所需的重量，
   * 差值就是 gap；但 AMRAP 高次数时 Epley 会高估（>10 次误差明显），而且下次还要连做 5 组，
   * 所以只取 gap 的一半（ADAPT.damp）、次数最多按 15 次计（ADAPT.repCap）、一次最多加 3 档（ADAPT.maxSteps）。
   * 结果永远不会低于普通步幅——它只会「多加」，不会「少加」。
   */
  var ADAPT = { damp: 0.5, repCap: 15, maxSteps: 3, t3Extra: 10, t3MaxSteps: 2 };
  /**
   * 3×6 失败后回到 3×10 的重量（原版 Cody LeFever GZCLP 口径）。
   * - 填了 new10RM 时直接采用该重量。
   * - 以本轮首次真正完成的 3×10 为基准（从未完成过的起步重不计入）：
   *   - 哑铃为单只重量，+1 档即对应双手 +4～5 kg（≈ +9～11 lb）；
   *   - 杠铃/器械按 +1～2 档递增，且总增幅不超过原版上限 9 kg（20 lb）；
   *   - 全程封顶不超过失败重量的 85%（向下取档，且严格低于失败重量）。
   * - 若本轮从未完成过 3×10，回落到失败重量的 80%（向下取档）。
   */
  var T2_RESET_MAX_ADD = 9;
  function t2ResetWeight(s, w, step, inc, base3x10, e) {
    var manual = e && e.new10RM !== undefined && e.new10RM !== null && e.new10RM !== '' ? Number(e.new10RM) : NaN;
    if (s && equipOf(s.name, s.equip) === '哑铃') {
      var fine = dumbbellFineInc(s.name, s.equip, inc);
      if (!isNaN(manual) && manual > 0) return dumbbellSnap(manual, fine, 'round');
      if (!(w > 0)) return 0;
      var capDb = dumbbellSnap(w * 0.85, fine, 'floor');
      if (!(capDb > 0) || !(capDb < w - 1e-9)) capDb = dumbbellNudge(w, -1, fine);
      if (!(base3x10 > 0)) {
        var scaled0 = dumbbellSnap(w * 0.80, fine, 'floor');
        if (scaled0 > 0 && scaled0 < w - 1e-9) return Math.min(scaled0, capDb);
        return capDb;
      }
      var dbPlus1 = dumbbellMove(base3x10, 1, fine);
      if (dbPlus1 > 0 && dbPlus1 <= capDb + 1e-9) return dbPlus1;
      var dbBase = dumbbellSnap(base3x10, fine, 'floor');
      if (dbBase > 0 && dbBase <= capDb + 1e-9) return dbBase;
      return capDb;
    }
    if (!isNaN(manual) && manual > 0) return alignTo(manual, inc);
    if (!(w > 0)) return 0;
    var bump = step > 0 ? step : (inc > 0 ? inc : 0);
    var cap = floorTo(w * 0.85, inc);
    if (!(cap > 0) || !(cap < w - 1e-9)) cap = Math.max(0, floorTo(fix(w - bump), inc));
    if (!(base3x10 > 0)) {
      var scaled = floorTo(w * 0.80, inc);
      if (scaled > 0 && scaled < w - 1e-9) return Math.min(scaled, cap);
      return cap;
    }
    var maxAdd = inc > 0 ? floorTo(T2_RESET_MAX_ADD, inc) : T2_RESET_MAX_ADD;
    var add2 = step > 0 ? Math.min(2 * step, maxAdd > 0 ? maxAdd : 2 * step) : 0;
    var add1 = step > 0 ? Math.min(step, maxAdd > 0 ? maxAdd : step) : 0;
    var plus2 = add2 > 0 ? floorTo(fix(base3x10 + add2), inc) : 0;
    var plus1 = add1 > 0 ? floorTo(fix(base3x10 + add1), inc) : 0;
    if (plus2 > plus1 && plus2 <= cap + 1e-9) return plus2;
    if (plus1 > 0 && plus1 <= cap + 1e-9) return plus1;
    var baseAligned = floorTo(base3x10, inc);
    if (baseAligned > 0 && baseAligned <= cap + 1e-9) return baseAligned;
    return cap;
  }
  function adaptiveUp(P, w, a, add, step, inc) {
    var out = { up: step, boost: false, note: '' };
    if (!P.adaptive || !step || !(a > add) || !(w > 0)) return out;
    var ar = Math.min(a, ADAPT.repCap);
    var gap = w * ((1 + ar / 30) / (1 + add / 30) - 1);
    var want = roundTo(gap * ADAPT.damp, inc || step);
    var up = Math.max(step, Math.min(want, ADAPT.maxSteps * step));
    if (up > step) {
      out.up = up; out.boost = true;
      out.note = '末组 ' + a + ' 次，比加重线（' + add + ' 次）多 ' + (a - add) + ' 次，重量明显偏轻：本次多加到 +' + fmtW(up) + ' kg（常规 +' + fmtW(step) + '）';
    }
    return out;
  }
  /**
   * 哑铃库里的重量是单只。
   * 双手同时持铃，容量 = 单只 × 2 × 次数。
   * 单臂、单腿、分腿、保加利亚分腿蹲一次「完成」练的是两侧，记录里没有分侧次数，同样 ×2。
   * 高脚杯、壶铃只用一只，不翻倍。
   */
  function loadFactor(name, equip) {
    if (equipOf(name, equip) !== '哑铃') return 1;
    if (/高脚杯|壶铃|哑铃颈后臂屈伸/.test(name || '')) return 1;
    return 2;
  }
  function applyLoadFactor(r) {
    var f = loadFactor(r.name, r.equip);
    r.loadFactor = f;
    if (f !== 1 && r.volume) r.volume = fix(r.volume * f);
    return r;
  }
  function validGroupNumber(value) {
    if (typeof value === 'string' && value.trim()) value = Number(value);
    return Number.isFinite(value) && value >= 0;
  }
  // 判定后只覆盖统计，不把单组重量写进整项重量、进阶或个人基线。
  // 旧记录缺组、缺重量或只有 sets 时仍用原来的整项算法。
  function finishGroupWork(r, e) {
    var groups = e && !e.skip && e.groups, count = r.deload ? r.dSets : r.sets;
    if (!Array.isArray(groups) || groups.length !== count) return applyLoadFactor(r);
    for (var i = 0; i < count; i++) {
      var g = groups[i];
      if (!g || !validGroupNumber(g.reps) || !Number.isInteger(Number(g.reps)) ||
          !validGroupNumber(g.weight)) return applyLoadFactor(r);
    }
    // 与统计页共用哑铃系数；自重在回放时再按本次体重计算。
    var work = recordWork(r, e);
    r.loadFactor = loadFactor(r.name, r.equip);
    r.workReps = work.reps;
    r.volume = work.volume;
    return r;
  }
  /** 自重只有这次训练填了体重才计入容量，否则为 0，不拿档案体重顶上。 */
  function applySessionBodyweight(r, bw) {
    if (equipOf(r.name, r.equip) !== '自重') return r;
    var kg = Number(bw), reps = Number(r.workReps);
    if (!(kg > 0) || !(reps > 0) || r.judgment === '跳过') { r.volume = 0; r.bodyweightUsed = false; return r; }
    r.volume = fix(kg * reps);
    r.bodyweightUsed = true;
    return r;
  }
  function gzEvaluate(s, st, e, P, deload) {
    var role = slotRole(s);
    var def = gzStageDef(role, st.stage);
    var planned = st.weight, mw = manualW(e);
    var step = stepOf(s, P), inc = incOf(s, P);
    // 手动重量：本次按实际重量计算判定，下次重量在实际重量上推进
    var w = mw !== null && !deload ? mw : planned;
    var r = {
      slotId: s.id, role: role, badge: slotBadge(s), name: s.name, equip: s.equip, lift: s.lift,
      stage: st.stage, sets: def.sets, reps: def.reps, weight: w, planned: planned, manual: mw !== null, fail: st.fail || 0,
      input: e ? e.v : null, judgment: '', nextStage: st.stage, nextWeight: w, nextFail: st.fail || 0,
      nextLast3x10: st.last3x10 || 0,
      volume: 0, e1rm: null, delta: 0, deload: false
    };
    if (deload) {
      var f = role === 'main' ? 0.5 : role === 'assist' ? 0.6 : 1;
      r.deload = true;
      r.autoWeight = role === 'accessory' ? planned : (equipOf(s.name, s.equip) === '哑铃' ? dumbbellSnap(planned * f, dumbbellFineInc(s.name, s.equip, inc), 'round') : alignTo(planned * f, inc));
      r.dWeight = mw !== null ? mw : r.autoWeight;
      r.dSets = role === 'accessory' ? Math.max(1, def.sets - 1) : def.sets;
      r.judgment = '减载';
      r.nextWeight = planned; // 减载不改变进阶链
      r.workReps = e && e.skip ? 0 : r.dSets * def.reps;
      r.volume = r.workReps ? fix(r.dWeight * r.workReps) : 0;
      return finishGroupWork(r, e);
    }
    r.autoWeight = planned;
    if (!hasValue(e)) { r.judgment = '跳过'; r.input = null; r.workReps = 0; r.nextWeight = planned; return applyLoadFactor(r); }

    if (role === 'main') {
      var a = Number(e.v);
      var baseVol = def.sets * def.reps; // 原版 GZCLP 基础总次数：5×3+=15 / 6×2+=12 / 10×1+=10
      var t1Groups = e && Array.isArray(e.groups) && e.groups.length >= def.sets ? e.groups : null;
      r.workReps = t1Groups
        ? t1Groups.slice(0, def.sets).reduce(function (sum, g) { return sum + (Number(g && g.reps) || 0); }, 0)
        : ((def.sets - 1) * def.reps + a);
      r.volume = fix(w * r.workReps);
      if (equipOf(s.name, s.equip) !== '自重') {
        if (e && Array.isArray(e.groups) && e.groups.length) {
          var gzSets = e.groups.slice(0, def.sets).map(function (g) {
            return { weight: (g && Number(g.weight) > 0) ? Number(g.weight) : w, reps: g ? g.reps : 0 };
          });
          if (e.groups.length < def.sets && a > 0) gzSets.push({ weight: w, reps: a });
          r.e1rm = bestSetE1RM(gzSets);
        } else if (a > 0) {
          r.e1rm = estimateE1RM(w, a);
        }
      }
      // 原版 GZCLP：达到基础总次数（且未标记失败）即加重并留在本阶；未达标即降阶，重量不变；10×1+ 未达标按新 5RM × 85% 重置回 5×3+。
      var target = def.reps;
      if (!e.miss && r.workReps >= baseVol) {
        var ad = adaptiveUp(P, w, a, target, step, inc);
        r.judgment = '加重'; r.nextStage = st.stage; r.nextWeight = advanceWeight(s.name, s.equip, w, ad.up, inc); r.nextFail = 0;
        if (ad.boost) { r.boost = true; r.adaptNote = ad.note; }
      } else if (def.next === null) {
        r.judgment = '重置'; r.nextStage = FIRST_STAGE.main; r.nextFail = 0;
        var p0 = s.init && s.init.type === 'pct' ? s.init.pct : 0.85;
        r.nextWeight = e.new5RM
          ? (equipOf(s.name, s.equip) === '哑铃' ? dumbbellSnap(Number(e.new5RM) * p0, dumbbellFineInc(s.name, s.equip, inc), 'round') : alignTo(Number(e.new5RM) * p0, inc))
          : (equipOf(s.name, s.equip) === '哑铃' ? dumbbellSnap(w * 0.85, dumbbellFineInc(s.name, s.equip, inc), 'round') : alignTo(w * 0.85, inc));
        r.reset5RM = e.new5RM || null;
      } else {
        r.judgment = '降阶'; r.nextStage = def.next; r.nextWeight = w; r.nextFail = 0;
      }
    } else if (role === 'assist') {
      var t2Groups = e && Array.isArray(e.groups) && e.groups.length >= def.sets ? e.groups.slice(0, def.sets) : null;
      var t2GroupMiss = t2Groups && t2Groups.some(function (g) { return (Number(g && g.reps) || 0) < def.reps; });
      var done = e.v === '完成' && !t2GroupMiss;
      var knownReps = e.reps !== undefined && e.reps !== null && e.reps !== '';
      // 未完成又没填实际次数时不估算。以前用「目标次数 − 2」会把没记的次数算进容量。
      var actual = t2Groups
        ? t2Groups.reduce(function (sum, g) { return sum + (Number(g && g.reps) || 0); }, 0)
        : (done ? def.sets * def.reps : (knownReps ? Number(e.reps) : null));
      r.workReps = actual;
      r.actualReps = actual;
      r.repsKnown = actual != null;
      r.volume = actual == null ? 0 : fix(w * actual);
      var bw2 = equipOf(s.name, s.equip) === '自重';
      if (done && st.stage === '3×10' && w > 0 && !(st.last3x10 > 0)) r.nextLast3x10 = w;
      // 原版 GZCLP T2：完成留在当前组次并加重；3×10 → 3×8 → 3×6 退阶重量不变；
      // 3×6 失败重置回 3×10（以本轮首次完成的 3×10 为基准小幅上调，哑铃 +1 档、杠铃/器械 +1～2 档且 ≤ 9 kg，封顶 ≤ 失败重量 85%，无完成记录回落 80%）。
      if (done && bw2 && st.stage === '3×10') {
        r.judgment = '建议负重'; r.nextStage = '3×10'; r.nextWeight = w;
      } else if (done) {
        r.judgment = '加重';
        r.nextStage = st.stage;
        r.nextWeight = advanceWeight(s.name, s.equip, w, step, inc);
      } else if (st.stage === '3×6') {
        r.nextStage = '3×10';
        r.judgment = '重置';
        r.nextWeight = t2ResetWeight(s, w, step, inc, r.nextLast3x10, e);
        r.nextLast3x10 = 0;
      } else { r.judgment = '退阶'; r.nextStage = def.next; r.nextWeight = w; }
    } else {
      var t = Number(e.v);
      var t3Groups = e && Array.isArray(e.groups) && e.groups.length >= def.sets ? e.groups : null;
      r.workReps = t3Groups
        ? t3Groups.slice(0, def.sets).reduce(function (sum, g) { return sum + (Number(g && g.reps) || 0); }, 0)
        : ((def.sets - 1) * def.reps + t);
      r.volume = fix(w * r.workReps);
      // 原版 GZCLP T3：末组 AMRAP ≥ 25（阈值）加 1 档，不足阈值则保持原重量，不自动减轻。
      if (t >= P.t3Threshold && equipOf(s.name, s.equip) === '自重') {
        r.judgment = '建议负重'; r.nextWeight = w; // 自重无法直接增加 kg，引导更换到同动作的负重版本
      } else if (t >= P.t3Threshold) {
        var up3 = step;
        if (P.adaptive && step && t >= P.t3Threshold + ADAPT.t3Extra) {
          up3 = Math.min(ADAPT.t3MaxSteps, 2) * step; r.boost = true;
          r.adaptNote = '末组 ' + t + ' 次，超过加重线（' + P.t3Threshold + ' 次）' + (t - P.t3Threshold) + ' 次：本次多加一档 +' + fmtW(up3) + ' kg（常规 +' + fmtW(step) + '）';
        }
        r.judgment = '加重'; r.nextWeight = advanceWeight(s.name, s.equip, w, up3, inc);
      } else { r.judgment = '保持'; r.nextWeight = w; }
    }
    r.delta = fix(r.nextWeight - w);
    return finishGroupWork(r, e);
  }

  // ================= 多计划：共享底座 / 计划 / 记录 =================
  /**
   * 存储形状（向下兼容 v1，只增字段）：
   *   params / days / daysVersion  —— 当前进行中计划的「物化」副本：引擎与界面照旧直接读，不用改
   *   programs[]                   —— 全部计划的元数据；非当前计划另存 snap = { params: 计划参数, days, daysVersion }
   *   activeProgramId              —— 当前计划（同一时间只有一个）
   *   records[].programId          —— 记录归属；旧记录没有这个字段，一律归第一个计划 LEGACY_PID，记录本身不改写
   *   exerciseBaselines            —— 档案级个人动作基线，跟 customLib 一起同步，不进计划 snap
   * 参数分两类：
   *   BASE_KEYS 共享用户基础数据底座（四大项基础 1RM、体重、器材、取整、名片）——所有计划共用，切换计划保持不变，作为统一换算基础。
   *   PLAN_KEYS 各计划专属参数（规则参数、周期、减载等，不含 oneRM）——各计划独立运行，暂停时随计划冻结。
   *   角色显示名只在 ROLE_LABELS：通用进阶（linear/dual）为 主项/辅助/孤立/有氧，5/3/1 BBB 为 主项/BBB/孤立/有氧，仅 GZCLP 映射为 T1/T2/T3/有氧。界面走 slotBadge / roleLabel。
   *   oneRMProfile 仅作为跨计划 1RM 档案参考视图（展示底座 1RM 与各计划历史实测 e1RM），不再跨计划反向覆盖其他计划的起步换算。
   */
  var LEGACY_PID = 'p-gzclp-1';
  var BASE_KEYS = ['oneRM', 'bodyWeight', 'heightCm', 'barWeight', 'plates', 'rounding', 'shareProfile'];
  var PLAN_KEYS = ['tmRatio', 'steps', 't3Threshold', 'totalWeeks', 'weeksPerCycle', 'deloadEnabled', 'deloadEvery', 't1FailLimit', 'adaptive', 'autoRotate', 'progression'];
  var W531_PLAN_KEYS = ['tmRatio', 'totalWeeks', 'weeksPerCycle', 'progression'];
  var GENERIC_PLAN_KEYS = ['totalWeeks', 'weeksPerCycle', 'progression'];
  function planKeysFor(prog) {
    if (!prog || prog === 'gzclp') return PLAN_KEYS;
    if (prog === 'w531') return W531_PLAN_KEYS;
    return GENERIC_PLAN_KEYS;
  }
  // 8 周是旧档缺省值，不是新计划的上限。只剔除缺省值，不删除模板显式声明的周期。
  function planDefaults(program) {
    var dp = defaultParams();
    if (program && program.trainingModel) delete dp.totalWeeks;
    return dp;
  }
  // 只有实例声明模型才启用按轮训练。旧实例即使同名、同模板也不迁移。
  // 周序工具只接收 params，运行时投影不写入档案、底座或快照。
  function applyTrainingModel(P, program) {
    if (!program || !program.trainingModel) { delete P.__rounds; return; }
    Object.defineProperty(P, '__rounds', { value: true, enumerable: false, configurable: true });
    if (program.progression === 'w531') P.weeksPerCycle = 4;
  }
  function restForSlot(s, progHint) {
    if (s && s.scheme && s.scheme.rest !== undefined && s.scheme.rest !== null) return Math.max(0, Number(s.scheme.rest) || 0);
    var prog = (s && s.prog) || progHint || 'gzclp';
    var role = slotRole(s);
    if (prog === 'cardio' || role === 'cardio') return 0;
    if (prog === 'fixed') return 105;
    if (prog === 'w531' || prog === 'linear') return 180;
    if (prog === 'dual') return role === 'main' ? 150 : (role === 'assist' ? 105 : 75);
    return ROLE_REST[role] != null ? ROLE_REST[role] : 75;
  }
  var PROGRAM_STATUS = { active: '进行中', paused: '已暂停', ended: '已结束' };
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function pickKeys(o, keys) { var r = {}; keys.forEach(function (k) { if (o && o[k] !== undefined) r[k] = clone(o[k]); }); return r; }
  function firstRecordDate(db, pid) {
    var ds = (db.records || []).filter(function (r) { return recPid(r) === pid && /^\d{4}-\d{2}-\d{2}$/.test(r.date || ''); }).map(function (r) { return r.date; }).sort();
    return ds[0] || '';
  }
  function normalizePrograms(db) {
    if (!Array.isArray(db.programs) || !db.programs.length) {
      // 只有带训练日或历史记录的旧版单计划档案需要补归属。
      if (!db.days.length && !(db.records && db.records.length)) {
        db.programs = [];
        db.activeProgramId = null;
        return;
      }
      db.programs = [{ id: LEGACY_PID, template: 'gzclp-8w', name: 'GZCLP', progression: 'gzclp', status: 'active', startedAt: '', endedAt: '', snap: null }];
      db.activeProgramId = LEGACY_PID;
    }
    if (!db.programs.some(function (p) { return p.id === db.activeProgramId; })) db.activeProgramId = db.programs[0].id;
    db.programs.forEach(function (p) {
      if (p.id === db.activeProgramId) p.snap = null; // 当前计划的训练日就在 db.days 上，暂停、结束也留在这里
      else if (p.status === 'active') p.status = 'paused';   // 不变式：同一时间最多一个进行中
      if (!p.startedAt) p.startedAt = firstRecordDate(db, p.id);
    });
  }
  function recPid(r) { return (r && r.programId) || LEGACY_PID; }
  function activePid(db) { return (db && db.activeProgramId) || (db && db.days && db.days.length ? LEGACY_PID : null); }
  function programById(db, pid) { return (db.programs || []).filter(function (p) { return p.id === pid; })[0] || null; }
  function activeProgram(db) { return programById(db, activePid(db)); }
  /** 当前计划还能不能继续练（主动结束后为 false，需要选下一个计划） */
  function canTrain(db) { var p = activeProgram(db); return p ? p.status === 'active' : !!(db && !db.programs && db.days && db.days.length); }
  /** 暂停当前计划：训练日和记录都留在原地，只是不能再记新的一次。 */
  function pauseProgram(db, pid) {
    var p = programById(db, pid || activePid(db));
    if (!p) throw new Error('找不到这个计划');
    if (p.id !== activePid(db)) throw new Error('只能暂停正在进行的计划');
    if (p.status === 'ended') throw new Error('已结束的计划不能暂停');
    if (p.status === 'paused') return db;
    p.status = 'paused'; p.pausedAt = today();
    return db;
  }
  /** 继续一个暂停的计划。若它不是当前计划，会先暂停正在进行的那套。 */
  function resumeProgram(db, pid) {
    var p = programById(db, pid || activePid(db));
    if (!p) throw new Error('找不到这个计划');
    if (p.status === 'ended') throw new Error('已结束的计划只能查看，不能继续训练');
    if (p.id !== activePid(db)) return switchProgram(db, pid);
    p.status = 'active'; p.pausedAt = '';
    return db;
  }
  /**
   * 计划视图：把任意一个计划投影成引擎认识的形状（底座参数 + 该计划参数、该计划的训练日），
   * replay / build* 原样复用；回放只会读这个计划自己的记录。
   */
  function rootOf(db) { return (db && db.__root) || db; }
  function planView(db, pid) {
    var root = rootOf(db);
    if (!pid || pid === activePid(root)) return root;
    var p = programById(root, pid);
    if (!p || !p.snap) return null;
    db = root;
    var v = Object.assign({}, db);
    Object.defineProperty(v, '__root', { value: root, enumerable: false });   // 视图里仍能找到真正的当前计划
    var prog = p.progression || (p.snap.params && p.snap.params.progression) || 'gzclp';
    var keys = planKeysFor(prog);
    v.params = Object.assign({}, pickKeys(db.params, BASE_KEYS), pickKeys(planDefaults(p), keys), pickKeys(p.snap.params, keys));
    applyTrainingModel(v.params, p);
    v.params.oneRM = Object.assign(defaultParams().oneRM, v.params.oneRM);
    if (prog === 'gzclp') v.params.steps = Object.assign(defaultParams().steps, v.params.steps);
    v.days = clone(p.snap.days); v.daysVersion = p.snap.daysVersion; v.activeProgramId = pid;
    return v;
  }
  function freezeActive(db, status) {
    var p = activeProgram(db); if (!p) return;
    var prog = p.progression || (db.params && db.params.progression) || 'gzclp';
    p.snap = { params: pickKeys(db.params, planKeysFor(prog)), days: clone(db.days), daysVersion: db.daysVersion };
    p.status = status;
    if (status === 'paused') p.pausedAt = today();
  }
  function thaw(db, p) {
    var keep = pickKeys(db.params, BASE_KEYS);
    PLAN_KEYS.forEach(function (k) { delete db.params[k]; });
    var prog = p.progression || (p.snap && p.snap.params && p.snap.params.progression) || 'gzclp';
    var keys = planKeysFor(prog);
    var dp = planDefaults(p);
    db.params = Object.assign({}, pickKeys(dp, BASE_KEYS), keep, pickKeys(dp, keys), pickKeys(p.snap.params, keys));
    applyTrainingModel(db.params, p);
    db.params.oneRM = Object.assign(dp.oneRM, db.params.oneRM);
    if (prog === 'gzclp') db.params.steps = Object.assign(dp.steps, db.params.steps);
    db.days = clone(p.snap.days); db.daysVersion = p.snap.daysVersion;
    p.snap = null; db.activeProgramId = p.id;
  }
  /** 切换到另一个计划（暂停当前，续练目标）。已结束的计划只读，不能切回来练 */
  function switchProgram(db, pid) {
    if (pid === activePid(db)) return db;
    var t = programById(db, pid);
    if (!t) throw new Error('找不到这个计划');
    if (t.status === 'ended') throw new Error('已结束的计划只能查看，不能继续训练');
    var cur = activeProgram(db);
    freezeActive(db, cur && cur.status === 'ended' ? 'ended' : 'paused');
    thaw(db, t); t.status = 'active'; t.pausedAt = '';
    return db;
  }
  /** 主动结束一个计划：记录全部保留、只读；结束当前计划后，需要开始或续练另一个计划才能继续训练 */
  function endProgram(db, pid) {
    var p = programById(db, pid || activePid(db));
    if (!p) throw new Error('找不到这个计划');
    p.status = 'ended'; p.endedAt = today();
    return db;
  }
  /**
   * 开始一个新计划：def = { template, name, progression, params(计划参数), days }
   * 当前计划自动暂停（已结束的保持结束）。
   */
  function startProgram(db, def) {
    if (!def || !Array.isArray(def.days) || !def.days.length || !PROGRESSIONS[def.progression]) throw new Error('计划内容不完整');
    if (def.needsMax || (def.template === '531' && !hasTrainingMax(db))) throw new Error('请先设置四项最大重量，或换一套计划');
    var cur = activeProgram(db);
    if (cur) freezeActive(db, cur.status === 'ended' ? 'ended' : 'paused');
    var id = def.id || ('p-' + uid().slice(1));
    var prog = def.progression;
    var keys = planKeysFor(prog);
    var p = { id: id, template: def.template || '', name: def.name || '新计划', progression: prog, status: 'paused', startedAt: def.startedAt || today(), endedAt: '',
      snap: { params: Object.assign(pickKeys(planDefaults(def), keys), pickKeys(def.params || {}, keys), { progression: prog }), days: clone(def.days), daysVersion: DAYS_VERSION } };
    if (typeof def.trainingModel === 'string' && def.trainingModel) p.trainingModel = def.trainingModel;
    // 版本跟随实例，不按模板名升级：旧训练轮仍按保存时的余力和周期规则回放。
    if (p.trainingModel && def.ruleVersion) p.ruleVersion = def.ruleVersion;
    if (def.preferredFrequency) p.preferredFrequency = def.preferredFrequency;
    db.programs.push(p);
    thaw(db, p); p.status = 'active';
    return p;
  }
  /** 计划列表（含记录统计），当前计划在前 */
  function programList(db) {
    var cnt = {}, last = {};
    (db.records || []).forEach(function (r) { var k = recPid(r); cnt[k] = (cnt[k] || 0) + 1; if (!last[k] || r.date > last[k]) last[k] = r.date; });
    return (db.programs || []).map(function (p) {
      var prog = PROGRESSIONS[p.progression] || PROGRESSIONS.gzclp;
      var pname = p.name === 'GZCLP · 8 周' ? 'GZCLP' : p.name;
      return { id: p.id, name: pname, template: p.template, progression: p.progression, progressionName: prog ? prog.name : p.progression,
        status: p.status, statusText: PROGRAM_STATUS[p.status] || p.status, active: p.id === activePid(db),
        startedAt: p.startedAt, endedAt: p.endedAt || '', pausedAt: p.pausedAt || '', sessions: cnt[p.id] || 0, lastDate: last[p.id] || '' };
    }).sort(function (a, b) { return (b.active - a.active) || ((b.lastDate || b.startedAt) > (a.lastDate || a.startedAt) ? 1 : -1); });
  }
  /** 全部计划的回放（每个计划只读自己的记录），用于终身里程碑、1RM 档案 */
  function replayAll(db) {
    db = rootOf(db);
    return (db.programs || []).map(function (p) { var v = planView(db, p.id); return v ? { program: p, view: v, rp: replay(v) } : null; }).filter(Boolean);
  }
  /** 1RM 档案（共享底座）：手动录入值 + 各计划估算 1RM 的最近值与最佳值 */
  function oneRMProfile(db) {
    db = rootOf(db);
    var out = {};
    LIFT_ORDER.forEach(function (k) { out[k] = { lift: k, name: LIFTS[k], manual: db.params.oneRM[k], e1rm: [], latest: null, best: null }; });
    replayAll(db).forEach(function (x) {
      x.rp.sessions.forEach(function (s) {
        s.items.forEach(function (it) {
          if (!it.lift || !it.e1rm || it.deload || it.judgment === '替换') return;
          out[it.lift] && out[it.lift].e1rm.push({ date: s.rec.date, v: it.e1rm, programId: x.program.id });
        });
      });
    });
    Object.keys(out).forEach(function (k) {
      var o = out[k]; o.e1rm.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      o.latest = o.e1rm.length ? o.e1rm[o.e1rm.length - 1] : null;
      o.e1rm.forEach(function (x) { if (!o.best || x.v > o.best.v) o.best = x; });
    });
    return out;
  }

  // ================= 进阶策略（可插拔） =================
  /**
   * 进阶策略只回答一个问题：「一个动作槽位，这次练成这样，下次该练什么」。
   * 训练日编排、动作轮换、周轮次、回放、统计、徽章、分享都与具体策略无关，只通过下面的接口取数。
   *   id / name / desc
   *   firstStage(tier)                  → 该层级的第一个阶段键
   *   stageDef(tier, stage)             → { sets, reps, add?, hold?, next? }（训练页显示组数与次数）
   *   initState(slot, P)                → 计划开始时的状态 { stage, weight, fail }
   *   freshState(slot, weight)          → 换入新动作时从头进阶的状态
   *   evaluate(slot, state, entry, P, deload) → 本次结果：judgment / nextStage / nextWeight / nextFail / volume / e1rm …
   *   amrapLast(tier)                   → 最后一组是否 AMRAP（训练页最后一个圆点画成实心）
   * 层级 T1/T2/T3 在策略之外统一映射为通用角色：主项 / 变式 / 孤立（roleOf），
   * 换计划时历史数据按「动作名 + 角色」衔接，不依赖某个策略的阶段名。
   */
  var PROGRESSIONS = {};
  var PROG_KEYS = ['id', 'name', 'firstStage', 'stageDef', 'initState', 'freshState', 'evaluate', 'amrapLast'];
  function registerProgression(def) {
    PROG_KEYS.forEach(function (k) { if (!def || def[k] === undefined) throw new Error('进阶策略缺少 ' + k + '：' + (def && def.id)); });
    PROGRESSIONS[def.id] = def;
    return def;
  }
  function progressionOf(db, slot) {
    var id = slot && slot.prog;
    if (!id && db && db.params) id = db.params.progression;
    if (!id && db && db.programs) { var p = activeProgram(db); id = p && p.progression; }
    return PROGRESSIONS[id] || PROGRESSIONS.gzclp;
  }
  /**
   * 每个进阶策略的槽位角色显示名。界面只从这里取，不要在页面里再写一套。
   * 全局通用中文名为：主项 / 辅助 / 孤立 / 有氧；T1/T2/T3 仅作为 gzclp 专属显示徽章。
   */
  var ROLE_NAME = { main: '主项', assist: '辅助', accessory: '孤立', cardio: '有氧' };
  var ROLE_LABELS = {
    gzclp: { main: 'T1', assist: 'T2', accessory: 'T3', cardio: '有氧' },
    w531: { main: '主项', assist: '主项', accessory: '主项', cardio: '有氧' },
    fixed: { main: 'BBB', assist: 'BBB', accessory: 'BBB', cardio: '有氧' },
    phatSpeed: { assist: '速度组' },
    linear: { main: '主项', assist: '辅助', accessory: '孤立', cardio: '有氧' },
    dual: { main: '主项', assist: '辅助', accessory: '孤立', cardio: '有氧' },
    cardio: { main: '有氧', assist: '有氧', accessory: '有氧', cardio: '有氧' }
  };
  function roleOf(v) { return normalizeRole(v); }
  function roleLabel(progId, role) {
    var rk = normalizeRole(role);
    if (rk === 'cardio') return '有氧';
    var table = ROLE_LABELS[progId] || ROLE_NAME;
    return table[rk] || '动作';
  }
  /** 槽位徽章。progHint 是计划进阶，槽位自己的 prog（BBB、有氧）优先。 */
  function slotBadge(s, progHint) {
    if (isPhatSpeed(s)) return roleLabel('phatSpeed', slotRole(s));
    var prog = (s && s.prog) || progHint || 'gzclp';
    return roleLabel(prog, slotRole(s));
  }

  registerProgression({
    id: 'gzclp', name: 'GZCLP', family: 'stage',
    desc: 'T1 做满 3/2/1 次就加重，做不满立刻降阶；T2 完成当前组次加重，3×6 失败才重置；T3 末组达到阈值加重，不足则保持。',
    firstStage: function (role) { return FIRST_STAGE[normalizeRole(role)]; },
    stageDef: gzStageDef,
    initState: function (s, P) {
      var rk = slotRole(s), w = initWeight(s, P);
      return { stage: FIRST_STAGE[rk] || '3×15+', weight: w, fail: 0, last3x10: 0 };
    },
    freshState: function (s, weight) {
      var rk = slotRole(s);
      return { stage: FIRST_STAGE[rk] || '3×15+', weight: weight, fail: 0, last3x10: 0 };
    },
    evaluate: gzEvaluate,
    amrapLast: function (role) { return normalizeRole(role) !== 'assist'; }
  });
  // 兼容旧调用：GZ.evaluate / 内部 stageDef 仍指向 GZCLP
  var evaluate = gzEvaluate, stageDef = gzStageDef;

  // ---------- 计划库：双重进阶 / 线性 / 5/3/1（已确认的应用规则） ----------
  // 向上取整到档位，只用于 5/3/1 各组工作重量。
  function ceilTo(x, inc) {
    inc = inc || 2.5;
    if (!(inc > 0)) return fix(x);
    return fix(Math.ceil(x / inc - 1e-9) * inc);
  }
  // 训练最大重量本身向下对齐。Wendler 要求宁轻勿重，不能先把 TM 抬到上一档再对各组上取整。
  function floorTo(x, inc) {
    inc = inc || 2.5;
    if (!(inc > 0)) return fix(x);
    return fix(Math.floor(x / inc + 1e-9) * inc);
  }
  function waveWeek(week) { return ((Math.max(1, week) - 1) % 4) + 1; }
  function waveTop(tm, wk, inc) {
    var pct = { 1: 0.85, 2: 0.9, 3: 0.95, 4: 0.6 }[wk] || 0.85;
    return ceilTo(tm * pct, inc || 2.5);
  }
  var WAVE = {
    1: [[0.65, 5, false], [0.75, 5, false], [0.85, 5, true]],
    2: [[0.70, 3, false], [0.80, 3, false], [0.90, 3, true]],
    3: [[0.75, 5, false], [0.85, 3, false], [0.95, 1, true]],
    4: [[0.40, 5, false], [0.50, 5, false], [0.60, 5, false]]
  };
  function resultBase(s, st, w) {
    return {
      slotId: s.id, role: slotRole(s), badge: slotBadge(s), name: s.name, equip: s.equip, lift: s.lift,
      stage: st.stage, sets: 0, reps: 0, weight: w, planned: st.weight, manual: false, fail: st.fail || 0,
      input: null, judgment: '', nextStage: st.stage, nextWeight: st.weight, nextFail: st.fail || 0, nextCycleMiss: st.cycleMiss || 0,
      volume: 0, e1rm: null, delta: 0, deload: false, autoWeight: st.weight, loads: null, inputMode: ''
    };
  }
  // 只有标记过的新实例使用训练助手。经典周期的百分比、降阶和进阶仍由原策略独立决定。
  function assistedLoad(db, s) {
    var p = activeProgram(db);
    if (p && p.trainingModel && p.ruleVersion && p.progression === 'w531') return !s || s.prog === 'dual';
    return !!(p && p.trainingModel && (p.progression === 'dual' || p.progression === 'linear') &&
      (!s || s.prog === 'dual' || s.prog === 'linear'));
  }
  // null 表示当前计划不提供这项选择。计划模式和训练时模式分开存，切换时不改任何槽位或旧记录。
  function fixedDumbbellMode(db) {
    var p = activeProgram(db), hasDB = false;
    if (!assistedLoad(db) || p.status !== 'active' || p.progression !== 'dual' || db !== rootOf(db)) return null;
    var supported = db.days.every(function (d) {
      return d.slots.every(function (s) {
        if (s.prog !== 'dual' || !s.scheme) return false;
        var current = latestChange(s, 1, Infinity) || s;
        var eq = equipOf(current.name, current.equip);
        if (eq === '哑铃') hasDB = true;
        return eq === '哑铃' || eq === '自重';
      });
    });
    if (!supported || !hasDB) return null;
    return typeof p.fixedDumbbells === 'boolean' ? p.fixedDumbbells : usesFixedDumbbells(db.days);
  }
  function setFixedDumbbells(db, fixed) {
    if (typeof fixed !== 'boolean' || fixedDumbbellMode(db) === null) return false;
    activeProgram(db).fixedDumbbells = fixed;
    return true;
  }
  function loadSlot(db, s, record) {
    if (!assistedLoad(db, s) || s.prog !== 'dual' || !s.scheme) return s;
    // 未存模式的历史记录按创建时的原始处方回放，而非今天选择的模式。
    var fixed = record && record.fixedDumbbells;
    if (typeof fixed !== 'boolean' || fixed === !!s.scheme.fixedDumbbells) return s;
    if (s.equip !== '自重' && s.equip !== '哑铃') return s;
    var step = fixed || s.equip === '自重' ? 0 : (s.scheme.step || incOf(s, db.params));
    return Object.assign({}, s, { scheme: Object.assign({}, s.scheme, { fixedDumbbells: fixed, step: step }) });
  }
  function lastEffort(s, e) {
    if (!e || e.skip || e.ex || !logged(s, e) || ['easy', 'steady', 'hard'].indexOf(e.effort) < 0) return null;
    if (Array.isArray(e.groups) && e.groups.length < s.scheme.sets) return null;
    return e.effort;
  }
  function prescribedLoad(s, week, P) {
    var sc = s.scheme || {};
    if (sc.nativeLoad) return true;
    if (!sc.gbr || s.equip === '自重') return false;
    var c = cycleOf(week, P);
    return c.wc <= 2 || c.wc === c.N;
  }
  function applyEffort(db, s, e, r, week) {
    if (!assistedLoad(db, s) || !s.scheme || r.judgment === '跳过') return;
    var effort = lastEffort(s, e);
    if (!effort) return;
    r.effort = effort;
    // 同处方的跨日联动与余力调重是两件事。专属处方只记录余力，不重判计划结果。
    if (prescribedLoad(s, week, db.params)) return;
    // 不用主观感受覆盖未达标、减轻或减载。完成但吃力不算失败，也不催促加重。
    if (r.judgment !== '加重' && r.judgment !== '建议负重') return;
    if (effort === 'hard') {
      r.judgment = '保持'; r.nextWeight = r.weight;
      r.adaptNote = '末组吃力，下次先保持，做稳再增加负荷。';
    } else if (effort === 'easy' && r.judgment === '加重') {
      var one = nudgeWeight(s.name, s.equip, r.weight, 1, incOf(s, db.params));
      r.nextWeight = Math.min(one, r.nextWeight);
      r.adaptNote = '末组轻松，下次最多增加一档。';
    } else return;
    delete r.boost;
    r.delta = fix(r.nextWeight - r.weight);
  }
  function dualNextWeight(s, w, step, dir) {
    // 器械首档可能不是步幅的整数倍（如 2.5 起、每档 5）。按实际配重走一档，不再二次取整。
    if (s.scheme && s.scheme.relativeStep && equipOf(s.name, s.equip) === '器械') {
      return nudgeWeight(s.name, s.equip, w, dir, step) || w;
    }
    var next = advanceWeight(s.name, s.equip, w, dir * step, step);
    return dir > 0 ? next : Math.min(w, Math.max(step, next));
  }
  // GBR：百分比基于同一处方的工作重量，不是 1RM；首周期没有历史时用模板估重。
  function gbrWeight(s, target, wc, P) {
    if (!(target > 0)) return target;
    var raw = target * (wc === 1 ? 0.85 : wc === 2 ? 0.95 : 1);
    var inc = incOf(s, P);
    var aligned = s.equip === '哑铃' ? dumbbellSnap(raw, dumbbellFineInc(s.name, s.equip, inc), 'round') : alignTo(raw, inc);
    return Math.max(lightest(P, s.equip), aligned);
  }
  function gbrProgress(s, st, r, week, P) {
    var c = cycleOf(week, P), wc = c.wc;
    var target = st.blockTarget || (week === 1 && s.scheme.blockTarget) || st.weight;
    var hit = r.loads && r.loads.every(function (ld) { return ld.value >= s.scheme.repMin; });
    var best = st.blockBest || 0;
    if (wc <= 2) {
      delete r.adaptNote;
      // 手动改过试练重量时，以实际完成重量反推，不跳回原估重；未达下限不强推。
      if (r.weight !== gbrWeight(s, target, wc, P)) target = gbrWeight(s, r.weight / (wc === 1 ? 0.85 : 0.95), 3, P);
      if (hit) {
        r.nextWeight = gbrWeight(s, target, wc + 1, P);
        r.judgment = r.nextWeight > r.weight ? '加重' : '保持';
        r.adaptNote = wc === 1 ? '下次按基准重量的 95% 练习。' : '下次进入工作组阶段。';
      } else target = Math.min(r.weight, r.nextWeight);
    } else if (hit) {
      best = Math.max(best, r.weight);
    }
    if (wc === c.N) {
      target = hit ? best : Math.min(best || r.weight, r.nextWeight);
      best = 0;
      r.nextWeight = gbrWeight(s, target, 1, P);
      r.judgment = hit ? '完成' : '未完成';
      r.adaptNote = '下个周期从基准重量的 85% 重新起步。';
    }
    r.blockTarget = target;
    r.blockBest = best;
    r.delta = fix(r.nextWeight - r.weight);
  }
  function dualEvaluate(s, st, e) {
    var sc = s.scheme || { sets: 3, repMin: 8, repMax: 12, step: 2.5 };
    var isBW = equipOf(s.name, s.equip) === '自重';
    var rawStep = (isBW || sc.step === 0) ? 0 : (sc.step || 2.5);
    var step = rawStep > 0 ? atLeastPair(s.name, rawStep) : 0, planned = st.weight, mw = manualW(e), w = mw !== null ? mw : planned;
    var r = resultBase(s, st, w);
    r.manual = mw !== null; r.sets = sc.sets; r.reps = sc.repMax; r.inputMode = 'sets'; r.autoWeight = planned;
    r.nextStage = sc.repMin + '–' + sc.repMax;
    var nums = [], i;
    for (i = 0; i < sc.sets; i++) {
      var raw = e && e.sets ? e.sets[i] : null;
      var n = raw === null || raw === undefined || raw === '' ? null : Number(raw);
      nums.push(n);
      r.loads = r.loads || [];
      r.loads.push({ reps: sc.repMin + '–' + sc.repMax, weight: w, amrap: false, value: n });
    }
    if (e && e.skip) { r.judgment = '跳过'; r.workReps = 0; r.nextWeight = planned; return r; }
    if (nums.some(function (n) { return n === null || isNaN(n); })) { r.judgment = '跳过'; r.workReps = 0; r.nextWeight = planned; return r; }
    r.input = nums.join('/');
    r.workReps = nums.reduce(function (a, n) { return a + n; }, 0);
    // 首组试重之后可能切档。容量按每一组实做重量计算，进阶仍只走原处方。
    var calibrated = s.trialKind && !e.ex && Array.isArray(e.groups) && e.groups.length >= sc.sets;
    r.volume = calibrated ? fix(r.loads.reduce(function (sum, load, index) {
      var group = e.groups[index];
      if (group && Number(group.weight) > 0) load.weight = Number(group.weight);
      return sum + load.weight * load.value;
    }, 0)) : fix(w * r.workReps);
    if (!isBW) {
      if (e && Array.isArray(e.groups) && e.groups.length >= sc.sets) {
        r.e1rm = bestSetE1RM(e.groups.slice(0, sc.sets).map(function (g) {
          return { weight: (g && Number(g.weight) > 0) ? Number(g.weight) : w, reps: g ? g.reps : 0 };
        }));
      } else {
        r.e1rm = bestSetE1RM(nums.map(function (n) { return { weight: w, reps: n }; }));
      }
    }
    if (nums.every(function (n) { return n >= sc.repMax; })) {
      var bwDual = isBW && !(w > 0) && !sc.fixedDumbbells && !sc.repsOnly;
      if (bwDual) { r.judgment = '建议负重'; r.nextWeight = w; r.nextFail = 0; }
      else if (!(step > 0)) { r.judgment = '保持'; r.nextWeight = w; r.nextFail = 0; }
      else { r.judgment = '加重'; r.nextWeight = dualNextWeight(s, w, step, 1); r.nextFail = 0; }
    } else if (nums.some(function (n) { return n <= sc.repMin - (sc.strictMin ? 1 : 2); })) {
      if ((isBW && !(w > 0)) || !(step > 0)) {
        r.judgment = '未完成'; r.nextWeight = w; r.nextFail = 0;
      } else {
        r.nextWeight = dualNextWeight(s, w, step, -1);
        r.judgment = r.nextWeight < w ? '减轻' : '保持'; r.nextFail = 0;
      }
    } else {
      r.judgment = '保持'; r.nextWeight = w; r.nextFail = 0;
    }
    // 新样板的下次建议只展示自动变化，不把本次手动修正算成加重。
    r.delta = fix(r.nextWeight - (sc.fixedDumbbells || sc.relativeStep ? w : planned));
    return calibrated ? applyLoadFactor(r) : finishGroupWork(r, e);
  }
  function linearEvaluate(s, st, e, P, deload) {
    var sc = s.scheme || { sets: 5, reps: 5, step: 2.5 };
    var step = atLeastPair(s.name, sc.step || 2.5), inc = atLeastPair(s.name, sc.inc || 2.5), planned = st.weight, mw = manualW(e), w = mw !== null ? mw : planned;
    var isAmrap = sc.amrap !== false;
    var failLimit = sc.failLimit > 0 ? sc.failLimit : 3;
    var deloadRatio = sc.deloadRatio > 0 && sc.deloadRatio < 1 ? sc.deloadRatio : 0.9;
    var doubleAt = sc.doubleAt > 0 ? sc.doubleAt : 0;
    var r = resultBase(s, st, w);
    r.manual = mw !== null; r.sets = sc.sets; r.reps = sc.reps; r.inputMode = 'linear'; r.autoWeight = planned;
    r.nextStage = sc.sets + '×' + sc.reps + (isAmrap ? '+' : '');
    var amrap = e && e.v !== null && e.v !== undefined && e.v !== '' ? Number(e.v) : null;
    if (e && e.skip || amrap === null || isNaN(amrap)) { r.judgment = '跳过'; r.workReps = 0; r.nextWeight = planned; return r; }
    r.input = amrap;
    var straight = Math.max(0, sc.sets - 1);
    var groups = e && Array.isArray(e.groups) && e.groups.length >= sc.sets ? e.groups : null;
    r.workReps = groups ? groups.slice(0, sc.sets).reduce(function (a, g) { return a + (Number(g && g.reps) || 0); }, 0) : (straight * sc.reps + amrap);
    r.volume = fix(w * r.workReps);
    if (equipOf(s.name, s.equip) !== '自重') {
      if (groups) {
        r.e1rm = bestSetE1RM(groups.slice(0, sc.sets).map(function (g) {
          return { weight: (g && Number(g.weight) > 0) ? Number(g.weight) : w, reps: g ? g.reps : 0 };
        }));
      } else if (w > 0 && amrap > 0) {
        r.e1rm = estimateE1RM(w, amrap);
      }
    }
    var groupMiss = groups && groups.slice(0, sc.sets).some(function (g) { return (Number(g && g.reps) || 0) < sc.reps; });
    var ok = !e.miss && !groupMiss && amrap >= sc.reps;
    if (sc.weekly && deload) {
      r.judgment = '保持';
    } else if (ok && sc.weekly && !st.weekEnd) {
      r.judgment = '保持'; r.nextWeight = w; r.nextFail = 0;
      r.nextWeekWeight = advanceWeight(s.name, s.equip, w, step, inc);
      r.adaptNote = '本周保持，每练满 3 次再按达标情况加重。';
    } else if (ok) {
      var jump = (isAmrap && doubleAt && amrap >= doubleAt) ? fix(step * 2) : step;
      r.judgment = '加重'; r.nextWeight = advanceWeight(s.name, s.equip, w, jump, inc); r.nextFail = 0;
      if (jump > step) { r.boost = true; r.adaptNote = '末组 ≥ ' + doubleAt + ' 次，双倍加重 +' + fmtW(jump) + ' kg'; }
    } else if (sc.finalSetReset && (amrap >= sc.reps || (sc.chinUp && !w))) {
      // Phrak：前组没做满不加重，只有末组没做满才回退；空手引体没有可卸的外加重量。
      r.judgment = '未完成'; r.nextWeight = w; r.nextFail = 0;
    } else {
      var fails = (st.fail || 0) + 1;
      if (fails >= failLimit) {
        var eq = equipOf(s.name, s.equip);
        var cut = eq === '哑铃' ? dumbbellSnap(w * deloadRatio, dumbbellFineInc(s.name, s.equip, inc), 'round') : alignTo(w * deloadRatio, inc);
        var minW = eq === '杠铃' ? (PAIRED_BAR[s.name] ? 10 : lightest(P || {}, eq)) : (eq === '哑铃' ? dumbbellFineInc(s.name, s.equip, inc) : inc);
        r.judgment = '减载'; r.nextWeight = Math.min(w, Math.max(minW, cut)); r.nextFail = 0;
      }
      else { r.judgment = '保持'; r.nextWeight = w; r.nextFail = fails; }
    }
    r.delta = fix(r.nextWeight - planned);
    return finishGroupWork(r, e);
  }
  function waveEvaluate(s, st, e, P, deload, week) {
    var sc = s.scheme || { step: 2.5, inc: 2.5 };
    var wk = waveWeek(week || 1), rows = WAVE[wk], tm0 = st.weight, inc = sc.inc || 2.5, step = sc.step || 2.5;
    var r = resultBase(s, st, tm0);
    r.inputMode = 'wave'; r.sets = rows.length; r.autoWeight = tm0; r.tm = tm0; r.stage = '第' + wk + '周';
    r.waveDeload = wk === 4;
    r.loads = rows.map(function (row) {
      return { pct: row[0], reps: row[1], weight: ceilTo(tm0 * row[0], inc), amrap: row[2] && wk !== 4 };
    });
    var top = r.loads[r.loads.length - 1];
    r.weight = top.weight; r.reps = top.reps;
    var amrap = e && e.v !== null && e.v !== undefined && e.v !== '' ? Number(e.v) : null;
    if (e && e.skip || amrap === null || isNaN(amrap)) { r.judgment = '跳过'; r.workReps = 0; r.nextWeight = tm0; r.nextStage = '第' + wk + '周'; r.barNext = waveTop(tm0, wk, inc); return r; }
    r.input = amrap;
    // 完整逐组记录按实记重量和次数重算；新处方的漏组也不能靠末组超额抵消。
    var actual = Array.isArray(e.groups) && e.groups.length && (sc.checkSets || e.groups.length >= rows.length) ? e.groups : null;
    var missed = !!e.miss || amrap < top.reps;
    r.workReps = 0;
    r.loads.forEach(function (ld, i) {
      var reps = actual ? Number(actual[i] && actual[i].reps) || 0 : (i === rows.length - 1 ? amrap : ld.reps);
      if (reps < ld.reps) missed = true;
      r.workReps += reps;
      var weight = actual && actual[i] && Number(actual[i].weight) > 0 ? Number(actual[i].weight) : ld.weight;
      r.volume += weight * reps;
    });
    r.volume = fix(r.volume);
    if (tm0 > 0 && wk !== 4 && equipOf(s.name, s.equip) !== '自重') {
      if (e && Array.isArray(e.groups) && e.groups.length) {
        r.e1rm = bestSetE1RM(e.groups.slice(0, r.loads.length).map(function (g, idx) {
          var ld = r.loads[idx];
          return { weight: (g && Number(g.weight) > 0) ? Number(g.weight) : (ld ? ld.weight : top.weight), reps: g ? g.reps : 0 };
        }));
      } else if (amrap > 0) {
        r.e1rm = estimateE1RM(top.weight, amrap);
      }
    }
    var need = top.reps;
    var cycleMiss = missed ? 1 : (st.cycleMiss || 0);
    if (wk < 4) {
      r.judgment = missed ? '未完成' : (amrap > need ? '纪录' : '完成');
      r.nextWeight = tm0; r.nextFail = st.fail || 0; r.nextCycleMiss = cycleMiss; r.nextStage = '第' + waveWeek(week + 1) + '周';
      r.barNext = waveTop(tm0, waveWeek(week + 1), inc);
    } else {
      var streak = (st.fail || 0) + (cycleMiss ? 1 : 0);
      if (!cycleMiss && st.incompleteWave) { r.judgment = '保持'; r.nextWeight = tm0; }
      else if (!cycleMiss) { r.judgment = '加重'; r.nextWeight = alignTo(tm0 + step, inc); r.nextFail = 0; }
      else if (streak >= 2) { r.judgment = '重置'; r.nextWeight = Math.max(inc, floorTo(tm0 * 0.9, inc)); r.nextFail = 0; }
      else { r.judgment = '保持'; r.nextWeight = tm0; r.nextFail = streak; }
      r.nextCycleMiss = 0; r.nextStage = '第1周';
      r.barNext = waveTop(r.nextWeight, 1, inc);
    }
    r.delta = fix(r.nextWeight - tm0);
    return applyLoadFactor(r);
  }
  function isPhatSpeed(s) {
    return !!(s && s.prog === 'fixed' && s.scheme && s.scheme.phatSpeed);
  }
  function phatSpeedWeight(s, powerWeight) {
    var sc = s.scheme, raw = powerWeight * sc.pct;
    var w = s.equip === '哑铃' ? dumbbellSnap(raw, sc.inc, 'round') : alignTo(raw, sc.inc);
    return Math.max(sc.minWeight, w);
  }
  function fixedEvaluate(s, st, e, P, deload, week) {
    var sc = s.scheme || { sets: 5, reps: 10 };
    var sets = sc.sets, half = sc.halfOnDeload && waveWeek(week || 1) === 4;
    if (half) sets = Math.ceil(sc.sets / 2);
    var mw = manualW(e), w = mw !== null ? mw : st.weight, r = resultBase(s, st, w);
    r.manual = mw !== null; r.inputMode = 'fixed'; r.sets = sets; r.reps = sc.reps; r.autoWeight = st.weight; r.nextWeight = st.weight; r.nextStage = sets + '×' + sc.reps;
    if (!logged(s, e)) { r.judgment = '跳过'; r.workReps = 0; return r; }
    var done = e.v !== '未完成';
    if (isPhatSpeed(s)) {
      // 速度组按每组实记的次数和重量计容量；本次临时调轻不改变力量日或下次速度组。
      var groups = Array.isArray(e.groups) && e.groups.length >= sets ? e.groups.slice(0, sets) : null;
      if (groups) {
        var last = groups[sets - 1];
        if (!r.manual && last && Number(last.weight) > 0) {
          r.weight = Number(last.weight);
          r.manual = r.weight !== r.planned;
        }
        r.workReps = 0;
        groups.forEach(function (g) {
          var reps = Math.max(0, Number(g && g.reps) || 0);
          var weight = g && g.weight != null && g.weight !== '' && Number(g.weight) >= 0 ? Number(g.weight) : w;
          if (reps < sc.reps) done = false;
          r.workReps += reps;
          r.volume += reps * weight;
        });
        r.volume = fix(r.volume);
      } else {
        r.workReps = done ? sets * sc.reps : Math.max(0, Number(e.reps) || 0);
        r.volume = fix(w * r.workReps);
      }
      r.input = r.judgment = done ? '完成' : '未完成';
      if (!done) r.actualReps = r.workReps;
      if (st.adjusted) r.nextWeight = st.baseWeight;
      return applyLoadFactor(r);
    }
    var fGroups = e && Array.isArray(e.groups) && e.groups.length >= sets ? e.groups.slice(0, sets) : null;
    var fGroupMiss = fGroups && fGroups.some(function (g) { return (Number(g && g.reps) || 0) < sc.reps; });
    if (!done || fGroupMiss) {
      var known = e.reps !== undefined && e.reps !== null && e.reps !== '';
      var actual = fGroups
        ? fGroups.reduce(function (sum, g) { return sum + (Number(g && g.reps) || 0); }, 0)
        : (known ? Number(e.reps) : null);
      r.input = '未完成'; r.judgment = '未完成'; r.workReps = actual; r.actualReps = actual; r.repsKnown = actual != null;
      r.volume = actual == null ? 0 : fix(w * actual);
      return finishGroupWork(r, e);
    }
    var fReps = fGroups ? fGroups.reduce(function (sum, g) { return sum + (Number(g && g.reps) || 0); }, 0) : (sets * sc.reps);
    r.input = '完成'; r.judgment = '完成'; r.workReps = fReps; r.volume = fix(w * r.workReps);
    return finishGroupWork(r, e);
  }
  function cardioMinutes(s, st) {
    var m = st && st.stage ? parseInt(st.stage, 10) : NaN;
    if (isNaN(m) || m <= 0) m = (s && s.scheme && Number(s.scheme.minutes)) || 20;
    return Math.max(1, Math.round(m));
  }
  function cardioEvaluate(s, st, e) {
    var planned = cardioMinutes(s, st), r = resultBase(s, st, 0);
    r.inputMode = 'cardio'; r.sets = 1; r.reps = planned; r.autoWeight = 0;
    r.stage = planned + ' 分钟'; r.nextStage = r.stage; r.nextWeight = 0; r.weight = 0;
    if (e && e.skip) { r.judgment = '跳过'; return r; }
    var mins = e && e.v !== null && e.v !== undefined && e.v !== '' ? Number(e.v) : null;
    if (mins === null || isNaN(mins)) { r.judgment = '跳过'; return r; }
    mins = Math.max(0, Math.round(mins));
    r.input = mins; r.minutes = mins;
    r.judgment = mins >= planned ? '完成' : '未完成';
    return r;
  }
  function progShell(id, name, desc, evaluateFn, first) {
    return registerProgression({
      id: id, name: name, desc: desc,
      firstStage: function () { return first; },
      stageDef: function () { return { sets: 1, reps: 1, add: 1, hold: 1, next: null }; },
      initState: function (s) {
        var sc = s.scheme || {};
        var stage = id === 'dual' ? (sc.repMin + '–' + sc.repMax) : id === 'w531' ? '第1周' : (sc.sets || 1) + '×' + (sc.reps || 5) + (id === 'linear' && sc.amrap !== false ? '+' : '');
        return { stage: stage, weight: s.init && s.init.type === 'fixed' ? Number(s.init.value) || 0 : 0, fail: 0, cycleMiss: 0 };
      },
      freshState: function (s, weight) {
        var st = PROGRESSIONS[id].initState(s);
        st.weight = weight;
        return st;
      },
      evaluate: evaluateFn,
      amrapLast: function (tier, slot) { return id === 'w531' || (id === 'linear' && !(slot && slot.scheme && slot.scheme.amrap === false)); }
    });
  }
  registerProgression({
    id: 'cardio', name: '有氧', desc: '记实际分钟。达到计划分钟算完成，下次分钟不变，不记重量、不计容量。',
    firstStage: function (s) { return cardioMinutes(s, null) + ' 分钟'; },
    stageDef: function (tier, stage) { var m = parseInt(stage, 10); if (isNaN(m) || m <= 0) m = 20; return { sets: 1, reps: m, add: m, hold: 0, next: null }; },
    initState: function (s) { return { stage: cardioMinutes(s, null) + ' 分钟', weight: 0, fail: 0, cycleMiss: 0 }; },
    freshState: function (s) { return { stage: cardioMinutes(s, null) + ' 分钟', weight: 0, fail: 0, cycleMiss: 0 }; },
    evaluate: cardioEvaluate,
    amrapLast: function () { return false; }
  });
  progShell('dual', '双重进阶', '先增加次数。重量可调时，全部组达到上限后加重，任一组比下限少 2 次或更多则减轻。固定哑铃维持重量。', dualEvaluate, '8–12');
  progShell('linear', '线性加重', '完成规定次数就加重。连续 3 次完不成，工作重量减 10%。', linearEvaluate, '5+');
  progShell('w531', '5/3/1', '按训练最大重量的四周百分比训练。规定组都完成才提高 TM；连续两轮没完成则 TM × 0.9。', waveEvaluate, '第1周');
  progShell('fixed', '固定组次', '重量由关联主项算出，本组不自动加重。', fixedEvaluate, '5×10');

  // ---------- 回放 ----------
  function sortRecords(recs) {
    return recs.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }
  function dayById(db, id) { for (var i = 0; i < db.days.length; i++) if (db.days[i].id === id) return db.days[i]; return null; }
  function initialStates(db) {
    var st = {};
    db.days.forEach(function (d) {
      d.slots.forEach(function (s) { st[s.id] = progressionOf(db, s).initState(s, db.params); });
    });
    return st;
  }
  // ================= 周期动作轮换（每 N 周一轮，自动编排 T2/T3） =================
  /**
   * 科学依据（已在说明页列出出处）：
   *  1. T1 四大项永不轮换——力量具有高度专项性（SAID 原则），主项需要持续重复才能进步。
   *  2. T2/T3 以「中周期」为单位系统性轮换：Kassiano 等 2022 年系统综述（JSCR 36:1753）指出，有计划的动作变化
   *     有利于肌肉各区域均衡增长与最大力量，而随意、过于频繁的轮换反而有害；Fonseca 2014（JSCR 28:3085）
   *     显示轮换动作组股四头肌四个头都增长、且深蹲 1RM 提升最大。所以：一轮内固定，换轮才换，不做每次随机。
   *  3. 同一位置只在「同一动作模式 / 同一目标肌群」的候选池里轮换。T1 与 T2 交错配对：同一天不叠同模式的主项和变式，胸、背、股四头、后链、肩每周至少 2 次。
   *  4. 每个位置按候选池的顺序轮换：第二轮用下一个，第三轮再下一个，用完回到第一个。
   *     不与该位置上一轮重复；同一轮内每个动作只出现一次。不按「全局最久没用」来抢别的位置刚练过的动作。
   *  5. 候选池优先纳入「拉长位」动作（坐姿腿弯举 Maeo 2021、过头臂屈伸 Maeo 2023），其增肌效果有直接 MRI 证据。
   */
  var ROTATION = {
    A1_2: { role: '髋铰链变式', why: '深蹲日交错配髋铰链变式，避免同日下肢局部力竭，保证后链每周 2 次频率', pool: ['罗马尼亚硬拉', '赤字硬拉', '杠铃早安式', '臀推', '山羊挺身'] },
    A1_3: { role: '垂直拉', why: '高位下拉是复合动作，补足垂直拉训练量，不进孤立组', pool: ['高位下拉', '对握高位下拉', '反握高位下拉'] },
    A1_4: { role: '股四头', why: '单关节伸膝，补足股四头肌孤立刺激', pool: ['坐姿腿屈伸', '单腿腿屈伸'] },
    A1_5: { role: '三角肌中束', why: '放腿日不占上肢体力；哑铃与绳索交替，绳索在底部仍保持张力', pool: ['哑铃侧平举', '绳索侧平举'] },
    B1_2: { role: '水平推变式', why: '实力推日交错配卧推变式，保证胸部每周 2 次频率，重点补强上胸与活动范围', pool: ['上斜哑铃卧推', '哑铃卧推', '上斜卧推', '窄距卧推', '暂停卧推', '负重双杠臂屈伸'] },
    B1_3: { role: '垂直拉', why: '引体向上是复合动作，作为垂直拉的变式放在 T2', pool: ['引体向上', '反握引体向上', '负重引体向上'] },
    B1_4: { role: '胸大肌孤立', why: '单关节水平内收，在不增加三头负担的前提下补足胸部增肌容量', pool: ['绳索夹胸'] },
    B1_5: { role: '后束 / 肩袖', why: '平衡大量推类动作，维护肩关节', pool: ['面拉', '反向飞鸟'] },
    A2_2: { role: '垂直推变式', why: '卧推日交错配推肩变式，错开同模式疲劳，保证肩部每周 2 次复合刺激', pool: ['坐姿哑铃推肩', '阿诺德推举', '杠铃推举'] },
    A2_3: { role: '水平拉', why: '卧推日补一条背部复合拉，与 B2 的单臂哑铃划船错开', pool: ['坐姿划船', '杠铃划船', 'T杠划船'] },
    A2_4: { role: '肱三头', why: '过头位拉长三头长头，增肌优于下压（Maeo 2023）', pool: ['绳索三头屈伸', '过头绳索臂屈伸', '绳索下压', '仰卧臂屈伸'] },
    A2_5: { role: '肱二头', why: '改变握法与肩位：锤式练肱桡肌，上斜位拉长二头长头', pool: ['杠铃弯举', 'EZ杆弯举', '锤式弯举', '上斜哑铃弯举'] },
    B2_2: { role: '深蹲变式', why: '硬拉日交错配深蹲变式，错开下背疲劳，保证股四头每周 2 次频率', pool: ['前蹲', '腿举', '哈克深蹲', '箱式深蹲', '泽奇深蹲', '保加利亚分腿蹲'] },
    B2_3: { role: '水平拉', why: '硬拉后用单侧支撑划船减轻下背压力，兼顾背部厚度与核心抗旋转', pool: ['单臂哑铃划船', '潘德雷划船', '俯身划船', 'T杠划船'] },
    B2_4: { role: '腘绳肌', why: '屈膝孤立；坐姿（拉长位）增肌更优（Maeo 2021）', pool: ['坐姿腿弯举', '俯卧腿弯举'] },
    B2_5: { role: '肱二头', why: '与 A2 的二头动作错开，提供不同角度的肘屈刺激', pool: ['哑铃弯举', '上斜哑铃弯举', '锤式弯举', 'EZ杆弯举'] }
  };
  var ROTATION_PRINCIPLES = [
    { t: 'T1、T2、T3 分层', d: 'T1 只放深蹲、卧推、硬拉、实力推。T2 放这些动作的变式，以及引体、下拉、划船这类复合动作。T3 只放单关节孤立，例如弯举、侧平举、面拉、腿弯举。' },
    { t: 'T1 四大项不轮换', d: '力量具有专项性（SAID 原则），深蹲、卧推、硬拉、实力推需要持续重复练习才能进步。' },
    { t: 'T2/T3 每轮换一次，一轮内固定', d: '系统综述显示：有计划的动作变化有利于肌肉均衡增长和最大力量，随意、过于频繁地换动作反而有害（Kassiano 等 2022，JSCR）。轮换动作组股四头肌四个头都增长、深蹲 1RM 提升最大（Fonseca 2014，JSCR）。' },
    { t: '同一位置只在同一动作模式内轮换', d: '每个位置都有固定的角色（如深蹲变式、垂直拉、腘绳肌），保证每周推、拉、蹲、髋铰链的比例不变。' },
    { t: '按顺序轮换，第二轮、第三轮照同一分层', d: '每个位置的候选就是它的轮换顺序：第二轮用下一个，第三轮再下一个，用完回到第一个。不和上一轮相同，也不和本轮其他位置重复。T2 始终是复合变式，T3 始终是孤立。' },
    { t: '优先纳入拉长位动作', d: '坐姿腿弯举比俯卧腿弯举、过头臂屈伸比下压有更多肌肉增长（Maeo 2021 MSSE；Maeo 2023 EJSS，MRI 测量）。' },
    { t: '新动作重新进阶', d: 'T2 从 3×10、T3 从 3×15+ 开始；起始重量取「按当前估算 1RM 推算」与「该动作上次重量 × 90%」中较大者。' }
  ];
  function rotationOn() { return false; }
  /** 某个位置的候选池：预设池 + 同角色、同部位的自定义动作 */
  function rotationPool(db, s) {
    var def = ROTATION[s.id], pool = def ? def.pool.slice() : [];
    var rk = slotRole(s);
    var first = libFindIn(db, pool[0] || s.name), part = first ? first.part : '';
    if (!def && part) libAll(db).forEach(function (x) { if (x.role === rk && x.part === part && pool.indexOf(x.name) < 0) pool.push(x.name); });
    ((db && db.customLib) || []).forEach(function (x) {
      if (!part || x.part !== part || pool.indexOf(x.name) >= 0) return;
      if (!x.role || x.role === rk) pool.push(x.name);
    });
    return pool.filter(function (n) { return !!libFindIn(db, n); });
  }
  // 槽位编排顺序：先辅助后孤立（辅助候选少、约束多，先排），同角色按训练日顺序
  function rotationSlots(db) {
    var out = [];
    ['assist', 'accessory'].forEach(function (rk) { db.days.forEach(function (d) { d.slots.forEach(function (s) { if (slotRole(s) === rk) out.push(s); }); }); });
    return out;
  }
  function latestChange(s, from, to) {
    var ch = null;
    (s.changes || []).forEach(function (c) { if (c.fromWeek >= from && c.fromWeek <= to && (!ch || c.fromWeek >= ch.fromWeek)) ch = c; });
    return ch;
  }
  /**
   * 推演 1..upto 轮每个位置的动作。
   * planned[k][id]：第 k 轮开始时系统自动安排的动作；actual[k][id]：考虑用户本轮手动更换后的实际动作。
   * 纯函数（只看动作配置，不看训练记录），所以未来任意一轮都能提前预览。
   */
  function planCycles(db, upto) {
    var P = db.params, N = cycleLen(P), slots = rotationSlots(db), planned = [null], actual = [null];
    for (var k = 1; k <= upto; k++) {
      var start = cycleStartWeek(k, P), end = start + N - 1, pl = {}, act = {}, used = {}, prev = actual[k - 1];
      slots.forEach(function (s) {
        var name;
        if (k === 1 || !rotationOn(P, s)) {
          var c0 = latestChange(s, 1, k === 1 ? end : start - 1);
          name = c0 ? c0.name : s.name;
        } else {
          var pool = rotationPool(db, s), prevName = prev[s.id], at = pool.indexOf(prevName);
          name = prevName;
          for (var i = 1; i <= pool.length; i++) {
            var n = pool[at < 0 ? i - 1 : (at + i) % pool.length];
            if (!n || n === prevName || used[n]) continue;
            name = n;
            break;
          }
        }
        pl[s.id] = name;
        var inCyc = latestChange(s, k === 1 ? 1 : start, end);
        act[s.id] = inCyc ? inCyc.name : name;
        used[act[s.id]] = 1;
      });
      planned.push(pl); actual.push(act);
    }
    return { planned: planned, actual: actual };
  }
  /** 换入新动作的起始重量：GZCLP 按三阶模型与估算 1RM 推算；其他计划按该槽位目标强度从共享 1RM 底座换算。 */
  function autoStartWeight(db, s, name, hist) {
    var lb = libFindIn(db, name);
    var progId = progressionOf(db, s).id;
    var m = progId === 'gzclp'
      ? modelWeight(db.params, lb, slotRole(s), hist && hist.e1rm)
      : weightFromBase(db.params, lb, slotTargetPct(s, progId));
    if (m.bw || m.cardio) return 0;
    var last = hist && hist.lastW ? hist.lastW[name] : undefined;
    if (last > 0) {
      var scaled = m.equip === '哑铃' ? dumbbellSnap(last * 0.9, m.inc || dumbbellFineInc(name, m.equip), 'round') : alignTo(last * 0.9, m.inc);
      return Math.max(m.weight, scaled);
    }
    return m.weight;
  }
  /** 第 cycle 轮该位置的自动轮换信息（不轮换返回 null） */
  function autoChange(db, s, cycle, hist) {
    if (cycle < 2 || !rotationOn(db.params, s)) return null;
    var plan = planCycles(db, cycle), name = plan.planned[cycle][s.id], prev = plan.actual[cycle - 1][s.id];
    if (!name || name === prev) return null;
    var lib = libFindIn(db, name);
    return { fromWeek: cycleStartWeek(cycle, db.params), name: name, equip: lib ? lib.equip : '', weight: autoStartWeight(db, s, name, hist), auto: true, cycle: cycle, prev: prev };
  }

  /** 某训练日第 week 次时，槽位实际执行的动作（考虑“从某周起更换”） */
  function effectiveSlot(db, s, week, hist) {
    var prevBlock = s.blocks && week > 1 && (week - 1) % 4 === 0 ? curvesSlot(s, week - 1) : null;
    if (s.blocks) s = curvesSlot(s, week);
    var ch = null;
    (s.changes || []).forEach(function (c) { if (c.fromWeek <= week && (!ch || c.fromWeek >= ch.fromWeek)) ch = c; });
    // 自动轮换：本轮开始后用户没有手动换过，就用编排好的动作
    var auto = autoChange(db, s, cycleOf(week, db.params).cycle, hist);
    if (auto && (!ch || ch.fromWeek < auto.fromWeek)) ch = auto;
    if (!ch && prevBlock && (prevBlock.name !== s.name || s.scheme.repMin > prevBlock.scheme.repMin)) {
      // 换动作或从低次数回到高次数时，不直接沿用上一段的重量。
      var prior = hist && hist.byPrescription && hist.byPrescription[prescriptionKey(s)];
      var weight = prior && prior[s.name] || s.scheme.weight;
      return { slot: s, change: { fromWeek: week, weight: weight }, resetNow: true };
    }
    if (!ch && isPhatSpeed(s)) {
      // 只认回放到此刻的同名力量组。没有合格组时仍用创建时的估重，不读下次进阶重量。
      var power = hist && hist.phatPower && hist.phatPower[s.scheme.powerLink];
      var speedWeight = power && power.name === s.name && power.weight > 0 ? phatSpeedWeight(s, power.weight) : initWeight(s, db.params);
      return { slot: s, change: null, resetNow: false, speedWeight: speedWeight };
    }
    if (!ch) return { slot: s, change: null, resetNow: false };
    var lib = libFindIn(db, ch.name);
    var slot = Object.assign({}, s, { name: ch.name, equip: ch.equip || (lib ? lib.equip : '') });
    if (assistedLoad(db, s) && slot.prog === 'dual' && ch.loadStep != null) {
      slot.scheme = Object.assign({}, s.scheme, { step: ch.loadStep, weight: ch.weight });
    }
    if (ch.role || ch.tier) slot.role = normalizeRole(ch.role || ch.tier, slot.equip, slot.prog);
    if (ch.step) slot.step = ch.step;
    return { slot: slot, change: ch, resetNow: ch.fromWeek === week, auto: !!ch.auto };
  }
  /**
   * 某训练日第 week 次开练时的起始状态：
   *  1. 这一次刚换入新动作 → 从该动作的第一阶段、起始重量重新进阶；
   *  2. 用户在计划页「调整重量」→ 只替换重量，阶段与失败次数保持不变（不改写任何历史记录）。
   */
  function startState(s, st, ef, week, prog) {
    prog = prog || PROGRESSIONS.gzclp;
    var raw = ef.resetNow ? prog.freshState(ef.slot, ef.change.weight) : st;
    if (s.blocks) raw = Object.assign({}, raw, { stage: prog.initState(ef.slot).stage });
    if (ef.speedWeight != null) raw = Object.assign({}, raw, { weight: ef.speedWeight });
    var baseW = raw && raw.weight != null ? raw.weight : 0;
    var adj = null;
    (s.adjusts || []).forEach(function (a) { if (a.fromWeek === week) adj = a; });
    if (adj && Math.abs(Number(adj.weight) - Number(baseW)) >= 1e-9) {
      return Object.assign({}, raw, { weight: fix(Number(adj.weight)), baseWeight: baseW, adjusted: true });
    }
    return Object.assign({}, raw, { baseWeight: baseW, adjusted: false });
  }
  function snapWeightsForDay(db, day, states, week, hist) {
    var snapW = {};
    Object.keys(states).forEach(function (id) { snapW[id] = states[id] && states[id].weight; });
    if (day && day.slots) {
      day.slots.forEach(function (sl) {
        if (sl.scheme && sl.scheme.link) return;
        var ef = effectiveSlot(db, sl, week, hist);
        var st = startState(sl, states[sl.id], ef, week, progressionOf(db, ef.slot));
        if (st && st.weight != null) snapW[sl.id] = st.weight;
      });
    }
    return snapW;
  }
  /** 执行一个槽位：处理“更换起始周重置”、“调整重量”和“仅本次替换” */
  function runSlot(db, s, st, e, week, deload, hist, snapW, record) {
    var ef = effectiveSlot(db, s, week, hist), prog = progressionOf(db, ef.slot);
    ef.slot = loadSlot(db, ef.slot, record);
    var link = ef.slot.scheme && ef.slot.scheme.link;
    if (link && snapW && snapW[link] != null) {
      var sc0 = ef.slot.scheme;
      st = Object.assign({}, st, { weight: ceilTo(snapW[link] * (sc0.pct || 0.5), sc0.inc || 2.5) });
    }
    st = startState(s, st, ef, week, prog);
    var res;
    // 换上的动作是有氧时按分钟记：原生有氧槽位用自己的计划分钟，临时或永久换入的默认 20 分钟
    function evalSlot(slot, state, entry, progFn) {
      var use = progFn || prog;
      var lb = libFindIn(db, slot.name);
      if (lb && lb.equip === '有氧') {
        var mins = slot.prog === 'cardio' ? cardioMinutes(slot, state) : ((slot.scheme && Number(slot.scheme.minutes)) || 20);
        var cslot = Object.assign({}, slot, { prog: 'cardio', scheme: Object.assign({}, slot.scheme || {}, { minutes: mins }) });
        return PROGRESSIONS.cardio.evaluate(cslot, { stage: mins + ' 分钟', weight: 0, fail: state.fail || 0 }, entry, db.params, deload, week);
      }
      return use.evaluate(slot, state, entry, db.params, deload, week);
    }
    function asSub(res0, origName, baseState) {
      if (!res0.deload && res0.judgment !== '跳过') { res0.judgment = '替换'; res0.e1rm = null; }
      res0.nextStage = baseState.stage; res0.nextWeight = baseState.weight; res0.nextFail = baseState.fail || 0; res0.nextLast3x10 = baseState.last3x10 || 0; res0.delta = 0;
      res0.sub = true; res0.origName = origName;
      return res0;
    }
    // 记录上冻着当时的槽位动作，且和现在这个槽位不是同一个：按当时的动作展示，不推进当前槽位。
    // 删掉早期记录或更改日期后，原来的低次数组不能按另一阶段的高次数目标判失败。
    var otherBlock = s.blocks && e && e.slotBlock != null && s.blocks[e.slotBlock] && e.slotBlock !== curvesBlock(week);
    var remembered = e && e.slotName && (e.slotName !== ef.slot.name || otherBlock);
    if (remembered) {
      var histSlot = Object.assign({}, ef.slot, otherBlock ? s.blocks[e.slotBlock] : null, {
        name: e.slotName, equip: equipOf(e.slotName, ''), role: normalizeRole(e.slotRole || e.slotTier || slotRole(ef.slot)), step: e.slotStep || ef.slot.step,
        init: e.slotInit || null, lift: e.slotLift || null
      });
      var histProg = progressionOf(db, histSlot);
      var histSt = e.slotInit ? histProg.initState(histSlot, db.params) : st;
      if (e.ex && e.ex !== e.slotName) {
        var oldLib = libFindIn(db, e.ex);
        res = asSub(evalSlot(Object.assign({}, histSlot, { name: e.ex, equip: oldLib ? oldLib.equip : '' }), histSt, e, histProg), e.slotName, st);
      } else {
        res = evalSlot(histSlot, histSt, e, histProg);
        res.nextStage = st.stage; res.nextWeight = st.weight; res.nextFail = st.fail || 0; res.nextLast3x10 = st.last3x10 || 0; res.delta = 0;
      }
      res.detach = true;
    } else if (e && e.ex && e.ex !== ef.slot.name) {
      var lib = libFindIn(db, e.ex);
      res = asSub(evalSlot(Object.assign({}, ef.slot, { name: e.ex, equip: lib ? lib.equip : '' }), st, e), ef.slot.name, st);
    } else {
      res = evalSlot(ef.slot, st, e);
      if (!deload) applyEffort(db, ef.slot, e, res, week);
    }
    if (ef.slot.scheme && ef.slot.scheme.gbr && st.weight > 0 && !res.detach) {
      if (!deload && !res.sub && res.inputMode === 'sets' && res.judgment !== '跳过') {
        gbrProgress(ef.slot, st, res, week, db.params);
      } else if (week % cycleLen(db.params) === 0) {
        // 跳过或临时替换不算达标，也不能让下一周期漏掉轻量起步。
        res.blockTarget = st.blockBest || st.weight;
        res.blockBest = 0;
        res.nextWeight = gbrWeight(ef.slot, res.blockTarget, 1, db.params);
      }
    }
    res.changed = !!ef.change;
    return { res: res, st: st, eff: ef, prog: prog };
  }
  // 训练轮是执行单位；多轮组成的周期由计划声明，未声明的持续滚动。
  function isContinuousPlan(P) { return !P || !P.progression || P.progression === 'gzclp' || (!!P.__rounds && cycleLen(P) === 1); }
  function cycleLen(P) {
    if (P.__rounds) return P.weeksPerCycle > 0 ? P.weeksPerCycle : 1;
    return Math.max(1, P.weeksPerCycle || P.totalWeeks || 8);
  }
  function cycleOf(week, P) {
    var N = cycleLen(P);
    return { cycle: Math.floor((week - 1) / N) + 1, wc: ((week - 1) % N) + 1, N: N };
  }
  // 绝对周 → 该轮的第 1 个绝对周
  function cycleStartWeek(cycle, P) { return (cycle - 1) * cycleLen(P) + 1; }
  function weekText(week, P) {
    if (P && P.__rounds) return '第 ' + week + ' 轮';
    if (isContinuousPlan(P)) return '第 ' + week + ' 周';
    var c = cycleOf(week, P);
    return c.cycle > 1 ? '第 ' + c.cycle + ' 轮 · 第 ' + c.wc + ' 周' : '第 ' + c.wc + ' 周';
  }
  // 减载：GZCLP 按连续绝对周判断（默认每 6 周：W6/W12/W18）；周期计划按轮内周序判断
  function isDeloadWeek(week, P) {
    if (!P.deloadEnabled || !(P.deloadEvery > 0)) return false;
    if (isContinuousPlan(P)) return week % P.deloadEvery === 0;
    var wc = cycleOf(week, P).wc;
    return wc % P.deloadEvery === 0;
  }

  /** opts.untilId：回放到某条记录之前（用于编辑历史记录） */
  function replay(db, opts) {
    opts = opts || {};
    var states = initialStates(db), counts = {}, sessions = [], hist = { lastW: {}, e1rm: {} };
    if (assistedLoad(db)) hist.byPrescription = {};
    // 周进阶只看本计划实际练过的日数，不用日期或模板日序。待加重量只存在本次回放中。
    var weeklySlots = [], weekDays = 0, pending = [];
    db.days.forEach(function (d) {
      counts[d.id] = 0;
      d.slots.forEach(function (s) { if (s.scheme && s.scheme.weekly) weeklySlots.push({ day: d.id, slot: s }); });
    });
    var pid = activePid(db), recs = sortRecords((db.records || []).filter(function (r) { return recPid(r) === pid; })), before = null;
    for (var i = 0; i < recs.length; i++) {
      var rec = recs[i];
      if (opts.untilId && rec.id === opts.untilId) {
        before = { states: JSON.parse(JSON.stringify(states)), week: counts[rec.day] + 1, hist: JSON.parse(JSON.stringify(hist)) };
        continue;
      }
      var day = dayById(db, rec.day);
      if (!day) continue;
      counts[rec.day] += 1;
      var countsForWeek = weeklySlots.length && !rec.deload && day.slots.some(function (s) {
        return logged(s, rec.entries && rec.entries[s.id]);
      });
      var week = counts[rec.day], items = [], vol = { main: 0, assist: 0, accessory: 0, cardio: 0 }, snapW = snapWeightsForDay(db, day, states, week, hist);
      day.slots.forEach(function (s) {
        var run = runSlot(db, s, states[s.id], rec.entries ? rec.entries[s.id] : null, week, rec.deload, hist, snapW, rec);
        var res = run.res;
        applySessionBodyweight(res, rec.bw);
        items.push(res);
        var rk = normalizeRole(res.role, res.equip, s.prog);
        vol[rk] = (vol[rk] || 0) + res.volume;
        if (res.detach) return;
        if (s.scheme && s.scheme.phatPower && !rec.deload && !res.sub && res.loads && res.judgment !== '跳过') {
          // PHAT 速度组只参考本计划力量日实际完成的 3–5 次组，不用下一次建议重量。
          var entry = rec.entries[s.id], power = 0;
          res.loads.forEach(function (ld, i) {
            var g = entry.groups && entry.groups[i];
            var reps = g ? g.reps : ld.value;
            if (reps >= 3 && reps <= 5) power = Math.max(power, g && g.weight > 0 ? g.weight : res.weight);
          });
          if (power > 0) {
            if (!hist.phatPower) hist.phatPower = {};
            hist.phatPower[s.id] = { name: res.name, weight: power };
          }
        }
        if (countsForWeek && s.scheme && s.scheme.weekly) {
          // 同一处方只看本周最后一次。失败、跳过、临时替换都取消之前预留的加重。
          pending = pending.filter(function (p) { return p.slot.name !== run.eff.slot.name || !sameStimulusSlot(db, p.slot, run.eff.slot); });
          if (!res.sub && res.nextWeekWeight != null) pending.push({ slot: run.eff.slot, weight: res.nextWeekWeight });
        }
        var prev10 = states[s.id] && states[s.id].last3x10 || 0;
        states[s.id] = { stage: res.nextStage, weight: res.nextWeight, fail: res.nextFail || 0, cycleMiss: res.nextCycleMiss || 0, last3x10: res.nextLast3x10 != null ? res.nextLast3x10 : prev10 };
        if (s.prog === 'w531' && s.scheme && s.scheme.checkSets) {
          // 缺练不等于力量退步，也不等于达标。该项本波浪不加重，不影响其他主项。
          if (waveWeek(week) === 4) states[s.id].cycleMiss = 0;
          else states[s.id].incompleteWave = !!(run.st.incompleteWave || res.sub || res.judgment === '跳过');
        }
        if (s.scheme && s.scheme.gbr) {
          states[s.id].blockTarget = res.blockTarget || run.st.blockTarget;
          states[s.id].blockBest = res.blockBest != null ? res.blockBest : run.st.blockBest;
        }
        // 新实例只在同名同处方间承接进阶；旧固定哑铃仍按原来的同名手动重量联动。
        var assisted = assistedLoad(db, s);
        if (assisted && !rec.deload && res.judgment !== '跳过') {
          var key = prescriptionKey(run.eff.slot);
          var loads = hist.byPrescription[key] || (hist.byPrescription[key] = Object.create(null));
          loads[res.name] = res.weight;
        }
        var sync = assisted ? !rec.deload : s.scheme && s.scheme.fixedDumbbells && res.manual && res.equip === '哑铃';
        if (sync && !res.sub && res.judgment !== '跳过') {
          db.days.forEach(function (other) {
            if (other.id === day.id) return;
            other.slots.forEach(function (slot) {
              if (!assisted && (!slot.scheme || !slot.scheme.fixedDumbbells)) return;
              var next = effectiveSlot(db, slot, counts[other.id] + 1, hist);
              if (next.slot.name !== res.name) return;
              if (assisted) {
                if (!sameStimulusSlot(db, run.eff.slot, loadSlot(db, next.slot, rec))) return;
                states[slot.id].weight = res.nextWeight;
                states[slot.id].fail = res.nextFail || 0;
              } else states[slot.id].weight = res.weight;
            });
          });
        }
      });
      if (countsForWeek) weekDays = (weekDays + 1) % 3;
      weeklySlots.forEach(function (entry) {
        var st = states[entry.slot.id];
        st.weekEnd = weekDays === 2;
        if (weekDays || !pending.length) return;
        // 第三练当天的动作走上面的正常同步；这里仅兑现前两练达标且未再出现的动作。
        var slot = effectiveSlot(db, entry.slot, counts[entry.day] + 1, hist).slot;
        var gain = pending.find(function (p) { return p.slot.name === slot.name && sameStimulusSlot(db, p.slot, slot); });
        if (gain) st.weight = gain.weight;
      });
      if (countsForWeek && !weekDays) pending = [];
      items.forEach(function (it) {
        if (it.deload || it.judgment === '跳过') return;
        if (it.weight > 0) hist.lastW[it.name] = it.weight;
        if (it.role === 'main' && it.lift && it.e1rm) hist.e1rm[it.lift] = it.e1rm;
      });
      sessions.push({ rec: rec, week: week, dayName: day.name, items: items, volume: fix(vol.main + vol.assist + vol.accessory), vol: vol, index: sessions.length });
    }
    return { states: states, counts: counts, sessions: sessions, before: before, hist: hist };
  }

  /**
   * 周轮次：当前周 = 四个训练日中完成次数最少者 + 1
   * 本周 A1/B1/A2/B2 全部完成后，才整体进入下一周（避免本周与下周内容混在同一时间线）
   */
  function roundInfo(db, rp) {
    if (!db.days.length) return { week: 0, done: 0, total: 0, days: [], next: null, left: [], leftText: '' };
    rp = rp || replay(db);
    var ids = db.days.map(function (d) { return d.id; });
    var minC = Math.min.apply(null, ids.map(function (id) { return rp.counts[id] || 0; }));
    var week = minC + 1;
    var days = db.days.map(function (d) {
      var done = (rp.counts[d.id] || 0) >= week, sess = null;
      if (done) rp.sessions.forEach(function (x) { if (x.rec.day === d.id && x.week === week) sess = x; });
      return { id: d.id, name: d.name, done: done, recordId: sess ? sess.rec.id : null, date: sess ? sess.rec.date : '' };
    });
    var left = days.filter(function (d) { return !d.done; });
    return { week: week, done: days.length - left.length, total: days.length, days: days,
      next: (left[0] || days[0]).id, left: left.map(function (d) { return d.id; }), leftText: left.map(function (d) { return d.id; }).join('、') };
  }
  function recommend(db, rp) {
    var r = roundInfo(db, rp);
    return { day: r.next, week: r.week };
  }

  // 阶段是下一练的只读投影，不存倒计时。改记、删除、换计划都随回放重新算。
  // 与回放一致：同一处方跨日接续，不把力量日和容量日的表现混在一起。
  function phaseSlot(db, rp, day, s, round, mode) {
    var ef = effectiveSlot(db, s, round, rp.hist), slot = loadSlot(db, ef.slot, mode);
    var state = startState(s, rp.states[s.id], ef, round, progressionOf(db, slot));
    var recent = [], sc = slot.scheme || {}, since = ef.change ? ef.change.fromWeek : 1;
    if (s.blocks) since = Math.max(since, round - (round - 1) % 4);
    for (var i = rp.sessions.length - 1; !ef.resetNow && i >= 0 && recent.length < 3; i--) {
      var session = rp.sessions[i];
      if (session.week < since || session.rec.deload) continue;
      var it = session.items.find(function (x) {
        if (session.rec.day === day.id) return x.slotId === s.id;
        if (x.name !== slot.name || !assistedLoad(db, slot)) return false;
        var other = findSlot(db, x.slotId);
        return other && sameStimulusSlot(db, ef.slot, effectiveSlot(db, other, session.week, rp.hist).slot);
      });
      if (!it || it.name !== slot.name || it.sub || it.detach || it.deload || classifyJudgment(it) === 'skip') continue;
      recent.push(it);
    }
    var last = recent[0];
    function shortOfTarget(it) {
      return classifyJudgment(it) === 'warn' || (it.inputMode === 'sets' && it.loads && it.loads.some(function (l) { return l.value < sc.repMin; }));
    }
    var missed = last && shortOfTarget(last);
    var cut = last && (last.judgment === '减载' || last.judgment === '减轻');
    var stalled = last && last.inputMode === 'sets' && !state.adjusted && (missed ?
      recent[1] && shortOfTarget(recent[1]) :
      recent.length === 3 && last.workReps < sc.sets * sc.repMax && recent.every(function (it, i) {
        return it.weight === state.weight && (!i || it.workReps >= recent[i - 1].workReps);
      }));
    return { slot: slot, state: state, last: last, missed: missed, recovery: cut || stalled, stalled: stalled,
      afterRecovery: recent[1] && (shortOfTarget(recent[1]) || recent[1].judgment === '减轻') };
  }

  function trainingPhase(db, rp) {
    var program = activeProgram(db);
    if (!program || !program.trainingModel || !db.days.length) return null;
    rp = rp || replay(db);
    var r = roundInfo(db, rp), round = r.week, day = dayById(db, r.next);
    var model = program.trainingModel, wave = model === 'wave', gz = model === 'gzclp';
    var block = cycleOf(round, db.params);
    var wk = block.N > 1 ? block.wc : null;
    var template = program.ruleVersion && program.template;
    var mode = { fixedDumbbells: fixedDumbbellMode(db) };
    var targets = day.slots.map(function (s) { return phaseSlot(db, rp, day, s, round, mode); });
    // 优先关注需要恢复的位置；专用计划始终围绕自己的主项，不把辅助动作的失败套到主项上。
    var focus = template === 'phat' && targets.find(function (x) { return isPhatSpeed(x.slot); });
    focus = focus || (!wave && !gz && targets.find(function (x) { return x.recovery; }));
    focus = focus || targets.find(function (x) { return slotRole(x.slot) === 'main'; }) ||
      targets.find(function (x) { return x.slot.equip !== '自重' && x.slot.prog !== 'cardio'; }) || targets[0];
    var s = focus.slot, st = focus.state, sc = s.scheme || {}, last = focus.last;
    var eq = equipOf(s.name, s.equip), fixed = sc.fixedDumbbells || eq === '自重' || sc.step === 0;
    var load = s.trialKind === 'onsite' && !st.weight ? '现场试重' : weightPhrase({ name: s.name, equip: eq, weight: st.weight });
    var target = s.name + ' · ' + load + ' · ';
    function phase(stage, label, summary, advice) {
      return {
        model: model, stage: stage, label: label, round: round, cycle: block.cycle,
        weekInCycle: wk, day: day.id, slotId: s.id, summary: summary, advice: advice
      };
    }
    if (wave) {
      var top = WAVE[wk][2], pct = Math.round(top[0] * 100);
      var summary = s.name + '末组用训练最大重量的 ' + pct + '%（' + fmtW(waveTop(st.weight, wk, sc.inc)) + ' kg），做 ' + top[1] + ' 次' + (top[2] ? '以上。' : '。');
      var advice = wk === 4 ? '不追求额外次数，BBB 减至 3 组。' : '先完成规定次数，末组动作稳定时再多做。';
      if (st.cycleMiss) advice += st.fail ? '该主项已连续两个周期未达标，减载后下调训练最大重量。' : '该主项本周期未达标，减载后保持训练最大重量。';
      else if (st.incompleteWave) advice += '本波浪有主项缺练，该项下个波浪先保持训练最大重量。';
      else if (wk === 1 && last && last.waveDeload) advice = '上周期' + last.judgment + '，本周期按训练最大重量 ' + fmtW(st.weight) + ' kg 安排。';
      return phase(wk === 4 ? 'recovery' : 'wave' + top[1], ['', '力量积累', '力量强化', '高强度练习', '减载评估'][wk], summary, advice);
    }
    if (gz) {
      if (isDeloadWeek(round, db.params)) return phase('recovery', '减载恢复', '主项用原重量的 50%，辅助用 60%，孤立少做 1 组。', '本轮不加重，恢复后接着原有重量和组次练。');
      var reset = last && last.judgment === '重置';
      return phase(reset ? 'rebuild' : 'progress', reset ? '重新起步' : '主项 ' + st.stage, target + st.stage,
        st.stage === '10×1+' ? '基础总次数不足时，用新的 5RM 重新估算起点。' : '完成基础总次数再加重；未达标则保留重量，调整组次。');
    }

    target += schemeText(s);
    if (template === 'strongcurves') {
      var segment = Math.ceil(wk / 4);
      return phase(wk === 12 ? 'review' : 'block' + segment, '第 ' + segment + ' 阶段 · ' + ['积累次数', '增加负荷', '强化力量'][segment - 1],
        target, wk === 12 ? '本轮后复盘臀推和蹲起表现。下一周期回到高次数，重新确认重量。' :
          (focus.recovery ? '上次表现下降，先确认恢复和动作质量。' : '每四轮调整动作或组次。按本阶段的次数范围练，各组达上限后再加重。'));
    }
    if (template === 'gbr' && wk <= 2) {
      return phase('ramp', '渐进起步 · ' + wk + '/2', target,
        '这一轮以同组次工作重量的 ' + (wk === 1 ? 85 : 95) + '% 为目标，按器械档位取整。未达次数下限先练稳。');
    }
    if (template === 'gbr' && wk === block.N) {
      return phase('review', '周期复盘', target, '本轮结束后，用本周期同动作、同组次达标的重量重新安排两轮轻量训练。');
    }
    if (template === 'phul' && wk === block.N) {
      return phase('review', '力量与增肌复盘', target, '完成本轮后，分别比较力量日和增肌日的表现。可继续下一周期，不自动清零或减重。');
    }
    if (template === 'phat' && (round % 12 === 0 || (round % 12 >= 6 && focus.recovery))) {
      return phase('review', '评估恢复', target, '若持续疲劳，可用平时重量的 60%–70% 练 1–3 周。按恢复情况手动调整，不强制减载。');
    }
    if (sc.phatSpeed) return phase('speed', '速度练习', target, '按力量日同动作重量的 65% 练，快速发力。速度明显下降时调轻，不追求额外次数。');
    if (focus.recovery) {
      var relief = fixed ? '先换更容易的变式，或延长组间休息。' :
        (st.weight < last.weight ? '用调整后的重量练稳每一组，先补足规定次数。' : '可先多休息一天，或手动调轻一档再练。');
      var reason = focus.stalled ? (focus.missed ? '连续两次未达标。' : '同重量连续三次没增加次数。') : '上次未达标。';
      return phase('recovery', '恢复调整', target, reason + relief + '达标后再推进。');
    }
    if (last && !prescribedLoad(s, round - 1, db.params) && last.effort === 'hard' && last.judgment === '保持' && !focus.missed) {
      return phase('consolidate', '巩固动作', target, '上次末组没有余力。这次先保持重量和次数，做稳再进阶。');
    }
    if (s.prog === 'linear') {
      if (focus.missed && sc.finalSetReset) return phase('retry', '巩固组次', target, '先补齐前几组。末组不足 ' + sc.reps + ' 次才下调负重。');
      if (focus.missed) return phase('retry', '巩固组次', target, '上次未做满，先补齐每组次数。连续 ' + (sc.failLimit || 3) + ' 次未达标后下调重量。');
      if (sc.weekly) return phase('linear', '按训练周加重', target, '每三练算一个训练周。同周保持重量，达标后下个训练周加 ' + fmtW(sc.step) + ' kg。');
      var extra = sc.doubleAt ? '末组达到 ' + sc.doubleAt + ' 次可加两个步幅。' : (sc.amrap ? '末组保留一两次余力。' : '');
      return phase('linear', '线性进阶', target, '每组做满 ' + sc.reps + ' 次后再加重。' + extra);
    }
    if (s.prog === 'cardio' || eq === '有氧') return phase('steady', '保持节奏', s.name, '按舒适的速度完成计划时长，记录实际分钟。');
    var low = '每组 ' + sc.repMin + ' 次';
    if (focus.missed) return phase('retry', '巩固动作', target, '上次有组没达到下限。先做到' + low + '，动作不稳时换更容易的版本。');
    if (focus.afterRecovery && last.judgment === '保持') {
      return phase('review', '恢复评估', target, '上次已重新达到目标范围。先保持动作质量，仍有余力再加次数。');
    }
    if (last && last.loads && last.loads.every(function (l) { return l.value >= sc.repMax; })) {
      if (fixed) return phase('control', '提高控制', target, '每组已达到上限。保持次数，放慢还原速度，或选择更难的变式。');
      return phase('reload', '适应新负荷', target, '上次各组已达到上限。这次从' + low + '开始，动作稳定后再加次数。');
    }
    if (model === 'foundation' && !last) return phase('learn', '熟悉动作', target, '先试轻重量，做到' + low + '，结束时保留两三次余力。');
    var strength = sc.repMax <= 5 || (model === 'strength' && sc.repMin <= 6);
    if (model === 'volume' && !strength && !last) {
      return phase('establish', '建立训练量', target, '先用能稳定完成' + low + '的重量，给最后一组留两三次余力。');
    }
    if (model === 'volume' && !strength && last && last.loads && last.loads.every(function (l) { return l.value >= sc.repMax - 1; })) {
      return phase('intensify', '强化训练', target, '接近次数上限。保持重量，最后几次也用完整幅度，先把每组练到 ' + sc.repMax + ' 次。');
    }
    var next = last ? '在次数最少的一组多做 1 次。' : '先做到' + low + '，每组留一两次余力。';
    if (strength) next = '组间休息 ' + restForSlot(s) + ' 秒。' + next;
    else if (!fixed) next += '各组都到 ' + sc.repMax + ' 次再加重。';
    return phase(strength ? 'strength' : 'volume', strength ? '力量练习' : (model === 'foundation' ? '稳步加次数' : '积累训练量'), target, next);
  }

  function prescriptionKey(s) {
    var sc = s.scheme || {};
    return JSON.stringify([s.prog, slotRole(s), sc.sets, sc.reps, sc.repMin, sc.repMax,
      sc.amrap !== false, sc.pct, sc.doubleAt, sc.failLimit, sc.deloadRatio]);
  }
  function lastWeights(rp, slot) {
    if (slot && rp.hist && rp.hist.byPrescription) return rp.hist.byPrescription[prescriptionKey(slot)] || {};
    var m = {};
    rp.sessions.forEach(function (x) { x.items.forEach(function (it) { if (!it.deload && it.judgment !== '跳过') m[it.name] = it.weight; }); });
    return m;
  }
  function weightPhrase(it) {
    var equip = equipOf(it.name, it.equip);
    if (it.inputMode === 'cardio') return (it.input == null ? '—' : it.input + ' 分钟');
    if (equip === '自重') return '自重';
    var unit = equip === '哑铃' ? 'kg 单只' : equip === '负重' ? 'kg 外加' : 'kg';
    return fmtW(it.deload ? it.dWeight : it.weight) + ' ' + unit;
  }
  function sidePhrase(it) {
    var f = it.loadFactor || loadFactor(it.name, it.equip);
    if (f < 2) return '';
    if (/单臂|单腿|分腿|保加利亚|单侧/.test(it.name || '')) return '两侧';
    return '双手';
  }
  function loggedPhrase(it) {
    if (it.judgment === '跳过') return '跳过';
    if (it.inputMode === 'cardio') return '';
    if (it.deload) return '减载完成';
    if (it.input === '完成') return '完成';
    if (it.input === '未完成') return it.actualReps == null ? '未完成 · 未记次数' : '实际 ' + it.actualReps + ' 次';
    if (it.inputMode === 'sets') return '各组 ' + it.input;
    if (it.inputMode === 'fixed') return '完成';
    if (it.input === null || it.input === undefined || it.input === '') return '未记';
    return '末组 ' + it.input + ' 次';
  }
  /** 同一次训练的一行。计划总览详情和数据 → 记录展开都用这些字段，不再各写一套。 */
  function describeItem(it) {
    var equip = equipOf(it.name, it.equip);
    var unit = equip === '哑铃' ? 'kg 单只' : equip === '负重' ? 'kg 外加' : 'kg';
    var mixed = it.inputMode === 'sets' && it.loads && it.loads.some(function (l) { return l.weight !== it.weight; });
    var parts = [mixed ? it.loads.map(function (l) { return fmtW(l.weight) + ' × ' + l.value; }).join(' / ') + ' (' + unit + ' × 次)' : weightPhrase(it)];
    var side = sidePhrase(it);
    if (side) parts.push(side);
    if (it.inputMode !== 'cardio' && it.stage) parts.push(it.stage);
    var logged = loggedPhrase(it);
    if (logged && !mixed) parts.push(logged);
    if (it.volume > 0) parts.push('容量 ' + Math.round(it.volume) + ' kg');
    var ctx = [];
    if (it.sub && it.origName) ctx.push('替换「' + it.origName + '」');
    else if (it.manual && equip !== '自重') ctx.push(it.planned === 0 && (equip === '器械' || equip === '哑铃') ? '现场定重' : '手动 · 计划 ' + fmtW(it.planned) + ' ' + unit);
    var nextW = it.barNext != null ? it.barNext : it.nextWeight;
    var next = '';
    if (it.judgment === '跳过') next = '';
    else if (it.detach) next = '不影响当前计划';
    else if (it.deload) next = '减载不改重量';
    else if (it.sub) next = '不影响「' + it.origName + '」进阶';
    else if (it.inputMode === 'cardio') next = '下次 ' + it.nextStage;
    else if (equip === '自重' && !(Number(nextW) > 0)) next = '下次 ' + it.nextStage;
    else next = '下次 ' + fmtW(nextW) + ' ' + unit + ' · ' + it.nextStage;
    return { detail: parts.join(' · '), context: ctx.join(' · '), next: next };
  }
  function logView(s, P) {
    return { id: s.rec.id, date: s.rec.date, dateText: dateLabel(s.rec.date), day: s.rec.day, dayName: s.dayName, week: s.week, weekText: weekText(s.week, P || {}), note: s.rec.note || '', bw: s.rec.bw || '',
      deload: !!s.rec.deload, vol: Math.round(s.volume),
      items: s.items.map(function (it) {
        var view = describeItem(it);
        return { slotId: it.slotId, role: it.role, badge: it.badge, roleColor: ROLE_COLORS[it.role], name: it.name, stage: it.stage, sub: !!it.sub, origName: it.origName || '', isCardio: it.inputMode === 'cardio',
          w: it.inputMode === 'cardio' ? '' : fmtW(it.deload ? it.dWeight : it.weight), manual: !!it.manual && !it.sub, planned: fmtW(it.planned), input: it.input === null ? '—' : it.input,
          detail: view.detail, context: view.context,
          j: it.judgment, sem: classifyJudgment(it, !!s.rec.deload), color: JUDGE_COLORS[it.judgment] || '#6C6C70', next: view.next };
      }) };
  }

  // ---------- 视图模型：训练页 ----------
  function blankDraft(db, dayId) {
    var d = dayById(db, dayId), entries = {};
    if (!d) return entries;
    d.slots.forEach(function (s) { entries[s.id] = { v: null, done: 0 }; });
    return entries;
  }

  function syncEditEntry(en, it) {
    if (!en || !it) return en;
    if (en.skip) { en.done = 0; delete en.groups; return en; }
    var w = manualW(en);
    if (w === null) w = it.weight || 0;
    if (it.inputType === 'sets') {
      var arr = Array.isArray(en.sets) ? en.sets : [], gs = [];
      for (var si = 0; si < (it.sets || arr.length); si++) {
        var sn = arr[si];
        if (sn === null || sn === undefined || sn === '' || isNaN(Number(sn))) break;
        gs.push({ reps: Number(sn), weight: w });
      }
      en.groups = gs;
      en.done = gs.length;
      return en;
    }
    if (it.inputType === 'cardio') {
      if (en.v !== null && en.v !== undefined && en.v !== '' && !isNaN(Number(en.v))) {
        en.groups = [{ reps: Number(en.v), weight: 0 }];
        en.done = 1;
      } else {
        en.groups = [];
        en.done = 0;
      }
      return en;
    }
    if (it.inputType === 'done' || it.inputType === 'fixed' || it.inputType === 'deload') {
      if (en.v === '完成' || en.v === 1 || en.v === '1') {
        var n = it.sets || 1, dg = [];
        for (var di = 0; di < n; di++) dg.push({ reps: it.reps || 0, weight: w });
        en.groups = dg;
        en.done = n;
      } else {
        en.groups = [];
        en.done = 0;
      }
      return en;
    }
    if (en.v !== null && en.v !== undefined && en.v !== '' && !isNaN(Number(en.v))) {
      var total = it.sets || 1, ag = [];
      for (var ai = 0; ai < total; ai++) {
        var ld = it.loads && it.loads[ai];
        var gw = ld && ld.weight != null ? ld.weight : w;
        var gr = ai === total - 1 ? Number(en.v) : (ld && ld.reps != null ? ld.reps : (it.reps || 0));
        ag.push({ reps: gr, weight: gw });
      }
      en.groups = ag;
      en.done = total;
    } else {
      en.groups = [];
      en.done = 0;
    }
    return en;
  }

  function editDraftFromRecord(db, rec) {
    if (!db || !rec) return null;
    var draft = blankDraft(db, rec.day);
    var src = rec.entries || {};
    Object.keys(draft).forEach(function (k) {
      if (src[k]) draft[k] = Object.assign({ v: null, done: 0 }, JSON.parse(JSON.stringify(src[k])));
    });
    var vm = buildTrain(db, { day: rec.day, recordId: rec.id, draft: draft, deload: !!rec.deload });
    (vm.items || []).forEach(function (it) {
      var en = draft[it.slotId];
      if (!en) return;
      if (en.skip) { en.done = 0; return; }
      if (it.inputType === 'sets' && (!Array.isArray(en.sets) || !en.sets.length) && Array.isArray(en.groups) && en.groups.length) {
        en.sets = en.groups.map(function (g) { return g.reps; });
      }
      if (!Array.isArray(en.groups) || !en.groups.length) {
        syncEditEntry(en, it);
      } else {
        en.done = en.groups.length;
      }
    });
    return draft;
  }

  function dualInputHint(sc, equip) {
    if (sc.repsOnly) return '每组从 ' + sc.repMin + ' 次练起，保持自重，每周逐步加次数';
    if (sc.strictMin) return '全部做到 ' + sc.repMax + ' 次' + (equip === '自重' ? '再考虑负重' : '加重') +
      '，有一组少于 ' + sc.repMin + ' 次' + (equip === '自重' ? '先降低难度' : '减轻');
    if (sc.fixedDumbbells) return (equip === '自重' ? '保持自重' : '保持单只重量') + '，每组逐步练到 ' + sc.repMax + ' 次';
    return '全部做到 ' + sc.repMax + ' 次加重，有一组 ≤ ' + (sc.repMin - 2) + ' 次减轻';
  }
  function fixedInputHint(s) {
    if (isPhatSpeed(s)) return '用力量日同动作 3–5 次重量的 ' + Math.round(s.scheme.pct * 100) + '%，发力要快，速度变慢就调轻';
    return '重量固定为训练最大重量的 50%，不自动加重';
  }
  function linearInputHint(sc) {
    sc = sc || {};
    var fl = sc.failLimit > 0 ? sc.failLimit : 3;
    var pct = Math.round((1 - (sc.deloadRatio > 0 && sc.deloadRatio < 1 ? sc.deloadRatio : 0.9)) * 100);
    if (sc.weekly) {
      return '每 3 练为一周，周内保持。每组满 ' + sc.reps + ' 次，下周加 ' + fmtW(sc.step) +
        ' kg；连续 ' + fl + ' 次失败减 ' + pct + '%';
    }
    if (sc.finalSetReset) {
      return (sc.chinUp ? '反握，先不挂片。' : '') + '每组满 ' + sc.reps + ' 次加 ' + fmtW(sc.step) +
        ' kg，末组 ≥ ' + sc.doubleAt + ' 次加双倍，末组不足 ' + sc.reps + ' 次减 ' + pct + '%';
    }
    var head = sc.amrap === false ? ('全部做到 ' + (sc.reps || 5) + ' 次加重') : ('末组至少 ' + (sc.reps || 5) + ' 次加重');
    if (sc.amrap !== false && sc.doubleAt) head += '（≥' + sc.doubleAt + ' 次双倍加）';
    var tail = fl === 1 ? ('未达标减 ' + pct + '%') : ('连续 ' + fl + ' 次失败减 ' + pct + '%');
    return head + '，' + tail;
  }
  function gzInputHint(P, s, def, equip, stage) {
    var rk = slotRole(s);
    if (rk === 'main') {
      return '总次数 ≥' + (def.sets * def.reps) + '（末组 ≥' + def.reps + '）加重 · 未达标' + (def.next ? '降阶' : '重置');
    }
    if (rk === 'accessory') {
      var bw = equip === '自重';
      return '≥' + P.t3Threshold + (bw ? ' 建议负重' : ' 加重') + ' · 不足保持';
    }
    if (rk === 'assist') {
      if (equip === '自重' && stage === '3×10') return '完成 3×10 后建议改做负重版';
      return '完成就加重，留在 ' + (stage || '当前组次');
    }
    return '';
  }
  function calendarWeekBounds(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return null;
    var ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var dow = (new Date(ms).getUTCDay() + 6) % 7;
    var mon = new Date(ms - dow * 86400000);
    var sun = new Date(ms + (6 - dow) * 86400000);
    var fmt = function (d) {
      var mm = d.getUTCMonth() + 1, dd = d.getUTCDate();
      return d.getUTCFullYear() + '-' + (mm < 10 ? '0' + mm : mm) + '-' + (dd < 10 ? '0' + dd : dd);
    };
    return { monday: fmt(mon), sunday: fmt(sun) };
  }

  /** 判断目标计划周是否为「本周训练全部完成后提前展示的下周训练」 */
  function isNextWeekSession(db, full, week, dateStr) {
    if (!db || !full || !db.days || !db.days.length || !(week > 1)) return false;
    if (db.params.__rounds) return false;
    var cal = calendarWeekBounds(dateStr || today());
    if (!cal) return false;
    var prevSessions = full.sessions.filter(function (s) { return s.week === week - 1; });
    if (prevSessions.length < db.days.length) return false;
    var inCal = function (s) {
      return !!(s && s.rec && s.rec.date && s.rec.date >= cal.monday && s.rec.date <= cal.sunday);
    };
    var prevInCal = prevSessions.filter(inCal).length;
    var curCalDone = full.sessions.filter(inCal).length;
    return prevInCal >= Math.ceil(db.days.length / 2) || curCalDone >= db.days.length;
  }

  // Only the seed and its origin travel with a plan. Never persist profile values,
  // calculation text, or a synthetic 1RM in an exercise or its history.
  function pendingTrial(s, st, ef, hist) {
    if (!s.trialKind || ef.change || st.adjusted || !s.scheme || !s.init || !hist.byPrescription ||
        st.weight !== s.init.value) return null;
    // 现场试重的 0 是空值，不因其他位置临时换练过同名动作就成为可提交的重量。
    if (st.weight > 0 && (hist.byPrescription[prescriptionKey(s)] || {})[s.name] > 0) return null;
    if (s.scheme.fixedDumbbells && st.weight > 0) return null;
    return {
      kind: s.trialKind, weight: st.weight || null, step: incOf(s), equip: s.equip, unit: unitOf(s.equip),
      fixed: !!s.scheme.fixedDumbbells,
      note: s.trialKind === 'onsite' ? FirstLoad.hint(s.name, s.equip) :
        (s.trialKind === 'estimate' ? '单只估算重量' : '参考试重') + '，先热身，再按实际档位调整。'
    };
  }
  function trialLabel(trial, weight) {
    if (!trial) return weight;
    if (trial.kind === 'onsite') return '现场试重';
    return trial.kind === 'estimate' ? '约 ' + weight : weight;
  }
  // 仅格式化已判定的下次处方。波浪组的 barNext 对应下一周顶组，不是训练最大重量。
  function nextSetText(res, week) {
    if (res.inputMode === 'wave') {
      var rows = WAVE[waveWeek(week + 1)], top = rows[rows.length - 1];
      return '顶组 ' + top[1] + (top[2] ? '+' : '') + ' 次';
    }
    if (res.inputMode === 'sets') return res.sets + ' 组 × ' + res.nextStage + ' 次';
    var parts = /^(\d+)×(\d+\+?)$/.exec(res.nextStage);
    return parts ? parts[1] + ' 组 × ' + parts[2] + ' 次' : res.nextStage;
  }
  function buildTrain(db, opts) {
    if (!db.days.length) return { day: null, week: 0, items: [], locked: true };
    opts = opts || {};
    var P = db.params, rp = replay(db, { untilId: opts.recordId || null });
    var full = opts.recordId ? replay(db) : rp, round = roundInfo(db, full), rec = { day: round.next, week: round.week };
    var dayId = opts.day || rec.day, day = dayById(db, dayId);
    var states = rp.before ? rp.before.states : rp.states, hist = rp.before ? rp.before.hist : rp.hist;
    var week = rp.before ? rp.before.week : rp.counts[dayId] + 1;
    // 本周已完成的训练日：锁定，只能查看 / 修改，不能提前开练下一周
    var rd = round.days.filter(function (d) { return d.id === dayId; })[0];
    var locked = !opts.recordId && rd && rd.done;
    var lockedInfo = null;
    if (locked) {
      // 已完成日仍锁定；计划页编辑的是下一次处方，不能把上一次的调重套到换入动作。
      if (!opts.nextSlotPreview) week = round.week;
      var ls = full.sessions.filter(function (x) { return x.rec.id === rd.recordId; })[0];
      lockedInfo = ls ? logView(ls, P) : null;
    }
    var deloadSuggest = progressionOf(db).id === 'gzclp' && isDeloadWeek(week, P);
    var deload = opts.deload === undefined ? deloadSuggest : !!opts.deload;
    var draft = opts.draft || blankDraft(db, dayId);
    var loadRecord = opts.recordId ? getRecord(db, opts.recordId) : { fixedDumbbells: fixedDumbbellMode(db) };
    var filled = 0, total = 0, lastW = lastWeights(full);
    var items = day.slots.map(function (s0) {
      var e = draft[s0.id] || (draft[s0.id] = { v: null, done: 0 });
      // 仅本次替换：新实例按目标动作与处方单独估重，不继承原动作负荷。
      var subDefault = null;
      if (e.ex) {
        var ef0 = effectiveSlot(db, s0, week, hist), st0 = startState(s0, states[s0.id], ef0, week, progressionOf(db, s0));
        if (e.ex === ef0.slot.name) { delete e.ex; }
        else {
          var subRec = recommendWeight(db, e.ex, slotRole(s0), { preferLast: true, rp: full, e1rm: hist && hist.e1rm, slot: ef0.slot });
          subDefault = subRec && subRec.weight != null ? subRec.weight : (lastW[e.ex] !== undefined ? lastW[e.ex] : st0.weight);
          if (subRec && (subRec.source === 'bodyweight' || subRec.source === 'cardio')) subDefault = subRec.weight;
          if (manualW(e) === null) e.w = subDefault;
        }
      }
      var snapW = snapWeightsForDay(db, day, states, week, hist);
      var run = runSlot(db, s0, states[s0.id], e, week, deload, hist, snapW, loadRecord), res = run.res, st = run.st, s = run.eff.slot, rk = slotRole(s);
      var def = res.loads && res.loads.length ? { sets: res.loads.length, reps: res.loads[res.loads.length - 1].reps } : (res.inputMode ? { sets: res.sets, reps: res.reps } : run.prog.stageDef(rk, st.stage));
      var showW = deload && res.dWeight != null && !res.loads ? res.dWeight : res.weight;
      if (res.sub && !deload) showW = res.weight;
      var baseW = res.sub ? subDefault : (deload ? res.autoWeight : (st.baseWeight != null ? st.baseWeight : res.autoWeight));
      var planAdjusted = !res.sub && !deload && !!st.adjusted;
      var shownManual = res.sub ? manualW(e) !== subDefault : (res.manual || (planAdjusted && Math.abs(showW - baseW) >= 1e-9));
      var equipNow = equipOf(res.name, res.equip);
      var recHit = !deload && !isPhatSpeed(s) && equipNow !== '有氧' && equipNow !== '自重' ? recommendWeight(db, res.name, rk, { preferLast: true, rp: full, e1rm: hist && hist.e1rm, slot: s }) : null;
      var recSourceLabel = recHit && recHit.sourceLabel && !shownManual && Math.abs(Number(showW) - Number(recHit.weight)) < 0.051 ? recHit.sourceLabel : '';
      var trial = !opts.recordId && !locked && !deload && !res.sub && pendingTrial(s, st, run.eff, hist);
      if (trial) recSourceLabel = shownManual ? '' : (trial.kind === 'estimate' ? '估算' : trial.kind === 'direct' ? '试重' : '');
      var showSets = deload && !isPhatSpeed(s) ? res.dSets : def.sets;
      var doneLog = logged(s, e);
      total += 1; if (doneLog || e.skip) filled += 1;
      var dots = [];
      for (var k = 0; k < showSets; k++) {
        var amrapDot = false;
        if (!deload) {
          if (res.loads && res.loads[k]) amrapDot = !!res.loads[k].amrap;
          else amrapDot = run.prog.amrapLast(rk, s) && k === showSets - 1;
        }
        dots.push({ i: k, on: k < (e.done || 0), amrap: amrapDot });
      }
      var stepSlot = Object.assign({}, s, { name: res.name, equip: equipNow });
      var stepView = weightStepView(res.name, equipNow, showW, incOf(stepSlot, P) || 1);
      var slotRest = restForSlot(s, run.prog.id);
      // 只在最后一组可能需要反馈时查询训练史。常规未到上限的组不打扰。
      var askEffort = false;
      if (!deload && !opts.recordId && !e.ex && assistedLoad(db, s) && (e.groups || []).length === showSets - 1) {
        var trace = phaseSlot(db, full, day, s0, week, loadRecord);
        askEffort = !trace.last || trace.missed;
      }
      return {
        slotId: s.id, role: rk, lift: s.lift, badge: slotBadge(s), roleColor: ROLE_COLORS[rk], name: res.name, equip: equipOf(res.name, res.equip), equipNote: EQUIP_NOTE[equipOf(res.name, res.equip)] || '',
        unitText: unitOf(equipOf(res.name, res.equip)), isBW: equipOf(res.name, res.equip) === '自重',
        planName: s.name, sub: !!res.sub, changed: !!run.eff.change, changeNew: !!run.eff.resetNow,
        autoNew: !!(run.eff.auto && run.eff.resetNow), autoPrev: run.eff.auto && run.eff.change ? run.eff.change.prev : '',
        stage: st.stage, sets: showSets, reps: def.reps, weight: showW, isCardio: res.inputMode === 'cardio',
        trial: trial || null,
        weightText: trial && !showW ? '现场试重' : res.inputMode === 'cardio' ? String(def.reps) : equipOf(res.name, res.equip) === '自重' ? '自重' : fmtW(showW),
        recSourceLabel: recSourceLabel, askEffort: askEffort, prescribedLoad: prescribedLoad(s, week, P),
        canAdjust: equipOf(res.name, res.equip) !== '自重' && res.inputMode !== 'wave' && res.inputMode !== 'cardio',
        plates: platesFor(showW, P, equipOf(res.name, res.equip)), fail: res.sub ? 0 : (st.fail || 0),
        restText: fmtRest(slotRest),
        manual: shownManual, planAdjusted: planAdjusted, editing: !!opts.recordId,
        baseWeight: baseW, baseText: fmtW(baseW),
        autoWeight: res.sub ? subDefault : res.autoWeight, autoText: fmtW(res.sub ? subDefault : res.autoWeight), wStep: stepView.wStep, wStepText: stepView.text, editW: !!e.editW,
        repsText: res.inputMode === 'cardio' ? (def.reps + ' 分钟') : res.inputMode === 'sets' && s.scheme ? (res.sets + '×' + s.scheme.repMin + '–' + s.scheme.repMax) : (res.loads ? res.loads.map(function (ld) { return (ld.pct ? Math.round(ld.pct * 100) + '%×' : '') + ld.reps + (ld.amrap ? '+' : ''); }).join(' · ') : showSets + '×' + def.reps + ((res.inputMode === 'linear' && !(s.scheme && s.scheme.amrap === false)) || (rk !== 'assist' && !deload && !res.inputMode) ? '+' : '')),
        inputType: res.inputMode || (deload ? 'deload' : rk === 'assist' ? 'done' : 'amrap'),
        loads: res.loads || null,
        scheme: s.scheme || null,
        amrapHint: s.scheme && s.scheme.gbr && prescribedLoad(s, week, P) ? '周期前两轮按工作重量的 85%、95% 起步，最后一轮后重新起步' : res.inputMode === 'cardio' ? ('填实际分钟，达到 ' + def.reps + ' 分钟算完成') : res.inputMode === 'sets' && s.scheme ? dualInputHint(s.scheme, equipNow) : res.inputMode === 'linear' && s.scheme ? linearInputHint(s.scheme) : res.inputMode === 'wave' ? '规定次数没完成，这一轮不加训练最大重量' : res.inputMode === 'fixed' ? fixedInputHint(s) : gzInputHint(P, s, def, equipOf(res.name, res.equip), st.stage),
        amrapTarget: res.inputMode === 'cardio' ? def.reps : (res.inputMode === 'linear' || res.inputMode === 'wave') ? def.reps : res.inputMode ? null : (deload ? null : rk === 'main' ? def.reps : rk === 'accessory' ? P.t3Threshold : null),
        value: e.v, setsIn: e.sets || null, miss: !!e.miss, logged: doneLog, reps2: e.reps, skip: !!e.skip, new5RM: e.new5RM || '', done: e.done || 0, dots: dots,
        need5RM: !s.prog && rk === 'main' && st.stage === '10×1+',
        rest: slotRest,
        preview: (doneLog || (deload && !s0.prog)) ? {
          judgment: res.judgment, color: JUDGE_COLORS[res.judgment] || '#6C6C70', icon: JUDGE_ICON[res.judgment] || '',
          warn: classifyJudgment(res, deload) === 'warn',
          nextSetText: doneLog && !res.sub && !res.detach && !deload ? nextSetText(res, week) : '',
          nextStage: res.nextStage, nextWeight: fmtW(res.barNext != null ? res.barNext : res.nextWeight), stageChanged: res.nextStage !== st.stage,
          delta: res.delta > 0 ? '+' + fmtW(res.delta) : res.delta < 0 ? fmtW(res.delta) : '±0', boost: !!res.boost, adaptNote: res.adaptNote || '',
          e1rm: res.e1rm ? fmtW(Math.round(res.e1rm * 10) / 10) : '', volume: Math.round(res.volume), sub: !!res.sub, origName: res.origName || ''
        } : null
      };
    });
    var cyc = cycleOf(week, P);
    var curProg = progressionOf(db);
    var continuous = isContinuousPlan(P);
    var deloadTip = '';
    if (deload) {
      if (curProg.id === 'gzclp') deloadTip = 'T1 −50% · T2 −40% · T3 少 1 组';
      else if (curProg.id === 'w531') deloadTip = '第 4 周减载 · 40% / 50% / 60% 恢复周';
      else deloadTip = '减载周 · 降低工作负荷，促进身体恢复';
    }
    var isNextWeek = !opts.recordId && !locked && isNextWeekSession(db, full, week, opts.date || today());
    return {
      progression: curProg.id, progressionName: curProg.name, continuous: continuous,
      day: dayId, dayName: day.name, week: week, totalWeeks: P.totalWeeks, recommended: rec.day,
      cycle: continuous ? 1 : cyc.cycle, weekInCycle: continuous ? week : cyc.wc, weeksPerCycle: cyc.N, weekText: weekText(week, P),
      isNextWeek: isNextWeek,
      deload: deload, deloadSuggest: deloadSuggest, deloadTip: deloadTip, items: items, filled: filled, total: total,
      days: round.days.map(function (d) { return { id: d.id, name: d.name, done: d.done, rec: !d.done && d.id === rec.day }; }),
      round: { week: round.week, done: round.done, total: round.total, leftText: round.leftText, left: round.left.length, nextWeek: round.week + 1, nextWeekText: weekText(round.week + 1, P), pct: Math.round(round.done / round.total * 100) },
      locked: !!locked, lockedInfo: lockedInfo,
      editing: !!opts.recordId
    };
  }

  // ---------- 视图模型：计划页（GZCLP 按连续周窗口展示；其他周期计划按轮展示） ----------
  function buildPlan(db, opts) {
    if (!db.days.length) return { days: [], overview: [], rows: [], next: null };
    opts = opts || {};
    var P = db.params, rp = replay(db), rec = recommend(db, rp);
    var curProg = progressionOf(db), continuous = isContinuousPlan(P);
    var N = !P.__rounds && curProg.id === 'gzclp' ? 8 : cycleLen(P);
    var byDayWeek = {};
    rp.sessions.forEach(function (s) { byDayWeek[s.rec.day + '_' + s.week] = s; });
    // 已产生数据的最大绝对周 & 当前页/轮
    var maxDoneWeek = Math.max.apply(null, [0].concat(db.days.map(function (d) { return rp.counts[d.id] || 0; })));
    var curCycle = Math.ceil(rec.week / N);
    var dataCycle = Math.ceil(Math.max(maxDoneWeek, 1) / N);
    var maxCycle = Math.max(curCycle, dataCycle) + (continuous ? 0 : 2);
    var cycle = Math.min(Math.max(opts.cycle || curCycle, 1), maxCycle);
    var base = (cycle - 1) * N + 1;
    var rows = [];
    for (var i = 0; i < N; i++) {
      var w = base + i;
      var cells = db.days.map(function (d) {
        var key = d.id + '_' + w, s = byDayWeek[key], t1 = d.slots[0];
        if (s) {
          var it = s.items[0];
          var doneW = it.inputMode === 'cardio' ? ((it.minutes != null ? it.minutes : it.input) + ' 分钟') : fmtW(it.deload ? it.dWeight : it.weight);
          if (it.equip === '自重') doneW = it.workReps > 0 ? it.workReps + ' 次' : '自重';
          if (it.judgment === '跳过') doneW = '跳过';
          return { day: d.id, week: w, status: 'done', date: s.rec.date ? s.rec.date.slice(5) : '', dateShort: shortMonthDay(s.rec.date), recordId: s.rec.id,
            w: doneW, isCardio: it.inputMode === 'cardio', j: it.judgment, color: JUDGE_COLORS[it.judgment] || '#6C6C70', deload: !!s.rec.deload };
        }
        var cnt = rp.counts[d.id] || 0, ahead = w - cnt - 1; // 0 = 下一次
        var nwT1 = cnt + 1, efT1 = effectiveSlot(db, t1, nwT1, rp.hist), progT1 = progressionOf(db, efT1.slot);
        var st = startState(t1, rp.states[t1.id], efT1, nwT1, progT1), proj;
        // 只投影计划规定的阶段变化；未来是否达标、加重不作假设。
        if (t1.blocks && ahead > 0) {
          for (var boundary = Math.ceil(nwT1 / 4) * 4 + 1; boundary <= w; boundary += 4) {
            efT1 = effectiveSlot(db, t1, boundary, rp.hist);
            st = startState(t1, st, efT1, boundary, progT1);
          }
        }
        if (t1.prog === 'cardio') {
          return { day: d.id, week: w, status: (d.id === rec.day && ahead === 0) ? 'next' : (ahead === 0 && w === rec.week ? 'ready' : 'todo'),
            w: st.stage || (((t1.scheme && t1.scheme.minutes) || 20) + ' 分钟'), isCardio: true, j: ahead === 0 ? '计划' : '理想', color: '#6C6C70', deload: false };
        }
        if (t1.prog === 'w531') {
          var waveN = ((w - 1) % 4) + 1, pctW = { 1: 0.85, 2: 0.9, 3: 0.95, 4: 0.6 }[waveN];
          var tmW = st.weight + (t1.scheme.step || 0) * Math.max(0, Math.floor((w - 1) / 4) - Math.floor(cnt / 4));
          proj = ceilTo(tmW * pctW, (t1.scheme && t1.scheme.inc) || 2.5);
        } else if (t1.prog === 'linear') {
          proj = st.weight + (t1.scheme.step || 0) * Math.max(0, w - cnt - 1);
        } else if (t1.scheme && t1.scheme.gbr && ahead > 0) {
          var ramp = cycleOf(nwT1, P).wc <= 2;
          var target = ramp ? st.blockTarget || t1.scheme.blockTarget : st.weight;
          proj = gbrWeight(efT1.slot, target, cycleOf(w, P).wc, P);
        } else if (t1.prog) {
          proj = st.weight;
        } else {
          // 理想推演：每次正常训练都加重；减载周不推进
          var adds = 0;
          for (var k = cnt + 1; k < w; k++) if (!isDeloadWeek(k, P)) adds++;
          proj = st.weight + ((P.steps && P.steps[t1.step]) || 0) * adds;
          if (isDeloadWeek(w, P)) proj = roundTo(proj * 0.5, P.rounding);
        }
        return { day: d.id, week: w, status: (d.id === rec.day && ahead === 0) ? 'next' : (ahead === 0 && w === rec.week ? 'ready' : 'todo'),
          w: equipOf(efT1.slot.name, efT1.slot.equip) === '自重' ? '自重' : trialLabel(pendingTrial(t1, st, efT1, rp.hist), fmtW(fix(proj))), j: ahead === 0 ? '计划' : '理想', color: '#6C6C70', deload: isDeloadWeek(w, P) };
      });
      rows.push({ week: w, wc: i + 1, deload: isDeloadWeek(w, P), cells: cells });
    }
    var loadMode = { fixedDumbbells: fixedDumbbellMode(db) };
    var overview = db.days.map(function (d) {
      var nw = (rp.counts[d.id] || 0) + 1;
      var snapW = snapWeightsForDay(db, d, rp.states, nw, rp.hist);
      return { day: d.id, name: d.name, slots: d.slots.map(function (s0) {
        var ef = effectiveSlot(db, s0, nw, rp.hist), s = ef.slot;
        var st = startState(s0, rp.states[s0.id], ef, nw, progressionOf(db, s0)), last = null;
        for (var i = rp.sessions.length - 1; i >= 0; i--) {
          if (rp.sessions[i].rec.day === d.id) {
            var f = rp.sessions[i].items.filter(function (x) { return x.slotId === s.id; })[0];
            if (f && f.judgment !== '跳过' && !f.sub && f.name === s.name) { last = f; break; }
          }
        }
        var start = ef.change ? ef.change.weight : initWeight(s, P);
        var showW = st.weight;
        if (s.prog === 'w531') {
          var wkOv = ((nw - 1) % 4) + 1, pctOv = { 1: 0.85, 2: 0.9, 3: 0.95, 4: 0.6 }[wkOv];
          showW = ceilTo(st.weight * pctOv, (s.scheme && s.scheme.inc) || 2.5);
        } else if (s.scheme && s.scheme.link && snapW[s.scheme.link] != null) {
          showW = ceilTo(snapW[s.scheme.link] * (s.scheme.pct || 0.5), (s.scheme && s.scheme.inc) || 2.5);
        }
        var eqOv = equipOf(s.name, s.equip), rkOv = slotRole(s);
        return { id: s.id, changed: !!ef.change, adjusted: !!st.adjusted, role: rkOv, badge: slotBadge(s), roleColor: ROLE_COLORS[rkOv], name: s.name, stage: st.stage, isCardio: s.prog === 'cardio', isBW: eqOv === '自重', unitText: unitOf(eqOv), weight: s.prog === 'cardio' ? st.stage : fmtW(showW),
          trial: pendingTrial(loadSlot(db, s, loadMode), st, ef, rp.hist),
          gain: last && s.prog !== 'cardio' && !(s.trialKind === 'onsite' && !start) && st.weight - start > 0 ? '+' + fmtW(fix(st.weight - start)) : '', fail: st.fail,
          last: last ? last.judgment : '—', lastColor: last ? JUDGE_COLORS[last.judgment] : '#C7C7CC' };
      }) };
    });
    var done = rp.sessions.length, nd = db.days.length;
    // 本轮进度（周期计划）与本周进度（GZCLP 连续模式）
    var curBase = (curCycle - 1) * N + 1;
    var cycDone = rp.sessions.filter(function (s) { return s.week >= curBase && s.week < curBase + N; }).length;
    var cycPlanned = N * nd;
    var weekDone = rp.sessions.filter(function (s) { return s.week === rec.week; }).length;
    var weekProgress = Math.min(100, Math.round(weekDone / Math.max(1, nd) * 100));
    var recCyc = cycleOf(rec.week, P);
    var rot = buildRotation(db, cycle, rp);
    var cycleText = continuous ? ('第 ' + base + '–' + (base + N - 1) + ' 周') : ('第 ' + cycle + ' 轮');
    if (P.__rounds) cycleText = N === 1 ? weekText(base, P) : '第 ' + base + '–' + (base + N - 1) + ' 轮';
    return { progression: curProg.id, progressionName: curProg.name, continuous: continuous, mainLabel: roleLabel(curProg.id, 'main'), assistLabel: roleLabel(curProg.id, 'assist'), rotation: rot, rows: rows, overview: overview, days: db.days.map(function (d) { return { id: d.id, name: d.name }; }),
      done: done, planned: P.__rounds ? null : P.totalWeeks * nd, progress: P.__rounds ? weekProgress : Math.min(100, Math.round(done / (P.totalWeeks * nd) * 100)),
      cycle: cycle, curCycle: curCycle, maxCycle: maxCycle, weeksPerCycle: N,
      cycleText: cycleText, isCurCycle: cycle === curCycle, isFuture: !continuous && cycle > curCycle,
      canPrev: cycle > 1, canNext: cycle < maxCycle,
      weekDone: weekDone, weekPlanned: nd, weekProgress: weekProgress,
      cycleDone: cycDone, cyclePlanned: cycPlanned, cycleProgress: Math.min(100, Math.round(cycDone / cycPlanned * 100)),
      next: { day: rec.day, week: rec.week, name: dayById(db, rec.day).name, deload: isDeloadWeek(rec.week, P),
        cycle: continuous ? 1 : recCyc.cycle, weekInCycle: continuous ? rec.week : recCyc.wc, weekText: weekText(rec.week, P),
        isNextWeek: isNextWeekSession(db, rp, rec.week, opts.date || today()) } };
  }

  // ---------- 视图模型：某一轮的动作编排（计划页展示 / 结算提示 / 设置页预览共用） ----------
  function buildRotation(db, cycle, rp) {
    var P = db.params; rp = rp || replay(db);
    var cur = cycleOf(recommend(db, rp).week, P).cycle;
    cycle = Math.max(1, cycle || cur);
    var curProg = progressionOf(db);
    var isGZ = curProg.id === 'gzclp';
    var plan = isGZ && !P.__rounds ? planCycles(db, cycle) : null;
    var act = plan ? plan.actual[cycle] : null;
    var prev = (plan && cycle > 1) ? plan.actual[cycle - 1] : null;
    var changed = 0;
    var isCur = cycle === cur;
    var days = db.days.map(function (d) {
      var items = {};
      if (isCur) buildTrain(db, { day: d.id, deload: false }).items.forEach(function (it) { items[it.slotId] = it; });
      return { id: d.id, name: d.name, slots: d.slots.map(function (s) {
        var it0 = items[s.id];
        var ef = effectiveSlot(db, s, isGZ ? cycleStartWeek(cycle, P) : 1, rp.hist);
        var name = it0 ? it0.name : (act && act[s.id] ? act[s.id] : ef.slot.name);
        var eq = equipOf(name, s.equip);
        var def = isGZ ? ROTATION[s.id] : null;
        var b = slotBadge(s, curProg.id), rk = slotRole(s);
        var roleDesc = isGZ ? (rk === 'main' ? 'T1 · 主项' : (def ? def.role : b)) : (b + ' · ' + (s.prog === 'cardio' ? '有氧' : s.prog === 'linear' ? '线性加重' : s.prog === 'w531' ? '5/3/1波浪' : isPhatSpeed(s) ? schemeText(s) : s.prog === 'fixed' ? 'BBB固定' : '双重进阶'));
        var pv = prev ? prev[s.id] : '';
        var isNew = isGZ && !!prev && name !== pv;
        if (isNew) changed++;
        return {
          id: s.id, role: rk, badge: b, name: name, equip: eq, prev: pv, isNew: isNew,
          locked: isGZ ? !rotationOn(P, s) : false, fixed: isGZ && rk === 'main',
          roleDesc: roleDesc, why: def ? def.why : '', startW: '',
          cur: it0 ? ((it0.canAdjust || it0.inputType === 'wave') ? it0.weightText + ' ' + it0.unitText : (s.prog === 'cardio' ? it0.weightText + ' 分钟' : '自重')) + ' · ' + it0.repsText : ''
        };
      }) };
    });
    return {
      cycle: cycle, curCycle: cur, enabled: false, changed: changed, total: isGZ ? rotationSlots(db).length : 0,
      isFuture: cycle > cur, isCur: isCur, days: days, principles: []
    };
  }

  // ---------- 视图模型：数据统计（多计划统一底座，规范见 docs/trend-data-spec.md） ----------
  var PROGRESS_JUDGMENTS = { '加重': 1, '纪录': 1, '建议负重': 1 };
  var WARN_JUDGMENTS = { '建议降阶': 1, '降阶': 1, '退阶': 1, '重置': 1, '减轻': 1, '未完成': 1 };

  /**
   * 统一判定语义分类（趋势与复盘单一事实源）：
   *   progress : 加重 / 纪录 / 建议负重
   *   steady   : 完成 / 非失败保持 / 计划内减载
   *   warn     : 建议降阶 / 降阶 / 退阶 / 重置 / 减轻 / 未完成 / 非计划减载(线性卸重) / 线性失败保持
   *   skip     : 跳过 / 替换 / 空判定
   */
  function classifyJudgment(it, isSessionDeload) {
    if (!it) return 'skip';
    var j = it.judgment != null ? it.judgment : it.j;
    if (!j || j === '跳过' || j === '替换') return 'skip';
    var plannedDeload = !!(it.deload || isSessionDeload);
    if (j === '减载') return plannedDeload ? 'steady' : 'warn';
    if (PROGRESS_JUDGMENTS[j]) return 'progress';
    if (WARN_JUDGMENTS[j]) return 'warn';
    if (j === '保持' && it.inputMode === 'linear' && Number(it.nextFail) > 0) return 'warn';
    return 'steady';
  }

  /** 单槽位达标判定：非 skip、非整节计划减载时，归属 progress 或 steady 即达标。返回 null 表示不计入分母。 */
  function isHitOk(it, isSessionDeload) {
    if (!it || it.deload) return null;
    var sem = classifyJudgment(it, isSessionDeload);
    if (sem === 'skip') return null;
    return sem === 'progress' || sem === 'steady';
  }

  /** 从当前计划的实际槽位推导能力画像与动态角色显示名，消除模板 ID / 进阶 ID 特判。 */
  function derivePlanProfile(db, rp) {
    rp = rp || replay(db);
    var pid = progressionOf(db).id;
    var roleBadge = {}, roleHas = {};
    var hasStrength = false, hasWeighted = false, hasBodyweight = false, hasCardio = false;
    (db.days || []).forEach(function (d) {
      var nw = ((rp.counts && rp.counts[d.id]) || 0) + 1;
      (d.slots || []).forEach(function (s0) {
        var ef = effectiveSlot(db, s0, nw, rp.hist);
        var s = (ef && ef.slot) || s0;
        var eq = equipOf(s.name, s.equip);
        var rk = slotRole(s);
        var isCardio = s.prog === 'cardio' || eq === '有氧' || rk === 'cardio';
        if (isCardio) {
          hasCardio = true;
          return;
        }
        hasStrength = true;
        if (eq === '自重') hasBodyweight = true;
        else hasWeighted = true;
        if (!roleHas[rk]) {
          roleHas[rk] = 1;
          roleBadge[rk] = slotBadge(s, pid);
        }
      });
    });
    var roles = ['main', 'assist', 'accessory'].filter(function (rk) { return !!roleHas[rk]; }).map(function (rk) {
      return { key: rk, label: roleBadge[rk] || roleLabel(pid, rk), color: ROLE_COLORS[rk] || '#2D8A5B' };
    });
    var mode = hasCardio && !hasStrength ? 'cardio'
      : hasStrength && hasCardio ? 'hybrid'
      : hasStrength && !hasWeighted ? 'bodyweight'
      : 'strength';
    var roleLabels = {
      main: roleBadge.main || roleLabel(pid, 'main'),
      assist: roleBadge.assist || roleLabel(pid, 'assist'),
      accessory: roleBadge.accessory || roleLabel(pid, 'accessory'),
      cardio: '有氧'
    };
    return {
      progression: pid,
      continuous: isContinuousPlan(db && db.params),
      mode: mode,
      hasStrength: hasStrength,
      hasWeighted: hasWeighted,
      hasBodyweight: hasBodyweight,
      hasCardio: hasCardio,
      roles: roles,
      roleLabels: roleLabels
    };
  }

  /**
   * 发现当前计划的可估算 e1RM 核心槽位（优先 main，若无负重主项则依次回退至 assist / accessory）。
   * 按 s.lift || ('ex:' + effectiveName) 去重聚合，避免非四大项多日核心动作拆成重复 Tab；排除自重与有氧。
   */
  function liftSlots(db, rp) {
    var map = {};
    rp = rp || replay(db);
    var days = db.days || [];
    var targetRole = null;
    ['main', 'assist', 'accessory'].some(function (roleKey) {
      var found = days.some(function (d) {
        var nw = ((rp.counts && rp.counts[d.id]) || 0) + 1;
        return (d.slots || []).some(function (s0) {
          var s = effectiveSlot(db, s0, nw, rp.hist).slot;
          if (!s || slotRole(s) !== roleKey || s.prog === 'cardio') return false;
          var eq = equipOf(s.name, s.equip);
          return eq !== '自重' && eq !== '有氧';
        });
      });
      if (found) { targetRole = roleKey; return true; }
      return false;
    });
    if (!targetRole) return map;
    days.forEach(function (d) {
      var nw = ((rp.counts && rp.counts[d.id]) || 0) + 1;
      (d.slots || []).forEach(function (s0) {
        var s = effectiveSlot(db, s0, nw, rp.hist).slot;
        if (!s || slotRole(s) !== targetRole || s.prog === 'cardio') return;
        var eq = equipOf(s.name, s.equip);
        if (eq === '自重' || eq === '有氧') return;
        var nm = s.name;
        var key = s.lift || ('ex:' + nm);
        var prog = progressionOf(db, s);
        var amrap = !!(prog && prog.amrapLast && prog.amrapLast(targetRole, s));
        if (!map[key]) {
          map[key] = { slot: s, day: d, name: nm, equip: eq, role: targetRole, isAmrap: amrap, slotIds: [s.id], days: [d.id] };
        } else {
          if (map[key].slotIds.indexOf(s.id) < 0) map[key].slotIds.push(s.id);
          if (map[key].days.indexOf(d.id) < 0) map[key].days.push(d.id);
          if (amrap) map[key].isAmrap = true;
        }
      });
    });
    return map;
  }

  // 只读统计：进阶回放可能按整项处方推算，不能用它补齐部分完成的实记组。
  // 没有组明细的旧记录保留原先的整项容量与次数，但不推测做了几组。
  function recordWork(it, entry, bw) {
    if (!entry || entry.skip) return { sets: 0, reps: 0, volume: 0 };
    var groups = Array.isArray(entry.groups) && entry.groups.length ? entry.groups : null;
    var rows = groups || entry.sets;
    if (!Array.isArray(rows) || !rows.length) {
      return { sets: null, reps: Number(it.workReps) || 0, volume: Number(it.volume) || 0 };
    }
    var body = equipOf(it.name, it.equip) === '自重';
    var factor = loadFactor(it.name, it.equip);
    var sets = 0, reps = 0, volume = 0;
    rows.forEach(function (row, i) {
      var n = Number(groups ? row && row.reps : row);
      if (!(n > 0)) return;
      sets++;
      reps += n;
      var w = it.deload ? it.dWeight : it.weight;
      if (body) w = bw;
      else if (groups && row.weight != null && row.weight !== '') w = row.weight;
      else if (it.loads && it.loads[i]) w = it.loads[i].weight;
      if (w > 0) volume += w * n * factor;
    });
    return { sets: sets, reps: reps, volume: fix(volume) };
  }

  // 训练档案与单计划统计使用同一日界、同一有效训练条件。不影响进阶回放。
  function trainingAge(date, end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return -1;
    var time = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(time) || time > end || new Date(time).toISOString().slice(0, 10) !== date) return -1;
    return (end - time) / 86400000;
  }

  function recordActivity(it, rec) {
    var entry = (rec.entries || {})[it.slotId];
    if (!entry || entry.skip) return null;
    if (it.inputMode === 'cardio' || equipOf(it.name, it.equip) === '有氧') {
      var minutes = Number(it.minutes != null ? it.minutes : it.input);
      return minutes > 0 && Number.isFinite(minutes) && it.judgment !== '跳过' ? { minutes: minutes } : null;
    }
    var work = recordWork(it, entry, rec.bw);
    var judged = it.judgment !== '跳过' && entryHasData(entry, rec.deload);
    if (work.sets === 0 || (work.sets === null && !judged)) return null;
    work.judgment = judged ? classifyJudgment(it, rec.deload) : 'skip';
    return work;
  }

  // 同名动作的单只/总重、末组/总次数不具有可比性。榜单和动作详情共用这一口径。
  function recordMetric(it, entry) {
    var eq = equipOf(it.name, it.equip);
    if (it.inputMode === 'cardio' || eq === '有氧') {
      return { kind: 'cardio', basis: '最长时长', unit: '分钟', value: Number(it.minutes != null ? it.minutes : it.input) || 0 };
    }
    if (eq === '自重') {
      var total = (!it.inputMode && normalizeRole(it.role, eq) === 'assist') || it.inputMode === 'sets' || it.inputMode === 'fixed';
      var work = recordWork(it, entry);
      return { kind: 'bw', basis: total ? '总次数' : '末组', unit: '次',
        value: work.sets === 0 ? 0 : Number(total ? work.reps : it.input) || 0 };
    }
    var weight = Number(it.weight) || 0;
    if (entry && Array.isArray(entry.groups) && entry.groups.length) {
      weight = entry.groups.reduce(function (best, g) {
        return g && g.reps > 0 ? Math.max(best, g.weight != null ? Number(g.weight) || 0 : weight) : best;
      }, 0);
    } else if (it.workReps === 0) weight = 0;
    return { kind: 'weight', basis: '最高重量', unit: unitOf(eq), value: weight };
  }

  function buildStats(db, rp, asOf, options) {
    if (!db.days.length) return { profile: null, sessions: [], volume: { stacks: [] } };
    rp = rp || replay(db);
    var P = db.params || {}, S = rp.sessions;
    var end = Date.parse((asOf || today()) + 'T00:00:00Z');
    var sessions = 0, lastTrainingDate = '';
    // 仅复盘页需要完整时间轴。复用同一轮有效训练、容量和达标判定，不逐日重放档案。
    var timeline = options && options.timeline ? [] : null;
    // 计划切换只读所选回放。两个等长窗口按实际日期分组，不按训练轮次推算。
    var periods = [0, 1].map(function () {
      return { sessions: 0, volumeKg: 0, reps: 0, cardioMinutes: 0 };
    });
    var profile = derivePlanProfile(db, rp);
    var judged = { '加重': 0, '纪录': 0, '建议负重': 0, '完成': 0, '保持': 0, '减轻': 0, '减载': 0, '未完成': 0, '建议降阶': 0, '降阶': 0, '退阶': 0, '重置': 0 };
    var roleStat = { main: { n: 0, ok: 0 }, assist: { n: 0, ok: 0 }, accessory: { n: 0, ok: 0 }, cardio: { n: 0, ok: 0 } };
    var allHitN = 0, allHitOk = 0, accessoryAdd = 0, totalVol = 0, reps = 0;
    var ups = 0, warns = 0, cardioMinutes = 0, cardioSessions = 0;
    var loads = {};
    S.forEach(function (s) {
      var age = trainingAge(s.rec.date, end), trained = false;
      if (age < 0) return;
      var judgedBefore = allHitN;
      var period = periods[Math.floor(age / 28)];
      var load = loads[s.week] || (loads[s.week] = { main: 0, assist: 0, accessory: 0, cardio: 0 });
      var sessDeload = !!s.rec.deload;
      s.items.forEach(function (it) {
        if (judged[it.judgment] !== undefined) judged[it.judgment] += 1;
        var sem = classifyJudgment(it, sessDeload);
        if (sem === 'progress') ups += 1;
        if (sem === 'warn') warns += 1;
        var rk = it.inputMode === 'cardio' ? 'cardio' : normalizeRole(it.role, it.equip);
        var work = recordActivity(it, s.rec);
        if (work) trained = true;
        if (work && work.minutes) {
          if (period) period.cardioMinutes += work.minutes;
          load.cardio += work.minutes;
          cardioMinutes += work.minutes;
          cardioSessions++;
        } else if (work) {
          if (period) {
            period.volumeKg += work.volume;
            period.reps += work.reps;
          }
          load[rk] += work.volume;
          totalVol += work.volume;
          reps += work.reps;
        }
        if (it.deload || sem === 'skip') return;
        var ok = isHitOk(it, sessDeload);
        if (ok !== null) {
          allHitN += 1;
          if (ok) allHitOk += 1;
          var statKey = roleStat[rk] ? rk : 'accessory';
          roleStat[statKey].n += 1;
          if (ok) roleStat[statKey].ok += 1;
        }
        if (rk === 'accessory' && (it.judgment === '加重' || it.judgment === '建议负重')) accessoryAdd++;
      });
      if (trained) {
        sessions++;
        lastTrainingDate = s.rec.date;
        if (period) period.sessions++;
      }
      // 零次未完成可能参与判定，但不能多算一次训练或一次出勤。
      if (timeline && (trained || allHitN > judgedBefore)) {
        var snapshot = {
          date: s.rec.date, sessions: sessions, volumeKg: fix(totalVol), reps: reps, cardioMinutes: cardioMinutes,
          judgedOnly: lastTrainingDate !== s.rec.date,
          rate: allHitN ? Math.round(allHitOk / allHitN * 100) : null
        };
        var last = timeline[timeline.length - 1];
        if (last && last.date === snapshot.date) timeline[timeline.length - 1] = snapshot;
        else timeline.push(snapshot);
      }
    });
    var recentSessions = periods[0].sessions;
    var pieSum = Object.keys(judged).reduce(function (a, k) { return a + judged[k]; }, 0);
    var pie = Object.keys(judged).filter(function (k) { return judged[k] > 0; }).map(function (k) {
      return { label: k, value: judged[k], color: JUDGE_COLORS[k], pct: Math.round(judged[k] / pieSum * 100) };
    });

    // 每周容量与有氧时长（按循环周）
    var maxWeek = 0; S.forEach(function (s) { maxWeek = Math.max(maxWeek, s.week); });
    var weeks = Math.max(maxWeek, 1);
    var totalWeeks = Math.max(Number(P.totalWeeks) || 0, weeks, 1);
    var labels = [], volByRole = { main: [], assist: [], accessory: [] }, cardioByWeek = [];
    for (var w = 1; w <= totalWeeks; w++) {
      labels.push(P.__rounds ? w + '轮' : 'W' + w);
      var weekLoad = loads[w] || {};
      volByRole.main.push(Math.round(weekLoad.main || 0));
      volByRole.assist.push(Math.round(weekLoad.assist || 0));
      volByRole.accessory.push(Math.round(weekLoad.accessory || 0));
      cardioByWeek.push(Math.round(weekLoad.cardio || 0));
    }
    var windowStart = 0, windowEnd = totalWeeks;
    if (totalWeeks > 12) {
      var activeEnd = Math.max(maxWeek + 1, 8);
      windowEnd = Math.min(totalWeeks, Math.max(activeEnd, 12));
      windowStart = Math.max(0, windowEnd - 12);
    }

    // e1RM + 周峰值线性回归（每个可估算主项，同周多练取峰值，跨 >=2 周才回归）
    var lifts = liftSlots(db, rp), e1 = [];
    Object.keys(lifts).forEach(function (k) {
      var info = lifts[k], pts = [];
      S.forEach(function (s) {
        s.items.forEach(function (it) {
          if (info.slotIds.indexOf(it.slotId) >= 0 && !it.deload && !it.waveDeload && it.judgment !== '跳过' && !it.sub && it.name === info.name) {
            if (it.e1rm) pts.push([s.week, it.e1rm, s.rec.date]);
          }
        });
      });
      var best = null; pts.forEach(function (p) { if (!best || p[1] > best[1]) best = p; });
      var weekPeaks = [], series = [];
      for (var i = 1; i <= totalWeeks; i++) {
        var weekPts = pts.filter(function (p) { return p[0] === i; });
        var hit = null;
        weekPts.forEach(function (p) { if (!hit || p[1] > hit[1]) hit = p; });
        if (hit) {
          var v = fix(hit[1]);
          series.push(v);
          weekPeaks.push([i, v]);
        } else {
          series.push(null);
        }
      }
      var reg = weekPeaks.length >= 2 ? linreg(weekPeaks) : null;
      var regLine = [];
      for (var j = 1; j <= totalWeeks; j++) regLine.push(reg ? fix(reg.predict(j)) : null);
      var oneRM = P.oneRM && (k in P.oneRM) ? P.oneRM[k] : null;
      var equip = info.equip || equipOf(info.name, info.slot && info.slot.equip);
      var dayList = info.days.join(' / ');
      var srcText = info.isAmrap ? '末组记录' : '最佳工作组';
      e1.push({
        key: k, name: info.name, day: info.day.id, days: info.days.slice(), isAmrap: info.isAmrap,
        equip: equip, unit: unitOf(equip), series: series, regLine: regLine,
        n: pts.length, weeksN: weekPeaks.length, hasReg: !!reg,
        best: best ? fmtW(Math.round(best[1] * 10) / 10) : '—', bestDate: best ? best[2] : '',
        slope: reg ? (reg.slope >= 0 ? '+' : '') + reg.slope.toFixed(2) : '—',
        r2: reg ? reg.r2.toFixed(2) : '—',
        predict: reg ? fmtW(Math.round(reg.predict(totalWeeks) * 10) / 10) : '—',
        oneRM: oneRM, vs1RM: best && oneRM ? Math.round((best[1] / oneRM - 1) * 1000) / 10 : null,
        emptyHint: '每次 ' + dayList + ' 的' + srcText + '会估算一次 1RM，至少跨 2 个训练' + (P.__rounds ? '轮' : '周') + '才能画出趋势线',
        sampleTip: weekPeaks.length < 2 ? '至少跨越 2 个训练' + (P.__rounds ? '轮' : '周') + '才能回归趋势' : weekPeaks.length < 4 ? '样本较少，趋势仅供参考' : ''
      });
    });

    // 每个训练日各负重动作的每周重量（剔除有氧/自重/减载与跨永久换动作历史，过滤纯有氧日）
    var weightTrend = [];
    (db.days || []).forEach(function (d) {
      var cnt = rp.counts[d.id] || 0;
      var cols = [];
      var unitsSeen = {};
      (d.slots || []).forEach(function (s, si) {
        var ef = effectiveSlot(db, s, cnt + 1, rp.hist);
        var curSlot = (ef && ef.slot) || s;
        var eq = equipOf(curSlot.name, curSlot.equip);
        if (curSlot.prog === 'cardio' || eq === '有氧' || eq === '自重') return;
        var arr = [];
        for (var w2 = 1; w2 <= totalWeeks; w2++) arr.push(null);
        S.forEach(function (s2) {
          if (s2.rec.day !== d.id) return;
          var it = null;
          for (var ii = 0; ii < s2.items.length; ii++) { if (s2.items[ii].slotId === s.id) { it = s2.items[ii]; break; } }
          if (!it) it = s2.items[si];
          if (!it || it.sub || it.deload || it.waveDeload || it.judgment === '跳过' || it.inputMode === 'cardio') return;
          if (it.name !== curSlot.name) return;
          if (Number(it.weight) > 0) arr[s2.week - 1] = it.weight;
        });
        if (cnt < arr.length) {
          var nextSt = startState(s, rp.states[s.id], ef, cnt + 1, progressionOf(db, curSlot));
          var nextW = nextSt.weight;
          if (curSlot.prog === 'w531') nextW = waveTop(nextSt.weight, cnt + 1, (curSlot.scheme && curSlot.scheme.inc) || 2.5);
          else if (curSlot.scheme && curSlot.scheme.link && rp.states[curSlot.scheme.link]) nextW = ceilTo(rp.states[curSlot.scheme.link].weight * (curSlot.scheme.pct || 0.5), (curSlot.scheme && curSlot.scheme.inc) || 2.5);
          if (Number(nextW) > 0 && !(curSlot.prog === 'w531' && waveWeek(cnt + 1) === 4)) arr[cnt] = nextW;
        }
        var u = unitOf(eq);
        unitsSeen[u] = 1;
        cols.push({ name: curSlot.name, role: slotRole(curSlot), badge: slotBadge(curSlot, profile.progression), equip: eq, unit: u, data: arr });
      });
      if (!cols.length) return;
      var mixedUnit = Object.keys(unitsSeen).length > 1;
      cols.forEach(function (col) {
        col.legend = mixedUnit && col.unit !== 'kg' ? (col.name + ' (' + col.unit.replace('kg ', '') + ')') : col.name;
      });
      weightTrend.push({ day: d.id, name: d.name, cols: cols, nextIdx: cnt });
    });

    // 体重
    var bw = S.filter(function (s) { return s.rec.bw; }).map(function (s) { return { date: s.rec.date, v: Number(s.rec.bw) }; });

    // 全模态个人最佳纪录（负重：最高重量+真实单位；自重：最佳次数；有氧：最长分钟）
    var prMap = Object.create(null), prs = [];
    S.forEach(function (s2) {
      if (trainingAge(s2.rec.date, end) < 0) return;
      s2.items.forEach(function (it) {
        var entry = (s2.rec.entries || {})[it.slotId];
        if (!entryHasData(entry, s2.rec.deload) || it.deload || it.waveDeload || it.judgment === '跳过') return;
        var eq = equipOf(it.name, it.equip);
        var metric = recordMetric(it, entry), kind = metric.kind, val = metric.value;
        var itRole = kind === 'cardio' ? 'cardio' : normalizeRole(it.role, eq);
        if (!(val > 0)) return;
        var key = it.name + '|' + metric.unit + '|' + metric.basis;
        var cur = prMap[key];
        if (!cur || val > cur.val) {
          prMap[key] = {
            key: key, name: it.name, kind: kind, equip: eq, unit: metric.unit, basis: metric.basis,
            val: val, previous: cur && cur.recordId === s2.rec.id ? cur.previous : (cur ? cur.val : null),
            recordId: s2.rec.id, role: itRole, badge: it.badge || roleLabel(profile.progression, itRole),
            day: s2.rec.day, date: s2.rec.date
          };
        }
      });
    });
    Object.keys(prMap).forEach(function (key) {
      var x = prMap[key];
      prs.push({
        day: x.day, role: x.role, badge: x.badge, roleColor: ROLE_COLORS[x.role] || '#6B7280',
        key: key, name: x.name, kind: x.kind, equip: x.equip, unit: x.unit, basis: x.basis,
        previous: x.previous, recordId: x.recordId, fullDate: x.date,
        w: x.kind === 'weight' ? fmtW(x.val) : String(Math.round(x.val)), wn: x.val, date: x.date.slice(5)
      });
    });
    prs.sort(function (a, b) {
      var ra = ROLE_RANK[a.role] || 9, rb = ROLE_RANK[b.role] || 9;
      if (ra !== rb) return ra - rb;
      return b.wn - a.wn;
    });

    // 指标汇总与 4 卡自适应 KPI 契约
    var round = P.__rounds ? roundInfo(db, rp) : null;
    var rateOf = function (st) { return st && st.n ? Math.round(st.ok / st.n * 100) : null; };
    var roleRates = {
      main: rateOf(roleStat.main),
      assist: rateOf(roleStat.assist),
      accessory: rateOf(roleStat.accessory),
      cardio: rateOf(roleStat.cardio)
    };
    var overallRate = allHitN ? Math.round(allHitOk / allHitN * 100) : null;
    var volText = totalVol >= 1000 ? (totalVol / 1000).toFixed(1) + ' t' : Math.round(totalVol) + ' kg';
    var avgCardio = cardioSessions ? Math.round(cardioMinutes / cardioSessions) : 0;

    var card1 = {
      key: 'sessions', label: '训练次数', value: String(sessions), unit: '次',
      sub: round ? weekText(round.week, P) + ' · ' + round.done + '/' + round.total : '近 4 周训练 ' + recentSessions + ' 次'
    };
    var card2;
    if (profile.mode === 'cardio') {
      card2 = {
        key: 'cardio', label: '累计有氧', value: String(Math.round(cardioMinutes)), unit: '分钟',
        sub: cardioSessions ? ('均 ' + avgCardio + ' 分钟 / 次') : '完成有氧后统计'
      };
    } else if (profile.mode === 'bodyweight' && !(totalVol > 0)) {
      card2 = {
        key: 'reps', label: '累计次数', value: String(reps), unit: '次',
        sub: '记体重后自动算吨位'
      };
    } else {
      card2 = {
        key: 'volume', label: '累计容量', value: volText, unit: '',
        sub: profile.hasCardio ? (reps + ' 次 · 有氧 ' + Math.round(cardioMinutes) + ' 分钟') : (reps + ' 次')
      };
    }
    var card3 = profile.mode === 'cardio'
      ? {
          key: 'progress', label: '有氧达标', value: String(roleStat.cardio.ok), unit: '次', accent: true,
          sub: '未达标 ' + Math.max(0, roleStat.cardio.n - roleStat.cardio.ok)
        }
      : {
          key: 'progress', label: ups > judged['加重'] ? '推进' : '加重', value: String(ups), unit: '次', accent: true,
          sub: '预警 ' + warns
        };
    var card4;
    if (profile.mode === 'cardio') {
      card4 = {
        key: 'rate', label: '有氧达标率', value: roleRates.cardio === null ? null : roleRates.cardio + '%',
        sub: '累计 ' + cardioSessions + ' 次'
      };
    } else {
      var primaryRole = profile.roles[0] || { key: 'main', label: profile.roleLabels.main };
      var secondaryRole = profile.roles[1] || null;
      var primaryRate = rateOf(roleStat[primaryRole.key]);
      var subRateText;
      if (secondaryRole) {
        var sr = rateOf(roleStat[secondaryRole.key]);
        subRateText = secondaryRole.label + ' 达标 ' + (sr === null ? '暂无' : sr + '%');
      } else if (profile.hasCardio) {
        subRateText = '有氧 达标 ' + (roleRates.cardio === null ? '暂无' : roleRates.cardio + '%');
      } else {
        subRateText = '全项 达标 ' + (overallRate === null ? '暂无' : overallRate + '%');
      }
      card4 = {
        key: 'rate', label: primaryRole.label + ' 达标率', value: primaryRate === null ? null : primaryRate + '%',
        sub: subRateText
      };
    }

    var stacks = profile.roles.map(function (r) {
      return { key: r.key, name: r.label, color: r.color, data: volByRole[r.key] || [] };
    });
    var cardio = profile.hasCardio ? {
      totalMinutes: Math.round(cardioMinutes),
      sessions: cardioSessions,
      avgMinutes: avgCardio,
      okCount: roleStat.cardio.ok,
      missCount: Math.max(0, roleStat.cardio.n - roleStat.cardio.ok),
      labels: labels,
      data: cardioByWeek,
      windowStart: windowStart,
      windowEnd: windowEnd
    } : null;

    var stats = {
      profile: profile,
      kpi: {
        sessions: sessions, lastTrainingDate: lastTrainingDate, recentSessions: recentSessions, periods: periods,
        volume: volText, volumeKg: Math.round(totalVol), reps: reps,
        adds: judged['加重'], ups: ups, warns: warns,
        roleRates: roleRates, accessoryAdd: accessoryAdd,
        overallRate: overallRate, hitCount: allHitOk, judgedCount: allHitN,
        cardioMinutes: Math.round(cardioMinutes), cardioRate: roleRates.cardio,
        cards: [card1, card2, card3, card4]
      },
      pie: pie, pieTotal: pieSum,
      volume: { labels: labels, stacks: stacks, windowStart: windowStart, windowEnd: windowEnd },
      cardio: cardio,
      e1rm: e1, weightTrend: weightTrend, bw: bw, prs: prs, totalWeeks: totalWeeks
    };
    if (timeline) stats.timeline = timeline;
    return stats;
  }

  // ---------- 视图模型：回顾 & 总结 ----------
  function buildReview(db, rp, stats) {
    if (!db.days.length) return { progression: null, rules: [], logs: [], weekCards: [] };
    rp = rp || replay(db);
    stats = stats || buildStats(db, rp);
    var P = db.params, S = rp.sessions;
    var maxWeek = 0; S.forEach(function (s) { maxWeek = Math.max(maxWeek, s.week); });
    var weekCards = [], prevVol = null;
    for (var w = 1; w <= maxWeek; w++) {
      var ss = S.filter(function (s) { return s.week === w; });
      var vol = ss.reduce(function (a, b) { return a + b.volume; }, 0);
      var adds = 0, warns = 0, lines = [];
      ss.forEach(function (s) {
        s.items.forEach(function (it) {
          if (it.judgment === '加重') adds++;
          if (classifyJudgment(it, !!s.rec.deload) === 'warn') warns++;
        });
      });
      var t1 = ss.map(function (s) {
        var it = s.items[0];
        return { day: s.rec.day, name: it.name, manual: !!it.manual, stage: it.stage, w: fmtW(it.deload ? it.dWeight : it.weight), input: it.input, j: it.judgment, color: JUDGE_COLORS[it.judgment] };
      });
      var dayFlags = db.days.map(function (d) { return { id: d.id, on: ss.some(function (s) { return s.rec.day === d.id; }) }; });
      var dv = prevVol && ss.length >= db.days.length ? Math.round((vol - prevVol) / prevVol * 100) : null;
      weekCards.push({ week: w, sessions: ss.length, total: db.days.length, vol: Math.round(vol), volText: (vol / 1000).toFixed(2) + ' t',
        dv: dv === null ? '' : (dv >= 0 ? '+' + dv : '' + dv) + '%', dvUp: dv !== null && dv >= 0,
        adds: adds, warns: warns, t1: t1, days: dayFlags, deload: isDeloadWeek(w, P) });
      prevVol = vol || prevVol;
    }

    // 主项进度表：每个可估算主项一行（起始 → 下次、最近末组、当前阶段、最佳 e1RM）
    var liftTable = [], lifts0 = liftSlots(db, rp);
    Object.keys(lifts0).forEach(function (key) {
      var info = lifts0[key], hist = [];
      S.forEach(function (s) { s.items.forEach(function (it) { if (info.slotIds.indexOf(it.slotId) >= 0 && it.judgment !== '跳过' && !it.deload && !it.sub && it.name === info.name) hist.push(it); }); });
      var st0 = rp.states[info.slot.id], isWave = info.slot.prog === 'w531';
      var start = isWave ? (hist.length && hist[0].tm != null ? hist[0].tm : initWeight(info.slot, P)) : (hist.length ? hist[0].weight : initWeight(info.slot, P));
      var last = hist[hist.length - 1];
      var best = null; hist.forEach(function (it) { if (it.e1rm && (!best || it.e1rm > best)) best = it.e1rm; });
      var gain = fix(st0.weight - start);
      liftTable.push({ key: key, name: info.name, day: info.day.id, stage: st0.stage, n: hist.length,
        start: fmtW(start), next: fmtW(st0.weight), gain: gain > 0 ? '+' + fmtW(gain) : gain < 0 ? fmtW(gain) : '±0', up: gain > 0,
        last: last ? String(last.input) : '—', lastJ: last ? last.judgment : '', lastColor: last ? JUDGE_COLORS[last.judgment] || '#6C6C70' : '#AEAEB2',
        best: best ? fmtW(Math.round(best * 10) / 10) : '—', fail: st0.fail || 0 });
    });

    // 总结洞察（教练口吻）
    var insights = [];
    var k = stats.kpi;
    var curProg = progressionOf(db);
    var isGZ = curProg.id === 'gzclp';
    var firstDayName = (db.days[0] && db.days[0].name) || '第一次';
    if (!S.length) insights.push({ type: 'info', text: '还没有训练记录。去「训练」页完成' + firstDayName + '，数据会自动长出来。' });
    else {
      insights.push({ type: 'info', text: '已完成 ' + k.sessions + ' 次训练，累计容量 ' + k.volume + '，共 ' + k.adds + ' 次加重。' + (k.warns ? '' : '目前没有预警，节奏正常。') });
      var lifts = liftSlots(db, rp);
      Object.keys(lifts).forEach(function (key) {
        var info = lifts[key], hist = [];
        S.forEach(function (s) { s.items.forEach(function (it) { if (info.slotIds.indexOf(it.slotId) >= 0 && it.judgment !== '跳过' && !it.deload && !it.sub && it.name === info.name) hist.push(it); }); });
        if (!hist.length) return;
        var first = hist[0], lastIt = hist[hist.length - 1], streak = 0;
        for (var i = hist.length - 1; i >= 0 && hist[i].judgment === '加重'; i--) streak++;
        var firstW = first.tm != null ? first.tm : first.weight;
        var gain = fix(lastIt.nextWeight - firstW);
        if (streak >= 2) insights.push({ type: 'up', text: info.name + ' 连续 ' + streak + ' 次加重，' + fmtW(firstW) + '→' + fmtW(lastIt.nextWeight) + 'kg，节奏在线。' });
        // 单次加重已在「主项进度」表里展示，这里不再重复
        if (lastIt.judgment === '建议降阶') {
          var hold = isGZ ? curProg.stageDef('main', lastIt.stage).hold : 3;
          insights.push({ type: 'warn', text: info.name + ' 末组没到 ' + hold + ' 次。下次同重量再冲，先睡好吃好。' });
        }
        if (lastIt.judgment === '降阶') {
          insights.push({ type: 'warn', text: info.name + ' 已切到 ' + lastIt.nextStage + '，重量保持 ' + fmtW(lastIt.nextWeight) + 'kg，用更少次数顶住强度。' });
        }
        if (lastIt.judgment === '重置') {
          insights.push({ type: 'warn', text: isGZ ? (info.name + ' 完成一轮三阶，已重置回 5×3+ @ ' + fmtW(lastIt.nextWeight) + 'kg。') : (info.name + ' 进入新一轮周期，重量重置为 ' + fmtW(lastIt.nextWeight) + 'kg。') });
        }
      });
      // 辅助退阶 / 阈值（仅 GZCLP 适用）
      if (isGZ) {
        var lastBySlot = {};
        S.forEach(function (s) { s.items.forEach(function (it) { if (it.judgment !== '跳过' && !it.deload && !it.sub) lastBySlot[it.slotId] = it; }); });
        Object.keys(lastBySlot).forEach(function (id) {
          var it = lastBySlot[id], dn = id.split('_')[0] + ' ';
          if (it.role === 'assist' && it.judgment === '退阶') insights.push({ type: 'warn', text: dn + it.name + ' 没吃下 ' + it.stage + '，下次降到 ' + it.nextStage + '，重量不变。' });
          if (it.role === 'assist' && it.judgment === '重置') insights.push({ type: 'warn', text: dn + it.name + ' 3×6 没完成，已重置回 3×10 @ ' + fmtW(it.nextWeight) + 'kg。' });
          if (it.role === 'assist' && it.judgment === '建议负重') insights.push({ type: 'tip', text: dn + it.name + ' 已完成 3×10。自重加不上重量，可以换成负重版本。' });
          if (it.role === 'accessory' && it.judgment === '减轻') insights.push({ type: 'warn', text: dn + it.name + ' 末组 ' + it.input + ' 次，低于 ' + (it.reps || 15) + ' 次，下次减轻到 ' + fmtW(it.nextWeight) + 'kg。' });
          if (it.role === 'accessory' && it.judgment === '保持' && Number(it.input) >= P.t3Threshold - 4) insights.push({ type: 'tip', text: dn + it.name + ' 末组 ' + it.input + ' 次，距离 ' + P.t3Threshold + ' 次加重只差 ' + (P.t3Threshold - it.input) + ' 次，下次冲一把。' });
        });
      }
      stats.e1rm.forEach(function (e) {
        if (e.hasReg && e.slope !== '—') {
          var trend = P.__rounds ? '/轮' : '/周，按此趋势第 ' + stats.totalWeeks + ' 周约 ' + e.predict + (e.unit || 'kg');
          insights.push({ type: 'trend', text: e.name + ' e1RM 回归斜率 ' + e.slope + ' ' + (e.unit || 'kg') + trend + ((e.weeksN || e.n) < 4 ? '（样本少，参考）' : '') + '。' });
        }
      });
      if (weekCards.length >= 2) {
        var lw = weekCards[weekCards.length - 1];
        if (lw.dv) insights.push({ type: lw.dvUp ? 'up' : 'tip', text: '第 ' + lw.week + (P.__rounds ? ' 轮容量 ' : ' 周容量 ') + lw.volText + '，环比 ' + lw.dv + '。' });
      }
      var rec = recommend(db, rp);
      if (isDeloadWeek(rec.week, P) || (curProg.id === 'w531' && waveWeek(rec.week) === 4)) {
        var dTip = isGZ ? '下一周是第 ' + rec.week + ' 周减载周：T1 −50%、T2 −40%、T3 少 1 组，不影响进阶链。' : curProg.id === 'w531' ? '下一周是第 4 周减载周（40%/50%/60%），促进恢复蓄力。' : '下一周是减载周，降低负荷与容量，促进充分恢复。';
        if (P.__rounds) dTip = weekText(rec.week, P) + ' 减载：' + trainingPhase(db, rp).summary;
        insights.push({ type: 'tip', text: dTip });
      }
    }

    var logs = S.slice().reverse().map(function (s) { return logView(s, P); });
    insights.forEach(function (i) { i.icon = INS_ICON[i.type] || 'i'; });
    var pRules = progressionRules(curProg.id, P.__rounds, activeProgram(db));

    // ---------- 复盘：去重后的分析包装（Web 趋势页「复盘」专用；与趋势页共用 classifyJudgment 语义底座） ----------
    // 原则：不复读趋势页的累计量与 e1RM 回归，只给节奏结论、近况结构、下步关注与按周明细入口。
    var recapLogs = logs.map(function (l) {
      var adds = 0, ups = 0, warns = 0;
      l.items.forEach(function (it) {
        var sem = it.sem || classifyJudgment(it, l.deload);
        if (it.j === '加重') adds++;
        if (sem === 'progress') ups++;
        if (sem === 'warn') warns++;
      });
      var out = {}; Object.keys(l).forEach(function (key) { out[key] = l[key]; });
      out.adds = adds; out.ups = ups; out.warns = warns;
      out.summary = l.deload ? { label: '减载完成', type: 'tip' }
        : warns ? { label: warns + ' 项预警', type: 'warn' }
        : adds ? { label: adds + ' 项加重', type: 'up' }
        : ups ? { label: ups + ' 项突破', type: 'up' }
        : { label: '稳步完成', type: 'info' };
      return out;
    });
    // 近况：最近 4 次非减载训练里的进阶判定结构（排除固定容量 / 有氧槽位，避免拉低 5/3/1 与有氧计划的推进率）
    var recentSessions = S.filter(function (s) { return !s.rec.deload; }).slice(-4);
    var recent = { sessions: recentSessions.length, total: 0, ups: 0, adds: 0, holds: 0, warns: 0 };
    recentSessions.forEach(function (s) { s.items.forEach(function (it) {
      if (it.judgment === '跳过' || it.deload || it.sub) return;
      var sem = classifyJudgment(it, false);
      if (sem === 'skip') return;
      if (sem === 'warn') { recent.total++; recent.warns++; return; }
      if (it.inputMode === 'cardio' || it.inputMode === 'fixed') return;
      recent.total++;
      if (sem === 'progress') { recent.ups++; if (it.judgment === '加重') recent.adds++; }
      else recent.holds++;
    }); });
    var upRate = recent.total ? Math.round(recent.ups / recent.total * 100) : null;
    var hasRecordUp = recent.ups > recent.adds;
    var lastWeekCard = weekCards.length ? weekCards[weekCards.length - 1] : null;
    var prevWeekCard = weekCards.length >= 2 ? weekCards[weekCards.length - 2] : null;
    var fullStreak = 0;
    for (var fs = weekCards.length - 1; fs >= 0; fs--) { if (weekCards[fs].sessions >= weekCards[fs].total) fullStreak++; else break; }
    var prevStreak = 0;
    for (var ps = weekCards.length - 2; ps >= 0; ps--) { if (weekCards[ps].sessions >= weekCards[ps].total) prevStreak++; else break; }
    var recapStatus;
    if (!S.length) recapStatus = { key: 'empty', label: '刚开始', tone: 'info', text: '完成第一次训练后，这里会生成节奏判断和下步建议。' };
    else if (lastWeekCard && lastWeekCard.deload) recapStatus = { key: 'deload', label: '减载蓄力', tone: 'tip', text: '最近一周是减载周，容量回落是计划的一部分。恢复到位，再进下一阶段。' };
    else if (recent.total && recent.warns >= 2 && recent.warns >= recent.ups) recapStatus = { key: 'recover', label: '留意恢复', tone: 'warn', text: '近期有 ' + recent.warns + ' 项预警，先稳住重量，把睡眠和饮食补上再冲。' };
    else if (upRate !== null && upRate >= 50) recapStatus = { key: 'hot', label: '势头在线', tone: 'up', text: '近期 ' + upRate + '% 的进阶动作达标推进，节奏很好，继续按计划走。' };
    else if (upRate !== null && upRate >= 25) recapStatus = { key: 'steady', label: '稳步推进', tone: 'up', text: '近期 ' + upRate + '% 的进阶动作达标推进，其余稳在保持区，扎实积累。' };
    else if (recent.total) recapStatus = { key: 'hold', label: '稳住节奏', tone: 'info', text: '近期推进不多，先保证完成质量，重量会慢慢跟上来。' };
    else recapStatus = { key: 'start', label: '刚开始', tone: 'info', text: '先完成几次训练，这里会长出节奏判断。' };

    // 负荷趋势指标：完整周看周容量环比，进行中的新周改看单次均容量对比上周（避免半周容量误报暴跌）
    var loadVal = '—', loadSub = '首周基准';
    if (lastWeekCard) {
      var curAvg = lastWeekCard.sessions ? lastWeekCard.vol / lastWeekCard.sessions : 0;
      var prevAvg = prevWeekCard && prevWeekCard.sessions ? prevWeekCard.vol / prevWeekCard.sessions : 0;
      if (lastWeekCard.deload) {
        loadVal = lastWeekCard.dv || lastWeekCard.volText;
        loadSub = '第 ' + lastWeekCard.week + ' 周减载恢复';
      } else if (lastWeekCard.dv) {
        loadVal = lastWeekCard.dv;
        loadSub = '第 ' + lastWeekCard.week + ' 周较上周容量';
      } else if (weekCards.length >= 2 && prevAvg > 0 && curAvg > 0) {
        var avgDv = Math.round((curAvg - prevAvg) / prevAvg * 100);
        loadVal = (avgDv >= 0 ? '+' : '') + avgDv + '%';
        loadSub = '均次对比上周';
      } else if (curAvg > 0) {
        loadVal = curAvg >= 1000 ? (curAvg / 1000).toFixed(2) + ' t' : Math.round(curAvg) + ' kg';
        loadSub = weekCards.length <= 1 ? '单次均量 · 首周基准' : '第 ' + lastWeekCard.week + ' 周单次均量';
      }
    }
    var avgPerWeek = weekCards.length ? Math.round((S.length / weekCards.length) * 10) / 10 : 0;
    var recapMetrics = !S.length ? [] : [
      { label: hasRecordUp ? '近期推进' : '近期加重', value: upRate === null ? '—' : upRate + '%', sub: '近 ' + recent.sessions + ' 次 · ' + (hasRecordUp ? '推进 ' + recent.ups : '加重 ' + recent.adds) + ' · 保持 ' + recent.holds + (recent.warns ? ' · 预警 ' + recent.warns : '') },
      { label: '训练节奏', value: lastWeekCard ? lastWeekCard.sessions + '/' + lastWeekCard.total : '—', sub: lastWeekCard && lastWeekCard.deload ? '第 ' + lastWeekCard.week + ' 周减载' : (fullStreak > 0 ? '连续完整 ' + fullStreak + ' 周' : '第 ' + lastWeekCard.week + ' 周进行中' + (prevStreak ? ' · 前连续 ' + prevStreak + ' 周' : ' · 周均 ' + avgPerWeek + ' 次')) },
      { label: P.__rounds ? '本轮负荷' : '本周负荷', value: loadVal, sub: loadSub }
    ];

    if (P.__rounds && S.length) {
      var phase = trainingPhase(db, rp);
      recapStatus = { key: phase.stage, label: phase.label, tone: phase.stage === 'recovery' ? 'tip' : 'info',
        text: phase.summary + '。' + phase.advice };
      recapMetrics[1].sub = '第 ' + lastWeekCard.week + ' 轮' + (lastWeekCard.deload ? '减载' : fullStreak ? '已完成' : '进行中');
      recapMetrics[2].sub = loadSub.replace(/周/g, '轮');
    }
    // 下步关注：剔除趋势页已有的累计量与回归。
    var actPri = { warn: 0, tip: 1, up: 2, info: 3 };
    var rawActions = insights.filter(function (i) {
      if (i.type === 'trend') return false;
      if (/^已完成 \d+ 次训练/.test(i.text)) return false;
      if (/周容量 .*环比/.test(i.text)) return false;
      return true;
    }).map(function (i) { return { type: i.type, text: i.text }; });
    if (S.length && !isGZ) {
      var lastNonGz = {};
      S.forEach(function (s) { s.items.forEach(function (it) { if (it.judgment !== '跳过' && !it.deload && !it.sub) lastNonGz[it.slotId] = { day: s.rec.day, it: it }; }); });
      Object.keys(lastNonGz).forEach(function (id) {
        var row = lastNonGz[id], it = row.it, dn = row.day + ' ';
        if (it.judgment === '减轻') rawActions.push({ type: 'warn', text: dn + it.name + ' 次数偏低，下次已减轻至 ' + fmtW(it.nextWeight) + 'kg，先稳动作质量。' });
        else if (it.judgment === '减载') rawActions.push({ type: 'warn', text: dn + it.name + ' 连续未达标，下次已自动回撤至 ' + fmtW(it.nextWeight) + 'kg 重建势头。' });
        else if (it.judgment === '未完成' && it.inputMode !== 'cardio') rawActions.push({ type: 'warn', text: dn + it.name + ' 本次未达标，下次专注把目标组次吃满。' });
      });
    }
    var seenAct = {};
    var recapActions = rawActions.filter(function (i) {
      if (seenAct[i.text]) return false;
      seenAct[i.text] = 1;
      return true;
    }).map(function (i, idx) { return { type: i.type, text: i.text, _idx: idx }; })
      .sort(function (a, b) { return (actPri[a.type] - actPri[b.type]) || (a._idx - b._idx); })
      .slice(0, 4).map(function (i) { return { type: i.type, text: i.text }; });
    if (S.length && !recapActions.length) recapActions.push({ type: 'tip', text: '近期没有预警，按计划完成下一次训练即可。' });
    if (!S.length) recapActions = [];

    var recapLifts = liftTable.filter(function (x) { return x.n > 0; }).map(function (x) {
      return { key: x.key, name: x.name, day: x.day, stage: x.stage, start: x.start, next: x.next, gain: x.gain, up: x.up, fail: x.fail, n: x.n };
    });
    var mdText = function (d) { return d ? (+d.slice(5, 7)) + '月' + (+d.slice(8, 10)) + '日' : ''; };
    var wcByWeek = {}; weekCards.forEach(function (w) { wcByWeek[w.week] = w; });
    var logsByWeek = {}; recapLogs.forEach(function (l) { (logsByWeek[l.week] = logsByWeek[l.week] || []).push(l); });
    var weekGroups = Object.keys(logsByWeek).map(function (w) { return +w; }).sort(function (a, b) { return b - a; }).map(function (w) {
      var wc = wcByWeek[w] || {}, list = logsByWeek[w];
      var wAdds = list.reduce(function (a, l) { return a + l.adds; }, 0);
      var wUps = list.reduce(function (a, l) { return a + l.ups; }, 0);
      var wWarns = list.reduce(function (a, l) { return a + l.warns; }, 0);
      var dates = list.map(function (l) { return l.date; }).filter(Boolean).sort();
      var range = dates.length ? (dates[0] === dates[dates.length - 1] ? mdText(dates[0]) : mdText(dates[0]) + ' – ' + mdText(dates[dates.length - 1])) : '';
      var focus, focusTone;
      if (wc.deload) { focus = '减载恢复'; focusTone = 'tip'; }
      else if (wWarns > 0) { focus = wWarns + ' 项预警 · 先稳住'; focusTone = 'warn'; }
      else if (wc.sessions < wc.total) { focus = '进行中 · ' + wc.sessions + '/' + wc.total + ' 次'; focusTone = 'info'; }
      else if (wUps >= 5) { focus = (wAdds ? wAdds + ' 项加重' : wUps + ' 项突破') + ' · 势头在线'; focusTone = 'up'; }
      else { focus = wAdds ? wAdds + ' 项加重 · 全勤' : wUps ? wUps + ' 项突破 · 全勤' : '全勤完成'; focusTone = 'up'; }
      return { week: w, sessions: wc.sessions || list.length, total: wc.total || db.days.length, volText: wc.volText || '', vol: wc.vol || 0,
        dv: wc.dv || '', dvUp: !!wc.dvUp, adds: wAdds, ups: wUps, warns: wWarns, deload: !!wc.deload, days: wc.days || [], range: range, focus: focus, focusTone: focusTone, logs: list };
    });
    var recap = { status: recapStatus, metrics: recapMetrics, actions: recapActions, lifts: recapLifts, weekGroups: weekGroups,
      hasWarn: weekGroups.some(function (g) { return g.warns > 0; }), mainLabel: roleLabel(curProg.id, 'main') };
    return {
      progression: curProg.id, rules: pRules.rules, generalRules: pRules.general, ruleTitle: pRules.name, ruleSummary: pRules.summary,
      insights: insights, liftTable: liftTable, weeks: weekCards.reverse(), logs: logs, kpi: k, recap: recap
    };
  }

  // ---------- 动作库 / 更换动作 ----------
  /**
   * 从某训练日的“下一次”起永久更换动作。
   * - 该训练日还没练过：直接改首周方案（保留 TM% 配置，除非改了起始重量）
   * - 已练过：记一条更换（fromWeek），历史记录保持原动作名，新动作从 weight 重新开始进阶
   */
  function swapSlot(db, dayId, slotId, name, weight) {
    var d = dayById(db, dayId), s = null;
    d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    if (!s) return null;
    var lib = libFindIn(db, name);
    if (progressionOf(db, s).id === 'gzclp' && slotRole(s) === 'main' && (!lib || ['杠铃深蹲', '传统硬拉', '平板卧推', '站姿实力推'].indexOf(name) < 0)) return { error: '主项只在深蹲、卧推、硬拉、实力推之间更换' };
    var rp = replay(db), fromWeek = (rp.counts[dayId] || 0) + 1;
    var w = weight === null || weight === undefined || weight === '' || isNaN(Number(weight)) ? null : fix(Number(weight));
    var current = effectiveSlot(db, s, fromWeek, rp.hist).slot;
    if (assistedLoad(db, s) && current.name === name && w === null) return { fromWeek: fromWeek, noop: true };
    var loadStep;
    if (assistedLoad(db, s) && current.name !== name) {
      if (lib && lib.equip === '自重') w = 0;
      else if (w === null) w = recommendWeight(db, name, slotRole(s), { slot: s, rp: rp }).weight;
      // 变式沿用组次，不沿用其他器械的档位（例如自重的步幅是零）。
      if (lib && s.prog === 'dual') loadStep = s.scheme.fixedDumbbells ? 0 : lib.inc;
    }
    s.changes = (s.changes || []).filter(function (c) { return c.fromWeek < fromWeek; });
    s.adjusts = (s.adjusts || []).filter(function (a) { return a.fromWeek < fromWeek; });
    if (fromWeek === 1 && !s.blocks) {
      delete s.trialKind;
      s.name = name; s.equip = lib ? lib.equip : '';
      if (loadStep != null) s.scheme = Object.assign({}, s.scheme, { weight: w, step: loadStep });
      if (w !== null && w !== initWeight(s, db.params)) s.init = { type: 'fixed', value: w };
      return { fromWeek: 1, base: true };
    }
    var cur = effectiveSlot(db, s, fromWeek, rp.hist).slot;
    if (cur.name === name && w === null) return { fromWeek: fromWeek, noop: true };
    if (w === null) w = rp.states[s.id].weight;
    var change = { fromWeek: fromWeek, name: name, equip: lib ? lib.equip : '', weight: w };
    if (loadStep != null) change.loadStep = loadStep;
    s.changes.push(change);
    return { fromWeek: fromWeek };
  }
  /**
   * 两个槽位是否属于同一计划内「同动作 + 同训练刺激」（同进阶、同层级、同次数区间）。
   * 只有训练刺激一致的跨日槽位（如 PPL 的 GA/GB 深蹲 3×5+ 或 Push A/B 侧平举 3×15–20）才在调重时联动；
   * 强度与次数目标不同的槽位（如 T1 5×3+ 与 T2 3×10、PPL 卧推 5×5+ 与 3×8–12）保持独立。
   */
  function sameStimulusSlot(db, s1, s2) {
    if (!s1 || !s2) return false;
    var eq1 = equipOf(s1.name, s1.equip), eq2 = equipOf(s2.name, s2.equip);
    if (eq1 === '自重' || eq1 === '有氧' || eq2 === '自重' || eq2 === '有氧') return false;
    if ((s1.scheme && s1.scheme.link) || (s2.scheme && s2.scheme.link)) return false;
    var p1 = progressionOf(db, s1).id, p2 = progressionOf(db, s2).id;
    if (p1 !== p2 || p1 === 'w531' || p1 === 'cardio') return false;
    if (slotRole(s1) !== slotRole(s2)) return false;
    var sc1 = s1.scheme || {}, sc2 = s2.scheme || {};
    if (assistedLoad(db, s1)) {
      return s1.name === s2.name && eq1 === eq2 && prescriptionKey(s1) === prescriptionKey(s2) &&
        sc1.step === sc2.step && sc1.inc === sc2.inc && !!sc1.relativeStep === !!sc2.relativeStep;
    }
    if (p1 === 'dual') return sc1.repMin === sc2.repMin && sc1.repMax === sc2.repMax;
    if (p1 === 'linear') return sc1.reps === sc2.reps;
    if (p1 === 'fixed') return sc1.sets === sc2.sets && sc1.reps === sc2.reps;
    return true;
  }
  function baseWeightForSlot(db, s, rp, week) {
    var ef = effectiveSlot(db, s, week, rp.hist);
    if (ef.speedWeight != null) return ef.speedWeight;
    var prog = progressionOf(db, ef.slot);
    var raw = ef.resetNow ? prog.freshState(ef.slot, ef.change.weight) : rp.states[s.id];
    return raw && raw.weight != null ? raw.weight : 0;
  }
  function applyAdjustEntry(s, fromWeek, w, baseW) {
    var prev = (s.adjusts || []).filter(function (a) { return a.fromWeek === fromWeek; })[0];
    s.adjusts = (s.adjusts || []).filter(function (a) { return a.fromWeek !== fromWeek; });
    if (w === null || Math.abs(w - baseW) < 1e-9) {
      if (!s.adjusts.length) delete s.adjusts;
      return { cleared: true, changed: !!prev };
    }
    s.adjusts.push({ fromWeek: fromWeek, weight: w });
    return { cleared: false, changed: !prev || Math.abs(Number(prev.weight) - w) >= 1e-9 };
  }
  /**
   * 调整某个位置的当前重量：从这个训练日的下一次训练起生效（本周还没练就是本周）。
   * 只改重量，不重置阶段，也不改动任何历史记录；之后照常按规则加重。
   * 同一计划内其余训练日若有「同动作 + 同训练刺激」的未完成槽位，一并同步，避免跨日重设。
   */
  function adjustSlot(db, dayId, slotId, weight, opts) {
    opts = opts || {};
    var d = dayById(db, dayId), s = null;
    if (d) d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    var w = Number(weight);
    if (!s || isNaN(w) || w < 0) return { error: '重量不正确' };
    w = fix(w);
    var rp = replay(db);
    var fromWeek = (rp.counts[dayId] || 0) + 1;
    var ef = effectiveSlot(db, s, fromWeek, rp.hist);
    var baseW = baseWeightForSlot(db, s, rp, fromWeek);
    var main = applyAdjustEntry(s, fromWeek, w, baseW);
    var synced = [];
    if (opts.syncSiblings !== false && !(ef.slot.scheme && ef.slot.scheme.link) && progressionOf(db, ef.slot).id !== 'w531') {
      (db.days || []).forEach(function (d2) {
        if (d2.id === dayId) return;
        var w2 = (rp.counts[d2.id] || 0) + 1;
        (d2.slots || []).forEach(function (s2) {
          var ef2 = effectiveSlot(db, s2, w2, rp.hist);
          if (ef2.slot.name !== ef.slot.name) return;
          if (!sameStimulusSlot(db, ef.slot, ef2.slot)) return;
          var base2 = baseWeightForSlot(db, s2, rp, w2);
          var sub = applyAdjustEntry(s2, w2, w, base2);
          synced.push({ dayId: d2.id, slotId: s2.id, fromWeek: w2, weight: w, cleared: sub.cleared, changed: sub.changed });
        });
      });
    }
    return { fromWeek: fromWeek, weight: w, baseWeight: baseW, cleared: main.cleared, changed: main.changed || synced.some(function (x) { return x.changed; }), synced: synced };
  }
  /** 恢复某个位置当前周的理论计划重量（清除本次手动调整；同刺激兄弟槽位一并恢复）。 */
  function clearSlotAdjust(db, dayId, slotId, opts) {
    opts = opts || {};
    var d = dayById(db, dayId), s = null;
    if (d) d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    if (!s) return { error: '找不到该槽位' };
    var rp = replay(db);
    var fromWeek = (rp.counts[dayId] || 0) + 1;
    var ef = effectiveSlot(db, s, fromWeek, rp.hist);
    var baseW = baseWeightForSlot(db, s, rp, fromWeek);
    var main = applyAdjustEntry(s, fromWeek, null, baseW);
    var synced = [];
    if (opts.syncSiblings !== false) {
      (db.days || []).forEach(function (d2) {
        if (d2.id === dayId) return;
        var w2 = (rp.counts[d2.id] || 0) + 1;
        (d2.slots || []).forEach(function (s2) {
          var ef2 = effectiveSlot(db, s2, w2, rp.hist);
          if (ef2.slot.name !== ef.slot.name) return;
          if (!sameStimulusSlot(db, ef.slot, ef2.slot)) return;
          var base2 = baseWeightForSlot(db, s2, rp, w2);
          var sub = applyAdjustEntry(s2, w2, null, base2);
          if (sub.changed) synced.push({ dayId: d2.id, slotId: s2.id, fromWeek: w2, weight: base2, cleared: true, changed: true });
        });
      });
    }
    return { fromWeek: fromWeek, weight: baseW, baseWeight: baseW, cleared: main.cleared, changed: main.changed || synced.length > 0, synced: synced };
  }
  /** 锁定 / 解锁某个位置的自动轮换 */
  function setNoRotate(db, dayId, slotId, v) {
    var d = dayById(db, dayId), s = null;
    d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    if (!s) return null;
    if (v) s.noRotate = true; else delete s.noRotate;
    return s;
  }
  /** 计划页动作面板：一个位置此刻的完整状态（与训练卡完全一致） */
  function slotInfo(db, dayId, slotId, rp) {
    rp = rp || replay(db);
    var P = db.params, d = dayById(db, dayId), s = null;
    d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    if (!s) return null;
    var vm = buildTrain(db, { day: dayId, deload: false, nextSlotPreview: assistedLoad(db, s) });
    var it = vm.items.filter(function (x) { return x.slotId === slotId; })[0];
    var fromWeek = (rp.counts[dayId] || 0) + 1, roundWeek = roundInfo(db, rp).week;
    var cyc = cycleOf(fromWeek, P).cycle, cat = slotCategory(db, s, it.name);
    var rk = slotRole(s);
    return { dayId: dayId, dayName: d.name, slotId: slotId, role: rk, roleDesc: cat.label, badge: it.badge, name: it.name, equip: it.equip, unitText: it.unitText,
      weight: it.weight, weightText: it.weightText, baseWeight: it.baseWeight, baseText: it.baseText, repsText: it.repsText, stage: it.stage, canAdjust: it.canAdjust, wStep: it.wStep, wStepText: it.wStepText,
      why: cat.hint, category: cat,
      rotTier: false, autoRotate: false, locked: !!s.noRotate,
      nextCycle: cyc + 1, nextName: '',
      fromWeek: fromWeek, when: P.__rounds ? (fromWeek === roundWeek ? '本轮' : '下轮') : (fromWeek === roundWeek ? '本周' : '下周'), weekText: weekText(fromWeek, P),
      adjusted: !!it.planAdjusted };
  }
  /** 这个槽位在当前计划里的分类。动作库按动作模式筛选，不按 GZCLP 的 T1/T2/T3。 */
  function slotCategory(db, slot, name) {
    var prog = progressionOf(db, slot), ex = libFindIn(db, name || slot.name), part = ex ? ex.part : '';
    var rk = slotRole(slot);
    var rot = ROTATION[slot.id];
    if (prog.id === 'gzclp') {
      if (rk === 'main') return { key: 'main', label: 'T1', hint: '只在深蹲、卧推、硬拉、实力推之间换。', names: ['杠铃深蹲', '传统硬拉', '平板卧推', '站姿实力推'], part: part, locked: true };
      if (rot) {
        var head = libFindIn(db, rot.pool[0]);
        return { key: slot.id, label: rot.role, hint: rot.why, names: rot.pool.slice(), part: head ? head.part : part, locked: false };
      }
      return { key: rk, label: roleLabel('gzclp', rk), hint: '', names: null, part: part, locked: false };
    }
    if (prog.id === 'cardio' || rk === 'cardio') return { key: 'cardio', label: '有氧', hint: '只记分钟，不记重量。', names: null, part: part, locked: false };
    var label = slotBadge(slot, prog.id);
    var hint = isPhatSpeed(slot) ? fixedInputHint(slot) : prog.id === 'fixed' ? '同一主动作的固定容量。' : prog.id === 'w531' ? '百分比波浪的主项。' : prog.id === 'linear' ? linearInputHint(slot.scheme) : '全部做到区间上限才加重。';
    if (slot.scheme && slot.scheme.gbr) hint = '前两轮按 85%、95% 起步，工作阶段各组达到上限后加重。';
    return { key: prog.id + ':' + label, label: label, hint: hint, names: (prog.id === 'fixed' || prog.id === 'w531') ? [name || slot.name] : null, part: part, locked: false };
  }
  function libRow(db, x, cur, roleHint, isCatalog, slot, rp) {
    var rk = normalizeRole(roleHint || x.role, x.equip);
    var rc = isCatalog
      ? recommendWeight(db, x.name, null, { preferLast: false, pct: 0.65 })
      : recommendWeight(db, x.name, rk, { preferLast: !!slot, slot: slot, rp: rp });
    var pat = patternOfPart(x.part);
    var base = isCatalog ? libValue(db && db.exerciseBaselines, x.name) : null;
    var hasBase = !!(base && base.lastWeight > 0);
    return { name: x.name, role: x.role || rk, pattern: pat.id, patternLabel: pat.label, part: x.part, equip: x.equip, desc: x.desc, custom: !!x.custom, current: x.name === (LIB_ALIAS[cur] || cur),
      last: '', rec: rc.text, recUnit: rc.unit, recNote: rc.note, isBW: x.equip === '自重', hasBase: hasBase, baseWeight: hasBase ? fmtW(base.lastWeight) : '' };
  }
  function matchQuery(x, q) {
    if (!q) return true;
    if (OLD_NAME[x.name] && OLD_NAME[x.name].indexOf(q) >= 0) return true;
    return x.name.indexOf(q) >= 0 || (x.part || '').indexOf(q) >= 0 || (x.equip || '').indexOf(q) >= 0 || patternOfPart(x.part).label.indexOf(q) >= 0 || (x.desc || '').indexOf(q) >= 0;
  }
  function inPlanCategory(x, cat, fit) {
    if (!cat) return true;
    if (cat.locked) return (cat.names || []).indexOf(x.name) >= 0;
    if (fit === 'all') return true;
    if (fit === 'part') return !!cat.part && x.part === cat.part;
    if (cat.names && cat.names.indexOf(x.name) >= 0) return true;
    if (x.custom && cat.part && x.part === cat.part) return true;
    return !cat.names && !!cat.part && x.part === cat.part;
  }
  /** 动作库列表。按通用角色切页（小程序）使用 role；网页动作库用 catalog，计划内更换用 category。 */
  function buildLibrary(db, opts) {
    opts = opts || {};
    var rp = replay(db), slot = opts.slotId && findSlot(db, opts.slotId);
    if (!slot || !assistedLoad(db, slot)) slot = null;
    var q = String(opts.q || '').trim(), cur = opts.current || '', lastW = lastWeights(rp, slot);
    if (!opts.catalog && !opts.category) {
      var role = normalizeRole(opts.role || opts.tier || 'main');
      var counts = { main: 0, assist: 0, accessory: 0, cardio: 0 };
      var allItems = libAll(db);
      allItems.forEach(function (x) {
        var r = normalizeRole(x.role, x.equip);
        counts[r] = (counts[r] || 0) + 1;
      });
      var list0 = allItems.filter(function (x) {
        var r = normalizeRole(x.role, x.equip);
        if (role === 'cardio') {
          if (r !== 'cardio') return false;
          return !q || x.name.indexOf(q) >= 0 || (x.part || '').indexOf(q) >= 0 || (x.equip || '').indexOf(q) >= 0;
        }
        if (role === 'main' && r !== 'main') return false;
        if (q) return x.name.indexOf(q) >= 0 || (x.part || '').indexOf(q) >= 0 || (x.equip || '').indexOf(q) >= 0;
        return r === role;
      }).map(function (x) {
        var row = libRow(db, x, cur, x.role);
        row.last = lastW[x.name] !== undefined ? fmtW(lastW[x.name]) : '';
        return row;
      });
      var eqCount = {}; EQUIPS.forEach(function (e) { eqCount[e] = 0; });
      allItems.filter(function (x) { return normalizeRole(x.role, x.equip) === role; }).forEach(function (x) { eqCount[x.equip] = (eqCount[x.equip] || 0) + 1; });
      return { role: role, q: q, list: list0, counts: counts, equipCounts: EQUIPS.map(function (e) { return { id: e, n: eqCount[e] || 0 }; }), roles: ROLE_ORDER.map(function (rk) { return { id: rk, label: ROLE_NAME[rk], n: counts[rk] || 0 }; }),
        customCount: ((db && db.customLib) || []).length };
    }
    var all = libUnique(db), cat = opts.category || null, fit = opts.fit || 'plan';
    var pattern = opts.pattern || '', part = opts.part || '', equip = opts.equip || '';
    var isCatalog = !!(opts.catalog && !cat);
    var list = all.filter(function (x) {
      if (cat) return inPlanCategory(x, cat, fit) && matchQuery(x, q);
      if (pattern && patternOfPart(x.part).id !== pattern) return false;
      if (part && x.part !== part) return false;
      if (equip && x.equip !== equip) return false;
      return matchQuery(x, q);
    }).map(function (x) {
      var roleHint = slot ? slotRole(slot) : cat && cat.locked ? 'main' : (x.role || 'accessory');
      var row = libRow(db, x, cur, roleHint, isCatalog, slot, rp);
      if (!isCatalog) {
        var last = libValue(lastW, x.name);
        row.last = last !== undefined ? fmtW(last) : '';
      }
      return row;
    });
    if (cat && cat.names) {
      list.sort(function (a, b) {
        var ia = cat.names.indexOf(a.name), ib = cat.names.indexOf(b.name);
        if (ia < 0 && ib < 0) return a.name < b.name ? -1 : 1;
        if (ia < 0) return 1;
        if (ib < 0) return -1;
        return ia - ib;
      });
    }
    var pCount = {}, partCount = {}, eCount = {};
    all.forEach(function (x) {
      var pid = patternOfPart(x.part).id;
      pCount[pid] = (pCount[pid] || 0) + 1;
      if (!pattern || pid === pattern) partCount[x.part] = (partCount[x.part] || 0) + 1;
      if ((!pattern || pid === pattern) && (!part || x.part === part)) eCount[x.equip] = (eCount[x.equip] || 0) + 1;
    });
    var partIds = pattern ? (PATTERNS.filter(function (p) { return p.id === pattern; })[0] || { parts: [] }).parts : Object.keys(partCount);
    var parts = [];
    partIds.forEach(function (id) { if (partCount[id]) parts.push({ id: id, label: id, n: partCount[id] }); });
    return { q: q, list: list, category: cat, fit: fit,
      patterns: PATTERNS.filter(function (p) { return pCount[p.id]; }).map(function (p) { return { id: p.id, label: p.label, n: pCount[p.id] }; }),
      parts: parts, equips: EQUIPS.filter(function (e) { return eCount[e]; }).map(function (e) { return { id: e, n: eCount[e] }; }),
      customCount: ((db && db.customLib) || []).length };
  }
  /** 某槽位“下一次”的更换上下文（弹层用） */
  function swapContext(db, dayId, slotId) {
    var d = dayById(db, dayId), s = null;
    d.slots.forEach(function (x) { if (x.id === slotId) s = x; });
    var rp = replay(db), wk = (rp.counts[dayId] || 0) + 1, ef = effectiveSlot(db, s, wk, rp.hist), lastW = lastWeights(rp, ef.slot);
    var curW = startState(s, rp.states[s.id], ef, wk, progressionOf(db, s)).weight;
    var cat = slotCategory(db, s, ef.slot.name);
    return { rotates: rotationOn(db.params, s), dayId: dayId, slotId: slotId, role: slotRole(s), name: ef.slot.name, week: wk, weight: curW, weightText: fmtW(curW), lastW: lastW, base: wk === 1, category: cat,
      prescription: assistedLoad(db, ef.slot) ? ef.slot : null };
  }

  // 仅给出可自愿选择的同功能变式；不改编排，没有可信的同类动作就留空。
  function exerciseOptions(db, slotId) {
    var p = activeProgram(db), base = findSlot(db, slotId);
    if (!p || !p.trainingModel || !canTrain(db) || !base) return [];
    var prog = progressionOf(db, base).id;
    if (prog === 'w531' || prog === 'fixed' || (prog === 'gzclp' && slotRole(base) === 'main')) return [];
    var day = db.days.find(function (d) { return d.slots.indexOf(base) >= 0; });
    var rp = replay(db), week = rp.counts[day.id] + 1;
    var s = effectiveSlot(db, base, week, rp.hist).slot, source = libFind(s.name);
    if (!source) return [];
    var used = day.slots.map(function (sl) { return effectiveSlot(db, sl, week, rp.hist).slot.name; });
    var gear = ['自重', '有氧'];
    db.days.forEach(function (d) {
      d.slots.forEach(function (sl) {
        var eq = effectiveSlot(db, sl, rp.counts[d.id] + 1, rp.hist).slot.equip;
        if (gear.indexOf(eq) < 0) gear.push(eq);
      });
    });
    // 未填写场地的轻器械计划也不能假定有凳、单杠或固定器械。
    var home = p.trainingPlace === '在家' || (p.trainingPlace !== '健身房' &&
      gear.indexOf('杠铃') < 0 && gear.indexOf('器械') < 0);
    var choices = [];
    LIB.forEach(function (x, index) {
      if (x === source || used.indexOf(x.name) >= 0 || x.pattern !== source.pattern ||
          x.part !== source.part || x.purpose !== source.purpose || gear.indexOf(x.equip) < 0) return;
      if (home && (['哑铃', '自重', '有氧'].indexOf(x.equip) < 0 ||
          x.requires.some(function (v) { return v !== '墙面' && v !== '稳固椅子'; }))) return;
      if (x.level === 3 && source.level < 3) return;
      if (prog === 'linear' && x.equip !== source.equip) return;
      var reason = '同练' + x.part.split('·').pop();
      if (x.level !== source.level) reason += x.level < source.level ? '，更容易控制' : '，对稳定性要求更高';
      else reason += x.equip === source.equip ? '，难度相近' : '，改用' + x.equip;
      if (x.requires.length) reason += '，需' + x.requires.join('和');
      var score = (x.equip === source.equip ? 0 : 4) + Math.abs(x.level - source.level) * 2 + x.requires.length;
      choices.push({ exercise: x, reason: reason, score: score, index: index });
    });
    choices.sort(function (a, b) { return a.score - b.score || a.index - b.index; });
    return choices.map(function (c) {
      var x = c.exercise, rec = recommendWeight(db, x.name, slotRole(s), { slot: s, rp: rp });
      return { name: x.name, equip: x.equip, reason: c.reason, weight: rec.weight, part: x.part, pattern: x.pattern,
        level: x.level, requires: x.requires.slice(), purpose: x.purpose };
    });
  }

  // ---------- 记录操作 ----------
  function uid() { return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function today() {
    var d = new Date(), m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function saveRecord(db, rec) {
    if (!db.days.length) throw new Error('请先选择计划');
    var previous = rec.id && getRecord(db, rec.id);
    var ownerPid = rec.programId || (previous ? recPid(previous) : activePid(db));
    var entries = {};
    Object.keys(rec.entries).forEach(function (k) {
      var e = rec.entries[k];
      entries[k] = { v: e.v === undefined ? null : e.v };
      if (e.skip) entries[k].skip = true;
      if (e.reps !== undefined && e.reps !== null && e.reps !== '') entries[k].reps = Number(e.reps);
      if (e.new5RM) entries[k].new5RM = Number(e.new5RM);
      if (e.new10RM) entries[k].new10RM = Number(e.new10RM);
      if (manualW(e) !== null) entries[k].w = manualW(e);
      if (e.ex) entries[k].ex = String(e.ex);
      if (e.slotName) entries[k].slotName = String(e.slotName);
      if (e.slotRole || e.slotTier) entries[k].slotRole = normalizeRole(e.slotRole || e.slotTier);
      if (e.slotStep) entries[k].slotStep = String(e.slotStep);
      if (e.slotLift) entries[k].slotLift = String(e.slotLift);
      if (e.slotInit && e.slotInit.type) entries[k].slotInit = { type: e.slotInit.type, base: e.slotInit.base, pct: e.slotInit.pct, value: e.slotInit.value };
      if (e.miss) entries[k].miss = true;
      if (e.sets && e.sets.length) entries[k].sets = e.sets.map(function (n) { return n === '' || n === undefined ? null : n; });
      if (e.groups && e.groups.length) entries[k].groups = e.groups.map(function (g) {
        return { reps: g.reps, weight: g.weight, correctedFrom: g.correctedFrom != null ? g.correctedFrom : undefined };
      });
      if (e.done) entries[k].done = e.done;
    });
    var day = dayById(db, rec.day);
    if (day) {
      var earlier = sortRecords((db.records || []).filter(function (x) { return recPid(x) === ownerPid && x.day === rec.day && x.id !== rec.id; }));
      var when = rec.date || today(), created = rec.createdAt || Date.now(), before = 0;
      earlier.forEach(function (x) {
        if (x.date < when || (x.date === when && (x.createdAt || 0) <= created)) before += 1;
      });
      day.slots.forEach(function (s) {
        var e = entries[s.id];
        if (!e) return;
        var ef = effectiveSlot(db, s, before + 1, null);
        if (s.blocks) {
          var original = previous && previous.entries && previous.entries[s.id];
          e.slotBlock = original && original.slotBlock != null ? original.slotBlock : curvesBlock(before + 1);
        }
        if (ownerPid === activePid(db) && assistedLoad(db, s) && s.scheme && !rec.deload) {
          var effort = lastEffort(ef.slot, rec.entries[s.id]);
          if (effort) e.effort = effort;
          if (e.ex && manualW(e) === null) e.w = recommendWeight(db, e.ex, slotRole(s), { slot: ef.slot }).weight;
        }
        if (e.slotName) return;
        writeProgrammed(e, { name: ef.slot.name, role: slotRole(ef.slot), step: ef.slot.step, lift: ef.slot.lift, init: ef.slot.init });
      });
    }
    var r = { id: rec.id || uid(), date: rec.date || today(), day: rec.day, deload: !!rec.deload, note: rec.note || '', bw: rec.bw || null,
      entries: entries, createdAt: rec.createdAt || Date.now(), updatedAt: Date.now() };
    var idx = -1;
    db.records.forEach(function (x, i) { if (x.id === r.id) idx = i; });
    // 归属：显式指定 > 原记录的归属 > 当前计划。旧记录没有 programId 时保持「没有」（等价于第一个计划），不凭空改写
    if (ownerPid !== LEGACY_PID) r.programId = ownerPid;
    var mode = previous ? previous.fixedDumbbells : (ownerPid === activePid(db) ? fixedDumbbellMode(db) : null);
    if (typeof mode === 'boolean') r.fixedDumbbells = mode;
    if (idx >= 0) db.records[idx] = r; else db.records.push(r);
    touchBaselines(db, r);
    return r;
  }
  // 删除会留下「删除标记」（tomb），多设备同步时另一台设备据此删除，而不是把记录同步回来
  function deleteRecord(db, id) {
    db.tomb = db.tomb || {}; db.tomb[id] = Date.now();
    db.records = db.records.filter(function (r) { return r.id !== id; });
  }
  function clearRecords(db) { (db.records || []).slice().forEach(function (r) { deleteRecord(db, r.id); }); }
  /** 整体替换（恢复备份 / 恢复默认）：旧数据里有、新数据里没有的记录记为删除，配置以新数据为准 */
  function replaceDb(oldDb, newDb) {
    var nd = normalize(newDb), keep = {}, tomb = Object.assign({}, (oldDb && oldDb.tomb) || {}, nd.tomb || {}), now = Date.now();
    nd.records.forEach(function (r) { keep[r.id] = 1; r.updatedAt = Math.max(r.updatedAt || r.createdAt || 0, now); delete tomb[r.id]; });
    ((oldDb && oldDb.records) || []).forEach(function (r) { if (!keep[r.id]) tomb[r.id] = now; });
    nd.tomb = tomb; nd.cfgAt = now;
    return nd;
  }

  // ================= 本机持久化：进行中的训练 & 启动时选哪一份档案 =================
  function textFilled(v) {
    return v != null && String(v).trim() !== '';
  }
  /** 一条槽位记录是否填了有效数据（兼容 GZCLP、dual sets、linear/wave/fixed/cardio 与减载周） */
  function entryHasData(e, deload) {
    if (!e || e.skip) return false;
    if (deload) return true;
    if (e.v !== null && e.v !== undefined && e.v !== '') return true;
    if (Array.isArray(e.sets) && e.sets.length > 0) {
      for (var i = 0; i < e.sets.length; i++) {
        var n = e.sets[i];
        if (n !== null && n !== undefined && n !== '' && !isNaN(Number(n))) return true;
      }
    }
    return false;
  }
  /** 还没提交的次数或重量。0 算填过；只把规定次数放进输入框、用户没改过，不算。 */
  function pendingFilled(p) {
    if (!p || typeof p !== 'object') return false;
    if (p.touched || p.weightTouched) return true;
    return false;
  }
  function listFilled(arr) {
    if (!arr || !arr.length) return false;
    for (var i = 0; i < arr.length; i++) if (arr[i] === 0 || textFilled(arr[i])) return true;
    return false;
  }
  function anyFilled(obj) {
    if (!obj || typeof obj !== 'object') return false;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (Array.isArray(v)) { if (listFilled(v)) return true; }
      else if (v === 0 || textFilled(v)) return true;
    }
    return false;
  }
  function retryFilled(r) {
    if (!r || typeof r !== 'object') return false;
    if (listFilled(r.actuals)) return true;
    return !!(r.batch && r.batch.length);
  }
  /** 换动作弹层里用户选过或打过字。只打开弹层、重量仍是推荐值，不算填写。 */
  function swapFilled(sw) {
    if (!sw || typeof sw !== 'object') return false;
    if (textFilled(sw.sel) || textFilled(sw.q) || sw.weightTouched) return true;
    return false;
  }
  /**
   * 详情页上还没点「记下」的内容。
   * 只选中末组、输入框仍是空的，不算填写：点图标本身不记规定次数。
   */
  function logFilled(log) {
    if (!log || typeof log !== 'object') return false;
    if (log.holdReps === 0 || textFilled(log.holdReps)) return true;
    if (log.gateReps === 0 || textFilled(log.gateReps)) return true;
    if (log.fail && (log.fail.reps === 0 || textFilled(log.fail.reps))) return true;
    if (retryFilled(log.retryBatch)) return true;
    return false;
  }
  function entryTouched(e) {
    if (!e || typeof e !== 'object') return false;
    if (e.v !== null && e.v !== undefined && e.v !== '') return true;
    if (e.v === 0) return true;
    if (e.done) return true;
    if (e.skip || e.miss || e.ex) return true;
    if (e.w !== undefined && e.w !== null && e.w !== '') return true;
    if (e.w === 0) return true;
    if (e.reps !== undefined && e.reps !== null && e.reps !== '') return true;
    if (e.reps === 0) return true;
    if (e.new5RM || e.new10RM) return true;
    if (e.sets && e.sets.length) {
      for (var i = 0; i < e.sets.length; i++) {
        var n = e.sets[i];
        if (n !== null && n !== undefined && n !== '') return true;
        if (n === 0) return true;
      }
    }
    if (e.groups && e.groups.length) return true;
    if (pendingFilled(e.pending) || pendingFilled(e.correctPending)) return true;
    if (e.held && Object.keys(e.held).length) return true;
    return false;
  }
  function draftTouched(draft) {
    if (!draft || typeof draft !== 'object') return false;
    var keys = Object.keys(draft);
    for (var i = 0; i < keys.length; i++) if (entryTouched(draft[keys[i]])) return true;
    return false;
  }
  // 只有用户改过的训练日才有顺序。只存槽位 ID，不把手势或撤销状态写进草稿。
  function sessionOrder(byDay) {
    if (!byDay || typeof byDay !== 'object' || Array.isArray(byDay)) return null;
    var out = {};
    Object.keys(byDay).forEach(function (day) {
      if (!day || day === '__proto__' || !Array.isArray(byDay[day])) return;
      var ids = byDay[day].filter(function (id, i, list) {
        return typeof id === 'string' && id.trim() && list.indexOf(id) === i;
      });
      if (ids.length > 1) out[day] = ids;
    });
    return Object.keys(out).length ? out : null;
  }
  /**
   * 进行中的训练有没有用户填过的内容。
   * 刚打开训练页时的空白草稿不算，避免每次启动都把空状态写进存储、把上次没写完的盖掉。
   * 当前动作、展开、休息倒计时单独出现时也不算：它们会跟着真正填过的内容一起存。
   */
  function sessionTouched(snap) {
    if (!snap || typeof snap !== 'object') return false;
    if (snap.recordId) return true;
    if (snap.bw) return true;
    if (snap.note) return true;
    if (snap.deload) return true;
    if (sessionOrder(snap.orderByDay)) return true;
    if (snap.date && snap.date !== today()) return true;
    var deloads = snap.deloads || {};
    var dk = Object.keys(deloads);
    for (var d = 0; d < dk.length; d++) if (deloads[dk[d]]) return true;
    if (draftTouched(snap.draft)) return true;
    var drafts = snap.drafts || {};
    var days = Object.keys(drafts);
    for (var i = 0; i < days.length; i++) if (draftTouched(drafts[days[i]])) return true;
    if (logFilled(snap.log)) return true;
    if (anyFilled(snap.gates)) return true;
    if (snap.miss && listFilled(snap.miss.values)) return true;
    if (anyFilled(snap.missBuffer)) return true;
    if (retryFilled(snap.quickRetry)) return true;
    if (swapFilled(snap.swap)) return true;
    return false;
  }
  function slimLog(log) {
    if (!log) return null;
    return {
      slot: log.slot || null,
      screen: log.screen || 'work',
      hold: log.hold != null ? log.hold : null,
      holdReps: log.holdReps != null ? String(log.holdReps) : '',
      iconHint: !!log.iconHint,
      correct: log.correct != null ? log.correct : null,
      wedit: !!log.wedit,
      gateReps: log.gateReps != null ? String(log.gateReps) : '',
      more: !!log.more,
      fail: log.fail ? { kind: log.fail.kind || '', index: log.fail.index, reps: log.fail.reps, weight: log.fail.weight } : null,
      retryBatch: log.retryBatch ? JSON.parse(JSON.stringify(log.retryBatch)) : null
    };
  }
  function packSwap(sw) {
    if (!sw || typeof sw !== 'object') return null;
    if (!sw.show && !textFilled(sw.sel) && !textFilled(sw.q) && !sw.weightTouched) return null;
    return {
      show: !!sw.show,
      slotId: sw.slotId || '',
      dayId: sw.dayId || null,
      q: sw.q || '',
      sel: sw.sel || '',
      scope: sw.scope || 'once',
      weight: sw.weight != null ? String(sw.weight) : '',
      weightTouched: !!sw.weightTouched,
      fit: sw.fit || '',
      role: sw.role || sw.slotRole || (sw.tier || sw.slotTier ? normalizeRole(sw.tier || sw.slotTier) : '')
    };
  }
  function packRest(r) {
    if (!r || !(r.until > Date.now())) return null;
    return { until: r.until, total: r.total || 0, name: r.name || '', slot: r.slot || '', list: !!r.list };
  }
  /** 把训练页上还没点「完成训练」的内容收成一份可存档的快照（不进训练记录，不参与进阶回放） */
  function packOpenSession(t) {
    t = t || {};
    var drafts = {};
    if (t.drafts) Object.keys(t.drafts).forEach(function (k) { drafts[k] = t.drafts[k]; });
    if (t.day && t.draft && !t.recordId) drafts[t.day] = t.draft;
    return {
      v: 1,
      savedAt: Date.now(),
      programId: t.programId || null,
      day: t.day || null,
      draft: t.recordId && t.draft ? t.draft : null,
      drafts: drafts,
      deloads: t.deloads || null,
      orderByDay: sessionOrder(t.orderByDay),
      focusByDay: t.focusByDay || null,
      focus: t.focus || null,
      focusKey: t.focusKey || '',
      open: !!t.open,
      menu: !!t.menu,
      date: t.date || null,
      bw: t.bw != null ? String(t.bw) : '',
      note: t.note != null ? String(t.note) : '',
      recordId: t.recordId || null,
      createdAt: t.createdAt || null,
      deload: t.deload,
      log: slimLog(t.log),
      gate: t.gate && t.gate.slot ? { slot: t.gate.slot, index: t.gate.index } : null,
      gates: t.gates ? JSON.parse(JSON.stringify(t.gates)) : null,
      miss: t.miss && t.miss.slot ? { slot: t.miss.slot, values: (t.miss.values || []).slice() } : null,
      missBuffer: t.missBuffer ? JSON.parse(JSON.stringify(t.missBuffer)) : null,
      quickRetry: t.quickRetry ? JSON.parse(JSON.stringify(t.quickRetry)) : null,
      swap: packSwap(t.swap),
      rest: packRest(t.rest)
    };
  }
  /** 把存档快照填回训练页状态。没有用户内容时不改状态，返回 false。不恢复结算页。 */
  function applyOpenSession(t, snap) {
    if (!sessionTouched(snap)) return false;
    var copy = JSON.parse(JSON.stringify(snap));
    t.programId = copy.programId || null;
    t.day = copy.day || null;
    t.drafts = copy.drafts || {};
    t.deloads = copy.deloads || {};
    t.orderByDay = sessionOrder(copy.orderByDay) || {};
    t.focusByDay = copy.focusByDay || {};
    t.focus = copy.focus || null;
    t.focusKey = copy.focusKey || '';
    t.open = !!copy.open;
    t.menu = !!copy.menu;
    if (copy.date) t.date = copy.date;
    t.bw = copy.bw || '';
    t.note = copy.note || '';
    t.recordId = copy.recordId || null;
    t.createdAt = copy.createdAt || null;
    t.deload = copy.deload;
    t.draft = copy.recordId && copy.draft ? copy.draft : ((t.day && t.drafts[t.day]) || null);
    t.log = copy.log || null;
    t.gate = copy.gate || null;
    t.gates = copy.gates || {};
    t.miss = copy.miss || null;
    t.missBuffer = copy.missBuffer || {};
    t.quickRetry = copy.quickRetry || null;
    t.swap = copy.swap || null;
    t.rest = copy.rest || null;
    t.result = null;
    t.celebrate = null;
    return true;
  }
  function pickOpenSession(local, backup) {
    var a = sessionTouched(local) ? local : null;
    var b = sessionTouched(backup) ? backup : null;
    if (!a || !b) return a || b || null;
    return (b.savedAt || 0) > (a.savedAt || 0) ? b : a;
  }
  function usableDb(d) {
    return !!(d && typeof d === 'object' && d.params && Array.isArray(d.days));
  }
  /** 档案新旧：配置时间、记录修改时间、删除标记，取最晚的一个 */
  function dbStamp(d) {
    if (!d) return 0;
    var stamp = d.cfgAt || 0;
    (d.records || []).forEach(function (r) {
      var t = r.updatedAt || r.createdAt || 0;
      if (t > stamp) stamp = t;
    });
    var tomb = d.tomb || {};
    Object.keys(tomb).forEach(function (id) { if (tomb[id] > stamp) stamp = tomb[id]; });
    return stamp;
  }
  /**
   * 两份都能用的档案里留更新的那份。
   * 时间相同则留下记录更多的（空档案盖住完整档案时，以还有记录的那份为准）。
   * 完全相同则留 local，避免每次启动来回写。
   */
  function pickStoredDb(local, backup) {
    var a = usableDb(local) ? local : null;
    var b = usableDb(backup) ? backup : null;
    if (!a || !b) return a || b || null;
    // 浏览计划的空档案，即使刚保存过器材设置，也不能覆盖旧设备的零记录计划。
    if (!a.days.length && !(a.records || []).length && b.days.length) return b;
    if (!b.days.length && !(b.records || []).length && a.days.length) return a;
    var as = dbStamp(a), bs = dbStamp(b);
    if (as !== bs) return bs > as ? b : a;
    var ar = (a.records || []).length, br = (b.records || []).length;
    if (ar !== br) return br > ar ? b : a;
    return a;
  }
  /**
   * 启动时能不能写一份初始空档案。
   * localStatus: 'ok' | 'missing' | 'corrupt' | 'error'
   * 键不存在、并且备份里也没有档案，才允许写入默认值。
   * 读抛错或 JSON 损坏时不写，避免把已有本地缓存盖成空数据。
   */
  function storageDecision(localStatus, localValue, backup) {
    var local = localStatus === 'ok' ? localValue : null;
    var picked = pickStoredDb(local, backup);
    var writeDefault = !picked && (localStatus === 'missing' || (localStatus === 'ok' && localValue == null));
    return { db: picked, writeDefault: writeDefault, writeBack: !!(picked && picked !== local) };
  }

  // ================= 多设备同步：合并 =================
  /** 配置部分（参数、四天动作、自定义动作库、个人基线）——任何一项变化都会刷新 cfgAt */
  function cfgPart(db) { return JSON.stringify([db.params, db.days, db.customLib || [], db.exerciseBaselines || {}, normalizeGoals(db.goals), db.daysVersion, db.programs || null, db.activeProgramId || null, db.onboarding || null]); }
  /** 保存前调用：配置有变化就记下修改时间，同步时据此判断以哪台设备的配置为准 */
  function stampConfig(prevDb, db) {
    if (!prevDb || cfgPart(prevDb) !== cfgPart(db)) db.cfgAt = Date.now();
    return db;
  }
  function recTime(r) { return r.updatedAt || r.createdAt || 0; }
  /**
   * 合并两份数据（本机 local，云端 remote），纯函数：
   *  - 训练记录：按 id 取并集；同一条两边都有，取最后修改的那份；
   *  - 删除标记：并集；记录的修改时间早于删除时间就丢弃（删除优先于旧记录，晚于删除的重新保存会保留）；
   *  - 配置：取 cfgAt 较新的一方；相同时以云端为准（新设备首次连接时，用云端已有的配置）。
   */
  function mergeDb(local, remote) {
    if (!remote) return normalize(JSON.parse(JSON.stringify(local)));
    if (!local) return normalize(JSON.parse(JSON.stringify(remote)));
    var a = JSON.parse(JSON.stringify(local)), b = JSON.parse(JSON.stringify(remote));
    // 尚在选计划的设备没有可覆盖其他设备的计划配置。
    if (a.days.length && !b.days.length && !(b.records || []).length) return normalize(a);
    if (b.days.length && !a.days.length && !(a.records || []).length) return normalize(b);
    var tomb = Object.assign({}, a.tomb || {});
    Object.keys(b.tomb || {}).forEach(function (id) { tomb[id] = Math.max(tomb[id] || 0, b.tomb[id]); });
    var byId = {};
    (a.records || []).concat(b.records || []).forEach(function (r) {
      var cur = byId[r.id];
      if (!cur || recTime(r) > recTime(cur)) byId[r.id] = r;
    });
    var records = Object.keys(byId).map(function (id) { return byId[id]; }).filter(function (r) { return !(tomb[r.id] && tomb[r.id] >= recTime(r)); });
    records.sort(function (x, y) { return (x.createdAt || 0) - (y.createdAt || 0) || (x.id < y.id ? -1 : 1); });
    var cfgSrc = (a.cfgAt || 0) > (b.cfgAt || 0) ? a : b;
    var out = { version: cfgSrc.version || a.version, daysVersion: cfgSrc.daysVersion, params: cfgSrc.params, days: cfgSrc.days, customLib: cfgSrc.customLib || [],
      exerciseBaselines: cfgSrc.exerciseBaselines, goals: cfgSrc.goals,
      programs: cfgSrc.programs, activeProgramId: cfgSrc.activeProgramId, onboarding: cfgSrc.onboarding,
      cfgAt: Math.max(a.cfgAt || 0, b.cfgAt || 0), records: records, tomb: tomb };
    // 旧版客户端推上来的数据没有 programs：沿用另一方的计划元数据，避免一次同步把计划列表冲掉
    if (!out.programs) { var other = cfgSrc === a ? b : a; out.programs = other.programs; out.activeProgramId = other.activeProgramId; }
    if (!out.onboarding) { var o2 = cfgSrc === a ? b : a; out.onboarding = o2.onboarding; }
    // 旧客户端没有基线字段时保留另一方，避免一次同步把个人基线冲掉
    if (!out.exerciseBaselines) { var b2 = cfgSrc === a ? b : a; out.exerciseBaselines = (b2 && b2.exerciseBaselines) || {}; }
    if (!out.goals) { var g2 = cfgSrc === a ? b : a; out.goals = normalizeGoals(g2 && g2.goals); }
    return normalize(out);
  }
  /** 两份数据内容是否一致（忽略记录顺序），用于决定要不要写回本机 / 推送云端 */
  function sameDb(x, y) {
    if (!x || !y) return false;
    var k = function (d) {
      var rs = (d.records || []).slice().sort(function (p, q) { return p.id < q.id ? -1 : 1; });
      var tb = Object.keys(d.tomb || {}).sort().map(function (id) { return id + ':' + d.tomb[id]; });
      return JSON.stringify([cfgPart(d), d.cfgAt || 0, rs, tb]);
    };
    return k(x) === k(y);
  }
  function getRecord(db, id) { return db.records.filter(function (r) { return r.id === id; })[0] || null; }

  // 结算：保存后返回该次训练的判定结果
  function sessionResult(db, id) {
    var rp = replay(db);
    return rp.sessions.filter(function (s) { return s.rec.id === id; })[0] || null;
  }

  var PROGRESSION_RULES = {
    gzclp: {
      name: 'GZCLP · 线性三阶进阶',
      summary: 'T1 达到基础总次数（5×3+ 满 15 / 6×2+ 满 12 / 10×1+ 满 10）即固定加重，未达标立刻降阶；T2 完成留在当前组次加重，失败退阶；T3 末组 ≥ 25 次加重，不足则保持。',
      rules: [
        { title: 'T1 · 三阶进阶', rows: [
          ['5×3+', '总次数 ≥ 15（末组 ≥ 3）', '加重，继续 5×3+'], ['5×3+', '总次数 < 15', '进入 6×2+，重量不变'],
          ['6×2+', '总次数 ≥ 12（末组 ≥ 2）', '加重，继续 6×2+'], ['6×2+', '总次数 < 12', '进入 10×1+，重量不变'],
          ['10×1+', '总次数 ≥ 10（末组 ≥ 1）', '加重，继续 10×1+'], ['10×1+', '总次数 < 10', '休 2～3 天测新 5RM，按新 5RM × 85% 重置回 5×3+；未测则按当前重量 × 85%']] },
        { title: 'T2 · 退阶重置', rows: [
          ['3×10 / 3×8 / 3×6', '全部完成', '加重，留在当前组次'],
          ['3×10', '无法完成', '降为 3×8，重量不变'], ['3×8', '无法完成', '降为 3×6，重量不变'],
          ['3×6', '无法完成', '重置回 3×10。以本轮首次完成的 3×10 为基准小幅上调（哑铃 +1 档，杠铃/器械 +1～2 档且 ≤ 9 kg，封顶不超过失败重量的 85%）；若本轮未完成过 3×10，按失败重量的 80% 重新起步'],
          ['自重 3×10', '全部完成', '建议改做负重版本，不再显示加重 +0kg']] },
        { title: 'T3', rows: [
          ['3×15+', '末组 AMRAP ≥ 阈值(25)', '加重'], ['3×15+', '末组 AMRAP < 阈值(25)', '重量保持不变'],
          ['自重', '末组 ≥ 阈值(25)', '建议改做负重版本']] },
        { title: '减载周规则', rows: [['每 6 周', '计划内减载', 'T1 −50%，T2 −40%，T3 少 1 组，不打乱进阶链']] }
      ],
      general: [
        '循环顺序：A1 → B1 → A2 → B2 依次滚动，不固定星期几',
        '组间休息：T1 3~5 分钟，T2 2~3 分钟，T3 60~90 秒',
        '减载：每 6 周 1 次，T1 −50%，T2 −40%，T3 减 1 组（不改变进阶链）',
        '默认步幅：杠铃下肢 +5 kg、上肢 +2.5 kg，T3 按器械最小档位；默认每次加 1 档，可在设置中按需开启末组自适应多档加重',
        '末组 AMRAP：保持动作质量，留 1～2 次余力（T1 建议上限不超过 10 次）',
        '推荐重量：T1=1RM×76.5%（5RM 约 85%）；T2≈1RM×动作系数×65%；T3≈1RM×动作系数×50%',
        '哑铃档位：10 kg 及以下沿用原细档（常见每 1 kg 或每 2 kg），超过 10 kg 直到 20 kg 每档 +2 kg，从 20 kg 起每档 +2.5 kg',
        '固定动作进阶：本版每周 4 练，每次 5 项，不按 8 周自动轮换 T2/T3；所有位置沿各自阶段持续推进，直到触发降阶重置或手动更换动作',
        '记录原则：只填 AMRAP 次数或完成情况，阶段与重量自动推算'
      ]
    },
    w531: {
      name: '5/3/1 · Wendler 经典百分比波浪',
      summary: '以训练最大重量（TM = 1RM × 90%）为计算基准。主项 4 周波浪，BBB 5×10 固定积累容量。',
      rules: [
        { title: '主项四周百分比波浪', rows: [
          ['第 1 周 (3×5+)', '65%×5, 75%×5, 85%×5+', '末组 AMRAP 尽量多做，突破次数'],
          ['第 2 周 (3×3+)', '70%×3, 80%×3, 90%×3+', '中高强度，冲刺大重量次数'],
          ['第 3 周 (5/3/1+)', '75%×5, 85%×3, 95%×1+', '极限周，冲 1+ 爆发力与信心'],
          ['第 4 周 (减载)', '40%×5, 50%×5, 60%×5', '减载恢复，不冲 AMRAP，促进神经修复']] },
        { title: '进阶与周期判定', rows: [
          ['深蹲 / 硬拉', '这一轮四周的规定组都完成', '下轮训练最大重量 +5 kg（下肢）'],
          ['卧推 / 实力推', '这一轮四周的规定组都完成', '下轮训练最大重量 +2.5 kg（上肢）'],
          ['有一周没完成', '这一轮里任一周规定次数没做满', '这一轮不加训练最大重量'],
          ['连续两轮没完成', '连续两轮都有规定组没做满', '训练最大重量 × 0.9，向下对齐到档位']] },
        { title: 'BBB 与孤立', rows: [
          ['BBB (Boring But Big)', '主项后同动作 5×10', '重量固定为当前 TM 的 50%，专注肌肉量'],
          ['孤立', '推、拉、单腿/核心', '每类每天 25~50 次总量，双重进阶（8–12 次）']] }
      ],
      general: [
        '训练最大重量（TM）取各项 1RM 的 90%，向下对齐到 2.5 kg 档位',
        '休息时间：主项重组 3~5 分钟，BBB 组 90~120 秒，孤立 60 秒',
        '第 4 周减载：必须严格减载，即使感觉良好也不要冲重量，为下一轮蓄力'
      ]
    },
    linear: {
      name: '线性加重进阶 (Linear Progression)',
      summary: '完成规定组次即加重。连续失败次数达到计划上限后，按比例减重。',
      rules: [
        { title: '主项线性进阶', rows: [
          ['规定组次全部完成', '纯组次（如 5×5 / 3×5）或末组 AMRAP 达标', '下次训练加重（按该动作预设步幅 +2.5 或 +5 kg）'],
          ['AMRAP 冲刺（部分计划）', '如 Greyskull LP 末组 ≥ 10 次', '本版 Greyskull LP 主项达标后可双倍加重'],
          ['触发失败上限', '达到该计划失败次数（1 / 2 / 3 次）', '按计划比例减重 10%～15%，重新线性累积']] },
        { title: '辅助与孤立进阶', rows: [
          ['双重进阶', '按各动作目标次数区间（如 6–8 / 8–12 / 15–20）', '全部组达到区间上限后加重回到下限；低于下限 2 次减轻']] }
      ],
      general: [
        '加重步幅：按动作设定（上肢通常 +2.5 kg，下肢 +2.5～5 kg；哑铃按可用档位调整）',
        '安全与动作质量：末组 AMRAP 保持动作标准、留 1 次余力，切忌力竭变形',
        '卸重重置：触发卸重并非倒退，而是释放累积疲劳、用更好质量重新刷新纪录'
      ]
    },
    dual: {
      name: '双重进阶 (Dual Progression)',
      summary: '先逐组增加次数。重量可调时，做满上限后再加重；使用固定哑铃时维持重量，练稳动作。',
      rules: [
        { title: '双重进阶判定', rows: [
          ['满组满次', '所有组均达到次数上限（如 12/12/12）', '重量可调时加一档，次数回到区间下限（如 8 次）'],
          ['区间内累积', '各组在区间内（如 12/10/9）', '重量保持不变，下次继续争取多做 1~2 次'],
          ['跌破下限', '任一组比次数下限少 2 次或更多', '有更轻的档位时降低一档，固定哑铃不自动调重']] },
        { title: '常用次数区间', rows: [
          ['大肌群复合 (6–10)', '主项、推胸、划船、深蹲变式', '兼顾机械张力与力量增长'],
          ['变式 (8–12)', '哑铃推举、引体、分腿蹲、下拉', '保持动作幅度，逐组增加次数'],
          ['孤立 (10–15 / 12–20)', '侧平举、面拉、弯举、腿屈伸', '控制动作，避免借力']] }
      ],
      general: [
        '重量可调时，按器材实际可用档位调整；固定哑铃只记录单只重量和各组次数',
        '下放时保持控制，动作不稳时先停下，记录实际完成的次数',
        '各计划保持固定动作编排，不强制自动轮换，专注该周期的渐进超负荷'
      ]
    },
    cardio: {
      name: '有氧训练 (Cardio)',
      summary: '以目标分钟为单位。稳态有氧（LISS）或高低间歇（HIIT），记录运动时长与消耗。',
      rules: [
        { title: '判定与记录', rows: [
          ['完成判定', '实际运动时长 ≥ 目标分钟', '打勾完成；不计入力量吨位，不推算 1RM'],
          ['渐进超负荷', '体能适应后', '每周增加 2~5 分钟，或增加坡度/阻力/配速']] },
        { title: '常见健身房有氧模式', rows: [
          ['跑步机坡走', '坡度 8~12，速度 4.5~5.5 km/h', '低冲击、高燃脂、保护膝盖'],
          ['健身单车', '阻力中等，踏频 70~80 rpm', '下肢血液循环、关节友好'],
          ['椭圆机 / 楼梯机', '全身体能、核心稳定', '热量消耗大，适合高效减脂']] }
      ],
      general: [
        '力量优先：减脂期力量在前保住肌肉，有氧在后清空糖原加速燃脂',
        '心率区间：减脂推荐最大心率 60%~75%（能够连续说话但不喘）',
        '恢复与补水：有氧后补充水分与电解质，避免过度脱水'
      ]
    }
  };
  function progressionRules(progId, rolling, program) {
    var base = PROGRESSION_RULES[progId] || PROGRESSION_RULES.dual;
    if (!rolling) return base;
    var rules = clone(base);
    var id = program && program.ruleVersion && program.template;
    var meta = id && templateCatalog().find(function (c) { return c.id === id; });
    if (progId === 'gzclp') {
      if (id) rules.rules = rules.rules.filter(function (r) { return r.title !== '减载周规则'; });
      rules.general = [
        '每轮 A1 → B1 → A2 → B2，没完成的训练日顺延。',
        'T1 休息 3–5 分钟，T2 休息 2–3 分钟，T3 休息 60–90 秒。末组保留一两次余力。',
        id ? '不设固定减载轮。恢复不足时多留余力，按实际完成的组次进阶。' : '每 6 轮减载一次：T1 −50%，T2 −40%，T3 少 1 组，下一轮恢复原进度。'
      ];
    } else if (progId === 'w531') {
      rules.summary = '主项以训练最大重量（1RM 的 90% 向下取整）为基准。每四轮一个波浪，第四轮减载。';
      rules.rules = [
        { title: '每轮按训练最大重量的百分比安排', rows: [
          ['第 1 轮', '65%×5、75%×5、85%×5+', '积累训练量'],
          ['第 2 轮', '70%×3、80%×3、90%×3+', '提高强度'],
          ['第 3 轮', '75%×5、85%×3、95%×1+', '高强度练习'],
          ['第 4 轮', '40%×5、50%×5、60%×5', '不追加次数，BBB 减至 3 组']
        ] }
      ];
      rules.general = ['每个主项独立判定。完成规定组次后，下个波浪上肢加 2.5 kg、下肢加 5 kg。',
        '未达标的主项先保持，连续两个波浪未达标则下调至 90%，向下对齐档位。'];
    } else if (meta && meta.guidance && progId === 'linear') {
      rules.summary = meta.blurb + meta.guidance;
      var rows = {
        sl5x5: [['全部达标', '深蹲、卧推、划船、实力推', '下次加 2.5 kg；硬拉加 5 kg'], ['未达标', '同动作连续三次', '减重 10%']],
        greyskull: [['全部达标', '末组做满 10 次', '加两个步幅，未到 10 次加一个步幅'], ['未达标', '前组不足先保持', '末组不足 5 次减重 10%']],
        fierce5: [['训练周达标', '每三练结算一次', '上肢加 2.5 kg，下肢加 5 kg'], ['未达标', '同动作连续两次', '减重 15%']],
        ppl: [['主项达标', '完成规定组次', '硬拉加 5 kg，其他主项加 2.5 kg'], ['主项未达标', '同动作连续三次', '减重 10%'], ['辅助动作', '各组达到上限', '加重后从下限开始']]
      };
      if (rows[id]) rules.rules = [{ title: program.name, rows: rows[id] }];
      rules.general = [meta.guidance, '末组余力只作记录，不改写专属加重或回退。'];
    } else {
      if (meta && meta.guidance && progId === 'dual') {
        rules.summary = meta.guidance + '没有指定负荷的动作按双重进阶。';
        rules.general = [meta.guidance, '有明确重量安排时优先按计划执行。'];
      }
      rules.general.push('普通双重进阶动作可选填末组感受。达标但吃力时先保持；未达标时按实际组次处理。');
    }
    return rules;
  }
  function ruleModeNote(P) {
    var th = (P && P.t3Threshold) || 25;
    var base = '本版 GZCLP：T1 按 5×3+ → 6×2+ → 10×1+ 阶梯，达基础总次数（15 / 12 / 10）即固定加 1 档，未达标立刻降阶，10×1+ 失败按新 5RM 的 85% 重置回 5×3+；T2 完成留在当前组次加重，3×6 失败重置回 3×10；T3 末组 ≥ ' + th + ' 次加重，不足保持。';
    if (!P || !P.adaptive) return base;
    return base + '已开启自适应多档加重：末组次数远超目标时，按 Epley 估算偏轻幅度，取一半、最多加 3 档（T3 超过阈值 10 次以上加 2 档）。';
  }
  var RULES = PROGRESSION_RULES.gzclp.rules;
  var GENERAL_RULES = PROGRESSION_RULES.gzclp.general;

  /** 读取共享底座 1RM（只读用户设定的基础 1RM 底座，绝不再用 GZCLP 或其他计划的训练历史反推覆盖）。 */
  function baseOneRM(db, lift) {
    var rm = db && db.params && db.params.oneRM ? Number(db.params.oneRM[lift]) : 0;
    return rm > 0 && isFinite(rm) ? fix(rm) : 0;
  }
  function hasTrainingMax(db) {
    return LIFT_ORDER.every(function (lift) { return floorTo(baseOneRM(db, lift) * 0.9, 2.5) > 0; });
  }
  function baseParamsOf(db) {
    var dp = defaultParams();
    var p = Object.assign({}, pickKeys(dp, BASE_KEYS), pickKeys(db && db.params, BASE_KEYS));
    p.oneRM = { bench: baseOneRM(db, 'bench'), squat: baseOneRM(db, 'squat'), deadlift: baseOneRM(db, 'deadlift'), ohp: baseOneRM(db, 'ohp') };
    return p;
  }
  function seedDbFor(db) {
    return Object.assign({}, db, { params: baseParamsOf(db) });
  }
  function libSlot(id, role, name, prog, scheme, lift) {
    var lb = libFind(name);
    var eq = lb ? lb.equip : (scheme.equip || '杠铃');
    return {
      id: id, role: normalizeRole(role, eq, prog), name: name, equip: eq, lift: lift || null,
      init: { type: 'fixed', value: scheme.weight || 0 }, step: null, roundProg: false, noRotate: true,
      prog: prog, scheme: scheme
    };
  }
  /** 非 GZCLP 计划独立播种：直接从共享用户 1RM 底座按该计划目标强度换算，绝不经过 GZCLP 专属系数或其他计划训练历史。 */
  function seedByScheme(db, name, opts) {
    opts = opts || {};
    var lb = libFindIn(db, name);
    var equip = (lb && lb.equip) || normEquip(opts.equip);
    if (equip === '有氧' || equip === '自重') return 0;
    if (lb && !baseOneRM(db, lb.base)) return recommendWeight(db, name, lb.role, { preferLast: false, pct: opts.pct }).weight;
    if (opts.allowManualBaseline) {
      var base = libValue(db.exerciseBaselines, name);
      if (base && base.source === 'manual' && base.lastWeight > 0) return fix(base.lastWeight);
    }
    var m = weightFromBase(db.params, lb, opts.pct, { minWeight: opts.minWeight, equip: equip });
    return m.weight;
  }
  function dualSlot(db, id, role, name, sets, lo, hi, step, lift, opts) {
    opts = opts || {};
    var bw = equipOf(name) === '自重';
    var pct = opts.pct > 0 ? opts.pct : repRangePct(lo, hi);
    var scheme = {
      sets: sets, repMin: lo, repMax: hi, step: bw ? 0 : step,
      weight: seedByScheme(db, name, { pct: pct, minWeight: opts.minWeight, allowManualBaseline: !lift })
    };
    if (opts.rest > 0) scheme.rest = opts.rest;
    if (opts.equip) scheme.equip = opts.equip;
    return libSlot(id, role, name, 'dual', scheme, lift || null);
  }
  function linSlot(db, id, role, name, sets, reps, step, lift, opts) {
    opts = opts || {};
    var pct = opts.pct > 0 ? opts.pct : (sets === 1 ? 0.55 : 0.60);
    var scheme = {
      sets: sets, reps: reps, step: step, inc: opts.inc || 2.5, pct: pct,
      amrap: opts.amrap !== false,
      failLimit: opts.failLimit > 0 ? opts.failLimit : 3,
      deloadRatio: opts.deloadRatio > 0 && opts.deloadRatio < 1 ? opts.deloadRatio : 0.9,
      weight: seedByScheme(db, name, { pct: pct, minWeight: opts.minWeight, allowManualBaseline: false })
    };
    if (opts.doubleAt > 0) scheme.doubleAt = opts.doubleAt;
    if (opts.rest > 0) scheme.rest = opts.rest;
    return libSlot(id, role, name, 'linear', scheme, lift || null);
  }

  // StrongLifts 5×5：每练切换 A/B，不在第三练后重排。采用入门步幅。
  // https://stronglifts.com/stronglifts-5x5/workout-program/
  // https://stronglifts.com/stronglifts-5x5/progress/
  function sl5x5Days(db) {
    var sd = seedDbFor(db);
    var opt = function (minW) { return { amrap: false, failLimit: 3, deloadRatio: 0.9, pct: 0.50, minWeight: minW, rest: 180 }; };
    return [
      { id: 'SL1', name: '训练 A · 蹲推划', slots: [
        linSlot(sd, 'SL11', 'main', '杠铃深蹲', 5, 5, 2.5, 'squat', opt(20)),
        linSlot(sd, 'SL12', 'main', '平板卧推', 5, 5, 2.5, 'bench', opt(20)),
        linSlot(sd, 'SL13', 'main', '潘德雷划船', 5, 5, 2.5, null, opt(30))
      ] },
      { id: 'SL2', name: '训练 B · 蹲举拉', slots: [
        linSlot(sd, 'SL21', 'main', '杠铃深蹲', 5, 5, 2.5, 'squat', opt(20)),
        linSlot(sd, 'SL22', 'main', '站姿实力推', 5, 5, 2.5, 'ohp', opt(20)),
        linSlot(sd, 'SL23', 'main', '传统硬拉', 1, 5, 5, 'deadlift', opt(40))
      ] }
    ];
  }

  // Phrak's Greyskull LP：https://pastebin.com/VTbYncHD
  // 推和拉每练交替，下肢每三练蹲、拉、蹲。两种节奏每六练重合。
  // 单侧可配 0.625 kg 时用原版小步幅，否则按常见配片翻倍。创建时冻结，后续改底座不改回放。
  function greyskullDays(db) {
    var sd = seedDbFor(db);
    var micro = (sd.params.plates || []).some(function (p) { return Number(p) === 0.625; });
    var upper = micro ? 1.25 : 2.5;
    function liftSlot(id, name, lift, step, rest) {
      var slot = linSlot(sd, id, 'main', name, lift === 'deadlift' ? 1 : 3, 5, step, lift, {
        inc: upper, failLimit: 1, doubleAt: 10, rest: rest
      });
      slot.scheme.finalSetReset = true;
      return slot;
    }
    return [1, 2, 3, 4, 5, 6].map(function (n) {
      var id = 'GS' + n, bench = n % 2 === 1, deadlift = n % 3 === 2;
      var pull = liftSlot(id + '2', bench ? '潘德雷划船' : '负重引体向上', null, upper, 150);
      if (!bench) {
        // 引体以外加重量记录，先空手反握，达标后才开始挂片。
        pull.init.value = pull.scheme.weight = 0;
        pull.scheme.chinUp = true;
      }
      return { id: id, name: '全身 ' + n + ' · ' + (bench ? '卧推划船' : '推举引体') + (deadlift ? '硬拉' : '深蹲'), slots: [
        liftSlot(id + '1', bench ? '平板卧推' : '站姿实力推', bench ? 'bench' : 'ohp', upper, 180),
        pull,
        liftSlot(id + '3', deadlift ? '传统硬拉' : '杠铃深蹲', deadlift ? 'deadlift' : 'squat', upper * 2, 180)
      ] };
    });
  }

  /** Jim Wendler 5/3/1 Boring But Big：4 练极简 4 项结构（主项 3 组 + BBB 5×10 + 1 背拉 + 1 低疲劳辅助，总 14 组控疲劳）。 */
  function fiveDays(db) {
    var sd = seedDbFor(db);
    function main(id, name, lift, step) {
      var tm0 = floorTo(baseOneRM(db, lift) * 0.9, 2.5);
      return libSlot(id, 'main', name, 'w531', { step: step, inc: 2.5, weight: tm0, rest: 180, checkSets: true }, lift);
    }
    function bbb(id, name, link, lift) {
      return libSlot(id, 'assist', name, 'fixed', { sets: 5, reps: 10, pct: 0.5, inc: 2.5, link: link, halfOnDeload: true, weight: 0, rest: 105 }, lift);
    }
    return [
      { id: 'F1', name: '实力推', slots: [
        main('F1M', '站姿实力推', 'ohp', 2.5),
        bbb('F1B', '站姿实力推', 'F1M', 'ohp'),
        dualSlot(sd, 'F1A1', 'accessory', '高位下拉', 3, 8, 12, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'F1A2', 'accessory', '悬垂举腿', 3, 10, 15, 0, null, { rest: 60 })
      ] },
      { id: 'F2', name: '硬拉', slots: [
        main('F2M', '传统硬拉', 'deadlift', 5),
        bbb('F2B', '传统硬拉', 'F2M', 'deadlift'),
        dualSlot(sd, 'F2A1', 'accessory', '坐姿划船', 3, 8, 12, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'F2A2', 'accessory', '卷腹', 3, 12, 15, 0, null, { rest: 60 })
      ] },
      { id: 'F3', name: '卧推', slots: [
        main('F3M', '平板卧推', 'bench', 2.5),
        bbb('F3B', '平板卧推', 'F3M', 'bench'),
        dualSlot(sd, 'F3A1', 'accessory', '胸部支撑划船', 3, 8, 12, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'F3A2', 'accessory', '面拉', 3, 15, 20, 1.25, null, { rest: 60 })
      ] },
      { id: 'F4', name: '深蹲', slots: [
        main('F4M', '杠铃深蹲', 'squat', 5),
        bbb('F4B', '杠铃深蹲', 'F4M', 'squat'),
        dualSlot(sd, 'F4A1', 'accessory', '引体向上', 3, 6, 10, 0, null, { rest: 75 }),
        dualSlot(sd, 'F4A2', 'accessory', '坐姿腿弯举', 3, 10, 15, 2.5, null, { rest: 60 })
      ] }
    ];
  }

  // Fierce 5 Novice：https://forum.bodybuilding.com/showthread.php?t=159678631
  // ABA / BAB；每三练为一训练周，重复出现的动作只在本周最后一次达标后加重。
  // 原版最后一对超级组拆成两项记录。腹部按次数进阶，不加负重。
  function fierce5Days(db) {
    var sd = seedDbFor(db);
    return [1, 2, 3, 4, 5, 6].map(function (n) {
      var id = 'F5' + n, a = n % 2 === 1;
      function weekly(i, role, name, sets, reps, step, lift, rest) {
        var slot = linSlot(sd, id + i, role, name, sets, reps, step, lift, {
          amrap: false, failLimit: 2, deloadRatio: 0.85, rest: rest,
          pct: reps === 5 ? 0.60 : repRangePct(reps, reps)
        });
        slot.scheme.weekly = true;
        return slot;
      }
      function abs() {
        var slot = dualSlot(sd, id + '5', 'accessory', '悬垂举腿', 2, 15, 20, 0, null, { rest: 60 });
        slot.scheme.repsOnly = true;
        return slot;
      }
      return { id: id, name: '全身 ' + (a ? 'A' : 'B') + Math.ceil(n / 2), slots: a ? [
        weekly(1, 'main', '杠铃深蹲', 3, 5, 5, 'squat', 180),
        weekly(2, 'main', '平板卧推', 3, 5, 2.5, 'bench', 180),
        weekly(3, 'assist', '潘德雷划船', 3, 8, 2.5, null, 120),
        weekly(4, 'accessory', '面拉', 3, 10, 2.5, null, 60),
        weekly(5, 'accessory', '提踵', 2, 15, 5, null, 60),
        weekly(6, 'accessory', '绳索下压', 2, 10, 2.5, null, 60)
      ] : [
        weekly(1, 'main', '前蹲', 3, 5, 5, null, 180),
        weekly(2, 'main', '站姿实力推', 3, 5, 2.5, 'ohp', 180),
        weekly(3, 'assist', '罗马尼亚硬拉', 3, 8, 5, null, 120),
        weekly(4, 'assist', '高位下拉', 3, 8, 2.5, null, 120),
        abs(),
        weekly(6, 'accessory', '杠铃弯举', 2, 10, 2.5, null, 60)
      ] };
    });
  }

  /** Lyle McDonald Generic Bulking Routine (GBR)：经典 4 练纯肌肥大上下肢（每节精炼 5 项 / 15–16 组）。 */
  function gbrDays(db) {
    var sd = seedDbFor(db);
    return [
      { id: 'L1', name: '下肢 A', slots: [
        dualSlot(sd, 'L11', 'main', '杠铃深蹲', 4, 6, 8, 2.5, 'squat', { rest: 180 }),
        dualSlot(sd, 'L12', 'assist', '罗马尼亚硬拉', 3, 6, 8, 2.5, null, { rest: 150 }),
        dualSlot(sd, 'L13', 'assist', '腿举', 3, 10, 12, 5, null, { rest: 120 }),
        dualSlot(sd, 'L14', 'accessory', '坐姿腿弯举', 3, 10, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'L15', 'accessory', '提踵', 3, 10, 12, 5, null, { rest: 60 })
      ] },
      { id: 'U1', name: '上肢 A', slots: [
        dualSlot(sd, 'U11', 'main', '平板卧推', 4, 6, 8, 2.5, 'bench', { rest: 180 }),
        dualSlot(sd, 'U12', 'main', '杠铃划船', 4, 6, 8, 2.5, null, { rest: 150 }),
        dualSlot(sd, 'U13', 'assist', '坐姿哑铃推肩', 3, 10, 12, 2, null, { rest: 120 }),
        dualSlot(sd, 'U14', 'assist', '高位下拉', 2, 10, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'U15', 'accessory', '绳索下压', 2, 12, 15, 2.5, null, { rest: 60 })
      ] },
      { id: 'L2', name: '下肢 B', slots: [
        dualSlot(sd, 'L21', 'main', '传统硬拉', 3, 6, 8, 2.5, 'deadlift', { rest: 180 }),
        dualSlot(sd, 'L22', 'assist', '腿举', 4, 6, 8, 5, null, { rest: 150 }),
        dualSlot(sd, 'L23', 'accessory', '坐姿腿屈伸', 3, 10, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'L24', 'accessory', '俯卧腿弯举', 3, 10, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'L25', 'accessory', '悬垂举腿', 3, 10, 15, 0, null, { rest: 60 })
      ] },
      { id: 'U2', name: '上肢 B', slots: [
        dualSlot(sd, 'U21', 'main', '上斜哑铃卧推', 4, 6, 8, 2, null, { rest: 150 }),
        dualSlot(sd, 'U22', 'assist', '引体向上', 4, 6, 8, 0, null, { rest: 150 }),
        dualSlot(sd, 'U23', 'main', '站姿实力推', 3, 8, 12, 2.5, 'ohp', { rest: 120 }),
        dualSlot(sd, 'U24', 'assist', '坐姿划船', 2, 10, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'U25', 'accessory', 'EZ杆弯举', 2, 12, 15, 2.5, null, { rest: 60 })
      ] }
    ];
  }

  /** Brandon Campbell PHUL：4 练力量 + 肌肥大上下肢（每节精炼 5 项 / 16–17 组，去除垃圾容量与疲劳过载）。 */
  function phulDays(db) {
    var sd = seedDbFor(db);
    return [
      { id: 'UP', name: '上肢力量', slots: [
        dualSlot(sd, 'UP1', 'main', '平板卧推', 4, 3, 5, 2.5, 'bench', { rest: 180 }),
        dualSlot(sd, 'UP2', 'main', '杠铃划船', 4, 3, 5, 2.5, null, { rest: 180 }),
        dualSlot(sd, 'UP3', 'assist', '站姿实力推', 3, 5, 8, 2.5, 'ohp', { rest: 150 }),
        dualSlot(sd, 'UP4', 'assist', '高位下拉', 3, 6, 10, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'UP5', 'accessory', '杠铃弯举', 3, 8, 10, 2.5, null, { rest: 75 })
      ] },
      { id: 'LP', name: '下肢力量', slots: [
        dualSlot(sd, 'LP1', 'main', '杠铃深蹲', 4, 3, 5, 2.5, 'squat', { rest: 180 }),
        dualSlot(sd, 'LP2', 'main', '传统硬拉', 3, 3, 5, 2.5, 'deadlift', { rest: 180 }),
        dualSlot(sd, 'LP3', 'assist', '腿举', 3, 8, 12, 5, null, { rest: 120 }),
        dualSlot(sd, 'LP4', 'accessory', '坐姿腿弯举', 3, 8, 10, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'LP5', 'accessory', '提踵', 3, 8, 12, 5, null, { rest: 60 })
      ] },
      { id: 'UH', name: '上肢肌肥大', slots: [
        dualSlot(sd, 'UH1', 'assist', '上斜哑铃卧推', 4, 8, 12, 2, null, { rest: 120 }),
        dualSlot(sd, 'UH2', 'assist', '坐姿划船', 4, 8, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'UH3', 'assist', '对握高位下拉', 3, 8, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'UH4', 'accessory', '哑铃侧平举', 3, 12, 15, 1, null, { rest: 60 }),
        dualSlot(sd, 'UH5', 'accessory', '绳索下压', 3, 10, 12, 2.5, null, { rest: 60 })
      ] },
      { id: 'LH', name: '下肢肌肥大', slots: [
        dualSlot(sd, 'LH1', 'assist', '前蹲', 4, 8, 12, 2.5, null, { rest: 150 }),
        dualSlot(sd, 'LH2', 'assist', '罗马尼亚硬拉', 3, 8, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'LH3', 'assist', '保加利亚分腿蹲', 3, 8, 12, 2, null, { rest: 90 }),
        dualSlot(sd, 'LH4', 'accessory', '坐姿腿屈伸', 4, 10, 15, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'LH5', 'accessory', '提踵', 3, 12, 15, 5, null, { rest: 60 })
      ] }
    ];
  }

  /** Layne Norton PHAT（2011）：示例每个增肌日先做 6×3，取力量日 3–5 次重量的 65–70% 下限。 */
  function phatDays(db) {
    var sd = seedDbFor(db);
    var row = dualSlot(sd, 'D11', 'main', '杠铃划船', 3, 3, 5, 2.5, null, { rest: 180 });
    var press = dualSlot(sd, 'D12', 'main', '哑铃卧推', 3, 3, 5, 2, null, { rest: 180 });
    var squat = dualSlot(sd, 'D21', 'main', '杠铃深蹲', 3, 3, 5, 2.5, 'squat', { rest: 180 });
    function speed(id, power) {
      power.scheme.phatPower = true;
      var s = libSlot(id, 'assist', power.name, 'fixed', {
        phatSpeed: true, powerLink: power.id, pct: 0.65, sets: 6, reps: 3, rest: 90,
        inc: incOf(power, sd.params), minWeight: lightest(sd.params, power.equip)
      });
      s.init.value = s.scheme.weight = phatSpeedWeight(s, power.init.value);
      return s;
    }
    return [
      { id: 'D1', name: '上肢力量', slots: [
        row, press,
        dualSlot(sd, 'D13', 'assist', '引体向上', 3, 6, 10, 0, null, { rest: 120 }),
        dualSlot(sd, 'D14', 'assist', '坐姿哑铃推肩', 3, 6, 10, 2, null, { rest: 120 }),
        dualSlot(sd, 'D15', 'accessory', 'EZ杆弯举', 3, 6, 10, 2.5, null, { rest: 75 })
      ] },
      { id: 'D2', name: '下肢力量', slots: [
        squat,
        dualSlot(sd, 'D22', 'assist', '罗马尼亚硬拉', 3, 5, 8, 2.5, null, { rest: 150 }),
        dualSlot(sd, 'D23', 'assist', '哈克深蹲', 3, 6, 10, 5, null, { rest: 120 }),
        dualSlot(sd, 'D24', 'accessory', '坐姿腿弯举', 3, 6, 10, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'D25', 'accessory', '提踵', 3, 8, 10, 5, null, { rest: 60 })
      ] },
      { id: 'D3', name: '背与肩肌肥大', slots: [
        speed('D31', row),
        dualSlot(sd, 'D32', 'assist', '坐姿划船', 3, 8, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, 'D33', 'assist', '单臂哑铃划船', 3, 10, 12, 2, null, { rest: 75 }),
        dualSlot(sd, 'D34', 'assist', '坐姿哑铃推肩', 3, 8, 12, 2, null, { rest: 90 }),
        dualSlot(sd, 'D35', 'accessory', '哑铃侧平举', 4, 12, 15, 1, null, { rest: 60 })
      ] },
      { id: 'D4', name: '下肢肌肥大', slots: [
        speed('D41', squat),
        dualSlot(sd, 'D42', 'assist', '腿举', 3, 10, 15, 5, null, { rest: 120 }),
        dualSlot(sd, 'D43', 'assist', '罗马尼亚硬拉', 3, 8, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, 'D44', 'accessory', '俯卧腿弯举', 3, 10, 15, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'D45', 'accessory', '坐姿腿屈伸', 4, 12, 15, 2.5, null, { rest: 75 })
      ] },
      { id: 'D5', name: '胸与手臂肌肥大', slots: [
        speed('D51', press),
        dualSlot(sd, 'D52', 'assist', '上斜哑铃卧推', 3, 8, 12, 2, null, { rest: 90 }),
        dualSlot(sd, 'D53', 'accessory', '绳索夹胸', 3, 12, 15, 2.5, null, { rest: 75 }),
        dualSlot(sd, 'D54', 'accessory', '上斜哑铃弯举', 3, 10, 12, 1, null, { rest: 60 }),
        dualSlot(sd, 'D55', 'accessory', '过头绳索臂屈伸', 4, 10, 12, 2.5, null, { rest: 60 })
      ] }
    ];
  }

  // Metallicadpa：https://www.reddit.com/r/Fitness/comments/37ylk5/
  // 4×5 + 1×5+ 是五组；两对超级组里的侧平举共六组，合并为一个进阶槽。
  function pplDays(db) {
    var sd = seedDbFor(db);
    var linOpt = { amrap: true, failLimit: 3, deloadRatio: 0.9, rest: 180 };
    function pull(tag) {
      var id = 'L' + tag, deadlift = tag === 'A';
      return { id: id, name: '拉 ' + tag + (deadlift ? ' · 硬拉' : ' · 划船'), slots: [
        deadlift ? linSlot(sd, id + '1', 'main', '传统硬拉', 1, 5, 5, 'deadlift', linOpt) :
          linSlot(sd, id + '1', 'main', '杠铃划船', 5, 5, 2.5, null, linOpt),
        dualSlot(sd, id + 'A0', 'assist', deadlift ? '高位下拉' : '引体向上', 3, 8, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, id + 'A1', 'assist', '坐姿划船', 3, 8, 12, 2.5, null, { rest: 90 }),
        dualSlot(sd, id + 'A2', 'accessory', '面拉', 5, 15, 20, 1.25, null, { rest: 60 }),
        dualSlot(sd, id + 'A3', 'accessory', '锤式弯举', 4, 8, 12, 1, null, { rest: 60 }),
        dualSlot(sd, id + 'A4', 'accessory', '哑铃弯举', 4, 8, 12, 1, null, { rest: 60 })
      ] };
    }
    function push(tag) {
      var id = 'P' + tag, bench = tag === 'A';
      return { id: id, name: '推 ' + tag + (bench ? ' · 卧推' : ' · 推举'), slots: [
        linSlot(sd, id + '1', 'main', bench ? '平板卧推' : '站姿实力推', 5, 5, 2.5, bench ? 'bench' : 'ohp', linOpt),
        dualSlot(sd, id + 'L', 'assist', bench ? '站姿实力推' : '平板卧推', 3, 8, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, id + 'A0', 'assist', '上斜哑铃卧推', 3, 8, 12, 2, null, { rest: 90 }),
        dualSlot(sd, id + 'A2', 'accessory', '绳索下压', 3, 8, 12, 2.5, null, { rest: 60 }),
        dualSlot(sd, id + 'A1', 'accessory', '哑铃侧平举', 6, 15, 20, 1, null, { rest: 60 }),
        dualSlot(sd, id + 'A3', 'accessory', '过头绳索臂屈伸', 3, 8, 12, 2.5, null, { rest: 60 })
      ] };
    }
    function legs(tag) {
      var id = 'G' + tag;
      return { id: id, name: '腿 ' + tag, slots: [
        linSlot(sd, id + '1', 'main', '杠铃深蹲', 3, 5, 2.5, 'squat', linOpt),
        dualSlot(sd, id + 'A0', 'assist', '罗马尼亚硬拉', 3, 8, 12, 2.5, null, { rest: 120 }),
        dualSlot(sd, id + 'A1', 'assist', '腿举', 3, 8, 12, 5, null, { rest: 120 }),
        dualSlot(sd, id + 'A2', 'accessory', '坐姿腿弯举', 3, 8, 12, 2.5, null, { rest: 75 }),
        dualSlot(sd, id + 'A3', 'accessory', '提踵', 5, 8, 12, 5, null, { rest: 60 })
      ] };
    }
    var days = [pull('A'), push('A'), legs('A'), pull('B'), push('B'), legs('B')];
    days.forEach(function (day) {
      day.slots.forEach(function (s) { if (s.prog === 'dual') s.scheme.strictMin = true; });
    });
    return days;
  }

  // 只取当轮处方；手动换项、调重与进阶状态仍由槽位回放处理。无分段的旧实例保持原样。
  function curvesBlock(week) { return Math.floor(((Math.max(1, week || 1) - 1) % 12) / 4); }
  function curvesSlot(s, week) {
    if (!Array.isArray(s.blocks) || s.blocks.length !== 3) return s;
    return Object.assign({}, s, s.blocks[curvesBlock(week)]);
  }

  /**
   * 改编自 Bret Contreras 与 Kellie Davis《Strong Curves》的 Gluteal Goddess。
   * 采用四练 A/B/A/C、三个四轮阶段；用库内动作替代特殊器材与静态计时项，
   * 独立记组，按双重进阶设计次数区间和休息，不照搬书中处方。
   * 全身训练思路：https://bretcontreras.com/how-to-design-an-optimal-glute-training-program/
   * 分段和四练排期：https://www.strongrfastr.com/en/api/v1/workout_routines/73546/preview_pdf.html
   */
  function strongCurvesDays(db) {
    var sd = seedDbFor(db);
    // 三段都在建计划时播种，后续回放不读取变化中的个人基线。
    function block(name, sets, lo, hi, rest) {
      var lb = libFind(name);
      var weight = recommendWeight(sd, name, lb.role, { preferLast: false, pct: repRangePct(lo, hi) }).weight;
      return {
        name: name, equip: lb.equip, lift: LIFTS[lb.base] === name ? lb.base : null,
        init: { type: 'fixed', value: weight },
        scheme: { sets: sets, repMin: lo, repMax: hi, rest: rest, step: lb.inc, weight: weight }
      };
    }
    function day(id, label, rows) {
      return { id: id, name: '臀腿全身 ' + label, slots: rows.map(function (row, i) {
        var first = row[1];
        var s = libSlot(id + (i + 1), row[0], first.name, 'dual', first.scheme, first.lift);
        s.blocks = row.slice(1);
        return s;
      }) };
    }
    // 每行一个固定槽位，三列依次为第 1–4、5–8、9–12 轮。
    var a = [
      ['main', block('臀推', 3, 12, 15, 120), block('臀推', 3, 6, 8, 150), block('臀推', 4, 4, 6, 180)],
      ['assist', block('单臂哑铃划船', 3, 8, 12, 90), block('坐姿划船', 3, 8, 10, 90), block('胸部支撑划船', 3, 6, 10, 90)],
      ['assist', block('箱式深蹲', 3, 6, 8, 120), block('杠铃深蹲', 3, 5, 8, 150), block('前蹲', 3, 5, 8, 150)],
      ['assist', block('上斜哑铃卧推', 3, 8, 12, 90), block('平板卧推', 3, 6, 8, 120), block('平板卧推', 3, 4, 6, 150)],
      ['assist', block('罗马尼亚硬拉', 2, 8, 12, 120), block('杠铃早安式', 2, 8, 12, 120), block('相扑硬拉', 2, 5, 8, 150)],
      ['accessory', block('腿外展', 1, 15, 20, 60), block('腿外展', 1, 12, 20, 60), block('腿外展', 1, 12, 15, 60)],
      ['accessory', block('死虫式', 1, 8, 12, 60), block('健腹轮', 1, 6, 10, 60), block('健腹轮', 1, 8, 12, 60)],
      ['accessory', block('绳索伐木', 1, 12, 15, 60), block('绳索伐木', 1, 10, 15, 60), block('绳索伐木', 1, 8, 12, 60)]
    ];
    var b = [
      ['assist', block('臀桥', 3, 15, 20, 60), block('绳索后踢', 3, 12, 15, 60), block('臀推', 3, 10, 12, 120)],
      ['assist', block('反握引体向上', 3, 4, 8, 120), block('引体向上', 3, 4, 8, 120), block('引体向上', 3, 6, 10, 120)],
      ['main', block('哑铃分腿蹲', 3, 10, 12, 90), block('哑铃弓步蹲', 3, 8, 12, 90), block('保加利亚分腿蹲', 3, 6, 10, 120)],
      ['assist', block('站姿哑铃推肩', 3, 8, 12, 90), block('站姿实力推', 3, 6, 10, 120), block('站姿实力推', 3, 5, 8, 120)],
      ['assist', block('山羊挺身', 2, 10, 15, 75), block('山羊挺身', 2, 12, 20, 75), block('坐姿腿弯举', 2, 10, 15, 75)],
      ['accessory', block('腿外展', 1, 15, 20, 60), block('腿外展', 1, 15, 20, 60), block('腿外展', 1, 15, 20, 60)],
      ['accessory', block('仰卧举腿', 1, 10, 15, 60), block('悬垂举腿', 1, 6, 10, 60), block('悬垂举腿', 1, 8, 12, 60)],
      ['accessory', block('鸟狗式', 1, 8, 12, 60), block('绳索伐木', 1, 10, 15, 60), block('死虫式', 1, 10, 15, 60)]
    ];
    var c = [
      ['main', block('臀推', 3, 15, 20, 120), block('臀推', 3, 12, 15, 120), block('臀推', 3, 8, 12, 120)],
      ['assist', block('坐姿划船', 3, 10, 12, 90), block('对握高位下拉', 3, 8, 12, 90), block('高位下拉', 3, 8, 10, 90)],
      ['assist', block('高脚杯深蹲', 3, 10, 12, 90), block('保加利亚分腿蹲', 3, 8, 12, 90), block('哑铃弓步蹲', 3, 8, 10, 90)],
      ['assist', block('哑铃卧推', 3, 8, 12, 90), block('俯卧撑', 3, 8, 15, 90), block('上斜哑铃卧推', 3, 8, 10, 90)],
      ['assist', block('哑铃罗马尼亚硬拉', 2, 10, 12, 90), block('罗马尼亚硬拉', 2, 8, 10, 120), block('山羊挺身', 2, 12, 20, 75)],
      ['accessory', block('腿外展', 1, 15, 20, 60), block('腿外展', 1, 15, 20, 60), block('腿外展', 1, 15, 20, 60)],
      ['accessory', block('卷腹', 1, 12, 20, 60), block('绳索跪姿卷腹', 1, 10, 15, 60), block('绳索跪姿卷腹', 1, 8, 12, 60)],
      ['accessory', block('绳索伐木', 1, 10, 15, 60), block('死虫式', 1, 10, 15, 60), block('鸟狗式', 1, 10, 15, 60)]
    ];
    // A 的两练处方相同、槽位独立；同刺激联动仍由双重进阶统一处理。
    return [day('SC1', 'A', a), day('SC2', 'B', b), day('SC3', 'A · 复练', clone(a)), day('SC4', 'C', c)];
  }

  function templateKey(id) { return id === 'gzclp-8w' ? 'gzclp' : (id || ''); }
  function publishedTemplate(id) {
    return !Catalog || typeof Catalog.isPublished !== 'function' || Catalog.isPublished(templateKey(id)) === true;
  }
  function schemeText(s) {
    var sc = s.scheme || {};
    if (s.prog === 'linear') return (sc.sets || 1) + '×' + (sc.reps || 5) + (sc.amrap === false ? '' : '+');
    if (s.prog === 'dual') return (sc.sets || 3) + '×' + sc.repMin + '–' + sc.repMax;
    if (s.prog === 'w531') return '百分比波浪 · 末组尽量多';
    if (isPhatSpeed(s)) return sc.sets + '×' + sc.reps + ' · 力量日 3–5 次重量的 ' + Math.round(sc.pct * 100) + '%';
    if (s.prog === 'fixed') return (sc.sets || 5) + '×' + (sc.reps || 10) + (sc.pct ? ' · 训练最大重量 ' + Math.round(sc.pct * 100) + '%' : '');
    if (s.prog === 'cardio') return (sc.minutes || 20) + ' 分钟';
    var rk = slotRole(s);
    if (rk === 'main') return '5×3+ → 6×2+ → 10×1+';
    if (rk === 'assist') return '完成留在当前组次，失败再退阶';
    return '3×15+';
  }
  // 目录可显式指定模型；旧版目录未声明时只在创建新实例时推导。
  var TEMPLATE_MODELS = {
    gzclp: 'gzclp', '531': 'wave',
    machine_two: 'foundation', db_two: 'foundation', posture_db: 'foundation',
    sl5x5: 'linear', greyskull: 'linear', fierce5: 'linear', ppl: 'linear', barbell_base: 'linear',
    db_strength: 'strength', phat: 'strength', phul: 'strength'
  };
  function templateCatalog() {
    var classic = [
      { id: 'gzclp', name: 'GZCLP', days: '每周 4 练', focus: 'strength', goals: ['strength'], blurb: '本版每周 4 练，每次 5 项，分别以深蹲、实力推、卧推和硬拉为主。需有杠铃基础，能在末组自行判断何时停下。' },
      { id: 'sl5x5', name: 'StrongLifts 5×5', days: '每轮 2 练', focus: 'strength', goals: ['strength'], blurb: '每次练三项，A、B 跨周交替。各项做满 5×5（硬拉 1×5）后加重。' },
      { id: 'greyskull', name: "Phrak's Greyskull LP", days: '每轮 6 练', focus: 'strength', goals: ['strength', 'muscle_gain'], blurb: '六练覆盖两个训练周，每次练三项。规定组次达标且末组做到 10 次可双倍加重。' },
      { id: '531', name: '5/3/1 BBB', days: '每周 4 练', focus: 'strength', goals: ['strength', 'muscle_gain'], blurb: '需先设置四项最大重量（1RM）。本版按 1RM 的 90% 向下取整得到训练最大重量（TM），主项按四周循环安排，之后用同一动作练 BBB。' },
      { id: 'fierce5', name: 'Fierce 5 全身', days: '每轮 6 练', focus: 'physique', goals: ['muscle_gain', 'strength', 'fat_loss'], blurb: '六练覆盖两个训练周，按训练周加重。同一动作连续两次未达标减重 15%。' },
      { id: 'gbr', name: 'Lyle McDonald GBR', days: '每周 4 练', focus: 'physique', goals: ['muscle_gain', 'reshape'], blurb: '上肢和下肢各练两次，每次 5 项。主项每组 6–8 次，多数辅助动作每组 10–12 次。' },
      { id: 'phul', name: 'PHUL', days: '每周 4 练', focus: 'physique', goals: ['muscle_gain', 'reshape'], blurb: '上肢和下肢各安排一次力量训练和一次增肌训练。力量日主项每组 3–5 次，增肌日以每组 8–12 次为主。' },
      { id: 'phat', name: 'Layne Norton PHAT', days: '每周 5 练', focus: 'physique', goals: ['muscle_gain'], blurb: '前两练分别练上肢和下肢力量，后三练分别侧重背肩、下肢、胸和手臂。每次 5 项。' },
      { id: 'ppl', name: 'Reddit PPL', days: '每周 6 练', focus: 'physique', goals: ['muscle_gain'], blurb: '拉、推、腿每周循环两轮，主项末组尽量多做，适合能安排高频训练的人。' },
      { id: 'strongcurves', name: 'Strong Curves 臀腿', days: '每轮 4 练', focus: 'physique', goals: ['reshape', 'recomp'], blurb: '十二轮分三段，依次积累次数、增加负荷、强化力量。每练以臀腿为重点，也有上肢和核心训练。' }
    ];
    var published = (Catalog ? Catalog.plans : []).concat(classic).filter(function (p) { return publishedTemplate(p.id); });
    return published.map(function (p) {
      var meta = Catalog ? Catalog.enrich(p) : p;
      return Object.assign({}, meta, { trainingModel: meta.trainingModel || TEMPLATE_MODELS[p.id] || 'volume' });
    });
  }
  function recommendTemplates(db, preferences) {
    // 不读取分享名片性别或历史问卷。新推荐与计划库使用相同的目录和条件。
    var plans = templateCatalog();
    return Catalog && preferences ? Catalog.match(plans, preferences).matches : plans;
  }
  /**
   * 计划详情预览：
   * - 如果该模板已有进行中或已暂停的实例（含老版已下架模板），直接按实例当前真实动作与工作重量展示；
   * - 尚未开始的新模板，合并共享底座参数后按该计划规则估算起始重量。
   */
  function templatePreview(db, id, options) {
    var key = templateKey(id);
    var cat = templateCatalog().filter(function (x) { return x.id === key; })[0];
    var insts = (db && db.programs || []).filter(function (p) { return templateKey(p.template) === key && p.status !== 'ended'; });
    var inst = insts.filter(function (p) { return p.id === activePid(db); })[0] || insts[0] || null;
    if (inst) {
      var view = planView(db, inst.id);
      if (view) {
        var rp = replay(view), tplProgLive = progressionOf(view).id;
        var mode = { fixedDumbbells: inst.fixedDumbbells };
        return {
          id: cat ? cat.id : key,
          name: inst.name || (cat ? cat.name : key),
          daysLabel: (inst.trainingModel ? '每轮 ' : '每周 ') + view.days.length + ' 练',
          blurb: cat && cat.ruleVersion === inst.ruleVersion ? cat.blurb : '继续按开始时的训练日和进阶规则训练。',
          progression: tplProgLive,
          live: true, status: inst.status, fixedDumbbells: inst.trainingModel && typeof inst.fixedDumbbells === 'boolean' ? inst.fixedDumbbells : usesFixedDumbbells(view.days),
          days: view.days.map(function (d) {
            var nw = (rp.counts[d.id] || 0) + 1;
            var snapW = snapWeightsForDay(view, d, rp.states, nw, rp.hist);
            return { id: d.id, name: d.name, slots: d.slots.map(function (s0) {
              var ef = effectiveSlot(view, s0, nw, rp.hist), s = ef.slot;
              var st = startState(s0, rp.states[s0.id], ef, nw, progressionOf(view, s0));
              var eq = equipOf(s.name, s.equip), bw = eq === '自重';
              var w = st.weight;
              if (s.scheme && s.scheme.link && snapW[s.scheme.link] != null) {
                w = ceilTo(snapW[s.scheme.link] * (s.scheme.pct || 0.5), (s.scheme && s.scheme.inc) || 2.5);
              }
              var unit = unitOf(eq);
              var weight = s.prog === 'cardio' ? st.stage : bw ? '自重' : (s.prog === 'w531' && w > 0 ? 'TM ' + fmtW(w) + ' kg' : (w > 0 ? fmtW(w) + ' ' + unit : ''));
              var trial = pendingTrial(loadSlot(view, s, mode), st, ef, rp.hist);
              return { role: slotRole(s), badge: slotBadge(s, tplProgLive), name: s.name, equip: eq, text: schemeText(s), rest: restForSlot(s, tplProgLive), weight: trialLabel(trial, weight), adjusted: !!st.adjusted };
            }) };
          })
        };
      }
    }
    if (!cat) return null;
    var def = templateDef(db, key, options);
    if (!def) return null;
    var P = Object.assign(defaultParams(), pickKeys(db && db.params, BASE_KEYS), def.params || {}), byId = {};
    def.days.forEach(function (d) { d.slots.forEach(function (s) { byId[s.id] = s; }); });
    var tplProg = def.progression || (id === 'gzclp' ? 'gzclp' : 'dual');
    return { id: cat.id, name: cat.name, daysLabel: cat.days, blurb: cat.blurb, progression: tplProg, needsMax: !!def.needsMax, live: false, fixedDumbbells: usesFixedDumbbells(def.days), days: def.days.map(function (d) {
      return { id: d.id, name: d.name, slots: d.slots.map(function (s) {
        var w = initWeight(s, P), eq = equipOf(s.name, s.equip), bw = eq === '自重';
        if (s.scheme && s.scheme.link && byId[s.scheme.link]) w = ceilTo(initWeight(byId[s.scheme.link], P) * (s.scheme.pct || 0.5), (s.scheme.inc) || 2.5);
        var unit = unitOf(eq);
        var weight = s.prog === 'cardio' ? ((s.scheme && s.scheme.minutes || 20) + ' 分钟') : bw ? '自重' : (s.prog === 'w531' && w > 0 ? 'TM ' + fmtW(w) + ' kg' : (w > 0 ? fmtW(w) + ' ' + unit : ''));
        var trial = s.trialKind ? FirstLoad.estimate(s, options.trialProfile, incOf(s, P), dumbbellSnap) : null;
        return { role: slotRole(s), badge: slotBadge(s, tplProg), name: s.name, equip: eq, text: schemeText(s), rest: restForSlot(s, tplProg), weight: trialLabel(trial, weight), trial: trial };
      }) };
    }) };
  }
  function usesFixedDumbbells(days) {
    return days.some(function (d) { return d.slots.some(function (s) { return s.scheme && s.scheme.fixedDumbbells; }); });
  }
  function templateDef(db, id, options) {
    id = templateKey(id);
    var plan = templateCatalog().find(function (c) { return c.id === id; });
    if (!plan) return null;
    var model = plan.trainingModel;
    if (Catalog && Catalog.plans.some(function (c) { return c.id === id; })) {
      var days = Catalog.days(id);
      var fixed = options && options.fixedDumbbells === true && plan.equipment.indexOf('哑铃') !== -1 &&
        days.every(function (d) {
          return d.slots.every(function (s) { return s.equip === '哑铃' || s.equip === '自重'; });
        });
      days.forEach(function (d) {
        d.slots.forEach(function (s) {
          if (s.prog !== 'dual' && s.prog !== 'linear') return;
          // 模式只随新实例的槽位保存，切换计划或恢复旧档案不会改变已有规则。
          if (fixed && s.prog === 'dual') { s.scheme.fixedDumbbells = true; s.scheme.step = 0; }
          if (s.equip === '自重') return;
          if (id === 'machine_two' && s.equip === '器械') s.scheme.relativeStep = true;
          var seed = recommendWeight(db, s.name, s.role, {
            preferLast: false, slot: s, pct: slotTargetPct(s)
          });
          var trial = seed.source === 'lightest' && options && options.trialProfile &&
            FirstLoad.estimate(s, options.trialProfile, seed.inc, dumbbellSnap);
          if (trial) s.trialKind = trial.kind;
          s.init.value = s.scheme.weight = trial ? (trial.weight || 0) : seed.weight;
        });
      });
      var prog = plan.progression || 'dual';
      return { template: id, name: plan.name, progression: prog, trainingModel: model, days: days, params: { progression: prog } };
    }
    if (id === 'gzclp') {
      return { template: 'gzclp', name: plan.name, progression: 'gzclp', trainingModel: model, ruleVersion: 1, days: defaultDays(), params: { autoRotate: false, deloadEnabled: false, progression: 'gzclp', adaptive: false } };
    }
    if (id === '531') {
      return { template: '531', name: plan.name, progression: 'w531', trainingModel: model, ruleVersion: 1, needsMax: !hasTrainingMax(db), days: fiveDays(db), params: { weeksPerCycle: 4, tmRatio: 0.9, progression: 'w531' } };
    }
    var built = {
      sl5x5: ['linear', sl5x5Days], greyskull: ['linear', greyskullDays],
      fierce5: ['linear', fierce5Days], ppl: ['linear', pplDays],
      gbr: ['dual', gbrDays], phul: ['dual', phulDays],
      phat: ['dual', phatDays], strongcurves: ['dual', strongCurvesDays]
    }[id];
    if (!built) return null;
    var params = { progression: built[0] };
    if (id === 'gbr') params.weeksPerCycle = options && [6, 7, 8].indexOf(options.weeksPerCycle) >= 0 ? options.weeksPerCycle : 8;
    if (id === 'strongcurves' || id === 'phul') params.weeksPerCycle = 12;
    var classicDays = built[1](db);
    classicDays.forEach(function (day) {
      day.slots.forEach(function (slot) {
        // 线性主项有自己的步幅和失败门槛。PPL 的辅助动作也有明确的达标加重规则。
        if (slot.prog === 'linear' || id === 'ppl') slot.scheme.nativeLoad = true;
        if (id === 'gbr') {
          slot.scheme.gbr = true;
          slot.scheme.blockTarget = slot.init.value;
          slot.init.value = slot.scheme.weight = gbrWeight(slot, slot.init.value, 1, db.params);
        }
      });
    });
    return { template: id, name: plan.name, progression: built[0], trainingModel: model, ruleVersion: 1,
      preferredFrequency: plan.preferredFrequency, days: classicDays, params: params };
  }

  return {
    VERSION: VERSION, LIFTS: LIFTS, LIFT_ORDER: LIFT_ORDER, STEP_KEYS: STEP_KEYS, STAGES: STAGES, FIRST_STAGE: FIRST_STAGE,
    fixedDumbbellMode: fixedDumbbellMode, setFixedDumbbells: setFixedDumbbells, exerciseOptions: exerciseOptions,
    ROLE_ORDER: ROLE_ORDER, ROLE_RANK: ROLE_RANK, ROLE_COLORS: ROLE_COLORS, ROLE_REST: ROLE_REST, ROLE_NAME: ROLE_NAME, ROLE_LABELS: ROLE_LABELS,
    normalizeRole: normalizeRole, slotRole: slotRole, roleOf: roleOf, roleLabel: roleLabel, slotBadge: slotBadge,
    LIB: LIB, JUDGE_COLORS: JUDGE_COLORS, JUDGE_ICON: JUDGE_ICON, dateLabel: dateLabel, shortMonthDay: shortMonthDay, backupLabel: backupLabel, RULES: RULES, GENERAL_RULES: GENERAL_RULES,
    emptyProfile: emptyProfile, defaults: defaults, defaultDays: defaultDays, defaultParams: defaultParams, excelSeedRecords: excelSeedRecords, normalize: normalize,
    roundTo: roundTo, tm: tm, recommendWeight: recommendWeight, equipOf: equipOf, unitOf: unitOf, incOf: incOf, stepOf: stepOf, EQUIP_NOTE: EQUIP_NOTE, EQUIP_RULE: EQUIP_RULE, normEquip: normEquip, initWeight: initWeight, fmtW: fmtW, platesFor: platesFor, linreg: linreg,
    E1RM_REP_CAP: E1RM_REP_CAP, E1RM_MAX_REPS: E1RM_MAX_REPS, estimateE1RM: estimateE1RM, bestSetE1RM: bestSetE1RM,
    dumbbellWeights: dumbbellWeights, dumbbellFineInc: dumbbellFineInc, dumbbellSnap: dumbbellSnap, dumbbellNudge: dumbbellNudge, nudgeWeight: nudgeWeight, weightStepView: weightStepView, dumbbellStepText: dumbbellStepText, advanceWeight: advanceWeight,
    evaluate: evaluate, replay: replay, recommend: recommend, trainingPhase: trainingPhase, isDeloadWeek: isDeloadWeek, dayById: dayById,
    blankDraft: blankDraft, editDraftFromRecord: editDraftFromRecord, syncEditEntry: syncEditEntry, buildTrain: buildTrain, buildPlan: buildPlan, buildStats: buildStats, buildReview: buildReview,
    classifyJudgment: classifyJudgment, isHitOk: isHitOk, derivePlanProfile: derivePlanProfile,
    recordMetric: recordMetric, recordWork: recordWork, recordActivity: recordActivity, trainingAge: trainingAge,
    saveRecord: saveRecord, deleteRecord: deleteRecord, clearRecords: clearRecords, replaceDb: replaceDb, mergeDb: mergeDb, sameDb: sameDb, stampConfig: stampConfig, cfgPart: cfgPart, getRecord: getRecord, sessionResult: sessionResult, swapSlot: swapSlot, buildLibrary: buildLibrary, swapContext: swapContext, effectiveSlot: effectiveSlot,
    setBaseline: setBaseline, baselineList: baselineList, libValue: libValue, normalizeGoals: normalizeGoals, setPinnedGoal: setPinnedGoal, clearPinnedGoals: clearPinnedGoals, setPeriodChallenge: setPeriodChallenge, clearPeriodChallenge: clearPeriodChallenge,
    sessionTouched: sessionTouched, entryHasData: entryHasData, packOpenSession: packOpenSession, applyOpenSession: applyOpenSession, pickOpenSession: pickOpenSession,
    usableDb: usableDb, dbStamp: dbStamp, pickStoredDb: pickStoredDb, storageDecision: storageDecision,
    libAll: libAll, libUnique: libUnique, libFindIn: libFindIn, LIB_ALIAS: LIB_ALIAS, addCustomEx: addCustomEx, removeCustomEx: removeCustomEx, PARTS: PARTS, EQUIPS: EQUIPS, PATTERNS: PATTERNS, patternOfPart: patternOfPart, slotCategory: slotCategory, roundInfo: roundInfo, logView: logView, today: today, uid: uid,
    cycleOf: cycleOf, cycleLen: cycleLen, cycleStartWeek: cycleStartWeek, weekText: weekText,
    adaptiveUp: adaptiveUp, ADAPT: ADAPT, adjustSlot: adjustSlot, clearSlotAdjust: clearSlotAdjust, sameStimulusSlot: sameStimulusSlot, slotInfo: slotInfo, setNoRotate: setNoRotate, startState: startState, planCycles: planCycles, buildRotation: buildRotation, rotationOn: rotationOn, rotationPool: rotationPool, autoStartWeight: autoStartWeight,
    ROTATION: ROTATION, ROTATION_PRINCIPLES: ROTATION_PRINCIPLES, baseOneRM: baseOneRM, weightFromBase: weightFromBase, slotTargetPct: slotTargetPct, modelWeight: modelWeight, repRangePct: repRangePct, restForSlot: restForSlot, planKeysFor: planKeysFor,
    PROGRESSIONS: PROGRESSIONS, registerProgression: registerProgression, progressionOf: progressionOf, templateDef: templateDef, templateCatalog: templateCatalog, templatePreview: templatePreview, templateKey: templateKey, recommendTemplates: recommendTemplates, ceilTo: ceilTo, floorTo: floorTo,
    PROGRESSION_RULES: PROGRESSION_RULES, progressionRules: progressionRules, ruleModeNote: ruleModeNote,
    LEGACY_PID: LEGACY_PID, BASE_KEYS: BASE_KEYS, PLAN_KEYS: PLAN_KEYS, PROGRAM_STATUS: PROGRAM_STATUS, recPid: recPid, activePid: activePid, activeProgram: activeProgram, programById: programById,
    canTrain: canTrain, planView: planView, switchProgram: switchProgram, pauseProgram: pauseProgram, resumeProgram: resumeProgram, endProgram: endProgram, startProgram: startProgram, programList: programList, replayAll: replayAll, oneRMProfile: oneRMProfile,
    ONBOARD_GENDER: ONBOARD_GENDER, ONBOARD_GOAL: ONBOARD_GOAL, ONBOARD_EXPERIENCE: ONBOARD_EXPERIENCE, ONBOARD_DAYS: ONBOARD_DAYS, ONBOARD_EQUIP: ONBOARD_EQUIP,
    profileReady: profileReady, directionReady: directionReady, onboardingComplete: onboardingComplete, needsOnboarding: needsOnboarding, directionSummary: directionSummary, hasAvatar: hasAvatar
  };
});
