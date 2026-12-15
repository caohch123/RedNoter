"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./pi.module.css";

const GRID_COLS = 5;
const GRID_ROWS = 7;

const CELLS = Array.from({ length: GRID_COLS * GRID_ROWS }, (_, index) => {
  const row = Math.floor(index / GRID_COLS);
  const col = index % GRID_COLS;
  return { id: index, diagonal: row + col };
});

export function GridRevealPending({
  label,
  hint,
  isVideo = false,
}: {
  label: string;
  hint: string;
  isVideo?: boolean;
}) {
  return (
    <div
      className={styles.gridRevealPending}
      data-grid-reveal="pending"
      data-kind={isVideo ? "video" : "image"}
      role="status"
      aria-label={`${label} ${hint}`}
    >
      <div className={styles.gridRevealMatrix} aria-hidden="true">
        {CELLS.map((cell) => (
          <span
            key={cell.id}
            className={styles.gridRevealPulseCell}
            style={{ "--cell-delay": `${cell.diagonal * 75}ms` } as CSSProperties}
          />
        ))}
      </div>
      <div className={styles.gridRevealOverlayMeta}>
        <span className={styles.gridRevealDot} aria-hidden="true" />
        <strong title={label}>{label}</strong>
        <small>{hint}</small>
      </div>
    </div>
  );
}

export function GridRevealThumb({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [revealState, setRevealState] = useState<"loading" | "revealing" | "done">("loading");
  const timerRef = useRef<number | null>(null);

  const beginReveal = () => {
    setRevealState((prev) => {
      if (prev !== "loading") return prev;
      return "revealing";
    });
  };

  useEffect(() => {
    if (revealState === "loading" && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      beginReveal();
    }
  }, [src, revealState]);

  useEffect(() => {
    if (revealState !== "revealing") return;
    timerRef.current = window.setTimeout(() => {
      setRevealState("done");
      timerRef.current = null;
    }, 820);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [revealState]);

  return (
    <span className={styles.gridRevealWrap} data-reveal-state={revealState}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading="lazy"
        className={styles.gridRevealImg}
        onLoad={beginReveal}
        onError={() => setRevealState("done")}
      />
      {revealState !== "done" && (
        <span className={styles.gridRevealCurtain} aria-hidden="true">
          {CELLS.map((cell) => (
            <span
              key={cell.id}
              className={styles.gridRevealMaskCell}
              style={{ "--cell-delay": `${cell.diagonal * 34}ms` } as CSSProperties}
            />
          ))}
        </span>
      )}
    </span>
  );
}
