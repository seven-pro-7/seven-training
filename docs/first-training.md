# 网页首练：内容与验收

这是分支上的候选目录。脚本检查周表、可执行条件与记录流转，不能代替产品确认、教练复核或真人计时。发布前先在两种场地各走完两练，记录准备、找器械、换动作、休息、实际动作时间和第二次负重，并复核替代动作与经典方法的来源和改编。

## 44 套如何取舍

- 首选 `machine_two`、`db_two`，各两练。保留 `db_strength` 是因为它有三个独立训练日，每日先练较低次数的主要动作，不是两练改名。保留 `hips_db`、`hips_gym`、`upper_gym`、`posture_db` 分别承接有对应基础的臀腿、上肢、肩背与躯干控制需求。
- 保留 10 套经典方法的本版编排。需要独立杠铃训练经验，不能仅凭训练频次或运动习惯推断。`531` 还需要四项最大重量，只供主动选择。
- 不再公开步行、户外、有氧或混合安排：`chair_walk`、`walk_three`、`park_four`、`db_walk`、`gym_spin`、`walk_five`、`once_a_week`、`treadmill_two`、`walk_easy`、`easy_spin`、`cardio_mix`、`liss3`、`hybrid4`。
- 不单设徒手、办公室和短练目录：`floor_build`、`hips_home`、`core_three`、`floor_four`、`light_start`、`desk_break`、`control_four`。
- 首批不另铺相近方向或其他器材组合：`db_build`、`chest_back`、`shoulder_db`、`arms_two`、`posture_gym`、`bar_two`、`pullup_three`。这不表示这些周表完全相同。也不把弹力带、壶铃当成哑铃替代品。

移出公开目录不会迁移个人实例。原档案的训练日、起点、草稿、记录归属与规则仍由实例决定。已结束的实例不能继续。

## 两套样板

完整组次与组间休息见 [周表](../source/utils/plan-catalog.js) 和网页「查看整周」。参考 [Hevy 两练结构](https://www.hevyapp.com/2-day-split-workout/) 和 [ACSM 力量训练原则](https://acsm.org/resistance-training-guidelines-update-2026/)，具体动作、组次与负重规则是本版安排。

- 固定器械：腿举与推胸、下拉与推肩。按示范节奏估算约 24.7、24.5 分钟，目录预留 30 分钟。例如腿举 3 组 8–12 次，12/11/10 保持，12/12/12 后按该槽位步幅尝试下一档。器械标注不同可手改重量。
- 居家哑铃：蹲与推、髋与拉，无需训练凳。估算约 21.7、22.2 分钟，目录预留 25 分钟。每只哑铃单独计重。固定重量只推进次数，同一动作跨日沿用手调重量；可调重量按双重进阶。

估算按目标次数上限、动作示范节奏、组间完整休息、4 分钟准备及每次换动作 45 秒计算，不含排队。不是实测用时。

## 经典方法与本版边界

- [GZCLP 作者示例](https://swoleateveryheight.blogspot.com/2016/02/gzcl-applications-adaptations.html)是三练轮转，本版 `gzclp` 固定四练、每练五项，要求能判断末组余力。[StrongLifts 5×5](https://stronglifts.com/stronglifts-5x5/workout-program/) 逐次交替，本版 `sl5x5` 每周固定 A/B/A。方法可以面向力量新手，不代表本版适合独自第一次使用杠铃的人。
- 以下仅说明代码实际安排，不能视为已逐条核准原著：`greyskull`、`fierce5` 固定三日全身线性进阶；`531` 四日、四周波浪周期，训练最大重量从 1RM 的 90% 向下取整；`gbr`、`phul` 四日上下肢；`phat` 两日力量加三日增肌；`ppl` 六日拉推腿两轮；`strongcurves` 四日臀腿重点全身训练。方法名与具体编排分别见 [目录](../source/utils/plan-catalog.js) 和 [引擎](../source/utils/engine.js)。

## 复验

1. `node scripts/verify-plan-catalog.js` 检查 4 档经验 × 9 个目标 × 2 套场地器材 × 3 档频次 × 3 档时长。逐个核对首推、备选和相关方案，另测每周 1、5、6 次及时间不足。相关方案不算匹配成功，必须主动确认。
2. `node scripts/verify-training-journey-engine.js` 检查两周回放、手调档位和历史隔离。`node scripts/verify-first-session.js` 检查真实完成量、入口归因、有效保存和首次进入七天内不同日期的再次训练。只在本机统计，不代表线上转化。
3. `python3 source/preview/build.py` 后运行 `node scripts/verify-first-training.js`。需能加载 `playwright-core`，用 `CHROME_BIN` 指定 Chrome；可用 `SHOTS` 指定截图目录。
