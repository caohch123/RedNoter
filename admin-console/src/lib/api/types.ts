/**
 * 接口契约。
 * 用户、会话这部分来自原项目（web/src/lib/api/types.ts）；
 * 模型配置来自创作服务（docs/openapi.json 的 /v1/creation/admin/models）。
 */

/** 账号角色由后端账号体系返回 */
export type UserRole = "user" | "admin";

export type User = {
  id: string;
  username: string;
  createdAt: string; // ISO 8601
  role?: UserRole;
};

/** disabled 的账号不能登录，已登录的会话也会失效 */
export type UserStatus = "active" | "disabled";

/** 用户列表里的一行 */
export type AdminUser = User & {
  /** 后台本地用户库里的备注名，可为空 */
  displayName: string | null;
  status: UserStatus;
  lastLoginAt: string | null; // ISO 8601，从没登录过为 null
};

export type Credentials = {
  username: string;
  password: string;
};

/** POST /auth/login、GET /auth/me 的成功响应 */
export type AuthResponse = {
  creationAdmin?: boolean;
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

// ---------- 手机扫码发布配置（/v1/creation/admin/mobile-publish） ----------

export type MobilePublishLaunchEnv = "release" | "trial";

export type MobilePublishConfigView = {
  appId: string;
  launchEnvironment: string;
  publicUrl: string;
  source: "database" | "env" | "mixed";
  hasSigningKey: boolean;
  updatedAt: string | null;
  available: boolean;
  reason: string;
};

export type MobilePublishConfigInput = {
  appId: string;
  launchEnvironment: MobilePublishLaunchEnv;
  publicUrl: string;
};
