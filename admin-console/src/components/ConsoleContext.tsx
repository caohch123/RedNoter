"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleExclamationPoint } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import { Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type ConsoleState = {
  user: User;
  creationAdmin: boolean;
  notify: (text: string, tone?: Toast["tone"]) => void;
  /** 接口回 401 时用：提示一句并跳回登录页，带上当前地址 */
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

/**
 * 后台的登录态：
 * - 进来先请求一次 /auth/me，没登录（含没有后台权限）就跳到后台登录页并带上回来的地址；
 * - 提示条（保存成功 / 失败）也放在这里，页面里只管调 notify。
 */
export function ConsoleProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [creationAdmin, setCreationAdmin] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const notify = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    window.setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), tone === "error" ? 5200 : 3200);
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((res) => {
        if (cancelled) return;
        // /auth/me 只把管理员算作已登录，能拿到 user 就说明有权限
        setUser(res.user);
        setCreationAdmin(res.creationAdmin === true);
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
      <div className="grid min-h-screen place-items-center bg-paper text-ink-500">
        {error ? (
          <p className="px-6 text-center text-sm">{error}</p>
        ) : (
          <span className="flex items-center gap-2 text-sm">
            <Spinner />
            正在进入后台…
          </span>
        )}
      </div>
    );
  }

  return (
    <ConsoleContext value={{ user, creationAdmin, notify, requireLogin, logout }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((toast) => (
          <p
            key={toast.id}
            className={`pointer-events-auto flex animate-fade-in items-center gap-2 rounded-xl px-4 py-2.5 text-sm shadow-float ${
              toast.tone === "error" ? "bg-rose-600 text-white" : "bg-ink-900 text-paper"
            }`}
            role={toast.tone === "error" ? "alert" : "status"}
          >
            {toast.tone === "error" ? <CircleExclamationPoint size={16} /> : <CircleCheck size={16} />}
            {toast.text}
          </p>
        ))}
      </div>
    </ConsoleContext>
  );
}
