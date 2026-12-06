import type { Metadata } from "next";
import { LogsManager } from "@/components/pages/LogsManager";

export const metadata: Metadata = { title: "日志系统" };

export default function LogsPage() {
  return <LogsManager />;
}
