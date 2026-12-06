"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowUpRight, LoaderCircle, X } from "lucide-react";

/** 后台通用的按钮、表单控件、弹窗。配色沿用官网：暖白底、近黑色文字，粉色只做点缀 */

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
  previewHref,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** 这一块在官网上的位置，显示「在官网查看」 */
  previewHref?: string;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-serif text-[28px] font-medium leading-tight text-ink-900 sm:text-[32px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink-500">{description}</p>}
      </div>
      {(actions || previewHref) && (
        <div className="flex flex-wrap items-center gap-2">
          {previewHref && (
            <a className={btn.ghost} href={previewHref} rel="noreferrer" target="_blank">
              在官网查看
              <ArrowUpRight size={14} />
            </a>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

/** 保存按钮旁边的「有未保存的修改」 */
export function UnsavedHint() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-amber-700">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      有未保存的修改
    </span>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-ink-900/10 bg-white shadow-[0_1px_2px_rgba(60,42,24,0.04),-6px_14px_32px_-26px_rgba(60,42,24,0.35)] ${className}`}
    >
      {children}
    </section>
  );
}

/** 表单里的一行：标签、控件、说明或错误 */
export function Field({
  label,
  hint,
  counter,
  children,
}: {
  label: string;
  hint?: ReactNode;
  counter?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label className="text-sm font-medium text-ink-700" htmlFor={id}>
          {label}
        </label>
        {counter && <span className="text-xs tabular-nums text-ink-400">{counter}</span>}
      </div>
      {children(id)}
      {hint && <p className="mt-1.5 text-xs leading-5 text-ink-400">{hint}</p>}
    </div>
  );
}

/** 单行或多行文字输入，带字数统计 */
export function TextField({
  label,
  value,
  onChange,
  max,
  placeholder,
  hint,
  rows,
  list,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max?: number;
  placeholder?: string;
  hint?: ReactNode;
  /** 传了 rows 就是多行输入框 */
  rows?: number;
  /** 输入建议（datalist 的 id） */
  list?: string;
}) {
  const count = [...value.trim()].length;
  return (
    <Field counter={max ? `${count}/${max}` : undefined} hint={hint} label={label}>
      {(id) =>
        rows ? (
          <textarea
            className={`${inputClass} resize-y leading-6 ${max && count > max ? "border-rose-400" : ""}`}
            id={id}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={rows}
            value={value}
          />
        ) : (
          <input
            className={`${inputClass} ${max && count > max ? "border-rose-400" : ""}`}
            id={id}
            list={list}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            value={value}
          />
        )
      }
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select className={inputClass} id={id} onChange={(e) => onChange(e.target.value as T)} value={value}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <LoaderCircle aria-hidden="true" className="animate-spin" size={size} />;
}

/** 开关 */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      aria-checked={checked}
      aria-label={label}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${focus} ${
        checked ? "bg-ink-900" : "bg-sand-300"
      }`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      role="switch"
      type="button"
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`}
      />
    </button>
  );
}

/**
 * 弹窗：原生 dialog，Esc 和点遮罩都能关闭。
 * open 变成 false 时关闭；内容由调用方在关闭后再清空，避免关闭动画里闪成空白。
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // 只有按下和松开都在遮罩上才关闭：在输入框里拖选文字、松手落到遮罩上时不会误关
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
      className={`m-auto max-h-[min(92dvh,900px)] w-[calc(100%-1.5rem)] overflow-hidden rounded-2xl bg-white p-0 text-ink-900 shadow-2xl outline-none backdrop:bg-ink-900/40 ${
        wide ? "max-w-3xl" : "max-w-lg"
      }`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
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
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-900/10 bg-paper/60 px-5 py-3.5">{footer}</div>}
      </div>
    </dialog>
  );
}

/** 删除之类不可撤销操作前的确认 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "删除",
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      footer={
        <>
          <button className={btn.outline} onClick={onClose} type="button">
            取消
          </button>
          <button
            className={`${btn.primary} bg-rose-600 hover:bg-rose-700`}
            disabled={busy}
            onClick={onConfirm}
            type="button"
          >
            {busy && <Spinner />}
            {confirmLabel}
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={title}
    >
      <p className="text-sm leading-6 text-ink-700">{message}</p>
    </Modal>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <p className="font-serif text-lg text-ink-900">{title}</p>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-6 text-ink-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** 「2026-11-25 14:03」这样的本地时间 */
export function formatTime(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 新条目的 id：时间戳 + 随机数，只要在同一个板块里不重复即可 */
export function newId(prefix: string) {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${random}`;
}
