import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

/**
 * 运营后台。
 * 登录、会话、注册用户列表由 src/app/api 转发给原项目的 3000；
 * 模型配置由 src/app/api/v1/creation/[...path] 原样转发给创作服务（默认 3002）。
 * 两处都只转发、不改路径，前端请求的就是项目里的真实接口。
 */
const nextConfig: NextConfig = {
  devIndicators: false,
  turbopack: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
