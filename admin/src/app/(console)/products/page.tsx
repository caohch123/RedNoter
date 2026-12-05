import type { Metadata } from "next";
import { ProductsEditor } from "@/components/editors/ProductsEditor";

export const metadata: Metadata = { title: "产品展示" };

export default function Page() {
  return <ProductsEditor />;
}
