import type { Metadata } from "next";
import { AdminProvider } from "@/components/admin/AdminContext";
import { AdminShell } from "@/components/admin/AdminShell";

export const metadata: Metadata = {
  title: { default: "后台管理", template: "%s · 摘星后台" },
  robots: { index: false, follow: false },
};

/**
 * 后台（/admin/*）：没登录时 proxy.ts 先跳到 /admin/login；
 * 进来后 AdminProvider 再确认是不是管理员，真正的鉴权在后台接口上。
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <AdminProvider>
      <AdminShell>{children}</AdminShell>
    </AdminProvider>
  );
}
