"use client";

import { useSearchParams } from "next/navigation";
import { correctPage, pageNumber } from "./Pagination";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, FileText, ImageIcon, Layers, Play, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEventHandler, type FormEvent, type ReactNode } from "react";
import { EditorialAlert, EditorialButton, EditorialInput, EditorialModal, ContentTag } from "./index";
import { cleanNoteText } from "@/lib/library-labels";
import editorial from "./editorial.module.css";
import styles from "./library.module.css";

export { styles as libraryStyles };

export function libraryError(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请重试。";
}

export function formText(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

export function formTags(form: FormData, name = "tags") {
  return formText(form, name).split(/[，,、\n]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
}

export function safeSourceUrl(value?: string | null) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    // Imported records may contain a non-URL source label.
  }
}

export function libraryDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(date) : "日期未知";
}

type Page<T> = { items: T[]; total: number; nextCursor: string | null };

export function useLibraryList<T extends { id: string }>(load: (page: number) => Promise<Page<T>>) {
  const number = pageNumber(useSearchParams());
  const [result, setPage] = useState<(Page<T> & { load: typeof load; number: number }) | null>(null);
  const page = result?.load === load && result.number === number ? result : null;
  const [selection, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const refresh = useCallback(async (_?: undefined, options?: { silent?: boolean }) => {
    const id = ++requestId.current;
    if (!options?.silent) setBusy(true);
    setError("");
    try {
      const data = await load(number);
      if (id !== requestId.current || correctPage(number, data.total)) return;
      setPage({ ...data, load, number });
      setSelected(previous => previous.filter(key => data.items.some(item => item.id === key)));
    } catch (cause) {
      if (id === requestId.current) setError(libraryError(cause));
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }, [load, number]);

  const mutateItems = useCallback((updater: (previous: T[]) => T[], deltaTotal = 0) => {
    setPage((previous) => {
      if (!previous) return previous;
      const items = updater(previous.items);
      return {
        ...previous,
        items,
        total: Math.max(0, previous.total + deltaTotal),
      };
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSelected([]); void refresh(); }, 0);
    return () => {
      window.clearTimeout(timer);
      // Invalidate every request issued with the outgoing filters.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      requestId.current++;
    };
  }, [refresh]);

  return { items: page?.items ?? [], total: page?.total ?? 0, number, selected: page ? selection : [], setSelected, resolved: !!page, busy: busy || (!page && !error), error, refresh, mutateItems };
}

export function LibraryLayout({
  header,
  sidebar,
  children,
  overlay,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  header: ReactNode;
  sidebar: ReactNode;
  children: ReactNode;
  overlay?: ReactNode;
  onDragEnter?: DragEventHandler<HTMLElement>;
  onDragOver?: DragEventHandler<HTMLElement>;
  onDragLeave?: DragEventHandler<HTMLElement>;
  onDrop?: DragEventHandler<HTMLElement>;
}) {
  return (
    <main
      data-library-page=""
      className={`${editorial.editorialScope} ${styles.page}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {header}
      <div className={styles.desk}>
        <aside className={styles.rail}>{sidebar}</aside>
        <section className={styles.index}>{children}</section>
      </div>
      {overlay}
    </main>
  );
}

export function LibraryLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className={styles.link} href={href}>{children}<ArrowUpRight size={13} aria-hidden="true" /></Link>;
}

export function LibrarySearch({ query, onSearch, label, sort }: { query: string; onSearch: (value: string) => void; label: string; sort?: ReactNode }) {
  return (
    <form className={styles.search} role="search" onSubmit={(event) => {
      event.preventDefault();
      onSearch(formText(new FormData(event.currentTarget), "query"));
    }}>
      <EditorialInput
        key={query}
        name="query"
        defaultValue={query}
        type="search"
        maxLength={200}
        aria-label={label}
        placeholder={label}
        leadingIcon={<Search size={15} aria-hidden="true" />}
      />
      {sort ?? <EditorialButton type="submit" variant="ghost">搜索</EditorialButton>}
    </form>
  );
}

export function useLibraryQuery(query: string) {
  const [value, setValue] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setValue(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  return value;
}

export function LibraryImage({ src, alt, large = false }: { src: string; alt: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <div className={large ? styles.photoUnavailable : styles.thumb} role="img" aria-label={`${alt}暂不可用`}><ImageIcon size={18} aria-hidden="true" /></div>
    // The same-origin media streams require the current user's session and bypass the Next image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    : <img className={large ? styles.photo : styles.thumb} src={src} alt={alt} loading={large ? "eager" : "lazy"} onError={() => setFailed(true)} />;
}

export function LibraryCard({
  title,
  excerpt,
  media,
  videoUrl,
  mediaCount = 0,
  mediaOnly = false,
  eyebrow,
  badge,
  meta,
  tags,
  selected,
  onSelect,
  onTagClick,
  onQuickCopy,
  onOpen,
}: {
  title: string;
  excerpt?: string;
  media?: string;
  videoUrl?: string | null;
  mediaCount?: number;
  mediaOnly?: boolean;
  eyebrow?: string;
  badge?: string;
  meta: ReactNode;
  tags?: string[];
  selected?: boolean;
  onSelect?: () => void;
  onTagClick?: (tag: string) => void;
  onQuickCopy?: () => void;
  onOpen: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const cleanedExcerpt = excerpt ? cleanNoteText(excerpt) : "";
  const hasVisual = Boolean(media || videoUrl);
  const pureVisual = mediaOnly && hasVisual;

  function triggerQuickCopy() {
    if (!onQuickCopy) return;
    onQuickCopy();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <article className={styles.card} data-selected={selected || undefined} data-media-only={pureVisual || undefined}>
      {hasVisual ? (
        <div className={styles.cardCover}>
          <button type="button" className={styles.cardMediaBtn} aria-label={`查看 ${title}`} onClick={onOpen}>
            {videoUrl && !media ? (
              <video src={videoUrl} muted playsInline preload="metadata" className={styles.cardVideo} />
            ) : imgFailed || !media ? (
              <div className={styles.cardMediaFallback} role="img" aria-label={`${title} 封面暂不可用`}>
                <ImageIcon size={24} strokeWidth={1.4} aria-hidden="true" />
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={media} alt="" loading="lazy" onError={() => setImgFailed(true)} />
            )}
          </button>
          {onSelect && (
            <label className={styles.cardCheck}>
              <input type="checkbox" aria-label={`选择 ${title}`} checked={selected} onChange={onSelect} />
            </label>
          )}
          {videoUrl && (
            <span className={styles.cardCountBadge}>
              <Play size={11} aria-hidden="true" />
              视频
            </span>
          )}
          {!videoUrl && mediaCount > 1 && (
            <span className={styles.cardCountBadge}>
              <Layers size={11} aria-hidden="true" />
              {mediaCount} 图
            </span>
          )}
          {badge && <span className={styles.cardStatusBadge}>{badge}</span>}
        </div>
      ) : (
        <div className={styles.cardTextHead}>
          {onSelect && (
            <label className={styles.cardTextCheck}>
              <input type="checkbox" aria-label={`选择 ${title}`} checked={selected} onChange={onSelect} />
            </label>
          )}
          {eyebrow && <span className={styles.cardEyebrow}>{eyebrow}</span>}
          {badge && <span className={styles.cardInlineBadge}>{badge}</span>}
          {onQuickCopy && (
            <button
              type="button"
              className={styles.cardQuickCopy}
              aria-label="快捷复制"
              title="复制文案"
              onClick={triggerQuickCopy}
            >
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            </button>
          )}
        </div>
      )}

      {!pureVisual && (
        <button type="button" className={styles.cardBody} onClick={onOpen}>
          <span className={styles.cardTitle}>{title}</span>
          {!hasVisual && cleanedExcerpt && <span className={styles.cardExcerpt}>{cleanedExcerpt}</span>}
          {meta && <span className={styles.meta}>{meta}</span>}
        </button>
      )}

      {!pureVisual && !!tags?.length && (
        <div className={styles.cardTags}>
          {tags.slice(0, 3).map((tag) => (
            <ContentTag key={tag} label={tag} onClick={onTagClick ? () => onTagClick(tag) : undefined} />
          ))}
        </div>
      )}
    </article>
  );
}

export function LibraryEntry({ title, excerpt, media, revealIndex, meta, tags, selected, onSelect, onOpen }: {
  title: string; excerpt?: string; media?: string; revealIndex: number; meta: ReactNode; tags?: string[]; selected?: boolean;
  onSelect?: () => void; onOpen: () => void;
}) {
  return (
    <article className={styles.entry} style={{ animationDelay: `${revealIndex * 45}ms` }} data-selected={selected || undefined}>
      <button type="button" className={styles.entryBody} onClick={onOpen}>
        {/* Queue assigns src only when visible and the previous thumbnail has finished. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {media ? <img key={media} className={styles.thumb} data-thumbnail={media} alt="" /> : <span className={styles.thumb} aria-hidden="true"><FileText size={19} strokeWidth={1.4} /></span>}
        <span className={styles.entryCopy}>
          <span className={styles.entryTitle}>{title}</span>
          {excerpt && <span className={styles.excerpt}>{cleanNoteText(excerpt)}</span>}
          {meta && <span className={styles.meta}>{meta}</span>}
        </span>
      </button>
      <button
        type="button"
        className={styles.entrySelectBtn}
        aria-pressed={Boolean(selected)}
        onClick={onSelect ?? onOpen}
      >
        {selected ? <><Check size={13} aria-hidden="true" />已选中</> : "选中"}
      </button>
      {!!tags?.length && <div className={styles.entryTags}>{tags.slice(0, 4).map((tag) => <ContentTag key={tag} label={tag} />)}</div>}
    </article>
  );
}

export function LibraryDetail({ content, tags, media, sourceUrl, onTag }: {
  content?: string; tags: string[]; media: string[]; sourceUrl?: string | null; onTag?: (tag: string) => void;
}) {
  const url = safeSourceUrl(sourceUrl);
  const cleaned = content ? cleanNoteText(content) : "";
  return (
    <div className={styles.detail}>
      {!!tags.length && <div className={styles.tags}>{tags.map((tag) => <ContentTag key={tag} label={tag} onClick={onTag ? () => onTag(tag) : undefined} />)}</div>}
      {cleaned && <p className={styles.prose}>{cleaned}</p>}
      {media.map((src, index) => <LibraryImage key={src} src={src} alt={`原图 ${index + 1}`} large />)}
      {url && <a className={styles.link} href={url} target="_blank" rel="noreferrer">打开来源 <ArrowUpRight size={13} aria-hidden="true" /></a>}
    </div>
  );
}

export function LibraryDialog({
  title,
  submitLabel,
  onClose,
  onSubmit,
  leftFooter,
  children,
  destructive = false,
}: {
  title: string;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (form: FormData) => Promise<void>;
  leftFooter?: ReactNode;
  children: ReactNode;
  destructive?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await onSubmit(data);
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
      title={title}
      onClose={onClose}
      closeDisabled={busy}
      closeOnBackdrop={false}
      footer={
        <div className={styles.dialogFooter}>
          <div className={styles.dialogFooterLeft}>{leftFooter}</div>
          <div className={styles.actions}>
            <EditorialButton disabled={busy} onClick={onClose}>取消</EditorialButton>
            <EditorialButton variant={destructive ? "danger" : "primary"} loading={busy} onClick={() => formRef.current?.requestSubmit()}>
              {submitLabel}
            </EditorialButton>
          </div>
        </div>
      }
    >
      <form ref={formRef} className={styles.form} onSubmit={submit}>
        {children}
        {error && <EditorialAlert tone="danger" message={error} />}
      </form>
    </EditorialModal>
  );
}
