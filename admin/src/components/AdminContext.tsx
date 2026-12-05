"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleExclamationPoint } from "lucide-react";
import { adminApi, ApiError } from "@/lib/api";
import type { SiteContent, SiteSection } from "@site/types";
import { Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type AdminState = {
  username: string;
  /** 官网地址，用来打开「在官网查看」 */
  siteUrl: string;
  /** 官网当前的内容；还在加载时为 null */
  content: SiteContent | null;
  contentError: string;
  reloadContent: () => void;
  /** 保存一个板块，成功后提示；返回是否成功 */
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

/**
 * 后台的登录态和共享数据：
 * - 进入后台时请求一次 /admin/me，没登录或会话失效就跳到登录页；
 * - 官网内容只加载一次，各页面保存后在这里更新，页面之间切换不用重新请求。
 */
export function AdminProvider({ siteUrl, children }: { siteUrl: string; children: ReactNode }) {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  const [content, setContent] = useState<SiteContent | null>(null);
  const [contentError, setContentError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const notify = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === "error" ? 5200 : 3200);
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
    await adminApi.logout().catch(() => undefined);
    router.replace("/login");
  }, [router]);

  const saveSection = useCallback(
    async <S extends SiteSection>(section: S, value: SiteContent[S], message = "已保存，官网已同步更新") => {
      try {
        const saved = await adminApi.saveSection(section, value);
        setContent((current) => (current ? { ...current, [section]: saved.value } : current));
        // 官网暂时连不上时内容照样保存了，只是要等官网的缓存过期（最多一分钟）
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
      <div className="grid min-h-screen place-items-center bg-paper text-ink-500">
        {contentError ? (
          <p className="px-6 text-center text-sm">{contentError}</p>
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
    <AdminContext
      value={{ username, siteUrl, content, contentError, reloadContent: loadContent, saveSection, notify, logout }}
    >
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <p
            key={t.id}
            className={`pointer-events-auto flex animate-fade-in items-center gap-2 rounded-xl px-4 py-2.5 text-sm shadow-float ${
              t.tone === "error" ? "bg-rose-600 text-white" : "bg-ink-900 text-paper"
            }`}
            role={t.tone === "error" ? "alert" : "status"}
          >
            {t.tone === "error" ? <CircleExclamationPoint size={16} /> : <CircleCheck size={16} />}
            {t.text}
          </p>
        ))}
      </div>
    </AdminContext>
  );
}
