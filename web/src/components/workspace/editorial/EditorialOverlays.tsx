"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import styles from "./editorial.module.css";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export interface EditorialModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg" | "xl";
  headerExtra?: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  bodyPadding?: "default" | "none";
  children: ReactNode;
  className?: string;
}

const overlayStack: symbol[] = [];
let savedBodyOverflow: string | null = null;

export function useOverlayLifecycle(
  onClose: () => void,
  closeDisabled: boolean,
  closeOnEscape: boolean,
) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  const closeOnEscapeRef = useRef(closeOnEscape);

  useEffect(() => {
    onCloseRef.current = onClose;
    closeDisabledRef.current = closeDisabled;
    closeOnEscapeRef.current = closeOnEscape;
  }, [onClose, closeDisabled, closeOnEscape]);

  useEffect(() => {
    const overlayId = Symbol("editorial-overlay");
    const panelEl = panelRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (overlayStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    overlayStack.push(overlayId);

    const rafId = requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== overlayId) return;
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && closeOnEscapeRef.current && !closeDisabledRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key === "Tab" && panelEl) {
        const controls = Array.from(panelEl.querySelectorAll<HTMLElement>(
          "a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
        )).filter((element) => element.getClientRects().length && element.tabIndex >= 0);
        const first = controls[0];
        const last = controls.at(-1);
        const focused = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
          panelEl.focus();
        } else if (!panelEl.contains(focused) || focused === panelEl || focused === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", handleKeyDown);
      const index = overlayStack.lastIndexOf(overlayId);
      if (index !== -1) {
        overlayStack.splice(index, 1);
      }
      if (overlayStack.length === 0 && savedBodyOverflow !== null) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = null;
      }
      const activeEl = document.activeElement;
      if (
        overlayStack.length === 0 ||
        !activeEl ||
        activeEl === document.body ||
        (panelEl && panelEl.contains(activeEl))
      ) {
        previousFocus?.focus({ preventScroll: true });
      }
    };
  }, []);

  return panelRef;
}

function EditorialModalInner({
  onClose,
  title,
  subtitle,
  size = "md",
  headerExtra,
  footer,
  closeDisabled = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  bodyPadding = "default",
  children,
  className,
}: Omit<EditorialModalProps, "open">) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useOverlayLifecycle(onClose, closeDisabled, closeOnEscape);

  const sizeClass =
    size === "sm"
      ? styles.modalSm
      : size === "lg"
        ? styles.modalLg
        : size === "xl"
          ? styles.modalXl
          : styles.modalMd;

  return (
    <div
      className={styles.overlayBackdrop}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && closeOnBackdrop && !closeDisabled) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={cx(styles.modalPanel, sizeClass, className)}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.overlayHead}>
          <div className={styles.overlayHeadText}>
            <h2 id={titleId} className={styles.overlayTitle}>{title}</h2>
            {subtitle && <p id={subtitleId} className={styles.overlaySubtitle}>{subtitle}</p>}
          </div>
          <div className={styles.overlayHeadActions}>
            {headerExtra}
            <button
              type="button"
              className={styles.overlayCloseBtn}
              aria-label="关闭弹窗"
              disabled={closeDisabled}
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className={cx(styles.overlayBody, bodyPadding === "none" && styles.overlayBodyNone)}>
          {children}
        </div>

        {footer && <footer className={styles.overlayFoot}>{footer}</footer>}
      </div>
    </div>
  );
}

export function EditorialModal({ open, ...props }: EditorialModalProps) {
  if (!open) return null;
  return <EditorialModalInner {...props} />;
}

export interface EditorialDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: "right" | "left";
  width?: "sm" | "md" | "lg";
  headerExtra?: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  children: ReactNode;
  className?: string;
}

function EditorialDrawerInner({
  onClose,
  title,
  subtitle,
  side = "right",
  width = "md",
  headerExtra,
  footer,
  closeDisabled = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  children,
  className,
}: Omit<EditorialDrawerProps, "open">) {
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useOverlayLifecycle(onClose, closeDisabled, closeOnEscape);

  const widthClass =
    width === "sm"
      ? styles.drawerSm
      : width === "lg"
        ? styles.drawerLg
        : styles.drawerMd;

  return (
    <div
      className={cx(
        styles.overlayBackdrop,
        styles.drawerBackdrop,
        side === "left" && styles.drawerBackdropLeft,
      )}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && closeOnBackdrop && !closeDisabled) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={cx(
          styles.drawerPanel,
          side === "left" && styles.drawerPanelLeft,
          widthClass,
          className,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.overlayHead}>
          <div className={styles.overlayHeadText}>
            <h2 id={titleId} className={styles.overlayTitle}>{title}</h2>
            {subtitle && <p id={subtitleId} className={styles.overlaySubtitle}>{subtitle}</p>}
          </div>
          <div className={styles.overlayHeadActions}>
            {headerExtra}
            <button
              type="button"
              className={styles.overlayCloseBtn}
              aria-label="关闭抽屉"
              disabled={closeDisabled}
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className={styles.overlayBody}>{children}</div>

        {footer && <footer className={styles.overlayFoot}>{footer}</footer>}
      </div>
    </div>
  );
}

export function EditorialDrawer({ open, ...props }: EditorialDrawerProps) {
  if (!open) return null;
  return <EditorialDrawerInner {...props} />;
}
