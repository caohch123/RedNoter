"use client";

import { useId } from "react";

/**
 * 深度思考 · 双折棱镜光带矢量图标
 * 提炼自双折棱镜光带意象：左右对称相映的锐角折带，叠加光学色散双晕与细竖棱镜折射纹，
 * 在浅色纯白按钮与深色炭黑按钮下均有清晰轮廓与层次，关闭思考时自动收敛为低饱和静默态。
 */
export function ThinkingPrismIcon({
  size = 16,
  active = true,
  className = "",
}: {
  size?: number;
  active?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const leftMainId = `${uid}-prism-left-main`;
  const rightMainId = `${uid}-prism-right-main`;
  const coolDispId = `${uid}-prism-cool`;
  const warmDispId = `${uid}-prism-warm`;
  const flutePatternId = `${uid}-prism-flute`;
  const clipRibbonsId = `${uid}-prism-clip`;

  const leftRibbonPath =
    "M 10.6 8.1 C 7.6 7.4, 4.4 6.2, 3.0 6.9 C 2.1 7.4, 4.5 10.1, 6.7 12.1 C 8.0 13.3, 8.3 14.1, 6.9 16.2 C 5.8 17.8, 4.7 19.3, 3.8 20.6 C 5.5 18.6, 7.6 15.8, 8.6 13.6 C 9.2 12.3, 7.7 10.7, 5.8 9.0 C 4.5 7.9, 4.1 7.5, 5.2 7.5 C 6.8 7.5, 8.8 7.9, 10.6 8.1 Z";

  const rightRibbonPath =
    "M 18.6 3.2 L 11.8 11.1 C 14.1 13.0, 16.3 14.7, 17.5 16.0 C 16.3 16.7, 13.2 16.3, 9.3 15.2 C 13.6 17.1, 17.8 18.6, 19.6 16.6 C 20.9 15.1, 19.4 13.0, 17.1 11.5 C 15.6 10.5, 16.2 8.2, 18.6 3.2 Z";

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
      style={
        active
          ? undefined
          : {
              opacity: 0.52,
              filter: "saturate(0.12)",
            }
      }
    >
      <defs>
        <linearGradient id={leftMainId} x1="2.8" y1="6.5" x2="10.8" y2="20.6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E40AF" />
          <stop offset="28%" stopColor="#0284C7" />
          <stop offset="56%" stopColor="#E0F2FE" />
          <stop offset="80%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>

        <linearGradient id={rightMainId} x1="9.3" y1="16.8" x2="19.8" y2="3.4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="32%" stopColor="#38BDF8" />
          <stop offset="56%" stopColor="#E0F2FE" />
          <stop offset="80%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>

        <linearGradient id={coolDispId} x1="2" y1="4" x2="18" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>

        <linearGradient id={warmDispId} x1="4" y1="5" x2="21" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EA580C" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>

        <pattern id={flutePatternId} width="1.8" height="24" patternUnits="userSpaceOnUse">
          <rect x="0" y="0" width="0.85" height="24" fill="rgba(255, 255, 255, 0.42)" />
          <rect x="0.85" y="0" width="0.95" height="24" fill="rgba(15, 23, 42, 0.14)" />
        </pattern>

        <clipPath id={clipRibbonsId}>
          <path d={leftRibbonPath} />
          <path d={rightRibbonPath} />
        </clipPath>
      </defs>

      {/* 左侧冷光色散层（向 -x 轻移以呈现光学棱镜分色） */}
      <g transform="translate(-0.55 0)" opacity="0.78">
        <path d={leftRibbonPath} fill={`url(#${coolDispId})`} />
        <path d={rightRibbonPath} fill={`url(#${coolDispId})`} />
      </g>

      {/* 右侧暖光色散层（向 +x 轻移以呈现橙珊瑚折光边） */}
      <g transform="translate(0.55 0)" opacity="0.78">
        <path d={leftRibbonPath} fill={`url(#${warmDispId})`} />
        <path d={rightRibbonPath} fill={`url(#${warmDispId})`} />
      </g>

      {/* 主棱镜双折带本体 */}
      <path d={leftRibbonPath} fill={`url(#${leftMainId})`} />
      <path d={rightRibbonPath} fill={`url(#${rightMainId})`} />

      {/* 细竖棱镜长虹玻璃折射条纹（裁剪在光带轮廓内） */}
      <g clipPath={`url(#${clipRibbonsId})`} opacity="0.72">
        <rect x="0" y="0" width="24" height="24" fill={`url(#${flutePatternId})`} />
      </g>

      {/* 极细钴蓝青棱边描线，确保在纯白按钮下高光段依然轮廓分明 */}
      <path
        d={leftRibbonPath}
        stroke="#0284C7"
        strokeWidth="0.45"
        strokeLinejoin="round"
        strokeOpacity="0.6"
      />
      <path
        d={rightRibbonPath}
        stroke="#0284C7"
        strokeWidth="0.45"
        strokeLinejoin="round"
        strokeOpacity="0.6"
      />
    </svg>
  );
}
