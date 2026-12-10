"use client";

import { useCallback, useState } from "react";
import { Plug, Settings2, Sparkles } from "lucide-react";
import { modelsApi } from "@/lib/api/creation";
import type { ModelCapability, ModelInput, ModelProfile, ModelProvider } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, EmptyRow, Field, inputClass, Modal, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

const CAPABILITIES: ModelCapability[] = ["text", "vision", "cover", "textToVideo", "imageToVideo"];

const LABEL: Record<ModelCapability, string> = {
  text: "文字对话",
  vision: "视觉理解",
  cover: "封面图",
  textToVideo: "文生视频",
  imageToVideo: "图生视频",
};

const PROVIDER: Record<ModelProvider, string> = { bailian: "阿里百炼", "openai-compatible": "OpenAI 兼容" };

type Form = {
  provider: ModelProvider;
  baseUrl: string;
  modelId: string;
  apiKey: string;
  credentialFrom: ModelCapability | "";
  contextWindow: string;
};

const emptyForm: Form = { provider: "bailian", baseUrl: "", modelId: "", apiKey: "", credentialFrom: "", contextWindow: "" };
const usesContext = (capability: ModelCapability | null) => capability === "text" || capability === "vision";
const getOrigin = (value: string) => URL.canParse(value) ? new URL(value).origin : undefined;

/**
 * 模型管理：直接读写创作服务的真实接口
 * GET /v1/creation/admin/models、PUT /v1/creation/admin/models/{kind}、
 * POST /admin/models/{kind}/test、POST /admin/models/{kind}/test-tools。
 * 服务端只回显「有没有保存密钥」，密钥本身不会下发。
 */
export function ModelsManager() {
  const { creationAdmin } = useConsole();
  if (!creationAdmin) {
    return <div className="space-y-5">
      <PageHeader title="模型管理" />
      <Panel><p className="p-6 text-sm text-ink-600">请使用运营管理员账号登录以管理模型。</p></Panel>
    </div>;
  }
  return <ModelsEditor />;
}

function ModelsEditor() {
  const { notify, requireLogin } = useConsole();
  const [editing, setEditing] = useState<ModelCapability | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [workspaceId, setWorkspaceId] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => modelsApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);

  const profileOf = (kind: ModelCapability) => data?.profiles.find((profile) => profile.capability === kind);
  const workspace = workspaceId.trim();
  const validWorkspace = /^[a-z0-9-]{1,63}$/i.test(workspace);
  const generatedUrl = editing && form.provider === "bailian" && validWorkspace
    ? `https://${workspace.toLowerCase()}.cn-beijing.maas.aliyuncs.com/${usesContext(editing) ? "compatible-mode/v1" : "api/v1"}` : "";
  const baseUrl = form.baseUrl.trim() || generatedUrl;
  const origin = getOrigin(baseUrl);
  const credentialSources = (data?.profiles ?? []).filter((profile) =>
    profile.capability !== editing && profile.hasCredential && origin && getOrigin(profile.baseUrl) === origin);
  const credentialFrom = credentialSources.some((profile) => profile.capability === form.credentialFrom) ? form.credentialFrom : "";

  function openEditor(profile: ModelProfile | undefined, kind: ModelCapability) {
    setForm(
      profile
        ? {
            ...emptyForm,
            provider: profile.provider,
            baseUrl: profile.baseUrl,
            modelId: profile.modelId,
            contextWindow: profile.contextWindow === null ? "" : String(profile.contextWindow),
          }
        : { ...emptyForm, modelId: data?.presets[kind] ?? "" },
    );
    setEditing(kind);
  }

  async function save() {
    if (!editing || saving) return;
    const modelId = form.modelId.trim();
    if (!origin || !modelId) {
      notify("地址和模型标识都要填", "error");
      return;
    }
    const input: ModelInput = { provider: form.provider, baseUrl, modelId };
    const apiKey = form.apiKey.trim();
    if (apiKey) input.apiKey = apiKey;
    else if (credentialFrom) input.credentialFrom = credentialFrom;
    if (usesContext(editing)) {
      const contextWindow = form.contextWindow.trim() ? Number(form.contextWindow) : null;
      if (contextWindow !== null && (!Number.isInteger(contextWindow) || contextWindow < 2048 || contextWindow > 10_000_000)) {
        notify("上下文窗口需为 2,048 到 10,000,000 之间的整数", "error");
        return;
      }
      input.contextWindow = contextWindow;
    }
    setSaving(true);
    try {
      await modelsApi.save(editing, input);
      notify("模型配置已保存");
      setEditing(null);
      reload();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "保存失败，请稍后再试", "error");
    } finally {
      setSaving(false);
    }
  }

  async function probe(kind: ModelCapability, tools: boolean) {
    setBusy(`${kind}:${tools ? "tools" : "connect"}`);
    try {
      const result = tools ? await modelsApi.testTools(kind) : await modelsApi.test(kind);
      notify(`${LABEL[kind]}${tools ? "工具探测" : "连通测试"}${result.ok ? "通过" : "未通过"}：${result.note}`, result.ok ? "success" : "error");
      reload();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "测试失败，请稍后再试", "error");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        description="五种能力的模型配置都存放在创作服务里，保存后立即生效；密钥加密保存，页面上只显示是否已录入。"
        title="模型管理"
      />

      {(error || data?.writable === false) && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700" role="alert">
          {error || "部署环境没有配置 CREATION_MODEL_CONFIG_KEY（64 位十六进制主密钥），现在可以查看但不能保存配置。"}
        </p>
      )}

      <Panel>
        <PanelHead
          extra={<span className="text-xs text-ink-400">{data ? `已配置 ${data.profiles.length} / ${CAPABILITIES.length}` : "—"}</span>}
          title="能力与配置"
        />
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            <Spinner /> 正在加载…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">能力</th>
                  <th className="px-3 py-3 font-medium">默认预设</th>
                  <th className="px-3 py-3 font-medium">服务商 / 模型</th>
                  <th className="px-3 py-3 font-medium">上下文</th>
                  <th className="px-3 py-3 font-medium">密钥</th>
                  <th className="px-5 py-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {data ? (
                  CAPABILITIES.map((kind) => {
                    const profile = profileOf(kind);
                    const connectKey = `${kind}:connect`;
                    const toolsKey = `${kind}:tools`;
                    return (
                      <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={kind}>
                        <td className="px-5 py-3.5">
                          <span className="text-ink-900">{LABEL[kind]}</span>
                          {profile?.toolsVerified && (
                            <span className="ml-2 align-middle">
                              <Pill tone="ok">工具已验证</Pill>
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-ink-500">{data.presets[kind] || "—"}</td>
                        <td className="px-3 py-3.5 text-ink-500">
                          {profile ? (
                            <span className="block">
                              <span className="text-ink-700">{PROVIDER[profile.provider]}</span>
                              <span className="block text-xs text-ink-400">{profile.modelId}</span>
                            </span>
                          ) : (
                            <span className="text-ink-400">还没配置</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 tabular-nums text-ink-500">
                          {profile?.contextWindow ? profile.contextWindow.toLocaleString() : "—"}
                        </td>
                        <td className="px-3 py-3.5">
                          {profile ? (
                            <Pill tone={profile.hasCredential ? "ok" : "off"}>{profile.hasCredential ? "已录入" : "缺失"}</Pill>
                          ) : (
                            <span className="text-ink-400">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {(kind === "text" || kind === "vision") && (
                              <button
                                className={btn.ghost}
                                disabled={!profile || busy === toolsKey}
                                onClick={() => probe(kind, true)}
                                type="button"
                              >
                                {busy === toolsKey ? <Spinner size={14} /> : <Sparkles size={14} />}
                                工具测试
                              </button>
                            )}
                            <button
                              className={btn.ghost}
                              disabled={!profile || busy === connectKey}
                              onClick={() => probe(kind, false)}
                              type="button"
                            >
                              {busy === connectKey ? <Spinner size={14} /> : <Plug size={14} />}
                              连通测试
                            </button>
                            <button className={btn.outline} onClick={() => openEditor(profile, kind)} type="button">
                              <Settings2 size={14} />
                              配置
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <EmptyRow colSpan={6}>还没有读到配置，先看上面的提示。</EmptyRow>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal
        footer={
          <>
            <button className={btn.outline} onClick={() => setEditing(null)} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={saving || data?.writable === false} onClick={save} type="button">
              {saving && <Spinner />}
              保存配置
            </button>
          </>
        }
        onClose={() => setEditing(null)}
        open={editing !== null}
        title={editing ? `配置 ${LABEL[editing]}` : "配置模型"}
      >
        <div className="space-y-4">
          <Field label="服务商">
            {(id) => (
              <select
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, provider: event.target.value as ModelProvider })}
                value={form.provider}
              >
                <option value="bailian">阿里百炼</option>
                {usesContext(editing) && <option value="openai-compatible">OpenAI 兼容</option>}
              </select>
            )}
          </Field>
          {form.provider === "bailian" && <Field hint="填写后生成当前能力的接入地址。也可直接填写接口地址。" label="北京业务空间 ID">
            {(id) => <input className={inputClass} id={id} maxLength={63} placeholder="百炼工作空间 ID"
              aria-invalid={workspace.length > 0 && !validWorkspace} value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)} />}
          </Field>}
          <Field hint="必须是 https 的百炼域名，或在部署环境里登记过的来源。" label="接口地址">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder={generatedUrl || (usesContext(editing) ? "https://dashscope.aliyuncs.com/compatible-mode/v1" : "https://dashscope.aliyuncs.com/api/v1")}
                value={form.baseUrl}
              />
            )}
          </Field>
          {generatedUrl && form.baseUrl.trim() && form.baseUrl.trim() !== generatedUrl && (
            <button className={btn.outline} type="button" onClick={() => setForm({ ...form, baseUrl: generatedUrl })}>采用生成地址</button>
          )}
          <Field hint="只允许字母、数字和 . : / - _。" label="模型标识">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, modelId: event.target.value })}
                placeholder={editing ? data?.presets[editing] || "qwen-plus" : "qwen-plus"}
                value={form.modelId}
              />
            )}
          </Field>
          <Field
            hint="留空时会沿用此能力在同一来源下的密钥，也可选择同一来源的其他能力。"
            label="API 密钥"
          >
            {(id) => (
              <input
                autoComplete="new-password"
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                placeholder={profileOf(editing ?? "text")?.hasCredential ? "已录入，留空即沿用" : "sk-…"}
                type="password"
                value={form.apiKey}
              />
            )}
          </Field>
          {credentialSources.length > 0 && <Field label="使用同来源已配置的密钥">
            {(id) => <select className={inputClass} id={id} disabled={Boolean(form.apiKey.trim())} value={credentialFrom}
              onChange={(event) => setForm({ ...form, credentialFrom: event.target.value as Form["credentialFrom"] })}>
              <option value="">沿用当前能力的密钥</option>
              {credentialSources.map((profile) => <option key={profile.id} value={profile.capability}>{LABEL[profile.capability]}</option>)}
            </select>}
          </Field>}
          {usesContext(editing) && (
            <Field hint="2,048 到 10,000,000 之间。清空并保存可恢复默认值 16,384。" label="上下文窗口">
              {(id) => (
                <input
                  className={inputClass}
                  id={id}
                  type="number"
                  min={2048}
                  max={10000000}
                  step={1}
                  onChange={(event) => setForm({ ...form, contextWindow: event.target.value })}
                  placeholder="16384"
                  value={form.contextWindow}
                />
              )}
            </Field>
          )}
        </div>
      </Modal>
    </div>
  );
}

