/**
 * 前后端接口契约（登录模块）。
 * 后端（Fastify + Prisma）按这里的结构实现即可；接口文档定稿后以 Apifox 为准，改这一个文件。
 */

export type User = {
  id: string;
  username: string;
  createdAt: string; // ISO 8601
};

export type Credentials = {
  username: string;
  password: string;
};

/** POST /auth/login、POST /auth/register、GET /auth/me 的成功响应 */
export type AuthResponse = {
  user: User;
};

/** 所有失败响应统一为这个结构，配合 HTTP 状态码 */
export type ApiErrorBody = {
  code: ApiErrorCode;
  message: string;
};

export type ApiErrorCode =
  | "VALIDATION_ERROR" // 400 字段不合法
  | "INVALID_CREDENTIALS" // 401 用户名或密码错误
  | "UNAUTHORIZED" // 401 未登录或登录已失效
  | "USERNAME_TAKEN" // 409 用户名已被注册
  | "NETWORK_ERROR" // 前端自用：请求没发出去
  | "REVISION_CONFLICT"
  | "REQUEST_ID_CONFLICT"
  | "MEDIA_PREPARATION_IN_PROGRESS"
  | "MEDIA_BRIEF_STALE"
  | "GENERATION_UNAVAILABLE"
  | "ACCOUNT_UNAVAILABLE"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "ORIGIN_DENIED"
  | "FILE_TOO_LARGE"
  | "SERVICE_UNAVAILABLE"
  | "SOURCE_UNAVAILABLE"
  | "XHS_COLLECTOR_UNAVAILABLE"
  | "XHS_COLLECTOR_ERROR"
  | "XHS_COLLECTOR_AUTH_FAILED"
  | "INVALID_XHS_LINK"
  | "CONFLICT"
  | "DUPLICATE_ENTRY"
  | "FORBIDDEN"
  | "ADMIN_REQUIRED"
  | "UNKNOWN"
  | (string & {});

/** 会话 cookie 名：登录成功后由服务端以 httpOnly 方式写入 */
export const SESSION_COOKIE = "zx_session";
