"use client";

import { LIMITS } from "@/lib/site/validate";
import { CollectionEditor } from "../CollectionEditor";
import { newId, TextField } from "../ui";

/** 常见问题 */
export function FaqEditor() {
  return (
    <CollectionEditor
      createItem={() => ({ id: newId("q"), question: "", answer: "" })}
      description="首页底部的问答，第一条默认展开。回答尽量简短直接，不要夸大功能。"
      headers={{ primary: "问题与回答" }}
      max={LIMITS.faqs}
      noun="问题"
      previewHref="/#faq"
      primary={(q) => (
        <>
          <p className="truncate text-[15px] font-medium text-ink-900">{q.question}</p>
          <p className="mt-1 line-clamp-1 text-xs text-ink-400">{q.answer}</p>
        </>
      )}
      renderForm={(draft, update) => (
        <>
          <TextField label="问题" max={60} onChange={(question) => update({ question })} placeholder="例如：注册需要手机号吗？" value={draft.question} />
          <TextField label="回答" max={400} onChange={(answer) => update({ answer })} rows={5} value={draft.answer} />
        </>
      )}
      section="faqs"
      title="常见问题"
    />
  );
}
