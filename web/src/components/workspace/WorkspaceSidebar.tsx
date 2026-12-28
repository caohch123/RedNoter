"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Check,
  ClockArrowDown,
  ClockArrowUp,
  FolderClosed,
  FolderOpen,
  Compass,
  FolderHeart,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { pi, type PiSessionRecord } from "@/lib/api/pi";
import { WORKSPACE_MODULES } from "@/lib/workspace/modules";
import { BerryStarburst } from "@/components/ui/BerryStarburst";
import { CreationThemeToggle } from "@/components/creation/CreationThemeToggle";
import { CommandPalette } from "./CommandPalette";
import { UserMenu } from "./UserMenu";
import { useWorkspaceShell } from "./WorkspaceShellContext";
import styles from "@/app/(workspace)/workspace/layout.module.css";

const MODULE_ICONS: Record<string, typeof PenTool> = {
  create: PenTool,
  topics: Compass,
  assets: FolderHeart,
  publish: Send,
};


function ScrollingName({ label }: { label: string }) {
  const viewport = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = viewport.current;
    const text = box?.firstElementChild;
    if (!box || !text) return;
    const observer = new ResizeObserver(() => {
      const distance = Math.max(0, text.getBoundingClientRect().width - box.clientWidth);
      box.toggleAttribute("data-overflow", distance > 1);
      box.style.setProperty("--travel", `-${distance}px`);
      box.style.setProperty("--duration", `${distance / 32}s`);
    });
    observer.observe(box);
    observer.observe(text);
    return () => observer.disconnect();
  }, [label]);
  return <span ref={viewport} className={styles.nameViewport}><span>{label}</span></span>;
}

export function WorkspaceSidebar() {
  const pathname = usePathname();
  const {
    sidebarCollapsed,
    toggleSidebar,
    drafts,
    draftsLoading,
    draftDeleteError,
    draftsCursor,
    currentDraftId,
    selectDraft,
    newDraft,
    pinDraft,
    deleteDraft,
    searchDrafts,
    loadMoreDrafts,
    refreshPiSession,
    bridge,
  } = useWorkspaceShell();

  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const mounted = useRef(false);
  const [expandedDrafts, setExpandedDrafts] = useState<Record<string, boolean>>({});
  const expandedDraftsRef = useRef<Record<string, boolean>>({});
  expandedDraftsRef.current = expandedDrafts;
  const [sessionsByDraft, setSessionsByDraft] = useState<
    Record<string, { items: PiSessionRecord[]; loading: boolean; loaded: boolean; error: string | null }>
  >({});
  const [sessionActionBusy, setSessionActionBusy] = useState<string | null>(null);
  const [renamingSession, setRenamingSession] = useState<{
    draftId: string;
    sessionId: string;
    value: string;
  } | null>(null);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState<{
    draftId: string;
    sessionId: string;
  } | null>(null);

  const loadDraftSessions = useCallback(async (draftId: string, options?: { silent?: boolean }) => {
    setSessionsByDraft((prev) => {
      const current = prev[draftId] ?? { items: [], loading: false, loaded: false, error: null };
      if (options?.silent) {
        return { ...prev, [draftId]: { ...current, error: null } };
      }
      return { ...prev, [draftId]: { ...current, loading: true, error: null } };
    });
    try {
      const result = await pi.sessions(draftId);
      setSessionsByDraft((prev) => ({
        ...prev,
        [draftId]: { items: result.sessions ?? [], loading: false, loaded: true, error: null },
      }));
    } catch (error) {
      setSessionsByDraft((prev) => {
        const current = prev[draftId] ?? { items: [], loading: false, loaded: false, error: null };
        return {
          ...prev,
          [draftId]: {
            ...current,
            loading: false,
            error: error instanceof Error ? error.message : "无法读取对话列表",
          },
        };
      });
    }
  }, []);

  useEffect(() => {
    if (!currentDraftId || !pathname.startsWith("/workspace/create")) return;
    setExpandedDrafts((prev) => (prev[currentDraftId] ? prev : { ...prev, [currentDraftId]: true }));
    void loadDraftSessions(currentDraftId, { silent: true });
  }, [currentDraftId, pathname, loadDraftSessions]);

  useEffect(() => {
    const onSessionsUpdated = (event: Event) => {
      const targetDraftId = (event as CustomEvent<{ draftId?: string }>).detail?.draftId;
      if (!targetDraftId || !expandedDraftsRef.current[targetDraftId]) return;
      void loadDraftSessions(targetDraftId, { silent: true });
    };
    window.addEventListener("zhaixing-pi-sessions-updated", onSessionsUpdated);
    return () => window.removeEventListener("zhaixing-pi-sessions-updated", onSessionsUpdated);
  }, [loadDraftSessions]);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      searchDrafts(query);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, searchDrafts]);

  const draftSortTimestamp = useCallback(
    (item: (typeof drafts)[number]) => {
      let maxMs = item.lastConversationAt ? Date.parse(item.lastConversationAt) : 0;
      if (!Number.isFinite(maxMs)) maxMs = 0;
      const loadedSessions = sessionsByDraft[item.id]?.items;
      if (loadedSessions?.length) {
        for (const s of loadedSessions) {
          const sMs = Date.parse(s.updatedAt);
          if (Number.isFinite(sMs) && sMs > maxMs) maxMs = sMs;
        }
      }
      if (maxMs > 0) return maxMs;
      const updatedMs = Date.parse(item.updatedAt);
      return Number.isFinite(updatedMs) ? updatedMs : 0;
    },
    [sessionsByDraft],
  );

  const { pinned, recent } = useMemo(() => {
    const sortByConversationTime = (a: (typeof drafts)[number], b: (typeof drafts)[number]) => {
      const diff = draftSortTimestamp(a) - draftSortTimestamp(b);
      if (diff !== 0) return sortOrder === "desc" ? -diff : diff;
      const uDiff = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
      if (uDiff !== 0) return sortOrder === "desc" ? -uDiff : uDiff;
      return a.id.localeCompare(b.id);
    };
    const p = drafts.filter((item) => Boolean(item.pinnedAt)).sort(sortByConversationTime);
    const r = drafts.filter((item) => !item.pinnedAt).sort(sortByConversationTime);
    return { pinned: p, recent: r };
  }, [draftSortTimestamp, drafts, sortOrder]);

  const busy = bridge?.busy ?? false;

  const setDraftSessionError = (draftId: string, message: string | null) => {
    setSessionsByDraft((prev) => {
      const current = prev[draftId] ?? { items: [], loading: false, loaded: false, error: null };
      return { ...prev, [draftId]: { ...current, error: message } };
    });
  };

  const toggleDraftExpand = (draftId: string) => {
    const next = !expandedDrafts[draftId];
    setExpandedDrafts((prev) => ({ ...prev, [draftId]: next }));
    setConfirmDeleteSession(null);
    if (next && !sessionsByDraft[draftId]?.loaded) {
      void loadDraftSessions(draftId);
    }
  };

  const handleSelectSession = async (draftId: string, item: PiSessionRecord) => {
    if (busy || sessionActionBusy) return;
    setConfirmDeleteSession(null);
    setRenamingSession(null);
    if (draftId === currentDraftId && item.active) return;
    setSessionActionBusy(item.id);
    setDraftSessionError(draftId, null);
    try {
      if (!item.active) {
        await pi.sessionsAction(draftId, "switch", { sessionId: item.id });
      }
      await loadDraftSessions(draftId, { silent: true });
      if (draftId === currentDraftId) {
        await refreshPiSession();
      } else {
        selectDraft(draftId);
      }
    } catch (error) {
      setDraftSessionError(draftId, error instanceof Error ? error.message : "切换对话失败");
    } finally {
      setSessionActionBusy(null);
    }
  };

  const handleNewSession = async (draftId: string) => {
    if (busy || sessionActionBusy) return;
    setExpandedDrafts((prev) => ({ ...prev, [draftId]: true }));
    setConfirmDeleteSession(null);
    setRenamingSession(null);
    setSessionActionBusy(`new:${draftId}`);
    setDraftSessionError(draftId, null);
    try {
      await pi.sessionsAction(draftId, "new", { name: "新对话" });
      await loadDraftSessions(draftId, { silent: true });
      if (draftId === currentDraftId) {
        await refreshPiSession();
      } else {
        selectDraft(draftId);
      }
    } catch (error) {
      setDraftSessionError(draftId, error instanceof Error ? error.message : "新建对话失败");
    } finally {
      setSessionActionBusy(null);
    }
  };

  const handleRenameSessionSubmit = async () => {
    if (!renamingSession || busy || sessionActionBusy) return;
    const { draftId, sessionId, value } = renamingSession;
    const trimmed = value.trim();
    if (!trimmed) {
      setRenamingSession(null);
      return;
    }
    const target = sessionsByDraft[draftId]?.items.find((s) => s.id === sessionId);
    setSessionActionBusy(sessionId);
    setDraftSessionError(draftId, null);
    try {
      if (target && !target.active) {
        await pi.sessionsAction(draftId, "switch", { sessionId });
      }
      await pi.rename(draftId, trimmed);
      setRenamingSession(null);
      await loadDraftSessions(draftId, { silent: true });
      if (draftId === currentDraftId && target && !target.active) {
        await refreshPiSession();
      }
    } catch (error) {
      setDraftSessionError(draftId, error instanceof Error ? error.message : "重命名对话失败");
    } finally {
      setSessionActionBusy(null);
    }
  };

  const handleDeleteSession = async (draftId: string, item: PiSessionRecord) => {
    if (busy || sessionActionBusy) return;
    setSessionActionBusy(item.id);
    setDraftSessionError(draftId, null);
    try {
      await pi.deleteSession(draftId, item.id);
      setConfirmDeleteSession(null);
      await loadDraftSessions(draftId, { silent: true });
      if (draftId === currentDraftId) {
        await refreshPiSession();
      }
    } catch (error) {
      setDraftSessionError(draftId, error instanceof Error ? error.message : "删除对话记录失败");
    } finally {
      setSessionActionBusy(null);
    }
  };

  const renderDraftItem = (item: (typeof drafts)[number]) => {
    const active = currentDraftId === item.id && pathname.startsWith("/workspace/create");
    const expanded = Boolean(expandedDrafts[item.id]);
    const sessionState = sessionsByDraft[item.id];
    const draftSessions = [...(sessionState?.items ?? [])].sort((a, b) => {
      const diff = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
      return sortOrder === "desc" ? -diff : diff;
    });
    const creatingSession = sessionActionBusy === `new:${item.id}`;

    return (
      <div key={item.id} className={styles.draftNode}>
        <div className={styles.draftItem} data-active={active ? "true" : undefined}>
          <button
            type="button"
            className={styles.draftToggleBtn}
            data-expanded={expanded ? "true" : undefined}
            aria-expanded={expanded}
            aria-label={`${expanded ? "收起" : "展开"} ${item.name || "未命名笔记"} 的对话列表`}
            title={expanded ? "收起对话列表" : "展开对话列表"}
            onClick={(event) => {
              event.stopPropagation();
              if (expanded) event.currentTarget.focus({ preventScroll: true });
              toggleDraftExpand(item.id);
            }}
          >
            {expanded ? <FolderOpen size={16} aria-hidden="true" /> : <FolderClosed size={16} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={styles.draftSelect}
            disabled={busy}
            aria-current={active ? "page" : undefined}
            title={item.title && item.title !== item.name ? `${item.name} · ${item.title}` : item.name}
            onClick={() => selectDraft(item.id)}
          >
            <ScrollingName label={item.name || "未命名笔记"} />
          </button>
          <div className={styles.draftActions}>
            <button
              type="button"
              className={styles.draftActionBtn}
              disabled={busy}
              title={item.pinnedAt ? "取消置顶" : "置顶草稿"}
              aria-label={`${item.pinnedAt ? "取消置顶" : "置顶"} ${item.name}`}
              onClick={(event) => {
                event.stopPropagation();
                pinDraft(item);
              }}
            >
              {item.pinnedAt ? <PinOff size={12} aria-hidden="true" /> : <Pin size={12} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={styles.draftActionBtn}
              disabled={busy || Boolean(sessionActionBusy)}
              aria-busy={creatingSession}
              title={creatingSession ? "正在创建对话…" : "新对话"}
              aria-label={`为 ${item.name || "未命名笔记"} 新建对话`}
              onClick={() => void handleNewSession(item.id)}
            >
              <SquarePen size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.draftActionBtn}
              data-danger="true"
              disabled={busy}
              title="删除草稿"
              aria-label={`删除 ${item.name}`}
              onClick={(event) => {
                event.stopPropagation();
                deleteDraft(item);
              }}
            >
              <Trash2 size={12} aria-hidden="true" />
            </button>
          </div>
        </div>

        {(sessionState?.error || (sessionState?.loading && !sessionState.loaded) || draftSessions.length > 0) && (
          <div className={styles.sessionTree} inert={!expanded} aria-hidden={!expanded} data-expanded={expanded} role="region" aria-label={`${item.name || "未命名笔记"} 的对话列表`}>
            <div className={styles.sessionRows}>
              {sessionState?.error && (
                <p className={styles.sessionError} role="alert">{sessionState.error}</p>
              )}
              {sessionState?.loading && !sessionState.loaded && (
                <div className={styles.sessionHint}>正在读取对话…</div>
              )}
              {draftSessions.map((sessionItem, index) => {
                const displayLabel = sessionItem.label || (sessionItem.active ? "当前对话" : "历史对话");
                const isRenaming = renamingSession?.draftId === item.id && renamingSession.sessionId === sessionItem.id;
                const isConfirmingDelete = confirmDeleteSession?.draftId === item.id && confirmDeleteSession.sessionId === sessionItem.id;
                const itemBusy = Boolean(sessionActionBusy);

                return (
                  <div
                    key={sessionItem.id}
                    className={styles.sessionItem}
                    style={{ transitionDelay: `${Math.min(expanded ? index : draftSessions.length - 1 - index, 7) * 18}ms` }}
                    data-active={active && sessionItem.active ? "true" : undefined}
                  >
                    {isRenaming ? (
                      <form
                        className={styles.sessionRenameForm}
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleRenameSessionSubmit();
                        }}
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={120}
                          aria-label="重命名对话"
                          className={styles.sessionRenameInput}
                          value={renamingSession.value}
                          disabled={itemBusy}
                          onChange={(event) => setRenamingSession({ draftId: item.id, sessionId: sessionItem.id, value: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.preventDefault();
                              setRenamingSession(null);
                            }
                          }}
                        />
                        <button
                          type="submit"
                          className={styles.sessionActionBtn}
                          disabled={itemBusy || !renamingSession.value.trim()}
                          aria-label="保存对话名称"
                          title="保存"
                        >
                          <Check size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={styles.sessionActionBtn}
                          disabled={itemBusy}
                          aria-label="取消重命名"
                          title="取消"
                          onClick={() => setRenamingSession(null)}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={styles.sessionSelectBtn}
                          disabled={busy || itemBusy}
                          title={displayLabel}
                          onClick={() => void handleSelectSession(item.id, sessionItem)}
                        >
                          <MessageSquare size={12} aria-hidden="true" />
                          <ScrollingName label={displayLabel} />
                        </button>
                        {isConfirmingDelete ? (
                          <div className={styles.sessionConfirmActions}>
                            <button
                              type="button"
                              className={styles.sessionConfirmBtn}
                              disabled={busy || itemBusy}
                              onClick={() => void handleDeleteSession(item.id, sessionItem)}
                            >
                              {sessionActionBusy === sessionItem.id ? "删除中" : "确认"}
                            </button>
                            <button
                              type="button"
                              className={styles.sessionConfirmCancel}
                              disabled={itemBusy}
                              onClick={() => setConfirmDeleteSession(null)}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className={styles.sessionRowActions}>
                            <button
                              type="button"
                              className={styles.sessionActionBtn}
                              disabled={busy || itemBusy}
                              title="重命名对话"
                              aria-label={`重命名对话 ${displayLabel}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setConfirmDeleteSession(null);
                                setRenamingSession({ draftId: item.id, sessionId: sessionItem.id, value: displayLabel });
                              }}
                            >
                              <Pencil size={11} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className={styles.sessionActionBtn}
                              data-danger="true"
                              disabled={busy || itemBusy}
                              title="删除对话"
                              aria-label={`删除对话 ${displayLabel}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setRenamingSession(null);
                                setConfirmDeleteSession({ draftId: item.id, sessionId: sessionItem.id });
                              }}
                            >
                              <Trash2 size={11} aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={styles.sidebar}
      data-collapsed={sidebarCollapsed ? "true" : undefined}
      aria-label="工作区侧边栏"
    >
      <div className={styles.sidebarTop}>
        {!sidebarCollapsed && (
          <Link href="/workspace/create" className={styles.brand} aria-label="摘星工作区" data-star-brand>
            <BerryStarburst size={30} />
            <span className={styles.brandText}>
              <strong>摘星</strong>
              <small>Editorial</small>
            </span>
          </Link>
        )}
        <button
          type="button"
          className={styles.collapseBtn}
          onClick={toggleSidebar}
          title={sidebarCollapsed ? "展开边栏 (Ctrl+\\)" : "收起边栏 (Ctrl+\\)"}
          aria-label={sidebarCollapsed ? "展开边栏" : "收起边栏"}
          aria-expanded={!sidebarCollapsed}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
        </button>
      </div>

      <div className={styles.primaryActions}>
        <button
          type="button"
          className={styles.newNoteBtn}
          disabled={busy}
          title="新建笔记"
          aria-label="新建笔记"
          onClick={newDraft}
        >
          <Plus size={15} aria-hidden="true" />
          {!sidebarCollapsed && <span>新建笔记</span>}
        </button>
        <CommandPalette />
      </div>

      <nav className={styles.moduleNav} aria-label="工作区模块">
        {WORKSPACE_MODULES.map((item) => {
          const href = `/workspace/${item.slug}`;
          const active = pathname === href || (item.slug === "create" && pathname === "/workspace/create");
          const Icon = MODULE_ICONS[item.slug] ?? PenTool;
          return (
            <Link
              key={item.slug}
              href={href}
              className={styles.moduleLink}
              aria-current={active ? "page" : undefined}
              title={sidebarCollapsed ? item.name : undefined}
            >
              <Icon size={15} aria-hidden="true" />
              {!sidebarCollapsed && (
                <>
                  <span>{item.name}</span>
                  {!item.ready && item.slug !== "publish" && <small className={styles.moduleSoon}>规划中</small>}
                </>
              )}
            </Link>
          );
        })}
      </nav>

      {!sidebarCollapsed && (
        <div className={styles.draftsSection}>
          <div className={styles.draftsHead}>
            <span>笔记草稿</span>
            <div className={styles.draftsTools}>
              <button
                type="button"
                className={styles.draftSortBtn}
                data-order={sortOrder}
                aria-label={
                  sortOrder === "desc"
                    ? "按最近对话时间排序：最新在前（点击切换）"
                    : "按最近对话时间排序：最早在前（点击切换）"
                }
                title={
                  sortOrder === "desc"
                    ? "按最近对话时间排序：最新在前（点击切换）"
                    : "按最近对话时间排序：最早在前（点击切换）"
                }
                onClick={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
              >
                {sortOrder === "desc" ? (
                  <ClockArrowDown size={13} aria-hidden="true" />
                ) : (
                  <ClockArrowUp size={13} aria-hidden="true" />
                )}
              </button>
              <label className={styles.draftFilter}>
                <Search size={12} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="筛选草稿"
                  placeholder="筛选…"
                  value={query}
                  maxLength={80}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <button type="button" aria-label="清空筛选" onClick={() => setQuery("")}>
                    <X size={11} aria-hidden="true" />
                  </button>
                )}
              </label>
            </div>
          </div>

          <div className={styles.draftsList} role="region" aria-label="最近草稿">
            {draftDeleteError && <p className={styles.draftsEmpty} role="alert">删除草稿失败。{draftDeleteError}</p>}
            {draftsLoading && drafts.length === 0 && (
              <p className={styles.draftsEmpty}>正在读取草稿…</p>
            )}
            {!draftsLoading && drafts.length === 0 && (
              <p className={styles.draftsEmpty}>{query.trim() ? "没有匹配的草稿" : "暂无草稿，点击上方「新建笔记」开始"}</p>
            )}

            {pinned.length > 0 && (
              <div className={styles.draftGroup}>
                <div className={styles.draftGroupLabel}>已置顶</div>
                {pinned.map(renderDraftItem)}
              </div>
            )}

            {recent.length > 0 && (
              <div className={styles.draftGroup}>
                {pinned.length > 0 && <div className={styles.draftGroupLabel}>最近编辑</div>}
                {recent.map(renderDraftItem)}
              </div>
            )}

            {draftsCursor && (
              <button
                type="button"
                className={styles.loadMoreDrafts}
                disabled={busy || draftsLoading}
                onClick={() => loadMoreDrafts(query)}
              >
                {draftsLoading ? "加载中…" : "加载更多草稿"}
              </button>
            )}
          </div>
        </div>
      )}

      <div className={styles.sidebarSpacer} />

      <div className={styles.sidebarFooter}>
        <CreationThemeToggle
          className={styles.footerUtilBtn}
          variant={sidebarCollapsed ? "icon" : "row"}
        />
        <UserMenu collapsed={sidebarCollapsed} />
      </div>
    </aside>
  );
}
