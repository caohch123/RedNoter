import type { Metadata } from "next";
import { MobilePublishConfigManager } from "@/components/pages/MobilePublishConfigManager";

export const metadata: Metadata = { title: "扫码发布配置" };

export default function MobilePublishConfigPage() {
  return <MobilePublishConfigManager />;
}
