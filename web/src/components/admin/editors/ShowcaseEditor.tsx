"use client";

import { Heart } from "lucide-react";
import { LIMITS } from "@/lib/site/validate";
import { useAdmin } from "../AdminContext";
import { CollectionEditor } from "../CollectionEditor";
import { newId, SelectField, TextField } from "../ui";
import { PostFields, TagsField } from "./PostFields";

const MODES = [
  { value: "原创", label: "原创模式" },
  { value: "仿写", label: "仿写模式" },
] as const;

const RATIOS = [
  { value: "3/4", label: "竖图 3:4" },
  { value: "4/5", label: "竖图 4:5" },
  { value: "1/1", label: "方图 1:1" },
] as const;

/** 作品展示（瀑布流） */
export function ShowcaseEditor() {
  const { content } = useAdmin();
  const categories = [...new Set((content?.showcase ?? []).map((n) => n.category))];

  return (
    <>
      <datalist id="showcase-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <CollectionEditor
        createItem={() => ({
          id: newId("s"),
          image: "",
          title: "",
          topic: "",
          author: "",
          avatar: "",
          likes: "0",
          category: categories[0] ?? "",
          body: "",
          tags: [],
          mode: "原创",
          ratio: "3/4",
          sample: false,
        })}
        description="「用摘星写出来的笔记」瀑布流。官网按类目自动生成筛选按钮，点开能看到正文、标签和创作方式。"
        headers={{ primary: "标题", secondary: "类目" }}
        max={LIMITS.showcase}
        noun="作品"
        previewHref="/#showcase"
        primary={(n) => (
          <>
            <p className="truncate text-[15px] font-medium text-ink-900">{n.title}</p>
            <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink-400">
              {n.author}
              <Heart className="ml-1.5 shrink-0" size={11} />
              {n.likes}
              <span className="ml-1.5">· {n.mode}</span>
            </p>
          </>
        )}
        renderForm={(draft, update) => (
          <>
            <PostFields draft={draft} update={update} />
            <div className="grid gap-5 sm:grid-cols-3">
              <TextField
                hint="已有：旅行、穿搭等，也可以新建"
                label="类目"
                list="showcase-categories"
                max={8}
                onChange={(category) => update({ category })}
                value={draft.category}
              />
              <SelectField label="创作方式" onChange={(mode) => update({ mode })} options={MODES} value={draft.mode} />
              <SelectField label="封面比例" onChange={(ratio) => update({ ratio })} options={RATIOS} value={draft.ratio} />
            </div>
            <TextField
              label="正文"
              max={1000}
              onChange={(body) => update({ body })}
              placeholder="空一行就是新的一段"
              rows={6}
              value={draft.body}
            />
            <TagsField onChange={(tags) => update({ tags })} value={draft.tags} />
            <label className="flex items-start gap-2.5 rounded-lg bg-paper px-3 py-3 text-sm text-ink-700">
              <input
                checked={draft.sample}
                className="mt-0.5 h-4 w-4 accent-ink-900"
                onChange={(e) => update({ sample: e.target.checked })}
                type="checkbox"
              />
              <span>
                这是团队编写的示例作品
                <span className="mt-0.5 block text-xs text-ink-400">勾选后官网会注明「示例作品」。真实用户的作品要先拿到作者授权。</span>
              </span>
            </label>
          </>
        )}
        secondary={(n) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-sand-100 px-2 py-1 text-xs text-ink-700">{n.category}</span>
            {n.sample && <span className="rounded-md border border-ink-900/10 px-1.5 py-0.5 text-[11px] text-ink-400">示例</span>}
          </span>
        )}
        section="showcase"
        thumb={(n) => n.image}
        title="作品展示"
        wideForm
      />
    </>
  );
}
