"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Image as ImageIcon,
  Loader2,
  PenLine,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { creation, type MobileHandoffAvailability, type MobileHandoffSession, type MobileHandoffState, type PublishItem } from "@/lib/api/creation";
import { ContentTag, EditorialButton, EditorialPageHeader, EditorialTabs } from "@/components/workspace/editorial";
import { libraryStyles } from "@/components/workspace/editorial/LibraryWorkspace";
import { changeFilters, pageNumber, correctPage, Pagination, PAGE_SIZE } from "@/components/workspace/editorial/Pagination";
import shell from "@/components/creation/workspace.module.css";
import styles from "./publish.module.css";

const HANDOFF_STATE_LABELS: Record<MobileHandoffState, string> = {
  created: "等待手机扫码",
  scanned: "手机已打开稿件",
  claimed: "手机已接收稿件",
  editor_opened: "已交接到手机",
  cancelled: "二维码已撤销",
  expired: "二维码已过期",
};

function effectiveHandoffState(session: MobileHandoffSession, now: number): MobileHandoffState {
  if (session.state === "cancelled" || session.state === "expired") return session.state;
  const expires = Date.parse(session.expiresAt);
  return !Number.isFinite(expires) || expires <= now ? "expired" : session.state;
}

function handoffIneligibleReason(item: PublishItem): string {
  const titleCount = Array.from(item.title.trim()).length;
  if (!titleCount || titleCount > 20) return "小红书扫码发布要求标题为 1–20 字";
  const bodyCount = Array.from(item.body.trim()).length;
  if (!bodyCount || bodyCount > 1000) return "小红书扫码发布要求正文为 1–1000 字";
  if (item.noteKind === "video") {
    if (!item.videoUrl) return "视频笔记缺少可用 MP4 视频文件";
  } else {
    if (item.previewUrls.length === 0) {
      return "扫码发布至少需要一张 PNG/JPEG 配图或一个 MP4 视频，请返回编辑添加封面或配图后重新定稿";
    }
    if (item.previewUrls.length > 18) return "图文笔记最多支持 18 张图片";
  }
  return "";
}

function preserveHandoffLaunch(
  previous: MobileHandoffSession | null,
  next: MobileHandoffSession | null,
): MobileHandoffSession | null {
  if (!next) return null;
  if (!previous || previous.id !== next.id) return next;
  return {
    ...next,
    ticket: previous.ticket,
    launchPath: previous.launchPath,
    miniappSchemeUrl: previous.miniappSchemeUrl,
  };
}

function validMiniappUrl(url: URL, ticket: string, trialOnly = false): boolean {
  if (
    url.protocol !== "xhsdiscover:"
    || url.host !== "miniapp"
    || url.username
    || url.password
    || url.hash
    || !/^\/[A-Za-z0-9]{24}(?:_trial)?\/pages\/publish\/index$/.test(url.pathname)
    || (trialOnly && !/^\/[A-Za-z0-9]{24}_trial\//.test(url.pathname))
  ) {
    return false;
  }
  const params = [...url.searchParams];
  return params.length === 1 && params[0]?.[0] === "scene" && params[0]?.[1] === ticket;
}

function validMiniappSchemeUrl(session: MobileHandoffSession | null): string | undefined {
  if (!session?.miniappSchemeUrl || !session.ticket || !/^[A-Za-z0-9_-]{32}$/.test(session.ticket)) {
    return undefined;
  }
  try {
    const url = new URL(session.miniappSchemeUrl);
    if (url.protocol === "xhsdiscover:") {
      return validMiniappUrl(url, session.ticket) ? url.href : undefined;
    }
    if (
      !session.miniappSchemeUrl.startsWith("https://www.xiaohongshu.com/miniapp/status?")
      || url.protocol !== "https:"
      || url.host !== "www.xiaohongshu.com"
      || url.username
      || url.password
      || url.hash
      || url.pathname !== "/miniapp/status"
    ) {
      return undefined;
    }
    const params = [...url.searchParams];
    if (
      params.length !== 2
      || url.searchParams.getAll("link").length !== 1
      || url.searchParams.getAll("fullscreen").length !== 1
      || url.searchParams.get("fullscreen") !== "true"
    ) {
      return undefined;
    }
    const launch = new URL(url.searchParams.get("link")!);
    return validMiniappUrl(launch, session.ticket, true) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const DEMO_PUBLISHED_KEY = "zhaixing.publish.demoPublished.v1";
function legacyMarks(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEMO_PUBLISHED_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function migrateMarks() {
  const original = legacyMarks();
  const entries = Object.entries(original)
    .filter(([id, at]) => /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)
      && typeof at === "string" && Number.isFinite(Date.parse(at)))
    .map(([id, at]) => ({ id, at: new Date(at).toISOString() }));
  for (let i = 0; i < entries.length; i += 100) {
    const { handled } = await creation.importPublication(entries.slice(i, i + 100));
    if (!handled.length) continue;
    // Keep other accounts' marks and concurrent changes in this browser.
    const current = legacyMarks();
    for (const id of handled) if (current[id] === original[id]) delete current[id];
    try {
      localStorage.setItem(DEMO_PUBLISHED_KEY, JSON.stringify(current));
    } catch { /* A later import is idempotent. */ }
  }
}

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function PublishTiltCard({ children }: { children: ReactNode }) {
  const cardRef = useRef<HTMLElement>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const pressingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const suppressResetRef = useRef<number | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const startPointRef = useRef({ x: 0, y: 0 });
  const lastPointRef = useRef({ x: 0, y: 0 });
  const rectRef = useRef<DOMRect | null>(null);

  const applyTilt = useCallback((clientX: number, clientY: number) => {
    const el = cardRef.current;
    const rect = rectRef.current;
    if (!el || !rect) return;
    const halfW = Math.max(rect.width / 2, 1);
    const halfH = Math.max(rect.height / 2, 1);
    const cx = rect.left + halfW;
    const cy = rect.top + halfH;
    const nx = clampNumber((clientX - cx) / halfW, -1.15, 1.15);
    const ny = clampNumber((clientY - cy) / halfH, -1.15, 1.15);
    el.style.setProperty("--tilt-ry", `${(nx * 13).toFixed(2)}deg`);
    el.style.setProperty("--tilt-rx", `${(-ny * 13).toFixed(2)}deg`);
    el.style.setProperty("--tilt-tx", `${(nx * 14).toFixed(1)}px`);
    el.style.setProperty("--tilt-ty", `${(ny * 12 - 6).toFixed(1)}px`);
    el.style.setProperty("--glare-x", `${clampNumber(((nx + 1) / 2) * 100, 5, 95).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${clampNumber(((ny + 1) / 2) * 100, 5, 95).toFixed(1)}%`);
  }, []);

  const endPress = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const el = cardRef.current;
    const pointerId = pointerIdRef.current;
    pointerIdRef.current = null;
    if (el && pointerId !== null) {
      try {
        if (el.hasPointerCapture?.(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        /* 忽略未捕获或已释放异常 */
      }
    }
    pressingRef.current = false;
    rectRef.current = null;
    if (el) {
      el.removeAttribute("data-pressing-3d");
      el.style.removeProperty("--tilt-ry");
      el.style.removeProperty("--tilt-rx");
      el.style.removeProperty("--tilt-tx");
      el.style.removeProperty("--tilt-ty");
      el.style.removeProperty("--glare-x");
      el.style.removeProperty("--glare-y");
    }
    if (suppressClickRef.current) {
      if (suppressResetRef.current !== null) window.clearTimeout(suppressResetRef.current);
      suppressResetRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressResetRef.current = null;
      }, 120);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (suppressResetRef.current !== null) window.clearTimeout(suppressResetRef.current);
    };
  }, []);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-card-footer="true"] button, [data-card-footer="true"] a')) return;
    const el = cardRef.current;
    if (!el) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    pointerIdRef.current = event.pointerId;
    startPointRef.current = { x: event.clientX, y: event.clientY };
    lastPointRef.current = { x: event.clientX, y: event.clientY };
    rectRef.current = el.getBoundingClientRect();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const node = cardRef.current;
      if (!node || pointerIdRef.current === null) return;
      pressingRef.current = true;
      suppressClickRef.current = true;
      node.setAttribute("data-pressing-3d", "true");
      try {
        node.setPointerCapture?.(pointerIdRef.current);
      } catch {
        /* 浏览器不支持或已释放指针时仍保持跟随 */
      }
      applyTilt(lastPointRef.current.x, lastPointRef.current.y);
    }, 160);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    lastPointRef.current = { x: event.clientX, y: event.clientY };
    if (!pressingRef.current) {
      if (
        timerRef.current !== null
        && Math.hypot(event.clientX - startPointRef.current.x, event.clientY - startPointRef.current.y) > 10
      ) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        pointerIdRef.current = null;
      }
      return;
    }
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (pressingRef.current) {
        applyTilt(lastPointRef.current.x, lastPointRef.current.y);
      }
    });
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    if (!suppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
    if (suppressResetRef.current !== null) {
      window.clearTimeout(suppressResetRef.current);
      suppressResetRef.current = null;
    }
  }

  return (
    <article
      ref={cardRef}
      className={styles.card}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onLostPointerCapture={endPress}
      onClickCapture={onClickCapture}
    >
      {children}
    </article>
  );
}

function closeQrParam() {
  const url = new URL(location.href);
  url.searchParams.delete("preview");
  if (url.href !== location.href) history.replaceState(null, "", url);
}

function formatDateTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PublishManager() {
  return <Suspense fallback={null}><PublishContent /></Suspense>;
}

function PublishContent() {
  const params = useSearchParams();
  const page = pageNumber(params);
  const query = params.get("q") ?? "";
  const status = params.get("status");
  const filter = status === "pending" || status === "published" ? status : "all";
  const previewId = params.get("preview");
  const search = useRef<HTMLInputElement>(null);
  const editingQuery = useRef(false);
  // Keep the DOM input ahead of the router during rapid typing and IME composition.
  useEffect(() => {
    if (search.current && new URL(location.href).searchParams.get("q") === params.get("q")
        && search.current.value !== query) search.current.value = query;
  }, [params, query]);
  const [result, setResult] = useState<Awaited<ReturnType<typeof creation.finalizations>> & { key: string }>();
  const key = JSON.stringify([page, filter, query]);
  const loaded = result?.key === key;
  const items = loaded ? result.items : [];
  const stats = result?.stats ?? { total: 0, published: 0, pending: 0 };
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const requestId = useRef(0);
  const migration = useRef<Promise<void> | null>(null);
  const [activeItem, setActiveItem] = useState<PublishItem | null>(null);
  const [previewItem, setPreviewItem] = useState<PublishItem | null>(null);
  const [previewMediaIndex, setPreviewMediaIndex] = useState(0);
  const [qrState, setQrState] = useState<{ id: string; svg: string } | null>(null);
  const [handoffAvailability, setHandoffAvailability] = useState<MobileHandoffAvailability | null>(null);
  const [handoffSession, setHandoffSession] = useState<MobileHandoffSession | null>(null);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [handoffNow, setHandoffNow] = useState(() => Date.now());
  const handoffRequestId = useRef("");
  const handoffRunning = useRef(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setRefreshing(true);
    setError(null);
    try {
      migration.current ??= migrateMarks().catch(cause => { migration.current = null; throw cause; });
      await migration.current;
      if (id !== requestId.current) return;
      const data = await creation.finalizations(page, PAGE_SIZE, filter, query);
      if (id !== requestId.current || correctPage(page, data.total)) return;
      setResult({ ...data, key });
      const updated = (item: PublishItem | null) =>
        data.items.find(row => row.finalizationId === item?.finalizationId) ?? item;
      setActiveItem(updated);
      setPreviewItem(updated);
    } catch (cause) {
      if (id === requestId.current) setError(cause instanceof Error ? cause.message : "加载发布稿失败");
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, [page, filter, query, key, setResult, setRefreshing, setError, setActiveItem, setPreviewItem]);

  useEffect(() => {
    let timer = window.setTimeout(() => { setConfirmDeleteId(null); void load(); }, query ? 180 : 0);
    const refresh = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 50);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestId.current++;
    };
  }, [load, query]);

  useEffect(() => {
    if (!confirmDeleteId || deletingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmDeleteId(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmDeleteId, deletingId]);

  useEffect(() => {
    if (!previewId || !loaded) return;
    let alive = true;
    void creation.finalization(previewId).then(item => {
      if (alive) setActiveItem(item);
    }).catch(cause => {
      if (alive) setError(cause instanceof Error ? cause.message : "读取定稿失败");
    });
    return () => { alive = false; };
  }, [previewId, loaded]);

  const activeFinalizationId = activeItem?.finalizationId ?? null;
  const activePublishedAt = activeItem?.publishedAt ?? null;
  const activeIneligibleReason = activeItem ? handoffIneligibleReason(activeItem) : "";
  const handoffState = handoffSession ? effectiveHandoffState(handoffSession, handoffNow) : null;
  const handoffActive = Boolean(handoffSession && handoffState !== "expired" && handoffState !== "cancelled");

  const generateHandoffQr = useCallback(async (finalizationId: string) => {
    if (handoffRunning.current) return;
    handoffRunning.current = true;
    setHandoffBusy(true);
    setHandoffError(null);
    try {
      if (!handoffRequestId.current) {
        if (typeof crypto.randomUUID !== "function") {
          throw new Error("请通过 HTTPS 或本机地址打开工作台后再生成二维码");
        }
        handoffRequestId.current = crypto.randomUUID().replaceAll("-", "");
      }
      const created = await creation.createMobileHandoff(finalizationId, handoffRequestId.current);
      setHandoffSession({
        ...created.session,
        ticket: created.ticket,
        launchPath: created.launchPath,
        miniappSchemeUrl: created.miniappSchemeUrl,
      });
      setHandoffNow(Date.now());
      handoffRequestId.current = "";
    } catch (cause) {
      setHandoffError(cause instanceof Error ? cause.message : "生成扫码发布二维码失败");
      try {
        const current = await creation.getMobileHandoff(finalizationId);
        if (current.session) setHandoffSession((prev) => preserveHandoffLaunch(prev, current.session));
      } catch {
        /* 保留首次失败原因 */
      }
    } finally {
      handoffRunning.current = false;
      setHandoffBusy(false);
    }
  }, []);

  const regenerateHandoffQr = useCallback(async (finalizationId: string, shouldCancel: boolean) => {
    if (handoffRunning.current) return;
    handoffRunning.current = true;
    setHandoffBusy(true);
    setHandoffError(null);
    try {
      if (shouldCancel) {
        await creation.cancelMobileHandoff(finalizationId);
      }
      if (typeof crypto.randomUUID !== "function") {
        throw new Error("请通过 HTTPS 或本机地址打开工作台后再生成二维码");
      }
      const nextRequestId = crypto.randomUUID().replaceAll("-", "");
      handoffRequestId.current = nextRequestId;
      const created = await creation.createMobileHandoff(finalizationId, nextRequestId);
      setHandoffSession({
        ...created.session,
        ticket: created.ticket,
        launchPath: created.launchPath,
        miniappSchemeUrl: created.miniappSchemeUrl,
      });
      setHandoffNow(Date.now());
      handoffRequestId.current = "";
    } catch (cause) {
      setHandoffError(cause instanceof Error ? cause.message : "重新生成二维码失败");
      try {
        const current = await creation.getMobileHandoff(finalizationId);
        if (current.session) setHandoffSession((prev) => preserveHandoffLaunch(prev, current.session));
      } catch {
        /* 保留首次失败原因 */
      }
    } finally {
      handoffRunning.current = false;
      setHandoffBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!activeFinalizationId) {
      setHandoffAvailability(null);
      setHandoffSession(null);
      setHandoffError(null);
      setHandoffLoading(false);
      handoffRequestId.current = "";
      setQrState(null);
      return;
    }
    let alive = true;
    setHandoffLoading(true);
    setHandoffError(null);
    setHandoffSession(null);
    handoffRequestId.current = "";
    void Promise.all([
      creation.mobileHandoffAvailability(),
      creation.getMobileHandoff(activeFinalizationId),
    ]).then(([avail, current]) => {
      if (!alive) return;
      setHandoffAvailability(avail);
      setHandoffSession(current.session);
      setHandoffNow(Date.now());
      if (avail.available && !activePublishedAt && !activeIneligibleReason && !current.session) {
        void generateHandoffQr(activeFinalizationId);
      }
    }).catch((cause) => {
      if (alive) setHandoffError(cause instanceof Error ? cause.message : "读取扫码发布配置失败");
    }).finally(() => {
      if (alive) setHandoffLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [activeFinalizationId, activePublishedAt, activeIneligibleReason, generateHandoffQr]);

  useEffect(() => {
    if (!activeFinalizationId || !handoffActive || handoffBusy) return;
    let stopped = false;
    let polling = false;
    let timer: number | undefined;
    const poll = async () => {
      if (stopped || document.hidden || polling) return;
      polling = true;
      try {
        const res = await creation.getMobileHandoff(activeFinalizationId);
        if (!stopped && res.session) {
          setHandoffSession((prev) => preserveHandoffLaunch(prev, res.session));
          setHandoffError(null);
        }
      } catch (cause) {
        if (!stopped) setHandoffError(cause instanceof Error ? cause.message : "同步扫码状态失败");
      } finally {
        polling = false;
        if (!stopped) {
          setHandoffNow(Date.now());
          if (!document.hidden) timer = window.setTimeout(() => void poll(), 2000);
        }
      }
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) {
        setHandoffNow(Date.now());
        void poll();
      }
    };
    const clock = window.setInterval(() => {
      if (!document.hidden) setHandoffNow(Date.now());
    }, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    timer = window.setTimeout(() => void poll(), 2000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeFinalizationId, handoffActive, handoffBusy]);

  const qrTargetUrl = useMemo(() => {
    if (!activeItem || handoffState !== "created") return "";
    return validMiniappSchemeUrl(handoffSession) ?? "";
  }, [activeItem, handoffSession, handoffState]);

  useEffect(() => {
    if (!handoffSession || !qrTargetUrl) {
      setQrState(null);
      return;
    }
    let alive = true;
    void QRCode.toString(qrTargetUrl, {
      type: "svg",
      width: 220,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#1f162a", light: "#ffffff" },
    }).then((svg) => {
      if (alive) setQrState({ id: handoffSession.id, svg });
    }).catch(() => {
      if (alive) setQrState(null);
    });
    return () => { alive = false; };
  }, [handoffSession, qrTargetUrl]);

  const qrSvg = handoffSession && qrState?.id === handoffSession.id ? qrState.svg : "";

  function closeQr() {
    setActiveItem(null);
    closeQrParam();
  }

  function openPreview(item: PublishItem) {
    setPreviewMediaIndex(0);
    setPreviewItem(item);
  }

  function fullCopyText(item: PublishItem) {
    const tagLine = item.tags.length ? `\n\n${item.tags.map((t) => `#${t.replace(/^[#＃\s]+/, "")}`).join(" ")}` : "";
    return `${item.title}\n\n${item.body}${tagLine}`;
  }

  useEffect(() => {
    if (!activeItem && !previewItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (activeItem) closeQr();
      else if (previewItem) setPreviewItem(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeItem, previewItem]);

  async function togglePublished(item: PublishItem) {
    if (saving) return;
    setSaving(true);
    try {
      const { publishedAt } = await creation.setPublication(item.finalizationId, !item.publishedAt);
      const update = (current: PublishItem | null) =>
        current?.finalizationId === item.finalizationId ? { ...current, publishedAt } : current;
      setActiveItem(update);
      setPreviewItem(update);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "更新状态失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  async function download(id: string) {
    if (exporting) return;
    setExporting(id);
    setError(null);
    try {
      await creation.downloadPackage(id);
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof TypeError)
        ? cause.message : "发布包下载失败，请重试。");
    } finally {
      setExporting(null);
    }
  }

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      setError("浏览器拒绝了剪贴板访问，请手动复制");
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      await creation.deleteFinalization(id);
      await load();
      setConfirmDeleteId(null);
      if (activeItem?.finalizationId === id) closeQr();
      if (previewItem?.finalizationId === id) setPreviewItem(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除发布稿失败");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <main className={`${shell.workspace} ${libraryStyles.page} ${styles.publishPage}`} data-creation-theme="" data-publish-page="" aria-label="发布管理">
      <EditorialPageHeader title="发布管理" actions={
        <>
          <EditorialButton onClick={() => void load()} loading={refreshing} leftIcon={<RefreshCw size={14} aria-hidden="true" />}>
            刷新
          </EditorialButton>
          <Link href="/workspace/create" className={`${styles.primaryLink} ${styles.headerLink}`}>
            <PenLine size={14} aria-hidden="true" />
            返回创作工作区
          </Link>
        </>
      } />
      <div className={styles.surface}>
        <div className={styles.toolbar}>
          <EditorialTabs<"all" | "pending" | "published">
            items={[
              { id: "all", label: "全部", count: stats.total },
              { id: "pending", label: "待发布", count: stats.pending },
              { id: "published", label: "已发布", count: stats.published },
            ]}
            value={filter}
            onChange={(value) => changeFilters({ status: value === "all" ? "" : value })}
            ariaLabel="发布状态筛选"
          />

          <label className={styles.searchBox}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              maxLength={200}
              ref={search}
              defaultValue={query}
              onBlur={() => { editingQuery.current = false; }}
              onChange={(event) => {
                changeFilters({ q: event.target.value }, editingQuery.current);
                editingQuery.current = true;
              }}
              placeholder="搜索标题、正文或标签…"
              aria-label="搜索发布稿"
            />
          </label>
        </div>

        {error && !activeItem && (
          <div className={styles.errorBanner} role="alert">
            <span>{error}</span>
            {!loaded && <button type="button" onClick={() => void load()}>重试</button>}
            <button type="button" onClick={() => setError(null)} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        )}

        {!loaded && error ? null : !loaded ? (
          <div className={styles.grid} aria-busy="true">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className={styles.skeletonCard} aria-hidden="true">
                <div className={styles.skeletonCover} />
                <div className={styles.skeletonLines}>
                  <span />
                  <span />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            <QrCode size={28} aria-hidden="true" />
            {!query && !stats.total ? <h2 lang="en">No posts to publish yet</h2> : <h2>没有匹配的发布稿</h2>}
            {!query && !stats.total && (
              <Link href="/workspace/create" className={styles.primaryLink}>
                前往创作
              </Link>
            )}
          </div>
        ) : (
          <div className={styles.grid}>
            {items.map((item) => {
              const publishedAt = item.publishedAt;
              const thumb = item.coverUrl || item.imageUrls[0] || null;
              const mediaCount = item.noteKind === "video" ? 1 : item.previewUrls.length;
              return (
                <PublishTiltCard key={item.finalizationId}>
                  <button
                    type="button"
                    className={styles.cardCoverBtn}
                    onClick={() => openPreview(item)}
                    aria-label={`预览 ${item.title}`}
                  >
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt={item.title} />
                    ) : (
                      <div className={styles.cardCoverFallback}>
                        <strong>{item.title.slice(0, 24)}</strong>
                      </div>
                    )}
                    <span className={styles.kindBadge}>
                      {item.noteKind === "video" ? <Film size={12} aria-hidden="true" /> : <ImageIcon size={12} aria-hidden="true" />}
                      {item.noteKind === "video" ? "视频" : `图文${mediaCount ? ` · ${mediaCount}图` : ""}`}
                    </span>
                    <span className={publishedAt ? styles.statusPublished : styles.statusPending}>
                      {publishedAt ? "已发布" : "待发布"}
                    </span>
                  </button>

                  <button type="button" className={styles.cardBodyBtn} onClick={() => openPreview(item)}>
                    <h2 title={item.title}>{item.title}</h2>
                    <p className={styles.excerpt}>{item.body}</p>
                    {item.tags.length > 0 && (
                      <div className={styles.tagRow}>
                        {item.tags.slice(0, 5).map((tag) => (
                          <ContentTag key={tag} label={tag} />
                        ))}
                      </div>
                    )}
                    <div className={styles.metaRow}>
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </button>

                  <div className={styles.cardFooter} data-card-footer="true">
                    {confirmDeleteId === item.finalizationId ? (
                      <>
                        <span className={styles.deleteConfirmHint}>确认删除？</span>
                        <div className={styles.cardFooterIcons}>
                          <button
                            type="button"
                            className={styles.cancelConfirmBtn}
                            disabled={deletingId === item.finalizationId}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className={styles.dangerConfirmBtn}
                            disabled={deletingId === item.finalizationId}
                            onClick={() => void handleDelete(item.finalizationId)}
                          >
                            {deletingId === item.finalizationId ? "…" : "确认"}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={styles.publishBtn}
                          onClick={() => setActiveItem(item)}
                        >
                          <QrCode size={14} aria-hidden="true" />
                          扫码发布
                        </button>
                        <div className={styles.cardFooterIcons}>
                          <button
                            type="button"
                            className={styles.iconOnlyBtn}
                            aria-label="预览"
                            title="预览"
                            onClick={() => openPreview(item)}
                          >
                            <Eye size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={styles.iconOnlyBtn}
                            aria-label="复制"
                            title={copiedKey === `card-${item.finalizationId}` ? "已复制" : "复制标题、正文和标签"}
                            onClick={() => void handleCopy(`card-${item.finalizationId}`, fullCopyText(item))}
                          >
                            {copiedKey === `card-${item.finalizationId}` ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                          </button>
                          <button type="button" className={styles.iconOnlyBtn} aria-label="导出发布包"
                            title="导出发布包" disabled={!!exporting} onClick={() => void download(item.finalizationId)}>
                            {exporting === item.finalizationId ? <Loader2 size={14} /> : <Download size={14} />}
                          </button>
                          <button
                            type="button"
                            className={styles.iconOnlyBtn}
                            title="删除"
                            aria-label="删除"
                            onClick={() => setConfirmDeleteId(item.finalizationId)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </PublishTiltCard>
              );
            })}
          </div>
        )}

        {loaded && <Pagination page={page} total={result.total} />}

        {previewItem && !activeItem && (() => {
          const mediaList = previewItem.previewUrls;
          const idx = mediaList.length ? Math.min(previewMediaIndex, mediaList.length - 1) : 0;
          const activeMedia = mediaList[idx] ?? null;
          return (
            <div
              className={styles.modalBackdrop}
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget) setPreviewItem(null);
              }}
            >
              <div
                className={styles.modal}
                role="dialog"
                aria-modal="true"
                aria-labelledby="publish-preview-title"
              >
                <div className={styles.modalHead}>
                  <div>
                    <h2 id="publish-preview-title">笔记成稿预览</h2>
                    <p>
                      {previewItem.noteKind === "video" ? "视频笔记" : `图文笔记${mediaList.length ? ` · ${mediaList.length} 图` : ""}`}
                      {" · "}
                      {formatDateTime(previewItem.createdAt)}
                    </p>
                  </div>
                  <button type="button" className={styles.closeBtn} onClick={() => setPreviewItem(null)} aria-label="关闭弹窗">
                    <X size={16} />
                  </button>
                </div>

                <div className={styles.previewModalBody}>
                  {(activeMedia || previewItem.videoUrl) && <div className={styles.previewMediaStage}>
                    {previewItem.noteKind === "video" && previewItem.videoUrl ? (
                      <video
                        key={previewItem.videoUrl}
                        src={previewItem.videoUrl}
                        poster={previewItem.coverUrl || undefined}
                        controls
                        playsInline
                        className={styles.previewVideo}
                      />
                    ) : activeMedia ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={activeMedia} alt={previewItem.title} className={styles.previewStageImg} />
                        {mediaList.length > 1 && (
                          <>
                            <span className={styles.previewCounter}>{idx + 1} / {mediaList.length}</span>
                            <button
                              type="button"
                              className={`${styles.previewNavBtn} ${styles.previewNavPrev}`}
                              aria-label="上一张"
                              onClick={() => setPreviewMediaIndex((idx - 1 + mediaList.length) % mediaList.length)}
                            >
                              <ChevronLeft size={16} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className={`${styles.previewNavBtn} ${styles.previewNavNext}`}
                              aria-label="下一张"
                              onClick={() => setPreviewMediaIndex((idx + 1) % mediaList.length)}
                            >
                              <ChevronRight size={16} aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </>
                    ) : null}
                  </div>}

                  <div className={styles.previewColumn}>
                    <div className={styles.previewHead}>
                      <strong>{previewItem.title}</strong>
                      <span className={previewItem.publishedAt ? styles.statusPublishedInline : styles.statusPendingInline}>
                        {previewItem.publishedAt ? "已发布" : "待发布"}
                      </span>
                    </div>
                    <div className={styles.previewScroll}>
                      <p className={styles.previewText}>{previewItem.body}</p>
                      {previewItem.tags.length > 0 && (
                        <div className={styles.tagRow}>
                          {previewItem.tags.map((tag) => (
                            <ContentTag key={tag} label={tag} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className={styles.modalFoot}>
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => void handleCopy("preview-all", fullCopyText(previewItem))}
                  >
                    {copiedKey === "preview-all" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedKey === "preview-all" ? "已复制全文" : "复制全文"}
                  </button>
                  {!previewItem.draftDeleted && (
                    <Link href={`/workspace/create?draft=${previewItem.draftId}`} className={styles.ghostBtn}>
                      <ExternalLink size={13} aria-hidden="true" />
                      编辑
                    </Link>
                  )}
                  <button
                    type="button"
                    className={styles.publishBtn}
                    onClick={() => {
                      const next = previewItem;
                      setPreviewItem(null);
                      setActiveItem(next);
                    }}
                  >
                    <QrCode size={14} aria-hidden="true" />
                    扫码发布
                  </button>
                  <button type="button" className={styles.ghostBtn} onClick={() => setPreviewItem(null)}>
                    关闭
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {activeItem && (
          <div
            className={styles.modalBackdrop}
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) closeQr();
            }}
          >
            <div
              className={`${styles.modal} ${styles.qrModal}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="publish-qr-title"
            >
              <div className={styles.modalHead}>
                <div>
                  <h2 id="publish-qr-title">扫码发布到小红书</h2>
                  <p>
                    {handoffAvailability?.available
                      ? "冻结稿件快照后，用小红书 App 扫码接收"
                      : "需由运营后台完成小程序与公网 HTTPS 域名配置"}
                  </p>
                </div>
                <button type="button" className={styles.closeBtn} onClick={() => closeQr()} aria-label="关闭弹窗">
                  <X size={16} />
                </button>
              </div>

              {(error || handoffError) && (
                <p role="alert" className={styles.errorBanner}>{handoffError || error}</p>
              )}

              <div className={styles.qrOnlyBody}>
                <div className={styles.handoffSteps} role="list" aria-label="手机发布步骤">
                  {["准备内容", "手机打开", "手机核对"].map((stepLabel, stepIndex) => {
                    const currentStep = handoffState === "editor_opened"
                      ? 2
                      : handoffState === "scanned" || handoffState === "claimed"
                        ? 1
                        : 0;
                    return (
                      <div
                        key={stepLabel}
                        role="listitem"
                        className={styles.handoffStep}
                        data-active={stepIndex === currentStep ? "true" : undefined}
                        aria-current={stepIndex === currentStep ? "step" : undefined}
                      >
                        <span>{stepLabel}</span>
                      </div>
                    );
                  })}
                </div>

                {handoffLoading ? (
                  <div className={styles.qrLoading}>
                    <Loader2 size={20} className={styles.spin} />
                  </div>
                ) : activeItem.publishedAt ? (
                  <p className={styles.handoffHint}>
                    该定稿已标记为「已发布」，现有一次性二维码已自动作废。如需重新扫码，请先点击下方取消已发布状态。
                  </p>
                ) : handoffAvailability && !handoffAvailability.available ? (
                  <div className={styles.handoffNotice} role="status">
                    <strong>暂未开启扫码出码</strong>
                    <p>{handoffAvailability.reason}</p>
                  </div>
                ) : activeIneligibleReason ? (
                  <div className={styles.handoffNotice} role="status">
                    <strong>当前稿件暂不满足扫码发布条件</strong>
                    <p>{activeIneligibleReason}</p>
                  </div>
                ) : (
                  <>
                    {handoffSession && handoffState && handoffState !== "created" && (
                      <span className={handoffActive ? styles.handoffTagActive : styles.handoffTag}>
                        {HANDOFF_STATE_LABELS[handoffState]}
                      </span>
                    )}

                    {handoffState === "created" && qrTargetUrl ? (
                      <>
                        <div className={styles.qrFrame} aria-label="小红书发布二维码">
                          {qrSvg ? (
                            <div className={styles.qrSvgWrap} dangerouslySetInnerHTML={{ __html: qrSvg }} />
                          ) : (
                            <div className={styles.qrLoading}>
                              <Loader2 size={20} className={styles.spin} />
                            </div>
                          )}
                        </div>
                        <p className={styles.handoffCountdown}>
                          用小红书扫一扫 · {Math.max(0, Math.ceil((Date.parse(handoffSession!.expiresAt) - handoffNow) / 1000))} 秒后过期
                        </p>
                      </>
                    ) : handoffState === "created" ? (
                      <div className={styles.handoffNotice} role="status">
                        <strong>二维码票据仅在首次生成时展示</strong>
                        <p>当前存在进行中的一次性交接会话，点击下方「重新生成」即可自动作废旧票据并生成新的二维码。</p>
                      </div>
                    ) : null}

                    <div className={styles.handoffActions}>
                      {handoffActive ? (
                        <button
                          type="button"
                          className={styles.ghostBtn}
                          disabled={handoffBusy}
                          onClick={() => void regenerateHandoffQr(activeItem.finalizationId, true)}
                        >
                          <RefreshCw size={13} className={handoffBusy ? styles.spin : undefined} aria-hidden="true" />
                          {handoffBusy ? "重新生成中…" : "重新生成"}
                        </button>
                      ) : handoffAvailability?.available ? (
                        <button
                          type="button"
                          className={styles.publishBtn}
                          disabled={handoffBusy}
                          onClick={() => void regenerateHandoffQr(activeItem.finalizationId, false)}
                        >
                          {handoffSession ? <RefreshCw size={14} className={handoffBusy ? styles.spin : undefined} aria-hidden="true" /> : <QrCode size={14} aria-hidden="true" />}
                          {handoffBusy ? "生成中…" : handoffSession ? "重新生成" : "生成发布二维码"}
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </div>

              <div className={styles.modalFoot}>
                <button
                  type="button"
                  className={activeItem.publishedAt ? styles.ghostBtn : styles.publishBtn}
                  disabled={saving}
                  onClick={() => void togglePublished(activeItem)}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {activeItem.publishedAt ? "取消已发布" : "标记为已发布"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
