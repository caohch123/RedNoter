"use client";

import { LIMITS } from "@site/validate";
import { useAdmin } from "../AdminContext";
import { CollectionEditor } from "../CollectionEditor";
import { newId, Pill, TextField } from "../ui";

/** 热门话题：首屏下方的两行话题带，前一半在第一行，后一半在第二行 */
export function TopicsEditor() {
  const { content } = useAdmin();
  const topics = content?.topics ?? [];
  const firstRow = Math.ceil(topics.length / 2);
  const isFirst = (id: string) => topics.findIndex((t) => t.id === id) < firstRow;

  return (
    <CollectionEditor
      createItem={() => ({ id: newId("t"), label: "" })}
      description="首屏下方反向滚动的两行话题。排在前一半的在第一行（衬线字），后一半在第二行（手写字），鼠标悬停时暂停。"
      headers={{ primary: "话题", secondary: "位置" }}
      max={LIMITS.topics}
      noun="话题"
      primary={(t) => <p className="truncate text-[14px] font-medium text-g-text">#{t.label}</p>}
      renderForm={(draft, update) => (
        <TextField label="话题" max={12} onChange={(label) => update({ label })} placeholder="例如：通勤穿搭" value={draft.label} />
      )}
      secondary={(t) => (
        <Pill tone={isFirst(t.id) ? "info" : "neutral"}>
          {isFirst(t.id) ? "第一行 · 衬线字" : "第二行 · 手写字"}
        </Pill>
      )}
      section="topics"
      title="热门话题"
    />
  );
}
