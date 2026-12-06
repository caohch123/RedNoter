import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

// 官网地址：内置示例图（/showcase/*）从这里取，保存内容后也通知这里刷新
const siteUrl = (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
// 接上真实后端后（例如 API_PROXY_TARGET=http://localhost:3001），/api/* 转发给后端，src/app/api 下的 mock 接口不再生效
const apiProxyTarget = process.env.API_PROXY_TARGET?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  devIndicators: false,
  turbopack: {
    // 根目录设到仓库根：后台和官网共用 web/src/lib/site 里的内容结构、默认内容和校验规则
    root: fileURLToPath(new URL("..", import.meta.url)),
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return {
      beforeFiles: [
        // 官网自带的示例图在官网项目的 public/showcase/ 里，后台列表的缩略图从官网取
        { source: "/showcase/:path*", destination: `${siteUrl}/showcase/:path*` },
        ...(apiProxyTarget ? [{ source: "/api/:path*", destination: `${apiProxyTarget}/:path*` }] : []),
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
