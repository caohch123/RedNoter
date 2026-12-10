"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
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
import { creation, type PublishItem } from "@/lib/api/creation";
import { EditorialButton, EditorialPageHeader, EditorialTabs } from "@/components/workspace/editorial";
import { libraryStyles } from "@/components/workspace/editorial/LibraryWorkspace";
import shell from "@/components/creation/workspace.module.css";
import styles from "./publish.module.css";

const DEMO_PUBLISHED_KEY = "zhaixing.publish.demoPublished.v1";
const PUBLISHED_MAP_EVENT = "zhaixing-publish-demo-map";
const EMPTY_PUBLISHED_MAP: Record<string, string> = {};

let cachedPublishedRaw: string | null = null;
let cachedPublishedSnapshot: Record<string, string> = EMPTY_PUBLISHED_MAP;

type FilterKind = "all" | "pending" | "published";

function getPublishedMapSnapshot(): Record<string, string> {
  if (typeof window === "undefined") return EMPTY_PUBLISHED_MAP;
  try {
    const raw = window.localStorage.getItem(DEMO_PUBLISHED_KEY);
    if (raw === cachedPublishedRaw) return cachedPublishedSnapshot;
    cachedPublishedRaw = raw;
    if (!raw) {
      cachedPublishedSnapshot = EMPTY_PUBLISHED_MAP;
      return cachedPublishedSnapshot;
    }
    const parsed = JSON.parse(raw) as unknown;
    cachedPublishedSnapshot =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : EMPTY_PUBLISHED_MAP;
    return cachedPublishedSnapshot;
  } catch {
    return EMPTY_PUBLISHED_MAP;
  }
}

function subscribePublishedMap(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DEMO_PUBLISHED_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PUBLISHED_MAP_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PUBLISHED_MAP_EVENT, onChange);
  };
}

function savePublishedMap(next: Record<string, string>) {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(DEMO_PUBLISHED_KEY, raw);
    cachedPublishedRaw = raw;
    cachedPublishedSnapshot = next;
  } catch {
    // 忽略隐私模式存储限制
  }
  window.dispatchEvent(new Event(PUBLISHED_MAP_EVENT));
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

function previewMediaList(item: PublishItem): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const src of [item.coverUrl, ...item.imageUrls]) {
    if (src && !seen.has(src)) {
      seen.add(src);
      urls.push(src);
    }
  }
  return urls;
}

function PreviewParamSync({ items, onSelect }: { items: PublishItem[]; onSelect: (item: PublishItem) => void }) {
  const searchParams = useSearchParams();
  const previewId = searchParams.get("preview");
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!previewId || !items.length || handled.current === previewId) return;
    const found = items.find((item) => item.finalizationId === previewId);
    if (found) {
      handled.current = previewId;
      onSelect(found);
    }
  }, [previewId, items, onSelect]);

  return null;
}

export function PublishManager() {
  const [items, setItems] = useState<PublishItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKind>("all");
  const publishedMap = useSyncExternalStore(
    subscribePublishedMap,
    getPublishedMapSnapshot,
    () => EMPTY_PUBLISHED_MAP,
  );
  const [activeItem, setActiveItem] = useState<PublishItem | null>(null);
  const [previewItem, setPreviewItem] = useState<PublishItem | null>(null);
  const [previewMediaIndex, setPreviewMediaIndex] = useState(0);
  const [qrState, setQrState] = useState<{ id: string; svg: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await creation.finalizations();
      setItems(res.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加载发布稿失败");
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    creation
      .finalizations()
      .then((res) => {
        if (!cancelled) {
          setItems(res.items);
          setError(null);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "加载发布稿失败");
        }
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const qrTargetUrl = useMemo(() => {
    if (!activeItem) return "";
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    return `${origin}/workspace/publish?preview=${encodeURIComponent(activeItem.finalizationId)}`;
  }, [activeItem]);

  useEffect(() => {
    if (!activeItem || !qrTargetUrl) return;
    let alive = true;
    void QRCode.toString(qrTargetUrl, {
      type: "svg",
      width: 220,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#1f162a", light: "#ffffff" },
    }).then((svg) => {
      if (alive) setQrState({ id: activeItem.finalizationId, svg });
    }).catch(() => {
      if (alive) setQrState(null);
    });
    return () => { alive = false; };
  }, [activeItem, qrTargetUrl]);

  const qrSvg = activeItem && qrState?.id === activeItem.finalizationId ? qrState.svg : "";

  function openPreview(item: PublishItem) {
    setPreviewMediaIndex(0);
    setPreviewItem(item);
  }

  function fullCopyText(item: PublishItem) {
    const tagLine = item.tags.length ? `\n\n${item.tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}` : "";
    return `${item.title}\n\n${item.body}${tagLine}`;
  }

  useEffect(() => {
    if (!activeItem && !previewItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (activeItem) setActiveItem(null);
      else if (previewItem) setPreviewItem(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeItem, previewItem]);

  const togglePublished = (id: string) => {
    const next = { ...getPublishedMapSnapshot() };
    if (next[id]) delete next[id];
    else next[id] = new Date().toISOString();
    savePublishedMap(next);
  };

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
      setItems((prev) => prev.filter((item) => item.finalizationId !== id));
      setConfirmDeleteId(null);
      if (activeItem?.finalizationId === id) setActiveItem(null);
      if (previewItem?.finalizationId === id) setPreviewItem(null);
      const current = getPublishedMapSnapshot();
      if (current[id]) {
        const next = { ...current };
        delete next[id];
        savePublishedMap(next);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除发布稿失败");
    } finally {
      setDeletingId(null);
    }
  };

  const stats = useMemo(() => {
    const published = items.filter((item) => Boolean(publishedMap[item.finalizationId])).length;
    return { total: items.length, published, pending: items.length - published };
  }, [items, publishedMap]);

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return items.filter((item) => {
      const isPub = Boolean(publishedMap[item.finalizationId]);
      if (filter === "published" && !isPub) return false;
      if (filter === "pending" && isPub) return false;
      if (!kw) return true;
      return (
        item.title.toLowerCase().includes(kw)
        || item.body.toLowerCase().includes(kw)
        || item.tags.some((t) => t.toLowerCase().includes(kw))
        || (item.draftName ?? "").toLowerCase().includes(kw)
      );
    });
  }, [items, publishedMap, filter, query]);

  return (
    <main className={`${shell.workspace} ${libraryStyles.page}`} data-creation-theme="" aria-label="发布管理">
      <Suspense fallback={null}>
        <PreviewParamSync items={items} onSelect={setActiveItem} />
      </Suspense>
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
          <EditorialTabs<FilterKind>
            items={[
              { id: "all", label: "全部", count: stats.total },
              { id: "pending", label: "待发布", count: stats.pending },
              { id: "published", label: "已发布", count: stats.published },
            ]}
            value={filter}
            onChange={setFilter}
            ariaLabel="发布状态筛选"
          />

          <label className={styles.searchBox}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标题、正文或标签…"
              aria-label="搜索发布稿"
            />
          </label>
        </div>

        {error && (
          <div className={styles.errorBanner} role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        )}

        {!loaded ? (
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
        ) : filtered.length === 0 ? (
          <div className={styles.emptyState}>
            <QrCode size={28} aria-hidden="true" />
            {items.length === 0 ? <h2 lang="en">No posts to publish yet</h2> : <h2>没有匹配的发布稿</h2>}
            {items.length === 0 && (
              <Link href="/workspace/create" className={styles.primaryLink}>
                前往创作
              </Link>
            )}
          </div>
        ) : (
          <div className={styles.grid}>
            {filtered.map((item) => {
              const publishedAt = publishedMap[item.finalizationId];
              const thumb = item.coverUrl || item.imageUrls[0] || null;
              const mediaCount = item.noteKind === "video" ? 1 : item.imageUrls.length;
              return (
                <article key={item.finalizationId} className={styles.card}>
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
                          <span key={tag} className={styles.tag}>#{tag.replace(/^#/, "")}</span>
                        ))}
                      </div>
                    )}
                    <div className={styles.metaRow}>
                      <span>{formatDateTime(item.createdAt)}</span>
                      <span>v{item.revision}</span>
                    </div>
                  </button>

                  <div className={styles.cardFooter}>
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
                      {!item.draftDeleted && (
                        <Link
                          href={`/workspace/create?draft=${item.draftId}`}
                          className={styles.iconOnlyBtn}
                          aria-label="编辑"
                          title="返回编辑"
                        >
                          <ExternalLink size={14} aria-hidden="true" />
                        </Link>
                      )}
                      {confirmDeleteId === item.finalizationId ? (
                        <button
                          type="button"
                          className={styles.dangerConfirmBtn}
                          disabled={deletingId === item.finalizationId}
                          onClick={() => void handleDelete(item.finalizationId)}
                        >
                          {deletingId === item.finalizationId ? "…" : "确认"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.iconOnlyBtn}
                          title="删除"
                          aria-label="删除"
                          onClick={() => setConfirmDeleteId(item.finalizationId)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {previewItem && !activeItem && (() => {
          const mediaList = previewMediaList(previewItem);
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
                      {previewItem.noteKind === "video" ? "视频笔记" : `图文笔记 · ${mediaList.length} 图`}
                      {" · "}
                      {formatDateTime(previewItem.createdAt)}
                      {" · "}v{previewItem.revision}
                    </p>
                  </div>
                  <button type="button" className={styles.closeBtn} onClick={() => setPreviewItem(null)} aria-label="关闭弹窗">
                    <X size={16} />
                  </button>
                </div>

                <div className={styles.previewModalBody}>
                  <div className={styles.previewMediaStage}>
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
                    ) : (
                      <div className={styles.cardCoverFallback}>
                        <strong>{previewItem.title.slice(0, 24)}</strong>
                      </div>
                    )}
                  </div>

                  <div className={styles.previewColumn}>
                    <div className={styles.previewHead}>
                      <strong>{previewItem.title}</strong>
                      <span className={publishedMap[previewItem.finalizationId] ? styles.statusPublishedInline : styles.statusPendingInline}>
                        {publishedMap[previewItem.finalizationId] ? "已发布" : "待发布"}
                      </span>
                    </div>
                    <div className={styles.previewScroll}>
                      <p className={styles.previewText}>{previewItem.body}</p>
                      {previewItem.tags.length > 0 && (
                        <div className={styles.tagRow}>
                          {previewItem.tags.map((tag) => (
                            <span key={tag} className={styles.tag}>#{tag.replace(/^#/, "")}</span>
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
              if (event.target === event.currentTarget) setActiveItem(null);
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
                  <p>请使用小红书 App 扫一扫</p>
                </div>
                <button type="button" className={styles.closeBtn} onClick={() => setActiveItem(null)} aria-label="关闭弹窗">
                  <X size={16} />
                </button>
              </div>

              <div className={styles.qrOnlyBody}>
                <div className={styles.qrFrame} aria-label="小红书发布二维码">
                  {qrSvg ? (
                    <div className={styles.qrSvgWrap} dangerouslySetInnerHTML={{ __html: qrSvg }} />
                  ) : (
                    <div className={styles.qrLoading}>
                      <Loader2 size={20} className={styles.spin} />
                    </div>
                  )}
                </div>
                {qrTargetUrl && (
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => void handleCopy("qr-url", qrTargetUrl)}
                  >
                    {copiedKey === "qr-url" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedKey === "qr-url" ? "已复制链接" : "复制链接"}
                  </button>
                )}
              </div>

              <div className={styles.modalFoot}>
                <button
                  type="button"
                  className={publishedMap[activeItem.finalizationId] ? styles.ghostBtn : styles.publishBtn}
                  onClick={() => togglePublished(activeItem.finalizationId)}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {publishedMap[activeItem.finalizationId] ? "取消已发布" : "标记为已发布"}
                </button>
                <button type="button" className={styles.ghostBtn} onClick={() => setActiveItem(null)}>
                  关闭
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
