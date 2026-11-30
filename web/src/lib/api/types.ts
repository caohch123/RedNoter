/**
 * 前后端接口契约（登录模块和后台用户管理）。
 * 后端（Fastify + Prisma）按这里的结构实现即可；接口文档定稿后以 Apifox 为准，改这一个文件。
 * 官网内容（照片墙、作品展示等）的结构在 src/lib/site/types.ts。
 */

/** user 是普通用户；admin 可以进入后台（/admin） */
export type UserRole = "user" | "admin";

export type User = {
  id: string;
  username: string;
  createdAt: string; // ISO 8601
  role: UserRole;
};

/** disabled 的账号不能登录，已登录的会话也会失效 */
export type UserStatus = "active" | "disabled";

/** 后台用户列表里的一行 */
export type AdminUser = User & {
  status: UserStatus;
  lastLoginAt: string | null; // ISO 8601，从没登录过为 null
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
  | "ACCOUNT_DISABLED" // 403 账号已被停用
  | "FORBIDDEN" // 403 已登录但没有权限（例如普通用户访问后台接口）
  | "NOT_FOUND" // 404 要操作的数据不存在
  | "PAYLOAD_TOO_LARGE" // 413 上传的文件太大
  | "UNSUPPORTED_MEDIA" // 415 上传的文件格式不支持
  | "NETWORK_ERROR" // 前端自用：请求没发出去
  | "REVISION_CONFLICT"
  | "REQUEST_ID_CONFLICT"
  | "MEDIA_PREPARATION_IN_PROGRESS"
  | "MEDIA_BRIEF_STALE"
  | "GENERATION_UNAVAILABLE"
  | "ACCOUNT_UNAVAILABLE"
  | "ORIGIN_DENIED"
  | "FILE_TOO_LARGE"
  | "SERVICE_UNAVAILABLE"
  | "UNKNOWN";

/** 会话 cookie 名：登录成功后由服务端以 httpOnly 方式写入 */
export const SESSION_COOKIE = "zx_session";
