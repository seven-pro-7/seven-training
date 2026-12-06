# 训练手记

纯前端、零后端的综合性力量与体能训练追踪工具，内置 15 套常见训练计划（覆盖 GZCLP、5/3/1、Reddit PPL、PHUL、新手全身、塑形、减脂有氧等）与 5 类进阶策略，数据保存在浏览器本地（localStorage / IndexedDB），支持私有 GitHub 仓库云同步。

**在线地址**：https://seven-pro-7.github.io/seven-training/

## 功能
- **今天**：按当前计划自动推荐当天训练日，逐组记次、实时显示判定与下次重量，支持手动调重、临时/永久换动作、组间休息计时与配重片提示；切换计划时各自保留未完成的训练草稿。
- **计划**：周 × 训练日进度矩阵与多轮循环，内置 15 套计划库，支持暂停、续练、结束与多计划独立切换。
- **趋势**：各动作重量走势、训练容量、e1RM 线性回归、判定分布、周期报告、里程碑徽章与训练日志（可改可删，之后数据自动重算）。
- **设置**：共享底座（四大项 1RM、体重、器械参数、个人动作基线、分享名片）、云同步、备份恢复、自定义动作库，以及各计划专属进阶参数。

## 在 iPhone 上当 App 用
用 **Safari** 打开在线地址 → 分享 → **添加到主屏幕**，即可全屏使用、带图标。

> 数据只存在当前浏览器/桌面图标里。建议定期在「设置 → 导出备份文件」导出 JSON 备份。

## 部署（GitHub Pages）
本仓库根目录就是可直接托管的静态站点（`index.html` + 图标 + manifest）。
在仓库 **Settings → Pages** 中把 Source 设为 `main` 分支、`/ (root)` 目录即可。

## 目录
- `index.html` / `icon-*.png` / `manifest.webmanifest`：网页版（单文件自包含）
- `training-web/`：同一份网页的发布目录
- `source/`：原生微信小程序工程 + 网页版打包脚本（`source/preview/build.py`）
- `scripts/sync_watch.py`：定时把 COROS 力量训练和睡眠写入私有仓库的 `training-watch.json`
- 计算规则引擎：`source/utils/engine.js`（小程序与网页版共用）
