# 个人训练追踪 · 微信小程序工程说明

本目录（`source/`）是微信开发者工具打开的完整小程序工程根目录，严格遵循 [微信小程序云开发文档](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/) 构建。

## 游客与微信登录

- 游客进入小程序不自动登录。点击底部导航、选择首练目标、预览计划等浏览操作共用登录提示。「继续浏览」执行刚才的操作，本页面实例和从今天页进入的首练流程内不重复打断；关闭仅取消本次操作。返回、关闭与滚动不拦截，输入不逐字提示。
- 开启计划、恢复账号记录和保存修改使用 `authGate.requireLogin`，取消不执行。首练登录找回已有计划时，优先回到原计划，不用游客选择新建计划或清空草稿。
- 点击「微信登录」后才发起账号登录；成功后可选填头像和昵称，也可跳过。资料完整的账号直接继续。头像和昵称都不是登录条件，之后可以在设置里修改。
- 已登录账号优先展示本机计划；无缓存时等待云端恢复，失败后可从今天、计划、数据页重试。设置中的数值没有变化时，失焦不触发保存。
- 退出后旧同步和头像上传的回调失效，游客浏览选择重置。未确认同步的改动保存在原账号的本机分区；同机重新登录时先展示本地档案，再补传队列，避免旧快照覆盖新计划或草稿。

## 海报分享与弹窗验收

- 从训练总结、训练详情或复盘进入战报，从「数据」头像旁进入训练角色卡。点击预览可放大，点底部分享按钮后在微信菜单中选择好友或朋友圈。分享的是当前预览的本地 PNG；好友消息附带的小程序入口只打开首页，不携带档案、计划或记录参数。
- [微信图片分享菜单](https://developers.weixin.qq.com/miniprogram/dev/api/share/wx.showShareImageMenu.html)从基础库 2.14.3 支持发给好友，3.8.2 起支持朋友圈。旧版可先保存图片再分享。取消分享不触发保存；仅主动保存时申请相册权限。
- 真机检查：在长页面中间打开弹窗，分别滑动遮罩和弹窗内容至两端，底页应停在原处；在计划预览中打开动作图解，逐层关闭后再恢复底页滚动。战报切换日期、主题和页码后，核对微信菜单中的图片与预览一致。
- 自动化回归（仓库根目录）：`node scripts/verify-modal-scroll.js`、`node scripts/verify-share-v2.js`、`node scripts/verify-character.js`。

## 云开发控制台初始化清单（首次部署必做）

### 1. 绑定真实 AppID 与云开发环境
- 在微信开发者工具中填入你的真实小程序 AppID（不要使用 `touristappid` 游客模式）。
- 确认 `source/config/cloud.js` 中的 `envId` 与你在云开发控制台开通的环境 ID 一致（默认 `training-d9gvlbjjx56e7d329`）。

### 2. 创建 5 张云数据库集合与索引
在微信云开发控制台 → **数据库 → 数据管理** 依次新建以下 5 个集合，并将**全部集合的数据权限设为「所有用户不可读写（仅管理端与云函数可读写）」**（小程序所有读写统一经云函数 `training-api` 校验 `cloud.getWXContext().OPENID` 后执行，严禁客户端直写跨账号数据）：

- `users`：主键 `_id = openid`。存微信账号资料（昵称、云存储头像 `avatarFileId`、性别、社媒 ID、签名、伙伴偏好）、全计划共用基础底座（1RM、体重、杆重、取整档位）、周期目标与登录时间。
- `training_programs`：主键 `_id = openid + '__' + programId`。建议建立复合索引：`_openid (升序) + status (升序)`、`_openid (升序) + updatedAt (降序)`。每套训练计划独立一行，便于在云开发数据管理端按用户/状态检索。
- `training_records`：主键 `_id = openid + '__' + recordId`。建议建立复合索引：`_openid (升序) + programId (升序) + date (降序)`、`_openid (升序) + updatedAt (降序)`。每次训练独立一行，支持单条增量读写与删除。
- `training_drafts`：主键 `_id = openid`。存当前账号未完成的训练草稿。
- `user_exercises`：主键 `_id = openid`。存当前账号自定义动作库与个人动作基线。

### 3. 云存储（Cloud Storage）
- 用户在设置页通过 `<button open-type="chooseAvatar">` 选择微信头像后，小程序自动通过 `wx.cloud.uploadFile` 上传至云存储路径 `avatars/<openid>/avatar_<ts>.jpg`，并将 `fileID` 存入 `users.avatarFileId`。更换头像或重置账号时，云函数自动调用 `cloud.deleteFile` 清理旧头像文件。
- 建议将云存储权限设置为「所有用户可读，仅创建者可读写」。

### 4. 部署云函数 `training-api`
- 在微信开发者工具中右键 `cloudfunctions/training-api` → 选择 **上传并部署：云端安装依赖**。

## 目录结构

```text
app.js / app.json / app.wxss     全局入口、3 Tab 架构与样式令牌
custom-tab-bar / components/tab-state   居中悬浮导航，按页面同步选中项；记组、结算、登录和分享等浮层打开时隐藏
config/cloud.js                  云开发环境与 5 张集合配置
cloudfunctions/training-api/     微信云函数（auth.login / 5 集合增量 CRUD / 离线队列重放 / 账号清理）
utils/engine.js                  训练进阶计算引擎（多计划独立快照 + 通用角色 + 18 套公开模板）
utils/cloud.js                   微信云开发服务层（微信登录、增量 API、云存储头像、弱网队列）
utils/store.js                   按 openid 分区的离线缓存与变更 diff 生成器
utils/set-log.js                 单组记组与状态流转
utils/plan-catalog.js            18 套公开计划目录与推荐匹配
utils/mini-companion.js          小程序训练伙伴适配器（全 18 套计划支持）
utils/layout.js                  自定义导航栏灵动岛与微信胶囊安全区计算
pages/train                      今天：Quick Menu 直接点组、未完成多组补填、休息计时、结算热力图
pages/plan                       计划：阶段与节奏卡、多计划管理、矩阵（含进行中）、槽位调整、18 套计划库
pages/stats                      数据：跨计划训练档案、近 4 周雷达、所选计划变化和动作纪录
pages/trend-detail               单主题详情：出勤、部位分布、个人最佳、负荷、达标
pages/stats-review               计划复盘：日志、规则、月报，历史计划只读
pages/stats-goals                目标与荣誉：挑战、已获荣誉和成就纪念卡
pages/onboarding                 首练：全屏沉浸式推荐、伙伴欢迎、动作图解预览、云端刷新与开练直达第 1 组
pages/exercise-detail            动作详情：负重/自重/有氧三模态 KPI、Canvas 2D 多图、近期记录与图解
pages/settings                   设置（二级页）：微信账号卡（云存储头像/微信昵称）、伙伴偏好、底座与折叠高级设置
```
