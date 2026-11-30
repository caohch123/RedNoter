"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";

/**
 * 加载完成后再淡入的图片，避免照片「啪」地一下出现。
 * 用法和 next/image 一样；容器最好有底色（如 bg-sand-100），加载时不会是空白。
 * 后台上传的图片（/api/uploads/*）已经在上传前压缩过，直接加载，不再经过图片优化。
 */
export function FadeImage({ className = "", onLoad, alt, unoptimized, ...props }: ImageProps) {
  const [loaded, setLoaded] = useState(false);
  const uploaded = typeof props.src === "string" && props.src.startsWith("/api/");
  return (
    <Image
      {...props}
      alt={alt}
      unoptimized={unoptimized ?? uploaded}
      className={`transition-[opacity,transform] duration-700 ease-out ${loaded ? "opacity-100" : "opacity-0"} ${className}`}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
    />
  );
}
