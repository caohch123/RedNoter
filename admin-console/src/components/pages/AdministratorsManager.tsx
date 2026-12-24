"use client";

import { useCallback, useMemo, useState } from "react";
import { RefreshCw, Search, ShieldCheck, ShieldOff } from "lucide-react";
import { directoryApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import type { DirectoryUser } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, EmptyRow, formatTime, inputClass, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

/**
 * 管理员管理：账号来自平台注册用户，不在这里新建。
 * 授予与移除管理员身份都在这一个页面完成，用户管理页不碰角色。
 */
export function AdministratorsManager() {
  const { requireLogin, notify, user: me } = useConsole();
  const load = useCallback(() => directoryApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const users = data ?? [];
  const admins = users.filter((user) => user.role === "admin");

  const [keyword, setKeyword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    const list = key ? users.filter((user) => user.username.toLowerCase().includes(key)) : users;
    return [...list].sort((a, b) => {
      if (a.role !== b.role) return a.role === "admin" ? -1 : 1;
      return a.username.localeCompare(b.username);
    });
  }, [keyword, users]);

  const run = useCallback(
    async (user: DirectoryUser, role: "admin" | "user", done: string) => {
      setBusy(user.id);
      try {
        await directoryApi.setRole(user.id, role);
        notify(done);
        await reload();
      } catch (failure) {
        notify(failure instanceof ApiError ? failure.message : "操作失败，请稍后再试", "error");
      } finally {
        setBusy(null);
      }
    },
    [notify, reload],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <button className={btn.outline} onClick={reload} type="button">
            <RefreshCw size={15} />
            刷新
          </button>
        }
        title="管理员管理"
      />

      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <Panel>
        <PanelHead
          title="全部账号"
          extra={
            <span className="flex items-center gap-3">
              <span className="text-xs text-ink-400">
                共 {users.length} 人，其中管理员 {admins.length} 人
              </span>
              <span className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400"
                  size={14}
                />
                <input
                  className={`${inputClass} h-8 w-48 pl-8 text-xs`}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="按用户名搜索"
                  value={keyword}
                />
              </span>
            </span>
          }
        />
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            <Spinner /> 正在加载账号…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">用户</th>
                  <th className="px-3 py-3 font-medium">角色</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">注册时间</th>
                  <th className="px-3 py-3 font-medium">最近登录</th>
                  <th className="px-5 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <EmptyRow colSpan={6}>{users.length === 0 ? "暂无注册用户。" : "没有匹配的用户。"}</EmptyRow>
                ) : (
                  filtered.map((user) => {
                    const isAdmin = user.role === "admin";
                    const isMe = user.username === me.username;
                    return (
                      <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={user.id}>
                        <td className="px-5 py-3.5">
                          <span className="flex items-center gap-2.5">
                            <span className="grid h-8 w-8 place-items-center rounded-full bg-sand-100 text-ink-700">
                              {isAdmin ? (
                                <ShieldCheck size={15} />
                              ) : (
                                <span className="text-xs font-semibold">{user.username.slice(0, 1).toUpperCase()}</span>
                              )}
                            </span>
                            <span className="text-ink-900">
                              {user.username}
                              {isMe && (
                                <span className="ml-1.5 rounded bg-ink-900/[0.06] px-1.5 py-0.5 text-[11px] text-ink-500">
                                  当前
                                </span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3.5">
                          <Pill tone={isAdmin ? "ok" : "neutral"}>{isAdmin ? "管理员" : "普通用户"}</Pill>
                        </td>
                        <td className="px-3 py-3.5">
                          <Pill tone={user.status === "active" ? "ok" : "off"}>
                            {user.status === "active" ? "正常" : "已停用"}
                          </Pill>
                        </td>
                        <td className="px-3 py-3.5 tabular-nums text-ink-500">{formatTime(user.createdAt)}</td>
                        <td className="px-3 py-3.5 tabular-nums text-ink-500">{formatTime(user.lastLoginAt)}</td>
                        <td className="px-5 py-3.5">
                          {isAdmin ? (
                            <button
                              className={btn.ghost}
                              disabled={busy === user.id || isMe}
                              onClick={() => {
                                if (!window.confirm(`移除 ${user.username} 的管理员身份？移除后该账号将无法进入后台。`)) return;
                                void run(user, "user", `已移除 ${user.username} 的管理员身份`);
                              }}
                              type="button"
                            >
                              <ShieldOff size={14} />
                              移除管理员
                            </button>
                          ) : (
                            <button
                              className={btn.ghost}
                              disabled={busy === user.id || user.status !== "active"}
                              onClick={() => void run(user, "admin", `已将 ${user.username} 设为管理员`)}
                              type="button"
                            >
                              <ShieldCheck size={14} />
                              设为管理员
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
