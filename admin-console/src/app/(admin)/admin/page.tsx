import type { Metadata } from "next";
import { Overview } from "@/components/pages/Overview";

// 和 layout 同一层的页面用不上模板，这里写完整标题
export const metadata: Metadata = { title: { absolute: "运营工作台 · 摘星运营后台" } };

export default function AdminHomePage() {
  return <Overview />;
}
