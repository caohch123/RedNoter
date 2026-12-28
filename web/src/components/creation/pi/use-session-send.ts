import { useCallback, useEffect, useRef, useState } from "react";
import type { PiPrompt, PiWorkspaceRef } from "@/lib/api/pi";
import { preparePrompt } from "./prompt";
import type { SessionPanelProps } from "./session-types";

export function useSessionSend(
  { session, revision, onSync, onRefreshRuns, onStatusChange }: SessionPanelProps,
  workspaceRefs: PiWorkspaceRef[],
  setNotice: React.Dispatch<React.SetStateAction<string | null>>,
) {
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
  }, [session, piReady, piReadinessReason, revision, workspaceRefs, onSync, onRefreshRuns, setNotice]);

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

  return { sending, sendingRef, retry, setRetry, piReady, piReadinessReason, fire };
}

export type SessionSend = ReturnType<typeof useSessionSend>;
