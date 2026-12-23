"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { directoryApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import type { DirectoryUser } from "@/lib/api/types";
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
  Spinner,
} from "../ui";

/**
 * 用户管理：平台注册用户的浏览与新增。
 * 管理员只在这里“显示身份”，不提供任何操作；授予与移除统一在「管理员管理」。
 */
export function UsersManager() {
  const { requireLogin, notify } = useConsole();
  const load = useCallback(() => directoryApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const users = data ?? [];

  const [keyword, setKeyword] = useState("");
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ username: "", password: "" });

  const filtered = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    const list = key ? users.filter((user) => user.username.toLowerCase().includes(key)) : users;
    return [...list].sort((a, b) => {
      if (a.role !== b.role) return a.role === "admin" ? -1 : 1;
      return a.username.localeCompare(b.username);
    });
  }, [keyword, users]);

  const closeCreate = () => {
    if (saving) return;
    setCreating(false);
    setForm({ username: "", password: "" });
  };

  const submitCreate = async () => {
    const username = form.username.trim();
    if (username.length < 3) {
      notify("用户名为 3–20 位，可用中文、字母、数字和下划线", "error");
      return;
    }
    if (form.password.length < 8) {
      notify("初始密码为 8–64 位，需同时包含字母和数字", "error");
      return;
    }
    setSaving(true);
    try {
      await directoryApi.create({ username, password: form.password });
      notify(`已创建用户 ${username}，可在「管理员管理」中授予管理员`);
      setCreating(false);
      setForm({ username: "", password: "" });
      await reload();
    } catch (failure) {
      notify(failure instanceof ApiError ? failure.message : "创建失败，请稍后再试", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <span className="flex items-center gap-2">
            <button className={btn.outline} onClick={reload} type="button">
              <RefreshCw size={15} />
              刷新
            </button>
            <button className={btn.primary} onClick={() => setCreating(true)} type="button">
              <Plus size={15} />
              新增用户
            </button>
          </span>
        }
        title="用户管理"
      />

      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <Panel>
        <PanelHead
          title="注册用户"
          extra={
            <span className="flex items-center gap-3">
              <span className="text-xs text-ink-400">共 {users.length} 人</span>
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
            <Spinner /> 正在加载用户…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">用户</th>
                  <th className="px-3 py-3 font-medium">角色</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">注册时间</th>
                  <th className="px-5 py-3 font-medium">最近登录</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <EmptyRow colSpan={5}>{users.length === 0 ? "暂无注册用户。" : "没有匹配的用户。"}</EmptyRow>
                ) : (
                  filtered.map((user) => {
                    const isAdmin = user.role === "admin";
                    return (
                      <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={user.id}>
                        <td className="px-5 py-3.5">
                          <span className="flex items-center gap-2.5">
                            <span className="grid h-8 w-8 place-items-center rounded-full bg-sand-100 text-xs font-semibold text-ink-700">
                              {isAdmin ? (
                                <ShieldCheck size={15} />
                              ) : (
                                user.username.slice(0, 1).toUpperCase()
                              )}
                            </span>
                            <span className="text-ink-900">{user.username}</span>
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
                        <td className="px-5 py-3.5 tabular-nums text-ink-500">{formatTime(user.lastLoginAt)}</td>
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
        footer={
          <>
            <button className={btn.outline} disabled={saving} onClick={closeCreate} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={saving} onClick={() => void submitCreate()} type="button">
              {saving ? "创建中…" : "创建用户"}
            </button>
          </>
        }
        onClose={closeCreate}
        open={creating}
        title="新增用户"
      >
        <div className="space-y-4">
          <Field hint="3–20 位，可用中文、字母、数字和下划线" label="用户名">
            {(id) => (
              <input
                autoComplete="off"
                className={inputClass}
                id={id}
                onChange={(event) => setForm((prev) => ({ ...prev, username: event.target.value }))}
                placeholder="输入用户名"
                value={form.username}
              />
            )}
          </Field>
          <Field hint="8–64 位，需同时包含字母和数字" label="初始密码">
            {(id) => (
              <input
                autoComplete="new-password"
                className={inputClass}
                id={id}
                onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
                placeholder="输入初始密码"
                type="password"
                value={form.password}
              />
            )}
          </Field>
          <p className="text-xs leading-5 text-ink-400">
            新账号为普通用户，可直接登录官网；需要后台权限时到「管理员管理」里授予管理员。
          </p>
        </div>
      </Modal>
    </div>
  );
}
