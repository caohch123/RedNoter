"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Copy, LoaderCircle, X } from "lucide-react";

/**
 * 摘星运营后台 · 企业级基础组件（Google Cloud / Workspace 风格 + W3C WCAG 2.2 AA）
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

/** 表单字段 */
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
      <label className="mb-1.5 block text-[13px] font-medium text-g-text" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1 text-xs leading-5 text-g-secondary">{hint}</p>}
    </div>
  );
}

export function Spinner({ size = 15 }: { size?: number }) {
  return <LoaderCircle aria-hidden="true" className="animate-spin" size={size} />;
}

/** 紧凑状态标签 */
export function Pill({
  tone = "neutral",
  dot = true,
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

/** 一键复制按钮 */
export function CopyButton({ text, label = "复制" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      aria-label={copied ? "已复制" : label}
      className={`inline-flex items-center gap-1 rounded-[4px] border border-g-border bg-white px-2.5 py-1 text-xs font-medium text-g-secondary transition hover:bg-g-hover hover:text-g-text cursor-pointer ${focus}`}
      onClick={() => void copy()}
      type="button"
    >
      {copied ? <Check className="text-g-ok" size={13} /> : <Copy size={13} />}
      {copied ? "已复制" : label}
    </button>
  );
}

/** 企业级弹窗 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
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
      className={`m-auto max-h-[min(92dvh,900px)] w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border border-g-border bg-white p-0 text-g-text shadow-g-dialog outline-none ${
        wide ? "max-w-2xl" : "max-w-lg"
      }`}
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
      </div>
    </dialog>
  );
}

/** W3C 可访问确认弹窗 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "确认",
  danger = true,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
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
          <button className={danger ? btn.dangerSolid : btn.primary} disabled={busy} onClick={onConfirm} type="button">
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

/** 骨架屏 */
export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y divide-g-divider">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5">
          <div className="g-shimmer h-7 w-7 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="g-shimmer h-3.5 w-1/3 rounded-[4px]" />
            <div className="g-shimmer h-3 w-1/5 rounded-[4px]" />
          </div>
          <div className="g-shimmer h-6 w-16 rounded-[4px]" />
        </div>
      ))}
    </div>
  );
}

/** 按 YYYY-MM-DD HH:mm 格式显示本地时间 */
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
      <td className="px-5 py-12 text-center text-[13px] text-g-secondary" colSpan={colSpan}>
        {children}
      </td>
    </tr>
  );
}

/** 整块的空状态 */
export function EmptyState({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <span className="mx-auto grid h-10 w-10 place-items-center text-g-muted">{icon}</span>
      <p className="mt-2 text-base font-semibold text-g-text">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] leading-5 text-g-secondary">{description}</p>
    </div>
  );
}
