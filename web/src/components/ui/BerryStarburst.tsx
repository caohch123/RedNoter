"use client";

import type { CSSProperties } from "react";

/**
 * 摘星 · 莓果红品牌标志
 * 使用原版手绘蜡笔 Logo 重着色的莓果红版本，静息时沉稳端正，思考与流式生成时轻柔呼吸。
 */
export function BerryStarburst({
  size = 26,
  active = false,
  className = "",
  style,
}: {
  size?: number;
  active?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      data-active={active ? "true" : undefined}
      className={className}
      style={{
        display: "inline-grid",
        placeItems: "center",
        width: size,
        height: size,
        flexShrink: 0,
        transformOrigin: "center",
        animation: active ? "berry-logo-breathe 2.4s ease-in-out infinite" : undefined,
        ...style,
      }}
    >
      <style>{`
        @keyframes berry-logo-breathe {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.08); opacity: 0.86; }
        }
        @media (prefers-reduced-motion: reduce) {
          span[data-active="true"] { animation: none !important; }
        }
      `}</style>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand-icon-berry.png"
        alt=""
        width={size}
        height={size}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          userSelect: "none",
        }}
      />
    </span>
  );
}
