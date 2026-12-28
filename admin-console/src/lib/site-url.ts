export const CONTENT_ADMIN_URL = (process.env.NEXT_PUBLIC_CONTENT_ADMIN_URL ?? (process.env.NODE_ENV === "development" ? "http://localhost:3003" : "")).replace(/\/$/, "");
