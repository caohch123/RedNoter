"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { useCurrentUser } from "@/components/workspace/CurrentUser";
import { active, creation, type Checks, type CreationConfig, type Data, type Draft, type ImportMaterialInput, type ImportMaterialIntent, type ImportMaterialResult, type Reference, type Run, type Summary } from "@/lib/api/creation";

function message(error: unknown) {
  return error instanceof Error ? error.message : "操作暂未完成，请重试";
}

type WorkingBuffer = Pick<Draft, "revision" | "name" | "data">;
const bufferKey = (id: string) => `zhaixing:working:${id}`;
function readBuffer(id: string): WorkingBuffer | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(bufferKey(id)) ?? "null");
    return value && Number.isInteger(value.revision) && value.data && (typeof value.name === "string" || value.name === null) ? value : null;
  } catch { return null; }
}
function updateBuffer(id: string, value?: WorkingBuffer) {
  try {
    if (value) sessionStorage.setItem(bufferKey(id), JSON.stringify({ revision: value.revision, name: value.name, data: value.data }));
    else sessionStorage.removeItem(bufferKey(id));
  } catch { /* The synchronized working copy remains available. */ }
}

export type LinkedLibrarySource = { draftId: string; reference: Reference; intent: ImportMaterialIntent };

const importIntents: readonly ImportMaterialIntent[] = ["rewrite_reference", "original_facts", "cover_image", "gallery_image", "workspace_reference"];

const activePollInterval = 2_000;
const idlePollInterval = 12_000;
const mediaKinds = new Set<string>(["cover", "image", "textToVideo", "imageToVideo"]);

export function useCreation() {
  const user = useCurrentUser();
  const recentKey = user ? "zhaixing:last-draft:" + user.id : null;
  const current = useRef<Draft | null>(null);
  const cleanData = useRef<Data | null>(null);
  const cleanName = useRef<string | null>(null);
  const saving = useRef<Promise<Draft | null> | null>(null);
  const lastFlushError = useRef("");
  const locked = useRef(false);
  const conflicted = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editLocked, setEditLocked] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [list, setList] = useState<Summary[]>([]);
  const [loadedListQuery, setLoadedListQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(false);
  const listQuery = useRef("");
  const listRequest = useRef(0);
  const [config, setConfig] = useState<CreationConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [openPrefilledBrief, setOpenPrefilledBrief] = useState(false);
  const [linkedLibrarySource, setLinkedLibrarySource] = useState<LinkedLibrarySource | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState("已保存");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [conflictNumber, setConflictNumber] = useState(0);
  const [finalId, setFinalId] = useState<string | null>(null);
  const [review, setReview] = useState<Checks | null>(null);
  const [workspaceStatus, setWorkspaceStatus] = useState<{ id: string; version: number }>();

  const showDraft = useCallback((value: Draft) => {
    current.current = value;
    setDraft(value);
  }, []);
  const markConflict = useCallback((value: boolean) => {
    if (value && !conflicted.current) setConflictNumber((count) => count + 1);
    conflicted.current = value;
    setConflict(value);
  }, []);
  const choose = useCallback(async (id?: string, name?: string, recover = false) => {
    const opened = id ? await creation.detail(id) : { ...await creation.create(name), runs: [], finalizationId: null };
    const buffer = id && recover ? readBuffer(id) : null;
    const hasBuffer = Boolean(buffer && (buffer.name !== opened.name || JSON.stringify(buffer.data) !== JSON.stringify(opened.data)));
    const differentRevision = Boolean(buffer && buffer.revision !== opened.revision);
    showDraft(hasBuffer && buffer ? { ...opened, ...buffer } : opened);
    cleanData.current = opened.data;
    cleanName.current = opened.name;
    if (!hasBuffer) updateBuffer(opened.id);
    setRuns(opened.runs);
    setFinalId(hasBuffer ? null : opened.finalizationId);
    markConflict(hasBuffer && differentRevision);
    setState(hasBuffer ? differentRevision ? "未保存" : "待保存" : "已保存");
    setReview(null);
    const url = new URL(window.location.href);
    url.searchParams.set("draft", opened.id);
    window.history.replaceState(null, "", url);
    if (recentKey) {
      try { localStorage.setItem(recentKey, opened.id); } catch { /* The draft link still works. */ }
    }
    return opened;
  }, [showDraft, markConflict, recentKey]);

  const fetchList = useCallback(async (query = listQuery.current, after?: string, options?: { silent?: boolean }) => {
    listQuery.current = query;
    const id = ++listRequest.current;
    if (!options?.silent) setListBusy(true);
    try {
      const response = await creation.list(query, after);
      if (id === listRequest.current) {
        setList((previous) => after
          ? [...previous, ...response.items.filter((item) => !previous.some((entry) => entry.id === item.id))]
          : response.items);
        setCursor(response.nextCursor);
        setLoadedListQuery(query);
      }
      return response;
    } catch {
      return { items: [], nextCursor: null };
    } finally {
      if (id === listRequest.current) setListBusy(false);
    }
  }, []);

  const refreshDrafts = useCallback(() => {
    void fetchList(listQuery.current, undefined, { silent: true });
  }, [fetchList]);

  const initialize = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [response, config] = await Promise.all([fetchList(), creation.config()]);
      setConfig(config);
      const params = new URL(window.location.href).searchParams;
      const id = params.get("draft");
      const topic = params.get("topic");
      const ref = params.get("ref");
      const asset = params.get("asset");
      const materialId = params.get("materialId");
      const topicItemId = params.get("topicItemId");
      const sourceId = materialId ?? topicItemId;
      const rawIntent = params.get("intent") as ImportMaterialIntent | null;
      const mode = params.get("mode") === "original" ? "original" : "rewrite";
      const intent = rawIntent && importIntents.includes(rawIntent) ? rawIntent : mode === "original" ? "original_facts" : "rewrite_reference";
      const wantsBrief = intent === "rewrite_reference" || intent === "original_facts";
      const withoutSourceParams = () => {
        const url = new URL(window.location.href);
        for (const key of ["topicItemId", "materialId", "mode", "intent"]) url.searchParams.delete(key);
        window.history.replaceState(null, "", url);
      };
      let sourceError = "";
      if (sourceId && !id) {
        try {
          if (sourceId === "undefined" || !/^[\da-f-]{36}$/i.test(sourceId)) throw new Error("来源链接无效，请从话题追踪或素材库重新打开。");
          const result = await creation.createFromSource({ materialId: materialId ?? undefined, topicItemId: topicItemId ?? undefined, mode, intent });
          await choose(result.draft.id);
          withoutSourceParams();
          setOpenPrefilledBrief(wantsBrief);
          return;
        } catch (cause) {
          sourceError = message(cause);
          withoutSourceParams();
        }
      }
      const rewrite = params.get("mode") === "rewrite" || Boolean(ref);
      const prefilled = !id && Boolean(topic || ref || asset || rewrite);
      let recent: string | null = null;
      if (recentKey) {
        try { recent = localStorage.getItem(recentKey); } catch { /* Fall back to the library. */ }
      }
      const selected = id ?? (!prefilled ? recent ?? response.items[0]?.id : undefined);
      const opened = await choose(selected, undefined, Boolean(selected)).catch((cause) => {
        if (cause instanceof ApiError && cause.status === 404 && selected) return choose();
        throw cause;
      });
      if (prefilled) {
        const issues: string[] = [];
        const data = { ...opened.data, settings: { ...opened.data.settings } };
        if (topic) data.settings.topic = topic.slice(0, 200);
        if (rewrite) data.settings.mode = "rewrite";
        if (ref) {
          try {
            const item = await creation.reference(ref);
            Object.assign(data.settings, { source: "tracked", reference: item.body, referenceTitle: item.title, referenceId: item.id, referenceTags: item.tags });
          } catch (cause) { issues.push(message(cause)); }
        }
        if (asset) {
          try {
            const item = await creation.importAsset(opened.id, asset);
            if (item.type === "text") data.settings.facts = item.text;
            else data.coverId = item.coverId;
          } catch (cause) { issues.push(message(cause)); }
        }
        const saved = await creation.save({ ...opened, data });
        cleanData.current = saved.data;
        showDraft(saved);
        setOpenPrefilledBrief(Boolean(topic || ref || asset));
        if (ref && data.settings.reference && config.active.text) {
          try {
            const run = await creation.submit(saved, "analyze");
            setRuns([run]);
          } catch (cause) { issues.push(message(cause)); }
        }
        if (issues.length) setError(issues.join(" "));
      }
      if (id && params.get("brief") === "1") {
        const url = new URL(window.location.href);
        url.searchParams.delete("brief");
        window.history.replaceState(null, "", url);
        setOpenPrefilledBrief(true);
      }
      if (id && sourceId) {
        withoutSourceParams();
        try {
          if (!/^[\da-f-]{36}$/i.test(sourceId)) throw new Error("来源链接无效，请从话题追踪或素材库重新打开。");
          if (opened.id !== id) throw new Error("找不到该工作稿，请从笔记中重新选择引用。");
          const reference = await creation.reference(sourceId);
          if (reference.origin !== (materialId ? "material" : "topic")) throw new Error("找不到与链接匹配的来源。");
          setLinkedLibrarySource({ draftId: opened.id, reference, intent });
        } catch (cause) { sourceError = message(cause); }
      }
      if (sourceError) setError(sourceError);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoading(false);
    }
  }, [choose, fetchList, showDraft, recentKey]);
  const initialized = useRef(false);
  useEffect(() => {
    if (!initialized.current && recentKey) {
      initialized.current = true;
      void initialize();
    }
  }, [initialize, recentKey]);

  const flush = useCallback(async () => {
    while (saving.current) await saving.current;
    lastFlushError.current = "";
    if (conflicted.current) return null;
    const value = current.current;
    if (!value || (value.data === cleanData.current && value.name === cleanName.current)) return value;
    setState("保存中…");
    const operation = (async () => {
      try {
        const saved = await creation.save(value);
        if (saved.name !== cleanName.current) refreshDrafts();
        cleanData.current = value.data;
        cleanName.current = value.name;
        const latest = current.current!;
        const pendingEdit = latest.data !== value.data || latest.name !== value.name;
        const next = pendingEdit ? { ...saved, data: latest.data, name: latest.name } : saved;
        showDraft(next);
        updateBuffer(next.id, pendingEdit ? next : undefined);
        setState(pendingEdit ? "待保存" : "已保存");
        setError("");
        return next;
      } catch (cause) {
        const versionChanged = cause instanceof ApiError && cause.status === 409;
        if (versionChanged) markConflict(true);
        const reason = versionChanged ? "" : message(cause);
        lastFlushError.current = reason;
        setState("未保存");
        setError(reason);
        return null;
      }
    })();
    saving.current = operation;
    const result = await operation;
    if (saving.current === operation) saving.current = null;
    return result;
  }, [refreshDrafts, markConflict, showDraft]);

  const syncForExplicitAction = useCallback(async (): Promise<Draft> => {
    const flushed = await flush();
    if (flushed) return flushed;
    const local = current.current;
    if (!local) throw new Error("当前没有可操作的工作稿。");
    if (conflicted.current) {
      const latest = await creation.detail(local.id);
      const prevClean = cleanData.current;
      const mergedData: Data = {
        ...local.data,
        coverId: prevClean && local.data.coverId === prevClean.coverId ? latest.data.coverId : local.data.coverId,
        videoId: prevClean && local.data.videoId === prevClean.videoId ? latest.data.videoId : local.data.videoId,
        imageIds: prevClean && JSON.stringify(local.data.imageIds) === JSON.stringify(prevClean.imageIds)
          ? latest.data.imageIds
          : local.data.imageIds,
      };
      const saved = await creation.save({ ...local, revision: latest.revision, data: mergedData });
      cleanData.current = saved.data;
      cleanName.current = saved.name;
      updateBuffer(saved.id);
      showDraft(saved);
      setState("已保存");
      markConflict(false);
      refreshDrafts();
      return saved;
    }
    throw new Error(lastFlushError.current || "同步工作稿失败，请检查内容后重试。");
  }, [flush, markConflict, refreshDrafts, showDraft]);

  const dirty = draft != null && state !== "已保存";
  useEffect(() => {
    if (!dirty || conflict || busy || editLocked || state !== "待保存") return;
    const timer = window.setTimeout(() => { if (!locked.current) void flush(); }, 750);
    return () => clearTimeout(timer);
  }, [dirty, draft?.data, draft?.name, state, conflict, busy, editLocked, flush]);
  useEffect(() => {
    if (!dirty || (draft && readBuffer(draft.id))) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, draft]);

  const draftId = draft?.id;
  const pollState = useRef<{ draftId?: string; runs: Run[] }>(null);
  const pollOnStart = useRef<(() => void) | null>(null);
  useEffect(() => {
    const previous = pollState.current;
    pollState.current = { draftId, runs };
    if (previous?.draftId === draftId && !previous?.runs.some(active) && runs.some(active)) pollOnStart.current?.();
  }, [draftId, runs]);

  useEffect(() => {
    if (!draftId) return;
    const id = draftId;
    let stopped = false;
    let timer: number | undefined;
    let nextAt = 0;
    let pendingRequest: AbortController | undefined;
    let failures = 0;
    let observedRevision = -1;

    function canPoll() {
      return !stopped && document.visibilityState === "visible" && navigator.onLine;
    }

    function schedule(delay: number) {
      window.clearTimeout(timer);
      if (!canPoll()) return;
      nextAt = Date.now() + delay;
      timer = window.setTimeout(poll, delay);
    }

    function pause() {
      window.clearTimeout(timer);
      pendingRequest?.abort();
      pendingRequest = undefined;
    }

    function whenAvailable() {
      pause();
      if (!canPoll()) return;
      failures = 0;
      schedule(0);
    }

    async function poll() {
      if (!canPoll() || pendingRequest) return;
      const known = pollState.current;
      if (!known || known.draftId !== id || current.current?.id !== id) return;
      if (locked.current) {
        schedule(400);
        return;
      }
      const request = new AbortController();
      pendingRequest = request;
      const tracked = known.runs.filter(active).map((run) => run.id);
      let next = tracked.length ? activePollInterval : idlePollInterval;
      try {
        const batch = await creation.runStatus(id, tracked, request.signal);
        const value = current.current;
        if (request.signal.aborted || value?.id !== id) return;
        setWorkspaceStatus((old) => old?.id === id && old.version === batch.workspaceVersion ? old : { id, version: batch.workspaceVersion });
        next = batch.runs.some(active) ? activePollInterval : idlePollInterval;
        if (locked.current || pollState.current !== known) {
          next = 400;
          return;
        }
        const localRuns = new Map(known.runs.map((run) => [run.id, run]));
        const needsDetail = batch.revision > Math.max(value.revision, observedRevision) ||
          batch.runs.some((run) => {
            const local = localRuns.get(run.id);
            if (!local || run.archived !== Boolean(local.archived)) return true;
            return !active(run) && (run.status !== local.status ||
              Boolean(local.updatedAt && local.updatedAt !== run.updatedAt));
          });
        if (needsDetail) {
          const detail = await creation.detail(id, request.signal);
          if (saving.current) await saving.current;
          const latest = current.current;
          if (request.signal.aborted || latest?.id !== id) return;
          if (locked.current || pollState.current !== known || detail.revision < latest.revision) {
            next = 400;
            return;
          }
          observedRevision = Math.max(observedRevision, detail.revision);
          if (detail.revision > latest.revision) {
            if (latest.data === cleanData.current && latest.name === cleanName.current) {
              if (detail.name !== cleanName.current) refreshDrafts();
              cleanData.current = detail.data;
              cleanName.current = detail.name;
              showDraft(detail);
              setState("已保存");
              setFinalId(detail.finalizationId);
              setReview(null);
            } else {
              markConflict(true);
              setState("未保存");
            }
          }
          setRuns(detail.runs);
          next = detail.runs.some(active) ? activePollInterval : idlePollInterval;
        } else {
          const updates = new Map(batch.runs.filter((run) => {
            const local = localRuns.get(run.id);
            return local && (run.status !== local.status || run.updatedAt !== local.updatedAt);
          }).map((run) => [run.id, run]));
          const missing = new Set(batch.missing);
          if (updates.size || missing.size) {
            setRuns((previous) => previous.filter((run) => !missing.has(run.id)).map((run) => {
              const update = updates.get(run.id);
              return update ? { ...run, ...update } : run;
            }));
          }
        }
        failures = 0;
      } catch {
        if (!request.signal.aborted) {
          failures += 1;
          next = Math.min(30_000, activePollInterval * 2 ** Math.min(failures, 4));
        }
      } finally {
        if (pendingRequest === request) {
          pendingRequest = undefined;
          schedule(next);
        }
      }
    }
    pollOnStart.current = () => {
      if (!pendingRequest && failures === 0 && nextAt > Date.now() + activePollInterval) schedule(400);
    };
    document.addEventListener("visibilitychange", whenAvailable);
    window.addEventListener("online", whenAvailable);
    window.addEventListener("offline", pause);
    schedule(400);
    return () => {
      stopped = true;
      pause();
      pollOnStart.current = null;
      document.removeEventListener("visibilitychange", whenAvailable);
      window.removeEventListener("online", whenAvailable);
      window.removeEventListener("offline", pause);
    };
  }, [draftId, markConflict, refreshDrafts, showDraft]);

  const accept = useCallback((saved: Draft) => {
    cleanData.current = saved.data;
    cleanName.current = saved.name;
    updateBuffer(saved.id);
    showDraft(saved);
    setState("已保存");
    setFinalId(null);
    setReview(null);
  }, [showDraft]);

  function edit(change: Partial<Data> | ((data: Data) => Partial<Data>)) {
    const value = current.current;
    if (!value || locked.current) return;
    const patch = typeof change === "function" ? change(value.data) : change;
    const next = { ...value, data: { ...value.data, ...patch } };
    updateBuffer(next.id, next);
    showDraft(next);
    setFinalId(null);
    setReview(null);
    if (!conflicted.current) setState("待保存");
  }

  function rename(name: string) {
    const value = current.current;
    if (!value || locked.current || value.name === name) return;
    const next = { ...value, name };
    updateBuffer(next.id, next);
    showDraft(next);
    if (!conflicted.current) setState("待保存");
  }

  async function action(task: () => Promise<void>, options?: { silent?: boolean; showConflictReason?: boolean }) {
    if (locked.current) return false;
    locked.current = true;
    const silent = Boolean(options?.silent);
    if (silent) setEditLocked(true);
    if (!silent) setBusy(true);
    setError("");
    try {
      await task();
      return true;
    } catch (cause) {
      const failure = cause instanceof ApiError && cause.code === "REVISION_CONFLICT";
      setError(failure && !options?.showConflictReason ? conflicted.current ? "草稿再次更新，请重新选择如何处理。"
        : "当前内容已更新，请重新打开草稿后重试。" : message(cause));
      return false;
    } finally {
      locked.current = false;
      if (silent) setEditLocked(false);
      if (!silent) setBusy(false);
    }
  }

  async function open(target: { name: string } | { id: string }) {
    return action(async () => {
      if (current.current && !await flush()) throw new Error("请先同步当前工作稿，再切换笔记。");
      if ("id" in target) await choose(target.id, undefined, true);
      else {
        await choose(undefined, target.name);
        refreshDrafts();
      }
    });
  }

  async function importLibrarySource(input: ImportMaterialInput) {
    let result: ImportMaterialResult | undefined;
    let failure: unknown;
    const completed = await action(async () => {
      try {
        const working = await flush();
        if (!working) throw new Error("请先处理工作稿的保存冲突，再引用素材。");
        const imported = await creation.importMaterial(working.id, { ...input, revision: working.revision });
        if (input.intent !== "workspace_reference") {
          cleanData.current = imported.draft.data;
          cleanName.current = imported.draft.name;
          showDraft(imported.draft);
          updateBuffer(working.id);
          setState("已保存");
          setFinalId(null);
          setReview(null);
        }
        result = imported;
      } catch (cause) {
        failure = cause;
        throw cause;
      }
    });
    if (!completed || !result) throw failure ?? new Error("工作稿正在处理，请稍后重试。");
    return result;
  }
  const restoreSnapshot = () => action(async () => {
    if (saving.current) await saving.current;
    const value = current.current;
    if (!value?.savedAt && !value?.previousNote) throw new Error("这篇笔记还没有可恢复的上一版内容。");
    const latest = await creation.detail(value.id);
    if (latest.revision !== value.revision) throw new Error("工作稿已变化，请先重新打开笔记。");
    await creation.restoreDraft(latest);
    await choose(value.id);
    refreshDrafts();
  });
  const revertText = () => action(async () => {
    let target = await syncForExplicitAction();
    let reverted: Draft;
    try {
      reverted = await creation.revertText(target);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      markConflict(true);
      target = await syncForExplicitAction();
      reverted = await creation.revertText(target);
    }
    showDraft(reverted);
    cleanData.current = reverted.data;
    cleanName.current = reverted.name;
    updateBuffer(reverted.id);
    setState("已保存");
    markConflict(false);
    refreshDrafts();
  }, { silent: true });

  const resolve = (keepMine: boolean) => action(async () => {
    const original = current.current;
    if (!original) return;
    if (keepMine) {
      const latest = await creation.detail(original.id);
      const saved = await creation.save({ ...original, revision: latest.revision });
      accept(saved);
      markConflict(false);
    } else {
      await choose(original.id);
    }
    refreshDrafts();
  });

  async function submitAnalyze(prompt?: string) {
    const draftId = current.current?.id;
    if (locked.current || !draftId) return false;
    const requestId = crypto.randomUUID();
    let failure = "";
    const sent = await action(async () => {
      try {
        const value = await flush();
        if (!value) {
          failure = conflicted.current ? "请先处理草稿冲突，再重试这条消息。" : "草稿暂未保存，请重试。";
          return;
        }
        addRun(await creation.submit({ id: value.id, revision: value.revision }, "analyze", prompt, requestId));
      } catch (cause) {
        failure = message(cause);
        if (cause instanceof ApiError && cause.code === "REVISION_CONFLICT") {
          failure = "草稿版本已变化。请重新打开当前笔记后再发送。";
        }
      }
    }, { silent: true });
    if (!sent || failure) {
      if (failure) setError(failure);
      return false;
    }
    return true;
  }

  function addRun(run: Run) {
    setRuns((items) => items.some((item) => item.id === run.id)
      ? items.map((item) => item.id === run.id ? run : item) : [...items, run]);
  }
  const refreshRuns = useCallback(async () => {
    const id = current.current?.id;
    if (!id) return;
    try {
      const detail = await creation.detail(id);
      setRuns(detail.runs);
    } catch {
      // 保留现有列表，下一次轮询会补齐。
    }
  }, []);

  const resumeMedia = (id: string) => action(async () => { addRun(await creation.resumeMedia(id)); }, { silent: true });
  const adoptMedia = (input: { imageIds?: string[]; coverId?: string; videoId?: string }) => action(async () => {
    const latest = await flush();
    if (!latest) throw new Error(conflicted.current ? "请先处理草稿冲突后再加入配图。" : "请等待草稿保存完成后再试。");
    const updated = await creation.adoptMedia(latest.id, { revision: latest.revision, ...input });
    accept(updated);
    const detail = await creation.detail(latest.id);
    setRuns(detail.runs);
  }, { silent: true });
  async function apply(run: Run) {
    let applied = false;
    await action(async () => {
      const value = await flush();
      if (!value) return;
      const saved = await creation.apply(run.id, value.revision);
      if (saved.changed?.length !== 0) accept(saved);
      const changedNote = (data: Data) => ({
        ...(saved.changed?.includes("title") ? { title: data.title } : {}),
        ...(saved.changed?.includes("body") ? { body: data.body } : {}),
        ...(saved.changed?.includes("tags") ? { tags: data.tags } : {}),
      });
      setRuns((old) => old.map((item) => item.id === run.id ? { ...item, appliedRevision: saved.revision, undone: false,
        result: { ...item.result, changed: saved.changed, appliedBefore: saved.changed?.length ? changedNote(value.data) : undefined,
          appliedPatch: saved.changed?.length ? changedNote(saved.data) : undefined } } : item));
      applied = true;
    }, { silent: true, showConflictReason: true });
    return applied;
  }
  const undo = (run: Run) => action(async () => {
    const value = current.current;
    if (!value || value.data !== cleanData.current || value.revision !== run.appliedRevision || mediaKinds.has(run.kind)) return;
    accept(await creation.undo(run.id));
    setRuns((old) => old.map((item) => item.id === run.id ? { ...item, undone: true } : item));
  }, { silent: true });
  const upload = (file: File) => action(async () => {
    if (file.size > 5 * 1024 * 1024) throw new Error("封面最多 5 MB");
    const value = current.current;
    if (!value) return;
    const { coverId } = await creation.upload(value.id, file);
    const next = { ...current.current!, data: { ...current.current!.data, coverId } };
    updateBuffer(next.id, next);
    showDraft(next);
    setFinalId(null);
    setReview(null);
    setState("待保存");
  }, { silent: true });
  const uploadImages = async (files: File[]): Promise<string[]> => {
    let uploaded: string[] = [];
    await action(async () => {
      if (!files.length) return;
      const value = current.current;
      if (!value) return;
      const remaining = 20 - value.data.imageIds.length;
      if (remaining <= 0) throw new Error("配图最多 20 张");
      if (files.length > remaining) throw new Error(`配图最多 20 张，当前还可上传 ${remaining} 张`);
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024) throw new Error("单张图片最多 5 MB");
      }
      const created: string[] = [];
      try {
        for (const file of files) {
          const { imageId } = await creation.uploadImage(value.id, file);
          created.push(imageId);
        }
      } finally {
        if (created.length) {
          const latest = current.current!;
          const next = { ...latest, data: { ...latest.data, imageIds: [...latest.data.imageIds, ...created] } };
          updateBuffer(next.id, next);
          showDraft(next);
          setFinalId(null);
          setReview(null);
          setState("待保存");
          uploaded = created;
        }
      }
    }, { silent: true });
    return uploaded;
  };
  const check = () => action(async () => {
    const value = await syncForExplicitAction();
    let next = await creation.checks(value.id);
    if (next.revision !== value.revision) {
      const latest = await creation.detail(value.id);
      cleanData.current = latest.data;
      cleanName.current = latest.name;
      updateBuffer(latest.id);
      showDraft(latest);
      setState("已保存");
      markConflict(false);
      next = await creation.checks(latest.id);
    }
    setReview(next);
  }, { silent: true });
  const finalize = (kind?: "image" | "video") => action(async () => {
    let target = await syncForExplicitAction();
    let final: { finalizationId: string; revision: number };
    try {
      final = await creation.finalize(target, kind);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      markConflict(true);
      target = await syncForExplicitAction();
      const freshChecks = await creation.checks(target.id);
      if (freshChecks.errors.length) {
        setReview(freshChecks);
        throw new Error(freshChecks.errors[0]);
      }
      final = await creation.finalize(target, kind);
    }
    if (final.revision !== target.revision) {
      const updated = await creation.detail(target.id);
      accept(updated);
    }
    setFinalId(final.finalizationId);
    setReview(null);
  }, { silent: true });

  return {
    draft, runs, list, cursor, listBusy, loadedListQuery, config, loading, busy, editLocked, state, dirty, error, clearError: () => setError(""), conflict, conflictNumber, finalId, review,
    openPrefilledBrief, setOpenPrefilledBrief, linkedLibrarySource, setLinkedLibrarySource,
    workspaceVersion: workspaceStatus?.id === draft?.id ? workspaceStatus?.version ?? 0 : 0,
    renameDraft: (name: string) => {
      rename(name);
      return action(async () => {
        if (!await flush()) throw new Error("笔记名尚未保存，请处理草稿冲突或重试。");
      });
    },
    initialize, open, importLibrarySource, restoreSnapshot, revertText, edit, resolve, submit: submitAnalyze, resumeMedia, adoptMedia, apply, undo, upload, uploadImages, check, finalize, refreshRuns,
    /** 同步工作稿，保留用户手动保存的版本。 */
    sync: () => flush(),
    save: (name?: string) => {
      if (name) rename(name);
      return action(async () => {
        let value = await syncForExplicitAction();
        let savedDraft: Draft;
        try {
          savedDraft = await creation.saveDraft(value);
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          markConflict(true);
          value = await syncForExplicitAction();
          savedDraft = await creation.saveDraft(value);
        }
        showDraft(savedDraft);
        cleanData.current = savedDraft.data;
        cleanName.current = savedDraft.name;
        updateBuffer(savedDraft.id);
        setState("已保存");
        markConflict(false);
        refreshDrafts();
      }, { silent: true });
    },
    loadList: fetchList,
    pinDraft: (id: string, pinned: boolean) => action(async () => {
      await creation.pinDraft(id, pinned);
      await fetchList();
    }, { silent: true }),
    deleteDraft: (id: string) => action(async () => {
      if (saving.current) await saving.current;
      await creation.deleteDraft(id);
      updateBuffer(id);
      if (current.current?.id === id) {
        const url = new URL(window.location.href);
        url.search = "";
        window.history.replaceState(null, "", url);
        await choose();
      }
      await fetchList();
    }),
    closeReview: () => setReview(null),
  };
}
