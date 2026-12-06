import type { Metadata } from "next";
import { BillingManager } from "@/components/pages/BillingManager";

export const metadata: Metadata = { title: "计费管理" };

export default function BillingPage() {
  return <BillingManager />;
}
