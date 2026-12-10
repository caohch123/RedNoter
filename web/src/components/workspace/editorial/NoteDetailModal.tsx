"use client";

import { ChevronLeft, ChevronRight, ExternalLink, ImageIcon, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { EditorialTag } from "./EditorialControls";
import editorial from "./editorial.module.css";
import styles from "./library.module.css";
import { cleanNoteText } from "@/lib/library-labels";

export interface NoteDetailModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  content?: string;
  tags?: string[];
  media?: string[];
  videoUrl?: string | null;
  sourceUrl?: string | null;
  metaItems?: ReactNode;
  headerActions?: ReactNode;
  banner?: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  onTagClick?: (tag: string) => void;
}

function safeExternalUrl(value?: string | null) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

function StageImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <div className={styles.noteMediaFallback} role="img" aria-label={`${alt}暂不可用`}>
      <ImageIcon size={28} strokeWidth={1.5} aria-hidden="true" />
      <span>图片暂不可用</span>
    </div>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={styles.noteMediaImg}
      onError={() => setFailed(true)}
    />
  );
}

function NoteDetailModalInner({
  onClose,
  title,
  subtitle,
  content,
  tags = [],
  media = [],
  videoUrl,
  sourceUrl,
  metaItems,
  headerActions,
  banner,
  footer,
  closeDisabled = false,
  onTagClick,
}: Omit<NoteDetailModalProps, "open">) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  const [rawIndex, setRawIndex] = useState(0);
  const activeIndex = media.length ? Math.min(rawIndex, media.length - 1) : 0;

  useEffect(() => {
    onCloseRef.current = onClose;
    closeDisabledRef.current = closeDisabled;
  }, [onClose, closeDisabled]);

  useEffect(() => {
    const panelEl = panelRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const rafId = requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });

    const isTopDialog = () => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      return !dialogs.length || dialogs[dialogs.length - 1] === panelEl;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopDialog()) return;
      if (event.key === "Escape" && !closeDisabledRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      const target = event.target as HTMLElement | null;
      const inEditable = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (!inEditable && media.length > 1) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          setRawIndex((i) => (i - 1 + media.length) % media.length);
          return;
        }
        if (event.key === "ArrowRight") {
          event.preventDefault();
          setRawIndex((i) => (i + 1) % media.length);
          return;
        }
      }
      if (event.key === "Tab" && panelEl) {
        const controls = Array.from(
          panelEl.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
          ),
        ).filter((el) => el.getClientRects().length && el.tabIndex >= 0);
        const first = controls[0];
        const last = controls.at(-1);
        const focused = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
          panelEl.focus();
        } else if (!panelEl.contains(focused) || focused === panelEl || focused === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      if (document.querySelectorAll('[role="dialog"]').length === 0) {
        document.body.style.overflow = prevOverflow;
      }
      previousFocus?.focus({ preventScroll: true });
    };
  }, [media.length]);

  const hasMedia = media.length > 0;
  const hasStage = hasMedia || Boolean(videoUrl);
  const externalUrl = safeExternalUrl(sourceUrl);
  const cleanedContent = content ? cleanNoteText(content) : "";
  const activeSrc = media[activeIndex] ?? "";

  return (
    <div
      className={editorial.overlayBackdrop}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={`${styles.noteModal} ${hasStage ? styles.noteModalSplit : styles.noteModalSingle}`}
        onClick={(event) => event.stopPropagation()}
      >
        {hasStage && (
          <div className={styles.noteMediaStage}>
            <div className={styles.noteMediaMain}>
              {hasMedia ? (
                <StageImage key={activeSrc} src={activeSrc} alt={`笔记图片 ${activeIndex + 1}`} />
              ) : (
                <video
                  key={videoUrl ?? "video"}
                  src={videoUrl ?? undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className={styles.noteVideoPlayer}
                />
              )}
              {media.length > 1 && (
                <>
                  <span className={styles.noteMediaCounter} aria-live="polite">
                    {activeIndex + 1} / {media.length}
                  </span>
                  <button
                    type="button"
                    className={`${styles.noteMediaNav} ${styles.noteMediaPrev}`}
                    aria-label="上一张"
                    onClick={() => setRawIndex((activeIndex - 1 + media.length) % media.length)}
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`${styles.noteMediaNav} ${styles.noteMediaNext}`}
                    aria-label="下一张"
                    onClick={() => setRawIndex((activeIndex + 1) % media.length)}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
            {media.length > 1 && (
              <div className={styles.noteThumbStrip} role="tablist" aria-label="切换图片">
                {media.map((src, index) => (
                  <button
                    key={src}
                    type="button"
                    role="tab"
                    aria-selected={index === activeIndex}
                    aria-label={`第 ${index + 1} 张图`}
                    className={styles.noteThumbBtn}
                    data-active={index === activeIndex || undefined}
                    onClick={() => setRawIndex(index)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={styles.noteContentPane}>
          <header className={styles.noteContentHeader}>
            <div className={styles.noteHeaderMeta}>
              {subtitle && (
                <p id={subtitleId} className={editorial.overlaySubtitle}>
                  {subtitle}
                </p>
              )}
            </div>
            <div className={styles.noteHeaderActions}>
              {headerActions}
              <button
                type="button"
                className={editorial.overlayCloseBtn}
                aria-label="关闭弹窗"
                disabled={closeDisabled}
                onClick={onClose}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className={styles.noteContentScroll}>
            <h2 id={titleId} className={styles.noteDetailTitle}>
              {title}
            </h2>
            {banner}
            {cleanedContent ? (
              <p className={styles.noteDetailProse}>{cleanedContent}</p>
            ) : (
              <p className={styles.muted}>暂无正文内容。</p>
            )}
            {!!tags.length && (
              <div className={styles.tags}>
                {tags.map((tag) => (
                  <EditorialTag
                    key={tag}
                    label={tag}
                    onClick={onTagClick ? () => onTagClick(tag) : undefined}
                  />
                ))}
              </div>
            )}
          </div>

          {metaItems && (
            <div className={styles.noteStatsBar}>
              <div className={styles.meta}>{metaItems}</div>
            </div>
          )}

          {(footer || externalUrl) && (
            <footer className={styles.noteContentFooter}>
              <div className={styles.noteFooterLeft}>
                {externalUrl && (
                  <a className={styles.link} href={externalUrl} target="_blank" rel="noreferrer">
                    查看小红书原帖 <ExternalLink size={13} aria-hidden="true" />
                  </a>
                )}
              </div>
              <div className={styles.noteFooterRight}>{footer}</div>
            </footer>
          )}
        </div>
      </div>
    </div>
  );
}

export function NoteDetailModal({ open, ...props }: NoteDetailModalProps) {
  if (!open) return null;
  return <NoteDetailModalInner {...props} />;
}
