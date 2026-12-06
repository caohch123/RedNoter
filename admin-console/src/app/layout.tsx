import type { Metadata, Viewport } from "next";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource/noto-serif-sc/500.css";
import "lxgw-wenkai-lite-webfont/lxgwwenkailite-regular.css";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "摘星 · 运营后台",
    template: "%s · 摘星运营后台",
  },
  description: "摘星运营后台：管理模型、计费、日志和官网访客数据。",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#faf9f5",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html className="h-full antialiased" lang="zh-CN">
      <body className="grain flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
