import type { Metadata } from "next";
import { VisitorsView } from "@/components/pages/VisitorsView";

export const metadata: Metadata = { title: "官网访客统计" };

export default function VisitorsPage() {
  return <VisitorsView />;
}
