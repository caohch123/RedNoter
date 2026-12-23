/**
 * 接口契约。
 * 用户与会话来自官网用户接口（/api/auth/*、/api/admin/users），
 * 模型配置来自创作服务的 /v1/creation/admin/models。
 */

export type UserRole = "user" | "admin";

export type User = {
  id: string;
  username: string;
  createdAt: string; // ISO 8601
  role?: UserRole;
};

/** disabled 的账号不能登录，已登录的会话也会失效 */
export type UserStatus = "active" | "disabled";

/** 后台会话里的当前账号 */
export type AdminUser = User & {
  displayName: string | null;
  status: UserStatus;
  lastLoginAt: string | null; // ISO 8601，从没登录过为 null
};

/** 官网用户目录里的一行：账号的唯一来源 */
export type DirectoryUser = {
  id: string;
  username: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string; // ISO 8601
  lastLoginAt: string | null; // ISO 8601，从没登录过为 null
};

export type Credentials = {
  username: string;
  password: string;
};

/** POST /auth/login、GET /auth/me 的成功响应 */
export type AuthResponse = {
  user: User;
};

/** 所有失败响应统一为这个结构，配合 HTTP 状态码 */
export type ApiErrorBody = {
  code: ApiErrorCode;
  message: string;
};

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "UNAUTHORIZED"
  | "ACCOUNT_DISABLED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "UPSTREAM_UNAVAILABLE"
  | "SERVICE_UNAVAILABLE"
  | "MODEL_CONFIG_ERROR"
  | "MODEL_CONNECTION_ERROR"
  | "INTERNAL_ERROR"
  | "NETWORK_ERROR"
  | "UNKNOWN";

// ---------- 模型配置（/v1/creation/admin/models） ----------

/** 创作服务里的五种模型能力 */
export type ModelCapability = "text" | "vision" | "cover" | "textToVideo" | "imageToVideo";

export type ModelProvider = "bailian" | "openai-compatible";

/** GET /v1/creation/admin/models 里的一行 */
export type ModelProfile = {
  id: string;
  capability: ModelCapability;
  baseUrl: string;
  modelId: string;
  provider: ModelProvider;
  createdAt: string;
  contextWindow: number | null;
  toolsVerified: boolean;
  /** 服务端是否已经保存了密钥；密钥本身永远不会下发 */
  hasCredential: boolean;
};

/** GET /v1/creation/admin/models 的响应 */
export type ModelProfilesResponse = {
  profiles: ModelProfile[];
  presets: Record<ModelCapability, string>;
  /** 部署环境是否配置了模型加密主密钥，没配置时不能保存 */
  writable: boolean;
};

/** PUT /v1/creation/admin/models/:kind 的请求体 */
export type ModelInput = {
  provider: ModelProvider;
  baseUrl: string;
  modelId: string;
  apiKey?: string;
  credentialFrom?: ModelCapability;
  contextWindow?: number | null;
};

/** POST /admin/models/:kind/test 与 /test-tools 的响应 */
export type ModelTestResult = { ok: boolean; note: string };
