import type { Metadata } from "next";
import { AdminLogin } from "@/components/admin/AdminLogin";

export const metadata: Metadata = { title: "后台登录", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return <AdminLogin />;
}
