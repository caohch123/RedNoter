import Link from "next/link";
import { StarMark } from "@/components/Logo";

/** 404：地址输错时给一条回后台的路 */
export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
      <div>
        <StarMark className="mx-auto text-brand-500" size={32} />
        <p className="mt-6 text-sm text-ink-400">404</p>
        <h1 className="mt-3 font-serif text-[32px] font-medium text-ink-900 sm:text-[42px]">这颗星还没有被点亮</h1>
        <p className="mt-4 max-w-md text-[15px] leading-7 text-ink-500">
          你要找的页面不存在，可能是地址输错了，或者这个页面还在开发中。
        </p>
        <div className="mt-9 flex justify-center">
          <Link
            className="inline-flex items-center justify-center rounded-lg bg-ink-900 px-4 py-2.5 text-sm font-medium text-paper transition hover:bg-[#2c2b28]"
            href="/admin"
          >
            回到运营后台
          </Link>
        </div>
      </div>
    </div>
  );
}
