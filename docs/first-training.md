# 网页首练与长期力量训练

这是分支上的候选目录。脚本检查周表、可执行条件与记录流转，不能代替产品确认、教练复核或真人计时。发布前先在两种场地各走完两练，记录准备、找器械、换动作、休息、实际动作时间和第二次负重，并复核替代动作与经典方法的来源和改编。

## 从目标到下一练

1. 增肌、减脂、提升力量、塑造臀腿、强化胸肩背，选一个目标或先从基础开始。第二步只选健身房或家庭、大致频次、力量训练经验。推荐不读性别，也不要求器材、单次时长或杠铃测试。可直接选计划或恢复旧档。
2. 展示一套推荐、每轮练数、每周建议范围、恢复要求和第一天的动作。例：有经验、健身房、力量、每周三次，首推三练的 5×5，四练的 GZCLP 也可选。只有持续训练的健身房用户会被推荐杠铃计划；这不证明会用杠铃，因此详情明确列出技术和器材前提。缺少基础可换一套。5/3/1 只供自选，启动前须有四项最大重量。
3. 专项不匹配时说明全身方案包含哪些相关动作，用户主动确认才可开始。每周只有一次时如实说明频次缺口，不自动改答案。家庭方案均需一对哑铃；只有壶铃、弹力带或徒手时不假设等效。
4. 确认后直接记第一组，草稿可恢复。按实际完成顺序从剩余训练日继续，一轮结束即进入下一轮，遵守休息建议，不因周一重置或补课。连续三个已结束的自然周都有训练、但每周训练日都低于高频计划下限时，提示考虑低频全身方案，不自动切换。

## 目录取舍

- 8 套场景编排：`machine_two`、`db_two` 为两练入门；`machine_build`、`upper_db` 为三练全身增肌，胸肩背优先但保留下肢；`db_strength` 先做较低次数的主要动作；`hips_db`、`hips_gym` 侧重臀腿；`posture_db` 用于肩背与躯干控制，可在库中自选。
- 另有 10 套经典方法改编，见下文。数量来自内容取舍，不是推荐配额。计划库的「每轮几练」筛选编排长度，与推荐使用的可接受周频次不同。
- 不再公开步行、户外、有氧或混合安排：`chair_walk`、`walk_three`、`park_four`、`db_walk`、`gym_spin`、`walk_five`、`once_a_week`、`treadmill_two`、`walk_easy`、`easy_spin`、`cardio_mix`、`liss3`、`hybrid4`。
- 不单设徒手、办公室和短练目录：`floor_build`、`hips_home`、`core_three`、`floor_four`、`light_start`、`desk_break`、`control_four`。
- 首批不另铺相近方向或其他器材组合：`db_build`、`chest_back`、`shoulder_db`、`arms_two`、`posture_gym`、`bar_two`、`pullup_three`。这不表示这些周表完全相同。也不把弹力带、壶铃当成哑铃替代品。

移出公开目录不会迁移个人实例。原档案的训练日、起点、草稿、记录归属与规则仍由实例决定。已结束的实例不能继续。

## 两套样板

完整组次与组间休息见 [编排](../source/utils/plan-catalog.js) 和网页「查看完整安排」。参考 [Hevy 两练结构](https://www.hevyapp.com/2-day-split-workout/) 和 [ACSM 力量训练原则](https://acsm.org/resistance-training-guidelines-update-2026/)，具体动作、组次与负重规则是本版安排。

- 固定器械：腿举与推胸、下拉与推肩。按示范节奏估算约 24.7、24.5 分钟，目录预留 30 分钟。例如腿举 3 组 8–12 次，12/11/10 保持，12/12/12 后按该槽位步幅尝试下一档。器械标注不同可手改重量。
- 居家哑铃：蹲与推、髋与拉，无需训练凳。目录预留 25 分钟。按单只计重。逐组记录到上限时可选「保持这副」或「可以加重」，选项随计划保存，可在计划页修改。固定重量先提高次数和动作控制，不自动加重。可调重量按双重进阶。

估算按目标次数上限、动作示范节奏、组间完整休息、4 分钟准备及每次换动作 45 秒计算，不含排队。不是实测用时。

## 进阶与训练依据

- 新计划把一个有序训练日序列称为一轮，阶段由计划模型和当前表现推导，不统一套用 8/12 周。入门先熟悉动作；线性计划按同处方连续失败次数调整；增肌依次关注建立训练量、累积次数、接近上限时的质量、加重后重新适应。恢复和再评估根据实际记录触发，不要求每人按相同顺序和时长经过各阶段。GZCLP 和 5/3/1 各自保留阶梯和百分比波浪。
- 新计划的线性及双重进阶，在首次尝试、接近进阶或上次未达标时才提供末组余力选项。达标但吃力则保持；轻松也不越过次数要求。连续两次不足、同重量三次未增次等触发恢复建议。具体阈值、频次范围、余力分档及步幅均是产品规则，不是书中给出的统一标准。
- 相同动作、角色、组次和进阶规则才承接负荷。力量日和增肌日不共用重量。换动作参考动作模式、部位、用途、技术要求和场地，主项不按日历随机轮换。仅本次替换不改变原动作；长期替换从下次处方起生效，按新动作自身记录或基线等确定起点。复盘只比较同计划、同日同位置、同动作和组次的完整同重量组，减脂可反馈力量保持，专项优先看相关动作。
- 编排变量和周期参考 [NSCA《Essentials of Strength Training and Conditioning》第五版，第 18、22 章](https://us.humankinetics.com/products/essentials-of-strength-training-and-conditioning-5th-edition-with-hkpropel-access)、[《NSCA's Guide to Program Design》第二版](https://us.humankinetics.com/products/nscas-guide-to-program-design-2nd-edition)、[《Science and Practice of Strength Training》第三版](https://us.humankinetics.com/products/science-and-practice-of-strength-training-3rd-edition) 和 [《Science and Development of Muscle Hypertrophy》第二版](https://us.humankinetics.com/products/science-and-development-of-muscle-hypertrophy-2nd-edition)。核对范围为出版方目录和简介，不是逐页校勘。
- 研究参考：[加次数与加重量](https://pubmed.ncbi.nlm.nih.gov/36199287/)、[周期化对力量和肌肥大的不同影响](https://pubmed.ncbi.nlm.nih.gov/35044672/)、[有目的的动作变化](https://pubmed.ncbi.nlm.nih.gov/35438660/)。这些研究支持设计方向，不代表实测验证过这 18 套组合、推荐排序或具体训练效果。

## 经典方法与本版边界

- [GZCLP 作者示例](https://swoleateveryheight.blogspot.com/2016/02/gzcl-applications-adaptations.html)是三练轮转，本版 `gzclp` 四练一轮、每练五项，要求能判断末组余力。[StrongLifts 5×5](https://stronglifts.com/stronglifts-5x5/workout-program/) 逐次交替，本版 `sl5x5` 每轮按 A/B/A 编排，并非原版跨轮交替。方法可以面向力量新手，不代表本版适合独自第一次使用杠铃的人。
- 以下仅说明代码实际安排，不能视为已逐条核准原著：`greyskull`、`fierce5` 三日全身线性进阶；`531` 四练一轮、四轮一个波浪，训练最大重量从 1RM 的 90% 向下取整；`gbr`、`phul` 四练上下肢；`phat` 两练力量加三练增肌；`ppl` 六练拉推腿两遍；`strongcurves` 四练臀腿重点全身训练。方法名与具体编排分别见 [目录](../source/utils/plan-catalog.js) 和 [引擎](../source/utils/engine.js)。

## 复验

1. `node scripts/verify-plan-catalog.js` 检查 3 档经验 × 5 个目标 × 2 种场地 × 6 档频次。180 种组合里 130 种直接匹配、20 种需确认相关方案、30 种需调整频次。不是用户占比或线上转化率。
2. `node scripts/verify-training-journey-engine.js`、`node scripts/verify-training-phases.js`、`node scripts/verify-training-load.js` 验证阶段变化、训练轮回放、处方隔离、换动作和旧档保护。`node scripts/verify-first-session.js` 验证目标反馈、低频建议、有效保存和七天内不同日期的再次训练。只在本机统计。
3. `python3 source/preview/build.py` 后运行 `node scripts/verify-first-training.js`。需能加载 `playwright-core`，用 `CHROME_BIN` 指定 Chrome；可用 `SHOTS` 指定截图目录。
