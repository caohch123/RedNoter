export const EXTENSION_CAPTURE_PREFIX = "#rednoter-import=";
export const MAX_EXTENSION_CAPTURE_HASH = 5_000_000;

export function extensionCaptureHash(hash: string): string {
  return hash.startsWith(EXTENSION_CAPTURE_PREFIX) && hash.length > EXTENSION_CAPTURE_PREFIX.length &&
    hash.length <= MAX_EXTENSION_CAPTURE_HASH ? hash : "";
}

export function preserveExtensionCapture(href: string, hash: string): string {
  const capture = extensionCaptureHash(hash);
  if (!capture || !href.startsWith("/") || href.startsWith("//") || /[\\\r\n\t]/.test(href)) return href;

  const origin = "http://workspace.invalid";
  const destination = new URL(href, origin);
  if (destination.origin !== origin) return href;
  const pathname = destination.pathname.replace(/\/$/, "");
  if (pathname !== "/workspace/topics" && pathname !== "/login" && pathname !== "/register") return href;
  return destination.pathname + destination.search + capture;
}

export function workspaceLoginHref(pathname: string, search: string, hash: string): string {
  const login = `/login?next=${encodeURIComponent(pathname + search)}`;
  return pathname.replace(/\/$/, "") === "/workspace/topics" ? preserveExtensionCapture(login, hash) : login;
}
