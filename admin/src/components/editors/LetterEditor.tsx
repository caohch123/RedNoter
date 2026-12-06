"use client";

import { useState, type FormEvent } from "react";
import { RotateCcw } from "lucide-react";
import { StarMark } from "@/components/StarMark";
import { DEFAULT_SITE_CONTENT } from "@site/defaults";
import type { LetterContent } from "@site/types";
import { validateSection } from "@site/validate";
import { useAdmin } from "../AdminContext";
import { btn, ConfirmDialog, PageHeader, Panel, Spinner, TextField, UnsavedHint } from "../ui";

type Form = { body: string; signature: string; dateline: string };

const toForm = (l: LetterContent): Form => ({ body: l.paragraphs.join("\n\n"), signature: l.signature, dateline: l.dateline });

const toLetter = (f: Form): LetterContent => ({
  paragraphs: f.body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, "").trim())
    .filter(Boolean),
  signature: f.signature,
  dateline: f.dateline,
});

/** 「写给你的一封信」：左边改，右边实时预览 */
export function LetterEditor() {
  const { content, saveSection, siteUrl } = useAdmin();
  const [draft, setDraft] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const form = draft ?? (content ? toForm(content.letter) : null);
  const dirty = draft !== null;

  const set = (patch: Partial<Form>) => form && setDraft({ ...form, ...patch });

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!form) return;
    const check = validateSection("letter", toLetter(form));
    if (!check.ok) return setError(check.message);
    setError("");
    setBusy(true);
    if (await saveSection("letter", check.value)) setDraft(null);
    setBusy(false);
  }

  async function reset() {
    setBusy(true);
    if (await saveSection("letter", DEFAULT_SITE_CONTENT.letter, "已恢复默认内容")) {
      setDraft(null);
      setResetting(false);
    }
    setBusy(false);
  }

  const preview = form ? toLetter(form) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <button className={btn.ghost} disabled={!content} onClick={() => setResetting(true)} type="button">
            <RotateCcw size={15} />
            恢复默认
          </button>
        }
        description="首页「写给你的一封信」。用霞鹜文楷显示，像一封手写的信：保持真诚、口语化，不夸大功能。"
        previewHref={`${siteUrl}/#letter`}
        title="一封信"
      />

      {!form ? (
        <Panel className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
          <Spinner /> 正在加载…
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Panel className="p-5 sm:p-6">
            <form className="space-y-5" noValidate onSubmit={save}>
              <TextField
                hint="空一行就是新的一段，最多 8 段，每段不超过 200 个字"
                label="正文"
                onChange={(body) => set({ body })}
                rows={11}
                value={form.body}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField label="落款" max={20} onChange={(signature) => set({ signature })} value={form.signature} />
                <TextField label="日期" max={30} onChange={(dateline) => set({ dateline })} placeholder="例如：写于 2026 年冬" value={form.dateline} />
              </div>
              {error && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
                  {error}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button className={btn.primary} disabled={busy || !dirty} type="submit">
                  {busy && <Spinner />}
                  保存
                </button>
                {dirty && (
                  <>
                    <button className={btn.ghost} onClick={() => setDraft(null)} type="button">
                      放弃修改
                    </button>
                    <UnsavedHint />
                  </>
                )}
              </div>
            </form>
          </Panel>

          {/* 预览：和官网同样的字体与信纸 */}
          <div className="grain relative -rotate-[0.4deg] self-start rounded-[6px] bg-[#fffdf8] px-7 pb-10 pt-10 shadow-float ring-1 ring-ink-900/5 sm:px-10">
            <p className="mb-5 text-xs tracking-[0.2em] text-ink-400">官网预览</p>
            <div className="space-y-5 font-hand text-[17px] leading-[2] text-ink-700">
              {preview?.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
            </div>
            <div className="mt-8 flex items-end justify-end gap-3 text-right">
              <div>
                <p className="font-hand text-xl text-ink-900">{preview?.signature}</p>
                <p className="mt-1 font-hand text-sm text-ink-400">{preview?.dateline}</p>
              </div>
              <StarMark className="mb-2 rotate-12 text-brand-400" size={16} />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        busy={busy}
        confirmLabel="恢复默认"
        message="会用初始的信替换现在的内容，你改过的正文和落款都会丢失。"
        onClose={() => setResetting(false)}
        onConfirm={reset}
        open={resetting}
        title="恢复默认内容"
      />
    </div>
  );
}
