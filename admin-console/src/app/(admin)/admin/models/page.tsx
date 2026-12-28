import type { Metadata } from "next";
import { ModelsManager } from "@/components/pages/ModelsManager";

export const metadata: Metadata = { title: "模型管理" };

export default async function ModelsPage({ searchParams }: PageProps<"/admin/models">) {
  const { capability, action } = await searchParams;
  return <ModelsManager target={typeof capability === "string" ? capability : ""} tools={action === "tools"} />;
}
