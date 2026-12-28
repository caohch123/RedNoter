import Link from "next/link";

/** 404：地址输错时给一条回后台的路 */
export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-g-bg px-6 py-12">
      <div className="w-full max-w-md rounded-lg border border-g-border bg-white p-8">
        <p className="font-mono text-xs font-medium text-g-muted">404</p>
        <h1 className="mt-2 text-xl font-medium text-g-text">找不到该页面</h1>
        <p className="mt-2 text-[13px] leading-5 text-g-secondary">
          你要访问的运营页面不存在，请检查地址是否正确。
        </p>
        <div className="mt-6">
          <Link
            className="inline-flex h-9 items-center justify-center rounded-[4px] bg-g-primary px-4 text-[13px] font-medium text-white transition hover:bg-g-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
            href="/admin"
          >
            回到运营后台
          </Link>
        </div>
      </div>
    </main>
  );
}
