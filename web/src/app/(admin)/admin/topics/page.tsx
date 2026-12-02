import type { Metadata } from "next";
import { TopicsEditor } from "@/components/admin/editors/TopicsEditor";

export const metadata: Metadata = { title: "热门话题" };

export default function Page() {
  return <TopicsEditor />;
}
