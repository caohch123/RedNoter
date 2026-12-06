# RedNoter 运营后台

运营后台，端口 3004。账号和用户数据来自本目录自带的本地用户库（`.data/users.json`），模型配置来自创作服务（3002）；等真实账号体系上线，把用户库这一层换掉即可，页面和接口不用改。

## 环境要求

- Node.js 22 或更高版本
- 需要模型配置时，创作服务（3002）已启动
- 原项目 Web 服务（3000）可选：只有「本地用户库里没有的老账号」才回落到它校验密码

## 安装

```powershell
cd D:\中级实训\RedNoter-main\admin-console
npm install
Copy-Item .env.example .env
```

## 配置

```env
# 原项目 Web 服务地址（老账号兼容用）
ADMIN_UPSTREAM=http://127.0.0.1:3000
# 创作服务地址
CREATION_API_TARGET=http://127.0.0.1:3002
# 第一次运行自动创建的初始管理员
ADMIN_INITIAL_USERNAME=admin
ADMIN_INITIAL_PASSWORD=Rednoter2026
# 后台会话 cookie 的签名密钥，上线务必换成随机值
ADMIN_SESSION_SECRET=please-change-me
```

用户库默认存在 `admin-console/.data/users.json`（已被 git 忽略），要换位置可以用 `ADMIN_DATA_DIR` 指定目录。

## 账号从哪来

- 第一次运行时，用户库是空的，后台会自动写入一个初始管理员：`admin` / `Rednoter2026`（取上面两个环境变量），只写一次；
- 之后所有账号都在「用户管理」「管理员管理」两页里增删改，密码只存 scrypt 散列；
- 最后一个管理员不能被停用、降级或删除，否则没人能进后台；
- 想让初始密码生效，先把 `.data/users.json` 删掉再启动。

## 启动

```powershell
cd D:\中级实训\RedNoter-main\admin-console
npm run dev
```

## 访问

浏览器打开 `http://localhost:3004/admin/login`，用初始管理员 `admin` / `Rednoter2026` 登录。

## 页面说明

- 用户管理：本地用户库的全部账号，可新增、停用/恢复、设为管理员/取消管理员、删除。
- 管理员管理：只看 role 为 admin 的账号，可新增管理员、停用、取消管理员、删除。
- 概览、模型管理读取真实接口；模型配置需要创作服务配置 `CREATION_MODEL_CONFIG_KEY`（64 位十六进制主密钥），且当前账号在 `CREATION_MODEL_ADMIN_IDS` 中，否则只能查看不能保存。
- 计费管理、日志系统、官网访客统计还没有对应后端接口，只显示空状态。

## 换成真实用户库

`src/lib/users-store.ts` 是唯一读写用户库的地方，接口层（`src/app/api/admin/users/route.ts`、`src/app/api/auth/*`）只依赖它导出的几个函数：

```ts
listUsers / findUserById / findUserByUsername / authenticate / createUser / updateUser / deleteUser / touchLogin
```

上线时把这几个函数改成查真实数据库即可；会话签发在 `src/lib/admin-session.ts`。

## 脚本

```powershell
npm run dev        # 开发模式，端口 3004
npm run build      # 生产构建
npm run start      # 运行构建产物
npm run typecheck  # 类型检查
```
