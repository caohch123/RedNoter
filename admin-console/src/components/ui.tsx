"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { LoaderCircle, X } from "lucide-react";

/** 后台通用的按钮、表单控件、面板和弹窗。配色沿用 web：暖白底、近黑文字，粉色只做点缀 */

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900";
const base = `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${focus}`;

export const btn = {
  primary: `${base} bg-ink-900 px-4 py-2.5 text-paper shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_2px_rgba(60,42,24,0.25)] hover:bg-[#2c2b28]`,
  outline: `${base} border border-ink-900/15 bg-white px-3.5 py-2 text-ink-700 hover:border-ink-900/30 hover:bg-paper`,
  danger: `${base} border border-rose-200 bg-white px-3.5 py-2 text-rose-600 hover:border-rose-300 hover:bg-rose-50`,
  ghost: `${base} px-3 py-2 text-ink-500 hover:bg-ink-900/[0.04] hover:text-ink-900`,
};

export const inputClass =
  "w-full rounded-lg border border-ink-900/15 bg-white px-3 py-2.5 text-sm text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-ink-900/40 focus:ring-4 focus:ring-ink-900/5 disabled:bg-paper disabled:text-ink-400";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-serif text-[28px] font-medium leading-tight text-ink-900 sm:text-[32px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** 白底细边面板：列表、表单、图表都用它包一层 */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-ink-900/10 bg-white shadow-[0_1px_2px_rgba(60,42,24,0.04),-6px_14px_32px_-26px_rgba(60,42,24,0.35)] ${className}`}
    >
      {children}
    </section>
  );
}

/** 面板的小标题栏：左边标题，右边操作 */
export function PanelHead({ title, extra }: { title: string; extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/10 px-5 py-4">
      <h2 className="text-[15px] font-semibold text-ink-900">{title}</h2>
      {extra}
    </div>
  );
}

/** 表单里的一行：标签、控件、说明 */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-ink-700" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1.5 text-xs leading-5 text-ink-400">{hint}</p>}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <LoaderCircle aria-hidden="true" className="animate-spin" size={size} />;
}

/** 状态小标签：启用 / 停用 / 一般状态 */
export function Pill({ tone = "neutral", children }: { tone?: "ok" | "off" | "neutral"; children: ReactNode }) {
  const toneClass =
    tone === "ok" ? "bg-emerald-50 text-emerald-700" : tone === "off" ? "bg-rose-50 text-rose-700" : "bg-sand-100 text-ink-700";
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs ${toneClass}`}>{children}</span>;
}

/**
 * 弹窗：原生 dialog，Esc 和点遮罩都能关闭。
 * 和 web 的后台弹窗同一套行为：只有按下和松开都在遮罩上才关闭。
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="m-auto max-h-[min(92dvh,900px)] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl bg-white p-0 text-ink-900 shadow-2xl outline-none backdrop:bg-ink-900/40"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (downOnBackdrop.current && event.target === event.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
      onPointerDown={(event) => {
        downOnBackdrop.current = event.target === event.currentTarget;
      }}
    >
      <div className="flex max-h-[min(92dvh,900px)] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-ink-900/10 px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            aria-label="关闭"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-900/[0.05] hover:text-ink-900"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-900/10 bg-paper/60 px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}

/** 「2026-11-25 14:03」这样的本地时间 */
export function formatTime(iso: string | null) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 金额统一显示两位小数 */
export function money(value: number | string | null | undefined) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

/** 表格的空状态 */
export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td className="px-5 py-12 text-center text-sm text-ink-500" colSpan={colSpan}>
        {children}
      </td>
    </tr>
  );
}

/** 整块的空状态：后端还没有对应接口时，用它说明清楚，不拿本地假数据顶替 */
export function EmptyState({
  icon,
  title,
  description,
  hint,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  hint?: string;
}) {
  return (
    <div className="px-6 py-14 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sand-100 text-ink-500">{icon}</span>
      <p className="mt-4 text-base font-medium text-ink-900">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-ink-500">{description}</p>
      {hint && (
        <p className="mt-3 text-xs text-ink-400">
          对应接口：<code className="rounded bg-sand-100 px-1.5 py-0.5 text-ink-700">{hint}</code>
        </p>
      )}
    </div>
  );
}
