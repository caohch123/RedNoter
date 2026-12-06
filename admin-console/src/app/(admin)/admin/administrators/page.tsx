import type { Metadata } from "next";
import { AdministratorsManager } from "@/components/pages/AdministratorsManager";

export const metadata: Metadata = { title: "管理员管理" };

export default function AdministratorsPage() {
  return <AdministratorsManager />;
}
