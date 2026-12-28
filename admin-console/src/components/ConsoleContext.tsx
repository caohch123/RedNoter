"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import { Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type ConsoleState = {
  draftRef: { current: string };
  user: User;
  notify: (text: string, tone?: Toast["tone"]) => void;
  requireLogin: () => void;
  logout: () => Promise<void>;
};

const ConsoleContext = createContext<ConsoleState | null>(null);

export function useConsole() {
  const value = useContext(ConsoleContext);
  if (!value) throw new Error("useConsole 只能在 ConsoleProvider 里用");
  return value;
}

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : "操作失败，请稍后再试");

export function useUnsavedChanges(message: string) {
  const { draftRef } = useConsole();
  useEffect(() => {
    if (!message) return;
    draftRef.current = message;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      draftRef.current = "";
      window.removeEventListener("beforeunload", warn);
    };
  }, [message, draftRef]);
}

export function ConsoleProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const draftRef = useRef("");
  const toastId = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    window.setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), tone === "error" ? 5600 : 3400);
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          router.replace(`/admin/login?next=${next}`);
        } else {
          setError(errorText(failure));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const logout = useCallback(async () => {
    if (draftRef.current && !window.confirm(draftRef.current)) return;
    await authApi.logout().catch(() => undefined);
    router.replace("/admin/login");
  }, [router]);

  const requireLogin = useCallback(() => {
    notify("登录已失效，请重新登录", "error");
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    router.replace(`/admin/login?next=${next}`);
  }, [notify, router]);

  if (!user) {
    return (
      <div className="grid min-h-screen place-items-center bg-g-bg px-4 text-g-secondary">
        {error ? (
          <p className="text-center text-[13px] text-g-err" role="alert">
            {error}
          </p>
        ) : (
          <span className="flex items-center gap-2 text-[13px]">
            <Spinner />
            正在加载…
          </span>
        )}
      </div>
    );
  }

  return (
    <ConsoleContext value={{ draftRef, user, notify, requireLogin, logout }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 left-5 z-[60] flex max-w-[calc(100vw-2.5rem)] flex-col items-start gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex animate-fade-in items-center gap-3 rounded-[4px] py-2.5 pl-4 pr-2.5 text-[13px] text-white shadow-g-snackbar ${
              toast.tone === "error" ? "bg-g-err" : "bg-g-snackbar"
            }`}
            role={toast.tone === "error" ? "alert" : "status"}
          >
            <span className="leading-5">{toast.text}</span>
            <button
              aria-label="关闭通知"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] text-white/75 transition hover:bg-white/10 hover:text-white cursor-pointer"
              onClick={() => dismissToast(toast.id)}
              type="button"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ConsoleContext>
  );
}
