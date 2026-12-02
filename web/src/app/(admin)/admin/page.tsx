import type { Metadata } from "next";
import { Dashboard } from "@/components/admin/editors/Dashboard";

// 和 layout 同一层的页面用不上 layout 的标题模板，这里写完整标题
export const metadata: Metadata = { title: { absolute: "概览 · 摘星后台" } };

export default function AdminHomePage() {
  return <Dashboard />;
}
