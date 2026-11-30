# 摘星 · Web 前端

Next.js（App Router）+ TypeScript + Tailwind CSS。包含官网首页、登录 / 注册、工作区外壳，以及维护官网内容的后台管理（/admin）。

## 启动

需要 Node.js 20.9 或更高版本（Next.js 16 的要求）。

```bash
npm install
npm run dev
```

打开 http://localhost:3000 。

## 目录结构

```
src/
├─ app/
│  ├─ (marketing)/page.tsx        官网首页 /
│  ├─ (auth)/login、register      登录 /login、注册 /register
│  ├─ (workspace)/workspace/      工作区 /workspace/*（需登录）
│  │   └─ create | topics | assets | publish   四个模块的占位页
│  ├─ (admin)/admin/              后台 /admin/*（管理员）：概览、用户管理和官网各板块
│  ├─ (admin-auth)/admin/login    后台登录 /admin/login
│  └─ api/                        mock 接口（接上后端后可删）：auth、admin、site、uploads
├─ components/
│  ├─ marketing/  auth/  workspace/  admin/  ui/
├─ lib/
│  ├─ api/        请求封装与接口类型（前后端契约）
│  ├─ site/       官网内容：数据结构、默认内容、校验规则、首页读取与缓存刷新
│  ├─ mock/       本地 mock 用户库和官网内容库
│  ├─ workspace/modules.ts        工作区模块注册表
│  └─ validation.ts               用户名 / 密码校验规则
└─ proxy.ts       官网、工作区和后台的跳转边界（未登录 → 登录页）
```

## 官网的图片和字体

- **示例图片**在 `public/showcase/`，来自 Unsplash 免费图库（可商用、无需署名），作者清单见 `public/showcase/CREDITS.md`。首屏照片墙、作品展示等内容在后台维护，后台没保存过时用 `src/lib/site/defaults.ts` 的默认内容（示例笔记在 `src/lib/marketing/showcase.ts`）。示例的标题、正文、昵称都是团队编写的，页面上标明了「示例作品」。换成真实作品前要先拿到作者授权，不要直接搬运小红书上别人的笔记。
- **字体**都跟随网站一起部署，不依赖谷歌，浏览器只下载页面上用到的字：
  - 标题 `font-serif`：中文思源宋体（`@fontsource/noto-serif-sc`，OFL），西文和数字 Newsreader（`@fontsource-variable/newsreader`，OFL）；
  - 点缀 `font-hand`：霞鹜文楷（`lxgw-wenkai-lite-webfont`，OFL），只用在「团队在跟你说话」的短句和那封信上。
- **首屏照片墙**在 `src/components/marketing/HeroWall.tsx`：七列照片斜着缓慢滚动，点任意一张会弹出「摘下这颗星」。
- **光影**：全站假设只有一个光源——右上方窗户照进来的暖光。
  - 树影贴图在 `public/textures/`，是程序绘制的原创素材（不涉及版权），组件是 `src/components/ui/LeafShadow.tsx`；
  - 阴影统一用 `shadow-card` / `shadow-float`（偏暖、略向左下），标题墨色用 `ink-print`。照片保持原本的鲜亮，不再统一调色。
- **写给你的一封信**的正文和落款在后台「一封信」里改，团队可以换成自己的话。

## 后台管理

地址是 `/admin`，没登录会先跳到 `/admin/login`。后台和官网用同一套账号，只有 `role` 为 `admin` 的账号能进。

| 菜单 | 管什么 |
| --- | --- |
| 概览 | 注册用户数、今日登录、官网各板块的现状 |
| 用户管理 | 查看注册用户，停用 / 恢复 / 删除账号（管理员账号受保护） |
| 首屏照片墙 | 首页第一屏滚动的照片，相当于轮播图 |
| 热门话题 | 首屏下方滚动的两行话题 |
| 作品展示 | 「用摘星写出来的笔记」瀑布流，筛选按钮按类目自动生成 |
| 一封信 | 「写给你的一封信」的正文和落款 |
| 常见问题 | 首页底部的问答 |

- **保存即生效**：每个板块整块保存，保存后官网首页立即更新。列表按住左侧手柄拖动排序；每个板块都能「恢复默认」。
- **图片**：在浏览器里先压缩到最长边 1600px 再上传，支持 JPG、PNG、WebP、GIF。
- **缓存**：首页是静态页，内容由 `src/lib/site/content.ts` 的 `getSiteContent()` 读取并缓存（`cacheTag("site-content")`）。后台保存成功后调用 Server Action `refreshSiteContent()`，用 `updateTag` 让缓存立即过期；就算没收到通知，缓存最多一分钟后也会自动刷新。

### 本地 mock 的管理员账号

在 `web/.env.local` 里设置（这个文件不会提交）：

```
MOCK_ADMIN_USERNAME=admin
MOCK_ADMIN_PASSWORD=你自己定的密码
```

密码要符合注册规则（8–64 位，同时包含字母和数字）。重启后用这个账号登录 `/admin/login`，第一次登录时会自动创建管理员。后台保存的内容在 `web/.mock/site-content.json`，上传的图片在 `web/.mock/uploads/`，都已加入 .gitignore。

接上真实后端后，管理员由后端创建（例如种子脚本），这两个变量就不用了。

## 接入工作区模块

1. 把 `src/app/(workspace)/workspace/<模块>/page.tsx` 里的占位页换成真实页面；
2. 在 `src/lib/workspace/modules.ts` 把对应模块的 `ready` 改为 `true`。

导航、登录校验和用户菜单由 `workspace/layout.tsx` 统一提供，模块里不用再处理。

### 从静态原型搬页面时要注意

- **容器自己写**：外壳不限制内容宽度，模块页面自己包一层 `<main className="mx-auto w-full max-w-[1240px] px-5 ...">`（AI 创作原型用的是 1480px）。
- **不要搬 `<header>` 和 `<script>`**：顶部导航已由外壳提供；原型里的 `onclick="..."` 要改成 React 的状态和事件。
- **图标**：原型用的 `<iconify-icon>` 这里没有，换成 `lucide-react` 里的图标组件。
- **Tailwind 是 v4**：没有 `tailwind.config.js`，颜色等主题变量在 `src/app/globals.css` 的 `@theme` 里。原型用到的 `brand-*`、`shadow-soft`、`grid-bg`、`no-scrollbar`、`typing-dot` 都已定义，取值和原型完全一致。
- **配色**：工作区外壳是浅色（`bg-slate-50` 背景、白色顶栏），和原型的模块页一致，原型里的类名可以直接用。官网和登录页另用一套暖白色（`paper`、`sand-*`、`ink-*`），模块页面不需要用到。
- **当前用户**：客户端组件里用 `useCurrentUser()`（`src/components/workspace/CurrentUser.tsx`），不要再单独请求 `/auth/me`。
- **请求接口**：统一用 `src/lib/api/client.ts` 的 `request()`，路径不带 `/api` 前缀；传 `FormData` 可以上传文件。每个模块在 `src/lib/api/` 下建自己的文件（参考 `auth.ts`）。
- **Next.js 是 16**：开启了 Cache Components，服务端组件里读取 cookie、`searchParams` 等请求数据时必须包在 `<Suspense>` 里，否则构建报错。写代码前先看 `AGENTS.md` 的提示。

## 登录接口契约

前端只请求同源的 `/api/*`，会话用 httpOnly cookie（`zx_session`）保存。类型定义见 `src/lib/api/types.ts`。

| 方法 | 路径 | 请求体 | 成功 | 失败 |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | `{ username, password }` | 201 `{ user }` + Set-Cookie | 400 `VALIDATION_ERROR` / 409 `USERNAME_TAKEN` |
| POST | `/auth/login` | `{ username, password }` | 200 `{ user }` + Set-Cookie | 401 `INVALID_CREDENTIALS` |
| GET | `/auth/me` | — | 200 `{ user }` | 401 `UNAUTHORIZED` |
| POST | `/auth/logout` | — | 204，清除 cookie | — |

- `user`：`{ id: string, username: string, createdAt: string, role: "user" | "admin" }`
- 被停用的账号登录时返回 403 `ACCOUNT_DISABLED`，`/auth/me` 返回 401
- 失败响应统一为 `{ code: string, message: string }`
- 用户名 3–20 位（中文、字母、数字、下划线）；密码 8–64 位，需同时包含字母和数字

## 后台与官网内容接口契约

需要管理员的接口：没登录返回 401 `UNAUTHORIZED`，不是管理员返回 403 `FORBIDDEN`。内容的结构见 `src/lib/site/types.ts`，长度和格式限制见 `src/lib/site/validate.ts`。

| 方法 | 路径 | 请求体 | 成功 | 说明 |
| --- | --- | --- | --- | --- |
| GET | `/site/content` | — | 200 `SiteContent` | 公开，官网首页和后台都读这个 |
| PUT | `/admin/site/:section` | 该板块的完整内容 | 200 `{ [section]: 内容 }` | section 为 `wall`、`showcase`、`topics`、`faqs`、`letter`；校验失败 400 `VALIDATION_ERROR` |
| POST | `/admin/uploads` | multipart，字段 `file` | 201 `{ url, size }` | 图片 jpg/png/webp/gif，最大 8MB；太大 413，格式不对 415 |
| GET | `/uploads/:name` | — | 图片内容 | 公开，文件名随机、内容不变，可以长期缓存 |
| GET | `/admin/users` | — | 200 `{ users: AdminUser[] }` | 按注册时间倒序 |
| PATCH | `/admin/users/:id` | `{ status: "active" \| "disabled" }` | 200 `{ user: AdminUser }` | 停用后该用户的会话立即失效；管理员账号返回 403 |
| DELETE | `/admin/users/:id` | — | 204 | 管理员账号返回 403，不存在返回 404 |

- `AdminUser`：`user` 加上 `status: "active" | "disabled"` 和 `lastLoginAt: string | null`
- 上传接口返回的 `url` 统一是 `/api/uploads/<文件名>` 这样的站内地址，官网和后台直接用；后端实现时对应 `GET /uploads/:name`
- 图片只接受内置示例图（`/showcase/*`）或上传接口返回的地址，防止被填进外部链接或脚本地址

## 切换到真实后端

复制 `.env.example` 为 `.env.local`，设置：

```
API_PROXY_TARGET=http://localhost:3001
```

之后 `/api/auth/login` 会被转发到 `http://localhost:3001/auth/login`（后台的 `/api/admin/*`、`/api/site/*`、`/api/uploads/*` 同理），mock 接口不再生效，前端代码无需改动。官网首页在服务端直接请求 `API_PROXY_TARGET` 的 `/site/content`，后端暂时连不上时显示默认内容。

未配置时使用 mock：用户保存在 `web/.mock/users.json`，官网内容和上传文件见上面「后台管理」，都已加入 .gitignore。删除 `users.json` 即可清空账号。
