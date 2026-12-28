"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AppWindow,
  ArrowUpRight,
  CircleQuestionMark,
  CornerDownLeft,
  Hash,
  Images,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Mail,
  Menu,
  Search,
  X,
} from "lucide-react";
import { StarMark } from "@/components/StarMark";
import type { SiteContent } from "@site/types";
import { useAdmin } from "./AdminContext";

type Icon = ComponentType<{ size?: number; className?: string }>;
type NavItem = { href: string; label: string; icon: Icon; badgeKey?: keyof SiteContent };

const TOP: NavItem[] = [{ href: "/", label: "内容工作台", icon: LayoutDashboard }];

/** 「内容管理」下面的板块，顺序和官网首页从上到下一致 */
export const CONTENT_NAV: (NavItem & { desc: string; badgeKey: keyof SiteContent })[] = [
  { href: "/wall", label: "首屏照片墙", icon: Images, desc: "首页第一屏滚动的照片，相当于轮播图", badgeKey: "wall" },
  { href: "/topics", label: "热门话题", icon: Hash, desc: "首屏下方滚动的两行话题", badgeKey: "topics" },
  { href: "/products", label: "产品展示", icon: AppWindow, desc: "「工作台一览」里的产品截图", badgeKey: "products" },
  { href: "/showcase", label: "作品展示", icon: LayoutGrid, desc: "「用摘星写出来的笔记」瀑布流", badgeKey: "showcase" },
  { href: "/letter", label: "一封信", icon: Mail, desc: "「写给你的一封信」的正文和落款", badgeKey: "letter" },
  { href: "/faq", label: "常见问题", icon: CircleQuestionMark, desc: "首页底部的问答", badgeKey: "faqs" },
];

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

const RAIL_STORAGE_KEY = "zx_admin_rail_collapsed";
const railListeners = new Set<() => void>();
const subscribeRail = (cb: () => void) => {
  railListeners.add(cb);
  return () => railListeners.delete(cb);
};
const getRailSnapshot = () => {
  try {
    return window.localStorage.getItem(RAIL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};
const setRailCollapsed = (next: boolean) => {
  try {
    window.localStorage.setItem(RAIL_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // ignore
  }
  railListeners.forEach((cb) => cb());
};

function badgeCount(key: keyof SiteContent | undefined, content: SiteContent | null): number | null {
  if (!key || !content) return null;
  if (key === "letter") return content.letter.paragraphs.length;
  return content[key].length;
}

function NavLink({
  item,
  active,
  collapsed,
  count,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed?: boolean;
  count: number | null;
  onNavigate?: () => void;
}) {
  const { hasDraftRef } = useAdmin();
  const Icon = item.icon;
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`group flex items-center gap-3 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary ${
        collapsed ? "mx-auto h-10 w-10 justify-center rounded-full p-0" : "mr-3 rounded-r-full py-2.5 pl-5 pr-4"
      } ${
        active
          ? "bg-g-primary-soft font-medium text-g-primary-text"
          : "font-normal text-g-text hover:bg-g-hover"
      }`}
      href={item.href}
      onNavigate={(event) => {
        if (!active && hasDraftRef.current && !window.confirm("放弃未保存的修改并离开？")) event.preventDefault();
        else onNavigate?.();
      }}
      title={collapsed ? item.label : undefined}
    >
      <Icon className={`shrink-0 ${active ? "text-g-primary-text" : "text-g-secondary"}`} size={18} />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {!collapsed && count !== null && (
        <span className={`font-mono text-xs tabular-nums ${active ? "text-g-primary-text" : "text-g-muted"}`}>
          {count}
        </span>
      )}
    </Link>
  );
}

function Sidebar({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { content } = useAdmin();
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col border-r border-g-border bg-white text-g-text">
      <nav aria-label="后台主导航" className="no-scrollbar flex-1 space-y-4 overflow-y-auto py-3">
        <div className="space-y-0.5">
          {TOP.map((item) => (
            <NavLink
              key={item.href}
              active={isActive(item.href, pathname)}
              collapsed={collapsed}
              count={null}
              item={item}
              onNavigate={onNavigate}
            />
          ))}
        </div>

        <div className="border-t border-g-divider pt-3">
          {!collapsed && (
            <p className="mb-1.5 px-5 text-[11px] font-medium tracking-wider text-g-muted uppercase">官网内容板块</p>
          )}
          <div className="space-y-0.5">
            {CONTENT_NAV.map((item) => (
              <NavLink
                key={item.href}
                active={isActive(item.href, pathname)}
                collapsed={collapsed}
                count={badgeCount(item.badgeKey, content)}
                item={item}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      </nav>

      <div className={`border-t border-g-divider py-3 text-xs text-g-secondary ${collapsed ? "flex justify-center" : "px-5"}`}>
        <a
          aria-label="前往运营后台"
          className={collapsed ? "grid h-9 w-9 place-items-center rounded hover:bg-g-hover" : "flex items-center justify-between py-1 hover:text-g-primary"}
          href="http://localhost:3004/admin"
          rel="noreferrer"
          target="_blank"
          title="前往运营后台"
        >
          {!collapsed && <span>前往运营后台</span>}
          <ArrowUpRight size={collapsed ? 16 : 13} />
        </a>
      </div>
    </div>
  );
}

type CommandEntry = {
  id: string;
  label: string;
  hint: string;
  icon: Icon;
  action: () => void;
};

function CommandPalette({
  open,
  onClose,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}) {
  const router = useRouter();
  const { hasDraftRef } = useAdmin();
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo<CommandEntry[]>(() => {
    const navEntries: CommandEntry[] = [...TOP, ...CONTENT_NAV].map((item) => ({
      id: item.href,
      label: item.label,
      hint: "desc" in item ? (item as { desc: string }).desc : "官网内容总览",
      icon: item.icon,
      action: () => {
        if (hasDraftRef.current && !window.confirm("放弃未保存的修改并离开？")) return;
        router.push(item.href);
        onClose();
      },
    }));
    return [
      ...navEntries,
      {
        id: "open-ops",
        label: "前往运营后台",
        hint: "切换至平台运营后台",
        icon: ArrowUpRight,
        action: () => {
          window.open("http://localhost:3004/admin", "_blank", "noopener,noreferrer");
          onClose();
        },
      },
      {
        id: "logout",
        label: "退出后台登录",
        hint: "结束当前管理员会话",
        icon: LogOut,
        action: () => {
          onClose();
          onLogout();
        },
      },
    ];
  }, [hasDraftRef, onClose, onLogout, router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const safeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  return (
    <dialog
      ref={ref}
      aria-label="快速跳转"
      className="m-auto mt-[12vh] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-lg border border-g-border bg-white p-0 text-g-text shadow-g-dialog outline-none"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex items-center gap-2.5 border-b border-g-divider px-4 py-3">
        <Search className="shrink-0 text-g-secondary" size={17} />
        <input
          ref={inputRef}
          aria-label="搜索板块或操作"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-g-text outline-none placeholder:text-g-muted"
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
            } else if (e.key === "Enter" && filtered[safeIndex]) {
              e.preventDefault();
              filtered[safeIndex].action();
            }
          }}
          placeholder="搜索内容板块或操作…"
          value={query}
        />
        <kbd className="rounded border border-g-border bg-g-bg px-1.5 py-0.5 font-mono text-[11px] text-g-secondary">
          ESC
        </kbd>
      </div>
      <div className="max-h-[320px] overflow-y-auto p-1.5">
        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-g-secondary">没有匹配结果</p>
        ) : (
          <ul role="listbox">
            {filtered.map((cmd, index) => {
              const Icon = cmd.icon;
              const selected = index === safeIndex;
              return (
                <li key={cmd.id} role="option" aria-selected={selected}>
                  <button
                    className={`flex w-full items-center gap-3 rounded-[4px] px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected ? "bg-g-primary-soft text-g-primary-text" : "text-g-text hover:bg-g-hover"
                    }`}
                    onClick={cmd.action}
                    onMouseEnter={() => setActiveIndex(index)}
                    type="button"
                  >
                    <Icon className={selected ? "text-g-primary-text" : "text-g-secondary"} size={16} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium">{cmd.label}</span>
                      <span className="block truncate text-xs text-g-secondary">{cmd.hint}</span>
                    </span>
                    {selected && <CornerDownLeft className="shrink-0 opacity-70" size={14} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}

/**
 * 摘星内容管理后台外壳：Google Cloud / Workspace 风格顶栏 + 左侧可折叠导航栏
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { username, logout, hasDraftRef } = useAdmin();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const collapsed = useSyncExternalStore(subscribeRail, getRailSnapshot, () => false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (document.querySelector('dialog[open]:not([aria-label="快速跳转"])')) return;
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  const current = [...TOP, ...CONTENT_NAV].find((item) => isActive(item.href, pathname))?.label ?? "概览";

  return (
    <div className="min-h-screen bg-g-bg">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-2.5 focus:z-[100] focus:rounded-[4px] focus:bg-g-primary focus:px-3 focus:py-1.5 focus:text-[13px] focus:font-medium focus:text-white"
        href="#main-content"
      >
        跳转到主内容
      </a>

      {/* 全宽 56px 顶部栏 */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-g-border bg-white px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <button
            aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
            className="hidden h-9 w-9 place-items-center rounded-full text-g-secondary transition hover:bg-g-hover hover:text-g-text min-[1160px]:grid cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
            onClick={() => setRailCollapsed(!collapsed)}
            type="button"
          >
            <Menu size={20} />
          </button>
          <button
            aria-label="打开导航"
            className="grid h-9 w-9 place-items-center rounded-full text-g-secondary transition hover:bg-g-hover min-[1160px]:hidden"
            onClick={() => setDrawer(true)}
            type="button"
          >
            <Menu size={20} />
          </button>

          <Link
            onNavigate={(event) => {
              if (hasDraftRef.current && !window.confirm("放弃未保存的修改并离开？")) event.preventDefault();
            }}
            className="flex items-center gap-2 rounded-[4px] px-1.5 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
            href="/"
          >
            <StarMark className="text-g-primary" size={20} />
            <span className="text-[16px] font-medium tracking-[-0.01em] text-g-text">摘星内容后台</span>
          </Link>

          <span className="hidden text-xs text-g-muted md:inline">/</span>
          <span className="hidden text-[13px] text-g-secondary md:inline">{current}</span>
        </div>

        {/* 中央平铺搜索框 */}
        <div className="mx-auto hidden max-w-[440px] flex-1 sm:block">
          <button
            className="flex h-9 w-full items-center gap-2.5 rounded-lg bg-g-hover px-3 text-[13px] text-g-secondary transition hover:bg-[#e8eaed] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
            onClick={() => setPaletteOpen(true)}
            type="button"
          >
            <Search size={16} />
            <span className="flex-1 text-left">搜索板块或快捷跳转…</span>
            <kbd className="rounded border border-g-border bg-white px-1.5 py-0.5 font-mono text-[11px] text-g-muted">
              Ctrl K
            </kbd>
          </button>
        </div>

        {/* 右侧工具与账号 */}
        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          <button
            aria-label="搜索"
            className="grid h-9 w-9 place-items-center rounded-full text-g-secondary hover:bg-g-hover sm:hidden"
            onClick={() => setPaletteOpen(true)}
            type="button"
          >
            <Search size={18} />
          </button>
          <div className="hidden items-center gap-2 text-[13px] sm:flex">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-g-primary text-xs font-medium text-white">
              {username.slice(0, 1).toUpperCase()}
            </span>
            <span className="font-medium text-g-text">{username}</span>
            <span className="text-xs text-g-muted">内容管理员</span>
          </div>
          <button
            aria-label="退出登录"
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] px-2.5 text-[13px] font-medium text-g-secondary transition hover:bg-g-hover hover:text-g-err cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
            onClick={logout}
            title="退出登录"
            type="button"
          >
            <LogOut size={16} />
            <span className="hidden sm:inline">退出</span>
          </button>
        </div>
      </header>

      {/* 桌面端固定左侧导航 */}
      <aside
        aria-label="桌面端侧边导航"
        className={`fixed bottom-0 left-0 top-14 z-30 hidden transition-[width] duration-150 min-[1160px]:block ${
          collapsed ? "w-[64px]" : "w-[240px]"
        }`}
      >
        <Sidebar collapsed={collapsed} />
      </aside>

      {/* 移动端抽屉 */}
      {drawer && (
        <div className="fixed inset-0 z-50 min-[1160px]:hidden">
          <button aria-label="关闭导航" className="absolute inset-0 bg-black/35" onClick={() => setDrawer(false)} type="button" />
          <div className="absolute inset-y-0 left-0 flex w-[260px] flex-col bg-white shadow-g-dialog">
            <div className="flex h-14 items-center justify-between border-b border-g-border px-4">
              <div className="flex items-center gap-2">
                <StarMark className="text-g-primary" size={18} />
                <span className="text-[15px] font-medium text-g-text">摘星内容后台</span>
              </div>
              <button
                aria-label="关闭导航"
                className="grid h-8 w-8 place-items-center rounded-full text-g-secondary hover:bg-g-hover"
                onClick={() => setDrawer(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <Sidebar onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        </div>
      )}

      <div className={`pt-14 transition-[padding] duration-150 ${collapsed ? "min-[1160px]:pl-[64px]" : "min-[1160px]:pl-[240px]"}`}>
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 outline-none sm:px-6 min-[1160px]:px-8" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      <CommandPalette onClose={() => setPaletteOpen(false)} onLogout={logout} open={paletteOpen} />
    </div>
  );
}
