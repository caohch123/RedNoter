"use client";

import { useCallback, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import type { AdminUser, UserRole } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, EmptyRow, Field, formatTime, inputClass, Modal, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

/** 用户管理：账号在后台本地用户库里（首次运行自动创建初始管理员），可以新增、停用、改角色、删除 */
export function UsersManager() {
  const { requireLogin, notify, user: me } = useConsole();
  const load = useCallback(() => adminApi.users(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const users = data ?? [];

  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ username: "", displayName: "", password: "", role: "user" as UserRole });
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (action: () => Promise<unknown>, done: string) => {
      setBusy(true);
      try {
        await action();
        notify(done);
        await reload();
      } catch (failure) {
        notify(failure instanceof ApiError ? failure.message : "操作失败，请稍后再试", "error");
      } finally {
        setBusy(false);
      }
    },
    [notify, reload],
  );

  const submit = async () => {
    if (!form.username.trim() || !form.password) {
      notify("用户名和密码都要填", "error");
      return;
    }
    await run(
      () => adminApi.createUser(form),
      `已创建用户 ${form.username.trim()}`,
    );
    setCreating(false);
    setForm({ username: "", displayName: "", password: "", role: "user" });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <button className={btn.outline} onClick={reload} type="button">
              <RefreshCw size={15} />
              刷新
            </button>
            <button className={btn.primary} onClick={() => setCreating(true)} type="button">
              <Plus size={15} />
              新增用户
            </button>
          </>
        }
        description="后台本地用户库（.data/users.json）。第一次运行会自动创建初始管理员，之后在这里增删改；上线时换成真实用户库即可。"
        title="用户管理"
      />

      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <Panel>
        <PanelHead title="全部账号" extra={<span className="text-xs text-ink-400">共 {users.length} 人</span>} />
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            <Spinner /> 正在加载…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">用户</th>
                  <th className="px-3 py-3 font-medium">角色</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 font-medium">创建时间</th>
                  <th className="px-3 py-3 font-medium">最近登录</th>
                  <th className="px-5 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <EmptyRow colSpan={6}>本地用户库还是空的，点右上角「新增用户」加一个。</EmptyRow>
                ) : (
                  users.map((user) => (
                    <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={user.id}>
                      <td className="px-5 py-3.5">
                        <span className="flex items-center gap-2.5">
                          <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-600">
                            {user.username.slice(0, 1).toUpperCase()}
                          </span>
                          <span>
                            <span className="block text-ink-900">{user.username}</span>
                            {user.displayName && <span className="block text-xs text-ink-400">{user.displayName}</span>}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-ink-500">{user.role === "admin" ? "管理员" : "普通用户"}</td>
                      <td className="px-3 py-3.5">
                        <Pill tone={user.status === "active" ? "ok" : "off"}>
                          {user.status === "active" ? "正常" : "已停用"}
                        </Pill>
                      </td>
                      <td className="px-3 py-3.5 tabular-nums text-ink-500">{formatTime(user.createdAt)}</td>
                      <td className="px-3 py-3.5 tabular-nums text-ink-500">{formatTime(user.lastLoginAt)}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            className={btn.ghost}
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  adminApi.updateUser({
                                    id: user.id,
                                    status: user.status === "active" ? "disabled" : "active",
                                  }),
                                user.status === "active" ? `已停用 ${user.username}` : `已恢复 ${user.username}`,
                              )
                            }
                            type="button"
                          >
                            {user.status === "active" ? "停用" : "恢复"}
                          </button>
                          <button
                            className={btn.ghost}
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  adminApi.updateUser({
                                    id: user.id,
                                    role: user.role === "admin" ? "user" : "admin",
                                  }),
                                user.role === "admin" ? `${user.username} 已改为普通用户` : `${user.username} 已设为管理员`,
                              )
                            }
                            type="button"
                          >
                            {user.role === "admin" ? "取消管理员" : "设为管理员"}
                          </button>
                          <button
                            className={btn.ghost}
                            disabled={busy || user.id === me.id}
                            onClick={() => {
                              if (!window.confirm(`删除用户 ${user.username}？删掉后不能登录，历史数据不受影响。`)) return;
                              void run(() => adminApi.deleteUser(user.id), `已删除 ${user.username}`);
                            }}
                            type="button"
                          >
                            删除
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal
        open={creating}
        title="新增用户"
        onClose={() => setCreating(false)}
        footer={
          <>
            <button className={btn.outline} onClick={() => setCreating(false)} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={busy} onClick={submit} type="button">
              {busy ? "正在创建…" : "创建"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="用户名" hint="3–24 位字母、数字、下划线、点或短横线，登录时用">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                placeholder="例如 zhangsan"
                value={form.username}
              />
            )}
          </Field>
          <Field label="备注名" hint="可选，只用于列表展示">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                placeholder="例如 张三"
                value={form.displayName}
              />
            )}
          </Field>
          <Field label="密码" hint="至少 6 位，创建后管理员可在这里重置">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                type="password"
                value={form.password}
              />
            )}
          </Field>
          <Field label="角色" hint="管理员可以登录后台">
            {(id) => (
              <select
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, role: event.target.value as UserRole })}
                value={form.role}
              >
                <option value="user">普通用户</option>
                <option value="admin">管理员</option>
              </select>
            )}
          </Field>
        </div>
      </Modal>
    </div>
  );
}
