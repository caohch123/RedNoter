"use client";

import { LIMITS } from "@/lib/site/validate";
import { useAdmin } from "../AdminContext";
import { CollectionEditor } from "../CollectionEditor";
import { newId, TextField } from "../ui";

/** 热门话题：首屏下方的两行话题带，前一半在第一行，后一半在第二行 */
export function TopicsEditor() {
  const { content } = useAdmin();
  const topics = content?.topics ?? [];
  const firstRow = Math.ceil(topics.length / 2);
  const rowOf = (id: string) => (topics.findIndex((t) => t.id === id) < firstRow ? "第一行 · 衬线字" : "第二行 · 手写字");

  return (
    <CollectionEditor
      createItem={() => ({ id: newId("t"), label: "" })}
      description="首屏下方反向滚动的两行话题。排在前一半的在第一行（衬线字），后一半在第二行（手写字），鼠标悬停时暂停。"
      headers={{ primary: "话题", secondary: "位置" }}
      max={LIMITS.topics}
      noun="话题"
      previewHref="/"
      primary={(t) => <p className="truncate font-serif text-[17px] text-ink-900">{t.label}</p>}
      renderForm={(draft, update) => (
        <TextField label="话题" max={12} onChange={(label) => update({ label })} placeholder="例如：通勤穿搭" value={draft.label} />
      )}
      secondary={(t) => <span className="text-xs text-ink-500">{rowOf(t.id)}</span>}
      section="topics"
      title="热门话题"
    />
  );
}
