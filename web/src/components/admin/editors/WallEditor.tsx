"use client";

import { Heart } from "lucide-react";
import { LIMITS } from "@/lib/site/validate";
import { CollectionEditor } from "../CollectionEditor";
import { newId } from "../ui";
import { PostFields } from "./PostFields";

/** 首屏照片墙（轮播图） */
export function WallEditor() {
  return (
    <CollectionEditor
      createItem={() => ({ id: newId("w"), image: "", title: "", topic: "", author: "", avatar: "", likes: "0" })}
      description="官网第一屏缓缓滚动的照片墙，相当于轮播图。访客点任意一张会弹出「摘下这颗星」。建议保留 14 张以上，少于这个数会重复排满。"
      headers={{ primary: "标题", secondary: "主题词" }}
      max={LIMITS.wall}
      noun="照片"
      previewHref="/"
      primary={(p) => (
        <>
          <p className="truncate text-[15px] font-medium text-ink-900">{p.title}</p>
          <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink-400">
            {p.author}
            <Heart className="ml-1.5 shrink-0" size={11} />
            {p.likes}
          </p>
        </>
      )}
      renderForm={(draft, update) => <PostFields draft={draft} update={update} />}
      secondary={(p) => (
        <span className="inline-block max-w-full truncate rounded-md bg-sand-100 px-2 py-1 text-xs text-ink-700">{p.topic}</span>
      )}
      section="wall"
      thumb={(p) => p.image}
      title="首屏照片墙"
    />
  );
}
