import type { Metadata } from "next";
import { LetterEditor } from "@/components/editors/LetterEditor";

export const metadata: Metadata = { title: "一封信" };

export default function Page() {
  return <LetterEditor />;
}
