import { AdminProvider } from "@/components/AdminContext";
import { AdminShell } from "@/components/AdminShell";

const siteUrl = (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

/**
 * 后台页面：没登录时 proxy.ts 先跳到 /login；
 * 进来后 AdminProvider 再请求一次 /admin/me 确认登录，真正的鉴权在接口上。
 */
export default function ConsoleLayout({ children }: LayoutProps<"/">) {
  return (
    <AdminProvider siteUrl={siteUrl}>
      <AdminShell>{children}</AdminShell>
    </AdminProvider>
  );
}
