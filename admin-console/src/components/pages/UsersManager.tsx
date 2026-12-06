"use client";

import { useCallback } from "react";
import { RefreshCw } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, EmptyRow, formatTime, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

/** 用户管理：注册用户在原项目的用户库里，这里只读 */
export function UsersManager() {
  const { requireLogin } = useConsole();
  const load = useCallback(() => adminApi.users(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const users = data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <button className={btn.outline} onClick={reload} type="button">
            <RefreshCw size={15} />
            刷新
          </button>
        }
        description="官网注册的用户，账号和角色由原项目的用户库统一维护。"
        title="用户管理"
      />

      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <Panel>
        <PanelHead title="注册用户" extra={<span className="text-xs text-ink-400">共 {users.length} 人</span>} />
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            <Spinner /> 正在加载…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">用户名</th>
                  <th className="px-3 py-3 font-medium">角色</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">注册时间</th>
                  <th className="px-5 py-3 font-medium">最近登录</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <EmptyRow colSpan={5}>还没有注册用户。</EmptyRow>
                ) : (
                  users.map((user) => (
                    <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={user.id}>
                      <td className="px-5 py-3.5">
                        <span className="flex items-center gap-2.5">
                          <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">
                            {user.username.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="text-ink-900">{user.username}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-ink-500">{user.role === "admin" ? "管理员" : "普通用户"}</td>
                      <td className="px-3 py-3.5">
                        <Pill tone={user.status === "active" ? "ok" : "off"}>
                          {user.status === "active" ? "正常" : "已停用"}
                        </Pill>
                      </td>
                      <td className="px-3 py-3.5 tabular-nums text-ink-500">{formatTime(user.createdAt)}</td>
                      <td className="px-5 py-3.5 tabular-nums text-ink-500">{formatTime(user.lastLoginAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
