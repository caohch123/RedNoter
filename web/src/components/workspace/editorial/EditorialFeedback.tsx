"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import styles from "./editorial.module.css";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export type EditorialFeedbackTone = "info" | "success" | "warning" | "danger";

function ToneIcon({ tone }: { tone: EditorialFeedbackTone }) {
  if (tone === "success") return <CheckCircle2 size={16} aria-hidden="true" />;
  if (tone === "warning") return <AlertTriangle size={16} aria-hidden="true" />;
  if (tone === "danger") return <AlertCircle size={16} aria-hidden="true" />;
  return <Info size={16} aria-hidden="true" />;
}

export interface EditorialAlertProps {
  tone?: EditorialFeedbackTone;
  title?: string;
  message: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

export function EditorialAlert({
  tone = "info",
  title,
  message,
  action,
  onDismiss,
  className,
}: EditorialAlertProps) {
  const toneClass =
    tone === "success"
      ? styles.alertSuccess
      : tone === "warning"
        ? styles.alertWarning
        : tone === "danger"
          ? styles.alertDanger
          : styles.alertInfo;

  return (
    <div
      className={cx(styles.editorialScope, styles.alert, toneClass, className)}
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
    >
      <div className={styles.alertLead}>
        <span className={styles.alertIcon}>
          <ToneIcon tone={tone} />
        </span>
        <div className={styles.alertContent}>
          {title && <strong className={styles.alertTitle}>{title}</strong>}
          <div className={styles.alertMessage}>{message}</div>
        </div>
      </div>
      {(action || onDismiss) && (
        <div className={styles.alertSide}>
          {action}
          {onDismiss && (
            <button
              type="button"
              className={styles.alertDismiss}
              aria-label="关闭提示"
              onClick={onDismiss}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export interface EditorialToastItem {
  id: string;
  tone: EditorialFeedbackTone;
  title?: string;
  message: string;
  action?: ReactNode;
  durationMs?: number;
}

export interface EditorialToastProps {
  items: EditorialToastItem[];
  onDismiss: (id: string) => void;
}

export function EditorialToastViewport({ items, onDismiss }: EditorialToastProps) {
  if (!items.length) return null;
  return (
    <div className={styles.toastViewport} role="region" aria-label="系统消息通知">
      {items.map((item) => {
        const toneClass =
          item.tone === "success"
            ? styles.toastItemSuccess
            : item.tone === "warning"
              ? styles.toastItemWarning
              : item.tone === "danger"
                ? styles.toastItemDanger
                : undefined;

        return (
          <div
            key={item.id}
            className={cx(styles.toastItem, toneClass)}
            role={item.tone === "danger" ? "alert" : "status"}
          >
            <div className={styles.alertLead}>
              <span className={styles.alertIcon}>
                <ToneIcon tone={item.tone} />
              </span>
              <div className={styles.alertContent}>
                {item.title && <strong className={styles.alertTitle}>{item.title}</strong>}
                <div className={styles.alertMessage}>{item.message}</div>
              </div>
            </div>
            <div className={styles.alertSide}>
              {item.action}
              <button
                type="button"
                className={styles.alertDismiss}
                aria-label="关闭通知"
                onClick={() => onDismiss(item.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface PushEditorialToastInput {
  tone?: EditorialFeedbackTone;
  title?: string;
  message: string;
  action?: ReactNode;
  durationMs?: number;
}

export function useEditorialToast() {
  const [toasts, setToasts] = useState<EditorialToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ tone = "info", title, message, action, durationMs = 3600 }: PushEditorialToastInput) => {
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      setToasts((prev) => [...prev, { id, tone, title, message, action, durationMs }].slice(-4));

      if (durationMs > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [],
  );

  const clearToasts = useCallback(() => {
    for (const timer of timersRef.current.values()) {
      clearTimeout(timer);
    }
    timersRef.current.clear();
    setToasts([]);
  }, []);

  return { toasts, pushToast, dismissToast, clearToasts };
}
