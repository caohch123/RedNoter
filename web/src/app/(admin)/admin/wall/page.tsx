import type { Metadata } from "next";
import { WallEditor } from "@/components/admin/editors/WallEditor";

export const metadata: Metadata = { title: "首屏照片墙" };

export default function Page() {
  return <WallEditor />;
}
