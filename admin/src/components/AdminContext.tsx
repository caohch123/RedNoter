"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { adminApi, ApiError } from "@/lib/api";
import type { SiteContent, SiteSection } from "@site/types";
import { Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type AdminState = {
  hasDraftRef: { current: boolean };
  username: string;
  content: SiteContent | null;
  contentError: string;
  reloadContent: () => void;
  saveSection: <S extends SiteSection>(section: S, value: SiteContent[S], message?: string) => Promise<boolean>;
  notify: (text: string, tone?: Toast["tone"]) => void;
  logout: () => Promise<void>;
};

const AdminContext = createContext<AdminState | null>(null);

export function useAdmin() {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin 只能在 AdminProvider 里用");
  return value;
}

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : "操作失败，请稍后再试");

const toLogin = () => `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;

export function useDraftGuard(dirty: boolean) {
  const { hasDraftRef } = useAdmin();
  useEffect(() => {
    if (!dirty) return;
    hasDraftRef.current = true;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => {
      hasDraftRef.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, hasDraftRef]);
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  const [content, setContent] = useState<SiteContent | null>(null);
  const [contentError, setContentError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const hasDraftRef = useRef(false);
  const toastId = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === "error" ? 5600 : 3400);
  }, []);

  const loadContent = useCallback(() => {
    adminApi
      .siteContent()
      .then((data) => {
        setContent(data);
        setContentError("");
      })
      .catch((error: unknown) => setContentError(errorText(error)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .me()
      .then((res) => {
        if (cancelled) return;
        setUsername(res.admin.username);
        loadContent();
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) router.replace(toLogin());
        else setContentError(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, [router, loadContent]);

  const logout = useCallback(async () => {
    if (hasDraftRef.current && !window.confirm("退出后将放弃未保存的修改，确定退出？")) return;
    await adminApi.logout().catch(() => undefined);
    router.replace("/login");
  }, [router]);

  const saveSection = useCallback(
    async <S extends SiteSection>(section: S, value: SiteContent[S], message = "已保存，官网已同步更新") => {
      try {
        const saved = await adminApi.saveSection(section, value);
        setContent((current) => (current ? { ...current, [section]: saved.value } : current));
        notify(saved.siteRefreshed ? message : "已保存。官网暂时连不上，恢复后一分钟内会自动更新");
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          notify("登录已失效，请重新登录", "error");
          router.replace(toLogin());
        } else {
          notify(errorText(error), "error");
        }
        return false;
      }
    },
    [notify, router],
  );

  if (!username) {
    return (
      <div className="grid min-h-screen place-items-center bg-g-bg px-4 text-g-secondary">
        {contentError ? (
          <p className="text-center text-[13px] text-g-err" role="alert">
            {contentError}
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
    <AdminContext
      value={{ hasDraftRef, username, content, contentError, reloadContent: loadContent, saveSection, notify, logout }}
    >
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 left-5 z-[60] flex max-w-[calc(100vw-2.5rem)] flex-col items-start gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex animate-fade-in items-center gap-3 rounded-[4px] py-2.5 pl-4 pr-2.5 text-[13px] text-white shadow-g-snackbar ${
              t.tone === "error" ? "bg-g-err" : "bg-g-snackbar"
            }`}
            role={t.tone === "error" ? "alert" : "status"}
          >
            <span className="leading-5">{t.text}</span>
            <button
              aria-label="关闭通知"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] text-white/75 transition hover:bg-white/10 hover:text-white cursor-pointer"
              onClick={() => dismissToast(t.id)}
              type="button"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </AdminContext>
  );
}
