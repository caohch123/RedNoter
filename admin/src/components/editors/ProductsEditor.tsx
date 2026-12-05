"use client";

import { LIMITS } from "@site/validate";
import { CollectionEditor } from "../CollectionEditor";
import { ImageField } from "../MediaField";
import { Field, newId, TextField } from "../ui";

/**
 * 产品展示：官网「工作台一览」里的产品截图，让访客直观看到工作台长什么样。
 * 一张截图对应一个模块（AI 创作、话题追踪……），官网按顺序生成切换按钮；没有截图时官网不显示这一块。
 */
export function ProductsEditor() {
  return (
    <CollectionEditor
      createItem={() => ({ id: newId("p"), title: "", description: "", image: "" })}
      description="官网「工作台一览」里的产品截图，展示工作台本身长什么样。每张截图配一个标题（官网上的切换按钮）和一两句介绍；还没有截图时，官网不显示这一块。"
      headers={{ primary: "标题与介绍" }}
      max={LIMITS.products}
      noun="截图"
      previewHref="/#workbench"
      primary={(p) => (
        <>
          <p className="truncate text-[15px] font-medium text-ink-900">{p.title}</p>
          <p className="mt-1 line-clamp-1 text-xs text-ink-400">{p.description}</p>
        </>
      )}
      renderForm={(draft, update) => (
        <>
          <Field hint="建议 16:10 的横向截图，宽 1600 像素以上；上传前会自动压缩到最长边 2400 像素" label="截图">
            {(id) => (
              <ImageField id={id} maxEdge={2400} onChange={(image) => update({ image })} shape="screen" value={draft.image} />
            )}
          </Field>
          <TextField
            hint="显示在官网的切换按钮上，建议用模块名"
            label="标题"
            max={12}
            onChange={(title) => update({ title })}
            placeholder="例如：AI 创作"
            value={draft.title}
          />
          <TextField
            label="介绍"
            max={120}
            onChange={(description) => update({ description })}
            placeholder="一两句话说明这个界面能做什么，例如：左边和 AI 聊想法，右边的笔记画布实时出稿。"
            rows={3}
            value={draft.description}
          />
        </>
      )}
      section="products"
      thumb={(p) => p.image}
      thumbShape="landscape"
      title="产品展示"
      wideForm
    />
  );
}
