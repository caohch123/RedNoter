import type { Metadata } from "next";
import { Dashboard } from "@/components/editors/Dashboard";

export const metadata: Metadata = { title: "内容工作台" };

export default function AdminHomePage() {
  return <Dashboard />;
}
