import type { Metadata } from "next";
import { Dashboard } from "@/components/editors/Dashboard";

export const metadata: Metadata = { title: "概览" };

export default function AdminHomePage() {
  return <Dashboard />;
}
