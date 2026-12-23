"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, FileText, Hash, Images, LayoutDashboard, LayoutGrid, Menu, Power, ShieldCheck, Users, X } from "lucide-react";
import { StarMark } from "./Logo";
import { useConsole } from "./ConsoleContext";

type Icon = ComponentType<{ size?: number; className?: string }>;
type NavItem = { href: string; label: string; icon: Icon };

/** 左侧导航：顺序和结算面板一致，概览在最上面 */
export const NAV: NavItem[] = [
  { href: "/admin", label: "概览仪表盘", icon: LayoutDashboard },
  { href: "/admin/models", label: "模型管理", icon: LayoutGrid },
  { href: "/admin/users", label: "用户管理", icon: Users },
  { href: "/admin/administrators", label: "管理员管理", icon: ShieldCheck },
  { href: "/admin/billing", label: "计费管理", icon: FileText },
  { href: "/admin/logs", label: "日志系统", icon: Hash },
  { href: "/admin/visitors", label: "官网访客统计", icon: Images },
];

export const ADMIN_VERSION = "v0.1.0";

/** 官网地址，未配置时不显示入口 */
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

const isActive = (href: string, pathname: string) =>
  href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition ${
        active ? "bg-white/[0.08] text-white" : "text-paper/60 hover:bg-white/[0.04] hover:text-paper"
      }`}
      href={item.href}
      onClick={onNavigate}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-brand-400" />}
      <Icon className="shrink-0" size={18} />
      {item.label}
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col bg-ink-900 text-paper">
      <Link className="flex h-16 shrink-0 items-center gap-2.5 px-6" href="/admin" onClick={onNavigate}>
        <StarMark className="text-brand-400" size={22} />
        <span className="text-lg font-semibold tracking-[0.06em]">摘星</span>
        <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] tracking-[0.1em] text-paper/70">运营后台</span>
      </Link>

      <nav aria-label="后台导航" className="no-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV.map((item) => (
          <NavLink key={item.href} active={isActive(item.href, pathname)} item={item} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="border-t border-white/10 px-6 py-4 text-xs text-paper/45">
        {SITE_URL && (
          <a
            className="mb-2 inline-flex items-center gap-1 text-paper/70 transition hover:text-white"
            href={SITE_URL}
            rel="noreferrer"
            target="_blank"
          >
            查看官网
            <ArrowUpRight size={13} />
          </a>
        )}
        <p>摘星运营后台 {ADMIN_VERSION}</p>
      </div>
    </div>
  );
}

/**
 * 后台外壳：左侧深色导航（手机上收进抽屉）、顶部当前账号和退出、底部说明。
 */
export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useConsole();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setDrawer(false);
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [drawer]);

  const current = NAV.find((item) => isActive(item.href, pathname))?.label ?? "运营后台";

  return (
    <div className="min-h-screen bg-paper lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* 手机和平板：左侧抽屉 */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="关闭导航"
            className="absolute inset-0 animate-fade-in bg-ink-900/40"
            onClick={() => setDrawer(false)}
            type="button"
          />
          <div className="absolute inset-y-0 left-0 w-[min(80vw,280px)] animate-fade-in shadow-2xl">
            <Sidebar onNavigate={() => setDrawer(false)} />
            <button
              aria-label="关闭导航"
              className="absolute right-3 top-4 grid h-8 w-8 place-items-center rounded-lg text-paper/70 hover:bg-white/10"
              onClick={() => setDrawer(false)}
              type="button"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink-900/10 bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
        <button
          aria-label="打开导航"
          className="grid h-9 w-9 place-items-center rounded-lg text-ink-700 hover:bg-ink-900/[0.05] lg:hidden"
          onClick={() => setDrawer(true)}
          type="button"
        >
          <Menu size={20} />
        </button>
        <p className="min-w-0 truncate text-sm text-ink-500">
          <span className="font-medium text-ink-900 lg:hidden">{current}</span>
          <span className="hidden lg:inline">
            欢迎回来，<span className="font-medium text-ink-900">{user.username}</span>
          </span>
        </p>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="hidden items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-700 sm:flex">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">
              {user.username.slice(0, 1).toUpperCase()}
            </span>
            {user.username}
            <span className="rounded bg-sand-100 px-1.5 py-0.5 text-[11px] text-ink-500">管理员</span>
          </span>
          <button
            aria-label="退出登录"
            className="grid h-9 w-9 place-items-center rounded-lg text-rose-500 transition hover:bg-rose-50 hover:text-rose-600"
            onClick={logout}
            title="退出登录"
            type="button"
          >
            <Power size={18} />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>

      <footer className="mx-auto flex max-w-[1200px] flex-col gap-1 px-4 pb-8 pt-2 text-xs text-ink-400 sm:flex-row sm:justify-between sm:px-6 lg:px-8">
        <span>技术支持：摘星小组</span>
        <span>© 2026 摘星 · 仅供内部运营使用</span>
      </footer>
    </div>
  );
}
