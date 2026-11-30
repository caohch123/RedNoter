"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Ban, Images, LogIn, Users } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import type { AdminUser } from "@/lib/api/types";
import type { SiteContent } from "@/lib/site/types";
import { useAdmin } from "../AdminContext";
import { CONTENT_NAV } from "../AdminShell";
import { formatTime, PageHeader, Panel, Spinner } from "../ui";

const DAY = 24 * 60 * 60 * 1000;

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
    case "/admin/wall":
      return `${c.wall.length} 张`;
    case "/admin/topics":
      return `${c.topics.length} 个`;
    case "/admin/showcase":
      return `${c.showcase.length} 篇`;
    case "/admin/letter":
      return `${c.letter.paragraphs.length} 段`;
    case "/admin/faq":
      return `${c.faqs.length} 条`;
    default:
      return "";
  }
}

/** 后台首页：用户数据、官网各板块的现状和快捷入口 */
export function Dashboard() {
  const { user, content } = useAdmin();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    adminApi
      .users()
      .then((res) => setUsers(res.users))
      .catch(() => setUsers([]));
  }, []);

  const recent = users?.filter((u) => now - new Date(u.createdAt).getTime() < 7 * DAY).length ?? 0;
  const disabled = users?.filter((u) => u.status === "disabled").length ?? 0;
  const activeToday = users?.filter((u) => u.lastLoginAt && now - new Date(u.lastLoginAt).getTime() < DAY).length ?? 0;

  const stats = [
    { label: "注册用户", value: users?.length, note: `近 7 天新增 ${recent} 人`, icon: Users },
    { label: "今日登录", value: users ? activeToday : undefined, note: "24 小时内登录过", icon: LogIn },
    { label: "已停用", value: users ? disabled : undefined, note: "不能登录的账号", icon: Ban },
    { label: "照片墙", value: content?.wall.length, note: "首屏滚动的照片", icon: Images },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description="在这里维护官网首页的内容和注册用户，保存后官网立即更新。"
        title={`${greeting()}，${user.username}`}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {stats.map((s) => (
          <Panel key={s.label} className="p-4 sm:p-5">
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
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel>
          <div className="flex items-center justify-between border-b border-ink-900/10 px-5 py-4">
            <h2 className="text-[15px] font-semibold text-ink-900">官网内容</h2>
            <a className="inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-900" href="/" rel="noreferrer" target="_blank">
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

        <Panel>
          <div className="flex items-center justify-between border-b border-ink-900/10 px-5 py-4">
            <h2 className="text-[15px] font-semibold text-ink-900">最近注册</h2>
            <Link className="text-sm text-ink-500 hover:text-ink-900" href="/admin/users">
              全部用户
            </Link>
          </div>
          {!users ? (
            <div className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-ink-500">
              <Spinner /> 正在加载…
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-12 text-center text-sm text-ink-500">
              <Users className="mb-2 text-ink-400" size={22} />
              还没有人注册
            </div>
          ) : (
            <ul>
              {users.slice(0, 6).map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-5 py-3 [&+&]:border-t [&+&]:border-ink-900/[0.07]">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">
                    {u.username.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-900">{u.username}</span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-400">{formatTime(u.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
