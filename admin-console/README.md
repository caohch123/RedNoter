# RedNoter 运营后台

运营后台，端口 3004。登录、用户数据来自原项目（3000），模型配置来自创作服务（3002），后台本身不存任何本地数据。

## 环境要求

- Node.js 22 或更高版本
- 原项目 Web 服务（3000）已启动
- 需要模型配置时，创作服务（3002）也已启动

## 安装

```powershell
cd D:\中级实训\RedNoter-main\admin
npm install
Copy-Item .env.example .env
```

## 配置

`.env` 两个变量，默认值即可本地使用：

```env
ADMIN_UPSTREAM=http://127.0.0.1:3000
CREATION_API_TARGET=http://127.0.0.1:3002
```

管理员账号不在本目录配置，由 `web/.env.local` 决定：

```env
MOCK_ADMIN_USERNAME=admin
MOCK_ADMIN_PASSWORD=Rednoter2026
```

密码需 8 到 64 位并同时包含字母和数字，修改后重启 3000 服务。

## 启动

先启动原项目：

```powershell
cd D:\中级实训\RedNoter-main
npm run dev
```

再启动后台：

```powershell
cd D:\中级实训\RedNoter-main\admin
npm run dev
```

## 访问

浏览器打开 `http://localhost:3004/admin/login`，用 `web/.env.local` 里的管理员账号登录，登录后进入 `http://localhost:3004/admin`。

## 页面说明

- 概览、模型管理、用户管理读取真实接口，有数据。
- 计费管理、日志系统、官网访客统计、管理员新增/停用没有对应后端接口，只显示空状态。
- 模型配置需要创作服务配置 `CREATION_MODEL_CONFIG_KEY`（64 位十六进制主密钥），且当前账号在 `CREATION_MODEL_ADMIN_IDS` 中，否则只能查看不能保存。

## 脚本

```powershell
npm run dev        # 开发模式，端口 3004
npm run build      # 生产构建
npm run start      # 运行构建产物
npm run typecheck  # 类型检查
```
