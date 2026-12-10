"use client";

import { FadeImage as Image } from "./FadeImage";

/** 圆形头像；没有头像图时显示昵称的第一个字 */
export function Avatar({ src, name, size }: { src: string; name: string; size: number }) {
  return (
    <span
      // 有头像图时不加底色，和原来的样子一致；没有图才显示粉色底和首字
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full font-medium ${src ? "" : "bg-brand-50 text-brand-600"}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.46)) }}
    >
      {src ? <Image alt="" className="object-cover" fill sizes={`${size * 2}px`} src={src} /> : [...name.trim()][0] ?? "?"}
    </span>
  );
}
