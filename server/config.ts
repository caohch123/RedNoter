import "dotenv/config";
import { PrismaClient } from "@prisma/client";

export const db = new PrismaClient();
export const env = {
  port: Number(process.env.CREATION_PORT ?? 3002),
  host: process.env.CREATION_HOST ?? "127.0.0.1",
  appOrigin: process.env.APP_ORIGIN ?? "http://localhost:3000",
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6380",
  modelMode: process.env.MODEL_MODE ?? "demo",
  mediaMode: process.env.MEDIA_MODE ?? "local",
  publishToken: process.env.PUBLISH_READ_TOKEN ?? "",
  piRunnerPort: Number(process.env.PI_RUNNER_PORT ?? 3013),
  piRunnerHost: process.env.PI_RUNNER_HOST ?? "127.0.0.1",
  piRunnerUrl: (process.env.PI_RUNNER_URL ?? `http://127.0.0.1:${process.env.PI_RUNNER_PORT ?? 3013}`).replace(/\/$/, ""),
  piRunnerToken: process.env.PI_RUNNER_TOKEN ?? "",
  piRoot: process.env.PI_ROOT ?? ".creation-pi",
  piAgentDir: process.env.PI_AGENT_DIR ?? "",
  /** 中栏 Pi 可用模型白名单（逗号分隔，格式 provider/id；留空则展示全部可用模型）。 */
  piAllowedModels: (process.env.PI_ALLOWED_MODELS ?? "").split(",").map((item) => item.trim()).filter(Boolean),
  /** 允许直接访问 extension-capture 的 Chrome 扩展 ID 白名单（逗号分隔，留空时仅本地环境开放扩展调用）。 */
  allowedExtensionIds: (process.env.ALLOWED_EXTENSION_IDS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean),
  extensionCaptureRateLimitPerMin: Math.max(1, Number(process.env.EXTENSION_CAPTURE_RATE_LIMIT_PER_MIN ?? 30) || 30),
  maxTopicsPerOwner: Math.max(1, Number(process.env.MAX_TOPICS_PER_OWNER ?? 2000) || 2000),
  xhsMiniappAppId: (process.env.XHS_MINIAPP_APP_ID ?? "").trim(),
  xhsMiniappEnv: (process.env.XHS_MINIAPP_ENV ?? "trial").trim(),
  handoffPublicUrl: (process.env.HANDOFF_PUBLIC_URL ?? "").trim().replace(/\/$/, ""),
  handoffSigningKey: (process.env.HANDOFF_SIGNING_KEY ?? process.env.CREATION_MODEL_CONFIG_KEY ?? process.env.MODEL_MASTER_KEY ?? "").trim(),
  handoffCloudServerUrl: (process.env.HANDOFF_CLOUD_SERVER_URL ?? "").trim().replace(/\/$/, ""),
  handoffCloudControlKeyFile: (process.env.HANDOFF_CLOUD_CONTROL_KEY_FILE ?? "").trim(),
};

export function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`请设置 ${name}`);
  return value;
}
