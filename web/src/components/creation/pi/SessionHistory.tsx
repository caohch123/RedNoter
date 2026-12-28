"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy, RotateCcw, Zap } from "lucide-react";
import type { PiMessage } from "@/lib/api/pi";
import type { SessionPanelProps } from "./session-types";
import type { SessionSend } from "./use-session-send";
import { spoken, textOf, type TurnSummary, type InlineArtifact, type buildSessionTimeline } from "./session-timeline";
import { Markdown } from "./Markdown";
import styles from "./pi.module.css";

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

type HistoryProps = {
  session: SessionPanelProps["session"];
  timeline: ReturnType<typeof buildSessionTimeline>;
  renderArtifact: (artifact: InlineArtifact) => ReactNode;
  isLiveTurn: boolean;
  send: SessionSend;
  busy: boolean;
  setNotice: (notice: string) => void;
};

export function MessageHistory(props: HistoryProps) {
  const { session } = props;
  const [copied, setCopied] = useState<number | null>(null);
  return <>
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
      return <AssistantReply key={index} message={message} index={index} history={props}
        copied={copied === index} setCopied={setCopied} />;
    })}
  </>;
}

function AssistantReply({ message, index, history, copied, setCopied }: {
  message: PiMessage;
  index: number;
  history: HistoryProps;
  copied: boolean;
  setCopied: (index: number | null) => void;
}) {
  const { isLiveTurn, timeline, renderArtifact, setNotice } = history;
  const body = textOf(message);
  const summary = isLiveTurn && index === timeline.currentSummary ? undefined : timeline.summaries.get(index);
  const inlineArtifacts = timeline.artifactsByIndex.get(index) ?? [];
  const stopReason = "stopReason" in message ? message.stopReason : undefined;
  const isErrorTurn = stopReason === "error";
  const isAbortedEmpty = stopReason === "aborted" && !body && !inlineArtifacts.length;
  if (!summary?.sources.length && !body && !inlineArtifacts.length && !isErrorTurn && !isAbortedEmpty) {
    return null;
  }
  return <article className={styles.assistant}>
    <div className={styles.assistantBody}>
      {summary && summary.sources.length > 0 && <ThoughtSummary summary={summary} />}
      {body && <Markdown text={body} />}
      {isErrorTurn && !body && <ReplyError message={message} index={index} history={history} />}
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
        }}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "已复制" : "复制"}</button>
      </div>}
      {inlineArtifacts.map(renderArtifact)}
    </div>
  </article>;
}

function ReplyError({ message, index, history }: { message: PiMessage; index: number; history: HistoryProps }) {
  const { session, send, busy } = history;
  const { sending, fire } = send;
  const errorMessage = "errorMessage" in message && typeof message.errorMessage === "string" ? message.errorMessage : undefined;
  const messageModel = "model" in message && typeof message.model === "string" ? message.model : undefined;
  const retryPromptText = lastUserPromptBefore(session.messages, index);
  const fallbackModel = session.models.find((m) => m.provider === "deepseek" && m.id === "deepseek-v4-pro")
    ?? session.models.find((m) => m.provider === "deepseek");
  const isLatestAssistant = !session.messages.slice(index + 1).some((item) => item.role === "assistant" || item.role === "user");
  const canSwitchFallback = Boolean(
    fallbackModel
    && (session.state?.model?.provider !== fallbackModel.provider || session.state?.model?.id !== fallbackModel.id),
  );
  const handleRetryTurn = async (prompt: string, switchToFallback: boolean) => {
    if (!prompt.trim() || sending || busy) return;
    if (switchToFallback && fallbackModel) {
      await session.setModel(fallbackModel.provider, fallbackModel.id);
    }
    await fire(prompt, "send", "chat");
  };
  return (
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
  );
}
