# 摘星运营后台

本地运营后台监听 `3004`。运行 `npm ci`，复制 `.env.example` 为 `.env.local` 后执行 `npm run dev`。访问 [运营后台](http://localhost:3004/admin/login)。

- 账号、会话、积分、审计与模型配置均统一由 Fastify 创作 API（PostgreSQL）提供服务，后台通过 `CREATION_API_TARGET`（默认 `http://127.0.0.1:3002`）同源代理转发请求。
- 初始运营管理员可通过根目录的 `node --import tsx tools/bootstrap-operator.ts <账号名>` 初始化。
- 运营后台支持账号管理、积分调账、审计日志、官网访客统计与创作模型配置。

使用 `npm run typecheck` 与 `npm run build` 验证项目。
