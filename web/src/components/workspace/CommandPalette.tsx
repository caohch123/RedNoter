"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Compass,
  Eye,
  FileText,
  FolderHeart,
  GitCompareArrows,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PenTool,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Video,
  X,
} from "lucide-react";
import { WORKSPACE_MODULES } from "@/lib/workspace/modules";
import { creation, type Reference } from "@/lib/api/creation";
import { setCreationTheme, useCreationTheme } from "@/components/creation/CreationThemeToggle";
import { useUserPreferences } from "./UserPreferencesContext";
import { useWorkspaceShell } from "./WorkspaceShellContext";
import styles from "@/app/(workspace)/workspace/layout.module.css";

type CommandItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
};

export function CommandPalette() {
  const { commandOpen, setCommandOpen, sidebarCollapsed } = useWorkspaceShell();
  if (!commandOpen) {
    return (
      <button
        type="button"
        className={styles.cmdBtn}
        title="搜索草稿与命令 (Ctrl+K)"
        aria-label="打开命令面板"
        onClick={() => setCommandOpen(true)}
      >
        <Search size={14} aria-hidden="true" />
        {!sidebarCollapsed && (
          <>
            <span>搜索与指令</span>
            <kbd>⌘K</kbd>
          </>
        )}
      </button>
    );
  }
  return <CommandPaletteDialog />;
}

function CommandPaletteDialog() {
  const router = useRouter();
  const pathname = usePathname();
  const theme = useCreationTheme();
  const { openSettings } = useUserPreferences();
  const {
    setCommandOpen,
    toggleSidebar,
    sidebarCollapsed,
    bridge,
    drafts,
    selectDraft,
    newDraft,
  } = useWorkspaceShell();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [sourceResult, setSourceResult] = useState<{ query: string; items: Reference[]; error?: boolean }>();
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 84,
    left: 256,
    maxHeight: 520,
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceQuery = query.trim();

  useLayoutEffect(() => {
    const updatePosition = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const top = Math.max(12, Math.min(rect.top - 4, window.innerHeight - 280));
      const left = Math.max(12, Math.min(rect.right + 12, window.innerWidth - 384));
      const maxHeight = Math.max(240, window.innerHeight - top - 16);
      setPopoverPos({ top, left, maxHeight });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!sourceQuery) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void creation.references(sourceQuery, undefined, "all").then(({ items }) => {
        if (current) setSourceResult({ query: sourceQuery, items });
      }).catch(() => {
        if (current) setSourceResult({ query: sourceQuery, items: [], error: true });
      });
    }, 250);
    return () => { current = false; window.clearTimeout(timer); };
  }, [sourceQuery]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setCommandOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setCommandOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [setCommandOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const closeAnd = (fn: () => void) => () => {
      setCommandOpen(false);
      fn();
    };
    const list: CommandItem[] = [
      {
        id: "new-draft",
        group: "常用操作",
        label: "新建笔记",
        hint: "创建空白工作稿",
        icon: <Plus size={14} aria-hidden="true" />,
        run: closeAnd(newDraft),
      },
      {
        id: "toggle-sidebar",
        group: "常用操作",
        label: sidebarCollapsed ? "展开左侧边栏" : "收起左侧边栏",
        hint: "Ctrl+\\",
        icon: <PanelLeft size={14} aria-hidden="true" />,
        run: closeAnd(toggleSidebar),
      },
      {
        id: "toggle-theme",
        group: "常用操作",
        label: theme === "dark" ? "切换到浅色棉纸模式" : "切换到深色炭墨模式",
        hint: theme === "dark" ? "Warm Paper" : "Warm Charcoal",
        icon: theme === "dark" ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />,
        run: closeAnd(() => setCreationTheme(theme === "dark" ? "light" : "dark")),
      },
      {
        id: "open-settings",
        group: "常用操作",
        label: "打开工作区偏好设置",
        hint: "模板、快捷指令、常用标签",
        icon: <SlidersHorizontal size={14} aria-hidden="true" />,
        run: closeAnd(() => openSettings()),
      },
    ];

    if (bridge && pathname.startsWith("/workspace/create")) {
      list.push(
        {
          id: "toggle-brief-drawer",
          group: "创作台",
          label: bridge.briefOpen ? "收起创作 Brief 抽屉" : "打开创作 Brief 设置",
          hint: "主题、卖点、人群与仿写参考",
          icon: <SlidersHorizontal size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setBriefOpen(!bridge.briefOpen)),
        },
        {
          id: "toggle-brief-pin",
          group: "创作台",
          label: bridge.briefPinned ? "取消固定 Brief（切回极净双栏）" : "将 Brief 固定为左栏（三栏模式）",
          hint: bridge.briefPinned ? "双栏" : "三栏",
          icon: <PanelLeft size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setBriefPinned(!bridge.briefPinned)),
        },
        {
          id: "canvas-edit",
          group: "创作台",
          label: "右栏切到「稿纸编辑」",
          icon: <FileText size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setCanvasView("edit")),
        },
        {
          id: "canvas-preview",
          group: "创作台",
          label: "右栏切到「小红书仿真预览」",
          icon: <Eye size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setCanvasView("preview")),
        },
        {
          id: "canvas-diff",
          group: "创作台",
          label: "右栏切到「改动审阅 Diff」",
          hint: bridge.hasCandidate ? "有待审阅候选" : undefined,
          icon: <GitCompareArrows size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setCanvasView("diff")),
        },
        {
          id: "toggle-zen",
          group: "创作台",
          label: bridge.zenMode ? "退出画布专注全屏" : "进入画布专注全屏",
          icon: bridge.zenMode ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.setZenMode(!bridge.zenMode)),
        },
        {
          id: "quick-polish-title",
          group: "AI 快捷指令",
          label: "标题再抓人一点",
          hint: "发送给写作助手",
          icon: <Sparkles size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.sendQuickPrompt("标题再抓人一点，给出 3 个不同钩子方向并更新一版最强的。")),
        },
        {
          id: "quick-compress",
          group: "AI 快捷指令",
          label: "正文精简到 300 字内",
          hint: "发送给写作助手",
          icon: <Sparkles size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.sendQuickPrompt("把当前正文压缩到 300 字以内，保留核心卖点与自然口吻。")),
        },
        {
          id: "quick-cards",
          group: "AI 快捷指令",
          label: "为当前笔记生成 3:4 封面图",
          hint: "发送给写作助手",
          icon: <Sparkles size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.sendQuickPrompt("请结合当前笔记内容，为这篇小红书笔记设计并生成 1 张 3:4 封面图。")),
        },
        {
          id: "quick-video",
          group: "AI 快捷指令",
          label: "为当前笔记生成 5 秒竖屏短视频",
          hint: "发送给写作助手",
          icon: <Video size={14} aria-hidden="true" />,
          run: closeAnd(() => bridge.sendQuickPrompt("请结合当前笔记内容，为这篇小红书笔记设计并生成一条 5 秒 9:16 竖屏短视频。")),
        },
      );
    }

    for (const mod of WORKSPACE_MODULES) {
      const icon = mod.slug === "create"
        ? <PenTool size={14} aria-hidden="true" />
        : mod.slug === "publish"
          ? <Send size={14} aria-hidden="true" />
          : mod.slug === "topics"
            ? <Compass size={14} aria-hidden="true" />
            : <FolderHeart size={14} aria-hidden="true" />;
      list.push({
        id: `nav-${mod.slug}`,
        group: "导航",
        label: `前往 ${mod.name}`,
        hint: mod.desc,
        icon,
        run: closeAnd(() => router.push(`/workspace/${mod.slug}`)),
      });
    }

    for (const d of drafts.slice(0, 12)) {
      list.push({
        id: `draft-${d.id}`,
        group: "草稿",
        label: d.name || "未命名笔记",
        hint: d.title && d.title !== d.name ? d.title : "打开草稿",
        icon: <FileText size={14} aria-hidden="true" />,
        run: closeAnd(() => selectDraft(d.id)),
      });
    }

    return list;
  }, [
    bridge,
    drafts,
    newDraft,
    openSettings,
    pathname,
    router,
    selectDraft,
    setCommandOpen,
    sidebarCollapsed,
    theme,
    toggleSidebar,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const matched = items.filter(
      (item) => item.label.toLowerCase().includes(q)
        || (item.hint && item.hint.toLowerCase().includes(q))
        || item.group.toLowerCase().includes(q),
    );
    if (!sourceResult || sourceResult.query !== sourceQuery) return matched;
    const sources = sourceResult.items.filter((item) => item.origin).slice(0, 8).map((item): CommandItem => ({
      id: `${item.origin}-${item.id}`,
      group: item.origin === "topic" ? "话题追踪" : "素材库",
      label: item.title,
      hint: item.author || undefined,
      icon: item.origin === "topic" ? <Compass size={14} aria-hidden="true" /> : <FolderHeart size={14} aria-hidden="true" />,
      run: () => {
        setCommandOpen(false);
        router.push(`/workspace/${item.origin === "topic" ? "topics" : "assets"}?item=${encodeURIComponent(item.id)}`);
      },
    }));
    return [...matched, ...sources];
  }, [items, query, router, setCommandOpen, sourceQuery, sourceResult]);

  const clampedIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (event.key === "Enter" && filtered[clampedIndex]) {
      event.preventDefault();
      filtered[clampedIndex].run();
    }
  };

  return (
    <div
      ref={rootRef}
      className={styles.cmdAnchorWrap}
      role="dialog"
      aria-label="全局命令面板"
    >
      {sidebarCollapsed ? (
        <button
          type="button"
          className={styles.cmdBtn}
          data-active="true"
          title="搜索草稿与命令 (Ctrl+K)"
          aria-label="打开命令面板"
          onClick={() => setCommandOpen(false)}
        >
          <Search size={14} aria-hidden="true" />
        </button>
      ) : (
        <div className={styles.cmdInlineInput}>
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            placeholder="搜索草稿、话题、素材或命令…"
            maxLength={200}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
          />
          <button
            type="button"
            className={styles.cmdInlineClear}
            aria-label="关闭命令面板"
            onClick={() => setCommandOpen(false)}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        className={styles.cmdPopover}
        style={{
          top: `${popoverPos.top}px`,
          left: `${popoverPos.left}px`,
          maxHeight: `${popoverPos.maxHeight}px`,
        }}
      >
        {sidebarCollapsed && (
          <div className={styles.cmdSearchRow}>
            <Search size={15} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              placeholder="搜索草稿、话题、素材或命令…"
              maxLength={200}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleInputKeyDown}
            />
            <button type="button" className={styles.cmdCloseBtn} aria-label="关闭命令面板" onClick={() => setCommandOpen(false)}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className={styles.cmdList} role="listbox" aria-label="命令结果">
          {filtered.length === 0 ? (
            <p className={styles.cmdEmpty} role="status">{sourceResult?.query !== sourceQuery ? "正在搜索话题和素材…" : sourceResult?.error ? "暂时无法搜索话题和素材，请重试。" : "没有匹配的结果"}</p>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = idx === 0 || filtered[idx - 1].group !== item.group;
              const isSelected = idx === clampedIndex;
              return (
                <div key={item.id}>
                  {showGroup && <div className={styles.cmdGroup}>{item.group}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={styles.cmdOption}
                    data-selected={isSelected ? "true" : undefined}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.run}
                  >
                    <span className={styles.cmdOptionIcon}>{item.icon}</span>
                    <span className={styles.cmdOptionLabel}>{item.label}</span>
                    {item.hint && <span className={styles.cmdOptionHint}>{item.hint}</span>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <footer className={styles.cmdFoot}>
          <span>↑↓ 选择</span>
          <span>↵ 执行</span>
          <span>Esc 关闭</span>
        </footer>
      </div>
    </div>
  );
}
