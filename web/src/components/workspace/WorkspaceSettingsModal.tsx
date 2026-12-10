"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Flame, FolderHeart, Sparkles, Wallet, X } from "lucide-react";
import { creation, type CreationConfig } from "@/lib/api/creation";
import { useCurrentUser } from "./CurrentUser";
import {
  useUserPreferences,
  type CreateSettingsSubTab,
  type SettingsModule,
} from "./UserPreferencesContext";
import { BriefSettingsTab } from "./settings/BriefSettingsTab";
import { CanvasSettingsTab } from "./settings/CanvasSettingsTab";
import { ChatSettingsTab } from "./settings/ChatSettingsTab";
import { CreditsSettingsTab } from "./settings/CreditsSettingsTab";
import styles from "./settings.module.css";

const MODULE_ITEMS: {
  id: SettingsModule;
  label: string;
  icon: typeof Sparkles;
}[] = [
  { id: "create", label: "AI 创作", icon: Sparkles },
  { id: "topics", label: "话题追踪", icon: Flame },
  { id: "assets", label: "素材库", icon: FolderHeart },
  { id: "credits", label: "创作积分", icon: Wallet },
];

const CREATE_SUBTABS: { id: CreateSettingsSubTab; label: string }[] = [
  { id: "brief", label: "创作设置" },
  { id: "chat", label: "对话窗口" },
  { id: "canvas", label: "笔记画布" },
];

export function WorkspaceSettingsModal() {
  const router = useRouter();
  const user = useCurrentUser();
  const {
    preferences,
    saving,
    error,
    clearError,
    updatePreferences,
    resetSection,
    settingsTarget,
    setSettingsTarget,
    closeSettings,
  } = useUserPreferences();

  const panelRef = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<CreationConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeSettings]);

  useEffect(() => {
    let cancelled = false;
    creation
      .config()
      .then((res) => {
        if (!cancelled) {
          setConfig(res);
          setConfigError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setConfigError("暂未能读取工作区服务状态");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const navigateToModule = (href: string) => {
    closeSettings();
    router.push(href);
  };

  const activeModule = MODULE_ITEMS.find((item) => item.id === settingsTarget.module) ?? MODULE_ITEMS[0];
  const currentModule = activeModule.id;
  const initial = (user?.username ?? "U").slice(0, 1).toUpperCase();
  const briefCategoriesCount = preferences.create.brief.options.categories.length;
  const presetTagsCount = preferences.create.canvas.presetTags.length;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSettings();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
      >
        <aside className={styles.sidebar} aria-label="设置模块导航">
          <div className={styles.userCard}>
            <span className={styles.avatar}>{initial}</span>
            <div className={styles.userMeta}>
              <strong title={user?.username ?? "用户"}>{user?.username ?? "当前账号"}</strong>
              <small>工作区个人设置</small>
            </div>
          </div>
          <nav className={styles.moduleNav}>
            {MODULE_ITEMS.map((item) => {
              const Icon = item.icon;
              const current = currentModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={styles.navBtn}
                  aria-current={current ? "page" : undefined}
                  onClick={() => setSettingsTarget({ ...settingsTarget, module: item.id })}
                >
                  <span className={styles.navLabel}>
                    <Icon size={15} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        <section className={styles.main}>
          <header className={styles.head}>
            <div className={styles.headTitle}>
              <h2 id="workspace-settings-title">{activeModule.label}{activeModule.id === "credits" ? "" : "设置"}</h2>
              {saving && <span className={styles.savingBadge}>同步中…</span>}
            </div>
            <div className={styles.headRight}>
              {currentModule === "create" && (
                <div className={styles.subTabs} role="tablist" aria-label="AI 创作设置分组">
                  {CREATE_SUBTABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      className={styles.subTabBtn}
                      aria-selected={settingsTarget.subTab === tab.id}
                      onClick={() => setSettingsTarget({ ...settingsTarget, subTab: tab.id })}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className={styles.closeBtn}
                aria-label="关闭设置中心"
                title="关闭"
                onClick={closeSettings}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          {error && (
            <div className={styles.errorBar} role="alert">
              <span>{error}</span>
              <button type="button" aria-label="关闭错误提示" onClick={clearError}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className={styles.body}>
            {currentModule === "credits" ? <CreditsSettingsTab /> : currentModule === "create" ? (
              settingsTarget.subTab === "brief" ? (
                <BriefSettingsTab
                  key="brief"
                  preferences={preferences}
                  saving={saving}
                  updatePreferences={updatePreferences}
                  resetSection={resetSection}
                />
              ) : settingsTarget.subTab === "chat" ? (
                <ChatSettingsTab
                  key="chat"
                  preferences={preferences}
                  saving={saving}
                  updatePreferences={updatePreferences}
                  resetSection={resetSection}
                />
              ) : (
                <CanvasSettingsTab
                  key="canvas"
                  preferences={preferences}
                  saving={saving}
                  updatePreferences={updatePreferences}
                  resetSection={resetSection}
                />
              )
            ) : currentModule === "topics" ? (
              <>
                <div className={styles.sectionCard}>
                  <div className={styles.sectionHead}>
                    <div>
                      <h3>数据与采集通道状态</h3>
                      <p>话题追踪通过工作区数据库按账号隔离存储，并接入小红书链接解析服务。</p>
                    </div>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => navigateToModule("/workspace/topics")}
                    >
                      前往话题追踪
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <div className={styles.itemList}>
                    <div className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <strong>话题追踪数据源</strong>
                          <span className={styles.pill}>
                            {config
                              ? config.sources.topics
                                ? "已连通"
                                : "本地未开启"
                              : configError ?? "检测中"}
                          </span>
                        </div>
                        <span className={styles.itemDesc}>
                          支持关键词订阅、批量 JSON/手动导入与 AI 创作台「从追踪选取」引用。
                        </span>
                      </div>
                    </div>
                    <div className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <strong>小红书浏览器扩展</strong>
                        </div>
                        <span className={styles.itemDesc}>
                          在 Chrome 中采集并收录到话题追踪，再从创作台引用。
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={styles.sectionCard}>
                  <div className={styles.sectionHead}>
                    <div>
                      <h3>追踪能力与 AI 创作联动</h3>
                      <p>管理创作类目选项并从追踪池直接流转至素材库或一键仿写。</p>
                    </div>
                  </div>
                  <div className={styles.itemList}>
                    <div className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <strong>创作 Brief 类目池</strong>
                          <span className={styles.pill}>{briefCategoriesCount} 项</span>
                        </div>
                        <span className={styles.itemDesc}>
                          在「AI 创作 · 创作设置」中维护的内容类目会同步用于创作 Brief 与话题归类参考。
                        </span>
                      </div>
                      <div className={styles.rowBtns}>
                        <button
                          type="button"
                          className={styles.tonalBtn}
                          onClick={() => setSettingsTarget({ module: "create", subTab: "brief" })}
                        >
                          管理创作类目选项
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className={styles.sectionCard}>
                  <div className={styles.sectionHead}>
                    <div>
                      <h3>素材存储与迁移状态</h3>
                      <p>素材库支持原帖参考、标题库、正文与卖点、图片素材的账号级安全持久化。</p>
                    </div>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => navigateToModule("/workspace/assets")}
                    >
                      前往素材库
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <div className={styles.itemList}>
                    <div className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <strong>素材库云端通道</strong>
                          <span className={styles.pill}>
                            {config
                              ? config.sources.assets
                                ? "已连通"
                                : "本地未开启"
                              : configError ?? "检测中"}
                          </span>
                        </div>
                        <span className={styles.itemDesc}>
                          图片与附件通过受鉴权的工作区媒体接口读取，不暴露于公开静态目录。
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={styles.sectionCard}>
                  <div className={styles.sectionHead}>
                    <div>
                      <h3>素材体系与联动设置</h3>
                      <p>支持「用于仿写」「写入 Brief 卖点」「设为封面/配图」与「对话引用」。</p>
                    </div>
                  </div>
                  <div className={styles.itemList}>
                    <div className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        <div className={styles.itemTitleRow}>
                          <strong>笔记画布常用话题标签</strong>
                          <span className={styles.pill}>{presetTagsCount} 个标签</span>
                        </div>
                        <span className={styles.itemDesc}>
                          在「AI 创作 · 笔记画布」中管理的预设标签可与素材库标签协同，加快笔记定稿。
                        </span>
                      </div>
                      <div className={styles.rowBtns}>
                        <button
                          type="button"
                          className={styles.tonalBtn}
                          onClick={() => setSettingsTarget({ module: "create", subTab: "canvas" })}
                        >
                          管理常用话题标签
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
