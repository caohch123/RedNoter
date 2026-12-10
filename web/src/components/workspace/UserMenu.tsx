"use client";

import { useRouter } from "next/navigation";
import { LogOut, Settings } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { useCurrentUser } from "./CurrentUser";
import { useUserPreferences } from "./UserPreferencesContext";
import styles from "@/app/(workspace)/workspace/layout.module.css";

/** 侧边栏底部的当前用户设置入口与退出登录 */
export function UserMenu({ collapsed = false }: { collapsed?: boolean }) {
  const user = useCurrentUser();
  const { openSettings } = useUserPreferences();
  const router = useRouter();

  async function logout() {
    await authApi.logout().catch(() => undefined);
    router.replace("/");
  }

  return (
    <div className={styles.userFooter} data-collapsed={collapsed ? "true" : undefined}>
      {user ? (
        <button
          type="button"
          data-user-settings-trigger=""
          title={collapsed ? `${user.username} · 工作区设置` : "打开工作区设置"}
          aria-label="打开工作区设置"
          onClick={() => openSettings()}
          className={styles.userBtn}
        >
          <span data-user-avatar="" className={styles.userAvatar}>
            {user.username.slice(0, 1).toUpperCase()}
          </span>
          {!collapsed && (
            <>
              <span className={styles.userMeta}>
                <strong title={user.username}>{user.username}</strong>
                <small>创作设置</small>
              </span>
              <Settings size={14} className={styles.userGear} aria-hidden="true" />
            </>
          )}
        </button>
      ) : (
        <span aria-hidden="true" className={styles.userSkeleton} />
      )}
      {!collapsed && (
        <button
          type="button"
          className={styles.logoutBtn}
          title="退出登录"
          aria-label="退出登录"
          onClick={logout}
        >
          <LogOut size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
