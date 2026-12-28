"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { creation, type Data } from "@/lib/api/creation";
import { NoteMediaStage } from "@/components/workspace/editorial/NoteMediaStage";
import styles from "./workspace.module.css";

export function FinalPreview({ data, kind }: { data: Data; kind: Data["publishKind"] }) {
  const [index, setIndex] = useState(0);
  const zoom = useRef<HTMLDialogElement>(null);
  const video = data.videoId && (kind === "video" || !data.imageIds.length) ? creation.media(data.videoId) : null;
  const cover = data.coverId ? creation.media(data.coverId) : undefined;
  const images = video ? [] : [...new Set([...(cover ? [cover] : []), ...data.imageIds.map(creation.media)])];
  const active = Math.min(index, Math.max(0, images.length - 1));
  const hasMedia = !!video || images.length > 0;

  return (
    <div
      className={styles.finalPreview}
      data-media={hasMedia || undefined}
      onKeyDown={(event) => {
        if (images.length < 2 || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        setIndex((active + (event.key === "ArrowLeft" ? -1 : 1) + images.length) % images.length);
      }}
    >
      {hasMedia && (
        <NoteMediaStage
          media={images}
          activeIndex={active}
          onSelect={setIndex}
          videoUrl={video}
          poster={cover}
          onZoom={() => zoom.current?.showModal()}
        />
      )}
      <article className={styles.finalCopy} tabIndex={0} aria-label="定稿文案">
        <h3>{data.title.trim() || "未命名笔记"}</h3>
        <p>{data.body.trim() || "暂未填写正文"}</p>
        {data.tags.length > 0 && (
          <div className={styles.xhsTags}>
            {data.tags.map((tag, i) => <span key={`${tag}-${i}`}>#{tag}</span>)}
          </div>
        )}
      </article>
      {images.length > 0 && (
        <dialog
          ref={zoom}
          className={styles.finalZoom}
          aria-label="预览大图"
          onCancel={(event) => event.stopPropagation()}
          onClick={() => zoom.current?.close()}
        >
          <button type="button" aria-label="关闭大图预览"><X size={20} /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={images[active]} alt={`定稿大图 ${active + 1}`} />
        </dialog>
      )}
    </div>
  );
}
