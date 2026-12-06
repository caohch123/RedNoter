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
  contextWindow: string;
};

const emptyForm: Form = { provider: "bailian", baseUrl: "", modelId: "", apiKey: "", contextWindow: "" };

/**
 * 模型管理：直接读写创作服务的真实接口
 * GET /v1/creation/admin/models、PUT /v1/creation/admin/models/{kind}、
 * POST /admin/models/{kind}/test、POST /admin/models/{kind}/test-tools。
 * 服务端只回显「有没有保存密钥」，密钥本身不会下发。
 */
export function ModelsManager() {
  const { notify, requireLogin } = useConsole();
  const [editing, setEditing] = useState<ModelCapability | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => modelsApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);

  const profileOf = (kind: ModelCapability) => data?.profiles.find((profile) => profile.capability === kind);

  function openEditor(profile: ModelProfile | undefined, kind: ModelCapability) {
    setForm(
      profile
        ? {
            provider: profile.provider,
            baseUrl: profile.baseUrl,
            modelId: profile.modelId,
            apiKey: "",
            contextWindow: profile.contextWindow === null ? "" : String(profile.contextWindow),
          }
        : emptyForm,
    );
    setEditing(kind);
  }

  async function save() {
    if (!editing) return;
    const baseUrl = form.baseUrl.trim();
    const modelId = form.modelId.trim();
    if (!baseUrl || !modelId) {
      notify("地址和模型标识都要填", "error");
      return;
    }
    const input: ModelInput = { provider: form.provider, baseUrl, modelId };
    const apiKey = form.apiKey.trim();
    if (apiKey) input.apiKey = apiKey;
    if ((editing === "text" || editing === "vision") && form.contextWindow.trim()) {
      input.contextWindow = Number(form.contextWindow);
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
                <option value="openai-compatible">OpenAI 兼容</option>
              </select>
            )}
          </Field>
          <Field hint="必须是 https 的百炼域名，或在部署环境里登记过的来源。" label="接口地址">
            {(id) => (
              <input
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                value={form.baseUrl}
              />
            )}
          </Field>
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
            hint="留空时，同一地址下已保存过密钥就继续沿用；换了地址则必须重新填。"
            label="API 密钥"
          >
            {(id) => (
              <input
                autoComplete="off"
                className={inputClass}
                id={id}
                onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                placeholder={profileOf(editing ?? "text")?.hasCredential ? "已录入，留空即沿用" : "sk-…"}
                type="password"
                value={form.apiKey}
              />
            )}
          </Field>
          {(editing === "text" || editing === "vision") && (
            <Field hint="2,048 到 10,000,000 之间；留空按 16,384 估算。" label="上下文窗口">
              {(id) => (
                <input
                  className={inputClass}
                  id={id}
                  inputMode="numeric"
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

