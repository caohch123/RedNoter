"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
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
  name,
  value,
  defaultValue,
  disabled,
  onChange,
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
  const listboxId = `${controlId}-listbox`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() => {
    if (defaultValue !== undefined) return String(defaultValue);
    if (placeholder) return "";
    return options?.[0]?.value ?? "";
  });
  const currentValue = value !== undefined ? String(value) : uncontrolledValue;

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>();

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < 220 && rect.top > spaceBelow;
    const maxHeight = Math.max(120, Math.min(260, (openAbove ? rect.top : spaceBelow) - 12));
    setMenuStyle({
      left: rect.left,
      width: rect.width,
      maxHeight,
      ...(openAbove ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  if (!options) {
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
          name={name}
          value={value}
          defaultValue={defaultValue}
          disabled={disabled}
          onChange={onChange}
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
          {children}
        </select>
        {hint && <p id={hintId} className={styles.fieldHint}>{hint}</p>}
        {error && <p id={errorId} className={styles.fieldError} role="alert">{error}</p>}
      </div>
    );
  }

  const selectableOptions = options.filter((opt) => !opt.disabled);
  const activeOption = options.find((opt) => opt.value === currentValue);
  const displayLabel = activeOption?.label ?? placeholder ?? "";

  const commitValue = (nextValue: string) => {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onChange?.({
      target: { value: nextValue, name: name ?? "" },
      currentTarget: { value: nextValue, name: name ?? "" },
    } as ChangeEvent<HTMLSelectElement>);
  };

  const moveSelection = (delta: number) => {
    if (selectableOptions.length === 0) return;
    const currentIndex = selectableOptions.findIndex((opt) => opt.value === currentValue);
    const nextIndex = currentIndex < 0
      ? (delta > 0 ? 0 : selectableOptions.length - 1)
      : (currentIndex + delta + selectableOptions.length) % selectableOptions.length;
    commitValue(selectableOptions[nextIndex].value);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveSelection(-1);
    }
  };

  return (
    <div className={cx(styles.editorialScope, styles.field, wrapperClassName)}>
      {label && (
        <label htmlFor={controlId} className={styles.fieldLabel}>
          <span>{label}</span>
          {requiredMark && <span className={styles.fieldRequired} aria-hidden="true">*</span>}
        </label>
      )}
      {name && <input type="hidden" name={name} value={currentValue} disabled={disabled} />}
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        data-dropdown-trigger="true"
        data-open={open ? "true" : "false"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        className={cx(
          styles.dropdownTrigger,
          styles.selectTriggerFull,
          selectSize === "sm" ? styles.dropdownSm : styles.dropdownMd,
          className,
        )}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
      >
        <span className={styles.dropdownValue}>{displayLabel}</span>
        <ChevronDown size={14} className={styles.dropdownChevron} aria-hidden="true" />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          id={listboxId}
          role="listbox"
          aria-label={label}
          style={menuStyle}
          className={cx(styles.editorialScope, styles.dropdownMenu, styles.selectMenuPortal)}
        >
          {options.map((opt) => {
            const selected = opt.value === currentValue;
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
                  commitValue(opt.value);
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
        </div>,
        document.body,
      )}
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
