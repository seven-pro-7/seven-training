# 个人训练追踪 · 微信小程序

本项目是**纯原生微信小程序 + 微信云开发（WeChat CloudBase）** 力量与体能训练追踪应用，覆盖 18 套公开训练计划、多计划独立管理、训练伙伴陪伴、首页 Quick Menu 直接点组记组、趋势/复盘/目标与成就纪念卡，以及严格按微信 `OPENID` 隔离的云端数据管理。

## 目录结构

```text
source/                            微信小程序工程根目录（微信开发者工具直接打开此目录）
├── app.js / app.json / app.wxss   全局入口、3 Tab 导航与设计样式令牌
├── config/cloud.js                微信云开发环境与 5 张集合配置
├── cloudfunctions/training-api/   微信云函数（微信登录、5 集合增量 CRUD、云存储管理）
├── pages/                         今天 / 计划 / 数据 / 复盘 / 目标与荣誉 / 首练 / 动作详情 / 训练详情 / 历史编辑 / 动作库 / 换动作 / 设置
├── components/share-sheet/        Canvas 2D 训练战报与月报海报组件
└── utils/                         训练进阶引擎、18 套计划库、记组逻辑、伙伴系统与云端服务层
scripts/                           核心引擎与微信云开发仿真自动化验收脚本
docs/                              训练数据规范与设计文档
```

## 快速开始（微信开发者工具）

1. 使用 **微信开发者工具** 打开 `source/` 目录，并将项目 AppID 设置为你自己的真实小程序 AppID（游客模式 `touristappid` 无法调用微信云开发），并开通/绑定云开发环境（默认 `training-d9gvlbjjx56e7d329`，可在 `source/config/cloud.js` 修改）。
2. 在微信云开发控制台 → **数据库** 中创建以下 5 个集合，并按建议建立索引与权限（详单见 `source/README.md`）：
   - `users`
   - `training_programs`
   - `training_records`
   - `training_drafts`
   - `user_exercises`
3. 在微信开发者工具中右键 `source/cloudfunctions/training-api` → **上传并部署：云端安装依赖**。
4. 点击「编译」即可开始调试，完整部署清单见 [`source/README.md`](source/README.md)。

## 本地自动化验收

```bash
node scripts/verify-miniprogram-cloud.js
```
