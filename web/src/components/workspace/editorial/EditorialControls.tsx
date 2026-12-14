"use client";

import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Loader2, X } from "lucide-react";
import styles from "./editorial.module.css";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export type EditorialButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type EditorialButtonSize = "sm" | "md" | "lg";

export interface EditorialButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: EditorialButtonVariant;
  size?: EditorialButtonSize;
  loading?: boolean;
  iconOnly?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export function EditorialButton({
  ref,
  variant = "secondary",
  size = "md",
  loading = false,
  iconOnly = false,
  leftIcon,
  rightIcon,
  type = "button",
  disabled,
  className,
  children,
  ...rest
}: EditorialButtonProps) {
  const variantClass =
    variant === "primary"
      ? styles.btnPrimary
      : variant === "danger"
        ? styles.btnDanger
        : variant === "ghost"
          ? styles.btnGhost
          : styles.btnSecondary;

  const sizeClass =
    size === "sm" ? styles.btnSm : size === "lg" ? styles.btnLg : styles.btnMd;

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      data-primary-cta={variant === "primary" || undefined}
      className={cx(
        styles.editorialScope,
        styles.btn,
        variantClass,
        sizeClass,
        iconOnly && styles.btnIconOnly,
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={14} className={styles.btnSpinner} aria-hidden="true" /> : leftIcon}
      {children}
      {rightIcon}
    </button>
  );
}

export interface EditorialTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface EditorialTabsProps<T extends string = string> {
  items: EditorialTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

export function EditorialTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
  className,
}: EditorialTabsProps<T>) {
  return (
    <div
      className={cx(styles.editorialScope, styles.tabs, size === "sm" && styles.tabsSm, className)}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        const directions: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
        const direction = directions[event.key];
        if (!direction && event.key !== "Home" && event.key !== "End") return;
        const enabled = items.filter((item) => !item.disabled);
        if (!enabled.length) return;
        const active = Math.max(0, enabled.findIndex((item) => item.id === value));
        const next = event.key === "Home" ? 0 : event.key === "End" ? enabled.length - 1 : (active + direction + enabled.length) % enabled.length;
        event.preventDefault();
        onChange(enabled[next].id);
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')[next]?.focus();
      }}
    >
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            className={styles.tabBtn}
            onClick={() => onChange(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === "number" && <span className={styles.tabCount}>{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export interface EditorialFilterChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  ref?: Ref<HTMLButtonElement>;
  active?: boolean;
  count?: number;
  icon?: ReactNode;
}

export function EditorialFilterChip({
  ref,
  active = false,
  count,
  icon,
  className,
  children,
  ...rest
}: EditorialFilterChipProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      className={cx(styles.editorialScope, styles.chip, className)}
      {...rest}
    >
      {icon}
      <span>{children}</span>
      {typeof count === "number" && <span className={styles.chipCount}>{count}</span>}
    </button>
  );
}

/** 只格式化展示文字。筛选和复制仍使用原标签。 */
export function ContentTag({ label, onClick }: { label: string; onClick?: () => void }) {
  const text = label.trim().replace(/^[#＃\s]+/, "");
  if (!text) return null;
  return onClick ? (
    <button type="button" className={styles.hashtag} onClick={onClick}>#{text}</button>
  ) : (
    <span className={styles.hashtag}>#{text}</span>
  );
}

export interface EditorialTagProps {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}

export function EditorialTag({
  label,
  icon,
  onClick,
  onRemove,
  removeLabel,
  className,
}: EditorialTagProps) {
  return (
    <span className={cx(styles.editorialScope, styles.tag, className)}>
      {onClick ? (
        <button type="button" className={styles.tagBtn} onClick={onClick}>
          {icon}
          <span>{label}</span>
        </button>
      ) : (
        <>
          {icon}
          <span>{label}</span>
        </>
      )}
      {onRemove && (
        <button
          type="button"
          className={styles.tagRemoveBtn}
          aria-label={removeLabel ?? `移除 ${label}`}
          onClick={onRemove}
        >
          <X size={11} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
