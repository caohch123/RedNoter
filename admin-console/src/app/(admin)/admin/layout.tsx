import type { Metadata } from "next";
import { ConsoleProvider } from "@/components/ConsoleContext";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: { default: "运营后台", template: "%s · 摘星运营后台" },
  robots: { index: false, follow: false },
};

/**
 * 后台（/admin/*）：没登录时 ConsoleProvider 会跳到 /admin/login，
 * 进来后再确认是不是管理员，真正的鉴权在接口上。
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <ConsoleProvider>
      <Shell>{children}</Shell>
    </ConsoleProvider>
  );
}
