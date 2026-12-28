"use client";

import { NoteMediaStage } from "./NoteMediaStage";
import { ExternalLink, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useOverlayLifecycle } from "./EditorialOverlays";
import { ContentTag } from "./EditorialControls";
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
  headerActions?: ReactNode;
  banner?: ReactNode;
  footer?: ReactNode;
  flushFooter?: boolean;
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

function NoteDetailModalInner({
  onClose,
  title,
  subtitle,
  content,
  tags = [],
  media = [],
  videoUrl,
  sourceUrl,
  headerActions,
  banner,
  footer,
  flushFooter,
  closeDisabled = false,
  onTagClick,
}: Omit<NoteDetailModalProps, "open">) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useOverlayLifecycle(onClose, closeDisabled, true);
  const [rawIndex, setRawIndex] = useState(0);
  const activeIndex = media.length ? Math.min(rawIndex, media.length - 1) : 0;

  const hasMedia = media.length > 0;
  const hasStage = hasMedia || Boolean(videoUrl);
  const externalUrl = safeExternalUrl(sourceUrl);
  const cleanedContent = content ? cleanNoteText(content) : "";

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
        onKeyDown={(event) => {
          if (event.defaultPrevented || media.length < 2) return;
          if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const step = event.key === "ArrowLeft" ? -1 : 1;
          setRawIndex((index) => (index + step + media.length) % media.length);
        }}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={`${styles.noteModal} ${hasStage ? styles.noteModalSplit : styles.noteModalSingle}`}
        onClick={(event) => event.stopPropagation()}
      >
        {hasStage && (
          <NoteMediaStage media={media} videoUrl={videoUrl} activeIndex={activeIndex} onSelect={setRawIndex} />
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
                  <ContentTag
                    key={tag}
                    label={tag}
                    onClick={onTagClick ? () => onTagClick(tag) : undefined}
                  />
                ))}
              </div>
            )}
          </div>

          {(footer || externalUrl) && (
            <footer className={styles.noteContentFooter} data-flush={flushFooter || undefined}>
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
