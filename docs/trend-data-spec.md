# 多计划统一数据趋势规范（Unified Trend Data Specification）

本文档定义原生微信小程序「数据」首页的个人训练档案、计划亮点、详情及关联的复盘判定口径。验收范围以 `templateCatalog()` 的当前公开目录为准，另覆盖历史、混合、纯自重和纯有氧计划。

---

## 1. 作用域与全局角色定义

1. **两种统计范围**：
   - 个人档案、出勤、角色卡和部位分布使用 `character.buildLifetime`，复用全部计划回放。累计练次和容量（无容量时用发力次数或有氧分钟）只展示。出勤进入近 12 个自然周的点阵和训练日列表，从周一开始，每天最多亮一次；荣誉直达「目标与荣誉」的已获荣誉。部位分布默认与雷达同为近 4 周，可切到全部。
   - 部位沿用 `recap.MUSCLE_REGIONS`，以实际动作归类，每组只计一次。来源按计划 → 动作 → 训练列出。分享入口仅传累计摘要，不传雷达、特性来源或日志；剔除体重和相对体重荣誉，含自重训练时不展示容量。
   - 「我的计划」下的复盘、负荷和动作纪录只看所选 `planView`。切计划不会改变个人画像或角色卡。历史计划只读；不把不同计划的记录混在同一条专业趋势曲线里。
2. **全局统一槽位角色（`role`）**：
   - 全产品所有计划、动作库、引擎回放与统计模型统一使用 4 个通用槽位角色，不绑定任何单一训练流派的专有名词：
     - `main` → **主项**（核心复合力量动作）
     - `assist` → **辅助**（次级复合、变式与主力容量动作）
     - `accessory` → **孤立**（单关节孤立与弱项补充动作）
     - `cardio` → **有氧**（心肺耐力与稳态有氧项目）
   - 各计划如需展示专属角色名（例如 5/3/1 的 `BBB`、GZCLP 专属三阶徽章等），统一由 `ROLE_LABELS[progId]` 经 `roleLabel` / `slotBadge` 映射输出；全局契约、代码逻辑、公式与通用文案均只认 `role`。
   - 历史旧档案中遗留的槽位分层字段在 `normalize(db)` 加载时由 `normalizeRole()` 自动无损迁移为标准 `role`。
3. **单一事实源（SSOT）**：
   - `source/pages/stats/` 为单一首页。复盘和目标分别在 `stats-review/`、`stats-goals/` 按需构建；`trend-detail/` 一次只展示入口指定的主题。个人最佳默认列纪录，展开后再绘制估算力量和重量走势。分项达标和判定分布从复盘进入。
   - 「趋势」与「复盘」共用同一份判定语义分类器 `classifyJudgment`，两页的推进数、预警数与达标率必须完全一致。
   - 个人最佳与动作详情（`source/utils/insight.js`）共用同一份分段 Epley 公式 `GZ.estimateE1RM`、同一套 `waveDeload` 排除规则与同一套动作模态口径。
4. **无静默降级、无空壳组件**：对当前计划不具备的模态或角色（例如纯有氧计划无 e1RM 与重量走势、单层主项计划无辅助/孤立容量分层、非四大项无录入 1RM 参考线），引擎显式返回空数组或能力标志，界面直接隐藏对应卡片/图例，绝不展示空白画布或误导性图例。

### 训练雷达与特性（`training-radar.js`）

- 六轴均跨计划，统计含今天的近 28 天。推力、拉力、蹲力按实际有效组数；蹲力包含股四头肌、臀及腘绳肌、小腿，并非深蹲最大重量。核心及方向未知的动作不强行归类。进阶统计力量动作的加重、纪录、建议负重；自律按训练日期去重。
- 容量沿用 `recordActivity` 的逐组训练量（重量 × 次数，含器械系数），与部位统计同源。可计重的组用 kg 累计，大数以吨显示；本期无法计重时用实际次数，纯有氧用分钟。每个窗口只与同一单位比较，不将次数、分钟或重量混加。
- 每轴在近 84 天内逐日滑动，取含本期在内的 57 个连续 28 天窗口中的最高值作外圈。只有本期有实绩的轴也画点、连线，空心表示暂无往期对比。比如本期臀腿 61 组，往期无记录则画在外圈；补录后最高连续 4 周为 90 组，则画在 61/90 处。各轴仅与自身比较，不以线长比较组数。
- 无适用数据用「—」，不跨缺口连线；有判定但没进阶是 0。整体无往期训练、近 4 周未练或不足三项正值时只列可统计的数字。点标题旁的信息图标查看计算说明。点指标在原地高亮并显示来源条形图（最长条为贡献最大的项目，超过 6 项可展开），自律按从早到晚的 4 × 7 天点阵显示，不混用自然周。点中心重播动画。
- 近 28 天至少 3 个训练日有方向数据才判断力量风格。最低组数达到最高的 80% 为均衡，第一名至少是第二名的 1.2 倍且练过至少 2 天才标主导方向。只有有氧、至少练 3 天时显示有氧耐力型。最多展示 2 枚特性章，优先使用真实解锁的惊喜，再按近期推进、有氧或连续四周出勤补充；点击查看依据。

---

## 2. 计划能力画像（`derivePlanProfile(db)`）

引擎直接从当前计划的 `db.days` 与各槽位的 `progressionOf(db, slot)` 推导能力画像，不依赖模板名称或 ID：

- `progression`：计划主进阶策略 ID（`gzclp` / `linear` / `dual` / `w531` / `cardio` 等）。
- `continuous`：是否为连续周计划（`isContinuousPlan(db.params)`）。
- `hasStrength`：是否存在非有氧槽位（`role !== 'cardio'` 且 `prog !== 'cardio'` 且 `equip !== '有氧'`）。
- `hasWeighted`：是否存在可外加负重的槽位（非自重且非有氧）。
- `hasBodyweight`：是否存在自重槽位（`equip === '自重'`）。
- `hasCardio`：是否存在有氧槽位（`role === 'cardio'` 或 `prog === 'cardio'` 或 `equip === '有氧'`）。
- `mode`：
  - `cardio`：仅有氧（`hasCardio && !hasStrength`）
  - `hybrid`：力量 + 有氧混合（`hasStrength && hasCardio`，如 LISS 3、Hybrid 4）
  - `bodyweight`：纯自重（`hasStrength && !hasWeighted && !hasCardio`）
  - `strength`：纯力量 / 肌肥大（`hasWeighted && !hasCardio`）
- `roles`：按 `main -> assist -> accessory` 仅收集当前计划中**实际存在**的力量角色，每项为 `{ key, label, color }`：
  - `label` 由该角色实际槽位的 `slotBadge(slot, progId)` 推导（例如通用线性/双重进阶自动解析为 `[主项, 辅助, 孤立]`，5/3/1 BBB 为 `[主项, BBB, 孤立]`，SL 5×5 仅为 `[主项]`，Greyskull 为 `[主项, 辅助]`）。
- `roleLabels`：`{ main, assist, accessory, cardio }` 映射，供 KPI、周容量图例与复盘复用。

---

## 3. 统一判定语义分类（`classifyJudgment(item, isSessionDeload)`）

所有进阶策略产出的原始 `judgment` 字符串保持不变，但引擎通过统一语义分类映射到 4 个标准桶：

| 语义桶 | 涵盖原始判定 | 说明 |
| --- | --- | --- |
| `progress`（推进/突破） | `加重`、`纪录`、`建议负重` | 代表负荷或能力向前推进（覆盖 5/3/1 AMRAP `纪录` 与自重满次 `建议负重`） |
| `steady`（稳态完成） | `完成`、非失败 `保持`、计划内减载（`deload: true`） | 按计划执行完毕且未触及失败/退步 |
| `warn`（波动/预警） | `建议降阶`、`降阶`、`退阶`、`重置`、`减轻`、`未完成`、非计划减载周的 `减载`（线性连续失败卸重）、线性未达标 `保持`（`inputMode === 'linear' && nextFail > 0`） | 需要关注恢复或负荷过载的信号 |
| `skip`（不计分母） | `跳过`、`替换` | 不参与达标率分母与常规判定分布 |

### 关键不变量

1. **单槽位达标公式 `isHitOk(item, isSessionDeload)`**：
   - 若 `item.deload`（计划内整节减载）或语义桶为 `skip`，不计入达标率分母。
   - 否则当且仅当语义桶为 `progress` 或 `steady` 时计为达标。
   - 禁止按具体角色或 `input === '完成'` 写分支判断。
2. **波浪周期恢复减载周（`waveDeload: true`）**：
   - 5/3/1 第 4 周减载标记 `waveDeload: true`（不复用整节 `deload: true`，以免吞掉周期末的 TM 推进判定 `加重`/`保持`/`重置`）。
   - `waveDeload: true` 的记录不计入 e1RM、重量走势折线与单次最高重量 PR，避免低百分比恢复周在曲线上制造断崖。

---

## 4. 近期变化与累计指标（`s.kpi`）

首页「我的计划」只展示一张导览卡。排程位置沿用「今天」的 `roundInfo`、`weekText` 和剩余训练日；只读计划改为最后一次有效训练日期。下方列出所选计划的累计有效练次、近 28 天有效练次和累计动作达标率（无可判定动作显示 `—`）。无有效记录时显示空态。整卡进入所选计划复盘。

复盘页的 `planSummary` 比较 `periods[0]`（距今天 0–27 天）与 `periods[1]`（28–55 天）的练次和总量，用周均练次和单次均量解释变化。无前期记录时不把缺失的负荷当成增长。纯自重优先用动作次数，混合训练另列有氧分钟。「本轮负荷」或「本周负荷」按计划的轮或周比较，未完成时用单次均量对比上一轮或上周。下次训练建议、负荷走势、达标情况和月报保留在复盘页。`buildStats` 仍保留以下 `s.kpi.cards` 累计口径供兼容，详情不再重列四卡。

1. **卡 1 · 训练次数**
   - `sessions` 是所选计划累计有效练次，不因周期重开而归零，不设总次数、百分比或进度条。轮次计划的详情另列本轮位置，不作为累计分母。
   - `recordActivity` 只计有实记组、有效旧版整项或正有氧时长的训练，跳过、零次、未来与无效日期不计。同日多练分开计。首页周均 = `recentSessions`（近 28 天有效练次）÷ 4，保留一位小数。
2. **卡 2 · 训练总量（按 `profile.mode` 自适应）**
   - `strength`：主值 `累计容量`（`>= 1000 kg` 折算 `t`，否则 `kg`），副文案 `{reps} 次`。
   - `hybrid`：主值 `累计容量`，副文案 `{reps} 次 · 有氧 {cardioMinutes} 分钟`。
   - `bodyweight`：若记录体重产生了容量则主值显示容量；否则主值显示 `{reps} 次`，副文案提示「记体重后自动算吨位」。
   - `cardio`：主值 `{cardioMinutes} 分钟`，副文案 `均 {avgMinutes} 分钟 / 次`。
3. **卡 3 · 进阶推进（与复盘同源）**
   - `strength` / `hybrid` / `bodyweight`：主值 `ups`（`progress` 桶总次数；若 `ups === adds` 标题为 `加重`，包含 `纪录` 或 `建议负重` 时标题为 `推进`），副文案 `预警 {warns}`。
   - `cardio`：主值 `cardioOk`（有氧达标次数），副文案 `未达标 {cardioMiss}`。
4. **卡 4 · 核心达标率（动态角色标签）**
   - `strength` / `hybrid` / `bodyweight`：主标题为 `profile.roles[0].label + ' 达标率'`；副文案按优先级取：
     1. 若存在第二力量角色（`profile.roles[1]`）：`{roles[1].label} 达标 {rate}%`（如 `辅助 达标`、`BBB 达标`）；
     2. 否则若为 `hybrid`：`有氧 达标 {cardioRate}%`；
     3. 否则（如仅含主项层的计划）：`全项达标 {overallRate}%`。
   - `cardio`：主标题 `有氧达标率`，主值 `{cardioRate}%`，副文案 `累计 {cardioSessions} 次`。

---

## 5. 核心力量 e1RM 趋势与统一回归底座（`s.e1rm`）

1. **主项发现与去重（`liftSlots(db, rp)`）**：
   - 优先从 `role === 'main'` 采集；若某计划无 `main` 角色但有负重槽位，按 `ROLE_ORDER` 自动降级到计划内最高力量角色。
   - 过滤不可估算槽位（`equip === '自重'`、`equip === '有氧'` 或 `role === 'cardio'`）。
   - 聚合键：`s.lift || ('ex:' + effectiveName)`。同计划内多日出现的非四大项主项（如 SL 5×5 `潘德雷划船`、Strong Curves `臀推`）合并为同一主项，不拆重复 Tab。
   - 记录 `days[]`、`isAmrap`、`unit`（`unitOf(equip)`），供空态提示和单位展示。
2. **单次 e1RM 底座公式**：
   - 统一使用 `GZ.estimateE1RM(weight, reps)`（修正分段 Epley：1 次取重量本身；2–10 次标准 Epley；11–15 次按 +1.5%/次衰减并在 15 次封顶），单次训练取有效工作组最高值 `GZ.bestSetE1RM`。
   - 排除 `deload`、`waveDeload`、`跳过`、`sub`（临时替换）以及改名前的旧动作记录。
3. **周峰值序列与线性回归**：
   - 同一计划周内若同一主项训练多次（如 PPL 的推/拉/腿双循环、SL 5×5 的多日深蹲），先按周聚合取当周最高 e1RM，得到**每周峰值序列 `weekPts = [[week, peakE1RM], ...]`**。
   - 回归计算仅在 `weekPts` 上执行，且要求**至少跨越 2 个不同计划周**（`weekPts.length >= 2`）才进入折线与回归态（解决同周多练首周分母为 0 画出空白回归线的问题）。
   - 预测目标周统一为 `targetWeek = Math.max(P.totalWeeks, maxWeek)`，与图表 X 轴长度及 `W{targetWeek} 预测` 文案严格一致。
   - 空态提示按 `isAmrap` 自适应：AMRAP 槽位说明「末组记录会估算一次 1RM」，非 AMRAP / 双重进阶槽位说明「最佳工作组会估算一次 1RM」；并列出全部 `days`。
   - 图例按数据条件渲染：仅当 `cur.oneRM > 0` 显示 `录入 1RM`，仅当 `cur.hasReg` 显示 `回归趋势`。
   - 主项超过 4 个（如 GBR 6 项、PPL 5 项）时，选择器启用横向滚动，防止文字挤断。

---

## 6. 动作重量走势规范（`s.weightTrend`）

1. **槽位与记录过滤**：
   - 仅保留外加负重槽位（剔除 `role === 'cardio'`、`prog === 'cardio'`、`equip === '有氧'`、`equip === '自重'`），杜绝 0 kg 线条压塌纵轴或有氧空图例。
   - 按 `slotId` 匹配历史记录（兼容回退位置索引），剔除 `sub`、`跳过`、`deload`、`waveDeload`，且要求 `it.name === curName`（永久更换动作后旧动作不与新动作连成一条折线）。
   - 仅保留至少包含 1 个负重槽位的训练日（纯有氧日自动过滤）；若计划无任何负重训练日，`s.weightTrend` 为 `[]`，界面隐藏该卡。
2. **显示规范**：
   - 调色板索引统一取模 `i % Chart.PALETTE.length`，支持单日超过 5 个动作不破图。
   - 同日混用不同计重单位（如 `kg` 与 `kg 单只` / `kg 外加`）时，图例项附加单位后缀以便区分。

---

## 7. 每周负荷规范（`s.volume` & `s.cardio`）

1. **每周力量容量（`s.volume`）**：
   - `GZ.recordWork` 在统计层汇总次数、组数及容量，不回写进阶或训练记录。优先读取 `groups`，其次取旧版各组 `sets`，只计正次数；跳过不计。部分完成只累计已记组，未判定的动作不额外产生推进。没有逐组数据的旧记录保留整项回放结果，组数未知，部位统计提示覆盖不全。自重只使用该次记录的体重。
   - `stacks` 仅由 `profile.roles` 动态生成，不再硬编码任何具体计划或输出空角色图例。
   - 当 `profile.mode === 'cardio'` 时，界面隐藏力量容量卡。
   - 计划总周数较长（如 16 周或连续周超 12 周）时，通过 `windowStart` / `windowEnd` 保留易读窗口（优先展示至多 12 周的近期活跃窗口），同时底层完整序列不丢失。
2. **每周有氧时长（`s.cardio`）**：
   - 凡 `profile.hasCardio` 为真，均产出 `s.cardio = { totalMinutes, sessions, avgMinutes, okCount, missCount, labels, data, windowStart, windowEnd }`（按计划周汇总有氧分钟）。
   - `hybrid` 计划在力量容量卡下方展示「每周有氧时长」卡；`cardio` 计划以该卡作为主负荷图表。

---

## 8. 全模态动作纪录榜单（`s.prs`）与动作详情（`insight.js`）

1. **榜单（`s.prs`）全模态收录**：
   - 负重动作：`kind: 'weight'`，记录历史最高有效重量与真实单位（`kg` / `kg 总重` / `kg 单只` / `kg 外加`），排除 `deload` 与 `waveDeload`。
   - 自重动作：`kind: 'bw'`，记录单次最佳次数（`last` 末组或 `workReps` 总次数），单位 `次`。
   - 有氧动作：`kind: 'cardio'`，记录单次最长时长，单位 `分钟`。
   - `recordMetric` 按动作名、单位和口径分别比较；`recordId` 指向来源训练，`previous` 只取更早训练中的最佳值。同次训练出现多个同名槽位不算突破。首页至多列 4 项，最近一次突破优先；仅近 30 天有可比旧纪录且确实提升时显示增量。完整榜单及首页使用相同过滤条件打开动作详情。
   - 排序遵循显式角色权重 `ROLE_RANK = { main: 1, assist: 2, accessory: 3, cardio: 4 }`，同角色按纪录值降序。
2. **动作详情（`GZInsight.detail`）三模态一致**：
   - `collect(rp)` 采集有氧记录（保留 `minutes`、`isCardio`），不再静默丢弃。
   - 排除波浪恢复减载周 `waveDeload` 对 e1RM 与重量趋势的干扰。
   - 同一动作跨多个角色出现时，估算 1RM 优先取最高可靠角色（`main > assist > accessory`）；其余角色的记录点作为参考绘制。
   - 自重曲线说明按记录是否含末组次数（`last === null ? '总次数' : '末组次数'`）生成。
   - 详情页对 `ref > 0` 一致渲染 `录入 1RM` 参考线与 `vsRef` 差值。
   - 有氧动作详情展示：最长时长 / 累计时长 / 均次时长 / 记录次数、时长走势折线与每次时长记录，隐藏 1RM 与 kg 容量卡片。

---

## 9. 切换状态安全规范

- `tab` 是详情路由主题，不再显示切换栏。计划入口携带 `pid`，部位可传 `range` 和 `region`；跨计划来源使用记录所属 `pid`。返回时保留原计划及筛选状态。今天页可直接进入目标或荣誉，不通过全局变量切换首页。
- 计划只在数据首页选择，二级页固定该计划。默认选有实绩的训练日，只有下次计划值时不画重量曲线。收起、离开页面时取消旧图表动画。

---

## 10. 未来新增计划模板接入检查表

新增计划模板时，按以下 4 条检查「数据」适配：

1. 每个槽位声明清晰的 `prog`（复用已有进阶策略）与通用角色 `role`（`main` / `assist` / `accessory` / `cardio`），且动作在动作库中有正确 `equip`。
2. 如新增自定义进阶策略，确保 `evaluate()` 返回的 `judgment` 属于统一语义表中的标准值，并在减载周正确标记 `deload` 或 `waveDeload`。
3. 严禁在 `buildStats`、`insight.js`、`app-h5.js` 或 `pages/stats/` 中新增模板 ID、进阶 ID 或某单一流派专有名词的 `if/else` 特判；所有展示差异通过 `derivePlanProfile`、`ROLE_LABELS` 与槽位元数据驱动。
4. 在 `scripts/` 下用 Node 运行 `verify-trends.js`、`verify-character.js`、`verify-training-radar.js`、`verify-plan-highlights.js`，再用 `verify-miniprogram-cloud.js` 与 `verify-subpages.js` 回归原生页面及导航。
