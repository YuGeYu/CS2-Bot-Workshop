---
name: cs2-workshop-tools
description: 为 Windows 版 CS2人机工坊创作、检查和安装本地工具，或在玩家明确要求时通过已登录的客户端将新作品公开发布到「玩家来信」。适用于工坊小工具、rainTool 页面与可选本机后端，不用于 Steam 创意工坊投稿。
---

# CS2人机工坊 · 玩家工具创作

先区分用途。默认仅在本地创作；“写一封玩家来信”“做个能发布的工具”只生成待发布项目，不等于同意公开。只有玩家明确要求公开发布这份作品，才走 publish。无需登录就能写和检查项目；安装、打开、发布都需要玩家在支持 Agent 的 Windows 客户端登录。不要索取或读取密码、令牌、浏览器数据，也不要直接请求社区接口或写工坊配置。

## 制作项目

1. 在玩家工作区新建独立目录，参考本 Skill 的 assets/example；不要修改安装目录或覆盖已有项目。用 UTF-8 编写以下文件：
   - tool.json：例如 {"name":"训练地图抽签","description":"从所选地图中抽取下一局。","links":[]}。名称 1–60、介绍 1–2000 个 UTF-16 单元；可选 links 最多 12 条受支持的 HTTPS 网盘分享链接。不要嵌入资源包。
   - index.html：必填，最多 192 KiB。直接做成能用的中文交互页面，有明确的输入、主操作、结果、空状态与错误提示。内联 JS 和 CSS；优先不联网。工坊使用隔离的 data 页面，不依赖相对文件、localStorage、iframe、Node、账号桥或外部登录。需要工坊能力时先检查 window.rainTool。
   - backend.cjs：仅在确需本机能力时添加，最多 96 KiB。公开时该文件也会公开。使用 Node 内置模块，导出 module.exports = async (action, args, context) => { ... }。按白名单分发操作，校验参数；不要执行任意命令或自动修改游戏文件。后端拥有当前用户权限，首次执行由玩家在工坊授权。
2. 页面可以 await rainTool.chooseFile() / chooseDirectory()，取消返回 null；用 await rainTool.openLink(url) 打开网页。后端通过 await rainTool.call('save', {text}) 调用；捕获拒绝、异常和超时。操作名匹配 ^[A-Za-z0-9_.-]{1,64}$，参数与返回各不超过 64 KiB JSON，每窗口串行，每次最多 60 秒。context.dataDirectory 按后端源码哈希分配，同源码共享，修改后可能改变。文件操作限用户选择或专用数据目录，避免覆盖，先展示影响。
3. 检查源码不含账号信息、私密路径、密钥或未经同意的联网行为。测试至少一次主要交互和空输入；后端用临时目录测试，不运行来历不明的代码。检查不能代替运行。

## 交付到客户端

使用 Node.js 20+，不需要 npm 安装。以下 PowerShell 中 $skill 指本 SKILL.md 所在目录，$project 是作品目录，$exe 为玩家信任的工坊程序绝对路径。默认安装路径可省略最后一个参数；便携版应显式指定。先执行 check，JSON 总量不超过 320 KiB；修复失败项再继续。

~~~powershell
node "$skill/scripts/workshop.mjs" check "$project"
# 按用户意图只选一个，纯草稿到此停止
node "$skill/scripts/workshop.mjs" local "$project" "$exe"
node "$skill/scripts/workshop.mjs" publish "$project" "$exe"
~~~

- local：玩家要求安装/使用本地工具时加入当前账号导航，不上传。publish：仅新建公开作品，会发送名称、介绍、页面、后端与链接。两者互不隐含，不要依次执行。更新已有作品请用工坊「我的作品」编辑，不要用新建代替。
- 先让玩家打开目标版本并登录；提示玩家在两分钟内核对工坊弹窗中的账号与用途并自行确认，不代点。命令等待时间留足 150 秒。取消就停止。若未登录、旧版不支持或未收到回执，保留源码，先检查导航或「我的作品」，不要自动重发。旧版可手动在导航栏“+”填写名称、介绍、页面和后端，或在「玩家来信 → 制作并上传工具」导入源码后自行发布。
- 仅退出码 0 且 JSON ok=true 表示对应步骤成功。报告项目路径、测试范围、本地编号或公开作品 id 与 revision。提醒在工坊导航搜索作品名，或刷新「玩家来信 → 我的作品」查看。不要把检查通过说成已安装或已发布。
