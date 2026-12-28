"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImageIcon } from "lucide-react";
import styles from "./library.module.css";

function StageImage({ src, alt, onZoom }: { src: string; alt: string; onZoom?: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return (
    <div className={styles.noteMediaFallback} role="img" aria-label={`${alt}暂不可用`}>
      <ImageIcon size={28} strokeWidth={1.5} aria-hidden="true" />
      <span>图片暂不可用</span>
    </div>
  );
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={styles.noteMediaImg}
      onError={() => setFailed(true)}
    />
  );
  return onZoom ? (
    <button className={styles.noteZoom} type="button" aria-label={`放大查看${alt}`} onClick={onZoom}>
      {image}
    </button>
  ) : image;
}

type Props = {
  media: string[];
  videoUrl?: string | null;
  poster?: string;
  activeIndex: number;
  onSelect: (index: number) => void;
  onZoom?: () => void;
};

export function NoteMediaStage({ media, videoUrl, poster, activeIndex, onSelect, onZoom }: Props) {
  const activeSrc = media[activeIndex];
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = strip.current;
    const thumb = row?.children[activeIndex];
    if (!row || !thumb) return;
    const bounds = row.getBoundingClientRect();
    const item = thumb.getBoundingClientRect();
    if (item.left < bounds.left) row.scrollLeft += item.left - bounds.left;
    if (item.right > bounds.right) row.scrollLeft += item.right - bounds.right;
  }, [activeIndex]);

  return (
    <div className={styles.noteMediaStage}>
      <div className={styles.noteMediaMain}>
        {activeSrc ? (
          <StageImage key={activeSrc} src={activeSrc} alt={`笔记图片 ${activeIndex + 1}`} onZoom={onZoom} />
        ) : (
          <video
            key={videoUrl ?? "video"}
            src={videoUrl ?? undefined}
            poster={poster}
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
              onClick={() => onSelect((activeIndex - 1 + media.length) % media.length)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${styles.noteMediaNav} ${styles.noteMediaNext}`}
              aria-label="下一张"
              onClick={() => onSelect((activeIndex + 1) % media.length)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {media.length > 1 && (
        <div ref={strip} className={styles.noteThumbStrip} role="tablist" aria-label="切换图片">
          {media.map((src, index) => (
            <button
              key={src}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              aria-label={`第 ${index + 1} 张图`}
              className={styles.noteThumbBtn}
              data-active={index === activeIndex || undefined}
              onClick={() => onSelect(index)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
