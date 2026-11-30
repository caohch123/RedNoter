import type { Metadata } from "next";
import { UsersManager } from "@/components/admin/editors/UsersManager";

export const metadata: Metadata = { title: "用户管理" };

export default function Page() {
  return <UsersManager />;
}
