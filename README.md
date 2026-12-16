# 摘星 · 创作工作区 / StarPick Creation Workspace

[简体中文](#简体中文) · [English](#english)



## 简体中文

### 产品简介

摘星是一个面向小红书创作者的一站式图文与短视频创作工作台，将灵感收集、素材沉淀、AI 协助写稿配图与手机扫码发布串联在同一套工作流中。

### 核心功能

- **AI 创作**：提供「原创」与「参考仿写」两种模式。中栏支持对话式打磨文案，输入框可随时展开并使用常用 Markdown 工具栏与效果预览；右栏可实时编辑标题、正文与标签、切换小红书成稿预览、对比修改前后差异，并生成封面、配图（3:4 / 1:1 / 16:9）与短视频。
- **话题追踪**：支持通过浏览器扩展一键采集，或粘贴小红书分享链接直接入库。笔记支持按自定义分类整理与关键词检索，点击后弹窗左图右文查看详情，可一键收藏为素材或直接用于仿写。
- **素材库**：按文件夹分类沉淀文案片段、图片与视频素材，支持本地上传、标签筛选与搜索，创作过程中可随时引用为参考资料或封面底图。
- **发布管理**：集中查看已完成定稿的作品卡片，支持一键复制标题、全文与标签、查看成稿预览，以及生成手机扫码发布二维码（可随时作废并重新生成）。
- **日常体验**：支持浅色 / 暗夜双主题切换、可折叠侧边栏、`Ctrl / ⌘ + K` 快速搜索跳转、停止编辑后自动保存与手动版本备份恢复。

### 多窗口编辑与重试

- **草稿冲突**　两个窗口分别修改标题和正文时，工作稿会自动合并。双方改动同一字段且内容不同时，系统会暂停保存，等你选择要保留的内容。导入配图会保留文字对比和恢复记录。
- **原样重试**　提问发送失败时，点击「原样重试」会沿用原来的文字、草稿版本、引用和会话。要使用修改后的内容，请重新发送。
- **素材同步**　收藏整篇话题后，拆图失败可以重试，已入库的主素材会保留。如果助手只能读取部分图片，工作区会显示同步提示。

### 快速开始

#### 1. 一键启动（推荐）

安装 Node.js 22.19 或更高版本和 Docker Desktop。在 Windows 中双击项目根目录的 [start.cmd](start.cmd)，或在根目录运行以下命令。

```powershell
npm start
```

首次运行会从示例创建缺少的本地配置，生成随机密钥和官网内容后台密码，启动 PostgreSQL、Redis，安装四个项目的依赖，生成 Prisma 客户端并应用数据库迁移。随后启动官网与工作区、两个后台、API、Worker 和 Pi，检查就绪状态并打印访问地址。

- 官网内容后台的账号和密码保存在 `admin/.env.local` 的 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD`。运营后台管理员的设置方式见下方。
- 再次运行会沿用已有配置，跳过已安装且匹配的依赖。所有服务都在运行时只检查状态。拉取更新后，请先在原窗口按 `Ctrl+C` 停止应用，再运行 `npm start`。
- 脚本仅面向本地开发。若部分端口已占用，会提示冲突并退出。按 `Ctrl+C` 停止应用后，数据库和 Redis 仍在运行，可用 `docker compose stop` 停止。

#### 2. 手动安装与启动（可选）

```powershell
# 复制示例配置文件
Copy-Item .env.example .env
Copy-Item web/.env.example web/.env.local
Copy-Item admin/.env.example admin/.env.local
Copy-Item admin-console/.env.example admin-console/.env.local

# 安装项目依赖
npm ci
npm --prefix web ci
npm --prefix admin ci
npm --prefix admin-console ci

# 启动数据库等基础服务并初始化表结构
docker compose up -d --wait
npm run db:generate
npm run db:migrate
```

启动前建议先完成两项基础配置：

1. 在根目录 `.env` 中填入随机字符串作为 `PI_RUNNER_TOKEN` 与 `CREATION_MODEL_CONFIG_KEY`。
2. 在 `admin/.env.local` 中设置 `ADMIN_PASSWORD` 作为官网内容后台的登录密码。

一切就绪后，在仓库根目录一键启动全部本地服务：

```powershell
npm run dev
```

#### 3. 本地访问入口

| 模块 | 访问地址 | 单独启动命令 |
| --- | --- | --- |
| 官网首页 | http://localhost:3000/ | `npm run dev:web` |
| 创作工作区 | http://localhost:3000/workspace/create | 与官网共用同一服务 |
| 官网内容后台 | http://localhost:3003/login | `npm run dev:site-admin` |
| 运营管理后台 | http://localhost:3004/admin/login | `npm run dev:admin` |

> 新环境先在官网注册一个普通账号，再运行 `node --import tsx tools/bootstrap-operator.ts <账号名>`，即可将该账号设为首位运营管理员。

### 常用配置与扩展

- **AI 对话与出图模型**：使用运营管理员账号登录[运营管理后台](http://localhost:3004/admin/login)，在「模型管理」中填入服务商密钥与模型名称并测试连通，保存后工作区即可使用真实对话、生成图片与短视频。
- **小红书采集浏览器扩展**：在工作区的「话题追踪」或「素材库」页面点击「扩展采集」即可下载扩展安装包，解压后加载到 Chrome 浏览器使用。详情参考[扩展安装与使用](tools/README.md)。
- **手机扫码发布**：在运营管理后台配置好小程序信息与公网转发地址后，在「发布管理」中即可直接为图文或视频定稿生成手机扫码发布二维码。

### 目录结构

```text
├── web/             官网与创作工作台（AI 创作、话题追踪、素材库、发布管理）
├── server/          后端接口、生成队列任务与对话助手运行服务
├── admin/           官网内容管理后台
├── admin-console/   工作台运营管理后台（用户、积分、模型与扫码发布配置）
├── extension/       小红书笔记采集浏览器扩展
├── prisma/          数据库表结构与迁移脚本
├── tools/           本地启动、初始化脚本与自动化测试工具
└── docs/            补充设计文档与接口说明
```

### 常用检查与更多文档

```powershell
# 代码类型检查与网页构建
npm run typecheck
npm --prefix web run build

# 检查工作稿合并与对话重试（无需数据库）
node --import tsx --test tests/creation-state.test.ts

# 运行桌面端工作区全链路验证（需先启动本地服务）
node tools/e2e/run-all.mjs --tier=1
```

更多细节可查阅：
- [创作工作区术语表](GLOSSARY.md)
- [官网内容后台说明](admin/README.md)
- [工作台运营后台说明](admin-console/README.md)
- [浏览器扩展与开发工具说明](tools/README.md)
- [中栏对话助手设计说明](docs/pi-native-middle-column.md)
- [系统对接参考](docs/integration.md)

---

## English

### Overview

StarPick (摘星) is an all-in-one workspace for Xiaohongshu content creators. It brings inspiration gathering, material organization, AI-assisted writing and visual generation, and mobile QR publishing together in one place.

### Key Features

- **AI Creation**: Supports both Original drafting and Reference Rewriting. The middle pane offers conversational drafting with an expandable input box, a clean Markdown toolbar, and instant formatting preview. The right canvas lets you edit titles, body copy, and tags, preview how the note looks on Xiaohongshu, review changes side-by-side, and generate covers, images (3:4 / 1:1 / 16:9), or short videos.
- **Topic Tracking**: Collect reference notes via the Chrome extension or by pasting share links. Organize notes with custom categories, search by keywords, inspect images and copy in a centered two-column modal, and send any note to your Asset Library or straight into rewriting.
- **Asset Library**: Store reusable copy snippets, images, and videos inside folders. Upload local media, filter by folder or tags, search quickly, and pull assets directly into drafts.
- **Publish Management**: Review finalized notes, copy full text and tags in one click, preview layouts, and generate scannable QR codes to hand off notes to your phone for publishing (with one-click QR regeneration).
- **Thoughtful Workspace Experience**: Light and Dark themes, collapsible sidebar, `Ctrl / ⌘ + K` quick search and navigation, automatic draft saving, and manual version snapshots.

### Editing across windows and retrying

- **Draft conflicts** — Changes to different fields, such as a title in one window and body text in another, merge automatically. If the same field changes differently, saving pauses until you choose which version to keep. Importing images preserves text comparisons and recovery history.
- **Retry unchanged** — After a failed send, retrying reuses the original prompt, draft revision, references, and conversation. Send a new message to use your edits.
- **Asset sync** — If saving individual images fails, you can retry without losing the saved post. The workspace reports when the assistant can read only some of the images.

### Quick Start

#### 1. One-command startup (recommended)

Install Node.js 22.19 or later and Docker Desktop. On Windows, double-click [start.cmd](start.cmd) in the repository root, or run the following command from the root.

```powershell
npm start
```

On first launch, the script creates missing local configuration files from the examples, generates random secrets and a site admin password, starts PostgreSQL and Redis, installs dependencies for all four projects, generates the Prisma client, and applies database migrations. It starts the site and workspace, both admin apps, the API, Worker and Pi, then checks readiness and prints the local URLs.

- Find the site admin credentials in `admin/.env.local` under `ADMIN_USERNAME` and `ADMIN_PASSWORD`. See below for the separate operations administrator setup.
- Subsequent launches reuse existing settings and matching dependencies. If all services are running, the script only checks their status. After pulling updates, stop the apps with `Ctrl+C` in the original terminal and run `npm start` again.
- This launcher is for local development. If only some ports are occupied, it reports the conflict and exits. After `Ctrl+C`, run `docker compose stop` to stop PostgreSQL and Redis as well.

#### 2. Manual installation and startup (optional)

```powershell
# Copy sample environment files
Copy-Item .env.example .env
Copy-Item web/.env.example web/.env.local
Copy-Item admin/.env.example admin/.env.local
Copy-Item admin-console/.env.example admin-console/.env.local

# Install dependencies
npm ci
npm --prefix web ci
npm --prefix admin ci
npm --prefix admin-console ci

# Start local backing services and prepare the database
docker compose up -d --wait
npm run db:generate
npm run db:migrate
```

Before launching, make sure two basics are filled in:

1. Set random values for `PI_RUNNER_TOKEN` and `CREATION_MODEL_CONFIG_KEY` in the root `.env` file.
2. Set `ADMIN_PASSWORD` in `admin/.env.local` for signing into the site content admin.

Then start all services together from the repository root:

```powershell
npm run dev
```

#### 3. Local URLs

| App | URL | Standalone Command |
| --- | --- | --- |
| Public Website | http://localhost:3000/ | `npm run dev:web` |
| Creation Workspace | http://localhost:3000/workspace/create | Shared with website service |
| Site Content Admin | http://localhost:3003/login | `npm run dev:site-admin` |
| Operations Console | http://localhost:3004/admin/login | `npm run dev:admin` |

> On a fresh setup, register a normal user on the website first, then run `node --import tsx tools/bootstrap-operator.ts <username>` to promote that account to the first operations administrator.

### Configuration & Extensions

- **AI Text & Media Providers**: Sign in to the [Operations Console](http://localhost:3004/admin/login) as an administrator, enter your model provider credentials in Model Settings, verify connectivity, and save to enable live AI writing, image creation, and video generation.
- **Browser Collector Extension**: Click the extension button in **Topic Tracking** or **Asset Library** to download the ZIP package, unzip it, and load it into Chrome. See [Tools & Extension Guide](tools/README.md).
- **Mobile QR Publishing**: Once mini-program credentials and your public relay address are saved in the Operations Console, finalized image or video notes in **Publish Management** can generate scannable QR codes for mobile handoff.

### Project Structure

```text
├── web/             Public website and creator workspace
├── server/          Backend service, background job worker, and assistant runner
├── admin/           Website content management portal
├── admin-console/   Operations console (users, credits, models, and mobile publishing)
├── extension/       Chrome extension for collecting Xiaohongshu notes
├── prisma/          Database schema and migrations
├── tools/           Dev runner, bootstrap scripts, and end-to-end checks
└── docs/            Design notes and integration references
```

### Verification & Further Reading

```powershell
# Type checks and production web build
npm run typecheck
npm --prefix web run build

# Check draft merging and prompt retries without a database
node --import tsx --test tests/creation-state.test.ts

# Run desktop workspace end-to-end checks (with local servers running)
node tools/e2e/run-all.mjs --tier=1
```

Additional guides in this repository:
- [Workspace glossary (Chinese)](GLOSSARY.md)
- [Site Admin Guide](admin/README.md)
- [Operations Console Guide](admin-console/README.md)
- [Tools & Extension Guide](tools/README.md)
- [Assistant Middle-Column Notes](docs/pi-native-middle-column.md)
- [Integration Reference](docs/integration.md)
