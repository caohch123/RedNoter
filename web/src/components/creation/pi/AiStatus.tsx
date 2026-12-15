"use client";

import { useEffect, useState } from "react";
import { Cpu, FileSearch, Globe, Image as ImageIcon, PenLine, RefreshCw, Sparkles } from "lucide-react";
import styles from "./pi.module.css";

export type AiStatusState =
  | "thinking"
  | "researching"
  | "analyzing"
  | "rendering"
  | "writing"
  | "retrying"
  | "working";

const STATE_META: Record<AiStatusState, { defaultLabel: string; Icon: typeof Sparkles }> = {
  thinking: { defaultLabel: "正在思考", Icon: Sparkles },
  researching: { defaultLabel: "联网检索资料", Icon: Globe },
  analyzing: { defaultLabel: "梳理上下文", Icon: FileSearch },
  rendering: { defaultLabel: "生成配图卡片", Icon: ImageIcon },
  writing: { defaultLabel: "起草修改稿", Icon: PenLine },
  retrying: { defaultLabel: "高峰自动重试", Icon: RefreshCw },
  working: { defaultLabel: "处理请求中", Icon: Cpu },
};

export function AiStatus({
  state,
  label,
  detail,
  startedAt,
}: {
  state: AiStatusState;
  label?: string;
  detail?: string;
  startedAt?: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  const { defaultLabel, Icon } = STATE_META[state] ?? STATE_META.thinking;
  const displayLabel = label || defaultLabel;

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
      <span className={styles.aiStatusIconWrap} aria-hidden="true">
        <span className={styles.aiStatusHalo} />
        <Icon size={13} className={styles.aiStatusIcon} />
      </span>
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
    </div>
  );
}
