import { request } from "./client";
import type { ModelCapability, ModelInput, ModelProfile, ModelProfilesResponse, ModelTestResult } from "./types";

/**
 * 模型配置：创作服务的真实接口，前缀 /v1/creation（docs/openapi.json）。
 * 浏览器请求的 /api/v1/creation/* 由 next.config 的 rewrite 原样转发到创建服务，
 * 和 web 请求同一批接口的方式一致，路径不做二次封装。
 */
const PREFIX = "/v1/creation";

export const modelsApi = {
  /** GET /v1/creation/admin/models：已保存的各能力配置、默认预设、是否可写 */
  list: () => request<ModelProfilesResponse>(`${PREFIX}/admin/models`),
  /** PUT /v1/creation/admin/models/{kind}：保存某一能力的配置，成功返回新的配置 */
  save: (kind: ModelCapability, input: ModelInput, testToken: string) =>
    request<ModelProfile>(`${PREFIX}/admin/models/${kind}`, { method: "PUT", body: { ...input, testToken } }),
  /** POST /v1/creation/admin/models/{kind}/test：真实调用一次模型，只验证连通性 */
  testDraft: (kind: ModelCapability, body: ModelInput) =>
    request<ModelTestResult & { testToken?: string; elapsedMs: number }>(`${PREFIX}/admin/models/${kind}/test`, { method: "POST", body }),
  test: (kind: ModelCapability) =>
    request<ModelTestResult>(`${PREFIX}/admin/models/${kind}/test`, { method: "POST" }),
  /** POST /v1/creation/admin/models/{kind}/test-tools：探测工具往返，通过后才会开启工具模式 */
  testTools: (kind: ModelCapability) =>
    request<ModelTestResult>(`${PREFIX}/admin/models/${kind}/test-tools`, { method: "POST" }),
};
