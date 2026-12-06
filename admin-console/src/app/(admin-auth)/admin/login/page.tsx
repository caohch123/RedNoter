import type { Metadata } from "next";
import { LoginView } from "@/components/LoginView";

export const metadata: Metadata = { title: "后台登录", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return <LoginView />;
}
