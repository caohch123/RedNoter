import type { Metadata } from "next";
import { ShowcaseEditor } from "@/components/admin/editors/ShowcaseEditor";

export const metadata: Metadata = { title: "作品展示" };

export default function Page() {
  return <ShowcaseEditor />;
}
