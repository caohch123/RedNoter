"use client";

import { useEffect, useId, useState } from "react";
import styles from "./pi.module.css";

export type AiStatusState =
  | "thinking"
  | "researching"
  | "analyzing"
  | "rendering"
  | "writing"
  | "retrying"
  | "working";

const STATE_LABELS: Record<AiStatusState, string> = {
  thinking: "正在思考",
  researching: "联网检索资料",
  analyzing: "梳理上下文",
  rendering: "生成配图卡片",
  writing: "起草修改稿",
  retrying: "正在尝试重连",
  working: "处理请求中",
};

function AiGlyph({ state }: { state: AiStatusState }) {
  const uid = useId().replace(/:/g, "");
  const gradId = `ai-g-${uid}`;

  return (
    <span className={styles.aiStatusGlyph} aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--ai-glyph-start)" />
            <stop offset="55%" stopColor="var(--ai-glyph-mid)" />
            <stop offset="100%" stopColor="var(--ai-glyph-end)" />
          </linearGradient>
        </defs>

        {state === "thinking" && (
          <>
            <g className={styles.aiGlyphOrbit}>
              <path
                d="M12 2.8 A9.2 9.2 0 0 1 20.8 9.6"
                stroke={`url(#${gradId})`}
                strokeWidth="1.45"
                strokeLinecap="round"
                opacity="0.72"
              />
              <circle cx="20.8" cy="9.6" r="1.15" fill={`url(#${gradId})`} />
            </g>
            <path
              className={styles.aiGlyphStar}
              d="M12 5.4 C12.65 9.6 14.4 11.35 18.6 12 C14.4 12.65 12.65 14.4 12 18.6 C11.35 14.4 9.6 12.65 5.4 12 C9.6 11.35 11.35 9.6 12 5.4 Z"
              fill={`url(#${gradId})`}
            />
            <circle className={styles.aiGlyphSpark} cx="6" cy="18" r="1.05" fill={`url(#${gradId})`} />
          </>
        )}

        {state === "researching" && (
          <>
            <circle cx="12" cy="12" r="8.2" stroke={`url(#${gradId})`} strokeWidth="1.25" opacity="0.22" />
            <g className={styles.aiGlyphOrbit}>
              <path
                d="M12 3.8 A8.2 8.2 0 0 1 20.2 12"
                stroke={`url(#${gradId})`}
                strokeWidth="1.65"
                strokeLinecap="round"
              />
            </g>
            <circle className={styles.aiGlyphStar} cx="12" cy="12" r="2.7" fill={`url(#${gradId})`} />
          </>
        )}

        {state === "analyzing" && (
          <g fill={`url(#${gradId})`}>
            <rect className={styles.aiGlyphBar1} x="4.5" y="6.5" width="3.1" height="11" rx="1.55" />
            <rect className={styles.aiGlyphBar2} x="10.45" y="4.5" width="3.1" height="15" rx="1.55" />
            <rect className={styles.aiGlyphBar3} x="16.4" y="8" width="3.1" height="9.5" rx="1.55" />
          </g>
        )}

        {state === "rendering" && (
          <g fill={`url(#${gradId})`}>
            <rect className={styles.aiGlyphTile1} x="4.2" y="4.2" width="6.8" height="6.8" rx="1.9" />
            <rect className={styles.aiGlyphTile2} x="13" y="4.2" width="6.8" height="6.8" rx="1.9" />
            <rect className={styles.aiGlyphTile3} x="4.2" y="13" width="6.8" height="6.8" rx="1.9" />
            <rect className={styles.aiGlyphTile4} x="13" y="13" width="6.8" height="6.8" rx="1.9" />
          </g>
        )}

        {state === "writing" && (
          <>
            <path
              className={styles.aiGlyphStar}
              d="M15.8 4.4 L19.6 8.2 L9.7 18.1 L5.1 18.9 L5.9 14.3 Z"
              fill={`url(#${gradId})`}
            />
            <path
              className={styles.aiGlyphDraw}
              d="M12.2 19.4 H20"
              stroke={`url(#${gradId})`}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </>
        )}

        {(state === "retrying" || state === "working") && (
          <g className={styles.aiGlyphOrbit}>
            <circle cx="12" cy="12" r="7.8" stroke={`url(#${gradId})`} strokeWidth="1.4" opacity="0.2" />
            <path
              d="M12 4.2 A7.8 7.8 0 1 1 5.4 16.1"
              stroke={`url(#${gradId})`}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>
    </span>
  );
}

export function AiStatus({
  state,
  label,
  detail,
  startedAt,
  onStop,
  stopLabel,
}: {
  state: AiStatusState;
  label?: string;
  detail?: string;
  startedAt?: number | null;
  onStop?: () => void;
  stopLabel?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const displayLabel = label || STATE_LABELS[state] || STATE_LABELS.thinking;

  useEffect(() => {
    if (!startedAt) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const elapsedSec = startedAt ? Math.max(0, (now - startedAt) / 1000) : null;

  return (
    <div className={styles.aiStatus} data-ai-status={state} role="status" aria-live="polite">
      <AiGlyph state={state} />
      <span className={styles.aiStatusLabel}>{displayLabel}</span>
      {detail && (
        <>
          <span className={styles.aiStatusDot} aria-hidden="true">·</span>
          <span className={styles.aiStatusDetail}>{detail}</span>
        </>
      )}
      {elapsedSec !== null && (
        <span className={styles.aiStatusTimer} aria-label="耗时">
          {elapsedSec.toFixed(1)}s
        </span>
      )}
      {onStop && (
        <button type="button" className={styles.aiStatusStopBtn} onClick={onStop}>
          {stopLabel ?? "暂停"}
        </button>
      )}
    </div>
  );
}
