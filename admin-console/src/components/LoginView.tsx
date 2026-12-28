"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { StarMark } from "./Logo";
import { btn, inputClass, Spinner } from "./ui";

/** 登录后回到原来想去的页面，只接受站内路径，避免开放重定向 */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/admin";
  return next;
}

/** 运营后台登录：账号由服务端认证 */
export function LoginView() {
  const router = useRouter();
  const id = useId();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((res) => {
        if (!cancelled && res.user) router.replace(nextPath());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("请输入用户名和密码");
      return;
    }
    setPending(true);
    setError("");
    try {
      await authApi.login({ username: username.trim(), password });
      router.replace(nextPath());
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "登录失败，请稍后再试");
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-g-login px-4 py-10">
      <main className="w-full max-w-[820px]">
        <div className="grid gap-8 rounded-[20px] border border-g-border bg-white p-7 sm:p-11 lg:grid-cols-[1fr_1.1fr] lg:gap-12">
          {/* 左侧：克制、干净的品牌标识与标题 */}
          <div className="flex flex-col justify-start">
            <StarMark className="text-g-primary" size={32} />
            <h1 className="mt-5 text-[28px] font-normal leading-tight tracking-[-0.01em] text-g-text">
              登录
            </h1>
            <p className="mt-2 text-[15px] text-g-text">前往摘星平台运营管理后台</p>
            <p className="mt-3 text-[13px] leading-5 text-g-secondary">
              请使用具备运营权限的管理员账号登录，以管理模型、用户与平台数据。
            </p>
          </div>

          {/* 右侧：登录表单 */}
          <form className="flex flex-col justify-between space-y-5" noValidate onSubmit={submit}>
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-g-text" htmlFor={`${id}-u`}>
                  管理员用户名
                </label>
                <input
                  aria-invalid={Boolean(error) || undefined}
                  autoComplete="username"
                  className={`${inputClass} h-11`}
                  id={`${id}-u`}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="管理员用户名"
                  value={username}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-g-text" htmlFor={`${id}-p`}>
                  密码
                </label>
                <div className="relative">
                  <input
                    aria-invalid={Boolean(error) || undefined}
                    autoComplete="current-password"
                    className={`${inputClass} h-11 pr-10`}
                    id={`${id}-p`}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="请输入密码"
                    type={show ? "text" : "password"}
                    value={password}
                  />
                  <button
                    aria-label={show ? "隐藏密码" : "显示密码"}
                    className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-g-secondary transition hover:bg-g-hover hover:text-g-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-g-primary"
                    onClick={() => setShow(!show)}
                    type="button"
                  >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="rounded-[4px] bg-g-err-bg px-3 py-2 text-[13px] text-g-err" role="alert">
                  {error}
                </p>
              )}
            </div>

            <div className="flex justify-end pt-3">
              <button className={`${btn.primary} h-10 px-6`} disabled={pending} type="submit">
                {pending && <Spinner />}
                登录
              </button>
            </div>
          </form>
        </div>

        <footer className="mt-4 px-2 text-xs text-g-secondary">简体中文</footer>
      </main>
    </div>
  );
}
