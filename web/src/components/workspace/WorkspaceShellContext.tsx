"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { creation, type Summary } from "@/lib/api/creation";
import { useCurrentUser } from "./CurrentUser";

export type CanvasViewMode = "edit" | "preview" | "diff";

export type CreationBridge = {
  currentDraftId?: string;
  currentDraftName?: string | null;
  drafts: Summary[];
  draftsQuery: string | null;
  draftsLoading: boolean;
  draftsCursor: string | null;
  busy: boolean;
  isAdmin: boolean;
  briefOpen: boolean;
  briefPinned: boolean;
  setBriefOpen: (open: boolean) => void;
  setBriefPinned: (pinned: boolean) => void;
  canvasView: CanvasViewMode;
  setCanvasView: (view: CanvasViewMode) => void;
  hasCandidate: boolean;
  zenMode: boolean;
  setZenMode: (zen: boolean) => void;
  selectDraft: (id: string) => void;
  newDraft: () => void;
  pinDraft: (item: Summary) => void;
  deleteDraft: (item: Summary) => void;
  searchDrafts: (query: string) => void;
  loadMoreDrafts: (query: string) => void;
  sendQuickPrompt: (prompt: string) => void;
  refreshPiSession: () => Promise<void>;
};

type ShellContextValue = {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toggleCommand: () => void;
  bridge: CreationBridge | null;
  registerBridge: (bridge: CreationBridge | null) => void;
  drafts: Summary[];
  draftsLoading: boolean;
  draftDeleteError: string;
  draftsCursor: string | null;
  isAdmin: boolean;
  currentDraftId?: string;
  selectDraft: (id: string) => void;
  newDraft: () => void;
  pinDraft: (item: Summary) => void;
  deleteDraft: (item: Summary) => void;
  searchDrafts: (query: string) => void;
  loadMoreDrafts: (query: string) => void;
  refreshPiSession: () => Promise<void>;
};

const SIDEBAR_KEY = "zhaixing.workspace.sidebarCollapsed";
const SIDEBAR_EVENT = "zhaixing-workspace-sidebar";

const narrowQuery = "(max-width: 899px)";

function subscribeNarrowScreen(onChange: () => void) {
  const screen = window.matchMedia(narrowQuery);
  screen.addEventListener("change", onChange);
  return () => screen.removeEventListener("change", onChange);
}

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeSidebar(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SIDEBAR_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SIDEBAR_EVENT, onChange);
  };
}

function writeSidebarCollapsed(next: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
  } catch {
    /* Ignore storage quota/privacy restrictions. */
  }
  window.dispatchEvent(new Event(SIDEBAR_EVENT));
}

const WorkspaceShellContext = createContext<ShellContextValue | null>(null);

export function WorkspaceShellProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();
  const desktopCollapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, () => false);
  const narrow = useSyncExternalStore(subscribeNarrowScreen, () => window.matchMedia(narrowQuery).matches, () => false);
  const compactPublish = (pathname === "/workspace/publish" || pathname === "/workspace/topics" || pathname === "/workspace/assets") && narrow;
  const [compactCollapsed, setCompactCollapsed] = useState(true);
  const sidebarCollapsed = compactPublish ? compactCollapsed : desktopCollapsed;
  const [commandOpen, setCommandOpen] = useState(false);
  const [bridge, setBridge] = useState<CreationBridge | null>(null);
  const bridgeRef = useRef<CreationBridge | null>(null);

  const [fallbackDrafts, setFallbackDrafts] = useState<Summary[]>([]);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const [fallbackLoaded, setFallbackLoaded] = useState(false);
  const [fallbackCursor, setFallbackCursor] = useState<string | null>(null);
  const [fallbackAdmin, setFallbackAdmin] = useState(false);
  const [draftDeleteError, setDraftDeleteError] = useState("");
  const searchReq = useRef(0);
  const fallbackQuery = useRef("");

  const registerBridge = useCallback((next: CreationBridge | null) => {
    const wasAttached = Boolean(bridgeRef.current);
    bridgeRef.current = next;
    if (next?.draftsQuery === fallbackQuery.current) {
      setFallbackDrafts(next.drafts);
      setFallbackCursor(next.draftsCursor);
      setFallbackLoaded(true);
    }
    if (next && !wasAttached && fallbackQuery.current) next.searchDrafts(fallbackQuery.current);
    setBridge((prev) => {
      if (prev === next) return prev;
      if (
        prev &&
        next &&
        prev.currentDraftId === next.currentDraftId &&
        prev.currentDraftName === next.currentDraftName &&
        prev.drafts === next.drafts &&
        prev.draftsQuery === next.draftsQuery &&
        prev.draftsLoading === next.draftsLoading &&
        prev.draftsCursor === next.draftsCursor &&
        prev.busy === next.busy &&
        prev.isAdmin === next.isAdmin &&
        prev.briefOpen === next.briefOpen &&
        prev.briefPinned === next.briefPinned &&
        prev.canvasView === next.canvasView &&
        prev.hasCandidate === next.hasCandidate &&
        prev.zenMode === next.zenMode
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    if (compactPublish) setCompactCollapsed(collapsed);
    else writeSidebarCollapsed(collapsed);
  }, [compactPublish]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed(!sidebarCollapsed);
  }, [setSidebarCollapsed, sidebarCollapsed]);

  const toggleCommand = useCallback(() => {
    setCommandOpen((prev) => !prev);
  }, []);

  const loadFallbackDrafts = useCallback(async (query = "", after?: string) => {
    if (!user) return;
    fallbackQuery.current = query;
    const seq = ++searchReq.current;
    setFallbackLoading(true);
    try {
      const res = await creation.list(query, after);
      if (seq !== searchReq.current) return;
      setFallbackDrafts((prev) => (after ? [...prev, ...res.items] : res.items));
      setFallbackCursor(res.nextCursor);
    } catch {
      /* Ignore non-blocking sidebar fetch errors on secondary routes. */
    } finally {
      if (seq === searchReq.current) {
        setFallbackLoading(false);
        setFallbackLoaded(true);
      }
    }
  }, [user]);

  useEffect(() => {
    if (!user || bridge) return;
    let cancelled = false;
    const seq = ++searchReq.current;
    void creation
      .list(fallbackQuery.current, undefined)
      .then((res) => {
        if (cancelled || seq !== searchReq.current) return;
        setFallbackDrafts(res.items);
        setFallbackCursor(res.nextCursor);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled && seq === searchReq.current) {
          setFallbackLoaded(true);
        }
      });
    void creation.config().then((cfg) => {
      if (!cancelled) setFallbackAdmin(Boolean(cfg.admin));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, bridge, pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }
      if (event.key === "\\") {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const selectDraft = useCallback(
    (id: string) => {
      if (bridge) {
        bridge.selectDraft(id);
        return;
      }
      router.push(`/workspace/create?draft=${encodeURIComponent(id)}`);
    },
    [bridge, router],
  );

  const newDraft = useCallback(() => {
    if (bridge) {
      bridge.newDraft();
      return;
    }
    router.push("/workspace/create?new=1");
  }, [bridge, router]);

  const pinDraft = useCallback(
    (item: Summary) => {
      if (bridge) {
        bridge.pinDraft(item);
        return;
      }
      void creation.pinDraft(item.id, !item.pinnedAt).then(() => loadFallbackDrafts("")).catch(() => undefined);
    },
    [bridge, loadFallbackDrafts],
  );

  const deleteDraft = useCallback(
    (item: Summary) => {
      if (bridge) {
        bridge.deleteDraft(item);
        return;
      }
      if (typeof window !== "undefined" && !window.confirm(`确认删除草稿「${item.name}」吗？`)) return;
      setDraftDeleteError("");
      void creation.deleteDraft(item.id).then(() => {
        setFallbackDrafts((drafts) => drafts.filter((draft) => draft.id !== item.id));
        setFallbackCursor(null);
        return loadFallbackDrafts(fallbackQuery.current);
      }).catch((error: unknown) => {
        setDraftDeleteError(error instanceof Error ? error.message : "删除草稿失败，请重试。");
      });
    },
    [bridge, loadFallbackDrafts],
  );

  const searchDrafts = useCallback(
    (query: string) => {
      fallbackQuery.current = query;
      if (bridgeRef.current) {
        bridgeRef.current.searchDrafts(query);
        return;
      }
      void loadFallbackDrafts(query);
    },
    [loadFallbackDrafts],
  );

  const loadMoreDrafts = useCallback(
    (query: string) => {
      if (bridge) {
        bridge.loadMoreDrafts(query);
        return;
      }
      if (fallbackCursor) void loadFallbackDrafts(query, fallbackCursor);
    },
    [bridge, fallbackCursor, loadFallbackDrafts],
  );

  const refreshPiSession = useCallback(async () => {
    if (bridge) await bridge.refreshPiSession();
  }, [bridge]);

  const effectiveDraftsLoading = bridge
    ? bridge.draftsLoading
    : fallbackLoading || (Boolean(user) && !fallbackLoaded);

  const value = useMemo<ShellContextValue>(
    () => ({
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebar,
      commandOpen,
      setCommandOpen,
      toggleCommand,
      bridge,
      registerBridge,
      drafts: bridge?.draftsQuery === fallbackQuery.current ? bridge.drafts : fallbackDrafts,
      draftsLoading: effectiveDraftsLoading,
      draftDeleteError: bridge ? "" : draftDeleteError,
      draftsCursor: bridge?.draftsQuery === fallbackQuery.current ? bridge.draftsCursor : bridge ? null : fallbackCursor,
      isAdmin: bridge ? bridge.isAdmin : fallbackAdmin,
      currentDraftId: bridge?.currentDraftId,
      selectDraft,
      newDraft,
      pinDraft,
      deleteDraft,
      searchDrafts,
      loadMoreDrafts,
      refreshPiSession,
    }),
    [
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebar,
      commandOpen,
      toggleCommand,
      bridge,
      registerBridge,
      fallbackDrafts,
      effectiveDraftsLoading,
      draftDeleteError,
      fallbackCursor,
      fallbackAdmin,
      selectDraft,
      newDraft,
      pinDraft,
      deleteDraft,
      searchDrafts,
      loadMoreDrafts,
      refreshPiSession,
    ],
  );

  return <WorkspaceShellContext.Provider value={value}>{children}</WorkspaceShellContext.Provider>;
}

export function useWorkspaceShell() {
  const ctx = useContext(WorkspaceShellContext);
  if (!ctx) throw new Error("useWorkspaceShell 必须在 WorkspaceShellProvider 内使用");
  return ctx;
}
