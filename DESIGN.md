# 统一视觉规范（DESIGN.md）

本文档是全产品（H5 网页端、微信小程序端、Canvas 图表、数据表格与分享战报）的唯一视觉真相源。所有样式文件、JS 图表配置与页面模板均须严格遵守此规范，不得在页面局部发明新色值、新圆角或脱离阶梯的字号。

---

## 1. 品牌视觉基调

- **视觉世界**：纸白 + 墨黑 + 薄荷绿 + 锈橙（Paper / Ink / Mint / Rust）
- **使用场景**：单手、训练中、湿手、快速扫视与精准记录（Operate 模式优先）
- **核心质感**：轻描边纸面卡片（`#FFFFFF` + `1px solid #E8E8EE`）配极克制的浮层阴影，去液态玻璃重模糊、去荧光彩虹色、去鼠尾草旧色残留。

---

## 2. 色彩令牌（Color Tokens）

### 2.1 中性纸墨底座（Surface & Ink）

| Token | Hex / Value | 用途 |
|---|---|---|
| `--bg` | `#F8F8F8` | 页面画布、小程序窗口与导航栏底色 |
| `--card` / `--surface` | `#FFFFFF` | 一级卡片、分组列表、弹层内卡片 |
| `--fill` / `--surface-2` | `#F3F3F4` | 输入槽、分段底轨、选中胶囊、次级按钮、表头浅底 |
| `--fill-active` | `#EBEBEF` | 输入聚焦态、按压反馈底色 |
| `--fill2` | `#F5F5F7` | 极浅内嵌提示区、待练状态轻底 |
| `--line` / `--sep` | `#E8E8EE` | 卡片描边、列表分隔线、表格横线、图表网格线 |
| `--ink` / `--label` | `#141414` | 一级正文、核心数据、导航激活态、开关激活态 |
| `--ink-2` / `--label2` | `#6B7280` | 二级说明、表格表头、坐标轴刻度、单位 |
| `--ink-3` / `--label3` | `#9CA3AF` | 占位符、禁用态、未开始节点、弱提示 |
| `--accent` | `#141414` | 默认交互强调墨色（与 `--ink` 一致） |
| `--accent-soft` | `#F3F3F4` | 默认交互浅底（选中胶囊、筛选高亮） |

### 2.2 品牌薄荷系（Mint · 主行动与正向主数据，与伙伴 `#6CB6A0` 同源）

| Token | Hex / Value | 用途 |
|---|---|---|
| `--mint` | `#5BB887` | 全站唯一主行动按钮填充（固定配 `--ink` `#141414` 墨字，满足 WCAG AA 对比度）、进度条高亮 |
| `--mint-deep` / `--green` | `#2D8A5B` | 浅底正向文字、图表主序列曲线、已完成圆点与达标状态（白底对比度 >= 4.5:1） |
| `--mint-mid` | `#8CCFA9` | 图表次级堆叠色（辅助/变式层）、中等热力 |
| `--mint-soft` | `#E3F4EB` | 已完成矩阵格底色、正向徽章/胶囊底色、面积图渐变起色 |
| `--mint-border` | `rgba(45, 138, 91, 0.28)` | 已完成格与达标卡片描边 |
| `--mint-wash` | `#D8F0E4` | 文本选区高亮；今天页使用中性背景 |

### 2.3 强调锈橙系（Rust · 当前焦点与突破）

| Token | Hex / Value | 用途 |
|---|---|---|
| `--rust` / `--warm` | `#E06A3C` | 当前组/当前动作高亮、手动调重、加重突破、计划「下一次/进行中」描边 |
| `--rust-deep` | `#B84A20` | 浅底小字高对比锈橙 |
| `--rust-soft` | `#FCEEE7` | 加重/突破/进行中胶囊与状态底色 |

### 2.4 去荧光化功能语义色（仅用于必需区分的状态）

| Token | 主色 | 浅底 Token | 浅底色 | 用途 |
|---|---|---|---|---|
| `--amber` | `#C97A18` | `--amber-soft` | `#FDF3E3` | 预警、减轻、未完成、暂停计划、提醒条 |
| `--slate-blue` | `#3B6E9C` | `--slate-blue-soft` | `#EAF1F7` | 减载、提示信息、有氧层/次级图表序列（取代旧 `#0064D4`/`#0A84FF`/`#175CD3`） |
| `--plum` | `#7A5C99` | `--plum-soft` | `#F2EEF7` | 降阶/退阶、替换、建议负重（取代旧 `#AF52DE`/`#5856D6`） |
| `--danger` / `--red` | `#C83E3B` | `--danger-soft` | `#FCECEB` | 重置、删除/清空等危险操作（取代旧 `#FF3B30`） |

### 2.5 高光暗面例外（仅限完成结算页 Hero 与曜黑战报卡）

| Token | Hex / Value | 用途 |
|---|---|---|
| `--dark-surface` | `#121619` | 完成页 Hero 主卡、曜黑战报卡面 |
| `--dark-surface-2` | `#1D2429` | 暗面内部指标胶囊 |
| `--dark-ink` | `#F5F7F8` | 暗面一级文字与大数字 |
| `--dark-muted` | `#9AA6B2` | 暗面辅助说明 |
| `--dark-mint` | `#6EE7A8` | 暗面薄荷高亮与顶部装饰线 |
| `--dark-rust` | `#FF7A45` | 暗面加重突破标签 |

---

## 3. 数据图表与表格规范（Data Viz & Tables）

所有图表与数据表格必须共享品牌薄荷-墨黑-锈橙基调，禁止使用 iOS 彩虹色或旧鼠尾草色。

### 3.1 Canvas 图表基础（`source/utils/chart.js`）

- **画布字体**：`Inter, "Noto Sans SC", ui-sans-serif, system-ui, "PingFang SC", sans-serif`
- **轴与网格**：网格线 `#E8E8EE`、刻度与轴标签 `11px #6B7280`、中心主数值 `700 24px #141414`、底轨 `#F3F3F4`
- **序列主色板 `Chart.PALETTE`**：
  1. `#2D8A5B`（深薄荷 · 主项/第一序列）
  2. `#E06A3C`（锈橙 · 突破/第二序列）
  3. `#3B6E9C`（石板蓝 · 辅助/第三序列）
  4. `#6B7280`（冷石板灰 · 第四序列）
  5. `#9CA3AF`（浅灰 · 基准/第五序列）

### 3.2 各图表预设配色

- **e1RM 趋势图**：主曲线 `#2D8A5B` + 渐变 `rgba(91, 184, 135, 0.22)` → `0`；回归趋势虚线 `#E06A3C`；录入 1RM 基准虚线 `#CBD0D8`
- **重量走势多线图**：依次取 `Chart.PALETTE`
- **每周容量堆叠柱图 & 层级色 `TIER_COLORS`**：
  - `T1`（主项）：`#2D8A5B`（深薄荷）
  - `T2`（变式/辅助）：`#8CCFA9`（中薄荷）
  - `T3`（孤立）：`#CBD0D8`（中性浅灰）
  - `C`（有氧）：`#3B6E9C`（石板蓝）
- **判定分布环图与明细表 `JUDGE_COLORS`**（`source/utils/engine.js`）：
  - `加重` / `纪录`：`#E06A3C`（锈橙）
  - `保持` / `完成`：`#2D8A5B`（深薄荷）
  - `建议降阶` / `减轻` / `未完成`：`#C97A18`（暖琥珀）
  - `降阶` / `退阶` / `替换` / `建议负重`：`#7A5C99`（灰紫）
  - `减载`：`#3B6E9C`（石板蓝）
  - `重置`：`#C83E3B`（深红）
  - `跳过`：`#9CA3AF`（浅灰）
- **体重走势图**：`#2D8A5B` + `rgba(91, 184, 135, 0.18)` 渐变

### 3.3 计划进度矩阵与数据表格

- **计划进度矩阵（`.gcell`）**：
  - 已完成：底 `#E3F4EB`，描边 `inset 0 0 0 1px rgba(45, 138, 91, 0.28)`，圆点 `#2D8A5B`，主字 `#141414`，日期 `#6B7280`
  - 下一次：底 `#FFFFFF`，描边 `inset 0 0 0 1.5px #E06A3C`，圆点空心 `#FCEEE7` + `#E06A3C` 环
  - 进行中：底 `#FCEEE7`，描边 `inset 0 0 0 1.5px #E06A3C`，圆点 `#E06A3C`
  - 待练：底 `#F3F3F4`，圆点 `#CBD0D8`，字 `#6B7280`
- **数据表格通用规范**（判定明细 `.pie-list`、周报动作表 `.lt-head/.lt-row`、规则速查 `.rr`、计划状态 `.ov-row`、动作历史 `.ex-row`、课次动作 `.sess-row`）：
  - 表头：`12px`、`font-weight: 600`、`#6B7280`
  - 行高：`min-height: 44px`，行分隔线 `1px solid #E8E8EE`（移动端 `0.5px`）
  - 数值列：右对齐 + `font-variant-numeric: tabular-nums`
- **器械标签（`.equip-tag` / `.eq-*`）**：去彩虹化，统一使用 `--fill` `#F3F3F4` 底色 + `#4B5563` 文字，避免抢占主数据焦点。

---

## 4. 字体与字阶规范（Typography Scale）

- **字族**：`Inter, "Noto Sans SC", ui-sans-serif, system-ui, "PingFang SC", "Helvetica Neue", sans-serif`
- **字重加载**：Web 端加载 `Inter:wght@400;500;600;700` 与 `Noto Sans SC:wght@400;500;600;700`
- **数字排版**：所有数值、重量、组次、日期统一 `.num`（`font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;`）
- **8 档语义字阶**：
  - `--fs-display`：`48px–64px` / `700` / `-0.04em`（如完成总容量 `48px`；记组和休息不占用展示字阶）
  - `--fs-page`：`28px` / `700` / `-0.03em`（一级 Tab 页标题：计划、趋势、设置）
  - `--fs-subpage`：`26px` / `700` / `-0.03em`（二级推送子页标题）
  - `--fs-metric`：`22px` / `700` / `-0.03em`（卡片核心 KPI 数值、列表重量、弹层标题）
  - `--fs-title`：`17px` / `700` / `-0.02em`（卡片标题、分区标题、主行动按钮）
  - `--fs-body`：`15px` / `500–600`（正文、列表主项、动作名称；今天页列表动作名 `16px / 700`；伙伴引导语 `14px / 400`）
  - `--fs-sub`：`13px` / `400–500`（二级说明、表格副行、按钮次字）
  - `--fs-meta`：`12px` / `400–600`（日期眉标、表格表头、图例、单位；紧凑角标与图表坐标轴 `11px`）

---

## 5. 间距、圆角、表面与触控（Spacing, Radius & Surface）

- **基准网格**：`4px` 倍数（`4 / 8 / 12 / 16 / 20 / 24 / 32px`）
- **页面水平内边距**：
  - 今天页：两侧 `14px`，展开卡片内边距 `14px`（窄屏 `10px`）
  - 信息列表与数据页（计划、趋势/复盘、设置及所有二级子页）：`20px`
- **卡片与容器材质**：
  - 一级卡片与分组列表：背景 `#FFFFFF`，描边 `1px solid #E8E8EE`，内边距 `16px`，卡间距 `12px`
  - 轻浮层阴影 `--shadow-card`：`0 1px 2px rgba(20, 20, 20, 0.04), 0 8px 20px rgba(20, 20, 20, 0.05)`（仅用于激活态动作卡与浮动胶囊）
  - 浮动导航栏阴影 `--shadow-float`：`0 8px 28px rgba(20, 20, 20, 0.08)`
- **圆角 4 档**：
  - `--r-xl: 24px`（主卡片、分组列表、底部弹层顶角 `24px 24px 0 0`）
  - `--r-lg: 16px`（内嵌子卡、指标卡、矩阵单元格、明细框）
  - `--r-md: 12px`（输入框、小型标签卡、步进框）
  - `--r-pill: 999px`（主次按钮、分段控件、状态胶囊、浮动导航）
- **触控底线**：所有可交互热区保持 `>= 44×44px`。

### 原生「今天」训练列表

- 伙伴和一句提示居中，当前动作原位展开白卡。点名称看教学抽屉，点行内其他区域切换动作，长按标题拖动只改变本次顺序。
- 点橙色组号记录当前组，点旁边的重量和次数编辑。已记组可点开更正；绿勾表示达标，琥珀半圆和外侧文字表示未达标。需要实际次数或分钟时先填写，不能点未来组自动补齐。
- 重量默认只改一组；支持的动作可选本次剩余组或确认校准当前计划。波浪组逐组展示处方，首练试重沿用首组体感反馈。
- 休息、完成和下一动作在列表内衔接。批量补记、换动作、跳过／恢复和撤销收进「更多」；教学和编辑抽屉关闭后回到原位。

---

## 6. 样式层叠架构与两端映射

### H5 打包层叠顺序（`source/preview/build.py`）

1. `source/preview/tokens.css` — 唯一根变量与全局浏览器表面主题（selection / caret / focus-visible / tabular-nums）
2. `source/app.wxss`（rpx → px）— 两端共用的基础布局、卡片、列表、表格、分段、按钮
3. `source/pages/{train,plan,stats,review,settings,library}/*.wxss`（加页面作用域前缀）
4. `shell_css` — H5 视口壳、浮动底栏、Toast、休息浮窗、兼容类
5. `source/preview/share-v4.css` — 分享面板、Bento 复盘卡、目标/徽章墙
6. `source/preview/muse-home.css` — 今天页、快速菜单、单组记组页与完成结算页
7. `source/preview/visual-system.css` — 全站子页路由、计划矩阵细节、复盘区、统一数字输入框与动效

### 小程序端对齐

- `source/app.json`：`window.backgroundColor` / `navigationBarBackgroundColor` 为 `#F8F8F8`；`tabBar.color` 为 `#6B7280`，`tabBar.selectedColor` 为 `#141414`
- `source/app.wxss` 的 `page {}` 与 `source/preview/tokens.css` 保持完全同名的 CSS Custom Properties
- `source/utils/chart.js`、`source/utils/engine.js`、`source/utils/recap-cards.js`、`source/utils/share.js` 由两端共用，任何图表与状态色变更自动同步到 H5 与小程序。
