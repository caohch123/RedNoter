"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowUp, Bold, Check, ChevronDown, ChevronRight, CircleAlert, Copy, Cpu, Eye, FileText, Folder, FolderOpen, GitCompareArrows, Image as ImageIcon, Italic, List, ListOrdered, Loader2, Maximize2, Minimize2, Paperclip, PenLine, Plus, RefreshCw, RotateCcw, Send, SlidersHorizontal, Sparkles, Square, Trash2, Upload, Video, X, Zap, ZoomIn } from "lucide-react";
import { creation, type ParsedXhsNote, type Run } from "@/lib/api/creation";
import { pi, type PiAskQuestion, type PiFile, type PiFilesResult, type PiMessage, type PiModel, type PiUiAnswer, type PiUiRequest, type PiUploadSkipped, type PiWorkspaceRef } from "@/lib/api/pi";
import { useCurrentUser } from "@/components/workspace/CurrentUser";
import { topicPlaceholder, useComposerDraft } from "./composer-draft";
import { preparePrompt } from "./prompt";
import type { PiPrompt } from "@/lib/api/pi";
import { usePiSession } from "./use-pi-session";
import { Markdown } from "./Markdown";
import { applyMarkdownFormat, continueMarkdownListOnEnter, type MdFormatAction } from "./markdown-composer";
import { collapseDiffContext, diffLines, diffTags, parseMediaBatchOutput, parseXhsNoteOutput, type MediaBatch } from "./note-diff";
import { XhsReferenceCard } from "../XhsReferenceCard";
import { useUserPreferences } from "@/components/workspace/UserPreferencesContext";
import { BerryStarburst } from "@/components/ui/BerryStarburst";
import { ThinkingPrismIcon } from "@/components/ui/ThinkingPrismIcon";
import { AiStatus, type AiStatusState } from "./AiStatus";
import { GridRevealPending, GridRevealThumb } from "./GridRevealImage";
import { useCreationTheme } from "../CreationThemeToggle";
import {
  buildFileTree,
  collectFromDataTransfer,
  collectFromFileList,
  collectPastedMedia,
  formatBytes,
  MAX_WORKSPACE_BYTES,
  prepareUpload,
  UploadCancelledError,
  uploadInBatches,
  type CollectedUpload,
  type PreparedUpload,
  type TreeNode,
} from "./workspace-upload";
import styles from "./pi.module.css";
import shell from "../workspace.module.css";

const toolLabels: Record<string, string> = {
  star_note_snapshot: "查看当前笔记",
  star_stage_note: "生成修改候选",
  star_ask_user: "需求对齐",
  star_confirm_plan: "确认创作计划",
  star_render_cards: "生成文字卡片配图",
  star_generate_images: "AI 生成配图",
  star_generate_video: "AI 生成视频",
  star_fetch_xhs_note: "解析小红书链接",
  star_web_search: "联网搜索",
  star_fetch_webpage: "读取网页正文",
  read: "阅读参考资料",
  ls: "浏览资料目录",
  grep: "检索资料",
  find: "查找资料",
};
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

const textOf = (message: PiMessage) => {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => part && typeof part === "object" && (part as { type?: string }).type === "text"
    ? [(part as { text?: string }).text ?? ""] : []).join("\n");
};

function hasThinking(message: PiMessage) {
  const content = (message as { content?: unknown }).content;
  return Array.isArray(content) && content.some((part) => part?.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim());
}

const callsOf = (message: PiMessage) => {
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => part && typeof part === "object" && (part as { type?: string }).type === "toolCall"
    ? [part as { id: string; name: string; arguments: Record<string, unknown> }] : []);
};

/** 网关会把左栏设置拼成一整段上下文再发给 Pi；气泡里只留用户自己写的那句。 */
const CONTEXT_MARK = "【用户请求】";
const TRAILING_PROMPT_RE = /\n\n(?:请直接产出整篇笔记，并通过|如果现有主题和信息够清楚，请直接产出|这轮只改用户点名的部分：)[\s\S]*$/;
const spoken = (raw: string) => {
  const index = raw.lastIndexOf(CONTEXT_MARK);
  if (index === -1) return { text: raw.trim(), contextual: false };
  const text = raw.slice(index + CONTEXT_MARK.length).replace(TRAILING_PROMPT_RE, "").trim();
  return { text, contextual: true };
};

const queueText = (raw: string) => {
  const extracted = spoken(raw).text.replace(/\s+/g, " ").trim();
  if (!extracted || extracted.startsWith("【摘星上下文】")) return "等待发送的指令";
  return extracted;
};

function unwrapProviderError(raw: string): string {
  let current = raw.trim();
  for (let i = 0; i < 3; i++) {
    if (!current.startsWith("{") && !current.startsWith("[")) break;
    try {
      const parsed = JSON.parse(current) as { error?: { message?: string }; message?: string } | Array<{ error?: { message?: string } }>;
      const next = Array.isArray(parsed)
        ? parsed[0]?.error?.message
        : parsed.error?.message ?? parsed.message;
      if (typeof next === "string" && next.trim() && next.trim() !== current) {
        current = next.trim();
        continue;
      }
    } catch {
      break;
    }
    break;
  }
  return current.replace(/\s+/g, " ").trim();
}

function formatPiModelError(raw?: string): string {
  const detail = raw ? unwrapProviderError(raw) : "";
  const lower = detail.toLowerCase();
  if (/503|unavailable|high demand|overloaded|service unavailable/i.test(lower)) {
    return "当前模型正处于上游高峰拥堵（503），暂时无法响应，可稍后重试或切换回 DeepSeek。";
  }
  if (/429|resource_exhausted|quota|rate limit|too many requests/i.test(lower)) {
    return "当前模型免费配额或调用频率已达上限（429），可稍后再试或切换其他模型。";
  }
  if (/401|403|api key|unauthorized|permission_denied|forbidden/i.test(lower)) {
    return "模型密钥鉴权失败（401/403），请检查对应供应商的 API 凭据配置。";
  }
  if (/404|not found|no longer available/i.test(lower)) {
    return "所选模型暂不可用或已下线（404），请切换到其他可用模型。";
  }
  if (/timeout|timed out|econnreset|fetch failed|network|socket/i.test(lower)) {
    return "模型响应超时或网络连接中断，请点击重试或切换模型。";
  }
  return detail ? `模型调用失败：${detail.slice(0, 180)}` : "模型未能返回有效回复，请重试或切换模型。";
}

function lastUserPromptBefore(messages: PiMessage[], index: number): string {
  for (let i = index - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      const extracted = spoken(textOf(messages[i])).text.trim();
      if (extracted) return extracted;
    }
  }
  return "";
}

function webSearchOutputOf(output?: string): { query?: string; provider?: string; status?: "ok" | "empty" | "unavailable"; results: Array<{ title: string; url: string; snippet?: string }> } | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output) as {
      query?: string; provider?: string; status?: "ok" | "empty" | "unavailable";
      results?: Array<{ title?: string; url?: string; snippet?: string }>;
    };
    if (!Array.isArray(parsed.results)) return null;
    const results = parsed.results.flatMap((item) => item?.title && item?.url && /^https?:\/\//i.test(item.url)
      ? [{ title: item.title, url: item.url, snippet: item.snippet }] : []);
    return { query: parsed.query, provider: parsed.provider, status: parsed.status, results };
  } catch {
    return null;
  }
}

type TurnSummary = { text: string; sources: Array<{ title: string; url: string }> };

function ThoughtSummary({ summary }: { summary: TurnSummary }) {
  if (summary.sources.length === 0) return null;
  return <div className={styles.thoughtSummary}>
    <div className={styles.webSourceList}>
      <small>参考来源</small>
      {summary.sources.map((source) => <div className={styles.webSourceItem} key={source.url}>
        <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
      </div>)}
    </div>
  </div>;
}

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

function Drawer({ title, open, close, children, className }: { title: string; open: boolean; close: () => void; children: ReactNode; className?: string }) {
  if (!open) return null;
  return <div className={styles.drawer} role="dialog" aria-label={title}>
    <header><strong>{title}</strong><button type="button" aria-label="关闭" onClick={close}><X size={16} /></button></header>
    <div className={`${styles.drawerBody} ${className ?? ""}`}>{children}</div>
  </div>;
}

export type PiPanelHandle = {
  prefill: (prompt: string, generate?: boolean) => void;
  generate: () => void;
  send: (text: string) => void;
  focus: () => void;
  refreshFiles: () => void;
  refreshSession: () => Promise<void>;
};

type Props = {
  draftId: string;
  revision: number;
  dirty?: boolean;
  currentNote?: { title: string; body: string; tags: string[] };
  currentCoverId?: string | null;
  currentImageIds?: string[];
  currentVideoId?: string | null;
  name: string | null;
  enabled: boolean;
  leftToggle?: ReactNode;
  headerActions?: ReactNode;
  onRename: () => void;
  onFillBrief: () => void;
  onOpenBrief?: () => void;
  briefMode?: "original" | "rewrite";
  briefOpen?: boolean;
  briefPinned?: boolean;
  onToggleBrief?: () => void;
  runs: Run[];
  onApply: (run: Run) => Promise<boolean> | void;
  onUndo?: (run: Run) => void;
  onInspectCandidate?: (runId: string) => void;
  onAdoptMedia?: (input: { imageIds?: string[]; coverId?: string; videoId?: string }) => Promise<boolean>;
  onResumeMedia?: (runId: string) => Promise<boolean>;
  onRefreshRuns: () => void;
  onSyncXhsReference?: (note: ParsedXhsNote) => void;
  syncedXhsNoteId?: string | null;
  onWorkspaceMutated?: () => void;
  onStatusChange?: (status: { busy: boolean; pendingUi: boolean; ready: boolean; reason?: string }) => void;
  /** 发送前把右栏正在编辑的内容同步到服务端，返回最新草稿版本。 */
  onSync?: () => Promise<number | null>;
  generateImagePrompt?: string;
  generateVideoPrompt?: string;
  handleRef?: React.RefObject<PiPanelHandle | null>;
};

function normalizeFilesResult(result: PiFilesResult | null | undefined): PiFilesResult {
  const files = Array.isArray(result?.files) ? result.files : [];
  return {
    files,
    directories: Array.isArray(result?.directories) ? result.directories : [],
    totalBytes: typeof result?.totalBytes === "number"
      ? result.totalBytes
      : files.reduce((sum, item) => sum + (item.size ?? 0), 0),
    maxBytes: typeof result?.maxBytes === "number" ? result.maxBytes : MAX_WORKSPACE_BYTES,
  };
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

function SessionPanel({
  session, storageKey, onFillBrief,
  draftId, revision, dirty, currentNote, currentCoverId, currentImageIds, currentVideoId, name, enabled, leftToggle, headerActions,
  onRename, onOpenBrief, briefMode, briefOpen, briefPinned, onToggleBrief, runs, onApply, onUndo, onInspectCandidate, onAdoptMedia, onResumeMedia, onRefreshRuns, onSyncXhsReference, syncedXhsNoteId, onWorkspaceMutated, onStatusChange, onSync, generateImagePrompt, generateVideoPrompt, handleRef,
}: Props & { session: ReturnType<typeof usePiSession>; storageKey: string }) {
  const { preferences } = useUserPreferences();
  const enabledQuickCommands = preferences.create.chat.quickCommands.filter((item) => item.enabled);
  const enabledStarterChips = preferences.create.chat.starterChips.filter((item) => item.enabled);
  const { text, generate, workspaceRefs, setWorkspaceRefs, setText, clearSent, validateRefs } = useComposerDraft(storageKey);
  const [jotting, setJotting] = useState(false);
  const [previewMd, setPreviewMd] = useState(false);
  const [drawer, setDrawer] = useState<"files" | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = useState(false);
  const [filesInfo, setFilesInfo] = useState<PiFilesResult>({ files: [], directories: [], totalBytes: 0, maxBytes: MAX_WORKSPACE_BYTES });
  const [copied, setCopied] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set(["references"]));
  const [dragging, setDragging] = useState(false);
  const [pendingConflict, setPendingConflict] = useState<PreparedUpload | null>(null);
  const [uploading, setUploading] = useState<{ completedFiles: number; totalFiles: number; currentPath: string } | null>(null);
  const [uploadReport, setUploadReport] = useState<{
    savedCount: number;
    remappedNames: string[];
    skipped: PiUploadSkipped[];
    cancelled?: boolean;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ path: string; kind: "file" | "dir"; name: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [failedQueueThumbs, setFailedQueueThumbs] = useState<Set<string>>(() => new Set());
  const fileUpload = useRef<HTMLInputElement>(null);
  const modelAnchorRef = useRef<HTMLDivElement>(null);
  const thinkingAnchorRef = useRef<HTMLDivElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const collectingUpload = useRef(false);
  const dragDepth = useRef(0);
  const feedViewport = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const seenStageRuns = useRef(new Set<string>());
  const seenMediaRuns = useRef(new Set<string>());
  const [previewItem, setPreviewItem] = useState<{ url: string; label: string; mediaId: string } | null>(null);
  const [filePreview, setFilePreview] = useState<{
    file: PiFile;
    loading: boolean;
    error: string | null;
    text: string | null;
    mode: "image" | "video" | "markdown" | "text" | "binary";
  } | null>(null);
  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);
  const lastNotice = session.notices.findLast((item) => item.kind !== "info");

  const openFilePreview = useCallback(async (file: PiFile) => {
    const lower = file.name.toLowerCase();
    const isImage = file.mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/i.test(lower);
    const isMarkdown = file.mime === "text/markdown" || /\.(md|markdown)$/i.test(lower);
    const isText = isMarkdown || file.mime.startsWith("text/") || file.mime === "application/json" || /\.(txt|json|csv|ya?ml|xml|log)$/i.test(lower);
    if (isImage || file.mime.startsWith("video/")) {
      setFilePreview({ file, loading: false, error: null, text: null, mode: isImage ? "image" : "video" });
      return;
    }
    if (!isText) {
      setFilePreview({ file, loading: false, error: null, text: null, mode: "binary" });
      return;
    }
    const mode = isMarkdown ? "markdown" : "text";
    setFilePreview({ file, loading: true, error: null, text: null, mode });
    try {
      const response = await fetch(pi.fileUrl(draftId, file.path), { credentials: "same-origin" });
      if (!response.ok) throw new Error("无法加载文件内容");
      const bytes = await response.arrayBuffer();
      const decoded = new TextDecoder("utf-8").decode(bytes);
      setFilePreview((prev) => (prev?.file.path === file.path ? { ...prev, loading: false, text: decoded } : prev));
    } catch (cause) {
      setFilePreview((prev) => (prev?.file.path === file.path
        ? { ...prev, loading: false, error: cause instanceof Error ? cause.message : "预览失败" }
        : prev));
    }
  }, [draftId]);

  useEffect(() => {
    if (!filePreview && !previewItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (filePreview) setFilePreview(null);
      else if (previewItem) setPreviewItem(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filePreview, previewItem]);

  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  /** 同步或发送失败时暂存这一条；网络/503 失败保留原 requestId 供原样重试，409 冲突则换新 ID 重发。 */
  const [retry, setRetry] = useState<{
    value: string;
    mode: "send" | "steer" | "followUp";
    kind: "generate" | "chat";
    original?: PiPrompt;
    conflict?: boolean;
  } | null>(null);

  const piReady = session.status === "ready" && session.readiness.ready;
  const piReadinessReason = session.status === "error"
    ? (session.error || "写作助手连接离线")
    : session.status !== "ready"
      ? "写作助手正在连接中…"
      : !session.readiness.ready
        ? (session.readiness.reason || "Pi 文字模型暂不可用")
        : undefined;

  /** 所有发送入口都过这里：连点或两个按钮同点，只放一次请求。 */
  const fire = useCallback(async (
    value: string,
    mode: "send" | "steer" | "followUp" = "send",
    kind: "generate" | "chat" = "chat",
    original?: PiPrompt,
  ) => {
    if (!value.trim() || sendingRef.current) return false;
    if (!piReady) {
      setNotice(piReadinessReason ?? "写作助手暂不可用，请检查 Pi 模型与凭据配置。");
      return false;
    }
    sendingRef.current = true;
    setSending(true);
    try {
      // 先把手上的编辑同步到服务端，否则网关读到的还是上一版要求和事实。
      let target = revision;
      if (!original && onSync) {
        const synced = await onSync();
        if (synced === null) {
          setNotice("工作稿还没同步成功，先处理保存或版本冲突，再发送。");
          setRetry({ value, mode, kind, conflict: true });
          return false;
        }
        target = synced;
      }
      setRetry(null);
      const prompt = preparePrompt({
        text: value, mode, sessionId: session.state?.sessionId ?? "",
        revision: target, workspacePaths: workspaceRefs.map((ref) => ref.path), kind,
      }, original);
      const res = await session.send(prompt);
      if (!res.ok) {
        if (res.conflict) {
          void onRefreshRuns();
          setNotice(`${res.message} 已为你保留输入内容，同步后可点击重新发送。`);
          setRetry({ value, mode, kind, conflict: true });
        } else if (res.retryable) {
          setNotice(`${res.message} 可点击「原样重试」复用原请求编号，避免重复执行。`);
          setRetry({ value, mode, kind, original: prompt });
        } else {
          setNotice(res.message);
        }
        return false;
      }
      setNotice(null);
      return true;
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [session, piReady, piReadinessReason, revision, workspaceRefs, onSync, onRefreshRuns]);

  const piBusy = Boolean(sending || session.state?.busy || session.streaming || session.retryInfo);
  const hasPendingUi = session.uiRequests.length > 0;
  useEffect(() => {
    onStatusChange?.({
      busy: piBusy,
      pendingUi: hasPendingUi,
      ready: piReady,
      reason: piReadinessReason,
    });
  }, [onStatusChange, piBusy, hasPendingUi, piReady, piReadinessReason]);

  const loadFiles = useCallback(async () => {
    const normalized = normalizeFilesResult(await pi.files(draftId));
    setFilesInfo(normalized);
    return normalized;
  }, [draftId]);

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
  }, [text, setText, generate, focusComposer]);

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
  }, [handleRef, fillPromptToInput, fire, loadFiles, refreshPiSession, piReady, piReadinessReason, session.state?.busy, session.streaming, session.uiRequests.length]);

  useEffect(() => {
    if (session.status !== "ready" || !session.state?.sessionId) return;
    window.dispatchEvent(new CustomEvent("zhaixing-pi-sessions-updated", { detail: { draftId } }));
  }, [draftId, session.status, session.state?.sessionId]);

  type InlineArtifact =
    | { kind: "candidate"; runId: string }
    | { kind: "media"; batch: MediaBatch }
    | { kind: "xhsNote"; key: string; note: ParsedXhsNote };
  type ResolvedCall = { id: string; name: string; status: string; output?: string };

  const sessionBusy = Boolean(session.state?.busy);
  const timeline = useMemo(() => {
    const toolResultMap = new Map<string, { text: string; isError: boolean }>();
    for (const msg of session.messages) {
      if (msg.role !== "toolResult") continue;
      const tr = msg as { toolCallId?: string; content?: { text?: string }[]; isError?: boolean };
      if (!tr.toolCallId) continue;
      toolResultMap.set(tr.toolCallId, {
        text: (tr.content ?? []).map((part) => part.text ?? "").join("\n"),
        isError: Boolean(tr.isError),
      });
    }
    const liveToolMap = new Map(session.tools.map((tool) => [tool.id, tool]));
    const renderedCallIds = new Set<string>();
    const seenStages = new Set<string>();
    const seenBatches = new Set<string>();
    const seenXhsNotes = new Set<string>();

    const collectArtifacts = (items: { id: string; name: string; status: string; output?: string }[]): InlineArtifact[] => {
      const out: InlineArtifact[] = [];
      for (const item of items) {
        if (item.status !== "done") continue;
        const structured = session.artifacts[item.id];
        if (structured) {
          if (structured.kind === "candidate" && !seenStages.has(structured.runId)) {
            seenStages.add(structured.runId);
            out.push({ kind: "candidate", runId: structured.runId });
            continue;
          }
          if (structured.kind === "media" && !seenBatches.has(item.id)) {
            seenBatches.add(item.id);
            out.push({
              kind: "media",
              batch: {
                key: item.id,
                engine: structured.batch.engine,
                items: structured.batch.items.map((entry) => ({ ...entry, url: creation.media(entry.mediaId) })),
              },
            });
            continue;
          }
        }
        if (!item.output) continue;
        if (item.name === "star_stage_note") {
          const match = item.output.match(/"runId":"([0-9a-f-]{36})"/);
          if (match && !seenStages.has(match[1])) {
            seenStages.add(match[1]);
            out.push({ kind: "candidate", runId: match[1] });
          }
        } else if (item.name === "star_render_cards" || item.name === "star_generate_images" || item.name === "star_generate_video") {
          const parsed = parseMediaBatchOutput(item.output, item.id);
          if (parsed && !seenBatches.has(parsed.key)) {
            seenBatches.add(parsed.key);
            out.push({ kind: "media", batch: parsed });
          }
        } else if (item.name === "star_fetch_xhs_note") {
          const parsed = parseXhsNoteOutput(item.output);
          if (parsed && !seenXhsNotes.has(item.id)) {
            seenXhsNotes.add(item.id);
            out.push({ kind: "xhsNote", key: item.id, note: parsed });
          }
        }
      }
      return out;
    };

    const callsByIndex = new Map<number, ResolvedCall[]>();
    const artifactsByIndex = new Map<number, InlineArtifact[]>();
    let totalInlineCount = 0;

    session.messages.forEach((msg, index) => {
      if (msg.role !== "assistant") return;
      const calls = callsOf(msg);
      const resolvedCalls: ResolvedCall[] = calls.map((call) => {
        renderedCallIds.add(call.id);
        const persisted = toolResultMap.get(call.id);
        const live = liveToolMap.get(call.id);
        return {
          id: call.id,
          name: call.name,
          status: persisted ? (persisted.isError ? "failed" : "done") : live ? live.status : sessionBusy ? "running" : "done",
          output: persisted?.text ?? live?.output,
        };
      });
      callsByIndex.set(index, resolvedCalls);
      const artifacts = collectArtifacts(resolvedCalls);
      artifactsByIndex.set(index, artifacts);
      totalInlineCount += artifacts.length;
    });

    const orphanTools = session.tools.filter((tool) => !renderedCallIds.has(tool.id));
    const orphanArtifacts = collectArtifacts(orphanTools);
    totalInlineCount += orphanArtifacts.length;

    const summaries = new Map<number, TurnSummary>();
    let assistantIndex: number | undefined;
    let replyIndex: number | undefined;
    let thought = false;
    let failed = false;
    let steps = new Set<string>();
    let sources = new Map<string, { title: string; url: string }>();
    const finishTurn = () => {
      const index = replyIndex ?? assistantIndex;
      if (index !== undefined && (thought || steps.size || failed)) {
        const actions = [...steps].slice(0, 3);
        const text = actions.length ? `思考小结 · ${actions.join("、")}` : failed ? "思考小结 · 部分操作未完成" : "思考小结 · 已梳理当前请求";
        summaries.set(index, { text: actions.length && failed ? text + "，部分操作未完成" : text, sources: [...sources.values()].slice(0, 5) });
      }
      return index;
    };
    session.messages.forEach((msg, index) => {
      if (msg.role === "user") {
        finishTurn();
        assistantIndex = replyIndex = undefined;
        thought = failed = false;
        steps = new Set();
        sources = new Map();
      }
      if (msg.role !== "assistant") return;
      assistantIndex = index;
      if (textOf(msg) || artifactsByIndex.get(index)?.length) replyIndex = index;
      thought ||= hasThinking(msg);
      for (const call of callsByIndex.get(index) ?? []) {
        if (call.status === "failed") failed = true;
        if (call.status !== "done") continue;
        const action = ["ls", "read", "grep", "find"].includes(call.name) ? "梳理参考资料" : toolLabels[call.name];
        if (action) steps.add(action);
        if (call.name === "star_web_search") {
          for (const source of webSearchOutputOf(call.output)?.results ?? []) sources.set(source.url, source);
        }
      }
    });
    const currentSummary = finishTurn();
    return { summaries, currentSummary, artifactsByIndex, orphanTools, orphanArtifacts, totalInlineCount };
  }, [session.messages, session.tools, session.artifacts, sessionBusy]);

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
  }, [session.messages.length, session.streaming, session.tools.length, session.uiRequests.length, timeline.totalInlineCount, sending, sessionBusy]);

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

  useEffect(() => {
    let cancelled = false;
    void pi.files(draftId).then((result) => {
      if (!cancelled) {
        const files = normalizeFilesResult(result);
        setFilesInfo(files);
        validateRefs(files);
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [draftId, validateRefs]);

  useEffect(() => () => {
    uploadAbort.current?.abort();
  }, [draftId]);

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

  const fileTree = useMemo(
    () => buildFileTree(filesInfo.files, filesInfo.directories),
    [filesInfo.files, filesInfo.directories],
  );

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

  const fallbackModel = useMemo(() => (
    session.models.find((m) => m.provider === "deepseek" && m.id === "deepseek-v4-pro")
    ?? session.models.find((m) => m.provider === "deepseek")
    ?? null
  ), [session.models]);

  const handleRetryTurn = async (prompt: string, switchToFallback: boolean) => {
    if (!prompt.trim() || sending || busy) return;
    if (switchToFallback && fallbackModel) {
      await session.setModel(fallbackModel.provider, fallbackModel.id);
    }
    await fire(prompt, "send", "chat");
  };

  const busy = Boolean(session.state?.busy || session.retryInfo);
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

  const toggleDir = (path: string) => {
    setExpandedDirs((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleWorkspaceRef = (ref: PiWorkspaceRef) => {
    setFileError(null);
    setWorkspaceRefs((items) => {
      if (items.some((item) => item.path === ref.path)) {
        return items.filter((item) => item.path !== ref.path);
      }
      if (items.length >= 10) {
        setFileError("每轮对话最多引用 10 个资料文件或文件夹");
        return items;
      }
      return [...items, ref];
    });
  };

  const executeUpload = async (prepared: PreparedUpload, conflict: "overwrite" | "rename") => {
    setPendingConflict(null);
    setUploadReport(null);
    setFileError(null);
    const controller = new AbortController();
    uploadAbort.current = controller;
    setUploading({ completedFiles: 0, totalFiles: prepared.accepted.length, currentPath: "" });
    try {
      const result = await uploadInBatches({
        draftId,
        accepted: prepared.accepted,
        emptyDirs: prepared.emptyDirs,
        conflict,
        signal: controller.signal,
        onProgress: setUploading,
      });
      const remappedNames = Object.entries(result.rootMap)
        .filter(([from, to]) => from !== to)
        .map(([from, to]) => `${from} → ${to}`);
      if (prepared.reservedRemapped && !remappedNames.some((item) => item.startsWith("references →"))) {
        remappedNames.unshift("references → references-导入");
      }
      const addedDirs = new Set<string>();
      for (const item of result.saved) {
        if (item.path.includes("/")) addedDirs.add(item.path.split("/")[0]);
      }
      for (const mapped of Object.values(result.rootMap)) {
        if (mapped) addedDirs.add(mapped);
      }
      for (const dir of prepared.emptyDirs) {
        const top = dir.split("/")[0];
        if (top) addedDirs.add(result.rootMap[top] ?? top);
      }
      const addedRefs: PiWorkspaceRef[] = [
        ...Array.from(addedDirs, (dir) => ({ path: dir, kind: "dir" as const, name: dir })),
        ...result.saved
          .filter((item) => !item.path.includes("/"))
          .map((item) => ({ path: item.path, kind: "file" as const, name: item.name })),
      ];
      setExpandedDirs((current) => {
        const next = new Set(current);
        for (const dir of addedDirs) next.add(dir);
        return next;
      });
      if (addedRefs.length > 0) {
        setWorkspaceRefs((current) => {
          const next = [...current];
          for (const ref of addedRefs) {
            if (next.length >= 10) break;
            if (!next.some((existing) => existing.path === ref.path)) next.push(ref);
          }
          return next;
        });
      }
      await loadFiles().catch(() => undefined);
      const skipped = [...prepared.skipped, ...result.skipped];
      setUploadReport({
        savedCount: result.saved.length,
        remappedNames,
        skipped,
      });
      if (drawer !== "files" && skipped.length > 0) {
        setNotice(`已跳过 ${skipped.length} 项，点底栏「已导入」可查看详情`);
      }
    } catch (error) {
      await loadFiles().catch(() => undefined);
      if (error instanceof UploadCancelledError) {
        setUploadReport({ savedCount: 0, remappedNames: [], skipped: [], cancelled: true });
      } else {
        const msg = error instanceof Error ? error.message : "上传参考资料失败";
        setFileError(msg);
        if (drawer !== "files") setNotice(msg);
      }
    } finally {
      uploadAbort.current = null;
      setUploading(null);
    }
  };

  const handleCollected = async (collectPromise: Promise<CollectedUpload> | CollectedUpload) => {
    if (collectingUpload.current || uploadAbort.current || pendingConflict) return;
    collectingUpload.current = true;
    setFileError(null);
    setUploadReport(null);
    setPendingConflict(null);
    setPendingDelete(null);
    try {
      const collected = await collectPromise;
      if (!collected.files.length && !collected.emptyDirs.length && !collected.preSkipped.length) return;
      const latest = await loadFiles().catch(() => filesInfo);
      const prepared = prepareUpload(collected, latest.files, latest.directories, latest.totalBytes);
      if (!prepared.accepted.length && !prepared.emptyDirs.length) {
        setUploadReport({ savedCount: 0, remappedNames: [], skipped: prepared.skipped });
        if (prepared.skipped.length > 0) setDrawer("files");
        return;
      }
      if (prepared.conflicts.length > 0) {
        setPendingConflict(prepared);
        setDrawer("files");
        return;
      }
      await executeUpload(prepared, "overwrite");
    } catch {
      setNotice("无法读取选定的参考文件");
    } finally {
      collectingUpload.current = false;
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setFileError(null);
    try {
      const { deleted } = await pi.deleteFile(draftId, pendingDelete.path);
      setWorkspaceRefs((items) => items.filter((item) => item.path !== deleted && !item.path.startsWith(`${deleted}/`)));
      setPendingDelete(null);
      await loadFiles();
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "删除失败");
    }
  };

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

  const hasMessages = session.messages.some((message) => message.role !== "system");
  const hasUiRequest = session.uiRequests.length > 0;
  const isLiveTurn = Boolean(sending || (sessionBusy && !hasUiRequest) || session.streaming || session.retryInfo
    || timeline.orphanTools.some((tool) => tool.status === "running"));
  const isTurnActive = Boolean(isLiveTurn || hasUiRequest);
  const showCenteredEmpty = Boolean(storageKey) && enabled && session.status === "ready" && !hasMessages && !isTurnActive;
  const expanded = jotting;
  const runningTool = [...session.tools].reverse().find((tool) => tool.status === "running");
  const showLiveAssistant = (isLiveTurn && !hasUiRequest) || timeline.orphanArtifacts.length > 0;
  const [liveTurnStartedAt, setLiveTurnStartedAt] = useState<number | null>(null);
  const liveActive = Boolean(isLiveTurn && !hasUiRequest);

  useEffect(() => {
    if (liveActive) {
      setLiveTurnStartedAt((prev) => prev ?? Date.now());
    } else {
      setLiveTurnStartedAt(null);
    }
  }, [liveActive]);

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

  const activeAiStatus = session.retryInfo
    ? {
        state: "retrying" as const,
        label: `正在尝试重连 ${session.retryInfo.attempt}/${session.retryInfo.maxAttempts}`,
      }
    : runningTool
      ? mapToolToAiStatus(runningTool.name)
      : { state: "thinking" as const };
  const imagePromptText = generateImagePrompt || "请结合当前笔记内容，为这篇小红书笔记生成配图。";
  const videoPromptText = generateVideoPrompt || "请结合当前笔记内容，为这篇小红书笔记生成一条 5 秒竖屏短视频。";

  const composerNode = (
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
        {expanded && previewMd ? (
          <div className={styles.mdPreview} aria-label="Markdown 预览" tabIndex={-1}>
            {text.trim() ? <Markdown text={text} /> : <p className={styles.mdPreviewEmpty}>暂无内容可预览</p>}
          </div>
        ) : (
          <textarea
            ref={input}
            value={text}
            rows={generate ? Math.min(7, Math.max(3, text.split("\n").length)) : showCenteredEmpty ? 3 : 2}
            style={{ "--composer-rows": generate ? Math.min(7, Math.max(3, text.split("\n").length)) : showCenteredEmpty ? 3 : 2 } as CSSProperties}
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
            onKeyDown={(event) => {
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
              if (expanded && event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
                const el = event.currentTarget;
                const next = continueMarkdownListOnEnter(text, el.selectionStart, el.selectionEnd);
                if (next) {
                  event.preventDefault();
                  pendingSelectionRef.current = { start: next.start, end: next.end };
                  setText(next.value);
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey && (!expanded || event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void submit(busy ? "followUp" : "send");
              }
            }} />
        )}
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
      </div>
    </div>
  );

  return <>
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

    <input
      ref={fileUpload}
      type="file"
      multiple
      hidden
      data-entry="pi-file-upload"
      onChange={(event) => {
        const list = event.target.files;
        const collected = list ? collectFromFileList(list) : null;
        event.target.value = "";
        if (collected) void handleCollected(collected);
      }}
    />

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
        <div className={styles.empty}>
          {!expanded && <>
            <WelcomeLogo />
            <WelcomeGreeting />
          </>}

          {composerNode}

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
      )}

      {session.messages.map((message, index) => {
        if (message.role === "system" || message.role === "toolResult") return null;
        if (message.role === "user") {
          const said = spoken(textOf(message));
          return <article className={styles.user} key={index}>
            <p>{said.text}</p>
            {said.contextual && <span className={styles.contextTag} title="已同步创作 Brief 的主题、卖点、人群和当前正文">已带入笔记设置</span>}
          </article>;
        }
        if (message.role !== "assistant") return null;
        const body = textOf(message);
        const summary = isLiveTurn && index === timeline.currentSummary ? undefined : timeline.summaries.get(index);
        const inlineArtifacts = timeline.artifactsByIndex.get(index) ?? [];
        const stopReason = typeof (message as { stopReason?: unknown }).stopReason === "string"
          ? (message as { stopReason: string }).stopReason
          : undefined;
        const errorMessage = typeof (message as { errorMessage?: unknown }).errorMessage === "string"
          ? (message as { errorMessage: string }).errorMessage
          : undefined;
        const messageModel = typeof (message as { model?: unknown }).model === "string"
          ? (message as { model: string }).model
          : undefined;
        const isErrorTurn = stopReason === "error";
        const isAbortedEmpty = stopReason === "aborted" && !body && !inlineArtifacts.length;
        if (!summary?.sources.length && !body && !inlineArtifacts.length && !isErrorTurn && !isAbortedEmpty) {
          return null;
        }
        const retryPromptText = isErrorTurn ? lastUserPromptBefore(session.messages, index) : "";
        const isLatestAssistant = !session.messages.slice(index + 1).some((item) => item.role === "assistant" || item.role === "user");
        const canSwitchFallback = Boolean(
          fallbackModel
          && (session.state?.model?.provider !== fallbackModel.provider || session.state?.model?.id !== fallbackModel.id),
        );
        return <article className={styles.assistant} key={index}>
          <div className={styles.assistantBody}>
            {summary && summary.sources.length > 0 && <ThoughtSummary summary={summary} />}
            {body && <Markdown text={body} />}
            {isErrorTurn && !body && (
              <div className={styles.assistantErrorInline} role="alert">
                <p className={styles.assistantErrorText}>
                  模型回复失败{messageModel ? `（${messageModel}）` : ""}：{formatPiModelError(errorMessage)}
                </p>
                {isLatestAssistant && retryPromptText && (
                  <div className={styles.assistantErrorActions}>
                    <button
                      type="button"
                      className={styles.assistantErrorLink}
                      disabled={sending || busy}
                      onClick={() => { void handleRetryTurn(retryPromptText, false); }}
                    >
                      <RotateCcw size={12} aria-hidden="true" />重试
                    </button>
                    {canSwitchFallback && fallbackModel && (
                      <button
                        type="button"
                        className={styles.assistantErrorLink}
                        disabled={sending || busy}
                        onClick={() => { void handleRetryTurn(retryPromptText, true); }}
                      >
                        <Zap size={12} aria-hidden="true" />切换回 {fallbackModel.name} 并重试
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {isAbortedEmpty && <p className={styles.abortedNote}>已中止本次生成</p>}
            {body && <div className={styles.messageActions}>
              <button type="button" title="复制这条回复" aria-label="复制这条回复" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(body);
                  setCopied(index);
                  setTimeout(() => setCopied(null), 1600);
                } catch {
                  setNotice("浏览器拒绝了剪贴板访问，可以手动选中文案复制");
                }
              }}>{copied === index ? <Check size={13} /> : <Copy size={13} />}{copied === index ? "已复制" : "复制"}</button>
            </div>}
            {inlineArtifacts.map(renderArtifact)}
          </div>
        </article>;
      })}

      {showLiveAssistant && <article className={styles.assistant}>
        <div className={styles.assistantBody}>
          {session.streaming?.text
            ? (
              <>
                <Markdown text={session.streaming.text} />
                {(session.retryInfo || runningTool) && (
                  <AiStatus
                    state={activeAiStatus.state}
                    label={activeAiStatus.label}
                    detail={activeAiStatus.detail}
                    startedAt={liveTurnStartedAt}
                    onStop={session.retryInfo ? () => { void session.stop(); } : undefined}
                    stopLabel="暂停"
                  />
                )}
              </>
            )
            : isLiveTurn && !hasUiRequest && (
              <AiStatus
                state={activeAiStatus.state}
                label={activeAiStatus.label}
                detail={activeAiStatus.detail}
                startedAt={liveTurnStartedAt}
                onStop={session.retryInfo ? () => { void session.stop(); } : undefined}
                stopLabel="暂停"
              />
            )}
          {timeline.orphanArtifacts.map(renderArtifact)}
        </div>
      </article>}

      {session.uiRequests.map((request) => (
        <UiRequestCard key={request.id} request={request} answer={(payload) => session.answer(request, payload)} />
      ))}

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
      </div>
    </div>
      <div className={styles.feedEdgeBlurBottom} aria-hidden="true" />
    </div>

    {!showCenteredEmpty && (
      <footer className={`${shell.compose} ${styles.composeArea}`}>
        {composerNode}
      </footer>
    )}

    <Drawer title="参考资料" open={drawer === "files"} close={() => { setPendingDelete(null); setPendingConflict(null); setDrawer(null); }}>
      <div
        className={`${styles.dropZone} ${dragging ? styles.dropActive : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (busy || uploading) return;
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = busy || uploading ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (busy || uploading || !event.dataTransfer) return;
          // 必须在任何 await 之前读取 DataTransfer 条目，否则浏览器会清空列表。
          const collectedPromise = collectFromDataTransfer(event.dataTransfer);
          void handleCollected(collectedPromise);
        }}
      >
        <div className={styles.drawerActions}>
          <button type="button" disabled={busy || Boolean(uploading)} onClick={() => fileUpload.current?.click()}><Upload size={14} />上传文件</button>
          <button type="button" disabled={Boolean(uploading)} onClick={() => void loadFiles()}><RefreshCw size={13} />刷新</button>
          <span className={styles.quota}>{formatBytes(filesInfo.totalBytes)} / {formatBytes(filesInfo.maxBytes)}</span>
        </div>

        {dragging && <div className={styles.dropBanner}><Upload size={15} />松开鼠标即可导入文件</div>}
        {busy && <p className={styles.busyBanner}>助手正在回复中，暂时不能上传或删除参考资料。</p>}
        {fileError && <div className={styles.wsCard} data-kind="danger" role="alert">
          <div className={styles.wsCardHead}><strong>操作提示</strong><button type="button" aria-label="关闭错误提示" onClick={() => setFileError(null)}><X size={13} /></button></div>
          <span>{fileError}</span>
        </div>}

        {uploading && <div className={styles.wsCard} role="status">
          <div className={styles.wsCardHead}>
            <strong>正在上传参考资料（{uploading.completedFiles} / {uploading.totalFiles}）</strong>
            <button type="button" onClick={() => uploadAbort.current?.abort()}>取消</button>
          </div>
          <div className={styles.progressTrack}>
            <div className={styles.progressBar} style={{ width: `${uploading.totalFiles ? Math.round((uploading.completedFiles / uploading.totalFiles) * 100) : 100}%` }} />
          </div>
          {uploading.currentPath && <small className={styles.muted}>{uploading.currentPath}</small>}
        </div>}

        {pendingConflict && <div className={styles.wsCard} data-kind="warn" role="alertdialog" aria-label="处理同名冲突">
          <strong>资料库中已存在同名文件或文件夹</strong>
          <span>检测到冲突：{pendingConflict.conflicts.slice(0, 5).join("、")}{pendingConflict.conflicts.length > 5 ? ` 等 ${pendingConflict.conflicts.length} 项` : ""}</span>
          <div className={styles.wsCardActions}>
            <button type="button" className={shell.primary} onClick={() => void executeUpload(pendingConflict, "overwrite")}>覆盖合并</button>
            <button type="button" className={shell.tonal} onClick={() => void executeUpload(pendingConflict, "rename")}>另存为新目录</button>
            <button type="button" className={shell.quiet} onClick={() => setPendingConflict(null)}>取消</button>
          </div>
        </div>}

        {pendingDelete && <div className={styles.wsCard} data-kind="danger" role="alertdialog" aria-label="确认删除">
          <strong>确认删除{pendingDelete.kind === "dir" ? "文件夹" : "文件"}「{pendingDelete.path}」？</strong>
          <span>{pendingDelete.kind === "dir" ? "目录内所有文件都会从当前笔记的参考资料中移除。" : "删除后将无法恢复。"}</span>
          <div className={styles.wsCardActions}>
            <button type="button" className={shell.primary} onClick={() => void confirmDelete()}>确认删除</button>
            <button type="button" className={shell.quiet} onClick={() => setPendingDelete(null)}>取消</button>
          </div>
        </div>}

        {uploadReport && <div className={styles.wsCard} role="status">
          <div className={styles.wsCardHead}>
            <strong>{uploadReport.cancelled ? "已取消后续上传" : `已保存 ${uploadReport.savedCount} 个参考文件`}</strong>
            <button type="button" aria-label="关闭上传报告" onClick={() => setUploadReport(null)}><X size={13} /></button>
          </div>
          {uploadReport.remappedNames.length > 0 && <small className={styles.muted}>目录已映射：{uploadReport.remappedNames.join("；")}</small>}
          {uploadReport.skipped.length > 0 && <details>
            <summary>已跳过 {uploadReport.skipped.length} 项（系统目录 / 不支持格式 / 超限）</summary>
            <ul className={styles.skipList}>
              {uploadReport.skipped.slice(0, 50).map((item, index) => <li key={`${item.path}-${index}`}>{item.path} — {item.detail}</li>)}
              {uploadReport.skipped.length > 50 && <li>……其余 {uploadReport.skipped.length - 50} 项已省略</li>}
            </ul>
          </details>}
        </div>}

        {fileTree.length === 0
          ? <p className={styles.muted}>还没有上传参考资料。点击「选择文件夹」「上传文件」，或将文件夹直接拖到这里。</p>
          : <WorkspaceTree
            nodes={fileTree}
            expanded={expandedDirs}
            onToggle={toggleDir}
            workspaceRefs={workspaceRefs}
            onToggleRef={toggleWorkspaceRef}
            onPreviewFile={(file) => void openFilePreview(file)}
            onAskDelete={setPendingDelete}
            busy={busy || Boolean(uploading)}
          />}
      </div>
    </Drawer>

    {filePreview && <div className={styles.lightboxBackdrop} role="dialog" aria-modal="true" aria-label={`预览 ${filePreview.file.name}`}
      onClick={() => setFilePreview(null)}>
      <div className={`${styles.lightboxPanel} ${styles.filePreviewPanel}`} onClick={(event) => event.stopPropagation()}>
        <header className={styles.lightboxHead}>
          <strong title={filePreview.file.path}>{filePreview.file.name}</strong>
          <button type="button" aria-label="关闭文件预览" onClick={() => setFilePreview(null)}><X size={18} /></button>
        </header>
        <div className={styles.filePreviewBody}>
          {filePreview.loading ? (
            <p className={styles.muted}><Loader2 size={14} className={styles.spin} /> 正在读取文件内容…</p>
          ) : filePreview.error ? (
            <p className={styles.muted}>{filePreview.error}</p>
          ) : filePreview.mode === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pi.fileUrl(draftId, filePreview.file.path)} alt={filePreview.file.name} className={styles.filePreviewImg} />
          ) : filePreview.mode === "video" ? (
            <video src={pi.fileUrl(draftId, filePreview.file.path)} aria-label={filePreview.file.name} controls playsInline preload="metadata" className={styles.filePreviewImg} />
          ) : filePreview.mode === "markdown" ? (
            <div className={styles.filePreviewMarkdown}>
              <Markdown text={filePreview.text ?? ""} />
            </div>
          ) : filePreview.mode === "text" ? (
            <pre className={styles.filePreviewPre}>{filePreview.text ?? ""}</pre>
          ) : (
            <div className={styles.filePreviewFallback}>
              <p className={styles.muted}>当前文件格式（{filePreview.file.mime}）暂不支持直接预览。</p>
              <a className={shell.tonal} href={pi.fileUrl(draftId, filePreview.file.path)} target="_blank" rel="noreferrer">在新标签页打开</a>
            </div>
          )}
        </div>
      </div>
    </div>}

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

function WorkspaceTree({
  nodes, expanded, onToggle, workspaceRefs, onToggleRef, onPreviewFile, onAskDelete, busy,
}: {
  nodes: TreeNode[];
  expanded: Set<string>;
  onToggle: (path: string) => void;
  workspaceRefs: PiWorkspaceRef[];
  onToggleRef: (ref: PiWorkspaceRef) => void;
  onPreviewFile: (file: PiFile) => void;
  onAskDelete: (target: { path: string; kind: "file" | "dir"; name: string }) => void;
  busy: boolean;
}) {
  return <ul className={styles.treeBox}>
    {nodes.map((node) => {
      const isRef = workspaceRefs.some((item) => item.path === node.path);
      if (node.kind === "dir") {
        const isOpen = expanded.has(node.path);
        return <li key={node.path} className={styles.treeNode}>
          <div className={styles.treeRow} data-dir="true">
            <button type="button" className={styles.treeToggle} aria-expanded={isOpen} onClick={() => onToggle(node.path)} title={node.path}>
              {isOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              {isOpen ? <FolderOpen size={14} aria-hidden="true" /> : <Folder size={14} aria-hidden="true" />}
              <span>{node.name}</span>
            </button>
            {node.readonly && <span className={styles.readonlyTag}>系统资料</span>}
            <span className={styles.treeMeta}>{node.fileCount} 项 · {formatBytes(node.totalSize)}</span>
            <div className={styles.rowActions}>
              <button type="button" data-active={isRef} onClick={() => onToggleRef({ path: node.path, kind: "dir", name: node.name })}>
                {isRef ? "已引用" : "引用"}
              </button>
              {!node.readonly && <button type="button" data-danger="true" disabled={busy} aria-label={`删除文件夹 ${node.name}`} title="删除文件夹"
                onClick={() => onAskDelete({ path: node.path, kind: "dir", name: node.name })}>
                <Trash2 size={13} />
              </button>}
            </div>
          </div>
          {isOpen && node.children.length > 0 && <div className={styles.treeChildren}>
            <WorkspaceTree
              nodes={node.children}
              expanded={expanded}
              onToggle={onToggle}
              workspaceRefs={workspaceRefs}
              onToggleRef={onToggleRef}
              onPreviewFile={onPreviewFile}
              onAskDelete={onAskDelete}
              busy={busy}
            />
          </div>}
        </li>;
      }
      const isReadonlyRef = node.path.startsWith("references/");
      return <li key={node.path} className={styles.treeNode}>
        <div className={styles.treeRow} data-dir="false">
          <div className={styles.treeIdentity}>
            <FileText size={14} aria-hidden="true" />
            <strong title={node.path}>{node.name}</strong>
            <span className={styles.treeMeta}>{formatBytes(node.file.size)}{node.file.reference ? ` · v${node.file.reference.version}` : ""}</span>
          </div>
          <div className={styles.rowActions}>
            <button type="button" onClick={() => onPreviewFile(node.file)}>预览</button>
            <button type="button" data-active={isRef} onClick={() => onToggleRef({ path: node.path, kind: "file", name: node.name })}>
              {isRef ? "已引用" : "引用"}
            </button>
            {!isReadonlyRef && <button type="button" data-danger="true" disabled={busy} aria-label={`删除文件 ${node.name}`} title="删除文件"
              onClick={() => onAskDelete({ path: node.path, kind: "file", name: node.name })}>
              <Trash2 size={13} />
            </button>}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}
