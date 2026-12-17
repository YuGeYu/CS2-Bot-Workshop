# CS2人机工坊账号与评论 Worker

Cloudflare Worker `rain-alley-auth` 通过 D1 数据库 `rain-alley-accounts` 提供账号注册/登录、会话验证、注销和功能评论。桌面端主进程通过 HTTPS 调用 Worker，令牌不暴露给网页渲染层。

桌面端固定使用 `https://auth.600318.xyz`。`cloudflare.config.ts` 中声明了 Worker 自定义域名，由部署流程自动绑定域名并配置 HTTPS；同时保留 workers.dev 与 Preview 地址用于诊断。不要把 `workers.dev` 地址重新写回桌面端配置：某些网络会把该域名解析到错误地址，导致 HTTPS 连接超时。

## 接口

- `GET /health`
- `POST /api/register`：`{ "username": "...", "password": "..." }`
- `POST /api/login`：同上
- `GET /api/session`：`Authorization: Bearer <opaque token>`
- `POST /api/logout`：同上
- `GET /api/modules/:featureId/comments`
- `POST /api/modules/:featureId/comments`：`{ "body": "..." }`，需登录

注册账号数按 Cloudflare 提供的来源 IP 作累计限制：每个来源最多成功创建 5 个账号。D1 以 SHA-256 摘要和成功创建时间累计注册次数，账号删除后仍占用名额，改名不增加次数。当前账号另保存注册 IP，只有工坊主理人可以在后台查看账号 IP 和按 IP 汇总的账号。原始 IP 是个人信息，应仅用于账号安全管理。迁移前的账号没有来源记录，无法回填、识别历史超额账号或按 IP 清理。

IP 不是设备身份：同一公网 IP 下的不同玩家共用额度；更换公网 IP 可能绕过限制。此策略只限制在线账号注册，不影响离线使用。

密码使用 PBKDF2-HMAC-SHA-256、每用户随机 salt 与 100,000 次迭代；该值符合 Cloudflare Workers Web Crypto 的上限，服务端只存储摘要。会话是 32 字节随机不透明令牌，D1 中只保存 SHA-256 摘要，默认有效期 30 天。账号、登录、评论和请求字段有长度校验及频率限制。评论以纯文本保存。

账号恢复方式：一键注册时桌面端把用户可见的账号和明文密码写入一张本机 PNG；云端不保存明文密码。忘记图片时目前没有邮箱找回流程。
## 本地验证与部署

```powershell
npm install
node --test src/security.test.mjs
cf d1 migrations list rain-alley-accounts
cf d1 migrations apply rain-alley-accounts
cf deploy --dry-run
cf deploy
```

CLI 通过 `cf` 登录，项目不使用 Wrangler。不要把 API token、生成账号、用户密码或 Worker 会话令牌写进仓库或日志。

## 客户端更名

先应用 0010_release_product.sql，再发布 Worker。原版使用 /api/updates/latest，工坊使用 /api/updates/latest?product=cs2-bot-workshop。两端共用版本序列，安装包按产品分别返回。首次更名需退出旧程序，手动安装工坊。
