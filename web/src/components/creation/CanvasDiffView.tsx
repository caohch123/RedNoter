"use client";

import { useMemo, useState } from "react";
import { Check, GitCompareArrows, RotateCcw, Sparkles } from "lucide-react";
import type { Note, Run } from "@/lib/api/creation";
import { diffLines, diffTags } from "./pi/note-diff";
import styles from "./workspace.module.css";

const MANUAL_DIFF_ID = "__manual__";

function candidateTitle(run: Run): string {
  const patch = run.result?.patch;
  if (patch?.title) return patch.title;
  if (run.prompt) return run.prompt.slice(0, 28);
  return "改稿候选";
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
  selectedRunId,
  onSelectRun,
  currentNote,
  savedNote,
  revision,
  dirty,
  busy,
  onApply,
  onUndo,
  onBackToEdit,
}: {
  runs: Run[];
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
  currentNote: Note;
  savedNote?: Note | null;
  revision: number;
  dirty: boolean;
  busy: boolean;
  onApply: (run: Run) => Promise<boolean> | void;
  onUndo: (run: Run) => void;
  onBackToEdit: () => void;
}) {
  const [applying, setApplying] = useState(false);

  const candidates = useMemo(
    () =>
      runs
        .filter((run) => {
          const p = run.result?.patch;
          return Boolean(p && (p.title !== undefined || p.body !== undefined || p.tags !== undefined));
        })
        .slice()
        .reverse(),
    [runs],
  );

  const hasManualDiff = Boolean(
    savedNote && (
      savedNote.title !== currentNote.title
      || savedNote.body !== currentNote.body
      || JSON.stringify(savedNote.tags) !== JSON.stringify(currentNote.tags)
    ),
  );

  const activeMode =
    selectedRunId === MANUAL_DIFF_ID
      ? (hasManualDiff ? "manual" : "run")
      : selectedRunId
        ? "run"
        : candidates.some((item) => item.appliedRevision === null && !item.undone && item.status === "succeeded")
          ? "run"
          : hasManualDiff
            ? "manual"
            : "run";

  const activeRun =
    candidates.find((item) => item.id === selectedRunId)
    ?? candidates.find((item) => item.appliedRevision === null && !item.undone && item.status === "succeeded")
    ?? candidates[0]
    ?? null;

  if (activeMode === "manual" && savedNote) {
    const manualTitleChanged = savedNote.title !== currentNote.title;
    const manualBodyLines = savedNote.body !== currentNote.body ? diffLines(savedNote.body, currentNote.body) : null;
    const manualTagDiff = JSON.stringify(savedNote.tags) !== JSON.stringify(currentNote.tags)
      ? diffTags(savedNote.tags, currentNote.tags)
      : null;

    return (
      <div className={styles.diffSheet}>
        <div className={styles.diffToolbar}>
          <div className={styles.diffMeta}>
            <span className={styles.diffBadge} data-applied="false">
              <Sparkles size={12} aria-hidden="true" />
              手动改动
            </span>
            {candidates.length > 0 && (
              <select
                aria-label="选择对比来源"
                className={styles.diffSelect}
                value={MANUAL_DIFF_ID}
                onChange={(event) => onSelectRun(event.target.value)}
              >
                <option value={MANUAL_DIFF_ID}>当前手改（对比上次保存）</option>
                {candidates.map((item, idx) => (
                  <option key={item.id} value={item.id}>
                    {idx === 0 ? "最新 · " : ""}
                    {candidateTitle(item)}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className={styles.diffActions}>
            <button type="button" className={styles.quiet} onClick={onBackToEdit}>
              返回稿纸
            </button>
          </div>
        </div>

        {manualTitleChanged && <TitleDiffSection oldTitle={savedNote.title} newTitle={currentNote.title} />}

        {manualBodyLines && (
          <section className={styles.diffBlock}>
            <header className={styles.diffBlockLabel}>
              正文对比
              <small>{Array.from(currentNote.body).length} 字</small>
            </header>
            <div className={styles.diffCodeBox}>
              {manualBodyLines.map((line, index) => (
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

        {manualTagDiff && (
          <section className={styles.diffBlock}>
            <header className={styles.diffBlockLabel}>话题标签</header>
            <div className={styles.diffTagCloud}>
              {manualTagDiff.map((item, idx) => (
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

  if (!activeRun || !activeRun.result?.patch) {
    return (
      <div className={styles.diffEmpty}>
        <GitCompareArrows size={24} aria-hidden="true" />
        <h3>暂无待审阅的改动</h3>
        <p>在左侧让写作助手修改标题、正文或标签，或保存一版后继续手改，这里会自动展示逐行对比。</p>
        <button type="button" className={styles.quiet} onClick={onBackToEdit}>
          返回稿纸编辑
        </button>
      </div>
    );
  }

  const patch = activeRun.result.patch;
  const before = activeRun.result.before ?? {
    title: currentNote.title,
    body: currentNote.body,
    tags: currentNote.tags,
  };
  const applied = activeRun.appliedRevision !== null && !activeRun.undone;
  const canUndo =
    applied
    && !activeRun.archived
    && !dirty
    && revision === activeRun.appliedRevision
    && activeRun.result.changed?.length !== 0;

  const baseBody = before.body ?? currentNote.body;
  const bodyLines = patch.body !== undefined ? diffLines(baseBody, patch.body) : null;
  const tagDiff =
    patch.tags !== undefined
      ? diffTags(before.tags ?? currentNote.tags, patch.tags)
      : null;

  return (
    <div className={styles.diffSheet}>
      <div className={styles.diffToolbar}>
        <div className={styles.diffMeta}>
          <span className={styles.diffBadge} data-applied={applied ? "true" : undefined}>
            <Sparkles size={12} aria-hidden="true" />
            {applied ? "已采纳版本" : activeRun.undone ? "已撤销" : "待审阅候选"}
          </span>
          {(candidates.length > 1 || hasManualDiff) && (
            <select
              aria-label="选择候选版本"
              className={styles.diffSelect}
              value={activeRun.id}
              onChange={(event) => onSelectRun(event.target.value)}
            >
              {hasManualDiff && <option value={MANUAL_DIFF_ID}>当前手改（对比上次保存）</option>}
              {candidates.map((item, idx) => (
                <option key={item.id} value={item.id}>
                  {idx === 0 ? "最新 · " : ""}
                  {candidateTitle(item)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className={styles.diffActions}>
          <button type="button" className={styles.quiet} onClick={onBackToEdit}>
            返回稿纸
          </button>
          {applied ? (
            canUndo && (
              <button type="button" className={styles.quiet} disabled={busy} onClick={() => onUndo(activeRun)}>
                <RotateCcw size={13} aria-hidden="true" />
                撤销这次改动
              </button>
            )
          ) : (
            <button
              type="button"
              className={styles.primary}
              disabled={busy || applying || activeRun.status !== "succeeded"}
              onClick={() => {
                if (applying) return;
                setApplying(true);
                void Promise.resolve(onApply(activeRun))
                  .then((ok) => {
                    if (ok) onBackToEdit();
                  })
                  .finally(() => setApplying(false));
              }}
            >
              <Check size={14} aria-hidden="true" />
              {applying ? "采纳中…" : "采纳到稿纸"}
            </button>
          )}
        </div>
      </div>

      {patch.title !== undefined && (
        <TitleDiffSection oldTitle={before.title ?? ""} newTitle={patch.title} />
      )}

      {bodyLines && (
        <section className={styles.diffBlock}>
          <header className={styles.diffBlockLabel}>
            正文对比
            <small>{Array.from(patch.body ?? "").length} 字</small>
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
