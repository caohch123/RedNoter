"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Eye,
  FileText,
  GitCompareArrows,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  active,
  creation,
  type CreationConfig,
  type Data,
  type Note,
  type PreviousNote,
  type Reference,
  type ReferenceMeta,
  type Run,
  type Settings,
  type Summary,
} from "@/lib/api/creation";
import { useUserPreferences } from "@/components/workspace/UserPreferencesContext";
import { useWorkspaceShell, type CanvasViewMode } from "@/components/workspace/WorkspaceShellContext";
import { EditorialToastViewport, useEditorialToast } from "@/components/workspace/editorial";
import { ExtensionGuide } from "@/components/workspace/editorial/ExtensionCapture";
import type { BriefTemplate } from "@/lib/api/preferences";
import { CanvasDiffView } from "./CanvasDiffView";
import { LibraryPicker } from "./LibraryPicker";
import { MediaCarousel, type MediaSelection } from "./MediaCarousel";
import { ResizableColumns } from "./ResizableColumns";
import { StarEffects } from "./stars/StarEffects";
import { FinalPreview } from "./FinalPreview";
import { XhsPreview } from "./XhsPreview";
import { briefPrompt } from "./pi/composer-draft";
import { PiPanel, type PiPanelHandle } from "./pi/PiPanel";
import { useCreation } from "./use-creation";
import { ConflictDialog, DraftDialog } from "./WorkspaceOverlays";
import { XhsReferenceCard } from "./XhsReferenceCard";
import styles from "./workspace.module.css";

const count = (value: string) => Array.from(value).length;
const steps = ["主题素材", "人群语气", "生成偏好"];

function ReferenceThumb({ coverUrl }: { coverUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!coverUrl || failed) {
    return (
      <span className={styles.referenceThumbFallback} aria-hidden="true">
        <FileText size={13} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={coverUrl} alt="" className={styles.referenceThumb} loading="lazy" onError={() => setFailed(true)} />
  );
}

function Field({ name, children, hint, detail }: { name: string; children: ReactNode; hint?: string; detail?: string }) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>
        {name}
        {detail && <small>{detail}</small>}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function RangeSlider({
  min,
  max,
  step = 1,
  value,
  onChange,
}: {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const progress = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  const stops = Math.round((max - min) / step) + 1;
  return (
    <div className={styles.rangeWrap} style={{ "--range-progress": progress } as CSSProperties}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        className={styles.rangeInput}
        onChange={(e) => onChange(+e.target.value)}
      />
      <div className={styles.rangeTicks} aria-hidden="true">
        {Array.from({ length: stops }, (_, idx) => {
          const stopVal = min + idx * step;
          return <span key={stopVal} className={styles.rangeTick} data-active={stopVal <= value ? "true" : "false"} />;
        })}
      </div>
    </div>
  );
}

function Choices({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <div className={styles.choices} role="group" aria-label={label}>
        {options.map((option) => (
          <button type="button" key={option} aria-pressed={value === option} onClick={() => onChange(option)}>
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

type ReferenceFields = Pick<Settings, "reference" | "referenceId" | "referenceTitle" | "referenceTags" | "referenceMeta">;
const emptyReference: ReferenceFields = { reference: "", referenceId: null, referenceTitle: "", referenceTags: [], referenceMeta: null };

const XHS_LINK_HINT_RE =
  /(?:https?:\/\/)?(?:(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item|user\/profile\/[^/\s]+)\/[a-zA-Z0-9]+|xhslink\.(?:com|cn)\/[^\s<>"，。；！？”）]+)/iu;

function containsXhsLink(text: string): boolean {
  return XHS_LINK_HINT_RE.test(text);
}

function extractDisplayBody(reference: string, referenceTitle: string): string {
  const raw = reference.trim();
  const title = referenceTitle.trim();
  if (!raw || !title || raw === title) return raw;
  if (raw.startsWith(title)) {
    const rest = raw.slice(title.length);
    if (!rest || /^\r?\n/.test(rest)) {
      const cleaned = rest.replace(/^\s+/, "").trim();
      return cleaned || raw;
    }
  }
  return raw;
}

function Brief({
  draftId,
  data,
  busy,
  generationReady,
  generationReadyReason,
  assistantWaitHint,
  hasConflict,
  config,
  runs,
  step,
  setStep,
  change,
  analyze,
  fillBrief,
  pinned,
  onTogglePin,
  onClose,
}: {
  draftId: string;
  data: Data;
  busy: boolean;
  generationReady: boolean;
  generationReadyReason?: string;
  assistantWaitHint?: string;
  hasConflict: boolean;
  config: CreationConfig | null;
  runs: Run[];
  step: number;
  setStep: (step: number) => void;
  change: (values: Partial<Settings>) => void;
  analyze: () => void;
  fillBrief: () => void;
  pinned?: boolean;
  onTogglePin?: () => void;
  onClose?: () => void;
}) {
  const { preferences, saving: savingPref, updatePreferences, openSettings } = useUserPreferences();
  const briefPrefs = preferences.create.brief;
  const scroll = useRef<HTMLDivElement>(null);
  const stepNav = useRef<HTMLDivElement>(null);
  const referenceInputRef = useRef<HTMLTextAreaElement>(null);
  const tplAnchorRef = useRef<HTMLDivElement>(null);
  const referencesBySource = useRef<Partial<Record<Settings["source"], ReferenceFields>>>({});
  const request = useRef(0);
  const hintId = useId();
  const tplNameId = useId();
  const [keyword, setKeyword] = useState("");
  const [items, setItems] = useState<Reference[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [sourceError, setSourceError] = useState("");
  const [tplOpen, setTplOpen] = useState(false);
  const [newTplName, setNewTplName] = useState("");
  const [extGuideOpen, setExtGuideOpen] = useState(false);
  const s = data.settings;
  const rewrite = s.mode === "rewrite";
  const trimmedTplName = newTplName.trim();
  const existingTpl = trimmedTplName
    ? briefPrefs.templates.find((item) => item.name.trim() === trimmedTplName)
    : undefined;
  const analysisRun = runs.findLast((run) => run.kind === "analyze" && run.reference === s.reference);
  const analysis = analysisRun?.result?.analysis;
  const analyzing = Boolean(analysisRun && active(analysisRun));
  const isWorkspaceImported = Boolean(
    analysisRun?.status === "succeeded" && (analysisRun.result?.referenceImport || analysisRun.result?.analysis?.length),
  );
  const generating = runs.some((run) => run.kind === "generate" && active(run));
  const resolveBeforeRewrite = rewrite && hasConflict;
  const reason = resolveBeforeRewrite
    ? "请先处理草稿冲突，再开始仿写"
    : !generationReady
      ? (generationReadyReason || "文字模型未配置")
      : generating
        ? "正在生成笔记"
        : assistantWaitHint
          ? assistantWaitHint
          : rewrite && !analysis?.length
            ? (s.reference.trim() ? "先解析参考笔记，再开始仿写" : "先选择或粘贴一篇参考笔记")
            : "";
  const sourceNames = { tracked: "从追踪选取", paste: "粘贴笔记", keyword: "关键词" } as const;
  const sourceKeys = Object.keys(sourceNames) as Settings["source"][];
  const activeSourceIndex = Math.max(0, sourceKeys.indexOf(s.source));
  const setReference = (item: Reference) =>
    change({
      referenceId: item.id,
      referenceTitle: item.title,
      reference: item.body,
      referenceTags: item.tags,
      referenceMeta: item.meta ?? null,
    });

  const resolvedTrackedMeta = useMemo<ReferenceMeta | null>(() => {
    if (s.referenceMeta) return s.referenceMeta;
    if (!s.referenceId && !s.reference.trim()) return null;
    const rawId = s.referenceId ?? "";
    const matched = items.find((i) => i.id === rawId || rawId === `topic:${i.id}` || rawId === `material:${i.id}`);
    if (matched?.meta) return matched.meta;
    return {
      platform: "xiaohongshu",
      noteId: rawId.slice(0, 64),
      url: matched?.source?.url ?? "",
      noteType: matched?.kind === "video" ? "video" : "image",
      author: matched?.author ?? "",
      publishedAt: "",
      likes: matched?.likes ?? null,
      favorites: null,
      comments: null,
      shares: null,
      images: matched?.coverUrl ? [{ url: matched.coverUrl, sig: "local-topic-media", role: "cover" }] : [],
    };
  }, [s.referenceMeta, s.referenceId, s.reference, items]);

  function updatePlainReference(value: string) {
    const tags = Array.from(value.matchAll(/#([^#\s][^#\s]{0,29})/gu), (match) => match[1]).slice(0, 10);
    change({
      reference: value,
      referenceTitle: value.split("\n")[0].slice(0, 200),
      ...(value.trim() ? {} : { referenceMeta: null, referenceId: null }),
      ...(tags.length || !s.referenceMeta ? { referenceTags: tags } : {}),
    });
  }

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [step, rewrite]);

  useEffect(() => {
    if (!tplOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!tplAnchorRef.current?.contains(event.target as Node)) setTplOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTplOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tplOpen]);

  function applyBriefTemplate(tpl: BriefTemplate) {
    change({
      mode: tpl.mode,
      topic: tpl.topic,
      category: tpl.category,
      facts: tpl.facts,
      audience: tpl.audience,
      tone: tpl.tone,
      length: tpl.length,
      titleStyle: tpl.titleStyle,
      tagCount: tpl.tagCount,
      emoji: tpl.emoji,
      instructions: tpl.instructions,
      angle: tpl.angle,
      intensity: tpl.intensity,
      keepHook: tpl.keepHook,
      keepParagraphs: tpl.keepParagraphs,
      keepTags: tpl.keepTags,
    });
    setTplOpen(false);
  }

  async function saveCurrentAsTemplate() {
    const name = newTplName.trim();
    if (!name || savingPref) return;
    const baseFields = {
      name,
      mode: s.mode,
      topic: s.topic,
      category: s.category,
      facts: s.facts,
      audience: s.audience,
      tone: s.tone,
      length: s.length,
      titleStyle: s.titleStyle,
      tagCount: s.tagCount,
      emoji: s.emoji,
      instructions: s.instructions,
      angle: s.angle,
      intensity: s.intensity,
      keepHook: s.keepHook,
      keepParagraphs: s.keepParagraphs,
      keepTags: s.keepTags,
    };
    const ok = await updatePreferences((prev) => {
      const currentList = prev.create.brief.templates;
      const match = currentList.find((item) => item.name.trim() === name);
      if (!match && currentList.length >= 30) return prev;
      const templates = match
        ? currentList.map((item) => (item.id === match.id ? { ...baseFields, id: match.id } : item))
        : [...currentList, { ...baseFields, id: `tpl-${crypto.randomUUID().slice(0, 8)}` }];
      return {
        ...prev,
        create: {
          ...prev.create,
          brief: {
            ...prev.create.brief,
            templates,
          },
        },
      };
    });
    if (ok) setNewTplName("");
  }

  const categoryList = [...new Set([...briefPrefs.options.categories, ...(s.category ? [s.category] : [])])];
  const audienceList = briefPrefs.options.audiences;
  const toneList = [...new Set([...briefPrefs.options.tones, ...(s.tone ? [s.tone] : [])])];
  const titleStyleList = [...new Set([...briefPrefs.options.titleStyles, ...(s.titleStyle ? [s.titleStyle] : [])])];
  const angleList = [...new Set([...briefPrefs.options.angles, ...(s.angle ? [s.angle] : [])])];

  function navigateStep(index: number) {
    setStep(index);
    stepNav.current?.scrollIntoView({ block: "nearest" });
  }

  function resetLookup() {
    request.current += 1;
    setSourceBusy(false);
    setItems([]);
    setNextCursor(null);
    setSourceError("");
  }

  const lookup = useCallback(async (value?: string, cursor?: string) => {
    const id = ++request.current;
    setSourceBusy(true);
    setSourceError("");
    try {
      const page = await creation.references(value, cursor, "topics");
      if (request.current !== id) return;
      setItems((before) => (cursor ? [...before, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      if (!page.items.length && !cursor) setSourceError("没有找到追踪笔记，可以换个关键词或直接粘贴。");
    } catch (error) {
      if (request.current === id) setSourceError(error instanceof Error ? error.message : "暂时无法读取参考笔记");
    } finally {
      if (request.current === id) setSourceBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!rewrite || s.source !== "tracked" || !config?.sources.topics) return;
    const timer = window.setTimeout(() => {
      void lookup();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [rewrite, s.source, config?.sources.topics, lookup]);

  return (
    <>
      <header className={styles.panelHead}>
        <h2 tabIndex={-1} data-entry="brief">
          <SlidersHorizontal size={15} aria-hidden="true" />
          创作 Brief
        </h2>
        <div className={styles.panelHeadActions}>
          <div className={styles.templateAnchor} ref={tplAnchorRef}>
            <button
              type="button"
              className={styles.link}
              disabled={busy}
              aria-expanded={tplOpen}
              aria-controls={tplOpen ? "brief-templates-popover" : undefined}
              onClick={() => setTplOpen((v) => !v)}
            >
              <LayoutTemplate size={13} aria-hidden="true" />
              模板
            </button>
            {tplOpen && (
              <div id="brief-templates-popover" role="region" aria-label="创作模板" className={styles.templatePopover}>
                <div className={styles.templatePopoverHead}>
                  <strong>创作模板</strong>
                  <button
                    type="button"
                    className={styles.templateManageLink}
                    onClick={() => {
                      setTplOpen(false);
                      openSettings({ module: "create", subTab: "brief" });
                    }}
                  >
                    管理
                  </button>
                </div>
                {briefPrefs.templates.length > 0 ? (
                  <div className={styles.templateList}>
                    {briefPrefs.templates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className={styles.templateEntry}
                        onClick={() => applyBriefTemplate(tpl)}
                      >
                        <span>{tpl.name}</span>
                        <small>{tpl.mode === "rewrite" ? "仿写" : "原创"}</small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={styles.muted}>暂无保存的模板。</p>
                )}
                <form
                  className={styles.templateSaveForm}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveCurrentAsTemplate();
                  }}
                >
                  <div className={styles.templateSaveHead}>
                    <label htmlFor={tplNameId} className={styles.templateSaveLabel}>
                      将当前 Brief 存为模板
                    </label>
                    <small className={styles.templateModeBadge}>{rewrite ? "参考仿写" : "原创"}</small>
                  </div>
                  <div className={styles.templateSaveRow}>
                    <input
                      id={tplNameId}
                      maxLength={40}
                      placeholder="输入模板名称"
                      value={newTplName}
                      onChange={(e) => setNewTplName(e.target.value)}
                    />
                    <button
                      type="submit"
                      className={styles.templateSaveBtn}
                      title={existingTpl ? `将覆盖已有模板「${existingTpl.name}」` : "将当前 Brief 存为模板"}
                      disabled={!trimmedTplName || savingPref || (!existingTpl && briefPrefs.templates.length >= 30)}
                    >
                      {existingTpl ? "更新模板" : "存为模板"}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
          {onTogglePin && (
            <button
              type="button"
              className={styles.iconBtn}
              aria-pressed={pinned}
              title={pinned ? "取消固定为左栏（切回极净双栏）" : "固定为左栏（三栏模式）"}
              aria-label={pinned ? "取消固定左栏" : "固定为左栏"}
              onClick={onTogglePin}
            >
              {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
            </button>
          )}
          {onClose && !pinned && (
            <button type="button" className={styles.dialogClose} title="关闭 Brief 抽屉" aria-label="关闭 Brief 抽屉" onClick={onClose}>
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      <div className={styles.panelBody} ref={scroll}>
        <fieldset disabled={busy} className={`${styles.form} ${styles.briefForm}`}>
          <div
            className={styles.switch}
            aria-label="创作模式"
            role="group"
            style={{ "--seg-count": 2, "--seg-index": rewrite ? 1 : 0 } as CSSProperties}
          >
            <span className={styles.glassThumb} aria-hidden="true" />
            <button type="button" aria-pressed={!rewrite} onClick={() => change({ mode: "original" })}>
              原创
            </button>
            <button type="button" aria-pressed={rewrite} onClick={() => change({ mode: "rewrite" })}>
              参考仿写
            </button>
          </div>
          {rewrite ? (
            <>
              <div className={styles.field}>
                <span>爆款笔记来源</span>
                <div
                  className={styles.switch}
                  role="group"
                  aria-label="参考来源"
                  style={{ "--seg-count": sourceKeys.length, "--seg-index": activeSourceIndex } as CSSProperties}
                >
                  <span className={styles.glassThumb} aria-hidden="true" />
                  {sourceKeys.map((source) => (
                    <button
                      type="button"
                      key={source}
                      aria-pressed={s.source === source}
                      onClick={() => {
                        if (source === s.source) return;
                        const { reference, referenceId, referenceTitle, referenceTags, referenceMeta } = s;
                        referencesBySource.current[s.source] = { reference, referenceId, referenceTitle, referenceTags, referenceMeta };
                        change({ source, ...(referencesBySource.current[source] ?? emptyReference) });
                        resetLookup();
                      }}
                    >
                      {sourceNames[source]}
                    </button>
                  ))}
                </div>
              </div>
              {s.source === "paste" ? (
                <div className={styles.field}>
                  <div className={styles.xhsFieldHead}>
                    <span className={styles.fieldLabel}>参考笔记</span>
                    {!s.referenceMeta && s.reference.trim() && isWorkspaceImported && (
                      <span className={styles.xhsImportedBadge}>
                        <Check size={11} aria-hidden="true" />
                        已导入工作区
                      </span>
                    )}
                  </div>
                  {s.referenceMeta ? (
                    <XhsReferenceCard
                      draftId={draftId}
                      meta={s.referenceMeta}
                      title={s.referenceTitle}
                      body={extractDisplayBody(s.reference, s.referenceTitle)}
                      tags={s.referenceTags}
                      variant="compact"
                      disabled={busy}
                      hideManualImport
                      workspaceImported={isWorkspaceImported}
                      onClear={() => {
                        change(emptyReference);
                        queueMicrotask(() => referenceInputRef.current?.focus());
                      }}
                    />
                  ) : (
                    <div className={styles.xhsSmartInput}>
                      <textarea
                        ref={referenceInputRef}
                        data-entry="reference"
                        aria-label="参考笔记正文"
                        rows={4}
                        maxLength={8000}
                        placeholder="粘贴参考笔记正文"
                        value={s.reference}
                        disabled={busy}
                        onChange={(event) => updatePlainReference(event.target.value)}
                      />
                      <div className={styles.xhsSmartFoot}>
                        <span className={styles.xhsFormatHint}>{containsXhsLink(s.reference) ? "参考正文请先在小红书采集，再从话题追踪引用。" : "使用小红书笔记作为参考？"}</span>
                        <button type="button" className={styles.xhsParseBtn} onClick={() => setExtGuideOpen(true)}>扩展采集指南</button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {!config?.sources.topics && <p className={styles.muted}>话题追踪尚未接入，可切换到「粘贴笔记」。</p>}
                  {s.source === "keyword" && (
                    <div className={styles.send}>
                      <input
                        data-entry="keyword"
                        aria-label="话题关键词"
                        maxLength={200}
                        placeholder="输入话题关键词"
                        value={keyword}
                        onChange={(e) => {
                          setKeyword(e.target.value);
                          resetLookup();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing && keyword.trim() && config?.sources.topics && !sourceBusy) {
                            void lookup(keyword.trim());
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={sourceBusy || !config?.sources.topics || !keyword.trim()}
                        onClick={() => void lookup(keyword.trim())}
                      >
                        匹配
                      </button>
                    </div>
                  )}
                  {(s.source === "tracked" ? items.slice(0, 3) : items).map((item) => (
                    <button
                      type="button"
                      className={`${styles.reference} ${styles.referenceRow}`}
                      key={item.id}
                      aria-pressed={s.referenceId === item.id}
                      onClick={() => setReference(item)}
                    >
                      <ReferenceThumb coverUrl={item.coverUrl} />
                      <span className={styles.referenceTitle}>{item.title}</span>
                    </button>
                  ))}
                  {s.source === "keyword" && nextCursor && (
                    <button type="button" disabled={sourceBusy} onClick={() => void lookup(keyword.trim(), nextCursor)}>
                      加载更多
                    </button>
                  )}
                  {sourceError && (
                    <p role="status" className={styles.muted}>
                      {sourceError}
                    </p>
                  )}
                  {resolvedTrackedMeta && (
                    <XhsReferenceCard
                      draftId={draftId}
                      meta={resolvedTrackedMeta}
                      title={s.referenceTitle}
                      body={extractDisplayBody(s.reference, s.referenceTitle)}
                      tags={s.referenceTags}
                      variant="compact"
                      disabled={busy}
                      hideManualImport
                      workspaceImported={isWorkspaceImported}
                      onClear={() => change(emptyReference)}
                    />
                  )}
                  {s.source === "tracked" && (
                    <Link href="/workspace/topics" className={styles.inlineLink}>
                      去话题追踪挑更多
                    </Link>
                  )}
                </>
              )}
              <button
                type="button"
                className={styles.tonal}
                disabled={!s.reference.trim() || !config?.active.text || analyzing}
                onClick={analyze}
              >
                {analyzing ? (
                  <>
                    <Loader2 size={15} className={styles.xhsSpin} aria-hidden="true" />
                    正在解析并导入工作区…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} aria-hidden="true" />
                    {analysis ? "重新解析参考结构" : "解析参考结构"}
                  </>
                )}
              </button>
              {analysisRun?.result?.referenceImport?.piNotice && (
                <div className={styles.xhsErrorBox} role="status">{analysisRun.result.referenceImport.piNotice}</div>
              )}
              {analysisRun?.status === "failed" && analysisRun.error && (
                <div className={styles.xhsErrorBox} role="alert">
                  {analysisRun.error}
                </div>
              )}
              {analysis && (
                <div className={styles.structure}>
                  <strong>结构解析结果</strong>
                  <p>{s.referenceTitle}</p>
                  <dl className={styles.analysis}>
                    {analysis.map((item, i) => (
                      <div key={i}>
                        <dt>{item.label}</dt>
                        <dd>{item.detail}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              <div className={styles.field}>
                <span>改写要求</span>
                {([
                  ["keepHook", "保留开篇钩子节奏"],
                  ["keepParagraphs", "保留正文分段结构"],
                  ["keepTags", "沿用原标签组合"],
                ] as const).map(([key, label]) => (
                  <label key={key} className={styles.checkbox}>
                    <input type="checkbox" checked={s[key]} onChange={(e) => change({ [key]: e.target.checked })} />
                    {label}
                  </label>
                ))}
              </div>
              <Choices label="换什么角度" options={angleList} value={s.angle} onChange={(angle) => change({ angle })} />
              <Field name={`改写力度 · ${s.intensity < 45 ? "轻度改写" : s.intensity > 75 ? "深度改写" : "中度改写"}`}>
                <RangeSlider min={20} max={100} step={10} value={s.intensity} onChange={(intensity) => change({ intensity })} />
              </Field>
              <Field name="新稿主题（选填）">
                <input maxLength={200} placeholder="这次想写什么？" value={s.topic} onChange={(e) => change({ topic: e.target.value })} />
              </Field>
              <Field name="可用事实与素材（选填）">
                <textarea rows={3} maxLength={8000} placeholder="每行写一条已确认的信息" value={s.facts} onChange={(e) => change({ facts: e.target.value })} />
              </Field>
              <Field name="补充要求">
                <textarea rows={2} maxLength={2000} placeholder="例如：从日常通勤的角度写" value={s.instructions} onChange={(e) => change({ instructions: e.target.value })} />
              </Field>
            </>
          ) : (
            <>
              <div className={styles.steps} ref={stepNav} role="group" aria-label="原创设置步骤">
                {steps.map((name, index) => (
                  <button type="button" key={name} aria-current={index === step ? "step" : undefined} onClick={() => navigateStep(index)}>
                    {name}
                  </button>
                ))}
              </div>
              {step === 0 && (
                <>
                  <Field name="商品或主题">
                    <div className={styles.topicInputWrap}>
                      <input
                        data-entry="topic"
                        maxLength={200}
                        placeholder="例如：轻量通勤托特包"
                        value={s.topic}
                        onChange={(e) => change({ topic: e.target.value })}
                      />
                    </div>
                  </Field>
                  <Field name="类目">
                    <select value={s.category} onChange={(e) => change({ category: e.target.value })}>
                      <option value="">请选择（选填）</option>
                      {categoryList.map((group) => (
                        <option key={group}>{group}</option>
                      ))}
                    </select>
                  </Field>
                  <Field name="核心卖点">
                    <textarea
                      rows={4}
                      maxLength={8000}
                      placeholder={"能装下 13 寸电脑\n内袋分区清楚"}
                      value={s.facts}
                      onChange={(e) => change({ facts: e.target.value })}
                    />
                  </Field>
                  <Link href="/workspace/assets" className={styles.inlineLink}>
                    去素材库挑一条卖点文案
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </>
              )}
              {step === 1 && (
                <>
                  <Field name="目标人群">
                    <input maxLength={100} placeholder="例如：早八打工人" value={s.audience} onChange={(e) => change({ audience: e.target.value })} />
                  </Field>
                  <Choices label="快捷人群" options={audienceList} value={s.audience} onChange={(audience) => change({ audience })} />
                  <Choices label="语气" options={toneList} value={s.tone} onChange={(tone) => change({ tone })} />
                  <Field name="篇幅倾向">
                    <select value={s.length} onChange={(e) => change({ length: e.target.value as Settings["length"] })}>
                      <option value="short">短笔记（约 250 字）</option>
                      <option value="standard">标准（400–600 字）</option>
                      <option value="long">长文（约 800 字）</option>
                    </select>
                  </Field>
                </>
              )}
              {step === 2 && (
                <>
                  <Choices label="标题风格" options={titleStyleList} value={s.titleStyle} onChange={(titleStyle) => change({ titleStyle })} />
                  <Field name={`标签数量 ${s.tagCount} 个`}>
                    <RangeSlider min={3} max={10} value={s.tagCount} onChange={(tagCount) => change({ tagCount })} />
                  </Field>
                  <label className={styles.checkbox}>
                    <input type="checkbox" checked={s.emoji} onChange={(e) => change({ emoji: e.target.checked })} />
                    加入适量 emoji
                  </label>
                  <Field name="补充要求">
                    <textarea
                      rows={4}
                      maxLength={2000}
                      placeholder="例如：结尾加一个使用场景提问"
                      value={s.instructions}
                      onChange={(e) => change({ instructions: e.target.value })}
                    />
                  </Field>
                </>
              )}
            </>
          )}
        </fieldset>
      </div>
      <footer className={styles.briefFoot}>
        {!rewrite && (
          <div className={styles.stepActions}>
            {step > 0 ? (
              <button type="button" className={styles.quiet} disabled={busy} onClick={() => navigateStep(step - 1)}>
                <ChevronLeft size={14} />
                上一步
              </button>
            ) : (
              <button type="button" className={styles.quiet} disabled={busy} onClick={() => navigateStep(2)}>
                跳到生成偏好
              </button>
            )}
            {step < 2 && (
              <button type="button" className={styles.quiet} disabled={busy} onClick={() => navigateStep(step + 1)}>
                下一步
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        )}
        {reason && (
          <p id={hintId} className={styles.actionHint} role={generating ? "status" : undefined}>
            {reason}
          </p>
        )}
        <button
          type="button"
          className={styles.berryActionBtn}
          disabled={busy || (Boolean(reason) && !resolveBeforeRewrite)}
          aria-describedby={reason ? hintId : undefined}
          onClick={fillBrief}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M10.5 2.5C10.9 7.2 12.1 8.4 16.8 8.8C12.1 9.2 10.9 10.4 10.5 15.1C10.1 10.4 8.9 9.2 4.2 8.8C8.9 8.4 10.1 7.2 10.5 2.5Z" />
            <path d="M18.2 13.5C18.45 15.7 19.05 16.3 21.2 16.55C19.05 16.8 18.45 17.4 18.2 19.6C17.95 17.4 17.35 16.8 15.2 16.55C17.35 16.3 17.95 15.7 18.2 13.5Z" />
            <path d="M6.2 16.2C6.38 17.65 6.8 18.08 8.25 18.25C6.8 18.42 6.38 18.85 6.2 20.3C6.02 18.85 5.6 18.42 4.15 18.25C5.6 18.08 6.02 17.65 6.2 16.2Z" />
          </svg>
          填入对话框
        </button>
      </footer>
      {extGuideOpen && <ExtensionGuide mode="drawer" onClose={() => setExtGuideOpen(false)} />}
    </>
  );
}

function Editor({
  data,
  savedNote,
  savedAt,
  previousNote,
  busy,
  state,
  named,
  retrySave,
  final,
  runs,
  hasCandidate,
  onApplyRun,
  onRevertText,
  viewMode,
  onViewModeChange,
  zenMode,
  onToggleZen,
  edit,
  upload,
  uploadImages,
  onImportLibraryImages,
  save,
  check,
  regenerate,
  canRegenerate,
  regenerateHint,
  canCover,
  coverHint,
  quickCover,
  media,
  selection,
  select,
  reopenConflict,
}: {
  data: Data;
  savedNote?: Note | null;
  savedAt?: string | null;
  previousNote?: PreviousNote | null;
  busy: boolean;
  state: string;
  named: boolean;
  retrySave: () => void;
  final: boolean;
  runs: Run[];
  hasCandidate: boolean;
  onApplyRun: (run: Run) => Promise<boolean>;
  onRevertText: () => Promise<boolean>;
  viewMode: CanvasViewMode;
  onViewModeChange: (mode: CanvasViewMode) => void;
  zenMode: boolean;
  onToggleZen: () => void;
  edit: (data: Partial<Data>) => void;
  upload: (file: File) => void;
  uploadImages: (files: File[]) => void;
  onImportLibraryImages?: (materialIds: string[]) => Promise<void>;
  save: () => void;
  check: () => void;
  regenerate: () => void;
  canRegenerate: boolean;
  regenerateHint?: string;
  canCover: boolean;
  coverHint?: string;
  quickCover: () => void;
  media?: ReactNode;
  selection: MediaSelection;
  select: (selection: MediaSelection) => void;
  reopenConflict?: () => void;
}) {
  const { preferences } = useUserPreferences();
  const canvasPrefs = preferences.create.canvas;
  const [tag, setTag] = useState("");
  const [tagHint, setTagHint] = useState("");
  const [copiedNote, setCopiedNote] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const availablePresetTags = canvasPrefs.presetTags.filter((item) => !data.tags.includes(item));
  const missing =
    !data.title.trim() && !data.body.trim()
      ? "填写标题和正文后即可定稿"
      : !data.title.trim()
        ? "还需要填写标题"
        : !data.body.trim()
          ? "还需要填写正文"
          : "";
  const saveStatus = state === "已保存"
    ? (named ? "已自动保存" : "命名后加入草稿")
    : state === "未保存" ? "保存失败" : state === "待保存" ? "等待保存…" : state;
  const segIndex = viewMode === "edit" ? 0 : viewMode === "preview" ? 1 : 2;
  const hasFormattingTools = canvasPrefs.emojis.length > 0 || canvasPrefs.snippets.length > 0;

  async function copyFullNote() {
    const tagLine = data.tags.length ? `\n\n${data.tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}` : "";
    const text = `${data.title.trim()}\n\n${data.body.trim()}${tagLine}`.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 1600);
    } catch {
      /* Ignore clipboard refusal */
    }
  }

  return (
    <>
      <header className={styles.panelHead}>
        <div className={styles.artifactTitleGroup}>
          <h2 tabIndex={-1} data-entry="editor">
            <FileText size={15} aria-hidden="true" />
            <span data-star-title className={styles.foilTitle}><b>稿纸画布</b></span>
          </h2>
        </div>

        <div className={styles.panelHeadActions}>
          <div
            className={styles.modeSegment}
            role="group"
            aria-label="画布视图"
            style={{ "--seg-count": 3, "--seg-index": segIndex } as CSSProperties}
          >
            <span className={styles.glassThumb} aria-hidden="true" />
            <button type="button" aria-pressed={viewMode === "edit"} onClick={() => onViewModeChange("edit")}>
              稿纸
            </button>
            <button type="button" aria-pressed={viewMode === "preview"} onClick={() => onViewModeChange("preview")}>
              <Eye size={12} aria-hidden="true" />
              预览
            </button>
            <button type="button" aria-pressed={viewMode === "diff"} onClick={() => onViewModeChange("diff")}>
              <GitCompareArrows size={12} aria-hidden="true" />
              审阅
              {hasCandidate && <span className={styles.candidateDot} aria-label="有待审阅的改稿" />}
            </button>
          </div>

          <button
            type="button"
            className={styles.iconBtn}
            title="一键复制小红书发布文案"
            aria-label="复制完整文案"
            disabled={!data.title.trim() && !data.body.trim()}
            onClick={() => void copyFullNote()}
          >
            {copiedNote ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className={styles.iconBtn}
            aria-pressed={zenMode}
            title={zenMode ? "退出全屏专注" : "全屏专注画布"}
            aria-label={zenMode ? "退出全屏专注" : "全屏专注画布"}
            onClick={onToggleZen}
          >
            {zenMode ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <div className={`${styles.panelBody} ${styles.artifactBody}`} data-star-sheet data-zen={zenMode ? "true" : undefined}>
        {viewMode === "preview" ? (
          <XhsPreview data={data} />
        ) : viewMode === "diff" ? (
          <CanvasDiffView
            runs={runs}
            currentNote={{ title: data.title, body: data.body, tags: data.tags }}
            savedNote={savedNote}
            savedAt={savedAt}
            previousNote={previousNote}
            busy={busy}
            onApply={onApplyRun}
            onRevertText={onRevertText}
            onBackToEdit={() => onViewModeChange("edit")}
          />
        ) : (
          <fieldset disabled={busy} className={`${styles.form} ${styles.editorForm}`}>
            <MediaCarousel
              data={data}
              selection={selection}
              select={select}
              edit={edit}
              upload={upload}
              uploadImages={uploadImages}
              onImportLibraryImages={onImportLibraryImages}
              canCover={canCover}
              coverHint={coverHint}
              quickCover={quickCover}
            >
              {media}
            </MediaCarousel>

            <div className={styles.manuscriptSheet}>
              <label className={styles.docField}>
                <span className={styles.docFieldHead}>
                  <span>标题</span>
                  <small data-star-count>{count(data.title)}/20</small>
                </span>
                <div className={styles.docTitleRow}>
                  <input
                    className={styles.docTitle}
                    data-entry="title"
                    value={data.title}
                    onChange={(e) => edit({ title: Array.from(e.target.value).slice(0, 20).join("") })}
                  />
                </div>
              </label>

              <label className={styles.docField}>
                <span className={styles.docFieldHead}>
                  <span>正文</span>
                  <small data-star-count>{count(data.body)} 字</small>
                </span>
                <textarea
                  className={styles.docBody}
                  data-star-body
                  ref={body}
                  rows={10}
                  maxLength={12000}
                  value={data.body}
                  onChange={(e) => edit({ body: e.target.value })}
                />
              </label>

              {hasFormattingTools && (
                <div className={styles.manuscriptTools}>
                  <div className={styles.toolsDrawerBody}>
                    {canvasPrefs.emojis.length > 0 && (
                      <div className={`${styles.choices} ${styles.emoji}`} role="group" aria-label="插入 emoji">
                        {canvasPrefs.emojis.map((emoji) => (
                          <button
                            type="button"
                            aria-label={`插入 ${emoji}`}
                            key={emoji}
                            onClick={() => {
                              const start = body.current?.selectionStart ?? data.body.length;
                              const end = body.current?.selectionEnd ?? start;
                              const value = data.body.slice(0, start) + emoji + data.body.slice(end);
                              if (value.length <= 12000) edit({ body: value });
                              requestAnimationFrame(() => {
                                body.current?.focus();
                                body.current?.setSelectionRange(start + emoji.length, start + emoji.length);
                              });
                            }}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                    {canvasPrefs.snippets.length > 0 && (
                      <div className={styles.snippetRow} role="group" aria-label="插入常用片段">
                        <span className={styles.snippetLabel}>常用片段</span>
                        {canvasPrefs.snippets.map((snip) => (
                          <button
                            key={snip.id}
                            type="button"
                            className={styles.snippetBtn}
                            title={snip.content}
                            onClick={() => {
                              const start = body.current?.selectionStart ?? data.body.length;
                              const end = body.current?.selectionEnd ?? start;
                              const before = data.body.slice(0, start);
                              const after = data.body.slice(end);
                              const needGapBefore = before.trim().length > 0 && !before.endsWith("\n") ? "\n\n" : "";
                              const needGapAfter = after.trim().length > 0 && !after.startsWith("\n") ? "\n\n" : "";
                              const insert = `${needGapBefore}${snip.content}${needGapAfter}`;
                              const nextValue = before + insert + after;
                              if (nextValue.length <= 12000) edit({ body: nextValue });
                              requestAnimationFrame(() => {
                                body.current?.focus();
                                body.current?.setSelectionRange(start + insert.length, start + insert.length);
                              });
                            }}
                          >
                            + {snip.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className={styles.tagSection}>
                <span className={styles.docFieldHead}>
                  <span>话题标签</span>
                  <small>{data.tags.length}/10</small>
                </span>
                {data.tags.length > 0 && (
                  <div className={styles.tagCloud}>
                    {data.tags.map((value, index) => (
                      <button
                        key={`${value}-${index}`}
                        type="button"
                        className={styles.tagPill}
                        aria-label={`移除标签 ${value}`}
                        onClick={() => edit({ tags: data.tags.filter((_, i) => i !== index) })}
                      >
                        #{value}
                        <X size={12} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
                <form
                  className={styles.send}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = tag.trim().replace(/^#+\s*/, "");
                    if (!value) return;
                    if (data.tags.includes(value)) {
                      setTagHint(`标签「#${value}」已存在`);
                      return;
                    }
                    if (data.tags.length < 10) {
                      edit({ tags: [...data.tags, value] });
                      setTag("");
                      setTagHint("");
                    }
                  }}
                >
                  <input
                    aria-label="添加标签"
                    maxLength={30}
                    value={tag}
                    placeholder="添加话题标签，如：通勤好物"
                    onChange={(e) => {
                      setTag(e.target.value);
                      if (tagHint) setTagHint("");
                    }}
                  />
                  <button type="submit" disabled={!tag.trim() || data.tags.length >= 10}>
                    添加
                  </button>
                </form>
                {availablePresetTags.length > 0 && data.tags.length < 10 && (
                  <div className={styles.presetTagRow} role="group" aria-label="常用标签快速添加">
                    {availablePresetTags.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={styles.presetTagBtn}
                        onClick={() => {
                          if (data.tags.length < 10 && !data.tags.includes(preset)) {
                            edit({ tags: [...data.tags, preset] });
                            setTagHint("");
                          }
                        }}
                      >
                        + #{preset}
                      </button>
                    ))}
                  </div>
                )}
                {tagHint && (
                  <small className={styles.actionHint} role="status">
                    {tagHint}
                  </small>
                )}
              </div>
            </div>
          </fieldset>
        )}
      </div>

      <footer className={styles.editorFoot}>
        {(reopenConflict || saveStatus || missing) && (
          <div className={styles.saveInfo} data-star-seal>
            {reopenConflict ? (
              <button type="button" className={styles.conflictChip} onClick={reopenConflict}>
                待处理冲突
              </button>
            ) : (
              <span className={styles.saveStatus} data-save-error={state === "未保存"} role="status">
                {named && state === "已保存" && <Check size={13} aria-hidden="true" />}
                {saveStatus}
                {state === "未保存" && <button type="button" disabled={busy} onClick={retrySave}>重试</button>}
              </span>
            )}
            {missing && <p className={styles.actionHint} id={hintId}>{missing}</p>}
            <div className={styles.sealRow} aria-hidden="true">
              <span data-star-save>
                {state === "已保存" && <Check size={13} strokeWidth={1.75} />}
                {state}
              </span>
              <span data-seal-art />
              <span data-star-count>{count(data.body)} 字</span>
            </div>
          </div>
        )}
        <div className={styles.editorActions}>
          <button type="button" className={styles.quiet} disabled={busy || !canRegenerate} title={regenerateHint} onClick={regenerate}>
            <RotateCcw size={14} aria-hidden="true" />
            重新生成
          </button>
          <button type="button" className={styles.quiet} disabled={busy} onClick={save}>
            <Bookmark size={14} aria-hidden="true" />
            保存版本
          </button>
          <button
            type="button"
            className={final ? styles.tonal : styles.primary}
            disabled={busy || Boolean(missing)}
            aria-describedby={missing ? hintId : undefined}
            onClick={check}
          >
            进入定稿
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </footer>
    </>
  );
}

type OpenDraft = { name: string } | { id: string };
type DraftPrompt = { kind: "new" | "rename" | "save" | "restore" } | { kind: "delete"; item: Summary };

const BRIEF_PIN_KEY = "zhaixing.creation.briefPinned.v1";
const BRIEF_PIN_EVENT = "zhaixing-creation-brief-pin";

function readBriefPinned() {
  try {
    return window.localStorage.getItem(BRIEF_PIN_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeBriefPinned(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === BRIEF_PIN_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(BRIEF_PIN_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(BRIEF_PIN_EVENT, onChange);
  };
}

function writeBriefPinned(next: boolean) {
  try {
    window.localStorage.setItem(BRIEF_PIN_KEY, next ? "1" : "0");
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(BRIEF_PIN_EVENT));
}

export function CreationWorkspace() {
  const { toasts, pushToast, dismissToast } = useEditorialToast();
  const warnImport = useCallback((message: string) => {
    pushToast({ tone: "warning", message });
  }, [pushToast]);
  const work = useCreation(warnImport);
  const { preferences } = useUserPreferences();
  const { registerBridge } = useWorkspaceShell();
  const visualStylePrompt = preferences.create.canvas.visualStylePrompt.trim();
  const generateImagePrompt = `请结合当前笔记内容，为这篇小红书笔记生成配图。${visualStylePrompt ? `视觉风格偏好：${visualStylePrompt}` : ""}`;
  const generateVideoPrompt = `请结合当前笔记内容，为这篇小红书笔记生成一条 5 秒竖屏短视频。${visualStylePrompt ? `视觉风格偏好：${visualStylePrompt}` : ""}`;
  const defaultCanvasView = preferences.create.canvas.defaultView;
  const briefPinned = useSyncExternalStore(subscribeBriefPinned, readBriefPinned, () => false);
  const [briefOpen, setBriefOpen] = useState(false);
  const briefShouldShow = Boolean(work.draft && !briefPinned && briefOpen);
  const [prevBriefShow, setPrevBriefShow] = useState(briefShouldShow);
  const [briefClosing, setBriefClosing] = useState(false);
  if (prevBriefShow !== briefShouldShow) {
    setPrevBriefShow(briefShouldShow);
    setBriefClosing(!briefShouldShow);
  }
  const briefOverlayActive = briefShouldShow || briefClosing;
  const [libraryDraftId, setLibraryDraftId] = useState<string | null>(null);

  const workspace = useRef<HTMLElement>(null);
  const piPanel = useRef<PiPanelHandle | null>(null);
  const pendingPiPrompt = useRef<string | null>(null);
  const [piStatus, setPiStatus] = useState<{ busy: boolean; pendingUi: boolean; ready: boolean; reason?: string }>({
    busy: false,
    pendingUi: false,
    ready: false,
  });
  const handlePiStatusChange = useCallback((next: { busy: boolean; pendingUi: boolean; ready: boolean; reason?: string }) => {
    setPiStatus((prev) =>
      prev.busy === next.busy && prev.pendingUi === next.pendingUi && prev.ready === next.ready && prev.reason === next.reason ? prev : next,
    );
  }, []);

  const lastWorkspaceVersion = useRef<{ draftId: string; version: number } | null>(null);
  const seenAnalyzeRuns = useRef(new Set<string>());

  const [step, setStep] = useState(0);
  const [focus, setFocus] = useState<{ target: string; fallback?: string }>();
  const [draftPrompt, setDraftPrompt] = useState<DraftPrompt | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [dismissedConflict, setDismissedConflict] = useState(0);
  const [preview, setPreview] = useState<{ draftId: string; selection: MediaSelection }>();
  const [publishKind, setPublishKind] = useState<"image" | "video" | null>(null);
  const [canvasOverride, setCanvasOverride] = useState<CanvasViewMode | null>(null);
  const [zenMode, setZenMode] = useState(false);

  const review = useRef<HTMLDialogElement>(null);
  const reviewing = Boolean(work.review);

  const canvasView: CanvasViewMode = canvasOverride ?? defaultCanvasView;

  useEffect(() => {
    if (reviewing && !review.current?.open) review.current?.showModal();
    if (!reviewing && review.current?.open) review.current.close();
  }, [reviewing]);

  useEffect(() => {
    if (!focus) return;
    const timer = requestAnimationFrame(() => {
      const target =
        workspace.current?.querySelector<HTMLElement>(`[data-entry="${focus.target}"]`) ??
        (focus.fallback ? workspace.current?.querySelector<HTMLElement>(`[data-entry="${focus.fallback}"]`) : null);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(timer);
  }, [focus]);

  const { draft } = work;

  useEffect(() => {
    if (!draft?.id) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("new") !== "1") return;
    const frame = requestAnimationFrame(() => {
      url.searchParams.delete("new");
      window.history.replaceState(null, "", url);
      setNameInput("");
      setDraftPrompt({ kind: "new" });
    });
    return () => cancelAnimationFrame(frame);
  }, [draft?.id]);

  useEffect(() => {
    if (!briefClosing) return;
    const timer = window.setTimeout(() => {
      setBriefClosing(false);
    }, 210);
    return () => {
      window.clearTimeout(timer);
    };
  }, [briefClosing]);

  useEffect(() => {
    if (!briefOpen || briefPinned) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        setBriefOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [briefOpen, briefPinned]);

  useEffect(() => {
    if (!draft) {
      lastWorkspaceVersion.current = null;
      return;
    }
    const prev = lastWorkspaceVersion.current;
    lastWorkspaceVersion.current = { draftId: draft.id, version: work.workspaceVersion };
    if (prev && prev.draftId === draft.id && work.workspaceVersion > prev.version) {
      void piPanel.current?.refreshFiles();
    }
  }, [draft, work.workspaceVersion]);

  useEffect(() => {
    if (!draft) {
      seenAnalyzeRuns.current.clear();
      return;
    }
    let shouldRefresh = false;
    for (const run of work.runs) {
      if (run.kind === "analyze" && run.status === "succeeded" && !seenAnalyzeRuns.current.has(run.id)) {
        seenAnalyzeRuns.current.add(run.id);
        if (run.result?.referenceImport || run.result?.analysis?.length) {
          shouldRefresh = true;
        }
      }
    }
    if (shouldRefresh) void piPanel.current?.refreshFiles();
  }, [draft, work.runs]);

  useEffect(() => {
    if (!piStatus.ready || !pendingPiPrompt.current || !piPanel.current) return;
    const prompt = pendingPiPrompt.current;
    pendingPiPrompt.current = null;
    piPanel.current.prefill(prompt);
  }, [draft?.id, piStatus.ready]);

  const change = (patch: Partial<Settings>) => {
    if (draft) work.edit({ settings: { ...draft.data.settings, ...patch } });
  };

  const focusEntry = useCallback((target: string, fallback?: string) => {
    setFocus({ target, fallback });
  }, []);

  const prefillPi = useCallback(
    (prompt: string) => {
      focusEntry("conversation-input");
      if (!piPanel.current || !piStatus.ready) {
        pendingPiPrompt.current = prompt;
        return;
      }
      piPanel.current.prefill(prompt);
    },
    [focusEntry, piStatus.ready],
  );

  const showBrief = useCallback(() => {
    if (!briefPinned) setBriefOpen(true);
    if (draft?.data.settings.mode === "rewrite") {
      focusEntry(draft.data.settings.source === "paste" ? "reference" : "keyword", "brief");
    } else {
      setStep(0);
      focusEntry("topic", "brief");
    }
  }, [briefPinned, draft, focusEntry]);

  const { openPrefilledBrief, setOpenPrefilledBrief } = work;
  useEffect(() => {
    if (!openPrefilledBrief) return;
    const frame = requestAnimationFrame(() => {
      showBrief();
      setOpenPrefilledBrief(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [openPrefilledBrief, setOpenPrefilledBrief, showBrief]);

  function fillBrief() {
    if (!draft || !piPanel.current) return;
    const settings = draft.data.settings;
    if (settings.mode === "rewrite") {
      if (work.conflict) {
        setDismissedConflict(0);
        return;
      }
      const analysis = work.runs.findLast(run => run.kind === "analyze" && run.reference === settings.reference);
      if (!settings.reference.trim() || !analysis?.result?.analysis?.length) {
        setStep(0);
        showBrief();
        return;
      }
    }
    if (!briefPinned) setBriefOpen(false);
    focusEntry("conversation-input");
    piPanel.current.prefill(briefPrompt(settings), true);
  }

  function regenerate() {
    if (draft?.data.settings.mode === "rewrite" && work.conflict) {
      setDismissedConflict(0);
      return;
    }
    if (piPanel.current) {
      if (draft?.data.settings.mode === "original" && !draft.data.settings.topic.trim() && hasNoteContent) {
        piPanel.current.send("基于当前笔记内容，重新生成一版更适合小红书传播的标题、正文与话题标签。");
      } else {
        piPanel.current.generate();
        focusEntry("conversation");
      }
      if (!briefPinned) setBriefOpen(false);
    }
  }

  const workRef = useRef(work);

  const openDraft = useCallback(
    async (target: OpenDraft) => {
      if (!(await workRef.current.open(target))) return;
      setDraftPrompt(null);
      setPreview(undefined);
      setCanvasOverride(null);
      setStep(0);
      if ("id" in target) focusEntry("editor");
      else {
        if (!briefPinned) setBriefOpen(true);
        focusEntry("topic", "brief");
      }
    },
    [briefPinned, focusEntry],
  );

  const openNamePrompt = useCallback(
    (kind: "new" | "rename" | "save") => {
      setNameInput(kind === "rename" ? workRef.current.draft?.name ?? "" : "");
      setDraftPrompt({ kind });
    },
    [],
  );

  const hasPendingCandidate = useMemo(
    () =>
      work.runs.some(
        (run) =>
          Boolean(run.result?.patch && (run.result.patch.title !== undefined || run.result.patch.body !== undefined || run.result.patch.tags !== undefined)) &&
          run.appliedRevision === null &&
          !run.undone &&
          run.status === "succeeded",
      ),
    [work.runs],
  );

  const busy = work.busy || work.loading || work.editLocked;

  async function saveVersion(name?: string) {
    if (!await work.save(name)) return;
    if (name) setDraftPrompt(null);
    pushToast({ tone: "success", message: "版本已保存", durationMs: 2200 });
  }

  const isAdmin = Boolean(work.config?.admin);

  const bridgeCallbacks = {
    setBriefOpen,
    setBriefPinned: (pinned: boolean) => {
      writeBriefPinned(pinned);
      if (pinned) setBriefOpen(false);
    },
    setCanvasView: (view: CanvasViewMode) => setCanvasOverride(view),
    setZenMode,
    selectDraft: (id: string) => {
      if (id !== workRef.current.draft?.id) void openDraft({ id });
    },
    newDraft: () => openNamePrompt("new"),
    pinDraft: (item: Summary) => void workRef.current.pinDraft(item.id, !item.pinnedAt),
    deleteDraft: (item: Summary) => setDraftPrompt({ kind: "delete", item }),
    searchDrafts: (q: string) => void workRef.current.loadList(q, undefined, { silent: true }),
    loadMoreDrafts: (q: string) => {
      const c = workRef.current.cursor;
      if (c) void workRef.current.loadList(q, c);
    },
    sendQuickPrompt: prefillPi,
    refreshPiSession: async () => {
      await piPanel.current?.refreshSession();
    },
  };

  const bridgeCallbacksRef = useRef(bridgeCallbacks);
  useLayoutEffect(() => {
    workRef.current = work;
    bridgeCallbacksRef.current = bridgeCallbacks;
  });

  useEffect(() => {
    registerBridge({
      currentDraftId: draft?.id,
      currentDraftName: draft?.name,
      drafts: work.list,
      draftsQuery: work.loadedListQuery,
      draftsLoading: work.listBusy,
      draftsCursor: work.cursor,
      busy,
      isAdmin,
      briefOpen,
      briefPinned,
      canvasView,
      hasCandidate: hasPendingCandidate,
      zenMode,
      setBriefOpen: (open) => bridgeCallbacksRef.current.setBriefOpen(open),
      setBriefPinned: (pinned) => bridgeCallbacksRef.current.setBriefPinned(pinned),
      setCanvasView: (view) => bridgeCallbacksRef.current.setCanvasView(view),
      setZenMode: (zen) => bridgeCallbacksRef.current.setZenMode(zen),
      selectDraft: (id) => bridgeCallbacksRef.current.selectDraft(id),
      newDraft: () => bridgeCallbacksRef.current.newDraft(),
      pinDraft: (item) => bridgeCallbacksRef.current.pinDraft(item),
      deleteDraft: (item) => bridgeCallbacksRef.current.deleteDraft(item),
      searchDrafts: (q) => bridgeCallbacksRef.current.searchDrafts(q),
      loadMoreDrafts: (q) => bridgeCallbacksRef.current.loadMoreDrafts(q),
      sendQuickPrompt: (prompt) => bridgeCallbacksRef.current.sendQuickPrompt(prompt),
      refreshPiSession: () => bridgeCallbacksRef.current.refreshPiSession(),
    });
  }, [
    registerBridge,
    draft?.id,
    draft?.name,
    work.list,
    work.loadedListQuery,
    work.listBusy,
    work.cursor,
    isAdmin,
    busy,
    briefOpen,
    briefPinned,
    canvasView,
    hasPendingCandidate,
    zenMode,
  ]);

  useEffect(() => () => registerBridge(null), [registerBridge]);

  const trimmedName = nameInput.trim();
  const nameValid = Boolean(trimmedName && count(trimmedName) <= 40);
  const generationReady = piStatus.ready;
  const generationReadyReason = piStatus.ready ? undefined : (piStatus.reason ?? "写作助手正在连接中…");
  const assistantBusy = piStatus.busy || piStatus.pendingUi;
  const assistantWaitHint = piStatus.pendingUi
    ? "请先完成对话区的需求对齐卡片"
    : piStatus.busy
      ? "助手正在处理中…"
      : !generationReady
        ? (generationReadyReason ?? "")
        : "";
  const conflictOpen = work.conflict && dismissedConflict !== work.conflictNumber;
  const hasNoteContent = Boolean(draft?.data.title.trim() || draft?.data.body.trim());
  const canRegenerate = Boolean(
    draft &&
      generationReady &&
      !work.runs.some((run) => run.kind === "generate" && active(run)) &&
      (hasNoteContent ||
        (draft.data.settings.mode === "original"
          ? draft.data.settings.topic.trim()
          : work.runs.some((run) => run.kind === "analyze" && run.reference === draft.data.settings.reference && run.result?.analysis))),
  );

  const headerActions = (
    <div className={styles.toolbarActions}>
      {draft && <button type="button" className={styles.borderlessToolbarBtn} disabled={busy || assistantBusy || work.conflict} onClick={() => setLibraryDraftId(draft.id)}>
        引用素材
      </button>}
      {(draft?.savedAt || draft?.previousNote) && (
        <button type="button" className={styles.borderlessToolbarBtn} disabled={busy} title="恢复到上一版文字（保留配图与视频）" onClick={() => setDraftPrompt({ kind: "restore" })}>
          恢复版本
        </button>
      )}
    </div>
  );

  const mixed = Boolean(work.review?.hasVideo && work.review.imageCount);

  const briefSettings = draft?.data.settings;

  const briefContent = draft && (
    <Brief
      key={draft.id}
      draftId={draft.id}
      data={draft.data}
      busy={busy}
      generationReady={generationReady}
      generationReadyReason={generationReadyReason}
      assistantWaitHint={assistantWaitHint}
      hasConflict={work.conflict}
      config={work.config}
      runs={work.runs}
      step={step}
      setStep={setStep}
      change={change}
      analyze={() => void work.submit()}
      fillBrief={fillBrief}
      pinned={briefPinned}
      onTogglePin={() => {
        const next = !briefPinned;
        writeBriefPinned(next);
        setBriefOpen(!next);
      }}
      onClose={() => setBriefOpen(false)}
    />
  );

  return (
    <main ref={workspace} className={`${styles.workspace} ${styles.creation}`} data-creation-theme>
      {draft && (
        <StarEffects
          key={draft.id}
          draftId={draft.id}
          assistantBusy={assistantBusy}
          blocked={busy || Boolean(work.conflict || work.review) || work.runs.some(active)}
          saved={!work.dirty && work.state === "已保存"}
          length={draft.data.body.length}
        />
      )}
      {work.error && !draftPrompt && !work.conflict && !work.review && (
        <div role="alert" className={styles.notice}>
          <CircleHelp size={17} aria-hidden="true" />
          <span>{work.error}</span>
          <div className={styles.noticeActions}>
            {!draft && (
              <button type="button" className={styles.noticeRetryBtn} onClick={() => void work.initialize()}>
                重试
              </button>
            )}
            <button type="button" className={styles.noticeCloseBtn} aria-label="关闭提示" onClick={work.clearError}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <ConflictDialog
        open={conflictOpen}
        busy={busy}
        error={work.error}
        dismiss={() => setDismissedConflict(work.conflictNumber)}
        resolve={(keepMine) => void work.resolve(keepMine)}
      />
      {work.loading && (
        <div className={styles.loading} role="status">
          正在打开创作台…
        </div>
      )}
      {draft && (
        <ResizableColumns
          leftPinned={briefPinned}
          zenMode={zenMode}
          columns={[
            <section key="settings" className={styles.panel} data-rail="true" id="creation-panel-0" aria-label="创作设置">
              {briefContent}
            </section>,
            <section key="conversation" className={styles.panel} data-conversation="true" id="creation-panel-1" aria-label="AI 对话">
              <PiPanel
                key={draft.id}
                draftId={draft.id}
                revision={draft.revision}
                dirty={work.dirty}
                currentNote={{ title: draft.data.title, body: draft.data.body, tags: draft.data.tags }}
                currentCoverId={draft.data.coverId}
                currentImageIds={draft.data.imageIds}
                currentVideoId={draft.data.videoId}
                name={draft.name}
                enabled={true}
                headerActions={headerActions}
                onRename={() => openNamePrompt("rename")}
                onOpenBrief={showBrief}
                onFillBrief={fillBrief}
                briefMode={briefSettings?.mode}
                briefOpen={briefOpen}
                briefPinned={briefPinned}
                onToggleBrief={() => setBriefOpen((prev) => !prev)}
                runs={work.runs}
                onApply={(run) => work.apply(run)}
                onUndo={(run) => void work.undo(run)}
                onInspectCandidate={() => {
                  setCanvasOverride("diff");
                }}
                onAdoptMedia={async (input) => {
                  const ok = await work.adoptMedia(input);
                  if (ok && input.videoId && draft) {
                    setPreview({ draftId: draft.id, selection: { type: "video", id: input.videoId } });
                  }
                  return ok;
                }}
                onResumeMedia={(runId) => work.resumeMedia(runId)}
                onRefreshRuns={() => void work.refreshRuns()}
                syncedXhsNoteId={draft.data.settings.mode === "rewrite" && draft.data.settings.referenceId?.startsWith("xhs:") ? draft.data.settings.referenceId.slice(4) : null}
                onSyncXhsReference={(note) => {
                  if (!briefPinned) setBriefOpen(true);
                  change({
                    mode: "rewrite",
                    source: "paste",
                    reference: note.referenceText,
                    referenceTitle: note.referenceTitle,
                    referenceTags: note.referenceTags,
                    referenceId: `xhs:${note.noteId}`,
                    referenceMeta: note.meta,
                  });
                }}
                onStatusChange={handlePiStatusChange}
                onSync={async () => (await work.sync())?.revision ?? null}
                generateImagePrompt={generateImagePrompt}
                generateVideoPrompt={generateVideoPrompt}
                handleRef={piPanel}
              />
            </section>,
            <section key="editor" className={styles.panel} data-artifact="true" id="creation-panel-2" aria-label="笔记画布">
              <Editor
                key={draft.id}
                data={draft.data}
                savedNote={draft.savedNote ?? null}
                savedAt={draft.savedAt}
                previousNote={draft.previousNote ?? null}
                busy={busy}
                state={work.state}
                final={Boolean(work.finalId)}
                named={Boolean(draft.name)}
                retrySave={() => void work.sync()}
                runs={work.runs}
                hasCandidate={hasPendingCandidate}
                onApplyRun={(run) => work.apply(run)}
                onRevertText={async () => {
                  const ok = await work.revertText();
                  if (ok) pushToast({ tone: "success", message: "已恢复到上一版文字", durationMs: 2200 });
                  return ok;
                }}
                viewMode={canvasView}
                onViewModeChange={(mode) => setCanvasOverride(mode)}
                zenMode={zenMode}
                onToggleZen={() => setZenMode((prev) => !prev)}
                selection={preview?.draftId === draft.id ? preview.selection : { type: "cover" }}
                select={(selection) => setPreview({ draftId: draft.id, selection })}
                reopenConflict={work.conflict ? () => setDismissedConflict(0) : undefined}
                edit={work.edit}
                upload={(file) => void work.upload(file)}
                uploadImages={(files) => {
                  void work.uploadImages(files).then((ids) => {
                    if (ids.length && draft) setPreview({ draftId: draft.id, selection: { type: "image", id: ids[0] } });
                  });
                }}
                onImportLibraryImages={async (materialIds) => {
                  let firstMediaId: string | null = null;
                  let countAdded = 0;
                  let pendingSync = 0;
                  for (const materialId of materialIds) {
                    const imported = await work.importLibrarySource({ materialId, intent: "gallery_image" });
                    countAdded += 1;
                    if (!imported.piSynced) pendingSync += 1;
                    if (!firstMediaId && imported.mediaId) firstMediaId = imported.mediaId;
                  }
                  if (firstMediaId && draft) {
                    setPreview({ draftId: draft.id, selection: { type: "image", id: firstMediaId } });
                  }
                  void piPanel.current?.refreshFiles();
                  if (pendingSync) {
                    warnImport(`已添加 ${countAdded} 张配图，另有 ${pendingSync} 份素材说明尚未同步到助手工作区。`);
                  } else if (countAdded > 0) {
                    pushToast({ tone: "success", message: `已从素材库添加 ${countAdded} 张配图。` });
                  }
                }}
                save={() => {
                  if (draft.name) void saveVersion();
                  else openNamePrompt("save");
                }}
                check={() => {
                  setPublishKind(null);
                  void work.check();
                }}
                canRegenerate={canRegenerate && !assistantBusy}
                regenerateHint={assistantWaitHint || undefined}
                regenerate={regenerate}
                canCover={generationReady && !assistantBusy}
                coverHint={assistantWaitHint || undefined}
                quickCover={() =>
                  prefillPi(`请结合当前笔记内容，为这篇小红书笔记设计并生成 1 张封面图。${visualStylePrompt ? `视觉风格偏好：${visualStylePrompt}` : ""}`)
                }
              />
            </section>,
          ]}
        />
      )}

      {draft && !briefPinned && briefOverlayActive && (
        <div
          className={styles.briefBackdrop}
          data-state={briefShouldShow ? "open" : "closing"}
          role="dialog"
          aria-modal="true"
          aria-label="创作 Brief 设置"
          onClick={(event) => {
            if (event.target === event.currentTarget) setBriefOpen(false);
          }}
        >
          <aside
            className={styles.briefDrawer}
            data-state={briefShouldShow ? "open" : "closing"}
            onClick={(event) => event.stopPropagation()}
          >
            {briefContent}
          </aside>
        </div>
      )}

      {draft && (draft.id === libraryDraftId || draft.id === work.linkedLibrarySource?.draftId) && (
        <LibraryPicker hasReference={Boolean(draft.data.settings.reference.trim())} initial={work.linkedLibrarySource ?? undefined}
          onClose={() => { setLibraryDraftId(null); work.setLinkedLibrarySource(null); }}
          onImport={async (input) => {
            const imported = await work.importLibrarySource(input);
            void piPanel.current?.refreshFiles();
            if (input.intent === "rewrite_reference" || input.intent === "original_facts") {
              setStep(0);
              if (!briefPinned) setBriefOpen(true);
            }
            if (input.intent === "cover_image") setPreview({ draftId: draft.id, selection: { type: "cover" } });
            if (input.intent === "gallery_image" && imported.mediaId) setPreview({ draftId: draft.id, selection: { type: "image", id: imported.mediaId } });
            pushToast({
              tone: imported.piSynced ? "success" : "warning",
              message: imported.piSynced ? "素材已引用到当前工作稿和助手工作区。" : imported.piNotice ?? "素材已引用到当前工作稿，助手工作区等待同步。",
            });
          }} />
      )}
      <EditorialToastViewport items={toasts} onDismiss={dismissToast} />
      {draftPrompt && (
        <DraftDialog
          key={draftPrompt.kind}
          title={
            draftPrompt.kind === "new"
              ? "新建笔记"
              : draftPrompt.kind === "rename"
                ? "重命名笔记"
                : draftPrompt.kind === "restore"
                  ? "恢复手动保存的版本？"
                  : draftPrompt.kind === "save"
                    ? "命名并保存版本"
                    : "删除草稿？"
          }
          busy={busy}
          dismiss={() => setDraftPrompt(null)}
        >
          {work.error && <p role="alert">{work.error}</p>}
          {(draftPrompt.kind === "new" || draftPrompt.kind === "rename" || draftPrompt.kind === "save") && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!nameValid || busy) return;
                if (draftPrompt.kind === "rename") {
                  void work.renameDraft(trimmedName).then((done) => {
                    if (done) setDraftPrompt(null);
                  });
                } else if (draftPrompt.kind === "save") {
                  void saveVersion(trimmedName);
                } else {
                  void openDraft({ name: trimmedName });
                }
              }}
            >
              <label className={styles.field}>
                <span>
                  笔记名 <small>{count(trimmedName)}/40</small>
                </span>
                <input
                  autoFocus
                  value={nameInput}
                  onChange={(event) => setNameInput(event.target.value)}
                  placeholder="例如：耳机选题 1"
                  maxLength={80}
                  disabled={busy}
                  required
                />
              </label>
              <div className={styles.dialogActions}>
                <button type="button" disabled={busy} onClick={() => setDraftPrompt(null)}>
                  取消
                </button>
                <button type="submit" className={styles.primary} disabled={busy || !nameValid}>
                  {draftPrompt.kind === "new" ? "创建笔记" : draftPrompt.kind === "save" ? "命名并保存" : "确认改名"}
                </button>
              </div>
            </form>
          )}
          {draftPrompt.kind === "restore" && (
            <>
              <p>仅恢复标题、正文与标签到上一版，已添加的封面、配图与视频会保留（仅限回退一次）。</p>
              <div className={styles.dialogActions}>
                <button type="button" disabled={busy} onClick={() => setDraftPrompt(null)}>
                  返回编辑
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={busy}
                  onClick={() => {
                    void work.restoreSnapshot().then((done) => {
                      if (done) setDraftPrompt(null);
                    });
                  }}
                >
                  恢复版本
                </button>
              </div>
            </>
          )}
          {draftPrompt.kind === "delete" && (
            <>
              <p>将「{draftPrompt.item.name}」从草稿列表删除。</p>
              <div className={styles.dialogActions}>
                <button type="button" disabled={busy} onClick={() => setDraftPrompt(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={busy}
                  onClick={() => {
                    void work.deleteDraft(draftPrompt.item.id).then((done) => {
                      if (!done) return;
                      setDraftPrompt(null);
                      if (draft?.id === draftPrompt.item.id) {
                        setStep(0);
                        setPreview(undefined);
                      }
                    });
                  }}
                >
                  删除草稿
                </button>
              </div>
            </>
          )}
          {work.error && <p role="alert">{work.error}</p>}
        </DraftDialog>
      )}
      <dialog
        className={`${styles.dialog} ${styles.finalDialog}`}
        ref={review}
        aria-labelledby="final-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) work.closeReview();
        }}
        onClick={(event) => {
          if (busy || event.target !== event.currentTarget || (event.clientX === 0 && event.clientY === 0)) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
            work.closeReview();
          }
        }}
      >
        {work.review && draft && (
          <>
            <div className={styles.dialogHeading}>
              <h2 id="final-title">定稿检查</h2>
              <span className={styles.finalSummary}>
                {count(draft.data.body.trim())} 字 · {draft.data.tags.length} 个标签
                {work.review.hasCover ? " · 已有封面" : " · 未添加封面"}
              </span>
              <button type="button" className={styles.dialogClose} aria-label="关闭" disabled={busy} onClick={work.closeReview}>
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <FinalPreview data={draft.data} kind={publishKind} />
            {mixed && (
              <fieldset className={styles.choices}>
                <legend>定稿类型</legend>
                <label>
                  <input type="radio" name="publish-kind" checked={publishKind === "image"} onChange={() => setPublishKind("image")} />
                  图文
                </label>
                <label>
                  <input type="radio" name="publish-kind" checked={publishKind === "video"} onChange={() => setPublishKind("video")} />
                  视频
                </label>
              </fieldset>
            )}
            {work.review.errors.length > 0 && (
              <ul className={styles.dialogErrors} role="alert">
                {work.review.errors.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            {work.review.warnings.length > 0 && (
              <ul className={styles.dialogWarnings}>
                {work.review.warnings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            {work.error && <p className={styles.dialogInlineError} role="alert">{work.error}</p>}
            <footer className={styles.dialogActions}>
              <button type="button" className={styles.quiet} disabled={busy} onClick={work.closeReview}>
                返回编辑
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={busy || work.review.errors.length > 0 || (mixed && !publishKind)}
                onClick={() => {
                  void work.finalize(publishKind ?? undefined).then((ok) => {
                    if (ok) pushToast({ tone: "success", message: "已保存并标记为待发布", durationMs: 2600 });
                  });
                }}
              >
                {busy ? "提交中…" : "保存并标记待发布"}
              </button>
            </footer>
          </>
        )}
      </dialog>
    </main>
  );
}
