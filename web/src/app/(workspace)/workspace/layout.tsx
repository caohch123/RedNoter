import type { Metadata } from "next";
import { CurrentUserProvider } from "@/components/workspace/CurrentUser";
import { UserPreferencesProvider } from "@/components/workspace/UserPreferencesContext";
import { WorkspaceSettingsModal } from "@/components/workspace/WorkspaceSettingsModal";
import { WorkspaceShellProvider } from "@/components/workspace/WorkspaceShellContext";
import { WorkspaceHead } from "@/components/workspace/WorkspaceHead";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import styles from "./layout.module.css";

export const metadata: Metadata = { title: "创作工作区" };

/**
 * 工作区统一外壳（Claude 编辑部哲学 × 莓果红）：
 * 登录后可访问（见 src/proxy.ts），为所有 /workspace/* 页面提供
 * 可折叠左侧边栏、Ctrl+K 全局命令面板与统一棉纸/炭墨主题变量。
 */
export default function WorkspaceLayout({ children }: LayoutProps<"/workspace">) {
  return (
    <CurrentUserProvider>
      <UserPreferencesProvider>
        <WorkspaceShellProvider>
          <div className={styles.shell}>
            <WorkspaceHead />
            <WorkspaceSidebar />
            <div className={styles.stage}>{children}</div>
          </div>
        </WorkspaceShellProvider>
        <WorkspaceSettingsModal />
      </UserPreferencesProvider>
    </CurrentUserProvider>
  );
}
