"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Check, ChevronDown } from "lucide-react";
import styles from "./editorial.module.css";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

interface EditorialFieldBase {
  label?: string;
  hint?: string;
  error?: string;
  requiredMark?: boolean;
  wrapperClassName?: string;
}

export interface EditorialInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size">,
    EditorialFieldBase {
  ref?: Ref<HTMLInputElement>;
  leadingIcon?: ReactNode;
  trailingAction?: ReactNode;
  inputSize?: "sm" | "md";
}

export function EditorialInput({
  ref,
  id,
  label,
  hint,
  error,
  requiredMark,
  wrapperClassName,
  leadingIcon,
  trailingAction,
  inputSize = "md",
  disabled,
  className,
  ...rest
}: EditorialInputProps) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx(styles.editorialScope, styles.field, wrapperClassName)}>
      {label && (
        <label htmlFor={controlId} className={styles.fieldLabel}>
          <span>{label}</span>
          {requiredMark && <span className={styles.fieldRequired} aria-hidden="true">*</span>}
        </label>
      )}
      <div
        className={cx(
          styles.inputShell,
          inputSize === "sm" ? styles.inputShellSm : styles.inputShellMd,
          error && styles.inputShellError,
          disabled && styles.inputShellDisabled,
        )}
      >
        {leadingIcon && <span className={styles.inputIcon}>{leadingIcon}</span>}
        <input
          ref={ref}
          id={controlId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cx(styles.inputControl, className)}
          {...rest}
        />
        {trailingAction && <span className={styles.inputTrailing}>{trailingAction}</span>}
      </div>
      {hint && <p id={hintId} className={styles.fieldHint}>{hint}</p>}
      {error && <p id={errorId} className={styles.fieldError} role="alert">{error}</p>}
    </div>
  );
}

export interface EditorialSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface EditorialSelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size">,
    EditorialFieldBase {
  ref?: Ref<HTMLSelectElement>;
  options?: EditorialSelectOption[];
  placeholder?: string;
  selectSize?: "sm" | "md";
}

export function EditorialSelect({
  ref,
  id,
  label,
  hint,
  error,
  requiredMark,
  wrapperClassName,
  options,
  placeholder,
  selectSize = "md",
  className,
  children,
  ...rest
}: EditorialSelectProps) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx(styles.editorialScope, styles.field, wrapperClassName)}>
      {label && (
        <label htmlFor={controlId} className={styles.fieldLabel}>
          <span>{label}</span>
          {requiredMark && <span className={styles.fieldRequired} aria-hidden="true">*</span>}
        </label>
      )}
      <select
        ref={ref}
        id={controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          styles.selectControl,
          selectSize === "sm" ? styles.selectSm : styles.selectMd,
          className,
        )}
        {...rest}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      {hint && <p id={hintId} className={styles.fieldHint}>{hint}</p>}
      {error && <p id={errorId} className={styles.fieldError} role="alert">{error}</p>}
    </div>
  );
}

export interface EditorialTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement>,
    EditorialFieldBase {
  ref?: Ref<HTMLTextAreaElement>;
}

export function EditorialTextarea({
  ref,
  id,
  label,
  hint,
  error,
  requiredMark,
  wrapperClassName,
  className,
  ...rest
}: EditorialTextareaProps) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cx(styles.editorialScope, styles.field, wrapperClassName)}>
      {label && (
        <label htmlFor={controlId} className={styles.fieldLabel}>
          <span>{label}</span>
          {requiredMark && <span className={styles.fieldRequired} aria-hidden="true">*</span>}
        </label>
      )}
      <textarea
        ref={ref}
        id={controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(styles.textareaControl, className)}
        {...rest}
      />
      {hint && <p id={hintId} className={styles.fieldHint}>{hint}</p>}
      {error && <p id={errorId} className={styles.fieldError} role="alert">{error}</p>}
    </div>
  );
}

export interface EditorialDropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface EditorialDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: EditorialDropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
  size?: "sm" | "md";
  variant?: "default" | "borderless";
  align?: "left" | "right";
  className?: string;
}

export function EditorialDropdown({
  value,
  onChange,
  options,
  placeholder = "请选择…",
  disabled,
  "aria-label": ariaLabel,
  size = "sm",
  variant = "default",
  align = "left",
  className,
}: EditorialDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const activeOption = options.find((opt) => opt.value === value && !opt.disabled) ?? options.find((opt) => opt.value === value);
  const displayLabel = activeOption?.label ?? placeholder;
  const selectableOptions = options.filter((opt) => !opt.disabled);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const moveSelection = (delta: number) => {
    if (selectableOptions.length === 0) return;
    const currentIndex = selectableOptions.findIndex((opt) => opt.value === value);
    const nextIndex = currentIndex < 0
      ? (delta > 0 ? 0 : selectableOptions.length - 1)
      : (currentIndex + delta + selectableOptions.length) % selectableOptions.length;
    onChange(selectableOptions[nextIndex].value);
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveSelection(1);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveSelection(-1);
      }
    }
  };

  return (
    <div ref={rootRef} className={cx(styles.editorialScope, styles.dropdownWrap, className)}>
      <button
        type="button"
        data-dropdown-trigger="true"
        data-open={open ? "true" : "false"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        className={cx(
          styles.dropdownTrigger,
          size === "sm" ? styles.dropdownSm : styles.dropdownMd,
          variant === "borderless" && styles.dropdownTriggerBorderless,
        )}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={styles.dropdownValue}>{displayLabel}</span>
        <ChevronDown size={13} className={styles.dropdownChevron} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={cx(styles.dropdownMenu, align === "right" && styles.dropdownMenuRight)}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={opt.disabled}
                className={cx(styles.dropdownOption, selected && styles.dropdownOptionActive)}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className={styles.dropdownOptionLabel}>{opt.label}</span>
                <Check
                  size={13}
                  className={styles.dropdownCheck}
                  aria-hidden="true"
                  style={{ opacity: selected ? 1 : 0 }}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
