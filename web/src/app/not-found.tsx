import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/marketing/ui/Logo";
import { btnPrimary, btnSecondary } from "@/components/marketing/ui/styles";

export const metadata: Metadata = { title: "页面不存在" };

/** 404：地址输错或页面还没做时显示，给一条回去的路 */
export default function NotFound() {
  return (
    <div className="officialSite grain flex min-h-screen flex-col bg-paper text-ink-900">
      <header className="px-5 py-4 sm:px-8">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <p className="font-serif text-7xl font-bold tracking-tight text-ink-900 sm:text-8xl">404</p>
        <h1 className="mt-6 font-serif text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          你要找的页面不在这里
        </h1>
        <p className="mt-3 max-w-md text-sm leading-7 text-ink-500">
          你要找的页面不存在，可能是地址输错了，或者这个页面还在整理中。
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link className={`${btnPrimary} px-5 py-3 text-sm`} href="/">
            回到首页
            <ArrowRight size={16} />
          </Link>
          <Link className={`${btnSecondary} px-5 py-3 text-sm`} href="/workspace">
            去工作区
          </Link>
        </div>
      </main>
    </div>
  );
}
