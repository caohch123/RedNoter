import type { Metadata, Viewport } from "next";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource/noto-serif-sc/500.css";
import "lxgw-wenkai-lite-webfont/lxgwwenkailite-regular.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "摘星后台", template: "%s · 摘星后台" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#141413",
};

/** 摘星后台：独立的 Next.js 项目，单独的进程和端口（默认 3003），和官网通过接口通信 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
