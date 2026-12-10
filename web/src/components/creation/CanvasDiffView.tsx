"use client";

import { useMemo, useState } from "react";
import { Check, GitCompareArrows, RotateCcw, Sparkles } from "lucide-react";
import type { Run } from "@/lib/api/creation";
import { diffLines, diffTags } from "./pi/note-diff";
import styles from "./workspace.module.css";

function candidateTitle(run: Run): string {
  const patch = run.result?.patch;
  if (patch?.title) return patch.title;
  if (run.prompt) return run.prompt.slice(0, 28);
  return "改稿候选";
}

export function CanvasDiffView({
  runs,
  selectedRunId,
  onSelectRun,
  currentNote,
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
  currentNote: { title: string; body: string; tags: string[] };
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

  const activeRun =
    candidates.find((item) => item.id === selectedRunId)
    ?? candidates.find((item) => item.appliedRevision === null && !item.undone && item.status === "succeeded")
    ?? candidates[0]
    ?? null;

  if (!activeRun || !activeRun.result?.patch) {
    return (
      <div className={styles.diffEmpty}>
        <GitCompareArrows size={24} aria-hidden="true" />
        <h3>暂无待审阅的改动</h3>
        <p>在左侧让写作助手修改标题、正文或标签后，可以直接在这里逐行审阅改动并一键采纳。</p>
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
  const applied =
    activeRun.appliedRevision !== null
    && !activeRun.undone
    && (activeRun.appliedRevision === revision
      || ((patch.title === undefined || currentNote.title === patch.title)
        && (patch.body === undefined || currentNote.body === patch.body)));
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
          {candidates.length > 1 && (
            <select
              aria-label="选择候选版本"
              className={styles.diffSelect}
              value={activeRun.id}
              onChange={(event) => onSelectRun(event.target.value)}
            >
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
        <section className={styles.diffBlock}>
          <header className={styles.diffBlockLabel}>标题改动</header>
          <div className={styles.diffTitleCompare}>
            {before.title && before.title !== patch.title && (
              <div className={styles.diffTitleOld}>{before.title}</div>
            )}
            <div className={styles.diffTitleNew}>{patch.title}</div>
          </div>
        </section>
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
