"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  EditorialAlert,
  EditorialButton,
  EditorialEmptyState,
  EditorialModal,
} from "@/components/workspace/editorial";
import {
  libraryError,
  LibraryLink,
  LibrarySearch,
  libraryStyles as styles,
  useLibraryQuery,
} from "@/components/workspace/editorial/LibraryWorkspace";
import { creation, type ImportMaterialInput, type ImportMaterialIntent, type Reference } from "@/lib/api/creation";

type CachedPage = { items: Reference[]; nextCursor: string | null };

// Text and selection stay usable while only one visible image at a time
// receives a src. Reuse in-flight requests when another batch is appended.
function useThumbnailQueue(items: Reference[]) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!list.current) return;
    const images = Array.from(list.current.querySelectorAll<HTMLImageElement>("img[data-thumbnail]"));
    const visible = new Set<HTMLImageElement>();
    const controller = new AbortController();
    let current = images.find((image) => image.hasAttribute("src") && !image.complete);
    function next() {
      if (current || controller.signal.aborted) return;
      current = images.find((image) => visible.has(image) && !image.hasAttribute("src"));
      if (!current) return;
      watch(current);
      current.src = current.dataset.thumbnail!;
    }
    function watch(image: HTMLImageElement) {
      const done = () => {
        if (image !== current) return;
        current = undefined;
        next();
      };
      image.addEventListener("load", done, { once: true, signal: controller.signal });
      image.addEventListener("error", done, { once: true, signal: controller.signal });
    }
    if (current) watch(current);
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (target instanceof HTMLImageElement) {
          if (isIntersecting) visible.add(target);
          else visible.delete(target);
        }
      }
      next();
    });
    images.forEach((image) => observer.observe(image));
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, [items]);
  return list;
}

function isMediaReference(entry: Reference): boolean {
  return (entry.kind === "image" || entry.kind === "video") && Boolean(entry.coverUrl || entry.videoUrl);
}

export function LibraryPicker({
  onClose,
  onImport,
  initial,
}: {
  onClose: () => void;
  onImport: (input: ImportMaterialInput) => Promise<void>;
  hasReference?: boolean;
  initial?: { reference: Reference; intent: ImportMaterialIntent };
}) {
  const [query, setQuery] = useState(initial?.reference.title ?? "");
  const [selectedItems, setSelectedItems] = useState<Reference[]>(
    initial?.reference && isMediaReference(initial.reference) ? [initial.reference] : [],
  );
  const [intent, setIntent] = useState<ImportMaterialIntent>(
    initial?.intent ?? "gallery_image",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<Reference[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState("");
  const [resolved, setResolved] = useState(false);
  const searchQuery = useLibraryQuery(query);
  const list = useThumbnailQueue(items);
  const cacheRef = useRef<Record<string, CachedPage>>({});
  const requestIdRef = useRef(0);

  const fetchList = useCallback(async (targetQuery: string, cursor?: string) => {
    const id = ++requestIdRef.current;
    const cacheKey = `media:${targetQuery}`;
    const hasSeeded = Boolean(cacheRef.current[cacheKey]);
    if (cursor) {
      setLoadingMore(true);
    } else if (!hasSeeded) {
      setLoading(true);
    }
    setListError("");
    try {
      const page = await creation.references(targetQuery, cursor, "media");
      if (id !== requestIdRef.current) return;
      const incoming = page.items.filter(isMediaReference);
      const mergedItems = cursor
        ? [
            ...(cacheRef.current[cacheKey]?.items ?? []),
            ...incoming.filter(
              (item) => !(cacheRef.current[cacheKey]?.items ?? []).some((row) => row.id === item.id),
            ),
          ]
        : incoming;
      const nextPage = { items: mergedItems, nextCursor: page.nextCursor };
      cacheRef.current[cacheKey] = nextPage;
      setItems(nextPage.items);
      setNextCursor(nextPage.nextCursor);
      setResolved(true);
    } catch (cause) {
      if (id !== requestIdRef.current) return;
      setListError(libraryError(cause));
    } finally {
      if (id === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    const cacheKey = `media:${searchQuery}`;
    const cached = cacheRef.current[cacheKey];
    if (cached) {
      setItems(cached.items);
      setNextCursor(cached.nextCursor);
      setResolved(true);
      setLoading(false);
    } else {
      setItems([]);
      setResolved(false);
      setNextCursor(null);
    }
    void fetchList(searchQuery);
    return () => {
      // Invalidate pending requests on close or a query change.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestIdRef.current++;
    };
  }, [fetchList, searchQuery]);

  function toggleSelect(entry: Reference) {
    setSelectedItems((prev) => {
      const exists = prev.some((item) => item.id === entry.id);
      return exists ? prev.filter((item) => item.id !== entry.id) : [...prev, entry];
    });
  }

  const isSingle = selectedItems.length === 1;
  const allHaveImage = selectedItems.length > 0 && selectedItems.every((item) => Boolean(item.coverUrl));
  const options: Array<{ value: ImportMaterialIntent; label: string }> = [
    ...(allHaveImage ? [{ value: "gallery_image" as const, label: "加入配图" }] : []),
    ...(isSingle && allHaveImage ? [{ value: "cover_image" as const, label: "设为封面" }] : []),
    { value: "workspace_reference", label: "加入助手工作区" },
  ];
  const activeIntent = options.some((option) => option.value === intent)
    ? intent
    : (options[0]?.value ?? "workspace_reference");

  async function submit() {
    if (!selectedItems.length || busy) return;
    setError("");
    setBusy(true);
    try {
      for (const item of selectedItems) {
        await onImport({
          ...(item.origin === "topic" ? { topicItemId: item.id } : { materialId: item.id }),
          intent: activeIntent,
        });
      }
      onClose();
    } catch (cause) {
      setError(libraryError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorialModal
      open
      title="引用素材"
      size="lg"
      className={styles.pickerModal}
      onClose={onClose}
      closeDisabled={busy}
      closeOnBackdrop={false}
      footer={
        <>
          <EditorialButton disabled={busy} onClick={onClose}>
            取消
          </EditorialButton>
          <EditorialButton
            variant="primary"
            loading={busy}
            disabled={!selectedItems.length}
            onClick={() => void submit()}
          >
            {selectedItems.length > 1 ? `引用到工作稿 (${selectedItems.length})` : "引用到工作稿"}
          </EditorialButton>
        </>
      }
    >
      <div className={styles.pickerBody}>
        <LibrarySearch
          query={query}
          onSearch={(value) => {
            setQuery(value);
            setSelectedItems([]);
          }}
          label="搜索素材"
        />

        <div className={styles.pickerScroll}>
          {listError && (
            <EditorialAlert
              tone="danger"
              message={listError}
              action={<EditorialButton onClick={() => void fetchList(searchQuery)}>重试</EditorialButton>}
            />
          )}
          {loading && !items.length && !resolved && (
            <p className={styles.muted} role="status">
              正在读取素材…
            </p>
          )}
          {resolved && !items.length && !loading && !listError && (
            <EditorialEmptyState
              compact
              title="没有匹配的图片或视频素材"
              description="试试不同关键词，或先到素材库上传图片与视频。"
              action={<LibraryLink href="/workspace/assets">打开素材库</LibraryLink>}
            />
          )}
          {!!items.length && (
            <div ref={list} key={searchQuery} className={styles.pickerMasonry} aria-busy={loading || loadingMore}>
              {items.map((entry) => {
                const checked = selectedItems.some((item) => item.id === entry.id);
                return (
                  <article
                    key={entry.id}
                    className={styles.pickerCard}
                    data-selected={checked || undefined}
                  >
                    <button
                      type="button"
                      className={styles.pickerCardTrigger}
                      aria-pressed={checked}
                      aria-label={entry.title}
                      onClick={() => toggleSelect(entry)}
                    >
                      <div className={styles.pickerCardMedia}>
                        {entry.coverUrl ? (
                          // Queue assigns src only when visible and the previous thumbnail has finished.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={entry.coverUrl}
                            className={styles.pickerCardImg}
                            data-thumbnail={entry.coverUrl}
                            alt={entry.title}
                          />
                        ) : (
                          <video
                            key={entry.videoUrl ?? entry.id}
                            src={entry.videoUrl ?? undefined}
                            muted
                            playsInline
                            preload="metadata"
                            className={styles.pickerCardVideo}
                          />
                        )}
                        {entry.kind === "video" && <span className={styles.pickerVideoBadge}>视频</span>}
                        <span
                          className={`${styles.pickerCheck} ${styles.pickerCheckFloat}`}
                          data-checked={checked || undefined}
                          aria-hidden="true"
                        >
                          {checked && <Check size={12} strokeWidth={2.6} />}
                        </span>
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
          {nextCursor && (
            <div className={styles.pickerLoadMore}>
              <EditorialButton loading={loadingMore} onClick={() => void fetchList(searchQuery, nextCursor)}>
                加载更多
              </EditorialButton>
            </div>
          )}
        </div>

        {selectedItems.length > 0 && (
          <div className={styles.pickerSelection}>
            <span className={styles.pickerIntentLabel}>引用方式</span>
            <div className={styles.pickerIntentGroup} role="radiogroup" aria-label="引用方式">
              {options.map((option) => {
                const active = activeIntent === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={busy}
                    className={styles.pickerIntentPill}
                    onClick={() => setIntent(option.value)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {error && <EditorialAlert tone="danger" message={error} />}
      </div>
    </EditorialModal>
  );
}
