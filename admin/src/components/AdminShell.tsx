"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AppWindow,
  ArrowUpRight,
  ChevronDown,
  CircleQuestionMark,
  FileText,
  Hash,
  Images,
  LayoutDashboard,
  LayoutGrid,
  Mail,
  Menu,
  Power,
  X,
} from "lucide-react";
import { StarMark } from "@/components/StarMark";
import { useAdmin } from "./AdminContext";

type Icon = ComponentType<{ size?: number; className?: string }>;
type NavItem = { href: string; label: string; icon: Icon };

const TOP: NavItem[] = [{ href: "/", label: "概览", icon: LayoutDashboard }];

/** 「内容管理」下面的板块，顺序和官网首页从上到下一致 */
export const CONTENT_NAV: (NavItem & { desc: string })[] = [
  { href: "/wall", label: "首屏照片墙", icon: Images, desc: "首页第一屏滚动的照片，相当于轮播图" },
  { href: "/topics", label: "热门话题", icon: Hash, desc: "首屏下方滚动的两行话题" },
  { href: "/products", label: "产品展示", icon: AppWindow, desc: "「工作台一览」里的产品截图" },
  { href: "/showcase", label: "作品展示", icon: LayoutGrid, desc: "「用摘星写出来的笔记」瀑布流" },
  { href: "/letter", label: "一封信", icon: Mail, desc: "「写给你的一封信」的正文和落款" },
  { href: "/faq", label: "常见问题", icon: CircleQuestionMark, desc: "首页底部的问答" },
];

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

export const ADMIN_VERSION = "v0.2.0";

function NavLink({ item, active, nested, onNavigate }: { item: NavItem; active: boolean; nested?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-3 rounded-lg py-2.5 text-[15px] transition ${nested ? "pl-11 pr-3" : "px-3"} ${
        active ? "bg-white/[0.08] text-white" : "text-paper/60 hover:bg-white/[0.04] hover:text-paper"
      }`}
      href={item.href}
      onClick={onNavigate}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-brand-400" />}
      {!nested && <Icon className="shrink-0" size={18} />}
      {nested && <Icon className="absolute left-4 shrink-0 opacity-70" size={16} />}
      {item.label}
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { siteUrl } = useAdmin();
  const pathname = usePathname();
  // 默认展开；在内容页里也可以手动收起
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="flex h-full flex-col bg-ink-900 text-paper">
      <Link className="flex h-16 shrink-0 items-center gap-2.5 px-6" href="/" onClick={onNavigate}>
        <StarMark className="text-brand-400" size={22} />
        <span className="text-lg font-semibold tracking-[0.06em]">摘星</span>
        <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] tracking-[0.1em] text-paper/70">后台</span>
      </Link>

      <nav aria-label="后台导航" className="no-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {TOP.map((item) => (
          <NavLink
            key={item.href}
            active={isActive(item.href, pathname)}
            item={item}
            onNavigate={onNavigate}
          />
        ))}

        <button
          aria-expanded={expanded}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] text-paper/60 transition hover:bg-white/[0.04] hover:text-paper"
          onClick={() => setExpanded(!expanded)}
          type="button"
        >
          <FileText className="shrink-0" size={18} />
          内容管理
          <ChevronDown className={`ml-auto transition-transform ${expanded ? "" : "-rotate-90"}`} size={16} />
        </button>
        {expanded && (
          <div className="space-y-1">
            {CONTENT_NAV.map((item) => (
              <NavLink key={item.href} active={isActive(item.href, pathname)} item={item} nested onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </nav>

      <div className="border-t border-white/10 px-6 py-4 text-xs text-paper/45">
        <a
          className="mb-2 inline-flex items-center gap-1 text-paper/70 transition hover:text-white"
          href={siteUrl}
          rel="noreferrer"
          target="_blank"
        >
          查看官网
          <ArrowUpRight size={13} />
        </a>
        <p>摘星后台 {ADMIN_VERSION}</p>
      </div>
    </div>
  );
}

/**
 * 后台外壳：左侧深色导航（手机上收进抽屉）、顶部欢迎语和退出、底部版权。
 * 版式参考常见的企业官网后台，配色用官网的黑白和一点粉色。
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { username, logout } = useAdmin();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);

  // 抽屉打开时锁住页面滚动，Esc 关闭
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [drawer]);

  const current =
    [...TOP, ...CONTENT_NAV].find((item) => isActive(item.href, pathname))
      ?.label ?? "后台";

  return (
    <div className="min-h-screen bg-paper lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* 手机和平板：左侧抽屉 */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button aria-label="关闭导航" className="absolute inset-0 animate-fade-in bg-ink-900/40" onClick={() => setDrawer(false)} type="button" />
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
            欢迎回来，<span className="font-medium text-ink-900">{username}</span>
          </span>
        </p>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="hidden items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-700 sm:flex">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">
              {username.slice(0, 1).toUpperCase()}
            </span>
            {username}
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
