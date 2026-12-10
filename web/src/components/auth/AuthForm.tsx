"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle, Lock, User } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { extensionCaptureHash, preserveExtensionCapture } from "@/lib/extension-capture-url";
import { passwordMaxLength, safeNextPath, usernameMaxLength, validatePassword, validateUsername } from "@/lib/validation";
import { btnPrimary, inputBad, inputBase, inputOk } from "@/components/marketing/ui/styles";

export type AuthMode = "login" | "register";

type Errors = Partial<Record<"username" | "password" | "confirm" | "form", string>>;

const COPY: Record<AuthMode, { title: string; subtitle: string; submit: string }> = {
  login: {
    title: "欢迎回来",
    subtitle: "登录后继续上次的创作，草稿和素材都在工作区里等你。",
    submit: "登录并进入工作区",
  },
  register: {
    title: "创建你的摘星账号",
    subtitle: "只需要用户名和密码，注册完成后直接进入创作工作区。",
    submit: "注册并进入工作区",
  },
};

export function AuthForm({ initialMode }: { initialMode: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const id = useId();
  const copy = COPY[mode];
  const isRegister = mode === "register";

  function switchMode(next: AuthMode) {
    if (next === mode || pending) return;
    setMode(next);
    setErrors({});
    setConfirm("");
    const currentTarget = new URLSearchParams(window.location.search).get("next");
    const search = currentTarget ? `?${new URLSearchParams({ next: safeNextPath(currentTarget) })}` : "";
    const target = preserveExtensionCapture(`/${next}${search}`, window.location.hash);
    window.history.replaceState(null, "", target);
  }

  function validate(): Errors {
    const name = username.trim();
    if (!isRegister) {
      // 登录只检查是否填写，格式规则留给注册
      return {
        username: name ? undefined : "请输入用户名",
        password: password ? undefined : "请输入密码",
      };
    }
    return {
      username: validateUsername(name) ?? undefined,
      password: validatePassword(password) ?? undefined,
      confirm: confirm === password ? undefined : "两次输入的密码不一致",
    };
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const found = validate();
    if (Object.values(found).some(Boolean)) {
      setErrors(found);
      return;
    }

    setErrors({});
    setPending(true);
    try {
      const body = { username: username.trim(), password };
      await (isRegister ? authApi.register(body) : authApi.login(body));
      const next = new URLSearchParams(window.location.search).get("next");
      const { hash } = window.location;
      const fallback = extensionCaptureHash(hash) ? "/workspace/topics" : "/workspace";
      window.location.replace(preserveExtensionCapture(safeNextPath(next, fallback), hash));
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError && error.code === "USERNAME_TAKEN") {
        setErrors({ username: error.message });
      } else {
        setErrors({
          form: error instanceof ApiError ? error.message : "出了点问题，请稍后再试",
        });
      }
    }
  }

  const field = (key: "username" | "password" | "confirm") => ({
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${id}-${key}-error` : undefined,
  });

  const fieldError = (key: "username" | "password" | "confirm") =>
    errors[key] && (
      <p className="mt-1.5 text-xs text-rose-600" id={`${id}-${key}-error`}>
        {errors[key]}
      </p>
    );

  return (
    <div>
      <div aria-label="登录或注册" className="flex rounded-lg bg-sand-200/70 p-1" role="tablist">
        {(["login", "register"] as const).map((item) => (
          <button
            key={item}
            aria-selected={mode === item}
            className={
              mode === item
                ? "flex-1 rounded-md bg-white px-3 py-2 text-sm font-medium text-ink-900 shadow-sm transition"
                : "flex-1 rounded-md px-3 py-2 text-sm text-ink-500 transition hover:text-ink-900"
            }
            onClick={() => switchMode(item)}
            disabled={pending}
            role="tab"
            type="button"
          >
            {item === "login" ? "登录" : "注册"}
          </button>
        ))}
      </div>

      <div>
        <div className="mt-8">
          <h1 className="font-serif text-[30px] font-medium tracking-[0.01em] ink-print">{copy.title}</h1>
          <p className="mt-2 text-sm leading-6 text-ink-500">{copy.subtitle}</p>
        </div>

        <form className="mt-8 space-y-5" noValidate onSubmit={onSubmit}>
          <div>
            <label
              className="mb-1.5 block text-[13px] font-medium text-ink-700"
              htmlFor={`${id}-username`}
            >
              用户名
            </label>
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                size={16}
              />
              <input
                {...field("username")}
                autoCapitalize="none"
                autoComplete="username"
                autoFocus
                className={`${inputBase} pl-9 pr-3 ${errors.username ? inputBad : inputOk}`}
                id={`${id}-username`}
                maxLength={usernameMaxLength}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={isRegister ? "3–24 位，字母、数字、下划线、点或连字符" : "请输入用户名"}
                spellCheck={false}
                type="text"
                value={username}
              />
            </div>
            {fieldError("username")}
          </div>

          <div>
            <label
              className="mb-1.5 block text-[13px] font-medium text-ink-700"
              htmlFor={`${id}-password`}
            >
              密码
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                size={16}
              />
              <input
                {...field("password")}
                autoComplete={isRegister ? "new-password" : "current-password"}
                className={`${inputBase} pl-9 pr-10 ${errors.password ? inputBad : inputOk}`}
                id={`${id}-password`}
                maxLength={passwordMaxLength}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegister ? "8–128 位，包含字母和数字" : "请输入密码"}
                type={showPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                className="absolute right-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-ink-400 transition hover:bg-sand-100 hover:text-ink-900"
                onClick={() => setShowPassword((v) => !v)}
                type="button"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {fieldError("password")}
          </div>

          {isRegister && (
            <div>
              <label
                className="mb-1.5 block text-[13px] font-medium text-ink-700"
                htmlFor={`${id}-confirm`}
              >
                确认密码
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                  size={16}
                />
                <input
                  {...field("confirm")}
                  autoComplete="new-password"
                  className={`${inputBase} pl-9 pr-3 ${errors.confirm ? inputBad : inputOk}`}
                  id={`${id}-confirm`}
                  maxLength={passwordMaxLength}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="再输入一次密码"
                  type={showPassword ? "text" : "password"}
                  value={confirm}
                />
              </div>
              {fieldError("confirm")}
            </div>
          )}

          {errors.form && (
            <p
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
              role="alert"
            >
              {errors.form}
            </p>
          )}

          <button
            className={`${btnPrimary} w-full px-4 py-3 text-sm`}
            disabled={pending}
            type="submit"
          >
            {pending ? (
              <>
                <LoaderCircle className="animate-spin" size={16} />
                {isRegister ? "正在注册…" : "正在登录…"}
              </>
            ) : (
              <>
                {copy.submit}
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-ink-500">
          {isRegister ? "已有账号？" : "还没有账号？"}
          <button
            className="ml-1 font-medium text-ink-900 underline decoration-ink-900/30 underline-offset-4 transition hover:decoration-ink-900"
            onClick={() => switchMode(isRegister ? "login" : "register")}
            disabled={pending}
            type="button"
          >
            {isRegister ? "返回登录" : "立即注册"}
          </button>
        </p>
      </div>
    </div>
  );
}
