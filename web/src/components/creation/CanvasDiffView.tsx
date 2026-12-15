"use client";

"use client";

import { useMemo, useState } from "react";
import { Check, GitCompareArrows, RotateCcw, Sparkles } from "lucide-react";
import type { Note, PreviousNote, Run } from "@/lib/api/creation";
import { diffLines, diffTags } from "./pi/note-diff";
import styles from "./workspace.module.css";

function noteEqual(a: Note, b: Note): boolean {
  return a.title === b.title && a.body === b.body && JSON.stringify(a.tags) === JSON.stringify(b.tags);
}

function TitleDiffSection({ oldTitle, newTitle }: { oldTitle: string; newTitle: string }) {
  const changed = oldTitle !== newTitle;
  const label = !changed ? "未变动" : !oldTitle ? "新增" : !newTitle ? "已清空" : "已修改";

  return (
    <section className={styles.diffBlock}>
      <header className={styles.diffBlockLabel}>
        <span>标题改动</span>
        <small>{label}</small>
      </header>
      <div className={styles.diffCodeBox}>
        {changed ? (
          <>
            {oldTitle && (
              <div className={styles.diffLine} data-kind="remove">
                <span className={styles.diffSign} aria-hidden="true">−</span>
                <span className={styles.diffTitleText}>{oldTitle}</span>
              </div>
            )}
            {newTitle && (
              <div className={styles.diffLine} data-kind="add">
                <span className={styles.diffSign} aria-hidden="true">+</span>
                <span className={styles.diffTitleText}>{newTitle}</span>
              </div>
            )}
          </>
        ) : (
          <div className={styles.diffLine} data-kind="context">
            <span className={styles.diffSign} aria-hidden="true"> </span>
            <span className={styles.diffTitleText}>{newTitle || "（未填写标题）"}</span>
          </div>
        )}
      </div>
    </section>
  );
}

export function CanvasDiffView({
  runs,
  currentNote,
  savedNote,
  savedAt,
  previousNote,
  busy,
  onApply,
  onRevertText,
  onBackToEdit,
}: {
  runs: Run[];
  currentNote: Note;
  savedNote?: Note | null;
  savedAt?: string | null;
  previousNote?: PreviousNote | null;
  busy: boolean;
  onApply: (run: Run) => Promise<boolean> | void;
  onRevertText: () => Promise<boolean> | void;
  onBackToEdit: () => void;
}) {
  const [applying, setApplying] = useState(false);
  const [reverting, setReverting] = useState(false);

  const pendingRun = useMemo(() => {
    for (let i = runs.length - 1; i >= 0; i -= 1) {
      const run = runs[i];
      const p = run?.result?.patch;
      if (
        run
        && p
        && (p.title !== undefined || p.body !== undefined || p.tags !== undefined)
        && run.appliedRevision === null
        && !run.undone
        && run.status === "succeeded"
      ) {
        return run;
      }
    }
    return null;
  }, [runs]);

  if (pendingRun && pendingRun.result?.patch) {
    const patch = pendingRun.result.patch;
    const nextTitle = patch.title !== undefined ? patch.title : currentNote.title;
    const nextBody = patch.body !== undefined ? patch.body : currentNote.body;
    const nextTags = patch.tags !== undefined ? patch.tags : currentNote.tags;
    const titleChanged = patch.title !== undefined && nextTitle !== currentNote.title;
    const bodyLines = patch.body !== undefined && nextBody !== currentNote.body
      ? diffLines(currentNote.body, nextBody)
      : null;
    const tagDiff = patch.tags !== undefined && JSON.stringify(currentNote.tags) !== JSON.stringify(nextTags)
      ? diffTags(currentNote.tags, nextTags)
      : null;

    return (
      <div className={styles.diffSheet}>
        <div className={styles.diffToolbar}>
          <div className={styles.diffMeta}>
            <span className={styles.diffBadge}>
              <Sparkles size={12} aria-hidden="true" />
              待审阅候选
            </span>
          </div>
          <div className={styles.diffActions}>
            <button type="button" className={styles.quiet} onClick={onBackToEdit}>
              返回稿纸
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={busy || applying}
              onClick={() => {
                if (applying) return;
                setApplying(true);
                void Promise.resolve(onApply(pendingRun))
                  .then((ok) => {
                    if (ok) onBackToEdit();
                  })
                  .finally(() => setApplying(false));
              }}
            >
              <Check size={14} aria-hidden="true" />
              {applying ? "采纳中…" : "采纳到稿纸"}
            </button>
          </div>
        </div>

        {(titleChanged || patch.title !== undefined) && (
          <TitleDiffSection oldTitle={currentNote.title} newTitle={nextTitle} />
        )}

        {bodyLines && (
          <section className={styles.diffBlock}>
            <header className={styles.diffBlockLabel}>
              正文对比
              <small>{Array.from(nextBody).length} 字</small>
            </header>
            <div className={styles.diffCodeBox}>
              {bodyLines.map((line, index) => (
                <div key={index} className={styles.diffLine} data-kind={line.kind}>
                  <span className={styles.diffSign} aria-hidden="true">
                    {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                  </span>
                  <span className={styles.diffText}>{line.text || "\u00A0"}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {tagDiff && (
          <section className={styles.diffBlock}>
            <header className={styles.diffBlockLabel}>话题标签</header>
            <div className={styles.diffTagCloud}>
              {tagDiff.map((item, idx) => (
                <span key={`${item.tag}-${idx}`} className={styles.diffTagPill} data-kind={item.kind}>
                  {item.kind === "add" ? "+ " : item.kind === "remove" ? "− " : ""}#{item.tag}
                </span>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const unsavedTextDiff = Boolean(savedNote && !noteEqual(savedNote, currentNote));
  const prevIsNewerThanSave = Boolean(
    previousNote?.recordedAt && (!savedAt || new Date(previousNote.recordedAt).getTime() > new Date(savedAt).getTime()),
  );
  const baseline: Note | null = unsavedTextDiff && !prevIsNewerThanSave
    ? (savedNote ?? null)
    : previousNote && !noteEqual(previousNote, currentNote)
      ? previousNote
      : unsavedTextDiff
        ? (savedNote ?? null)
        : null;

  if (!baseline) {
    return (
      <div className={styles.diffEmpty}>
        <GitCompareArrows size={24} aria-hidden="true" />
        <h3>当前文字与上一版一致</h3>
        <p>编辑标题、正文或标签，或采纳助手改稿后，这里会实时同步对比最新版与上一版。</p>
        <button type="button" className={styles.quiet} onClick={onBackToEdit}>
          返回稿纸编辑
        </button>
      </div>
    );
  }

  const badgeLabel = unsavedTextDiff && !prevIsNewerThanSave ? "未保存变更" : "对比上一版";
  const titleChanged = baseline.title !== currentNote.title;
  const bodyLines = baseline.body !== currentNote.body ? diffLines(baseline.body, currentNote.body) : null;
  const tagDiff = JSON.stringify(baseline.tags) !== JSON.stringify(currentNote.tags)
    ? diffTags(baseline.tags, currentNote.tags)
    : null;

  return (
    <div className={styles.diffSheet}>
      <div className={styles.diffToolbar}>
        <div className={styles.diffMeta}>
          <span className={styles.diffBadge} data-applied={badgeLabel === "对比上一版" ? "true" : undefined}>
            <Sparkles size={12} aria-hidden="true" />
            {badgeLabel}
          </span>
        </div>
        <div className={styles.diffActions}>
          <button type="button" className={styles.quiet} onClick={onBackToEdit}>
            返回稿纸
          </button>
          <button
            type="button"
            className={styles.quiet}
            disabled={busy || reverting}
            onClick={() => {
              if (reverting) return;
              setReverting(true);
              void Promise.resolve(onRevertText()).finally(() => setReverting(false));
            }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {reverting ? "恢复中…" : "恢复上一版"}
          </button>
        </div>
      </div>

      {titleChanged && <TitleDiffSection oldTitle={baseline.title} newTitle={currentNote.title} />}

      {bodyLines && (
        <section className={styles.diffBlock}>
          <header className={styles.diffBlockLabel}>
            正文对比
            <small>{Array.from(currentNote.body).length} 字</small>
          </header>
          <div className={styles.diffCodeBox}>
            {bodyLines.map((line, index) => (
              <div key={index} className={styles.diffLine} data-kind={line.kind}>
                <span className={styles.diffSign} aria-hidden="true">
                  {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                </span>
                <span className={styles.diffText}>{line.text || "\u00A0"}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tagDiff && (
        <section className={styles.diffBlock}>
          <header className={styles.diffBlockLabel}>话题标签</header>
          <div className={styles.diffTagCloud}>
            {tagDiff.map((item, idx) => (
              <span key={`${item.tag}-${idx}`} className={styles.diffTagPill} data-kind={item.kind}>
                {item.kind === "add" ? "+ " : item.kind === "remove" ? "− " : ""}#{item.tag}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
