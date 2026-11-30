"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleExclamationPoint, ShieldCheck } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import { refreshSiteContent } from "@/lib/site/actions";
import type { SiteContent, SiteSection } from "@/lib/site/types";
import { StarMark } from "@/components/ui/Logo";
import { btn, Spinner } from "./ui";

type Toast = { id: number; tone: "success" | "error"; text: string };

type AdminState = {
  user: User;
  /** 官网当前的内容；还在加载时为 null */
  content: SiteContent | null;
  contentError: string;
  reloadContent: () => void;
  /** 保存一个板块，成功后刷新官网缓存并提示；返回是否成功 */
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

/**
 * 后台的登录态和共享数据：
 * - 进入后台时请求一次 /auth/me，没登录跳到后台登录页，不是管理员显示「没有权限」；
 * - 官网内容只加载一次，各页面保存后在这里更新，页面之间切换不用重新请求。
 */
export function AdminProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [forbidden, setForbidden] = useState<User | null>(null);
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
    authApi
      .me()
      .then((res) => {
        if (cancelled) return;
        if (res.user.role === "admin") {
          setUser(res.user);
          loadContent();
        } else {
          setForbidden(res.user);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          router.replace(`/admin/login?next=${next}`);
        } else {
          setContentError(errorText(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [router, loadContent]);

  const logout = useCallback(async () => {
    await authApi.logout().catch(() => undefined);
    router.replace("/admin/login");
  }, [router]);

  const saveSection = useCallback(
    async <S extends SiteSection>(section: S, value: SiteContent[S], message = "已保存，官网已同步更新") => {
      try {
        const saved = await adminApi.saveSection(section, value);
        setContent((current) => (current ? { ...current, ...saved } : current));
        // 内容存在后端时，通知 Next.js 刷新首页缓存；失败不影响已经保存的内容
        await refreshSiteContent().catch(() => undefined);
        notify(message);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          notify("登录已失效，请重新登录", "error");
          router.replace(`/admin/login?next=${encodeURIComponent(window.location.pathname)}`);
        } else {
          notify(errorText(error), "error");
        }
        return false;
      }
    },
    [notify, router],
  );

  if (forbidden) return <Forbidden user={forbidden} onLogout={logout} />;

  if (!user) {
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
      value={{ user, content, contentError, reloadContent: loadContent, saveSection, notify, logout }}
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
          你当前登录的是「{user.username}」。后台只对管理员开放，可以换一个管理员账号登录。
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button className={btn.primary} onClick={onLogout} type="button">
            换个账号登录
          </button>
          <Link className={btn.outline} href="/workspace">
            回到工作区
          </Link>
        </div>
        <StarMark className="mx-auto mt-10 text-brand-400" size={16} />
      </div>
    </div>
  );
}
