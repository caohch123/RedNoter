"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  Cpu,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Paperclip,
  Send,
  Square,
  Video,
  X,
  Zap,
} from "lucide-react";
import { pi, type PiModel } from "@/lib/api/pi";
import { topicPlaceholder, type useComposerDraft } from "./composer-draft";
import { Markdown } from "./Markdown";
import { applyMarkdownFormat, continueMarkdownListOnEnter, type MdFormatAction } from "./markdown-composer";
import { useUserPreferences } from "@/components/workspace/UserPreferencesContext";
import { ThinkingPrismIcon } from "@/components/ui/ThinkingPrismIcon";
import { collectPastedMedia } from "./workspace-upload";
import styles from "./pi.module.css";
import shell from "../workspace.module.css";
import type { SessionPanelProps } from "./session-types";
import type { SessionSend } from "./use-session-send";
import type { SessionFiles } from "./SessionFiles";
import { queueText } from "./session-timeline";

const isImagePath = (filePath: string) => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(filePath);
const isVideoPath = (filePath: string) => /\.(mp4|webm|mov)$/i.test(filePath);

type ThinkingOption = {
  key: "low" | "medium" | "high" | "max";
  value: string;
  label: string;
  desc: string;
};

const THINKING_TIER_DESC: Record<ThinkingOption["key"], string> = {
  low: "简短构思后出稿",
  medium: "适度推敲结构与表达",
  high: "充分分析卖点与结构",
  max: "最大推理深度，质量优先",
};

function buildThinkingOptions(rawLevels: string[]): ThinkingOption[] {
  if (rawLevels.includes("medium") && (rawLevels.includes("xhigh") || rawLevels.includes("max"))) {
    const maxValue = rawLevels.includes("max") ? "max" : "xhigh";
    const lowValue = rawLevels.includes("low") ? "low" : rawLevels[0] ?? "off";
    return [
      { key: "low", value: lowValue, label: "low", desc: THINKING_TIER_DESC.low },
      { key: "medium", value: "medium", label: "medium", desc: THINKING_TIER_DESC.medium },
      { key: "high", value: "high", label: "high", desc: THINKING_TIER_DESC.high },
      { key: "max", value: maxValue, label: "max", desc: THINKING_TIER_DESC.max },
    ];
  }
  if (rawLevels.length >= 4) {
    const tail = rawLevels.slice(-4);
    const keys: ThinkingOption["key"][] = ["low", "medium", "high", "max"];
    return keys.map((key, idx) => ({
      key,
      value: tail[idx],
      label: key,
      desc: THINKING_TIER_DESC[key],
    }));
  }
  if (rawLevels.length === 3) {
    const keys: ThinkingOption["key"][] =
      rawLevels.includes("max") || rawLevels.includes("xhigh")
        ? ["low", "high", "max"]
        : ["low", "medium", "high"];
    return keys.map((key, idx) => ({
      key,
      value: rawLevels[idx],
      label: key,
      desc: THINKING_TIER_DESC[key],
    }));
  }
  return [
    { key: "low", value: rawLevels[0] ?? "off", label: "low", desc: "直接快速出稿，响应最快" },
    ...(rawLevels.length > 1
      ? [{ key: "high" as const, value: rawLevels[rawLevels.length - 1], label: "high", desc: THINKING_TIER_DESC.high }]
      : []),
  ];
}

type Draft = ReturnType<typeof useComposerDraft>;
type SetNotice = React.Dispatch<React.SetStateAction<string | null>>;

export function useSessionEditor(
  storageKey: string,
  { text, setText, generate, clearSent }: Draft,
  { collectingUpload, uploadAbort, pendingConflict }: SessionFiles,
  { fire }: SessionSend,
  setNotice: SetNotice,
) {
  const [jotting, setJotting] = useState(false);
  const [previewMd, setPreviewMd] = useState(false);
  const [failedQueueThumbs, setFailedQueueThumbs] = useState<Set<string>>(() => new Set());
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      const index = el.value.indexOf(topicPlaceholder);
      const start = index < 0 ? el.value.length : index;
      el.setSelectionRange(start, index < 0 ? start : start + topicPlaceholder.length);
      if (index < 0) el.scrollTop = el.scrollHeight;
      else {
        // Measure soft-wrapped lines as well as explicit line breaks.
        const mirror = el.cloneNode() as HTMLTextAreaElement;
        mirror.style.cssText = `position:absolute;visibility:hidden;width:${el.offsetWidth}px;height:0;min-height:0`;
        mirror.value = el.value.slice(0, index);
        el.after(mirror);
        el.scrollTop = Math.max(0, mirror.scrollHeight - el.clientHeight / 2);
        mirror.remove();
      }
    });
  }, []);

  const fillPromptToInput = useCallback((prompt: string, asBrief = false) => {
    const duplicate = (`\n\n${text}\n\n`).includes(`\n\n${prompt}\n\n`);
    const next = duplicate ? text : text ? `${text}\n\n${prompt}` : prompt;
    if (next.length > 20000) {
      setNotice("追加后超过 20000 字，请先精简输入内容。");
      return;
    }
    setText(next, generate || asBrief);
    focusComposer();
  }, [text, setText, generate, focusComposer, setNotice]);

  const submit = async (mode: "send" | "steer" | "followUp") => {
    if (collectingUpload.current || uploadAbort.current || pendingConflict) return;
    if (!text.trim()) return;
    if (generate && (text.includes(topicPlaceholder) || /^主题：[ \t]*$/m.test(text))) {
      setNotice("请先补写主题，再发送。");
      focusComposer();
      return;
    }
    const sent = await fire(text, mode, generate ? "generate" : "chat");
    if (sent) {
      clearSent();
      setPreviewMd(false);
      setJotting(false);
    }
  };

  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    const el = input.current;
    if (!pending || !el) return;
    pendingSelectionRef.current = null;
    el.focus();
    el.setSelectionRange(pending.start, pending.end);
  }, [text]);

  const runMdAction = (action: MdFormatAction) => {
    if (previewMd || !storageKey) return;
    const el = input.current;
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = applyMarkdownFormat(text, start, end, action);
    pendingSelectionRef.current = { start: next.start, end: next.end };
    setText(next.value);
  };

  return {
    jotting, setJotting, previewMd, setPreviewMd, failedQueueThumbs, setFailedQueueThumbs,
    pendingSelectionRef, input, focusComposer, fillPromptToInput, submit, runMdAction,
  };
}

export function useModelMenus(session: SessionPanelProps["session"]) {
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = useState(false);
  const modelAnchorRef = useRef<HTMLDivElement>(null);
  const thinkingAnchorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!modelMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!modelAnchorRef.current?.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog:modal")) return;
      event.preventDefault();
      setModelMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [modelMenuOpen]);

  useEffect(() => {
    if (!thinkingMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!thinkingAnchorRef.current?.contains(event.target as Node)) {
        setThinkingMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog:modal")) return;
      event.preventDefault();
      setThinkingMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [thinkingMenuOpen]);

  const currentModel = session.state?.model ?? null;
  const modelOptions = useMemo(() => {
    const base = [...session.models];
    if (currentModel && !base.some((m) => m.provider === currentModel.provider && m.id === currentModel.id)) {
      base.unshift(currentModel);
    }
    return base;
  }, [session.models, currentModel]);
  const availableLevels = session.state?.availableThinkingLevels?.length
    ? session.state.availableThinkingLevels
    : session.state?.model?.reasoning ? ["off", "high"] : ["off"];
  const supportsThinking = availableLevels.length > 1 || (availableLevels.length === 1 && availableLevels[0] !== "off");
  const thinkingOptions = buildThinkingOptions(availableLevels);
  const rawThinking = session.state?.thinkingLevel ?? availableLevels[0];
  const activeThinking = thinkingOptions.find((opt) => opt.value === rawThinking) ?? thinkingOptions[0];
  const currentThinking = activeThinking?.value ?? rawThinking;
  const thinkingActive = rawThinking !== "off";
  return {
    modelAnchorRef, modelMenuOpen, currentModel, modelOptions, setThinkingMenuOpen, setModelMenuOpen,
    thinkingAnchorRef, thinkingMenuOpen, thinkingActive, supportsThinking, activeThinking,
    currentThinking, thinkingOptions, rawThinking,
  };
}

type Editor = ReturnType<typeof useSessionEditor>;
type ComposerProps = {
  panel: SessionPanelProps;
  draft: Draft;
  editor: Editor;
  files: SessionFiles;
  menus: ReturnType<typeof useModelMenus>;
  busy: boolean;
  sending: boolean;
  showCenteredEmpty: boolean;
  setNotice: SetNotice;
};

export function SessionComposer(props: ComposerProps) {
  const { panel, editor, files, sending, showCenteredEmpty } = props;
  const { session, enabled, storageKey, generateImagePrompt, generateVideoPrompt } = panel;
  const { jotting, fillPromptToInput, setPreviewMd, setJotting, focusComposer } = editor;
  const { uploading, drawer, uploadAbort } = files;
  const { preferences } = useUserPreferences();
  const enabledQuickCommands = preferences.create.chat.quickCommands.filter((item) => item.enabled);
  const enabledStarterChips = preferences.create.chat.starterChips.filter((item) => item.enabled);
  const expanded = jotting;
  const imagePromptText = generateImagePrompt || "请结合当前笔记内容，为这篇小红书笔记生成配图。";
  const videoPromptText = generateVideoPrompt || "请结合当前笔记内容，为这篇小红书笔记生成一条 5 秒竖屏短视频。";
  return (
    <div className={styles.composeInner}>
      {(session.state?.steering.length || session.state?.followUp.length) ? <div className={styles.queue}>
        {session.state?.steering.map((item, index) => {
          const display = queueText(item);
          return <span key={`s${index}`} data-kind="steer" title={`插话 · ${display}`}>
            <span className={styles.queueText}>插话 · {display}</span>
          </span>;
        })}
        {session.state?.followUp.map((item, index) => {
          const display = queueText(item);
          return <span key={`f${index}`} data-kind="follow" title={`追加 · ${display}`}>
            <span className={styles.queueText}>追加 · {display}</span>
          </span>;
        })}
      </div> : null}

      {showCenteredEmpty && !jotting && (
        <div className={styles.emptyChips} role="group" aria-label="快速起步">
          {enabledStarterChips.map((item) => (
            <button key={item.id} type="button" data-tone={item.tone} disabled={sending} onClick={() => fillPromptToInput(item.prompt)}>{item.label}</button>
          ))}
          <button type="button" disabled={sending} onClick={() => fillPromptToInput(imagePromptText)}>
            <ImageIcon size={12} aria-hidden="true" />生成图片
          </button>
          <button type="button" disabled={sending} onClick={() => fillPromptToInput(videoPromptText)}>
            <Video size={12} aria-hidden="true" />生成视频
          </button>
        </div>
      )}

      {!showCenteredEmpty && enabled && !expanded && <div className={styles.quickChips} role="group" aria-label="快捷优化指令">
        <button type="button" disabled={sending} onClick={() => fillPromptToInput(imagePromptText)}>
          <ImageIcon size={12} aria-hidden="true" />生成图片
        </button>
        <button type="button" disabled={sending} onClick={() => fillPromptToInput(videoPromptText)}>
          <Video size={12} aria-hidden="true" />生成视频
        </button>
        {enabledQuickCommands.map((item) => <button key={item.id} type="button" disabled={sending} onClick={() => fillPromptToInput(item.prompt)}>
          {item.label}
        </button>)}
      </div>}

      {uploading && drawer !== "files" && <div className={styles.wsCard} role="status">
        <div className={styles.wsCardHead}>
          <strong>正在导入工作区资料（{uploading.completedFiles} / {uploading.totalFiles}）</strong>
          <button type="button" onClick={() => uploadAbort.current?.abort()}>取消</button>
        </div>
        <div className={styles.progressTrack}>
          <div className={styles.progressBar} style={{ width: `${uploading.totalFiles ? Math.round((uploading.completedFiles / uploading.totalFiles) * 100) : 100}%` }} />
        </div>
        {uploading.currentPath && <small className={styles.muted}>{uploading.currentPath}</small>}
      </div>}

      <div
        className={styles.composer}
        data-star-composer
        data-jotting={expanded || undefined}
        data-centered={showCenteredEmpty ? "true" : undefined}
        onKeyDown={(event) => {
          if (expanded && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setPreviewMd(false);
            setJotting(false);
          }
        }}
      >
        {!expanded && (
          <button
            type="button"
            className={styles.composerExpandBtn}
            aria-label="展开输入框"
            title="展开输入框（支持 Markdown）"
            disabled={!storageKey}
            onClick={() => {
              setPreviewMd(false);
              setJotting(true);
              focusComposer();
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
          </button>
        )}
        <MarkdownToolbar editor={editor} storageKey={storageKey} />
        <ReferenceQueue draft={props.draft} editor={editor} draftId={panel.draftId} />
        <ComposerInput {...props} />
        <ComposerBar {...props} />
      </div>
    </div>
  );
}

function MarkdownToolbar({ editor, storageKey }: { editor: Editor; storageKey: string }) {
  const { jotting: expanded, previewMd, runMdAction, setPreviewMd, focusComposer, setJotting } = editor;
  return <>
    {expanded && (
      <div className={styles.mdToolbar}>
        <div className={styles.mdTools} role="toolbar" aria-label="Markdown 格式工具栏">
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="加粗"
            title="加粗 (Ctrl/⌘+B)"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("bold")}
          >
            <Bold size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="斜体"
            title="斜体 (Ctrl/⌘+I)"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("italic")}
          >
            <Italic size={14} aria-hidden="true" />
          </button>
          <span className={styles.mdDivider} aria-hidden="true" />
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="一级标题"
            title="一级标题 (# )"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("h1")}
          >
            H1
          </button>
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="二级标题"
            title="二级标题 (## )"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("h2")}
          >
            H2
          </button>
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="三级标题"
            title="三级标题 (### )"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("h3")}
          >
            H3
          </button>
          <span className={styles.mdDivider} aria-hidden="true" />
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="无序列表"
            title="无序列表 (- )"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("ul")}
          >
            <List size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.mdToolBtn}
            aria-label="有序列表"
            title="有序列表 (1. )"
            disabled={previewMd || !storageKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runMdAction("ol")}
          >
            <ListOrdered size={15} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.mdToolbarRight}>
          <button
            type="button"
            className={styles.mdPreviewToggle}
            aria-pressed={previewMd}
            aria-label={previewMd ? "返回编辑" : "预览 Markdown"}
            title={previewMd ? "返回 Markdown 编辑" : "预览 Markdown 排版"}
            onClick={() => {
              const next = !previewMd;
              setPreviewMd(next);
              if (!next) focusComposer();
            }}
          >
            <Eye size={13} aria-hidden="true" />
            <span>{previewMd ? "编辑" : "预览"}</span>
          </button>
          <button
            type="button"
            className={styles.mdCollapseBtn}
            aria-label="收起"
            title="收起输入框 (Esc)"
            onClick={() => {
              setPreviewMd(false);
              setJotting(false);
              focusComposer();
            }}
          >
            <Minimize2 size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    )}
  </>;
}

function ReferenceQueue({ draft, editor, draftId }: { draft: Draft; editor: Editor; draftId: string }) {
  const { workspaceRefs, setWorkspaceRefs } = draft;
  const { failedQueueThumbs, setFailedQueueThumbs } = editor;
  return <>
    {workspaceRefs.length > 0 && <div className={styles.queue}>
      {workspaceRefs.map((ref) => {
        const showThumb = ref.kind !== "dir" && isImagePath(ref.path) && !failedQueueThumbs.has(ref.path);
        const fileName = ref.path.split("/").pop() || ref.path;
        if (showThumb) {
          return (
            <div key={`ws:${ref.path}`} className={styles.queueImageChip} title={ref.path}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pi.fileUrl(draftId, ref.path)}
                alt={fileName}
                className={styles.queueImageThumb}
                onError={() => {
                  setFailedQueueThumbs((prev) => new Set(prev).add(ref.path));
                }}
              />
              <button
                type="button"
                className={styles.queueImageRemove}
                aria-label={`取消引用 ${ref.path}`}
                onClick={() => setWorkspaceRefs((items) => items.filter((item) => item.path !== ref.path))}
              >
                <X size={10} />
              </button>
            </div>
          );
        }
        return (
          <span key={`ws:${ref.path}`} data-kind="ref" title={ref.path}>
            {ref.kind === "dir" ? <Folder size={11} aria-hidden="true" /> : isVideoPath(ref.path) ? <Video size={11} aria-hidden="true" /> : <FileText size={11} aria-hidden="true" />}
            {ref.kind === "dir" ? `${ref.path}/` : ref.path}
            <button type="button" aria-label={`取消引用 ${ref.path}`} onClick={() => setWorkspaceRefs((items) => items.filter((item) => item.path !== ref.path))}><X size={11} /></button>
          </span>
        );
      })}
    </div>}
  </>;
}

function handleComposerKey(event: React.KeyboardEvent<HTMLTextAreaElement>, editor: Editor, draft: Draft, busy: boolean) {
  const { jotting: expanded, setPreviewMd, setJotting, runMdAction, pendingSelectionRef, submit } = editor;
  const { text, setText } = draft;
  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (expanded && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    setPreviewMd(false);
    setJotting(false);
    return;
  }
  if (expanded && (event.ctrlKey || event.metaKey) && !event.altKey) {
    const lower = event.key.toLowerCase();
    if (lower === "b" || lower === "i") {
      event.preventDefault();
      runMdAction(lower === "b" ? "bold" : "italic");
      return;
    }
  }
  if (event.key !== "Enter" || event.shiftKey) return;
  if (expanded && !event.ctrlKey && !event.metaKey) {
    const el = event.currentTarget;
    const next = continueMarkdownListOnEnter(text, el.selectionStart, el.selectionEnd);
    if (next) {
      event.preventDefault();
      pendingSelectionRef.current = { start: next.start, end: next.end };
      setText(next.value);
    }
    return;
  }
  event.preventDefault();
  void submit(busy ? "followUp" : "send");
}

function ComposerInput({ editor, draft, files, panel: { storageKey }, showCenteredEmpty, busy, sending, setNotice }: ComposerProps) {
  const { jotting: expanded, previewMd, input } = editor;
  const { text, generate, setText } = draft;
  const { collectingUpload, uploadAbort, pendingConflict, handleCollected } = files;
  const rows = generate ? Math.min(7, Math.max(3, text.split("\n").length)) : showCenteredEmpty ? 3 : 2;
  return <>
    {expanded && previewMd ? (
      <div className={styles.mdPreview} aria-label="Markdown 预览" tabIndex={-1}>
        {text.trim() ? <Markdown text={text} /> : <p className={styles.mdPreviewEmpty}>暂无内容可预览</p>}
      </div>
    ) : (
      <textarea
        ref={input}
        value={text}
        rows={rows}
        style={{ "--composer-rows": rows } as CSSProperties}
        maxLength={20000}
        data-entry="conversation-input"
        aria-label="输入创作想法" readOnly={!storageKey}
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          const media = collectPastedMedia(event.clipboardData);
          if (!media.files.length) return;
          event.preventDefault();
          if (busy || sending || collectingUpload.current || uploadAbort.current || pendingConflict) {
            setNotice("请先完成当前操作，再粘贴图片或视频");
            return;
          }
          void handleCollected(media);
        }}
        onKeyDown={(event) => handleComposerKey(event, editor, draft, busy)} />
    )}
  </>;
}

function ComposerBar({ busy, sending, editor, draft, files, menus, panel: { session } }: ComposerProps) {
  const { uploading, fileUpload, filesInfo, setFileError, setDrawer, loadFiles, pendingConflict } = files;
  const { text } = draft;
  const { submit, jotting: expanded } = editor;
  return (
    <div className={styles.composerBar}>
      <div className={styles.composerTools} role="toolbar" aria-label="创作工具栏">
        <button
          type="button"
          className={styles.composerIconBtn}
          title="添加文件（支持文档、图片和视频，也可粘贴媒体到输入框）"
          aria-label="添加文件"
          disabled={busy || Boolean(uploading)}
          onClick={() => fileUpload.current?.click()}
        >
          <Paperclip size={15} aria-hidden="true" />
        </button>
        {(filesInfo.files.length > 0 || filesInfo.directories.length > 0) && (
          <button
            type="button"
            className={styles.composerWorkspaceBtn}
            title={`管理已导入的 ${filesInfo.files.length || filesInfo.directories.length} 项参考文件`}
            aria-label="管理已导入资料"
            onClick={() => {
              setFileError(null);
              setDrawer("files");
              void loadFiles().catch((cause) => setFileError(cause instanceof Error ? cause.message : "无法读取参考资料"));
            }}
          >
            <FolderOpen size={13} aria-hidden="true" />
            <span className={styles.wsBtnPrefix}>已导入</span>
            <span className={styles.wsBtnCount}>{filesInfo.files.length || filesInfo.directories.length}</span>
            <span className={styles.wsBtnSuffix}>项</span>
          </button>
        )}
        <span className={styles.composerDivider} aria-hidden="true" />
        <ModelMenus menus={menus} session={session} busy={busy} />
      </div>
      <div className={styles.composerActions}>
        {busy
          ? <>
            <button type="button" className={shell.quiet} disabled={!text.trim() || sending} onClick={() => void submit("steer")}><Zap size={13} />插话</button>
            <button type="button" className={shell.tonal} disabled={!text.trim() || sending} onClick={() => void submit("followUp")}><Send size={13} />追加</button>
            <button type="button" className={styles.stopCircleBtn} title="停止生成" aria-label="停止" onClick={() => void session.stop()}><Square size={12} /></button>
          </>
          : <button type="button" className={styles.sendBtn} title={expanded ? "Ctrl / ⌘ + Enter 发送 · Enter 换行" : "Enter 发送 · Shift+Enter 换行"} aria-label="发送" disabled={!text.trim() || sending || Boolean(uploading || pendingConflict) || session.status !== "ready"} onClick={() => void submit("send")}><ArrowUp size={16} aria-hidden="true" /></button>}
      </div>
    </div>
  );
}

function ModelMenus({ menus, session, busy }: Pick<ComposerProps, "menus" | "busy"> & { session: SessionPanelProps["session"] }) {
  const {
    modelAnchorRef, modelMenuOpen, currentModel, modelOptions, setThinkingMenuOpen, setModelMenuOpen,
    thinkingAnchorRef, thinkingMenuOpen, thinkingActive, supportsThinking, activeThinking,
    currentThinking, thinkingOptions, rawThinking,
  } = menus;
  return <>
    <div className={styles.modelAnchor} ref={modelAnchorRef}>
      <button
        type="button"
        className={styles.composerModelBtn}
        aria-label="写作模型"
        aria-haspopup="listbox"
        aria-expanded={modelMenuOpen}
        title={currentModel ? `切换写作模型：${currentModel.name}` : "切换写作模型"}
        disabled={busy || session.status !== "ready" || modelOptions.length === 0}
        onClick={() => {
          setThinkingMenuOpen(false);
          setModelMenuOpen((open) => !open);
        }}
      >
        <Cpu size={13} className={styles.composerModelIcon} aria-hidden="true" />
        <span className={styles.composerModelLabel}>{currentModel?.name ?? "写作模型"}</span>
        <ChevronDown size={12} className={styles.composerModelChevron} aria-hidden="true" />
      </button>
      {modelMenuOpen && modelOptions.length > 0 && (
        <div className={styles.modelMenu} role="listbox" aria-label="选择写作模型">
          {modelOptions.map((model: PiModel) => {
            const selected = Boolean(currentModel && model.provider === currentModel.provider && model.id === currentModel.id);
            return (
              <button
                key={`${model.provider}/${model.id}`}
                type="button"
                role="option"
                aria-selected={selected}
                className={styles.modelMenuItem}
                onClick={() => {
                  setModelMenuOpen(false);
                  if (!selected) void session.setModel(model.provider, model.id);
                }}
              >
                <div className={styles.modelMenuItemText}>
                  <strong>{model.name}</strong>
                  <small>{model.provider}</small>
                </div>
                {selected && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
    <div className={styles.thinkingAnchor} ref={thinkingAnchorRef}>
      <button
        type="button"
        className={styles.composerModeBtn}
        aria-haspopup="menu"
        aria-expanded={thinkingMenuOpen}
        aria-pressed={thinkingActive}
        disabled={busy || session.status !== "ready" || !supportsThinking}
        title={supportsThinking ? `当前思考档位：${activeThinking?.label ?? currentThinking}` : "当前模型不支持调整思考档位"}
        onClick={() => {
          setModelMenuOpen(false);
          setThinkingMenuOpen((open) => !open);
        }}
      >
        <ThinkingPrismIcon size={16} active={thinkingActive} className={styles.thinkingPrismIcon} />
        <span className={styles.composerModeLabel}>{supportsThinking ? (activeThinking?.label ?? currentThinking) : "不支持思考"}</span>
        {supportsThinking && <ChevronDown size={12} className={styles.composerModeChevron} aria-hidden="true" />}
      </button>
      {thinkingMenuOpen && supportsThinking && (
        <div className={styles.thinkingMenu} role="menu" aria-label="选择思考档位">
          {thinkingOptions.map((option) => {
            const checked = option.key === activeThinking?.key;
            return (
              <button
                key={option.key}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                className={styles.thinkingMenuItem}
                onClick={() => {
                  setThinkingMenuOpen(false);
                  if (option.value !== rawThinking) void session.setThinking(option.value);
                }}
              >
                <div className={styles.thinkingMenuText}>
                  <strong>{option.label}</strong>
                  {option.desc && <small>{option.desc}</small>}
                </div>
                {checked && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  </>;
}
