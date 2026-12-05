"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Lock, User } from "lucide-react";
import { adminApi, ApiError, safeNextPath } from "@/lib/api";
import { StarMark } from "@/components/StarMark";
import { btn, inputClass, Spinner } from "./ui";

const nextPath = () => safeNextPath(new URLSearchParams(window.location.search).get("next"), "/");

/** 后台登录：管理员账号是后台自己的（admin/.env.local），和官网的用户账号分开 */
export function AdminLogin({ siteUrl }: { siteUrl: string }) {
  const router = useRouter();
  const id = useId();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  // 已经登录过就直接进后台
  useEffect(() => {
    let cancelled = false;
    adminApi
      .me()
      .then(() => {
        if (!cancelled) router.replace(nextPath());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("请输入用户名和密码");
      return;
    }
    setPending(true);
    setError("");
    try {
      await adminApi.login({ username: username.trim(), password });
      router.replace(nextPath());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败，请稍后再试");
      setPending(false);
    }
  }

  return (
    <div className="grain relative grid min-h-screen place-items-center overflow-hidden bg-paper px-5 py-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_100%_0%,rgba(255,226,182,0.5),rgba(255,226,182,0)_70%)]"
      />
      <a
        className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-ink-500 transition hover:text-ink-900"
        href={siteUrl}
      >
        <ArrowLeft size={15} />
        返回官网
      </a>

      <div className="relative w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-ink-900 text-brand-400 shadow-float">
            <StarMark size={24} />
          </span>
          <h1 className="mt-5 font-serif text-[30px] font-medium leading-tight text-ink-900">摘星 · 后台管理</h1>
          <p className="mt-2 text-sm text-ink-500">维护官网的内容，仅限管理员登录</p>
        </div>

        <form
          className="space-y-4 rounded-2xl border border-ink-900/10 bg-white p-6 shadow-[0_1px_2px_rgba(60,42,24,0.05),-8px_24px_48px_-30px_rgba(60,42,24,0.4)] sm:p-7"
          noValidate
          onSubmit={submit}
        >
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-700" htmlFor={`${id}-u`}>
              用户名
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
              <input
                autoComplete="username"
                className={`${inputClass} pl-9`}
                id={`${id}-u`}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="管理员用户名"
                value={username}
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-ink-700" htmlFor={`${id}-p`}>
              密码
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
              <input
                autoComplete="current-password"
                className={`${inputClass} pl-9 pr-10 [&::-ms-reveal]:hidden`}
                id={`${id}-p`}
                onChange={(e) => setPassword(e.target.value)}
                type={show ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={show ? "隐藏密码" : "显示密码"}
                className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-ink-400 hover:text-ink-700"
                onClick={() => setShow(!show)}
                type="button"
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm leading-6 text-rose-700" role="alert">
              {error}
            </p>
          )}

          <button className={`${btn.primary} w-full py-3`} disabled={pending} type="submit">
            {pending && <Spinner />}
            登录后台
          </button>
        </form>

        <p className="mt-6 text-center text-xs leading-5 text-ink-400">
          本地开发时，管理员账号写在 admin/.env.local 里，见 admin/README.md。
        </p>
      </div>
    </div>
  );
}
