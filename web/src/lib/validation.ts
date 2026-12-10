export const usernameMaxLength = 24;
export const passwordMaxLength = 128;

export function validateUsername(value: string): string | null {
  if (!value) return "请输入用户名";
  if (value.length < 3 || value.length > usernameMaxLength || !/^[A-Za-z0-9_.-]+$/.test(value)) {
    return "用户名为 3–24 位，可用字母、数字、下划线、点和连字符";
  }
  return null;
}

export function validatePassword(value: string): string | null {
  if (!value) return "请输入密码";
  if (value.length < 8 || value.length > passwordMaxLength) return "密码长度为 8–128 位";
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return "密码需同时包含字母和数字";
  }
  return null;
}

/** 登录后跳转地址只允许站内路径，防止开放重定向 */
export function safeNextPath(next: string | null, fallback = "/workspace") {
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  const origin = "https://zhaixing.local";
  if (!URL.canParse(next, origin)) return fallback;
  const target = new URL(next, origin);
  if (target.origin !== origin || target.pathname.startsWith("//")) return fallback;
  return target.pathname + target.search + target.hash;
}
