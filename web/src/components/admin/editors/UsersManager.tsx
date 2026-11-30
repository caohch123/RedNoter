"use client";

import { useEffect, useState } from "react";
import { Ban, CircleCheck, Search, Trash } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import type { AdminUser } from "@/lib/api/types";
import { useAdmin } from "../AdminContext";
import { btn, ConfirmDialog, EmptyState, formatTime, inputClass, PageHeader, Panel, Spinner } from "../ui";

type Filter = "all" | "active" | "disabled";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "active", label: "正常" },
  { value: "disabled", label: "已停用" },
];

type Pending = { user: AdminUser; action: "disable" | "delete" } | null;

/** 用户管理：查看注册用户，停用、恢复或删除账号 */
export function UsersManager() {
  const { notify } = useAdmin();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [pending, setPending] = useState<Pending>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .users()
      .then((res) => setUsers(res.users))
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : "用户列表加载失败"));
  }, []);

  const q = query.trim().toLowerCase();
  const shown = (users ?? []).filter(
    (u) => (filter === "all" || u.status === filter) && (!q || u.username.toLowerCase().includes(q)),
  );
  const count = (f: Filter) => (users ?? []).filter((u) => f === "all" || u.status === f).length;

  async function setStatus(user: AdminUser, status: AdminUser["status"]) {
    setBusyId(user.id);
    try {
      const res = await adminApi.setUserStatus(user.id, status);
      setUsers((list) => list?.map((u) => (u.id === user.id ? res.user : u)) ?? list);
      notify(status === "disabled" ? `已停用「${user.username}」` : `已恢复「${user.username}」`);
      setPending(null);
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "操作失败，请稍后再试", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(user: AdminUser) {
    setBusyId(user.id);
    try {
      await adminApi.deleteUser(user.id);
      setUsers((list) => list?.filter((u) => u.id !== user.id) ?? list);
      notify(`已删除「${user.username}」`);
      setPending(null);
    } catch (e) {
      notify(e instanceof ApiError ? e.message : "操作失败，请稍后再试", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        description="查看注册的用户。停用后对方会立即退出登录，也不能再登录；管理员账号不能在这里停用或删除。"
        title="用户管理"
      />

      <Panel>
        <div className="flex flex-col gap-3 border-b border-ink-900/10 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div aria-label="按状态筛选" className="flex gap-1" role="group">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                aria-pressed={filter === f.value}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  filter === f.value ? "bg-ink-900 text-paper" : "text-ink-500 hover:bg-ink-900/[0.04] hover:text-ink-900"
                }`}
                onClick={() => setFilter(f.value)}
                type="button"
              >
                {f.label}
                {users && <span className="ml-1 tabular-nums opacity-70">{count(f.value)}</span>}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <span className="sr-only">搜索用户名</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
            <input
              className={`${inputClass} py-2 pl-9`}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索用户名"
              type="search"
              value={query}
            />
          </label>
        </div>

        {/* 表头（手机上每个用户是一张卡片，不显示表头） */}
        <div className="hidden grid-cols-[minmax(0,1.4fr)_88px_minmax(0,1fr)_minmax(0,1fr)_176px] gap-4 border-b border-ink-900/10 bg-paper/70 px-5 py-3 text-xs font-medium tracking-wide text-ink-500 md:grid">
          <span>用户</span>
          <span>状态</span>
          <span>注册时间</span>
          <span>最近登录</span>
          <span className="text-right">操作</span>
        </div>

        {!users ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            {error ? error : <><Spinner /> 正在加载…</>}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            description={users.length ? "换个关键词或筛选条件试试。" : "有人在官网注册后，会出现在这里。"}
            title={users.length ? "没有符合条件的用户" : "还没有注册用户"}
          />
        ) : (
          <ul>
            {shown.map((u) => {
              const isAdmin = u.role === "admin";
              const busy = busyId === u.id;
              return (
                <li
                  key={u.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1.4fr)_88px_minmax(0,1fr)_minmax(0,1fr)_176px] [&+&]:border-t [&+&]:border-ink-900/[0.07]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${
                        isAdmin ? "bg-ink-900 text-paper" : "bg-brand-50 text-brand-600"
                      }`}
                    >
                      {u.username.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-[15px] font-medium text-ink-900">
                        {u.username}
                        {isAdmin && <span className="rounded bg-sand-100 px-1.5 py-0.5 text-[11px] font-normal text-ink-500">管理员</span>}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-400 md:hidden">
                        注册于 {formatTime(u.createdAt)} · 最近登录 {formatTime(u.lastLoginAt)}
                      </p>
                    </div>
                  </div>
                  <span className="justify-self-end md:justify-self-start">
                    {u.status === "active" ? (
                      <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        正常
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-sm text-ink-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-ink-400" />
                        已停用
                      </span>
                    )}
                  </span>
                  <span className="hidden text-sm tabular-nums text-ink-500 md:block">{formatTime(u.createdAt)}</span>
                  <span className="hidden text-sm tabular-nums text-ink-500 md:block">{formatTime(u.lastLoginAt)}</span>
                  <div className="col-span-2 flex gap-1.5 md:col-span-1 md:justify-end">
                    {isAdmin ? (
                      <span className="text-xs text-ink-400">管理员账号受保护</span>
                    ) : (
                      <>
                        {u.status === "active" ? (
                          <button className={btn.outline} disabled={busy} onClick={() => setPending({ user: u, action: "disable" })} type="button">
                            <Ban size={15} />
                            停用
                          </button>
                        ) : (
                          <button className={btn.outline} disabled={busy} onClick={() => setStatus(u, "active")} type="button">
                            {busy ? <Spinner size={15} /> : <CircleCheck size={15} />}
                            恢复
                          </button>
                        )}
                        <button className={btn.danger} disabled={busy} onClick={() => setPending({ user: u, action: "delete" })} type="button">
                          <Trash size={15} />
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <ConfirmDialog
        busy={busyId !== null}
        confirmLabel="停用"
        message={
          pending?.action === "disable" ? (
            <>停用「{pending.user.username}」后，对方会立即退出登录，也不能再登录。之后可以随时恢复。</>
          ) : null
        }
        onClose={() => setPending(null)}
        onConfirm={() => pending && setStatus(pending.user, "disabled")}
        open={pending?.action === "disable"}
        title="停用账号"
      />
      <ConfirmDialog
        busy={busyId !== null}
        message={
          pending?.action === "delete" ? (
            <>确定删除「{pending.user.username}」吗？删除后这个账号不能再登录，用户名可以被重新注册。这个操作不能撤销。</>
          ) : null
        }
        onClose={() => setPending(null)}
        onConfirm={() => pending && remove(pending.user)}
        open={pending?.action === "delete"}
        title="删除账号"
      />
    </div>
  );
}
