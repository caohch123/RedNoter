import { useState } from "react";
import { directoryApi } from "@/lib/api/admin";
import type { DirectoryUser } from "@/lib/api/types";
import { btn, ConfirmDialog } from "../ui";

type Run = (action: () => Promise<unknown>, done: string) => Promise<boolean>;

export function useAccountActions(busy: boolean, run: Run) {
  const [pending, setPending] = useState<DirectoryUser | null>(null);
  const demoting = pending?.role === "admin";
  const label = demoting ? "移除管理员" : "设为管理员";

  function buttons(user: DirectoryUser, isSelf: boolean) {
    const admin = user.role === "admin";
    const reason = isSelf ? "无法变更自己的管理员权限" : !admin && user.status !== "active" ? "已停用账号不能授权" : "";
    return (
      <div className="flex justify-end">
        <button type="button" className={admin ? btn.danger : btn.tonal}
          disabled={busy || !!reason} title={reason || undefined} onClick={() => setPending(user)}>
          {admin ? "移除管理员" : "设为管理员"}
        </button>
      </div>
    );
  }

  async function confirm() {
    if (!pending || busy) return;
    const { id, username } = pending;
    await run(() => directoryApi.setRole(id, demoting ? "user" : "admin"),
      demoting ? `已移除 ${username} 的管理员身份` : `已将 ${username} 设为管理员`);
    setPending(null);
  }

  const dialog = pending && (
    <ConfirmDialog open busy={busy} title={label} confirmLabel={`确认${label}`}
      message={<>
        <strong className="break-all text-g-text">{pending.username}</strong>
        <br />{demoting ? "此账号将失去后台访问权限。" : "此账号将获得后台权限，可以管理账号、积分与模型。"}
        角色变更后需重新登录。
      </>}
      onClose={() => { if (!busy) setPending(null); }}
      onConfirm={confirm}
    />
  );
  return { buttons, dialog };
}
