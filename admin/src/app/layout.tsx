import type { Metadata, Viewport } from "next";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource/noto-serif-sc/500.css";
import "lxgw-wenkai-lite-webfont/lxgwwenkailite-regular.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "摘星内容后台", template: "%s · 摘星内容后台" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

/** 摘星官网内容管理后台：独立固定企业级视觉体系 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full bg-g-bg font-sans text-g-text">{children}</body>
    </html>
  );
}
