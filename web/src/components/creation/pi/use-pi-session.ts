"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { acknowledgePrompt, isSettled, type PiActiveRequest } from "./prompt";
import { ApiError } from "@/lib/api/client";
import {
  pi,
  type PiArtifact,
  type PiEvent,
  type PiMessage,
  type PiModel,
  type PiPrompt,
  type PiRequestStatus,
  type PiState,
  type PiUiRequest,
  type PiUiAnswer,
} from "@/lib/api/pi";

type ToolRun = { id: string; name: string; args: Record<string, unknown>; output?: string; status: "running" | "done" | "failed"; durationMs?: number };

export type PiSendResult =
  | { ok: true; requestId: string }
  | { ok: false; requestId: string; code: string; status: number; message: string; retryable: boolean; conflict: boolean };



type SessionNotice = { id: string; text: string; kind: "info" | "warning" | "error" };
type SessionRetryInfo = { attempt: number; maxAttempts: number; delayMs?: number; errorMessage?: string };

type SessionStore = {
  key: string | null;
  status: "idle" | "opening" | "ready" | "error";
  error: string;
  state: PiState | null;
  models: PiModel[];
  messages: PiMessage[];
  messageStart: number;
  loadingHistory: boolean;
  artifacts: Record<string, PiArtifact>;
  streaming: { text: string; thinking: string } | null;
  tools: ToolRun[];
  uiRequests: PiUiRequest[];
  notices: SessionNotice[];
  compacting: boolean;
  retryInfo: SessionRetryInfo | null;
  activeRequest: PiActiveRequest | null;
};

function createEmptyStore(key: string | null, status: "idle" | "opening" | "ready" | "error"): SessionStore {
  return {
    key,
    status,
    error: "",
    state: null,
    models: [],
    messages: [],
    messageStart: 0,
    loadingHistory: false,
    artifacts: {},
    streaming: null,
    tools: [],
    uiRequests: [],
    notices: [],
    compacting: false,
    retryInfo: null,
    activeRequest: null,
  };
}

const textOf = (message: PiMessage) => {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => part && typeof part === "object" && (part as { type?: string }).type === "text"
    ? [(part as { text?: string }).text ?? ""] : []).join("");
};

function artifactsToMap(list?: PiArtifact[]): Record<string, PiArtifact> {
  const map: Record<string, PiArtifact> = {};
  for (const item of list ?? []) {
    map[item.toolCallId] = item;
  }
  return map;
}

export function usePiSession(draftId: string | undefined, enabled: boolean) {
  const activeKey = enabled && draftId ? draftId : null;
  const [prevActiveKey, setPrevActiveKey] = useState<string | null>(activeKey);
  const [store, setStore] = useState<SessionStore>(() =>
    createEmptyStore(activeKey, activeKey ? "opening" : "idle"),
  );
  if (prevActiveKey !== activeKey) {
    setPrevActiveKey(activeKey);
    setStore(createEmptyStore(activeKey, activeKey ? "opening" : "idle"));
  }
  const current =
    activeKey && store.key === activeKey && prevActiveKey === activeKey
      ? store
      : createEmptyStore(activeKey, activeKey ? "opening" : "idle");

  const activeKeyRef = useRef<string | null>(activeKey);
  const openSeqRef = useRef(0);
  const seq = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const source = useRef<EventSource | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closed = useRef(false);
  const connectRef = useRef<(after: number) => void>(() => undefined);
  const pendingStreamRef = useRef<{ targetKey: string; value: { text: string; thinking: string } } | null>(null);
  const streamRafRef = useRef<number | null>(null);

  const updateKeyStore = useCallback((targetKey: string, updater: (prev: SessionStore) => SessionStore) => {
    setStore((prev) => {
      if (activeKeyRef.current !== targetKey) return prev;
      const base = prev.key === targetKey ? prev : createEmptyStore(targetKey, "opening");
      return updater(base);
    });
  }, []);

  const cancelPendingStream = useCallback(() => {
    if (streamRafRef.current !== null) {
      cancelAnimationFrame(streamRafRef.current);
      streamRafRef.current = null;
    }
    pendingStreamRef.current = null;
  }, []);

  const notify = useCallback((text: string, kind: "info" | "warning" | "error" = "info") => {
    const targetKey = activeKeyRef.current;
    if (!targetKey) return;
    const id = Math.random().toString(36).slice(2);
    updateKeyStore(targetKey, (prev) => ({
      ...prev,
      notices: [...prev.notices, { id, text, kind }].slice(-3),
    }));
    setTimeout(() => {
      updateKeyStore(targetKey, (prev) => ({
        ...prev,
        notices: prev.notices.filter((item) => item.id !== id),
      }));
    }, 5000);
  }, [updateKeyStore]);

  const applySnapshot = useCallback((
    targetKey: string,
    next: PiState,
    options?: { resetSeq?: boolean; status?: SessionStore["status"]; models?: PiModel[] },
  ) => {
    const switched = sessionIdRef.current !== null && sessionIdRef.current !== next.sessionId;
    sessionIdRef.current = next.sessionId;
    seq.current = options?.resetSeq ? next.cursor : Math.max(seq.current, next.cursor);
    const incoming = artifactsToMap(next.artifacts);
    const nextMessages = next.messages ?? [];
    updateKeyStore(targetKey, (prev) => {
      const sameLength = !switched && !options?.resetSeq && prev.messages.length === nextMessages.length;
      const prevLast = prev.messages.at(-1);
      const nextLast = nextMessages.at(-1);
      const prevStamp = (prevLast as { timestamp?: number } | undefined)?.timestamp ?? 0;
      const nextStamp = (nextLast as { timestamp?: number } | undefined)?.timestamp ?? 0;
      const reuseMessages = Boolean(
        sameLength &&
        (prev.messages.length === 0 || (
          prevLast &&
          nextLast &&
          prevLast.role === nextLast.role &&
          prevStamp === nextStamp &&
          textOf(prevLast).length === textOf(nextLast).length
        )),
      );
      return {
        ...prev,
        status: options?.status ?? prev.status,
        error: "",
        models: options?.models ?? prev.models,
        state: next,
        messages: reuseMessages ? prev.messages : nextMessages,
        messageStart: next.messageStart ?? 0,
        artifacts: switched || options?.resetSeq ? incoming : { ...prev.artifacts, ...incoming },
        uiRequests: Array.isArray(next.pendingRequests) ? next.pendingRequests : prev.uiRequests,
        streaming: next.busy ? prev.streaming : null,
        tools: next.busy ? prev.tools : [],
      };
    });
  }, [updateKeyStore]);

  const refresh = useCallback(async () => {
    if (!activeKey) return;
    const result = await pi.state(activeKey);
    applySnapshot(activeKey, result.state, { models: result.models });
  }, [activeKey, applySnapshot]);

  const currentSessionId = current.state?.sessionId;
  const currentMessageStart = current.messageStart;
  const currentLoadingHistory = current.loadingHistory;

  const loadMoreHistory = useCallback(async () => {
    if (!activeKey || !currentSessionId || currentMessageStart <= 0 || currentLoadingHistory) return;
    updateKeyStore(activeKey, (prev) => ({ ...prev, loadingHistory: true }));
    try {
      const page = await pi.history(activeKey, currentSessionId, currentMessageStart);
      if (sessionIdRef.current !== page.sessionId) return;
      const olderArtifacts = page.artifacts.length ? artifactsToMap(page.artifacts) : null;
      updateKeyStore(activeKey, (prev) => ({
        ...prev,
        messages: [...page.messages, ...prev.messages],
        messageStart: page.messageStart,
        artifacts: olderArtifacts ? { ...olderArtifacts, ...prev.artifacts } : prev.artifacts,
      }));
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "加载更早消息失败", "error");
    } finally {
      updateKeyStore(activeKey, (prev) => ({ ...prev, loadingHistory: false }));
    }
  }, [activeKey, currentSessionId, currentMessageStart, currentLoadingHistory, notify, updateKeyStore]);

  const handle = useCallback((targetKey: string, event: PiEvent) => {
    const data = event.data as Record<string, unknown>;
    if (event.type === "snapshot") {
      cancelPendingStream();
      const next = data.state as PiState | undefined;
      if (next) {
        applySnapshot(targetKey, next, { resetSeq: true });
        updateKeyStore(targetKey, (prev) => ({ ...prev, retryInfo: null }));
      }
      return;
    }
    if (event.seq > 0 && event.seq <= seq.current) return;
    seq.current = Math.max(seq.current, event.seq);

    if (event.type === "request") {
      const requestId = typeof data.requestId === "string" ? data.requestId : "";
      const reqStatus = typeof data.status === "string" ? (data.status as PiRequestStatus) : null;
      const reqError = typeof data.error === "string" ? data.error : undefined;
      if (requestId && reqStatus) {
        const settled = isSettled(reqStatus);
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          activeRequest: { requestId, status: reqStatus, error: reqError },
          streaming: settled ? null : prev.streaming,
          retryInfo: settled ? null : prev.retryInfo,
        }));
        if (reqStatus === "failed" && reqError) {
          notify(reqError, "error");
        }
      }
      return;
    }

    if (event.type === "session") {
      const artifact = data.artifact as PiArtifact | undefined;
      if (artifact?.toolCallId) {
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          artifacts: { ...prev.artifacts, [artifact.toolCallId]: artifact },
        }));
      }
      const inner = data.event as { type?: string; [key: string]: unknown } | undefined;
      const type = inner?.type;
      if (type === "message_update") {
        const partial = (inner?.assistantMessageEvent as { partial?: PiMessage; delta?: string; type?: string } | undefined)?.partial;
        if (partial) {
          const content = (partial as { content?: { type: string; text?: string; thinking?: string }[] }).content ?? [];
          const nextStreaming = {
            text: content.filter((part) => part.type === "text").map((part) => part.text ?? "").join(""),
            thinking: content.filter((part) => part.type === "thinking").map((part) => part.thinking ?? "").join(""),
          };
          pendingStreamRef.current = { targetKey, value: nextStreaming };
          if (streamRafRef.current === null) {
            streamRafRef.current = requestAnimationFrame(() => {
              streamRafRef.current = null;
              const pending = pendingStreamRef.current;
              pendingStreamRef.current = null;
              if (!pending) return;
              updateKeyStore(pending.targetKey, (prev) => ({ ...prev, retryInfo: null, streaming: pending.value }));
            });
          }
        } else {
          updateKeyStore(targetKey, (prev) => (prev.retryInfo ? { ...prev, retryInfo: null } : prev));
        }
      }
      if (type === "message_end") {
        cancelPendingStream();
        const message = inner?.message as PiMessage | undefined;
        updateKeyStore(targetKey, (prev) => {
          if (message && (message.role === "assistant" || message.role === "user")) {
            const stamp = (item: unknown) => (item as { timestamp?: number }).timestamp ?? 0;
            const exists = Boolean(stamp(message) && prev.messages.some((item) => Math.abs(stamp(item) - stamp(message)) < 1));
            return {
              ...prev,
              messages: exists ? prev.messages : [...prev.messages, message],
              streaming: null,
            };
          }
          return { ...prev, streaming: null };
        });
      }
      if (type === "tool_execution_start") {
        const tool = inner as { toolCallId: string; toolName: string; args: Record<string, unknown> };
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          tools: [
            ...prev.tools.filter((item) => item.id !== tool.toolCallId),
            { id: tool.toolCallId, name: tool.toolName, args: tool.args ?? {}, status: "running" },
          ],
        }));
      }
      if (type === "tool_execution_end") {
        const tool = inner as { toolCallId: string; result?: { content?: { text?: string }[] }; isError?: boolean; durationMs?: number };
        const output = tool.result?.content?.map((part) => part.text ?? "").join("\n") ?? "";
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          tools: prev.tools.map((item) =>
            item.id === tool.toolCallId
              ? { ...item, status: tool.isError ? "failed" : "done", durationMs: tool.durationMs, output }
              : item,
          ),
        }));
      }
      if (type === "auto_retry_start") {
        const attempt = Number(inner?.attempt ?? 1);
        const maxAttempts = Number(inner?.maxAttempts ?? 3);
        const delayMs = typeof inner?.delayMs === "number" ? inner.delayMs : undefined;
        const errorMessage = typeof inner?.errorMessage === "string" ? inner.errorMessage : undefined;
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          retryInfo: { attempt, maxAttempts, delayMs, errorMessage },
        }));
      }
      if (type === "auto_retry_end") {
        updateKeyStore(targetKey, (prev) => ({ ...prev, retryInfo: null }));
      }
      if (type === "agent_settled") {
        cancelPendingStream();
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          streaming: null,
          retryInfo: null,
          state: prev.state ? { ...prev.state, busy: false } : prev.state,
        }));
        // 已经落进 messages 的工具卡片会重新渲染，这里的临时列表该清掉了。
        void refresh()
          .then(() => updateKeyStore(targetKey, (prev) => ({ ...prev, tools: [] })))
          .catch(() => undefined);
      }
      if (type === "compaction_start") {
        updateKeyStore(targetKey, (prev) => ({ ...prev, compacting: true }));
      }
      if (type === "compaction_end") {
        updateKeyStore(targetKey, (prev) => ({ ...prev, compacting: false }));
      }
    }
    if (event.type === "state") {
      const nextPartial = data as Partial<PiState>;
      updateKeyStore(targetKey, (prev) => ({
        ...prev,
        state: prev.state
          ? {
              ...prev.state,
              ...nextPartial,
              messages: prev.state.messages,
            }
          : prev.state,
        uiRequests: Array.isArray(nextPartial.pendingRequests) ? nextPartial.pendingRequests : prev.uiRequests,
      }));
    }
    if (event.type === "session_changed") {
      cancelPendingStream();
      updateKeyStore(targetKey, (prev) => ({
        ...prev,
        streaming: null,
        tools: [],
        activeRequest: null,
      }));
      void refresh().catch(() => undefined);
    }
    if (event.type === "ui") {
      const request = data as unknown as PiUiRequest;
      if (request.dialog) {
        updateKeyStore(targetKey, (prev) => ({
          ...prev,
          uiRequests: [...prev.uiRequests.filter((item) => item.id !== request.id), request],
        }));
      } else if (request.method === "notify" && request.message) {
        notify(request.message, request.notifyType ?? "info");
      }
    }
    if (event.type === "error") notify(String(data.message ?? "Pi 执行出错"), "error");
  }, [applySnapshot, cancelPendingStream, notify, refresh, updateKeyStore]);

  const connect = useCallback((after: number) => {
    if (!activeKey) return;
    const targetKey = activeKey;
    clearTimeout(retry.current);
    retry.current = undefined;
    source.current?.close();
    const stream = new EventSource(pi.events(targetKey, after));
    source.current = stream;
    const types = ["snapshot", "request", "session", "state", "ui", "error", "compaction", "session_changed", "accepted"];
    for (const type of types) {
      stream.addEventListener(type, (message) => {
        // EventSource 断线时触发的原生 error 事件没有 data，不能当作服务端事件解析。
        const raw = (message as MessageEvent<string>).data;
        if (typeof raw !== "string" || !raw) return;
        let payload: Record<string, unknown>;
        try { payload = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
        handle(targetKey, { seq: Number((message as MessageEvent<string>).lastEventId || 0), at: Number(payload.at ?? 0), type, data: payload });
      });
    }
    stream.onerror = () => {
      stream.close();
      if (closed.current || source.current !== stream) return;
      clearTimeout(retry.current);
      retry.current = setTimeout(() => {
        retry.current = undefined;
        connectRef.current(seq.current);
      }, 2500);
    };
  }, [activeKey, handle]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  const open = useCallback(async () => {
    const targetKey = activeKey;
    if (!targetKey) return;
    const opId = ++openSeqRef.current;
    clearTimeout(retry.current);
    retry.current = undefined;
    closed.current = true;
    source.current?.close();
    source.current = null;
    closed.current = false;
    sessionIdRef.current = null;
    seq.current = 0;
    updateKeyStore(targetKey, (prev) => ({ ...prev, status: "opening", error: "" }));
    try {
      const result = await pi.open(targetKey);
      if (opId !== openSeqRef.current || activeKeyRef.current !== targetKey) return;
      applySnapshot(targetKey, result.state, {
        resetSeq: true,
        status: "ready",
        models: result.models,
      });
      connectRef.current(result.state.cursor);
    } catch (cause) {
      if (opId !== openSeqRef.current || activeKeyRef.current !== targetKey) return;
      updateKeyStore(targetKey, (prev) => ({
        ...prev,
        status: "error",
        error: cause instanceof Error ? cause.message : "无法打开 Pi 会话",
      }));
    }
  }, [activeKey, applySnapshot, updateKeyStore]);

  useEffect(() => {
    activeKeyRef.current = activeKey;
    const opId = ++openSeqRef.current;
    clearTimeout(retry.current);
    retry.current = undefined;
    closed.current = false;
    sessionIdRef.current = null;
    seq.current = 0;

    if (!activeKey) {
      return () => {
        openSeqRef.current += 1;
        closed.current = true;
        clearTimeout(retry.current);
        retry.current = undefined;
        source.current?.close();
        source.current = null;
      };
    }

    let cancelled = false;
    void pi.open(activeKey)
      .then((result) => {
        if (cancelled || opId !== openSeqRef.current || activeKeyRef.current !== activeKey) return;
        applySnapshot(activeKey, result.state, {
          resetSeq: true,
          status: "ready",
          models: result.models,
        });
        connectRef.current(result.state.cursor);
      })
      .catch((cause) => {
        if (cancelled || opId !== openSeqRef.current || activeKeyRef.current !== activeKey) return;
        updateKeyStore(activeKey, (prev) => ({
          ...prev,
          status: "error",
          error: cause instanceof Error ? cause.message : "无法打开 Pi 会话",
        }));
      });

    return () => {
      cancelled = true;
      cancelPendingStream();
      openSeqRef.current += 1;
      closed.current = true;
      clearTimeout(retry.current);
      retry.current = undefined;
      source.current?.close();
      source.current = null;
    };
  }, [activeKey, applySnapshot, cancelPendingStream, updateKeyStore]);

  const send = useCallback(async (prompt: PiPrompt): Promise<PiSendResult> => {
    const { requestId } = prompt;
    if (!activeKey || !currentSessionId) {
      return { ok: false, requestId, code: "PI_NOT_READY", status: 0, message: "写作助手尚未就绪", retryable: false, conflict: false };
    }
    if (prompt.sessionId !== currentSessionId) {
      return { ok: false, requestId, code: "PI_SESSION_CHANGED", status: 409, message: "对话已切换", retryable: false, conflict: true };
    }
    try {
      const res = await pi.prompt(activeKey, prompt);
      updateKeyStore(activeKey, (prev) => prev.state?.sessionId !== prompt.sessionId ? prev : ({
        ...prev,
        ...acknowledgePrompt(prev, prompt, res),
      }));
      if (res.duplicate && res.status && isSettled(res.status)) {
        if (res.status !== "succeeded" && res.status !== "done") {
          return { ok: false, requestId, code: "PI_REQUEST_ENDED", status: 202,
            message: res.error || "原请求已结束，请重新发送。", retryable: false, conflict: false };
        }
        void refresh().catch(() => undefined);
      }
      return { ok: true, requestId };
    } catch (cause) {
      const code: string = cause instanceof ApiError ? cause.code : "UNKNOWN";
      const status = cause instanceof ApiError ? cause.status : 0;
      const message = cause instanceof Error ? cause.message : "发送失败";
      const conflict = status === 409 && (code === "REVISION_CONFLICT" || code === "PI_SESSION_CHANGED" || code === "PI_REFERENCE_CHANGED" || code === "REQUEST_ID_CONFLICT");
      const retryable = status === 0 || status === 502 || status === 503 || status === 504
        || code === "NETWORK_ERROR" || code === "PI_RUNNER_UNAVAILABLE" || code === "PI_EXECUTION_FAILED";
      if (code === "PI_SESSION_CHANGED") {
        void refresh().catch(() => undefined);
      }
      notify(message, "error");
      return { ok: false, requestId, code, status, message, retryable, conflict };
    }
  }, [activeKey, currentSessionId, notify, refresh, updateKeyStore]);

  const stop = useCallback(async () => {
    if (!activeKey) return;
    await pi.stop(activeKey)
      .then(() => updateKeyStore(activeKey, (prev) => (prev.retryInfo ? { ...prev, retryInfo: null } : prev)))
      .catch((cause) => notify(cause instanceof Error ? cause.message : "停止失败", "error"));
  }, [activeKey, notify, updateKeyStore]);

  const answer = useCallback(async (
    request: PiUiRequest,
    payload: PiUiAnswer,
  ): Promise<boolean> => {
    if (!activeKey) return false;
    try {
      await pi.answer(activeKey, { id: request.id, ...payload });
      updateKeyStore(activeKey, (prev) => ({
        ...prev,
        uiRequests: prev.uiRequests.filter((item) => item.id !== request.id),
      }));
      return true;
    } catch (cause) {
      const settled = cause instanceof ApiError && cause.status === 409 && String(cause.code) === "UI_REQUEST_SETTLED";
      if (settled) {
        updateKeyStore(activeKey, (prev) => ({
          ...prev,
          uiRequests: prev.uiRequests.filter((item) => item.id !== request.id),
        }));
        void refresh().catch(() => undefined);
      }
      notify(cause instanceof Error ? cause.message : "回应失败，请重试", "error");
      return false;
    }
  }, [activeKey, notify, refresh, updateKeyStore]);

  const setModel = useCallback(async (provider: string, id: string) => {
    if (!activeKey) return;
    await pi.model(activeKey, provider, id).catch((cause) => notify(cause instanceof Error ? cause.message : "切换模型失败", "error"));
    await refresh().catch(() => undefined);
  }, [activeKey, refresh, notify]);

  const setThinking = useCallback(async (level: string) => {
    if (!activeKey) return;
    await pi.thinking(activeKey, level).catch((cause) => notify(cause instanceof Error ? cause.message : "设置失败", "error"));
    await refresh().catch(() => undefined);
  }, [activeKey, refresh, notify]);

  const compact = useCallback(async () => {
    if (!activeKey) return;
    await pi.compact(activeKey).catch((cause) => notify(cause instanceof Error ? cause.message : "压缩失败", "error"));
  }, [activeKey, notify]);

  const readiness = current.state?.readiness ?? { ready: current.status === "ready" };

  return {
    status: current.status,
    error: current.error,
    state: current.state,
    models: current.models,
    messages: current.messages,
    messageStart: current.messageStart,
    loadingHistory: current.loadingHistory,
    artifacts: current.artifacts,
    readiness,
    streaming: current.streaming,
    tools: current.tools,
    uiRequests: current.uiRequests,
    notices: current.notices,
    compacting: current.compacting,
    retryInfo: current.retryInfo,
    activeRequest: current.activeRequest,
    open,
    refresh,
    loadMoreHistory,
    send,
    stop,
    answer,
    setModel,
    setThinking,
    compact,
    notify,
    textOf,
  };
}

export type PiSession = ReturnType<typeof usePiSession>;
