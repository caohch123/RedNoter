# 摘星 · 笔记创作

在 `/workspace/create` 打开摘星创作台。页面按原始演示恢复原创三步、三种仿写来源、五维结构解析、保留项和定稿流程。可用 Pi 改写文字，通过百炼生成封面和视频。

star 成功写回文案后，工作稿可在原链接恢复。创作页也会恢复当前账号在本浏览器最近打开的一份工作稿。确认笔记名后，即使内容为空，笔记也会出现在草稿列表里。停止编辑 750 毫秒后会自动保存工作稿。「保存版本」会替换上一次手动版本，自动保存不会覆盖它。「恢复版本」会在确认后同时还原笔记名和内容。

「按创作 Brief 生成初稿」「填入对话框」和封面星标会先追加可编辑的提示词，点击发送后才提交。欢迎页的「灵感速记」支持回车换行，按 Ctrl / ⌘ + Enter 发送。未发送的文字与附件引用按账号、笔记和对话保存在当前标签页中，刷新可恢复，关闭标签页后清空。已上传到工作区的文件仍会保留。

知识卡片、AI 封面和配图支持 3:4、1:1、16:9。没有明确比例时，助手会在对话里先询问，付费出图还需确认画面方案和积分。列表和稿纸按固定框裁切，放大和下载保留原图比例。

对话可以同时请求文案、配图或视频，例如「写一篇讲清 RAG 的笔记，并生成一张流程配图」。star 会先准备方案，用户确认后才提交百炼，生成成功后可以预览和选用。完整起稿时也可能收到 star 主动提出的素材方案。封面预览右上角的 AI 图标可直接生成封面。

## 本地启动

需要 Node.js 22.19+、npm、PostgreSQL 16+ 和 Redis 7。Docker Compose 提供后两项。本地演示使用数据库账号、确定性生成和本地封面目录。

```powershell
Copy-Item .env.example .env
Copy-Item web/.env.example web/.env.local
Copy-Item admin/.env.example admin/.env.local
Copy-Item admin-console/.env.example admin-console/.env.local
npm ci
npm --prefix web ci
npm --prefix admin ci
npm --prefix admin-console ci
docker compose up -d --wait
npm run db:generate
npm run db:migrate
```

在 `.env` 设置随机的 `PI_RUNNER_TOKEN`，在 `admin/.env.local` 设置自己的 `ADMIN_PASSWORD`，然后从仓库根目录运行 `npm run dev`。这会启动官网、工作台、两个管理后台、API、Pi 和 Worker。

打开[创作工作区](http://localhost:3000/workspace/create)，注册或登录。点击「新建笔记」从空白稿开始。真实的 AI 对话、配图和视频需按下文配置模型及对应密钥。

若使用现有 PostgreSQL 和 Redis，设置 `DATABASE_URL` 和 `REDIS_URL` 后可直接迁移及启动。变更 Web 端口时同步设置 `APP_ORIGIN`。变更 API 端口时在 Web 与工作台后台设置 `CREATION_API_TARGET`。

全新环境先在官网注册，再执行 `node --import tsx tools/bootstrap-operator.ts <账号名>` 初始化首位运营管理员。

官网与工作台后台在同一主机名下共用登录会话。工作台设置提供余额及积分流水。管理员可在工作台后台调账、查看审计、官网访问与生成用量。真实生成成功后扣分，文本、图片与视频分别为 1、3、10 点。官网后台继续独立管理内容。

## 官网与两个后台

| 入口 | 地址 | 单独启动 |
| --- | --- | --- |
| 官网 | [首页](http://localhost:3000/) | `npm run dev:web` |
| 用户工作台 | [创作工作区](http://localhost:3000/workspace/create) | 与官网共用 Web 服务 |
| 官网后台 | [内容管理](http://localhost:3003/login) | `npm run dev:site-admin` |
| 工作台管理后台 | [运营后台](http://localhost:3004/admin/login) | `npm run dev:admin` |

两个后台分别使用独立的账户和数据目录。官网后台的内容刷新密钥需在 `admin/.env.local` 与 `web/.env.local` 中设为同一个值。创作模型管理使用有创作管理权限的工作区账号会话。见 [官网后台说明](admin/README.md) 与 [运营后台说明](admin-console/README.md)。

## 配置 Pi 与百炼

1. 使用运营管理员账号登录 [工作台管理后台的模型管理](http://localhost:3004/admin/models)。在 API、Worker 与 Pi 运行器共用的 `.env` 中配置同一个 256 位加密主密钥，再重启这些服务。运营后台使用其他地址时，在 Web 的 `.env.local` 设置 `OPERATIONS_CONSOLE_ORIGIN`。

   ```powershell
   # 生成一次，填到 CREATION_MODEL_CONFIG_KEY，保存在部署密钥中
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

2. 在模型管理中填写百炼北京业务空间 ID 或接口地址，保存 Pi 文字模型。默认预设为 `qwen-plus`，点击「连通测试」发送一条简短消息。保存成功后，新文字任务使用管理员配置，`MODEL_MODE=demo` 用于没有已保存文字配置时。本地或非百炼文字模型选择「OpenAI 兼容」，并在服务端通过 `CREATION_MODEL_ORIGINS` 允许对应来源。
   文字和视觉模型可填写实际上下文窗口。外部档案默认按 16,384 tokens 估算。输入达到预算时，star 会尝试摘要较旧对话、参考和文本附件，并在这一轮回复中提示。
3. 分别保存封面、文生视频和封面转视频配置。北京预设是 `wan2.7-image`、`wan2.7-t2v` 和 `wan2.7-i2v`。同一业务空间可以复用已经保存的密钥。媒体测试检查连接，真实模型权限用创作页实际提交任务验证。轮换凭据会生成新配置版本，旧的在途任务仍使用旧版本。

## Pi 中栏运行器

创作台中栏由 Pi 原生会话驱动，需要一个独立的运行器进程。它和 API 分开跑，因为 `AgentSession` 要独占会话文件和工具进程。

```powershell
# .env 里加一个共享密钥，API 与运行器都读它
node -p "require('node:crypto').randomBytes(24).toString('hex')"   # 填到 PI_RUNNER_TOKEN
npm run dev:pi                                                     # 127.0.0.1:3013
```

- `PI_RUNNER_PORT`（默认 3013）、`PI_RUNNER_URL`（API 回调地址）；运行器只绑回环，靠 `x-pi-runner-token` 鉴权。
- 工作区与会话文件落在 `PI_ROOT`（默认 `.creation-pi/`）。`PI_AGENT_DIR` 为空时用 Pi 自己的 `~/.pi/agent`，模型与凭据都在那里配置，摘星只服务媒体。
- 没配 `PI_RUNNER_TOKEN` 时运行器会打警告；API 侧对 `/v1/creation/pi/*` 返回 `503 PI_RUNNER_UNAVAILABLE`。

中栏设计见 [Pi 中栏说明](docs/pi-native-middle-column.md)。

## 其他服务

- **小红书浏览器扩展**：在「话题追踪」或「素材库」点击「扩展采集」下载 ZIP 并安装。支持当前笔记与博主主页批量选择，确认后可关联追踪词、保存到素材库和引用到 AI 创作。见 [扩展安装与使用](tools/README.md)。
- 配置 `MEDIA_MODE=oss`、`OSS_BUCKET`、`OSS_REGION`、`OSS_ACCESS_KEY_ID` 和 `OSS_ACCESS_KEY_SECRET`，使用私有桶及限定到 `creation/` 的权限。封面与 MP4 视频持久化存储，读取时签发五分钟地址。开发环境的 `MEDIA_MODE=local` 支持浏览器取片段和视频进度拖动。
- 话题追踪与素材库使用本地 PostgreSQL。工作区支持按关键词追踪、小红书链接和 JSON 入库、素材整理，并从 AI 创作检索和引用资料。见[诊断与联调说明](docs/topics-materials-diagnosis.md)。
- 创作 API 签发并校验 `zx_session`。官网和工作台后台通过各自的同源代理访问账号接口。生产环境使用 HTTPS 时设置 `SESSION_COOKIE_SECURE=true`。
- 用环境密钥配置 `PUBLISH_READ_TOKEN`，发布服务在私网或 HTTPS 下调用 Fastify。发布进度由发布管理自身维护。

## 开发与验收

`npm run typecheck` 检查 API 和 Web 类型，`npm --prefix web run build` 验证 Next.js 构建。启动服务后，`npm run test:integration` 验证草稿、解析、冲突、封面、定稿与权限，`npm run test:pi` 覆盖 Pi 事件日志续接、工作区版本化导入与路径越界。

工作区桌面端回归使用本机 Chrome。启动 API、Web、Pi 和 Worker 后，运行 `node tools/e2e/run-all.mjs` 检查话题、素材、创作和发布。运行 `node tools/e2e/topics-materials-browser.mjs` 可单独复查双主题采集与引用，截图保存在 `.creation-pi/verification/editorial/`。

成稿质量单独一轮：`npm run test:pi-quality`。同一账号下用两组不同数字跑「原创 → 局部改稿 → 应用 → 并发手改 → 定稿」，检查模型实收提示里的事实与人群、正文有没有编造、只改开头时范围外是否逐字未变、旧候选应用时会不会 409 且人工改动保留，报告落在 `.creation-pi/quality/`。

手工验证时，可以用同一账号打开两个标签页同时编辑。保存冲突会保留当前页内容供处理。可在 API 端访问 `/health/live` 检查进程存活，或访问 `/health/ready` 查看 PostgreSQL、Redis、Worker 心跳及任务积压。暂停 Worker 或断开 Redis 后，新的生成请求会返回 `503 GENERATION_UNAVAILABLE`，草稿仍可编辑和保存。依赖恢复后续办已接收任务，重复发送原请求可找回原任务。

生产联调使用独立测试数据库、模型与 OSS 凭据。

接口见 [OpenAPI](docs/openapi.json) 与 [对接示例](docs/integration.md)。
