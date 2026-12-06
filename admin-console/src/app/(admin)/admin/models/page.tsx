import type { Metadata } from "next";
import { ModelsManager } from "@/components/pages/ModelsManager";

export const metadata: Metadata = { title: "模型管理" };

export default function ModelsPage() {
  return <ModelsManager />;
}
