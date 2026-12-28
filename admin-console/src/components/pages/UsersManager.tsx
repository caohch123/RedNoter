"use client";

import { useCallback, useMemo, useState } from "react";
import { Eye, EyeOff, Plus, RefreshCw, Search, X } from "lucide-react";
import { directoryApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import Link from "next/link";
import { useAccountActions } from "./AccountActions";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import {
  btn,
  EmptyRow,
  Field,
  formatTime,
  inputClass,
  Modal,
  PageHeader,
  Panel,
  PanelHead,
  Pill,
  SegmentedControl,
  SkeletonRows,
  Spinner,
} from "../ui";

type UserFilter = "all" | "active" | "disabled" | "admin";

export function UsersManager() {
  return <AccountDirectory mode="users" />;
}

export function AccountDirectory({ mode }: { mode: "users" | "roles" }) {
  const roles = mode === "roles";
  const { requireLogin, notify, user: me } = useConsole();
  const load = useCallback(() => directoryApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const users = useMemo(() => data ?? [], [data]);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [form, setForm] = useState({ username: "", password: "" });
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === "active" && u.status !== "active") return false;
      if (filter === "disabled" && u.status !== "disabled") return false;
      if (filter === "admin" && u.role !== "admin") return false;
      if (!q) return true;
      return u.username.toLowerCase().includes(q);
    }).sort((a, b) => a.role === b.role ? a.username.localeCompare(b.username) : a.role === "admin" ? -1 : 1);
  }, [users, query, filter]);

  const counts = useMemo(() => {
    const active = users.filter((u) => u.status === "active").length;
    const disabled = users.filter((u) => u.status === "disabled").length;
    const admins = users.filter((u) => u.role === "admin").length;
    return { total: users.length, active, disabled, admins };
  }, [users]);

  const run = useCallback(
    async (action: () => Promise<unknown>, done: string) => {
      if (busy) return false;
      setBusy(true);
      try {
        await action();
        notify(done);
        await reload();
        return true;
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 401) requireLogin();
        else {
          const message = failure instanceof ApiError ? failure.message : "操作失败，请稍后再试";
          if (creating) setCreateError(message);
          else notify(message, "error");
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, creating, notify, reload, requireLogin],
  );

  function closeCreate() {
    if (busy) return;
    setCreating(false);
    setCreateError("");
    setShowPass(false);
    setForm({ username: "", password: "" });
  }

  const submit = async () => {
    const username = form.username.trim();
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
      setCreateError("用户名需为 3–24 位字母、数字、下划线、点或短横线");
      return;
    }
    if (form.password.length < 8 || form.password.length > 128 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      setCreateError("密码需为 8–128 位，包含字母和数字");
      return;
    }
    setCreateError("");
    const ok = await run(() => directoryApi.create({ username, password: form.password }), `已创建用户 ${username}`);
    if (ok) closeCreate();
  };

  const account = useAccountActions(busy, run);

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <>
            <button className={btn.outline} disabled={loading || busy} onClick={reload} type="button">
              <RefreshCw className={loading ? "animate-spin" : ""} size={14} />
              刷新
            </button>
            {roles ? (
              <Link className={btn.tonal} href="/admin/users">用户管理</Link>
            ) : (
              <>
                <Link className={btn.outline} href="/admin/administrators">管理员管理</Link>
                <button className={btn.primary} onClick={() => setCreating(true)} type="button">
                  <Plus size={15} />
                  新增用户
                </button>
              </>
            )}
          </>
        }
        description={roles ? "从注册账号中授予或移除管理员权限，变更前请核对账号。" : "查看注册账号与登录状态。角色变更请前往管理员管理。"}
        title={roles ? "管理员管理" : "用户管理"}
      />

      {error && (
        <p className="rounded-[4px] bg-g-err-bg px-4 py-2.5 text-[13px] text-g-err" role="alert">
          {error}
        </p>
      )}

      {/* 紧凑 4 列统计条 */}
      <Panel>
        <div className="grid grid-cols-2 divide-y divide-g-divider sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {[
            { label: "账号总数", value: counts.total },
            { label: "正常", value: counts.active },
            { label: "已停用", value: counts.disabled },
            { label: "管理员", value: counts.admins },
          ].map((k) => (
            <div key={k.label} className="px-5 py-3.5">
              <p className="text-xs text-g-secondary">{k.label}</p>
              <p className="mt-1 text-2xl font-medium tabular-nums text-g-text">
                {data ? k.value : <span className="g-shimmer inline-block h-6 w-10 rounded-[4px] align-middle" />}
              </p>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <PanelHead
          extra={<span className="font-mono text-xs tabular-nums text-g-secondary">共 {filtered.length} / {users.length} 人</span>}
          title={roles ? "账号权限" : "全部账号"}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-g-divider px-5 py-3">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-g-muted" size={14} />
            <input
              aria-label="搜索用户"
              className="h-8 w-full rounded-[4px] border border-g-border bg-white pl-8 pr-7 text-[13px] text-g-text outline-none transition placeholder:text-g-muted focus:border-g-primary focus:ring-2 focus:ring-g-primary/15"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索用户名…"
              value={query}
            />
            {query && (
              <button
                aria-label="清空搜索"
                className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-g-muted hover:bg-g-hover hover:text-g-text cursor-pointer"
                onClick={() => setQuery("")}
                type="button"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <SegmentedControl
            label="按账号状态筛选"
            onChange={setFilter}
            options={[
              { value: "all", label: "全部" },
              { value: "active", label: "正常" },
              { value: "disabled", label: "已停用" },
              { value: "admin", label: "管理员" },
            ]}
            value={filter}
          />
        </div>

        {loading && !data ? (
          <SkeletonRows count={5} />
        ) : (
          <div className="overflow-x-auto">
            <table className="record-table account-table w-full min-w-[880px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-g-divider bg-g-bg text-xs font-medium text-g-secondary">
                  <th className="px-5 py-2.5" scope="col">用户</th>
                  <th className="px-3 py-2.5" scope="col">角色</th>
                  <th className="px-3 py-2.5" scope="col">状态</th>
                  <th className="px-3 py-2.5" scope="col">创建时间</th>
                  <th className="px-3 py-2.5" scope="col">最近登录</th>
                  {roles && <th className="px-5 py-2.5 text-right" scope="col">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-g-divider">
                {filtered.length === 0 ? (
                  <EmptyRow colSpan={roles ? 6 : 5}>
                    {users.length === 0 ? "暂无注册账号。" : "没有符合当前筛选条件的用户。"}
                  </EmptyRow>
                ) : (
                  filtered.map((user) => {
                    const isSelf = user.id === me.id || user.username === me.username;
                    return (
                      <tr className="transition-colors hover:bg-g-bg" key={user.id}>
                        <td className="px-5 py-3">
                          <span className="flex items-center gap-2.5">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-g-hover text-xs font-medium text-g-text">
                              {user.username.slice(0, 1).toUpperCase()}
                            </span>
                            <span>
                              <span className="flex items-center gap-1.5 font-medium text-g-text">
                                {user.username}
                                {isSelf && (
                                  <span className="rounded bg-g-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-g-primary-text">
                                    当前
                                  </span>
                                )}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3 text-g-secondary">{user.role === "admin" ? "管理员" : "普通用户"}</td>
                        <td className="px-3 py-3">
                          <Pill tone={user.status === "active" ? "ok" : "off"}>
                            {user.status === "active" ? "正常" : "已停用"}
                          </Pill>
                        </td>
                        <td data-label="创建" className="px-3 py-3 font-mono text-xs tabular-nums text-g-secondary">{formatTime(user.createdAt)}</td>
                        <td data-label="登录" className="px-3 py-3 font-mono text-xs tabular-nums text-g-secondary">{formatTime(user.lastLoginAt)}</td>
                        {roles && <td className="px-5 py-3">{account.buttons(user, isSelf)}</td>}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal
        open={creating}
        title="新增用户"
        onClose={closeCreate}
        footer={
          <>
            <button className={btn.outline} disabled={busy} onClick={closeCreate} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={busy} form="create-user" type="submit">
              {busy && <Spinner />}
              {busy ? "正在创建…" : "创建"}
            </button>
          </>
        }
      >
        <form id="create-user" className="space-y-4" onChange={() => setCreateError("")}
          onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <Field label="用户名" hint="3–24 位字母、数字、下划线、点或短横线，登录时用">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                disabled={busy}
                autoComplete="off"
                maxLength={24}
                placeholder="例如 zhangsan"
                value={form.username}
              />
            )}
          </Field>
          <Field label="密码" hint="8–128 位，需同时包含字母和数字">
            {(id) => (
              <div className="relative">
                <input
                  className={`${inputClass} pr-10`}
                  id={id}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                  maxLength={128}
                  disabled={busy}
                  autoComplete="new-password"
                  type={showPass ? "text" : "password"}
                  value={form.password}
                />
                <button
                  aria-label={showPass ? "隐藏密码" : "显示密码"}
                  className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-g-secondary hover:bg-g-hover hover:text-g-text cursor-pointer"
                  onClick={() => setShowPass(!showPass)}
                  type="button"
                >
                  {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            )}
          </Field>
          {createError && <p role="alert" className="rounded bg-g-err-bg px-3 py-2 text-sm text-g-err">{createError}</p>}
        </form>
      </Modal>

      {account.dialog}
    </div>
  );
}
