/* eslint-disable @next/next/no-img-element -- 后台的图片来自本项目上传或官网转发，用普通 img 最直接 */
"use client";

import { useState } from "react";

/**
 * 加载完成后再淡入的图片，铺满父元素（父元素需要 relative 和底色）。
 * 后台不经过 next/image：上传的图片已经压缩过，示例图从官网转发，都可以直接加载。
 */
export function Img({ src, alt = "", className = "" }: { src: string; alt?: string; className?: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      alt={alt}
      className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"} ${className}`}
      decoding="async"
      loading="lazy"
      onLoad={() => setLoaded(true)}
      src={src}
    />
  );
}
