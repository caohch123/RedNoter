"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { GripVertical } from "lucide-react";

type Drag = { id: string; pointerId: number; original: string };

/**
 * 可拖动排序的列表：按住左侧手柄上下拖动，松手后保存；手柄获得焦点时也能用 ↑ ↓ 键移动。
 */
export function SortableRows<T extends { id: string }>({
  items,
  onReorder,
  renderRow,
  disabled,
}: {
  items: T[];
  onReorder: (next: T[]) => void;
  renderRow: (item: T, handle: ReactNode, index: number) => ReactNode;
  disabled?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const order = useRef<T[] | null>(null);
  const [preview, setPreview] = useState<T[] | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const shown = preview ?? items;
  const key = (list: T[]) => list.map((x) => x.id).join(",");

  function start(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id, pointerId: e.pointerId, original: key(items) };
    order.current = items;
    setDraggingId(id);
    setPreview(items);
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== e.pointerId || !listRef.current) return;
    if (e.clientY < 90) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);

    const rows = [...listRef.current.querySelectorAll<HTMLElement>("[data-row-id]")];
    let target = rows.length - 1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        target = i;
        break;
      }
    }
    const base = order.current ?? items;
    const from = base.findIndex((x) => x.id === current.id);
    if (from === -1 || from === target) return;
    const next = [...base];
    const [moved] = next.splice(from, 1);
    next.splice(target, 0, moved);
    order.current = next;
    setPreview(next);
  }

  function end(e: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== e.pointerId) return;
    drag.current = null;
    const result = order.current;
    order.current = null;
    setDraggingId(null);
    setPreview(null);
    if (e.type === "pointerup" && result && key(result) !== current.original) onReorder(result);
  }

  function keyMove(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (disabled || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const target = e.key === "ArrowUp" ? index - 1 : index + 1;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    onReorder(next);
  }

  return (
    <div ref={listRef} className={draggingId ? "select-none" : undefined}>
      {shown.map((item, index) => (
        <div
          key={item.id}
          className={`relative transition-colors [&+&]:border-t [&+&]:border-g-divider ${
            draggingId === item.id
              ? "z-10 bg-white shadow-g-dialog ring-1 ring-g-primary/40"
              : draggingId
                ? ""
                : "hover:bg-g-bg"
          }`}
          data-row-id={item.id}
        >
          {renderRow(
            item,
            <div className="flex w-12 shrink-0 items-center justify-center gap-0.5">
              <button
                aria-disabled={disabled || undefined}
                aria-label={`拖动调整第 ${index + 1} 条的顺序，也可以用上下方向键`}
                className={`grid h-7 w-6 shrink-0 touch-none place-items-center rounded-[4px] text-g-muted transition hover:bg-g-hover hover:text-g-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary aria-disabled:cursor-progress aria-disabled:opacity-40 ${
                  draggingId === item.id ? "cursor-grabbing text-g-primary" : "cursor-grab"
                }`}
                onKeyDown={(e) => keyMove(e, index)}
                onLostPointerCapture={end}
                onPointerCancel={end}
                onPointerDown={(e) => start(e, item.id)}
                onPointerMove={move}
                onPointerUp={end}
                type="button"
              >
                <GripVertical size={15} />
              </button>
              <span className="font-mono text-[11px] tabular-nums text-g-muted">
                {String(index + 1).padStart(2, "0")}
              </span>
            </div>,
            index,
          )}
        </div>
      ))}
    </div>
  );
}
