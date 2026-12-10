# 摘星 · 后台管理

维护官网首页内容的后台。它是独立的 Next.js 项目，用单独的进程和端口（默认 **3003**），和官网（`web/`，3000）只通过接口通信：

- 官网访问量再大、甚至崩了，后台照样能登录、保存；
- 后台挂了，官网照常打开，显示最近一次读到的内容。

## 启动

需要 Node.js 22.19 或更高版本。

```bash
cd admin
npm ci
cp .env.example .env.local   # 然后填上 ADMIN_PASSWORD
npm run dev                  # http://localhost:3003
```

也可以在仓库根目录运行 `npm run dev:site-admin`。根目录的 `npm run dev` 会一起启动官网后台。生产环境用 `npm run build` 加 `npm run start`，端口同样是 3003。

## 管理员账号

后台的账号和官网的用户账号完全分开，写在 `admin/.env.local`（这个文件不会提交）：

| 变量 | 说明 |
| --- | --- |
| `ADMIN_USERNAME` | 用户名，默认 `admin` |
| `ADMIN_PASSWORD` | 密码，必填；没填时登录页会提示怎么设置 |
| `ADMIN_SESSION_SECRET` | 登录会话的签名密钥，部署时换成一串随机字符 |

每个人在自己电脑上设自己的密码就行，不用互相发。改了密码以后，之前的登录会话会自动失效。

## 能管什么

| 菜单 | 对应官网 |
| --- | --- |
| 概览 | 官网各板块的内容数量 |
| 首屏照片墙 | 第一屏缓缓滚动的照片，相当于轮播图 |
| 热门话题 | 首屏下方两行滚动的话题 |
| 产品展示 | 「工作台一览」里的产品截图；还没有截图时，官网不显示这一块 |
| 作品展示 | 「用摘星写出来的笔记」瀑布流 |
| 一封信 | 「写给你的一封信」的正文和落款 |
| 常见问题 | 首页底部的问答 |

每个板块都是整块保存，可以新增、编辑、删除、拖动排序和恢复默认。图片在浏览器里压缩后再上传：照片的最长边压到 1600 像素，产品截图压到 2400 像素。

## 和官网怎么通信

| 方向 | 做什么 |
| --- | --- |
| 官网 → 后台 | 官网服务端读取 `GET /api/site/content`，缓存一分钟 |
| 后台 → 官网 | 保存后调用官网的 `POST /internal/revalidate`，官网缓存立即过期。官网连不上时保存照样成功，官网一分钟内会自己刷新 |
| 浏览器 → 官网 → 后台 | 上传的图片地址是 `/api/uploads/<文件名>`：官网第一次从后台取，之后用自己存的副本，后台挂了图片也照常显示 |
| 浏览器 → 后台 → 官网 | 后台列表里的内置示例图（`/showcase/*`）从官网取 |

相关的环境变量：

| 变量 | 在哪 | 说明 |
| --- | --- | --- |
| `SITE_URL` | `admin/.env.local` | 官网地址，默认 `http://localhost:3000` |
| `SITE_REVALIDATE_SECRET` | 两边都要设，且一样 | 通知官网刷新时用的密钥；本地两边都不填时用同一个默认值，部署时一定要设 |
| `ADMIN_API_URL` | `web/.env.local` | 官网读内容的地址，默认 `http://127.0.0.1:3003/api` |

## 数据在哪

现在用的是本地 mock 数据：内容存在 `admin/.data/site-content.json`，上传的图片存在 `admin/.data/uploads/`，都已加入 .gitignore。

内容结构、默认内容和校验规则跟官网共用 `web/src/lib/site/`（`types.ts`、`defaults.ts`、`validate.ts`），通过 tsconfig 里的 `@site/*` 引用，不复制。所以 `next.config.ts` 把 Turbopack 的根目录设成了仓库根。这几个文件里不要引入任何 npm 包。

## 接口契约（接真实后端时按这个实现）

| 方法 | 路径 | 请求体 | 成功 | 失败 |
| --- | --- | --- | --- | --- |
| POST | `/admin/login` | `{ username, password }` | 200 `{ admin: { username } }` + Set-Cookie `zx_admin` | 401 `INVALID_CREDENTIALS` |
| GET | `/admin/me` | — | 200 `{ admin: { username } }` | 401 `UNAUTHORIZED` |
| POST | `/admin/logout` | — | 204，清除 cookie | — |
| GET | `/site/content` | — | 200 `SiteContent`（公开） | — |
| PUT | `/admin/site/:section` | 该板块的完整内容 | 200 `{ value, siteRefreshed }` | 400 `VALIDATION_ERROR` / 401 / 404 |
| POST | `/admin/uploads` | multipart，字段 `file` | 201 `{ url, size }` | 401 / 413 `PAYLOAD_TOO_LARGE` / 415 `UNSUPPORTED_MEDIA` |
| GET | `/uploads/:name` | — | 图片内容（公开） | 404 |

- `section` 可以是 `wall`、`topics`、`products`、`showcase`、`letter`、`faqs`。
- 上传只收 jpg、png、webp、gif，最大 8MB。判断格式看文件头，不看扩展名。
- 失败响应统一为 `{ code, message }`。

接上真实后端以后：

1. 在 `admin/.env.local` 设 `API_PROXY_TARGET`，后台的 `/api/*` 会转发给后端，mock 接口不再生效；
2. 把官网的 `ADMIN_API_URL` 改成后端地址。

## 目录结构

```
src/
├─ app/
│  ├─ (console)/          后台页面：概览、照片墙、话题、产品展示、作品、一封信、常见问题
│  ├─ login/              登录页
│  └─ api/                mock 接口：admin/login|logout|me|site|uploads、site/content、uploads/[name]
├─ components/            后台外壳、列表编辑、拖动排序、图片上传、各板块编辑页
├─ lib/
│  ├─ api.ts              前端请求封装
│  ├─ auth.ts             管理员登录和会话
│  ├─ store.ts            mock 内容库和图片上传
│  └─ notify-site.ts      保存后通知官网刷新
└─ proxy.ts               没登录时把后台页面跳到 /login
```
