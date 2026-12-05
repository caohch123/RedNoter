"use client";

import Link from "next/link";
import { AppWindow, ArrowUpRight, CircleQuestionMark, Images, LayoutGrid } from "lucide-react";
import type { SiteContent } from "@site/types";
import { useAdmin } from "../AdminContext";
import { CONTENT_NAV } from "../AdminShell";
import { PageHeader, Panel } from "../ui";

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

/** 每个板块在概览里显示的数量 */
function summary(href: string, c: SiteContent): string {
  switch (href) {
    case "/wall":
      return `${c.wall.length} 张`;
    case "/topics":
      return `${c.topics.length} 个`;
    case "/products":
      return c.products.length ? `${c.products.length} 张截图` : "还没上传";
    case "/showcase":
      return `${c.showcase.length} 篇`;
    case "/letter":
      return `${c.letter.paragraphs.length} 段`;
    case "/faq":
      return `${c.faqs.length} 条`;
    default:
      return "";
  }
}

/** 后台首页：官网各板块的现状和快捷入口 */
export function Dashboard() {
  const { username, content, siteUrl } = useAdmin();

  const stats = [
    { label: "照片墙", value: content?.wall.length, note: "首屏滚动的照片", icon: Images, href: "/wall" },
    { label: "产品截图", value: content?.products.length, note: "「工作台一览」", icon: AppWindow, href: "/products" },
    { label: "作品展示", value: content?.showcase.length, note: "瀑布流里的笔记", icon: LayoutGrid, href: "/showcase" },
    { label: "常见问题", value: content?.faqs.length, note: "首页底部的问答", icon: CircleQuestionMark, href: "/faq" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader description="在这里维护官网首页的内容，保存后官网立即更新。" title={`${greeting()}，${username}`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {stats.map((s) => (
          <Link key={s.label} className="group block" href={s.href}>
            <Panel className="h-full p-4 transition group-hover:border-ink-900/20 sm:p-5">
              <p className="flex items-center justify-between gap-2 text-sm text-ink-500">
                {s.label}
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-sand-100 text-ink-500">
                  <s.icon size={16} />
                </span>
              </p>
              <p className="mt-2 font-serif text-[32px] leading-none tabular-nums text-ink-900">
                {s.value ?? <span className="inline-block h-8 w-12 animate-pulse rounded bg-sand-100 align-middle" />}
              </p>
              <p className="mt-2 text-xs text-ink-400">{s.note}</p>
            </Panel>
          </Link>
        ))}
      </div>

      <Panel>
        <div className="flex items-center justify-between border-b border-ink-900/10 px-5 py-4">
          <h2 className="text-[15px] font-semibold text-ink-900">官网内容</h2>
          <a className="inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-900" href={siteUrl} rel="noreferrer" target="_blank">
            打开官网
            <ArrowUpRight size={14} />
          </a>
        </div>
        <ul>
          {CONTENT_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.href} className="[&+&]:border-t [&+&]:border-ink-900/[0.07]">
                <Link className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-paper" href={item.href}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sand-100 text-ink-700">
                    <Icon size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] text-ink-900">{item.label}</span>
                    <span className="block truncate text-xs text-ink-400">{item.desc}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-ink-500">{content ? summary(item.href, content) : "…"}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
