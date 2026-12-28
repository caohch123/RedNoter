"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { LoaderCircle, X } from "lucide-react";

/**
 * 摘星内容后台 · 企业级基础组件（Google Cloud / Workspace 风格 + W3C WCAG 2.2 AA）
 */

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary";
const base = `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none ${focus}`;

export const btn = {
  primary: `${base} h-9 bg-g-primary px-4 text-white hover:bg-g-primary-hover`,
  tonal: `${base} h-9 bg-g-primary-soft px-3.5 text-g-primary-text hover:bg-[#d2e3fc]`,
  outline: `${base} h-9 border border-g-border bg-white px-3.5 text-g-text hover:bg-g-hover`,
  danger: `${base} h-9 border border-g-border bg-white px-3.5 text-g-err hover:border-g-err/40 hover:bg-g-err-bg`,
  dangerSolid: `${base} h-9 bg-g-err px-4 text-white hover:bg-[#a50e0e]`,
  ghost: `${base} h-8 px-2.5 text-g-secondary hover:bg-g-hover hover:text-g-text`,
};

export const inputClass =
  "w-full rounded-[4px] border border-g-border bg-white px-3 py-2 text-[13px] text-g-text outline-none transition placeholder:text-g-muted hover:border-[#bdc1c6] focus:border-g-primary focus:ring-2 focus:ring-g-primary/15 aria-[invalid=true]:border-g-err aria-[invalid=true]:focus:ring-g-err/15 disabled:bg-g-bg disabled:text-g-muted";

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
    <div className="flex flex-col gap-3 border-b border-g-divider pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-g-text">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm leading-6 text-g-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** 保存按钮旁边的「有未保存的修改」 */
export function UnsavedHint() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-g-warn">
      <span className="h-1.5 w-1.5 rounded-full bg-g-warn-dot" />
      有未保存的修改
    </span>
  );
}

/** 企业级白底细框面板 */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`overflow-hidden rounded-lg border border-g-border bg-white ${className}`}>{children}</section>;
}

/** 面板标题栏 */
export function PanelHead({
  title,
  subtitle,
  extra,
}: {
  title: string;
  subtitle?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-g-divider bg-white px-5 py-3.5">
      <div>
        <h2 className="text-base font-semibold text-g-text">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-g-secondary">{subtitle}</p>}
      </div>
      {extra}
    </div>
  );
}

/** 紧凑状态标签 */
export function Pill({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: "ok" | "off" | "warn" | "info" | "neutral";
  dot?: boolean;
  children: ReactNode;
}) {
  const toneClass =
    tone === "ok"
      ? "bg-g-ok-bg text-g-ok"
      : tone === "off"
        ? "bg-g-err-bg text-g-err"
        : tone === "warn"
          ? "bg-g-warn-bg text-g-warn"
          : tone === "info"
            ? "bg-g-primary-soft text-g-primary-text"
            : "bg-g-hover text-g-secondary";
  const dotColor =
    tone === "ok"
      ? "bg-g-ok-dot"
      : tone === "off"
        ? "bg-g-err-dot"
        : tone === "warn"
          ? "bg-g-warn-dot"
          : tone === "info"
            ? "bg-g-primary"
            : "bg-g-muted";
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] px-2 py-0.5 text-xs font-medium ${toneClass}`}>
      {dot && <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />}
      {children}
    </span>
  );
}

/** 企业级紧凑分段控制器 (WAI-ARIA radiogroup) */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      aria-label={label}
      className="inline-flex flex-wrap items-center rounded-[4px] border border-g-border bg-g-hover p-0.5"
      role="radiogroup"
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            aria-checked={selected}
            className={`inline-flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${focus} ${
              selected ? "bg-white text-g-text shadow-xs" : "text-g-secondary hover:text-g-text"
            }`}
            onClick={() => onChange(opt.value)}
            role="radio"
            type="button"
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** 表单字段 */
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
        <label className="text-[13px] font-medium text-g-text" htmlFor={id}>
          {label}
        </label>
        {counter && <span className="font-mono text-xs tabular-nums text-g-muted">{counter}</span>}
      </div>
      {children(id)}
      {hint && <p className="mt-1 text-xs leading-5 text-g-secondary">{hint}</p>}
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
  rows?: number;
  list?: string;
}) {
  const count = [...value.trim()].length;
  const overLimit = Boolean(max && count > max);
  return (
    <Field counter={max ? `${count}/${max}` : undefined} hint={hint} label={label}>
      {(id) =>
        rows ? (
          <textarea
            aria-invalid={overLimit || undefined}
            className={`${inputClass} resize-y leading-5`}
            id={id}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={rows}
            value={value}
          />
        ) : (
          <input
            aria-invalid={overLimit || undefined}
            className={inputClass}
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

export function Spinner({ size = 15 }: { size?: number }) {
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
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-45 ${focus} ${
        checked ? "bg-g-primary" : "bg-[#bdc1c6]"
      }`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      role="switch"
      type="button"
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

/** 企业级弹窗：原生 dialog，rounded-lg，Esc 和点遮罩关闭 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  backLabel,
  wide = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  backLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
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
      aria-labelledby={titleId}
      className={backLabel ? "fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-white p-0 text-g-text" : `m-auto max-h-[min(92dvh,900px)] w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border border-g-border bg-white p-0 text-g-text shadow-g-dialog outline-none ${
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
      {backLabel ? <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-g-divider px-5 py-4 sm:px-10">
          <button className={btn.ghost} aria-label="关闭" type="button" onClick={onClose}>← {backLabel}</button>
          <h2 id={titleId} className="text-xl font-semibold">{title}</h2>
          <div className="ml-auto flex flex-wrap justify-end gap-2">{footer}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      </div> : <div className="flex max-h-[min(92dvh,900px)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-g-divider px-6 py-4">
          <div>
            <h2 className="text-[16px] font-medium text-g-text" id={titleId}>
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-g-secondary">{subtitle}</p>}
          </div>
          <button
            aria-label="关闭"
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-[4px] text-g-secondary transition hover:bg-g-hover hover:text-g-text cursor-pointer ${focus}`}
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-g-divider bg-g-bg px-6 py-3">
            {footer}
          </div>
        )}
      </div>}
    </dialog>
  );
}

/** 确认弹窗 */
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
          <button className={btn.dangerSolid} disabled={busy} onClick={onConfirm} type="button">
            {busy && <Spinner />}
            {confirmLabel}
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={title}
    >
      <p className="text-[13px] leading-6 text-g-secondary">{message}</p>
    </Modal>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon && <span className="mb-3 text-g-muted">{icon}</span>}
      <p className="text-base font-semibold text-g-text">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] leading-5 text-g-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** 骨架屏行 */
export function SkeletonRow({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y divide-g-divider">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5">
          <div className="g-shimmer h-5 w-8 shrink-0 rounded-[4px]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="g-shimmer h-3.5 w-2/5 rounded-[4px]" />
            <div className="g-shimmer h-3 w-1/4 rounded-[4px]" />
          </div>
          <div className="g-shimmer h-7 w-16 rounded-[4px]" />
        </div>
      ))}
    </div>
  );
}

/** 按 YYYY-MM-DD HH:mm 格式显示本地时间 */
export function formatTime(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 新条目的 id */
export function newId(prefix: string) {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${random}`;
}
