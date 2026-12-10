"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import styles from "./workspace.module.css";

const initialThree = [0.64, 1.24, 1.08];
const leftMin = 260;
const mainMin = 320;
const rightMin = 280;
const keyThree = "zhaixing.creation.columnWidths.v3";
const keyTwo = "zhaixing.creation.columnWidths2.v2";

function ColumnSplitter({
  label,
  valueNow,
  onStart,
  onMove,
  onEnd,
  onReset,
  onKeyStep,
}: {
  label: string;
  valueNow: number;
  onStart: (event: PointerEvent<HTMLDivElement>) => void;
  onMove: (clientX: number) => void;
  onEnd: () => void;
  onReset: () => void;
  onKeyStep: (delta: number) => void;
}) {
  return (
    <div
      className={styles.splitter}
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={valueNow}
      onPointerDown={onStart}
      onPointerMove={(event) => onMove(event.clientX)}
      onLostPointerCapture={onEnd}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onDoubleClick={onReset}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        onKeyStep(event.key === "ArrowLeft" ? -18 : 18);
      }}
    />
  );
}

export function ResizableColumns({
  columns,
  leftPinned = false,
  zenMode = false,
}: {
  columns: [ReactNode, ReactNode, ReactNode];
  leftPinned?: boolean;
  zenMode?: boolean;
}) {
  const [widths3, setWidths3] = useState(initialThree);
  const [widths2, setWidths2] = useState<number[] | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; widths: number[]; next: number[]; mode: 2 | 3 } | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const s3 = JSON.parse(window.localStorage.getItem(keyThree) ?? "null");
        if (Array.isArray(s3) && s3.length === 3 && s3.every((item) => typeof item === "number" && Number.isFinite(item) && item > 0)) {
          setWidths3(s3);
        }
        const s2 = JSON.parse(window.localStorage.getItem(keyTwo) ?? "null");
        if (Array.isArray(s2) && s2.length === 2 && s2.every((item) => typeof item === "number" && Number.isFinite(item) && item > 0)) {
          setWidths2(s2);
        }
      } catch {
        /* Use default column proportions when storage is unavailable. */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function measure(mode: 2 | 3) {
    const nodes = Array.from(
      grid.current?.querySelectorAll(":scope > section") ?? [],
      (node) => node.getBoundingClientRect().width,
    );
    if (mode === 2) return nodes.length === 2 ? nodes : (widths2 ?? [1.14, 1.0]);
    return nodes.length === 3 ? nodes : widths3;
  }

  function move(pair: number, measured: number[], delta: number, mode: 2 | 3) {
    const minLeft = mode === 3 && pair === 0 ? leftMin : mainMin;
    const minRight = mode === 2 ? rightMin : mainMin;
    const change = Math.max(minLeft - measured[pair], Math.min(measured[pair + 1] - minRight, delta));
    return measured.map((width, index) => (index === pair ? width + change : index === pair + 1 ? width - change : width));
  }

  function save(value: number[] | null, mode: 2 | 3) {
    if (mode === 2) {
      setWidths2(value);
      try {
        if (value) window.localStorage.setItem(keyTwo, JSON.stringify(value));
        else window.localStorage.removeItem(keyTwo);
      } catch {
        /* ignore */
      }
    } else if (value) {
      setWidths3(value);
      try {
        window.localStorage.setItem(keyThree, JSON.stringify(value));
      } catch {
        /* ignore */
      }
    }
  }

  function handleStart(event: PointerEvent<HTMLDivElement>, mode: 2 | 3) {
    if (event.button !== 0) return;
    const current = measure(mode);
    drag.current = { x: event.clientX, widths: current, next: current, mode };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function handleMove(pair: number, clientX: number) {
    if (!drag.current) return;
    drag.current.next = move(pair, drag.current.widths, clientX - drag.current.x, drag.current.mode);
    if (drag.current.mode === 2) setWidths2(drag.current.next);
    else setWidths3(drag.current.next);
  }

  function handleEnd() {
    if (drag.current) save(drag.current.next, drag.current.mode);
    drag.current = null;
  }

  function handleKeyStep(pair: number, delta: number, mode: 2 | 3) {
    save(move(pair, measure(mode), delta, mode), mode);
  }

  if (zenMode) {
    return (
      <div className={styles.grid} data-zen="true" ref={grid} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {columns[2]}
      </div>
    );
  }

  if (!leftPinned) {
    const gridTemplateColumns = widths2
      ? `minmax(${mainMin}px,${widths2[0]}fr) 1px minmax(${rightMin}px,${widths2[1]}fr)`
      : `minmax(${mainMin}px, 1fr) 1px var(--flank-width, clamp(300px, 22.5vw, 340px))`;
    const activeWidths2 = widths2 ?? [2, 1];
    return (
      <div className={styles.grid} ref={grid} style={{ gridTemplateColumns }}>
        {columns[1]}
        <ColumnSplitter
          label="调整对话和笔记画布的宽度"
          valueNow={Math.round((activeWidths2[0] / (activeWidths2[0] + activeWidths2[1])) * 100)}
          onStart={(e) => handleStart(e, 2)}
          onMove={(clientX) => handleMove(0, clientX)}
          onEnd={handleEnd}
          onReset={() => save(null, 2)}
          onKeyStep={(delta) => handleKeyStep(0, delta, 2)}
        />
        {columns[2]}
      </div>
    );
  }

  const gridTemplateColumns = `minmax(${leftMin}px,${widths3[0]}fr) 1px minmax(${mainMin}px,${widths3[1]}fr) 1px minmax(${mainMin}px,${widths3[2]}fr)`;

  return (
    <div className={styles.grid} ref={grid} style={{ gridTemplateColumns }}>
      {columns[0]}
      <ColumnSplitter
        label="调整创作设置和对话的宽度"
        valueNow={Math.round((widths3[0] / (widths3[0] + widths3[1])) * 100)}
        onStart={(e) => handleStart(e, 3)}
        onMove={(clientX) => handleMove(0, clientX)}
        onEnd={handleEnd}
        onReset={() => save(initialThree, 3)}
        onKeyStep={(delta) => handleKeyStep(0, delta, 3)}
      />
      {columns[1]}
      <ColumnSplitter
        label="调整对话和笔记画布的宽度"
        valueNow={Math.round((widths3[1] / (widths3[1] + widths3[2])) * 100)}
        onStart={(e) => handleStart(e, 3)}
        onMove={(clientX) => handleMove(1, clientX)}
        onEnd={handleEnd}
        onReset={() => save(initialThree, 3)}
        onKeyStep={(delta) => handleKeyStep(1, delta, 3)}
      />
      {columns[2]}
    </div>
  );
}
