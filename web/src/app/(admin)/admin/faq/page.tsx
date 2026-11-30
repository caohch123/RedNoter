import type { Metadata } from "next";
import { FaqEditor } from "@/components/admin/editors/FaqEditor";

export const metadata: Metadata = { title: "常见问题" };

export default function Page() {
  return <FaqEditor />;
}
