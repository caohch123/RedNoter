"use client";

import { useState } from "react";
import type { WallPost } from "@site/types";
import { ImageField } from "../MediaField";
import { Field, TextField } from "../ui";

/** 照片墙和作品展示共用的字段：封面、标题、主题词、作者、点赞、头像 */
export function PostFields({ draft, update }: { draft: WallPost; update: (patch: Partial<WallPost>) => void }) {
  return (
    <>
      <Field hint="竖图（3:4）效果最好，上传前会自动压缩" label="封面图">
        {(id) => <ImageField id={id} onChange={(image) => update({ image })} value={draft.image} />}
      </Field>
      <TextField
        label="标题"
        max={40}
        onChange={(title) => update({ title })}
        placeholder="例如：周末去海边，拍到了最美的日落"
        value={draft.title}
      />
      <TextField
        hint="访客点开这篇时，会按这个词给出几种标题写法"
        label="主题词"
        max={12}
        onChange={(topic) => update({ topic })}
        placeholder="例如：看日落"
        value={draft.topic}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="作者昵称" max={20} onChange={(author) => update({ author })} value={draft.author} />
        <TextField
          hint="按展示的样子填写，如 1.2w、8,406"
          label="点赞数"
          max={10}
          onChange={(likes) => update({ likes })}
          value={draft.likes}
        />
      </div>
      <Field hint="可选；不传的话，官网会显示昵称的第一个字" label="作者头像">
        {(id) => <ImageField id={id} onChange={(avatar) => update({ avatar })} optional shape="avatar" value={draft.avatar} />}
      </Field>
    </>
  );
}

const splitTags = (text: string) =>
  text
    .split(/[\s,，、#]+/)
    .map((t) => t.trim())
    .filter(Boolean);

/** 标签输入 */
export function TagsField({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(() => value.join("，"));
  const tags = splitTags(text);
  return (
    <div>
      <TextField
        hint="用逗号或空格分隔，最多 8 个，每个不超过 12 个字"
        label="话题标签"
        onChange={(next) => {
          setText(next);
          onChange(splitTags(next));
        }}
        placeholder="例如：海岛旅行，日落，拍照姿势"
        value={text}
      />
      {tags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((t, i) => (
            <span
              key={`${t}-${i}`}
              className="rounded-[4px] bg-g-hover px-2 py-0.5 text-xs text-g-secondary"
            >
              #{t}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
