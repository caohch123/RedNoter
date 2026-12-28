"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  CircleAlert,
  GitCompareArrows,
  Image as ImageIcon,
  Loader2,
  PenLine,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Video,
  X,
  ZoomIn,
} from "lucide-react";
import { creation, type Run } from "@/lib/api/creation";
import type { PiAskQuestion, PiUiAnswer, PiUiRequest } from "@/lib/api/pi";
import { useCurrentUser } from "@/components/workspace/CurrentUser";
import { useComposerDraft } from "./composer-draft";
import { usePiSession } from "./use-pi-session";
import { Markdown } from "./Markdown";
import { collapseDiffContext, diffLines, diffTags, parseMediaBatchOutput, type MediaBatch } from "./note-diff";
import { XhsReferenceCard } from "../XhsReferenceCard";
import { BerryStarburst } from "@/components/ui/BerryStarburst";
import { AiStatus, type AiStatusState } from "./AiStatus";
import { GridRevealPending, GridRevealThumb } from "./GridRevealImage";
import { useCreationTheme } from "../CreationThemeToggle";
import styles from "./pi.module.css";
import shell from "../workspace.module.css";
import type { SessionPanelProps, Props } from "./session-types";
import { useSessionSend, type SessionSend } from "./use-session-send";
import { useSessionFiles, FilePicker, ReferenceDrawer, FilePreview, type SessionFiles } from "./SessionFiles";
import { toolLabels, type InlineArtifact, buildSessionTimeline } from "./session-timeline";
import { MessageHistory } from "./SessionHistory";
import { SessionComposer, useSessionEditor, useModelMenus } from "./SessionComposer";

function getBeijingHour(now = new Date()): number {
  const hourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    hour: "numeric",
    hour12: false,
  }).format(now);
  const parsed = Number(hourStr);
  if (!Number.isFinite(parsed)) return now.getHours();
  return parsed === 24 ? 0 : parsed;
}

function getBeijingGreeting(now = new Date()): string {
  const hour = getBeijingHour(now);
  if (hour >= 5 && hour < 12) return "Good morning, welcome to StarPick!";
  if (hour >= 12 && hour < 14) return "Good noon, welcome to StarPick!";
  if (hour >= 14 && hour < 18) return "Good afternoon, welcome to StarPick!";
  return "Good evening, welcome to StarPick!";
}

function WelcomeGreeting() {
  const [greeting, setGreeting] = useState(() => getBeijingGreeting());
  useEffect(() => {
    const sync = () => setGreeting(getBeijingGreeting());
    const timer = window.setInterval(sync, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return <h3 className={styles.emptyTitle} lang="en">{greeting}</h3>;
}

function mapToolToAiStatus(toolName?: string): { state: AiStatusState; label?: string; detail?: string } {
  if (!toolName) return { state: "thinking" };
  if (toolName === "star_web_search" || toolName === "star_fetch_webpage" || toolName === "star_fetch_xhs_note") {
    return { state: "researching", label: "联网检索资料", detail: toolLabels[toolName] };
  }
  if (toolName === "star_render_cards" || toolName === "star_generate_images" || toolName === "star_generate_video") {
    return { state: "rendering", label: toolLabels[toolName] ?? "生成配图卡片" };
  }
  if (toolName === "star_stage_note") {
    return { state: "writing", label: "整理并提交候选稿" };
  }
  if (
    toolName === "star_note_snapshot"
    || toolName === "star_search_materials"
    || toolName === "star_search_topics"
    || toolName === "star_import_material"
    || toolName === "read"
    || toolName === "ls"
    || toolName === "grep"
    || toolName === "find"
  ) {
    return { state: "analyzing", label: "分析参考与草稿", detail: toolLabels[toolName] };
  }
  return { state: "working", label: toolLabels[toolName] ?? "处理任务中" };
}

function AskCard({ request, answer }: { request: PiUiRequest; answer: (payload: PiUiAnswer) => Promise<boolean> }) {
  const questions: PiAskQuestion[] = request.questions ?? [];
  const [selections, setSelections] = useState<Record<string, string | string[]>>(() => {
    const initial: Record<string, string | string[]> = {};
    for (const q of questions) {
      if (q.kind === "single") {
        const rec = q.options?.find((opt) => opt.recommended) ?? q.options?.[0];
        if (rec) initial[q.id] = rec.label;
      } else if (q.kind === "multi") {
        initial[q.id] = [];
      }
    }
    return initial;
  });
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const toggleMulti = (qId: string, optionLabel: string) => {
    setSelections((prev) => {
      const current = Array.isArray(prev[qId]) ? prev[qId] : [];
      const next = current.includes(optionLabel)
        ? current.filter((item) => item !== optionLabel)
        : [...current, optionLabel];
      return { ...prev, [qId]: next };
    });
  };

  const sendPayload = async (payload: PiUiAnswer) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const ok = await answer(payload);
      if (!ok) setSubmitting(false);
    } catch {
      setSubmitting(false);
    }
  };

  const submitAnswers = () => {
    if (submitting) return;
    const finalAnswers: Record<string, string | string[]> = {};
    for (const q of questions) {
      const extra = customInputs[q.id]?.trim() ?? "";
      if (q.kind === "text") {
        finalAnswers[q.id] = extra;
        continue;
      }
      if (q.kind === "single") {
        const picked = typeof selections[q.id] === "string" ? selections[q.id] : "";
        const rec = q.options?.find((opt) => opt.recommended)?.label ?? q.options?.[0]?.label ?? "";
        finalAnswers[q.id] = extra ? (picked ? `${picked}（补充：${extra}）` : extra) : (picked || rec);
        continue;
      }
      const picked = Array.isArray(selections[q.id]) ? selections[q.id] : [];
      const rec = q.options?.find((opt) => opt.recommended)?.label ?? q.options?.[0]?.label;
      const combined = extra ? [...picked, extra] : picked;
      finalAnswers[q.id] = combined.length ? combined : (rec ? [rec] : []);
    }
    void sendPayload({ answers: finalAnswers });
  };

  return <div className={styles.askCard} role="group" aria-label={request.title ?? "先对齐需求"}>
    <div className={styles.askHead}>
      <Sparkles size={14} aria-hidden="true" />
      <strong>{request.title || "先对齐一下创作方向"}</strong>
    </div>
    {request.summary && <p className={styles.uiSummary}>{request.summary}</p>}
    <div className={styles.askQuestions}>
      {questions.map((q, idx) => <div key={q.id} className={styles.askItem}>
        <span className={styles.askLabel}>{questions.length > 1 ? `${idx + 1}. ` : ""}{q.question}</span>
        {q.kind !== "text" && q.options && <div className={styles.askOptions}>
          {q.options.map((opt) => {
            const active = q.kind === "multi"
              ? Array.isArray(selections[q.id]) && selections[q.id].includes(opt.label)
              : selections[q.id] === opt.label;
            return <button
              key={opt.label}
              type="button"
              aria-pressed={active}
              className={styles.askOption}
              disabled={submitting}
              onClick={() => {
                if (q.kind === "multi") toggleMulti(q.id, opt.label);
                else setSelections((prev) => ({ ...prev, [q.id]: opt.label }));
              }}
            >
              <span className={styles.askIndicator} data-checked={active} aria-hidden="true">
                {active && (q.kind === "multi" ? <Check size={11} /> : <span className={styles.askIndicatorDot} />)}
              </span>
              <span className={styles.askOptionBody}>
                <span className={styles.askOptionMain}>
                  <strong>{opt.label}</strong>
                  {opt.recommended && <span className={styles.recTag}>推荐</span>}
                </span>
                {opt.hint && <small>{opt.hint}</small>}
              </span>
            </button>;
          })}
        </div>}
        {(q.kind === "text" || q.allowCustom !== false) && <input
          className={styles.askCustomInput}
          disabled={submitting}
          value={customInputs[q.id] ?? ""}
          placeholder={q.placeholder || (q.kind === "text" ? "请输入你的想法…" : "或输入自定义补充（选填）…")}
          onChange={(event) => setCustomInputs((prev) => ({ ...prev, [q.id]: event.target.value }))}
        />}
      </div>)}
    </div>
    <div className={styles.uiActions}>
      <button type="button" className={shell.primary} disabled={submitting} onClick={submitAnswers}>{submitting ? "提交中…" : "确认并继续"}</button>
      <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ useRecommended: true })}>按推荐直接继续</button>
      <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ cancelled: true })}>跳过</button>
    </div>
  </div>;
}

function parseSelectOption(raw: string): { label: string; recommended: boolean } {
  const match = raw.match(/^(.*?)\s*[（(]推荐[）)]\s*$/u);
  if (!match) return { label: raw, recommended: false };
  return { label: match[1].trim() || raw, recommended: true };
}

function UiRequestCard({ request, answer }: { request: PiUiRequest; answer: (payload: PiUiAnswer) => Promise<boolean> }) {
  const [value, setValue] = useState(request.prefill ?? "");
  const [selectedOption, setSelectedOption] = useState(() => {
    const opts = request.options ?? [];
    return opts.find((opt) => parseSelectOption(opt).recommended) ?? opts[0] ?? "";
  });
  const [submitting, setSubmitting] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [steps, setSteps] = useState(() => (request.planSteps ?? []).map((text, id) => ({ id, text })));
  const [mediaPrompts, setMediaPrompts] = useState<string[]>(() => (request.promptItems ?? []).map((item) => item.prompt));
  const nextStepId = useRef(steps.length);
  if (request.method === "notify") return null;
  if (request.method === "ask") return <AskCard request={request} answer={answer} />;
  const sendPayload = async (payload: PiUiAnswer) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const ok = await answer(payload);
      if (!ok) setSubmitting(false);
    } catch {
      setSubmitting(false);
    }
  };
  if (request.method === "plan") {
    const planSteps = steps.map((step) => step.text.trim());
    const canConfirm = planSteps.length > 0 && planSteps.every(Boolean);
    return <div className={styles.askCard} role="group" aria-label={request.title ?? "方案确认"}>
      <div className={styles.planHeader}>
        <div className={styles.askHead}>
          <Sparkles size={14} aria-hidden="true" />
          <strong>{request.title || "方案确认"}</strong>
        </div>
        <button
          type="button"
          className={shell.quiet}
          aria-expanded={editingPlan}
          disabled={submitting || (editingPlan && !canConfirm)}
          onClick={() => setEditingPlan(!editingPlan)}
        >
          {!editingPlan && <PenLine size={13} aria-hidden="true" />}
          {editingPlan ? "完成编辑" : "编辑方案"}
        </button>
      </div>
      <ol className={styles.planSteps}>
        {steps.map((step, index) => <li key={step.id}>
          {editingPlan ? <div className={styles.planStepEditor}>
            <textarea
              aria-label={`第 ${index + 1} 步`}
              rows={2}
              maxLength={200}
              value={step.text}
              disabled={submitting}
              onChange={({ target: { value: text } }) => setSteps((items) => items.map((item) => item.id === step.id ? { ...item, text } : item))}
            />
            <button type="button" className={shell.quiet} aria-label={`移除第 ${index + 1} 步`} disabled={submitting || steps.length === 1}
              onClick={() => setSteps((items) => items.filter((item) => item.id !== step.id))}>
              <X size={14} aria-hidden="true" />
            </button>
          </div> : step.text}
        </li>)}
      </ol>
      {editingPlan && steps.length < 12 && <button type="button" className={`${shell.quiet} ${styles.planAdd}`} disabled={submitting}
        onClick={() => {
          const id = nextStepId.current++;
          setSteps((items) => [...items, { id, text: "" }]);
        }}>
        <Plus size={14} aria-hidden="true" />添加步骤
      </button>}
      <div className={styles.uiActions}>
        <button type="button" className={shell.primary} disabled={submitting || !canConfirm} onClick={() => void sendPayload({ confirmed: true, planSteps })}>
          {submitting ? "提交中…" : "确认并继续"}
        </button>
        <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ cancelled: true })}>取消</button>
      </div>
    </div>;
  }
  if (request.method === "media_confirm") {
    const promptItems = request.promptItems ?? [];
    const normalizedPrompts = promptItems.map((item, idx) => (mediaPrompts[idx] ?? item.prompt).trim());
    const canConfirmMedia = promptItems.length > 0 && normalizedPrompts.every(Boolean);
    return <div className={styles.askCard} role="group" aria-label={request.title ?? "确认生成"}>
      <div className={styles.askHead}>
        <Sparkles size={14} aria-hidden="true" />
        <strong>{request.title || "确认生成"}</strong>
      </div>
      {request.summary && <p className={styles.uiSummary}>{request.summary}</p>}
      <div className={styles.mediaPromptList}>
        {promptItems.map((item, index) => (
          <div key={`${item.label}-${index}`} className={styles.mediaPromptItem}>
            <div className={styles.mediaPromptHead}>
              <span>{index + 1}. {item.label}</span>
              {item.meta && <span className={styles.mediaPromptMeta}>{item.meta}</span>}
            </div>
            <textarea
              className={styles.mediaPromptTextarea}
              aria-label={`${item.label} 提示词`}
              rows={3}
              maxLength={2000}
              disabled={submitting}
              value={mediaPrompts[index] ?? item.prompt}
              onChange={(event) => {
                const nextValue = event.target.value;
                setMediaPrompts((prev) => promptItems.map((entry, idx) => (
                  idx === index ? nextValue : (prev[idx] ?? entry.prompt)
                )));
              }}
            />
          </div>
        ))}
      </div>
      <div className={styles.uiActions}>
        <button
          type="button"
          className={shell.primary}
          disabled={submitting || !canConfirmMedia}
          onClick={() => void sendPayload({ confirmed: true, prompts: normalizedPrompts })}
        >
          {submitting ? "提交中…" : "确认并生成"}
        </button>
        <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ cancelled: true })}>
          取消
        </button>
      </div>
    </div>;
  }
  const selectOptions = request.options ?? [];
  const defaultTitle = request.method === "select" ? "请选择" : request.method === "confirm" ? "需要确认" : "需要输入";
  return <div className={styles.askCard} role="group" aria-label={request.title ?? defaultTitle}>
    <div className={styles.askHead}>
      <Sparkles size={14} aria-hidden="true" />
      <strong>{request.title || defaultTitle}</strong>
    </div>
    {request.message && <p className={styles.uiMessage}>{request.message}</p>}
    {request.method === "select" && <div className={styles.askOptions}>
      {selectOptions.map((option) => {
        const parsed = parseSelectOption(option);
        const active = selectedOption === option;
        return <button
          key={option}
          type="button"
          aria-pressed={active}
          className={styles.askOption}
          disabled={submitting}
          onClick={() => setSelectedOption(option)}
        >
          <span className={styles.askIndicator} data-checked={active} aria-hidden="true">
            {active && <span className={styles.askIndicatorDot} />}
          </span>
          <span className={styles.askOptionBody}>
            <span className={styles.askOptionMain}>
              <strong>{parsed.label}</strong>
              {parsed.recommended && <span className={styles.recTag}>推荐</span>}
            </span>
          </span>
        </button>;
      })}
    </div>}
    {(request.method === "input" || request.method === "editor") && <div className={styles.uiInput}>
      <input value={value} disabled={submitting} placeholder={request.placeholder} onChange={(event) => setValue(event.target.value)} />
      <button type="button" className={shell.primary} disabled={submitting} onClick={() => void sendPayload({ value })}>{submitting ? "提交中…" : "提交"}</button>
    </div>}
    <div className={styles.uiActions}>
      {request.method === "select" && (
        <button type="button" className={shell.primary} disabled={submitting || !selectedOption} onClick={() => void sendPayload({ value: selectedOption })}>
          {submitting ? "提交中…" : "确认并继续"}
        </button>
      )}
      {request.method === "confirm" && <>
        <button type="button" className={shell.primary} disabled={submitting} onClick={() => void sendPayload({ confirmed: true })}>{submitting ? "提交中…" : "确认"}</button>
        <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ confirmed: false })}>不同意</button>
      </>}
      <button type="button" className={shell.quiet} disabled={submitting} onClick={() => void sendPayload({ cancelled: true })}>取消</button>
    </div>
  </div>;
}

function Candidate({
  runId, runs, revision, dirty, currentNote, onApply, onUndo, onInspect, onRefresh,
}: {
  runId: string;
  runs: Run[];
  revision: number;
  dirty?: boolean;
  currentNote?: { title: string; body: string; tags: string[] };
  onApply: (run: Run) => Promise<boolean> | void;
  onUndo?: (run: Run) => void;
  onInspect?: (runId: string) => void;
  onRefresh: () => void;
}) {
  const [fetchedRun, setFetchedRun] = useState<Run | null>(null);
  const [applying, setApplying] = useState(false);
  const run = runs.find((item) => item.id === runId) ?? (fetchedRun?.id === runId ? fetchedRun : null);
  useEffect(() => {
    if (runs.some((item) => item.id === runId)) return;
    let active = true;
    void creation.run(runId).then((value) => { if (active) setFetchedRun(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [runId, runs]);

  if (!run) return <div className={styles.candidate}><Loader2 size={14} className={styles.spin} />候选稿准备中…</div>;
  const patch = run.result?.patch;
  const before = run.result?.before;
  const edits = run.result?.edits;
  const matchesCurrent = Boolean(patch && currentNote && (
    (patch.title === undefined || currentNote.title === patch.title) &&
    (patch.body === undefined || currentNote.body === patch.body) &&
    (patch.tags === undefined || (
      currentNote.tags.length === patch.tags.length &&
      patch.tags.every((tag, idx) => currentNote.tags[idx] === tag)
    ))
  ));
  const applied = run.appliedRevision !== null && !run.undone && (run.appliedRevision === revision || matchesCurrent);
  const wasApplied = run.appliedRevision !== null && !run.undone;
  const canUndo = wasApplied && !run.archived && !dirty && revision === run.appliedRevision && run.result?.changed?.length !== 0 && Boolean(onUndo);
  const textDrifted = Boolean(!applied && !run.undone && patch && before && currentNote && !matchesCurrent && (
    (patch.title !== undefined && currentNote.title !== (before.title ?? "")) ||
    (patch.body !== undefined && currentNote.body !== (before.body ?? "")) ||
    (patch.tags !== undefined && (
      currentNote.tags.length !== (before.tags?.length ?? 0) ||
      currentNote.tags.some((tag, idx) => before.tags?.[idx] !== tag)
    ))
  ));
  const bodyDiff = patch?.body !== undefined && !edits?.length && before?.body
    ? collapseDiffContext(diffLines(before.body, patch.body), 1)
    : null;
  const tagDiff = patch?.tags !== undefined
    ? (before?.tags !== undefined ? diffTags(before.tags, patch.tags) : patch.tags.map((tag) => ({ tag, kind: "same" as const })))
    : null;

  const diffSections = <>
    {patch?.title !== undefined && <div className={styles.diffSection}>
      <small>标题</small>
      <div className={styles.diffTitle}>
        {before?.title && before.title !== patch.title && <del className={styles.diffDel}>{before.title}</del>}
        <ins className={styles.diffAdd}>{patch.title}</ins>
      </div>
    </div>}

    {tagDiff && <div className={styles.diffSection}>
      <small>标签</small>
      <div className={styles.diffTags}>
        {tagDiff.map((item, idx) => <span key={`${item.tag}-${idx}`} data-diff={item.kind}>
          {item.kind === "add" ? "+ " : item.kind === "remove" ? "- " : ""}#{item.tag}
        </span>)}
      </div>
    </div>}

    {patch?.body !== undefined && <div className={styles.diffSection}>
      {edits?.length ? <>
        <small>局部改动（{edits.length} 处）</small>
        <div className={styles.diffEdits}>
          {edits.map((edit, idx) => <div key={idx} className={styles.diffEditBlock}>
            <div className={styles.diffLineRemove}><span>-</span><pre>{edit.find}</pre></div>
            <div className={styles.diffLineAdd}><span>+</span><pre>{edit.replace || "（删除）"}</pre></div>
          </div>)}
        </div>
        <details><summary>完整正文 · {Array.from(patch.body).length} 字</summary><pre>{patch.body}</pre></details>
      </> : bodyDiff ? <>
        <small>正文改动对比</small>
        <div className={styles.diffEdits}>
          {bodyDiff.map((line, idx) => line.kind === "ellipsis"
            ? <div key={idx} className={styles.diffEllipsis}>… 省略 {line.count} 行未改动内容 …</div>
            : <div key={idx} className={line.kind === "add" ? styles.diffLineAdd : line.kind === "remove" ? styles.diffLineRemove : styles.diffLineSame}>
              <span>{line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}</span>
              <pre>{line.text || " "}</pre>
            </div>)}
        </div>
        <details><summary>完整正文 · {Array.from(patch.body).length} 字</summary><pre>{patch.body}</pre></details>
      </> : <details open={!applied && !run.undone}><summary>正文 · {Array.from(patch.body).length} 字</summary><pre>{patch.body}</pre></details>}
    </div>}
  </>;

  const appliedSummaryParts = [
    patch?.title ? `「${patch.title}」` : "正文改动",
    patch?.body ? `${Array.from(patch.body).length} 字` : null,
  ].filter(Boolean);

  return <div className={styles.candidate} data-applied={applied}>
    <header><Sparkles size={14} aria-hidden="true" /><strong>候选稿</strong>
      <span>{applied ? "已应用" : wasApplied ? "历史版本" : run.undone ? "已撤销" : run.status === "succeeded" ? "待确认" : run.status}</span></header>
    {textDrifted && <p className={styles.stale}>
      <CircleAlert size={12} aria-hidden="true" />右侧对应内容自生成后已有调整，{edits?.length ? "仅在原文仍唯一匹配时合并局部修改，冲突时会保留现稿与候选供对照" : "因版本已变化应用将提示冲突并保留现稿与候选供对照"}。
    </p>}

    {run.webSources && run.webSources.length > 0 && <div className={styles.webSourceList}>
      <small>本轮已查证来源（{run.webSources.length} 条）</small>
      {run.webSources.map((src) => (
        <div key={src.id} className={styles.webSourceItem}>
          <a href={src.url} target="_blank" rel="noreferrer">{src.title || src.url}</a>
        </div>
      ))}
    </div>}

    {applied ? <details className={styles.appliedSummary}>
      <summary>查看已应用内容（{appliedSummaryParts.join(" · ")}）</summary>
      <div className={styles.appliedSummaryBody}>{diffSections}</div>
    </details> : diffSections}

    <footer>
      {applied ? <>
        <small><Check size={13} /> 已应用到右侧画布</small>
        <div className={styles.candidateActions}>
          {onInspect && <button type="button" className={shell.quiet} onClick={() => onInspect(run.id)}><GitCompareArrows size={13} />查看对比</button>}
          {canUndo && <button type="button" className={shell.quiet} onClick={() => onUndo?.(run)}><RotateCcw size={13} />撤销这次修改</button>}
        </div>
      </> : <div className={styles.candidateActions}>
        {onInspect && <button type="button" className={shell.quiet} onClick={() => onInspect(run.id)}><GitCompareArrows size={13} />在右栏审阅</button>}
        <button type="button" className={shell.primary} disabled={applying || run.status !== "succeeded"} onClick={() => {
          if (applying) return;
          setApplying(true);
          void Promise.resolve(onApply(run)).then((ok) => {
            if (ok && !runs.some((item) => item.id === run.id)) onRefresh();
          }).finally(() => {
            setApplying(false);
          });
        }}>
          {applying ? "应用中…" : run.undone || wasApplied ? "重新应用" : "应用到笔记"}
        </button>
      </div>}
    </footer>
  </div>;
}

function MediaGalleryCard({
  batch, runs, currentCoverId, currentImageIds, currentVideoId, busyKey, onPreview, onAdopt, onResume,
}: {
  batch: MediaBatch;
  runs: Run[];
  currentCoverId?: string | null;
  currentImageIds?: string[];
  currentVideoId?: string | null;
  busyKey: string | null;
  onPreview: (item: { url: string; label: string; mediaId: string }) => void;
  onAdopt?: (key: string, input: { imageIds?: string[]; coverId?: string; videoId?: string }) => Promise<void>;
  onResume?: (runId: string) => void;
}) {
  const imageSet = useMemo(() => new Set(currentImageIds ?? []), [currentImageIds]);
  const resolved = batch.items.map((item) => {
    const liveRun = runs.find((run) => run.id === item.runId);
    const status: "queued" | "succeeded" | "failed" = liveRun
      ? (liveRun.status === "succeeded" ? "succeeded" : (liveRun.status === "failed" || liveRun.status === "cancelled") ? "failed" : "queued")
      : (item.status === "succeeded" ? "succeeded" : item.status === "failed" ? "failed" : "queued");
    const isVideo = item.mediaType === "video" || liveRun?.kind === "textToVideo" || liveRun?.kind === "imageToVideo";
    return {
      ...item,
      isVideo,
      status,
      error: liveRun?.error ?? undefined,
      url: creation.media(item.mediaId),
    };
  });
  const readyIds = resolved.filter((item) => item.status === "succeeded").map((item) => item.mediaId);
  const readyImageIds = resolved.filter((item) => item.status === "succeeded" && !item.isVideo).map((item) => item.mediaId);
  const allVideo = resolved.length > 0 && resolved.every((item) => item.isVideo);
  const allAdopted = readyImageIds.length > 0 && readyImageIds.every((id) => imageSet.has(id));
  const coverIsFirstReady = readyImageIds.length > 0 && currentCoverId === readyImageIds[0];
  const isBusy = busyKey !== null;

  const layout = resolved.length === 1 ? "single" : resolved.length === 2 ? "double" : "multi";

  return <div className={styles.mediaGallery} data-count={layout}>
    <header>
      <span className={styles.mediaGalleryTitle}>
        {allVideo ? <Video size={14} aria-hidden="true" /> : <ImageIcon size={14} aria-hidden="true" />}
        <strong>{allVideo ? "AI 生成视频" : batch.engine === "card" ? "文字卡片配图" : "AI 生成配图"}</strong>
      </span>
      <span className={styles.mediaGalleryCount}>{readyIds.length}/{resolved.length} 已就绪</span>
    </header>
    <div className={styles.mediaGrid}>
      {resolved.map((item) => {
        const isCover = !item.isVideo && currentCoverId === item.mediaId;
        const isImage = !item.isVideo && imageSet.has(item.mediaId);
        const isVideoAdopted = item.isVideo && currentVideoId === item.mediaId;
        return <div key={item.runId} className={styles.mediaThumbCard}>
          {item.status === "succeeded" ? (
            item.isVideo ? <>
              <div className={styles.mediaVideoWrap}>
                <video
                  src={item.url}
                  controls
                  playsInline
                  preload="metadata"
                  className={styles.mediaVideoPlayer}
                />
                {isVideoAdopted && <span className={styles.mediaStatusPill}>当前视频</span>}
              </div>
              <div className={styles.mediaThumbLabel} title={item.label}>
                {item.label}{item.duration ? ` · ${item.duration}s` : ""}
              </div>
              {onAdopt && <div className={styles.mediaVideoActions}>
                <button
                  type="button"
                  className={isVideoAdopted ? shell.tonal : shell.primary}
                  disabled={isBusy || isVideoAdopted}
                  onClick={() => void onAdopt(`${batch.key}:video:${item.mediaId}`, { videoId: item.mediaId })}
                >
                  {isVideoAdopted ? "当前笔记视频" : "设为笔记视频"}
                </button>
              </div>}
            </> : <>
              <button type="button" className={styles.mediaThumbTrigger} onClick={() => onPreview({ url: item.url, label: item.label, mediaId: item.mediaId })}
                title={`点击放大预览：${item.label}`}>
                <GridRevealThumb src={item.url} alt={item.label} />
                <span className={styles.mediaZoomBadge}><ZoomIn size={12} aria-hidden="true" /></span>
                {(isCover || isImage) && <span className={styles.mediaStatusPill}>{isCover ? "封面" : "已入配图"}</span>}
              </button>
              <div className={styles.mediaThumbLabel} title={item.label}>{item.label}</div>
              {onAdopt && <div className={styles.mediaThumbActions}>
                <button type="button" disabled={isBusy || isCover} onClick={() => void onAdopt(`${batch.key}:cover:${item.mediaId}`, { coverId: item.mediaId })}>
                  {isCover ? "当前封面" : "设为封面"}
                </button>
                <button type="button" disabled={isBusy || isImage} onClick={() => void onAdopt(`${batch.key}:img:${item.mediaId}`, { imageIds: [item.mediaId] })}>
                  {isImage ? "已加入" : "加入配图"}
                </button>
              </div>}
            </>
          ) : item.status === "failed" ? <div className={styles.mediaStateBox} data-state="failed">
            <CircleAlert size={18} aria-hidden="true" />
            <strong title={item.label}>{item.label}</strong>
            <small>{item.error || "生成失败"}</small>
            {onResume && item.error?.includes("继续") && <button type="button" className={shell.tonal} onClick={() => onResume(item.runId)}>
              继续查询
            </button>}
          </div> : (
            <GridRevealPending
              label={item.label}
              hint={item.isVideo ? "视频渲染中（约 1–3 分钟）…" : "生成中…"}
              isVideo={item.isVideo}
            />
          )}
        </div>;
      })}
    </div>
    {readyImageIds.length > 1 && onAdopt && <footer className={styles.mediaGalleryFooter}>
      <button type="button" className={shell.tonal} disabled={isBusy || allAdopted}
        onClick={() => void onAdopt(`${batch.key}:all`, { imageIds: readyImageIds })}>
        {allAdopted ? "已全部加入配图" : `全部加入配图 (${readyImageIds.length})`}
      </button>
      <button type="button" className={shell.primary} disabled={isBusy || (allAdopted && coverIsFirstReady)}
        onClick={() => void onAdopt(`${batch.key}:all-cover`, { imageIds: readyImageIds, coverId: readyImageIds[0] })}>
        {allAdopted && coverIsFirstReady ? "已设首图为封面" : "全部加入并设首图为封面"}
      </button>
    </footer>}
  </div>;
}

function WelcomeLogo() {
  const theme = useCreationTheme();
  const [phase, setPhase] = useState<"idle" | "loading" | "playing" | "fading">("idle");
  const fadeTimer = useRef<number | undefined>(undefined);
  const doneTimer = useRef<number | undefined>(undefined);
  const playToken = useRef(0);

  const clearTimers = useCallback(() => {
    window.clearTimeout(fadeTimer.current);
    window.clearTimeout(doneTimer.current);
    fadeTimer.current = undefined;
    doneTimer.current = undefined;
  }, []);

  useEffect(() => () => {
    playToken.current += 1;
    clearTimers();
  }, [clearTimers]);

  const startPlayback = () => {
    if (phase !== "idle") return;
    playToken.current += 1;
    clearTimers();
    setPhase("loading");
  };

  const handleGifLoad = (img: HTMLImageElement) => {
    const token = playToken.current;
    const revealAndSchedule = () => {
      if (playToken.current !== token) return;
      clearTimers();
      setPhase("playing");
      // One cycle is 48 frames at 20 fps (2400ms); start 240ms crossfade on the last held frames.
      fadeTimer.current = window.setTimeout(() => {
        if (playToken.current === token) setPhase("fading");
      }, 2160);
      doneTimer.current = window.setTimeout(() => {
        if (playToken.current === token) setPhase("idle");
      }, 2440);
    };
    if (typeof img.decode === "function") {
      void img.decode().catch(() => undefined).finally(revealAndSchedule);
    } else {
      revealAndSchedule();
    }
  };

  const handleGifError = () => {
    playToken.current += 1;
    clearTimers();
    setPhase("idle");
  };

  return (
    <button
      type="button"
      className={styles.emptyHero}
      aria-label="播放摘星动画"
      title="播放摘星动画"
      onClick={startPlayback}
    >
      <span className={styles.emptyHeroLayer} data-visible={phase !== "playing" ? "true" : "false"}>
        <BerryStarburst size={84} />
      </span>
      {phase !== "idle" && (
        <span className={styles.emptyHeroLayer} data-visible={phase === "playing" ? "true" : "false"}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={theme === "dark" ? "/brand-draw-dark.gif" : "/brand-draw.gif"}
            alt=""
            width={84}
            height={84}
            onLoad={(event) => handleGifLoad(event.currentTarget)}
            onError={handleGifError}
          />
        </span>
      )}
    </button>
  );
}

export function PiPanel(props: Props) {
  const session = usePiSession(props.draftId, props.enabled);
  const user = useCurrentUser();
  const id = session.state?.sessionId;
  const storageKey = user && id ? `star:composer:${user.id}:${props.draftId}:${id}` : "";
  return <SessionPanel key={storageKey} {...props} session={session} storageKey={storageKey} />;
}

export type { PiPanelHandle } from "./session-types";

type Editor = ReturnType<typeof useSessionEditor>;
type Timeline = ReturnType<typeof buildSessionTimeline>;
type SetNotice = React.Dispatch<React.SetStateAction<string | null>>;

function SessionPanel(panel: SessionPanelProps) {
  const { session, storageKey, draftId, enabled } = panel;
  const draft = useComposerDraft(storageKey);
  const [notice, setNotice] = useState<string | null>(null);
  const files = useSessionFiles(draftId, draft, setNotice);
  const send = useSessionSend(panel, draft.workspaceRefs, setNotice);
  const editor = useSessionEditor(storageKey, draft, files, send, setNotice);
  const menus = useModelMenus(session);
  const follow = useRef(true);
  usePanelHandle(panel, editor, send, files.loadFiles, follow, setNotice);
  const sessionBusy = Boolean(session.state?.busy);
  const busy = Boolean(session.state?.busy || session.retryInfo);
  const { messages, tools, artifacts } = session;
  const timeline = useMemo(() => buildSessionTimeline({ messages, tools, artifacts }, sessionBusy),
    [messages, tools, artifacts, sessionBusy]);
  const turn = getLiveTurn(panel, send.sending, sessionBusy, timeline);
  const { showCenteredEmpty } = turn;
  const { feedViewport, feed, syncFeedEdgeBlur } = useFeedScroll(
    session, timeline, follow, send.sending, sessionBusy, turn,
  );
  const media = useSessionArtifacts(panel, files.loadFiles);
  const { filePreview, setFilePreview } = files;
  const { previewItem, setPreviewItem, renderArtifact } = media;
  useEffect(() => {
    if (!filePreview && !previewItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (filePreview) setFilePreview(null);
      else if (previewItem) setPreviewItem(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filePreview, previewItem, setFilePreview, setPreviewItem]);

  const composerNode = (
    <SessionComposer panel={panel} editor={editor} draft={draft} files={files} menus={menus}
      sending={send.sending} busy={busy} showCenteredEmpty={showCenteredEmpty} setNotice={setNotice} />
  );

  return <>
    <SessionHeader panel={panel} busy={busy} />
    <FilePicker files={files} />
    <div ref={feedViewport} className={styles.feedViewport}>
      <div className={styles.feedEdgeBlurTop} aria-hidden="true" />
      <div
        ref={feed}
        className={`${shell.panelBody} ${styles.feed}`}
        data-empty={showCenteredEmpty ? "true" : undefined}
        role="log"
        aria-label="创作对话"
        onScroll={() => {
          const el = feed.current;
          if (!el) return;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          syncFeedEdgeBlur();
        }}
      >
        <div className={styles.feedInner}>
          {session.status === "error" && <div className={styles.notice} role="alert">
            <CircleAlert size={15} />{session.error}
            <button type="button" onClick={() => void session.open()}>重试</button>
          </div>}
          {session.status === "ready" && !session.readiness.ready && <div className={styles.notice} data-kind="warning" role="alert">
            <CircleAlert size={15} />{session.readiness.reason ?? "当前 Pi 文字模型或凭据不可用，请切换模型或完成配置。"}
          </div>}
          {session.messageStart > 0 && <div className={styles.notice} data-kind="info">
            <button
              type="button"
              className={shell.quiet}
              disabled={session.loadingHistory}
              onClick={() => {
                follow.current = false;
                void session.loadMoreHistory();
              }}
            >
              {session.loadingHistory ? "正在加载更早消息…" : `加载更早消息（还有 ${session.messageStart} 条）`}
            </button>
          </div>}
          {!enabled && <div className={styles.empty}><p>写作模型尚未配置，联系管理员配置后即可开始对话创作。</p></div>}
          {showCenteredEmpty && (
            <WelcomePanel panel={panel} editor={editor} sending={send.sending} sessionBusy={sessionBusy}>
              {composerNode}
            </WelcomePanel>
          )}
          <MessageHistory session={session} isLiveTurn={turn.isLiveTurn} timeline={timeline}
            send={send} busy={busy} setNotice={setNotice} renderArtifact={renderArtifact} />
          <LiveAssistant session={session} turn={turn} timeline={timeline} renderArtifact={renderArtifact} />
          {session.uiRequests.map((request) => (
            <UiRequestCard key={request.id} request={request} answer={(payload) => session.answer(request, payload)} />
          ))}
          <SessionNotices session={session} notice={notice} setNotice={setNotice} send={send} draft={draft} editor={editor} />
        </div>
      </div>
      <div className={styles.feedEdgeBlurBottom} aria-hidden="true" />
    </div>

    {!showCenteredEmpty && (
      <footer className={`${shell.compose} ${styles.composeArea}`}>
        {composerNode}
      </footer>
    )}

    <ReferenceDrawer files={files} busy={busy} workspaceRefs={draft.workspaceRefs} />
    <FilePreview files={files} draftId={draftId} />
    <MediaPreview panel={panel} media={media} />
  </>;
}

function usePanelHandle(
  { session, handleRef, draftId }: SessionPanelProps,
  { fillPromptToInput, input }: Editor,
  { piReady, piReadinessReason, sendingRef, fire }: SessionSend,
  loadFiles: SessionFiles["loadFiles"],
  follow: React.RefObject<boolean>,
  setNotice: SetNotice,
) {
  const { refresh: refreshPiSession } = session;
  useEffect(() => {
    if (handleRef) handleRef.current = {
      prefill: fillPromptToInput,
      generate: () => {
        if (!piReady) {
          setNotice(piReadinessReason ?? "写作助手尚未就绪，请稍候再试。");
          return;
        }
        if (session.uiRequests.length > 0) {
          setNotice("请先完成对话区中的需求对齐卡片，再继续操作。");
          return;
        }
        if (sendingRef.current || session.state?.busy || session.streaming) return;
        follow.current = true;
        void fire("按当前创作设置生成一篇完整笔记。", "send", "generate");
      },
      send: (value: string) => {
        if (!piReady) {
          setNotice(piReadinessReason ?? "写作助手尚未就绪，请稍候再试。");
          return;
        }
        if (session.uiRequests.length > 0) {
          setNotice("请先完成对话区中的需求对齐卡片，再继续操作。");
          return;
        }
        if (sendingRef.current || session.state?.busy || session.streaming) return;
        follow.current = true;
        void fire(value, "send", "chat");
      },
      focus: () => input.current?.focus(),
      refreshFiles: () => { void loadFiles().catch(() => undefined); },
      refreshSession: () => refreshPiSession(),
    };
    return () => { if (handleRef) handleRef.current = null; };
  }, [input, follow, sendingRef, setNotice, handleRef, fillPromptToInput, fire, loadFiles, refreshPiSession, piReady, piReadinessReason, session.state?.busy, session.streaming, session.uiRequests.length]);

  useEffect(() => {
    if (session.status !== "ready" || !session.state?.sessionId) return;
    window.dispatchEvent(new CustomEvent("zhaixing-pi-sessions-updated", { detail: { draftId } }));
  }, [draftId, session.status, session.state?.sessionId]);
}

function getLiveTurn({ session, storageKey, enabled }: SessionPanelProps, sending: boolean, sessionBusy: boolean, timeline: Timeline) {
  const hasMessages = session.messages.some((message) => message.role !== "system");
  const hasUiRequest = session.uiRequests.length > 0;
  const isLiveTurn = Boolean(sending || (sessionBusy && !hasUiRequest) || session.streaming || session.retryInfo
    || timeline.orphanTools.some((tool) => tool.status === "running"));
  const isTurnActive = Boolean(isLiveTurn || hasUiRequest);
  const showCenteredEmpty = Boolean(storageKey) && enabled && session.status === "ready" && !hasMessages && !isTurnActive;
  const runningTool = [...session.tools].reverse().find((tool) => tool.status === "running");
  const showLiveAssistant = (isLiveTurn && !hasUiRequest) || timeline.orphanArtifacts.length > 0;
  const activeAiStatus = session.retryInfo
    ? {
        state: "retrying" as const,
        label: `正在尝试重连 ${session.retryInfo.attempt}/${session.retryInfo.maxAttempts}`,
      }
    : runningTool
      ? mapToolToAiStatus(runningTool.name)
      : { state: "thinking" as const };
  return { showCenteredEmpty, isLiveTurn, hasUiRequest, runningTool, showLiveAssistant, activeAiStatus };
}

type LiveTurn = ReturnType<typeof getLiveTurn>;

function useFeedScroll(
  session: SessionPanelProps["session"],
  timeline: Timeline,
  follow: React.RefObject<boolean>,
  sending: boolean,
  sessionBusy: boolean,
  { showCenteredEmpty, showLiveAssistant }: LiveTurn,
) {
  const feedViewport = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  useEffect(() => {
    const region = feed.current;
    if (!region || !follow.current) return;
    if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (feed.current && follow.current) {
        feed.current.scrollTop = feed.current.scrollHeight;
      }
    });
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [follow, session.messages.length, session.streaming, session.tools.length, session.uiRequests.length, timeline.totalInlineCount, sending, sessionBusy]);

  const syncFeedEdgeBlur = useCallback(() => {
    const vp = feedViewport.current;
    const el = feed.current;
    if (!vp || !el) return;
    const fadeTop = !showCenteredEmpty && el.scrollTop > 6;
    const fadeBottom = !showCenteredEmpty && el.scrollHeight - el.scrollTop - el.clientHeight > 6;
    if (fadeTop) vp.setAttribute("data-fade-top", "true");
    else vp.removeAttribute("data-fade-top");
    if (fadeBottom) vp.setAttribute("data-fade-bottom", "true");
    else vp.removeAttribute("data-fade-bottom");
  }, [showCenteredEmpty]);

  useEffect(() => {
    const frame = requestAnimationFrame(syncFeedEdgeBlur);
    return () => cancelAnimationFrame(frame);
  }, [syncFeedEdgeBlur, session.messages.length, session.streaming, session.tools.length, timeline.totalInlineCount, showLiveAssistant]);

  useEffect(() => {
    const el = feed.current;
    const inner = el?.firstElementChild;
    if (!el) return;
    const observer = new ResizeObserver(syncFeedEdgeBlur);
    observer.observe(el);
    if (inner) observer.observe(inner);
    return () => observer.disconnect();
  }, [syncFeedEdgeBlur]);
  return { feed, feedViewport, syncFeedEdgeBlur };
}

function useSessionArtifacts(panel: SessionPanelProps, loadFiles: SessionFiles["loadFiles"]) {
  const {
    session, onRefreshRuns, onAdoptMedia, runs, revision, dirty, currentNote, onApply, onUndo,
    onInspectCandidate, draftId, syncedXhsNoteId, onSyncXhsReference, onWorkspaceMutated,
    currentCoverId, currentImageIds, currentVideoId, onResumeMedia,
  } = panel;
  const seenStageRuns = useRef(new Set<string>());
  const seenMediaRuns = useRef(new Set<string>());
  const [previewItem, setPreviewItem] = useState<{ url: string; label: string; mediaId: string } | null>(null);
  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);
  useEffect(() => {
    let added = false;
    for (const artifact of Object.values(session.artifacts)) {
      if (artifact.kind === "candidate" && !seenStageRuns.current.has(artifact.runId)) {
        seenStageRuns.current.add(artifact.runId);
        added = true;
      } else if (artifact.kind === "media") {
        for (const item of artifact.batch.items) {
          if (!seenMediaRuns.current.has(item.runId)) {
            seenMediaRuns.current.add(item.runId);
            added = true;
          }
        }
      }
    }
    for (const tool of session.tools) {
      if (tool.status === "running" || !tool.output) continue;
      if (tool.name === "star_stage_note") {
        const match = tool.output.match(/"runId":"([0-9a-f-]{36})"/);
        if (match && !seenStageRuns.current.has(match[1])) {
          seenStageRuns.current.add(match[1]);
          added = true;
        }
      } else if (tool.name === "star_render_cards" || tool.name === "star_generate_images" || tool.name === "star_generate_video") {
        const parsed = parseMediaBatchOutput(tool.output, tool.id);
        if (!parsed) continue;
        for (const item of parsed.items) {
          if (!seenMediaRuns.current.has(item.runId)) {
            seenMediaRuns.current.add(item.runId);
            added = true;
          }
        }
      }
    }
    if (added) onRefreshRuns();
  }, [session.artifacts, session.tools, onRefreshRuns]);

  const handleAdoptMedia = useCallback(async (key: string, payload: { imageIds?: string[]; coverId?: string; videoId?: string }) => {
    if (!onAdoptMedia || adoptingKey !== null) return;
    setAdoptingKey(key);
    try {
      await onAdoptMedia(payload);
    } finally {
      setAdoptingKey(null);
    }
  }, [onAdoptMedia, adoptingKey]);

  const renderArtifact = (artifact: InlineArtifact) => {
    if (artifact.kind === "candidate") {
      return <Candidate
        key={`cand-${artifact.runId}`}
        runId={artifact.runId}
        runs={runs}
        revision={revision}
        dirty={dirty}
        currentNote={currentNote}
        onApply={onApply}
        onUndo={onUndo}
        onInspect={onInspectCandidate}
        onRefresh={onRefreshRuns}
      />;
    }
    if (artifact.kind === "xhsNote") {
      return <XhsReferenceCard
        key={`xhs-${artifact.key}`}
        draftId={draftId}
        meta={artifact.note.meta}
        title={artifact.note.title}
        body={artifact.note.body}
        tags={artifact.note.tags}
        variant="inline"
        synced={syncedXhsNoteId === artifact.note.noteId}
        onSyncToBrief={onSyncXhsReference ? () => onSyncXhsReference(artifact.note) : undefined}
        onImageImported={() => {
          void loadFiles().catch(() => undefined);
          onWorkspaceMutated?.();
        }}
      />;
    }
    return <MediaGalleryCard
      key={`media-${artifact.batch.key}`}
      batch={artifact.batch}
      runs={runs}
      currentCoverId={currentCoverId}
      currentImageIds={currentImageIds}
      currentVideoId={currentVideoId}
      busyKey={adoptingKey}
      onPreview={setPreviewItem}
      onAdopt={onAdoptMedia ? handleAdoptMedia : undefined}
      onResume={onResumeMedia ? (runId) => { void onResumeMedia(runId); } : undefined}
    />;
  };

  return { renderArtifact, previewItem, setPreviewItem, adoptingKey, handleAdoptMedia };
}

type SessionArtifacts = ReturnType<typeof useSessionArtifacts>;

function MediaPreview({ panel, media }: { panel: SessionPanelProps; media: SessionArtifacts }) {
  const { onAdoptMedia, currentImageIds, currentCoverId } = panel;
  const { previewItem, setPreviewItem, adoptingKey, handleAdoptMedia } = media;
  return <>
    {previewItem && <div className={styles.lightboxBackdrop} role="dialog" aria-modal="true" aria-label={previewItem.label}
      onClick={() => setPreviewItem(null)}>
      <div className={styles.lightboxPanel} onClick={(event) => event.stopPropagation()}>
        <header className={styles.lightboxHead}>
          <strong title={previewItem.label}>{previewItem.label}</strong>
          <button type="button" aria-label="关闭大图预览" onClick={() => setPreviewItem(null)}><X size={18} /></button>
        </header>
        <div className={styles.lightboxMedia}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewItem.url} alt={previewItem.label} />
        </div>
        {onAdoptMedia && <footer className={styles.lightboxFoot}>
          <button type="button" className={shell.tonal} disabled={adoptingKey !== null || currentImageIds?.includes(previewItem.mediaId)}
            onClick={() => void handleAdoptMedia(`lightbox:img:${previewItem.mediaId}`, { imageIds: [previewItem.mediaId] })}>
            {currentImageIds?.includes(previewItem.mediaId) ? "已在配图区" : "加入配图"}
          </button>
          <button type="button" className={shell.primary} disabled={adoptingKey !== null || currentCoverId === previewItem.mediaId}
            onClick={() => void handleAdoptMedia(`lightbox:cover:${previewItem.mediaId}`, { coverId: previewItem.mediaId })}>
            {currentCoverId === previewItem.mediaId ? "当前封面" : "设为封面"}
          </button>
        </footer>}
      </div>
    </div>}
  </>;
}

function SessionHeader({ panel, busy }: { panel: SessionPanelProps; busy: boolean }) {
  const { leftToggle, onRename, name, session, briefPinned, onToggleBrief, briefOpen, briefMode, headerActions } = panel;
  return (
    <header className={shell.briefStrip}>
      <div className={shell.headLeft}>
        {leftToggle}
        <h1 tabIndex={-1} data-entry="conversation" className={shell.briefTitleHeading}>
          <button type="button" className={shell.noteName} title="重命名笔记" disabled={busy} onClick={onRename}>
            <span>{name || "未命名笔记"}</span>
          </button>
        </h1>
        <span className="sr-only" role="status">
          {session.status === "ready" ? "助手已就绪" : session.status === "error" ? "助手离线" : "正在连接"}
        </span>
        {!briefPinned && onToggleBrief && (
          <button
            type="button"
            className={shell.briefStripMain}
            aria-expanded={briefOpen}
            title="打开创作 Brief 设置"
            onClick={onToggleBrief}
          >
            <span className={shell.briefModeBadge}>{briefMode === "rewrite" ? "仿写" : "原创"}</span>
          </button>
        )}
      </div>
      <div className={shell.briefStripRight}>
        {headerActions}
        {!briefPinned && onToggleBrief && (
          <button
            type="button"
            className={shell.briefStripBtn}
            onClick={onToggleBrief}
          >
            {briefOpen ? "收起 Brief" : "设置 Brief"}
          </button>
        )}
      </div>
    </header>
  );
}

function WelcomePanel({ panel, editor, sending, sessionBusy, children }: {
  panel: SessionPanelProps;
  editor: Editor;
  sending: boolean;
  sessionBusy: boolean;
  children: ReactNode;
}) {
  const { onFillBrief, onOpenBrief } = panel;
  const { jotting: expanded, setPreviewMd, setJotting, focusComposer } = editor;
  return (
    <div className={styles.empty}>
      {!expanded && <>
        <WelcomeLogo />
        <WelcomeGreeting />
      </>}

      {children}

      {!expanded && <div className={styles.emptyActions}>
        <button
          type="button"
          className={styles.emptyPrimaryBtn}
          title="按创作 Brief 生成初稿"
          aria-label="按创作 Brief 生成初稿"
          disabled={sending || sessionBusy}
          onClick={onFillBrief}
        >
          <svg width="18" height="18" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M34 6 C35 23.5 36.2 27.5 55 30 C36.2 32.5 35 36.5 34 58 C33 36.5 31.8 32.5 13 30 C31.8 27.5 33 23.5 34 6 Z M36.8 28.2 L32.2 32.8 L31.2 31.8 L35.8 27.2 Z"
              fill="currentColor"
            />
            <path
              d="M49 11.5 V22.5 M43.5 17 H54.5"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="butt"
            />
            <path
              d="M14.4 45.0 A4.8 4.8 0 1 1 16.0 46.6"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="butt"
            />
            <path
              d="M29 18.5 C16.5 21.5 7 30 9.2 38 C10 40.8 11.8 42.4 13.5 43.1 M24.2 42.6 C27.2 42.1 29.8 41.3 32 40.3 M37.2 17.5 C39.5 17.1 41.6 16.9 43.2 16.9 M53.8 18.5 C58.5 21 58.2 25.6 53.5 28.8"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M17.5 22.8 L24.5 19.6"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </svg>
          <span className={styles.emptyActionLabel}>按创作 Brief 生成初稿</span>
        </button>
        {onOpenBrief && (
          <button
            type="button"
            className={shell.quiet}
            title="调整创作 Brief"
            aria-label="调整创作 Brief"
            onClick={onOpenBrief}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span className={styles.emptyActionLabel}>调整创作 Brief</span>
          </button>
        )}
        <button
          type="button"
          className={shell.quiet}
          title="灵感速记"
          aria-label="灵感速记"
          onClick={() => { setPreviewMd(false); setJotting(true); focusComposer(); }}
        >
          <PenLine size={14} aria-hidden="true" />
          <span className={styles.emptyActionLabel}>灵感速记</span>
        </button>
      </div>}
    </div>
  );
}

type MessageProps = {
  session: SessionPanelProps["session"];
  timeline: Timeline;
  renderArtifact: SessionArtifacts["renderArtifact"];
};

function LiveAssistant({ session, turn, timeline, renderArtifact }: MessageProps & { turn: LiveTurn }) {
  if (!turn.showLiveAssistant) return null;
  const active = turn.isLiveTurn && !turn.hasUiRequest;
  return <article className={styles.assistant}>
    <div className={styles.assistantBody}>
      {session.streaming?.text ? <Markdown text={session.streaming.text} /> : null}
      <TurnStatus key={active ? "active" : "idle"} active={active} session={session} turn={turn} />
      {timeline.orphanArtifacts.map(renderArtifact)}
    </div>
  </article>;
}

// Keep the turn clock running while streamed text temporarily hides the status.
function TurnStatus({ active, session, turn }: { active: boolean; session: SessionPanelProps["session"]; turn: LiveTurn }) {
  const [startedAt] = useState(() => active ? Date.now() : null);
  const visible = session.streaming?.text ? session.retryInfo || turn.runningTool : active;
  if (!visible) return null;
  return <AiStatus
    state={turn.activeAiStatus.state}
    label={turn.activeAiStatus.label}
    detail={turn.activeAiStatus.detail}
    startedAt={startedAt}
    onStop={session.retryInfo ? () => { void session.stop(); } : undefined}
    stopLabel="暂停"
  />;
}

function SessionNotices({ session, notice, setNotice, send, draft, editor }: {
  session: SessionPanelProps["session"];
  notice: string | null;
  setNotice: SetNotice;
  send: SessionSend;
  draft: ReturnType<typeof useComposerDraft>;
  editor: Editor;
}) {
  const { retry, setRetry, fire } = send;
  const { workspaceRefs, text, clearSent } = draft;
  const { setPreviewMd, setJotting } = editor;
  const lastNotice = session.notices.findLast((item) => item.kind !== "info");
  return <>
    {lastNotice && <div className={styles.notice} data-kind={lastNotice.kind} role="status">{lastNotice.text}</div>}
    {notice && <div className={styles.notice} data-kind="local" role="status">{notice}
      {retry && <button type="button" data-entry="pi-retry" onClick={() => {
        const payload = retry;
        setNotice(null);
        setRetry(null);
        void fire(payload.value, payload.mode, payload.kind, payload.original).then((sent) => {
          const sameRefs = !payload.original || JSON.stringify(payload.original.workspacePaths) === JSON.stringify(workspaceRefs.map(r => r.path));
          if (sent && text === payload.value && sameRefs) {
            clearSent();
            setPreviewMd(false);
            setJotting(false);
          }
        });
      }}>{retry.original ? "原样重试" : "重新发送"}</button>}
      <button type="button" aria-label="关闭提示" onClick={() => { setNotice(null); setRetry(null); }}><X size={12} /></button>
    </div>}
  </>;
}
