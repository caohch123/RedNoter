import type { Metadata } from "next";
import { AdminLogin } from "@/components/AdminLogin";

export const metadata: Metadata = { title: "登录" };

export default function LoginPage() {
  return <AdminLogin />;
}
