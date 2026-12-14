"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EditorialAlert, EditorialButton, EditorialEmptyState, EditorialModal, EditorialSelect, EditorialTabs, EditorialTag } from "@/components/workspace/editorial";
import { LibraryEntry, libraryError, LibraryLink, LibrarySearch, libraryStyles as styles, useLibraryQuery } from "@/components/workspace/editorial/LibraryWorkspace";
import { creation, type ImportMaterialInput, type ImportMaterialIntent, type Reference } from "@/lib/api/creation";
import { materialLabels } from "@/lib/library-labels";

const tabs = [
  { id: "all", label: "全部来源" },
  { id: "materials", label: "素材库" },
  { id: "topics", label: "话题追踪" },
] as const;
type Source = typeof tabs[number]["id"];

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
    let current = images.find(image => image.hasAttribute("src") && !image.complete);
    function next() {
      if (current || controller.signal.aborted) return;
      current = images.find(image => visible.has(image) && !image.hasAttribute("src"));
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
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (target instanceof HTMLImageElement) {
          if (isIntersecting) visible.add(target);
          else visible.delete(target);
        }
      }
      next();
    });
    images.forEach(image => observer.observe(image));
    return () => {
      controller.abort();
      observer.disconnect();
    };
  }, [items]);
  return list;
}

function filterBySource(items: Reference[], source: Source): Reference[] {
  if (source === "all") return items;
  const origin = source === "materials" ? "material" : "topic";
  return items.filter((item) => item.origin === origin);
}

export function LibraryPicker({ onClose, onImport, hasReference, initial }: {
  onClose: () => void; onImport: (input: ImportMaterialInput) => Promise<void>; hasReference: boolean;
  initial?: { reference: Reference; intent: ImportMaterialIntent };
}) {
  const [source, setSource] = useState<Source>("all");
  const [query, setQuery] = useState(initial?.reference.title ?? "");
  const [selected, setSelected] = useState<Reference | null>(initial?.reference ?? null);
  const [intent, setIntent] = useState<ImportMaterialIntent>(initial?.intent ?? "workspace_reference");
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

  const fetchList = useCallback(async (targetSource: Source, targetQuery: string, cursor?: string) => {
    const id = ++requestIdRef.current;
    const cacheKey = `${targetSource}:${targetQuery}`;
    const hasSeeded = Boolean(cacheRef.current[cacheKey]) || (targetSource !== "all" && Boolean(cacheRef.current[`all:${targetQuery}`]));
    if (cursor) {
      setLoadingMore(true);
    } else if (!hasSeeded) {
      setLoading(true);
    }
    setListError("");
    try {
      const page = await creation.references(targetQuery, cursor, targetSource);
      if (id !== requestIdRef.current) return;
      const mergedItems = cursor
        ? [...(cacheRef.current[cacheKey]?.items ?? []), ...page.items.filter((item) => !(cacheRef.current[cacheKey]?.items ?? []).some((row) => row.id === item.id))]
        : page.items;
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
    const cacheKey = `${source}:${searchQuery}`;
    const cached = cacheRef.current[cacheKey];
    if (cached) {
      setItems(cached.items);
      setNextCursor(cached.nextCursor);
      setResolved(true);
      setLoading(false);
    } else if (source !== "all" && cacheRef.current[`all:${searchQuery}`]) {
      const prefiltered = filterBySource(cacheRef.current[`all:${searchQuery}`].items, source);
      setItems(prefiltered);
      setNextCursor(null);
      setResolved(true);
      setLoading(false);
    } else {
      setItems([]);
      setResolved(false);
      setNextCursor(null);
    }
    void fetchList(source, searchQuery);
    return () => {
      // Invalidate pending requests on close or a source change.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestIdRef.current++;
    };
  }, [fetchList, searchQuery, source]);

  async function submit() {
    if (!selected?.origin || busy) return;
    setError("");
    setBusy(true);
    try {
      await onImport({
        ...(selected.origin === "topic" ? { topicItemId: selected.id } : { materialId: selected.id }),
        intent,
        appendFacts: intent === "original_facts",
      });
      onClose();
    } catch (cause) {
      setError(libraryError(cause));
    } finally {
      setBusy(false);
    }
  }

  const image = Boolean(selected?.coverUrl);
  const options = [
    { value: "workspace_reference", label: "加入助手工作区" },
    { value: "rewrite_reference", label: "设为仿写参考" },
    { value: "original_facts", label: "追加到原创事实" },
    ...(image ? [{ value: "cover_image", label: "设为封面" }, { value: "gallery_image", label: "加入配图" }] : []),
  ];

  return (
    <EditorialModal open title="引用素材与话题"
      size="lg" className={styles.pickerModal} onClose={onClose} closeDisabled={busy} closeOnBackdrop={false}
      footer={<><EditorialButton disabled={busy} onClick={onClose}>取消</EditorialButton>
        <EditorialButton variant="primary" loading={busy} disabled={!selected || !options.some((option) => option.value === intent)} onClick={() => void submit()}>引用到工作稿</EditorialButton></>}>
      <div className={styles.form}>
        <EditorialTabs items={[...tabs]} value={source} onChange={(value) => { setSource(value); setSelected(null); }} ariaLabel="引用来源" />
        <LibrarySearch query={query} onSearch={(value) => { setQuery(value); setSelected(null); }} label="搜索素材与话题" />
        {listError && <EditorialAlert tone="danger" message={listError} action={<EditorialButton onClick={() => void fetchList(source, searchQuery)}>重试</EditorialButton>} />}
        {loading && !items.length && !resolved && <p className={styles.muted} role="status">正在读取引用来源…</p>}
        {resolved && !items.length && !loading && !listError && <EditorialEmptyState compact title="没有匹配的引用"
          description="试试不同关键词，或先到素材库收录内容。" action={<LibraryLink href="/workspace/assets">打开素材库</LibraryLink>} />}
        {!!items.length && <div ref={list} key={`${source}:${searchQuery}`} className={styles.entryList} aria-busy={loading || loadingMore}>
          {items.map((entry, index) => <LibraryEntry key={entry.id} revealIndex={index % 20} title={entry.title} excerpt={entry.body} media={entry.coverUrl ?? undefined}
            selected={selected?.id === entry.id}
            onOpen={() => { setSelected(entry); setIntent("workspace_reference"); }}
            meta={<><span>{entry.origin === "topic" ? "话题追踪" : "素材库"}</span>{entry.author && <span>{entry.author}</span>}
              {entry.origin === "material" && entry.kind && <span>{materialLabels[entry.kind as keyof typeof materialLabels] ?? entry.kind}</span>}</>} />)}
        </div>}
        {nextCursor && <EditorialButton loading={loadingMore} onClick={() => void fetchList(source, searchQuery, nextCursor)}>加载更多</EditorialButton>}
        {selected && <div className={styles.form}>
          <div className={styles.tags}><EditorialTag label={selected.title} /></div>
          <EditorialSelect label="引用方式" value={intent} options={options} disabled={busy} onChange={(event) => setIntent(event.target.value as ImportMaterialIntent)} />
          {intent === "rewrite_reference" && hasReference && <p className={styles.explanation}>使用这个素材后，当前 Brief 的仿写参考会被替换。</p>}
        </div>}
        {error && <EditorialAlert tone="danger" message={error} />}
      </div>
    </EditorialModal>
  );
}
