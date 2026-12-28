"use client";

import { useState, type FormEvent } from "react";
import { RotateCcw } from "lucide-react";
import { StarMark } from "@/components/StarMark";
import { DEFAULT_SITE_CONTENT } from "@site/defaults";
import type { LetterContent } from "@site/types";
import { LIMITS, validateSection } from "@site/validate";
import { useAdmin, useDraftGuard } from "../AdminContext";
import { btn, ConfirmDialog, PageHeader, Panel, PanelHead, SkeletonRow, Spinner, TextField, UnsavedHint } from "../ui";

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

/** 「写给你的一封信」：左边编辑，右边实时预览 */
export function LetterEditor() {
  const { content, saveSection } = useAdmin();
  const [draft, setDraft] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const form = draft ?? (content ? toForm(content.letter) : null);
  const dirty = !!draft && !!content && JSON.stringify(draft) !== JSON.stringify(toForm(content.letter));
  useDraftGuard(dirty);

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
  const paragraphCount = preview?.paragraphs.length ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <button className={btn.outline} disabled={!content} onClick={() => setResetting(true)} type="button">
            <RotateCcw size={14} />
            恢复默认
          </button>
        }
        description="首页「写给你的一封信」。用霞鹜文楷显示，像一封手写的信：保持真诚、口语化，不夸大功能。"
        title="一封信"
      />

      {!form ? (
        <Panel>
          <SkeletonRow count={4} />
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel>
            <PanelHead
              extra={
                <span className={`font-mono text-xs tabular-nums ${paragraphCount > LIMITS.paragraphs ? "text-g-err" : "text-g-secondary"}`}>
                  {paragraphCount} / {LIMITS.paragraphs} 段
                </span>
              }
              title="信件内容编辑"
            />
            <form className="space-y-4 p-5" noValidate onSubmit={save}>
              <TextField
                hint={`空一行就是新的一段，最多 ${LIMITS.paragraphs} 段，每段不超过 200 个字`}
                label="正文"
                onChange={(body) => set({ body })}
                rows={11}
                value={form.body}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="落款" max={20} onChange={(signature) => set({ signature })} value={form.signature} />
                <TextField
                  label="日期"
                  max={30}
                  onChange={(dateline) => set({ dateline })}
                  placeholder="例如：写于初冬"
                  value={form.dateline}
                />
              </div>
              {error && (
                <p className="rounded-[4px] bg-g-err-bg px-3 py-2 text-[13px] text-g-err" role="alert">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2.5 border-t border-g-divider pt-4">
                <button className={btn.primary} disabled={busy || !dirty} type="submit">
                  {busy && <Spinner />}
                  保存并同步官网
                </button>
                {dirty && (
                  <>
                    <button className={btn.outline} onClick={() => { if (window.confirm("放弃未保存的修改？")) setDraft(null); }} type="button">
                      放弃修改
                    </button>
                    <UnsavedHint />
                  </>
                )}
              </div>
            </form>
          </Panel>

          {/* 官网信纸实时预览 */}
          <div className="self-start rounded-lg border border-g-border bg-g-hover p-5">
            <p className="mb-3 text-xs font-medium text-g-secondary">官网实时预览</p>
            <div className="grain rounded-[4px] border border-g-border bg-[#fffdf8] px-7 pb-9 pt-8 sm:px-9">
              <div className="space-y-5 font-hand text-[17px] leading-[2] text-[#3d3d3a]">
                {preview?.paragraphs.length ? (
                  preview.paragraphs.map((p, i) => <p key={i}>{p}</p>)
                ) : (
                  <p className="text-[13px] text-g-muted">在左侧输入正文后，这里会实时呈现信纸效果…</p>
                )}
              </div>
              <div className="mt-8 flex items-end justify-end gap-3 text-right">
                <div>
                  <p className="font-hand text-xl text-[#141413]">{preview?.signature || "—"}</p>
                  <p className="mt-1 font-hand text-sm text-[#87867f]">{preview?.dateline}</p>
                </div>
                <StarMark className="mb-2 rotate-12 text-brand-400" size={16} />
              </div>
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
