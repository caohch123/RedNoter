"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleExclamationPoint, ShieldCheck } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import { StarMark } from "./Logo";
import { btn, Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type ConsoleState = {
  user: User;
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
 * - 进来先请求一次 /auth/me，没登录跳到后台登录页并带上回来的地址；
 * - 不是管理员就显示「没有权限」，和 web 后台的处理一致；
 * - 提示条（保存成功 / 失败）也放在这里，页面里只管调 notify。
 */
export function ConsoleProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [forbidden, setForbidden] = useState<User | null>(null);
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
        if (res.user.role === "admin") setUser(res.user);
        else setForbidden(res.user);
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        if (failure instanceof ApiError && failure.status === 401) {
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

  if (forbidden) return <Forbidden user={forbidden} onLogout={logout} />;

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
    <ConsoleContext value={{ user, notify, requireLogin, logout }}>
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

/** 普通用户进了后台 */
function Forbidden({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center bg-paper px-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sand-100 text-ink-700">
          <ShieldCheck size={22} />
        </span>
        <h1 className="mt-5 font-serif text-2xl text-ink-900">这个账号没有后台权限</h1>
        <p className="mt-2 text-sm leading-6 text-ink-500">
          你当前登录的是「{user.username}」。运营后台只对管理员开放，可以换一个管理员账号登录。
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button className={btn.primary} onClick={onLogout} type="button">
            换个账号登录
          </button>
          <Link className={btn.outline} href="http://localhost:3000">
            回到官网
          </Link>
        </div>
        <StarMark className="mx-auto mt-10 text-brand-400" size={16} />
      </div>
    </div>
  );
}
