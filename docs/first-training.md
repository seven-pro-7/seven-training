# 微信小程序首练与长期力量训练

脚本检查周表、可执行条件与记录流转，不能代替产品确认、教练复核或真人计时。发布前先在两种场地各走完两练，记录准备、找器械、换动作、休息、实际动作时间和第二次负重，并复核替代动作与经典方法的来源和改编。

## 从目标到下一练

1. 增肌、减脂、提升力量、塑造臀腿、强化胸肩背，选一个目标或先从基础开始。第二步只选健身房或家庭、大致频次、力量训练经验。推荐不读性别，也不要求器材、单次时长或杠铃测试。可直接选计划或恢复旧档。
2. 展示一套推荐、每轮练数、每周建议范围、恢复要求和第一天的动作。例：有经验、健身房、力量、每周三次，首推 A/B 交替的 5×5，四练一轮的 GZCLP 也可选。只有持续训练的健身房用户会被推荐杠铃计划；这不证明会用杠铃，因此详情明确列出技术和器材前提。缺少基础可换一套。5/3/1 只供自选，启动前须有四项最大重量。
3. 专项不匹配时说明全身方案包含哪些相关动作，用户主动确认才可开始。每周只有一次时如实说明频次缺口，不自动改答案。家庭方案均需一对哑铃；只有壶铃、弹力带或徒手时不假设等效。
4. 确认后直接记第一组，草稿可恢复。按实际完成顺序从剩余训练日继续，一轮结束即进入下一轮，遵守休息建议，不因周一重置或补课。连续三个已结束的自然周都有训练、但每周训练日都低于高频计划下限时，提示考虑低频全身方案，不自动切换。

## 第一组先试多少

匹配完成后，零基础和初学者可用体重与性别参考组估算。两项仅在估算时必填；直接选计划、手动定重、持续训练者和明确不披露性别的用户不走估算。首练只补缺失项，身高仅在设置中选填，不进入公式、计划快照或分享卡。游客输入留在页面内，登录并确认开练才保存，体重默认不公开。登录恢复的旧计划、草稿和已有资料优先。

只在新建场景计划、原起重来源为 `lightest` 时应用[试重规则](../source/utils/first-load-reference.js)。个人基线、实际力量数据和专属处方优先；不生成四项 1RM。体重 30–300 kg 是输入校验范围，不是研究适用范围。

参考 Baechle 与 Earle 的《Fitness Weight Training》第 3 版[试重方法](https://us.humankinetics.com/blogs/excerpt/determine-warm-up-and-trial-loads)和[表 4.2、4.3](https://studylib.net/doc/27831011/fitness-weight-training)。原表供健康成人初学者试做 12–15 次，女性最多按 64 kg、男性最多按 79 kg 计算。仅在计划次数区间落在 8–15 次内使用，按原计划次数试做，不为更低次数反推加重，也不再乘训练强度。实际机型、滑轮倍率和哑铃档位可能不同，先热身，必要时手动调整。

| 动作 | 表中参考动作 | 系数（女 / 男） | 60 kg 女性示例，向下取可用档 |
|---|---|---|---|
| 坐姿器械推胸 | Chest press | 0.27 / 0.55 | 16.2 → 15 kg，5 kg 一档 |
| 坐姿器械推肩 | Shoulder press | 0.20 / 0.35 | 12 → 10 kg |
| 坐姿划船 | Seated row | 0.20 / 0.40 | 12 → 10 kg，2.5 kg 一档 |
| 站姿哑铃推肩 | Standing press | 0.22 / 0.38 | 13.2 ÷ 2 × 0.8 → 约 4 kg 单只 |
| 哑铃俯身划船 | Bent-over row | 0.35 / 0.45 | 21 ÷ 2 × 0.8 → 约 8 kg 单只 |
| 锤式弯举 | Biceps curl | 0.23 / 0.30 | 13.8 ÷ 2 × 0.8 → 约 5 kg 单只 |

前三项直接按受限体重乘表中系数。后三项是相近动作，按双手总重折为单只并留 20% 余量，再按单只档位取整。**这是待实测的产品换算，不是教材的哑铃系数，也不代表个人最大力量。** 不串联多个参考动作，不按 BMI、身高或训练经验增加重量。

以下情况显示「现场试重」，不把占位值当作已完成的负荷：

- 腿举：先确认空车阻力和配重方式。不能将气动设备读数换成 45° 腿举应加的片重。
- 坐姿腿弯举、高位下拉、提踵、腿外展、面拉、蝴蝶机反向飞鸟、胸部支撑划船：缺少可确认的动作或机型对应关系，调好器械后从可控轻档试做。
- 高脚杯深蹲、哑铃分腿蹲、哑铃罗马尼亚硬拉：先徒手熟悉动作，再按所用单只重量记录。高脚杯只持一只。哑铃侧平举、反向飞鸟无匹配系数，选能控制的轻哑铃。
- 超出次数范围、缺少有效参考组或向下取整没有可用档位时不显示猜测数字。固定哑铃、自重、杠铃、有氧和 10 套经典计划保留原有计量和处方。

第一组后，「太轻」且动作稳定、达到次数下限才建议加一档；「刚好」维持；「太重」或低于下限先降一档，动作变形或没有合适的轻档就停下。以还能规范做约 2–3 次辅助判断，不要求力竭（[ACSM 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/)）；具体分档是产品规则。确认只改变尚未完成的组。例：推胸 15 × 8、10 × 10、10 × 10，容量为 320 kg，不把首组改成 10 kg。末组余力独立选填，之后按原计划进阶。

### 发布前验收

运行 `node scripts/verify-first-load.js`、`verify-trial-onboarding.js`、`verify-trial-feedback.js`、`verify-training-load.js`、`verify-plan-independence.js` 和 `verify-miniprogram-cloud.js`（均在 `scripts/`）。微信开发者工具及真机另验小屏输入、刻度滑动、依据弹层、休息中调重、离线重开和换设备恢复。发布时需同步更新 `training-api` 云函数。

真人校准与自动化分开。征得同意后，按动作、机型和计重方式分组，每人每动作只计首次试做；仅记录匿名的建议档、首组实重与次数、目标下限、最终稳定档以及停止原因，不收集账号、照片或原始身体资料。分别报告：

1. 调轻比例：首组或后续因过重下调的人数 / 获得建议并试做的人数。
2. 未达次数比例：首组未达下限的人数 / 实际试做人数。因不适或动作变形中止单列，不能只统计完成者。
3. 最终选重偏差：稳定档减建议档，报告中位数、绝对偏差中位数、有效样本数及缺失数。单只与总重不能混算。

尚无自愿试用数据，不能把模拟结果当作有效性证据。出现安全问题或无法确认换算合理性时，该动作回退现场试重，复核后再开放。

## 目录取舍

- 8 套场景编排：`machine_two`、`db_two` 为两练入门；`machine_build`、`upper_db` 为三练全身增肌，胸肩背优先但保留下肢；`db_strength` 先做较低次数的主要动作；`hips_db`、`hips_gym` 侧重臀腿；`posture_db` 用于肩背与躯干控制，可在库中自选。
- 另有 10 套经典方法改编，见下文。数量来自内容取舍，不是推荐配额。计划库的「每轮几练」筛选编排长度，与推荐使用的可接受周频次不同。
- 不再公开步行、户外、有氧或混合安排：`chair_walk`、`walk_three`、`park_four`、`db_walk`、`gym_spin`、`walk_five`、`once_a_week`、`treadmill_two`、`walk_easy`、`easy_spin`、`cardio_mix`、`liss3`、`hybrid4`。
- 不单设徒手、办公室和短练目录：`floor_build`、`hips_home`、`core_three`、`floor_four`、`light_start`、`desk_break`、`control_four`。
- 首批不另铺相近方向或其他器材组合：`db_build`、`chest_back`、`shoulder_db`、`arms_two`、`posture_gym`、`bar_two`、`pullup_three`。这不表示这些周表完全相同。也不把弹力带、壶铃当成哑铃替代品。

移出公开目录不会迁移个人实例。原档案的训练日、起点、草稿、记录归属与规则仍由实例决定。已结束的实例不能继续。

## 两套样板

完整组次与组间休息见 [编排](../source/utils/plan-catalog.js) 和小程序「一轮安排」。参考 [Hevy 两练结构](https://www.hevyapp.com/2-day-split-workout/) 和 [ACSM 力量训练原则](https://acsm.org/resistance-training-guidelines-update-2026/)，具体动作、组次与负重规则是本版安排。

- 固定器械：腿举与推胸、下拉与推肩。按示范节奏估算约 24.7、24.5 分钟，目录预留 30 分钟。例如腿举 3 组 8–12 次，12/11/10 保持，12/12/12 后按该槽位步幅尝试下一档。器械标注不同可手改重量。
- 居家哑铃：蹲与推、髋与拉，无需训练凳。目录预留 25 分钟。按单只计重。逐组记录到上限时可选「保持这副」或「可以加重」，选项随计划保存，可在计划页修改。固定重量先提高次数和动作控制，不自动加重。可调重量按双重进阶。

估算按目标次数上限、动作示范节奏、组间完整休息、4 分钟准备及每次换动作 45 秒计算，不含排队。不是实测用时。

## 进阶与训练依据

- 新计划把一个有序训练日序列称为一轮，阶段由计划模型和当前表现推导，不统一套用 8/12 周。入门先熟悉动作；线性计划按同处方连续失败次数调整；增肌依次关注建立训练量、累积次数、接近上限时的质量、加重后重新适应。恢复和再评估根据实际记录触发，不要求每人按相同顺序和时长经过各阶段。GZCLP 和 5/3/1 各自保留阶梯和百分比波浪。
- 周期、加重、减载和轮换分别判断。计划已指定的规则优先，只有未指定的部分才用通用方案。例：5/3/1 主项按波浪、BBB 按固定比例，其他辅助动作按双重进阶。没有固定周期就按表现继续，跨自然周不自动跳阶段。
- 适用的动作在首次尝试、接近进阶或上次未达标时可选填末组余力。专属加重时余力只作记录；普通双重进阶达标但吃力可保持，轻松也不越过次数要求。连续两次不足、同重量三次未增次等可触发恢复建议。这些通用阈值和余力分档是产品规则。
- 相同动作、角色、组次和进阶规则才承接负荷。力量日和增肌日不共用重量。换动作参考动作模式、部位、用途、技术要求和场地，主项不按日历随机轮换。仅本次替换不改变原动作；长期替换从下次处方起生效，按新动作自身记录或基线等确定起点。复盘只比较同计划、同日同位置、同动作和组次的完整同重量组，减脂可反馈力量保持，专项优先看相关动作。
- 编排变量和周期参考 [NSCA《Essentials of Strength Training and Conditioning》第五版，第 18、22 章](https://us.humankinetics.com/products/essentials-of-strength-training-and-conditioning-5th-edition-with-hkpropel-access)、[《NSCA's Guide to Program Design》第二版](https://us.humankinetics.com/products/nscas-guide-to-program-design-2nd-edition)、[《Science and Practice of Strength Training》第三版](https://us.humankinetics.com/products/science-and-practice-of-strength-training-3rd-edition) 和 [《Science and Development of Muscle Hypertrophy》第二版](https://us.humankinetics.com/products/science-and-development-of-muscle-hypertrophy-2nd-edition)。核对范围为出版方目录和简介，不是逐页校勘。
- 研究参考：[加次数与加重量](https://pubmed.ncbi.nlm.nih.gov/36199287/)、[周期化对力量和肌肥大的不同影响](https://pubmed.ncbi.nlm.nih.gov/35044672/)、[有目的的动作变化](https://pubmed.ncbi.nlm.nih.gov/35438660/)。这些研究支持设计方向，不代表实测验证过这 18 套组合、推荐排序或具体训练效果。

## 经典方法与本版边界

以下是新建实例的执行规则，不是对原著的逐条复刻。经典计划创建时保存规则版本、训练日和动作处方；已有实例不补版本，不按新版重算。方法与编排见[目录](../source/utils/plan-catalog.js)和[引擎](../source/utils/engine.js)。

- [GZCLP](https://swoleateveryheight.blogspot.com/2016/02/gzcl-applications-adaptations.html)：本版四练一轮、每练五项，按各层级达标、降阶和重置。新建时不再默认每六轮减载或按周期自动换动作。
- [StrongLifts 5×5](https://stronglifts.com/stronglifts-5x5/workout-program/)：A、B 两练连续交替。每周三练时依次为 ABA、BAB。达标后硬拉加 5 kg，其余加 2.5 kg；同动作连续三次未达标减重 10%，见[进阶说明](https://stronglifts.com/stronglifts-5x5/progress/)。
- [Phrak’s Greyskull LP](https://pastebin.com/VTbYncHD)：上肢逐练交替，下肢蹲、拉、蹲，六练重复。前组不足先保持，末组不足五次减重 10%，全部达标且末组至少十次加双倍。每侧有 0.625 kg 小片时上、下肢步幅为 1.25、2.5 kg，否则按 2.5、5 kg 适配。
- [Fierce 5](https://forum.bodybuilding.com/showthread.php?t=159678631)：ABA、BAB，每完成三练结算一次。上、下肢达标后分别加 2.5、5 kg，连续两次失败回退 15%。腹部练习只加次数。
- [Reddit PPL](https://www.reddit.com/r/Fitness/comments/37ylk5/a_linear_progression_based_ppl_program_for/)：两套拉推腿，主项达标后硬拉加 5 kg，其余加 2.5 kg。辅助动作各组到上限才加重，任一组低于下限就减轻或降低难度。
- 5/3/1 BBB：训练最大重量取 1RM 的 90% 向下对齐档位，按四轮波浪逐项判定，第四轮减载。漏练不当作达标；连续两个波浪未达标后下调至 90% 是本版补充规则。
- [GBR](https://bodyrecomposition.com/training/muscular-tension-and-muscle-growth-3)（[整理版 FAQ](https://www.jcdfitness.com/wp-content/download/Lyle_McDonald_Generic_Bulking_Routine_FAQ.pdf)）：默认八轮，创建接口也支持六或七轮。前两轮按同组次工作重量的 85%、95% 起步，不按 1RM 算。中段按双重进阶，周期末根据达标重量安排下一次起步。
- [PHUL](https://www.muscleandstrength.com/workouts/phul-workout)：力量日和增肌日分开进阶，十二轮复盘，不自动清零、减重或结束。
- [PHAT](https://simplyshredded.com/mega-feature-layne-norton-training-series-full-powerhypertrophy-routine-updated-2011.html)：两练力量、三练增肌。速度组 6×3 取本计划最近一次同动作力量日合格的 3–5 次组中最高重量的 65%。没有合格数据时用创建时估重。第 6–12 轮结合表现提示恢复，不强制减载。
- [Strong Curves](https://bretcontreras.com/strong-curves-a-womans-guide-to-building-a-better-butt-and-body-sample-and-coaching-consultation-giveaway/)：参考 Gluteal Goddess [四练排期](https://www.strongrfastr.com/en/api/v1/workout_routines/73546/preview_pdf.html)，A/B/A/C，三个四轮阶段。动作按库内器材改编，阶段内按双重进阶，换动作或回到高次数阶段不直接沿用低次数重量。

## 复验

1. `node scripts/verify-plan-catalog.js` 检查 3 档经验 × 5 个目标 × 2 种场地 × 6 档频次。180 种组合里 130 种直接匹配、20 种需确认相关方案、30 种需调整频次。不是用户占比或线上转化率。
2. `node scripts/verify-training-journey-engine.js`、`node scripts/verify-training-phases.js`、`node scripts/verify-training-load.js` 验证阶段变化、训练轮回放、处方隔离、换动作和旧档保护。`node scripts/verify-first-session.js` 验证目标反馈、低频建议、有效保存和七天内不同日期的再次训练。只在本机统计。
3. `python3 source/preview/build.py` 后运行 `node scripts/verify-first-training.js`。需能加载 `playwright-core`，用 `CHROME_BIN` 指定 Chrome；可用 `SHOTS` 指定截图目录。
4. `node scripts/verify-plan-independence.js` 验证余力边界、波浪判定、周期和历史隔离。`node scripts/verify-native-linear.js`、`node scripts/verify-native-phat.js`、`node scripts/verify-native-curves.js` 分别验证四套线性计划、力量日到速度组的联动、48 练分段回放和跨周期记录。
