"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, CircleCheck, CircleAlert,
  Eye,
  EyeOff,
  Plug,
  RefreshCw,
  Settings2,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { modelsApi } from "@/lib/api/creation";
import type { ModelCapability, ModelInput, ModelProfile, ModelProvider } from "@/lib/api/types";
import { useConsole, useUnsavedChanges } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, EmptyRow, Field, inputClass, Modal, PageHeader, Panel, PanelHead, Pill, SkeletonRows, Spinner } from "../ui";
import { CAPABILITIES, CAPABILITY_META, modelStatus, supportsTools } from "./model-status";

type Target = { target: string; tools: boolean };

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
const getOrigin = (value: string) => (URL.canParse(value) ? new URL(value).origin : undefined);

export function ModelsManager(props: Target) {
  return <ModelsEditor key={`${props.target}-${props.tools}`} {...props} />;
}

function ModelsEditor({ target, tools }: Target) {
  const opened = useRef(false);
  const [testing, setTesting] = useState<{ kind: ModelCapability; tools: boolean } | null>(null);
  const [initialForm, setInitialForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const { notify, requireLogin } = useConsole();
  const [editing, setEditing] = useState<ModelCapability | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [workspaceId, setWorkspaceId] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [trial, setTrial] = useState<Awaited<ReturnType<typeof modelsApi.testDraft>> | null>(null);
  const [probing, setProbing] = useState(false);
  useEffect(() => {
    if (!trial?.testToken) return;
    const timer = window.setTimeout(() => setTrial(null), 600_000);
    return () => window.clearTimeout(timer);
  }, [trial]);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => modelsApi.list(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);

  const profileOf = (kind: ModelCapability) => data?.profiles.find((profile) => profile.capability === kind);
  const workspace = workspaceId.trim();
  const validWorkspace = /^[a-z0-9-]{1,63}$/i.test(workspace);
  const generatedUrl =
    editing && form.provider === "bailian" && validWorkspace
      ? `https://${workspace.toLowerCase()}.cn-beijing.maas.aliyuncs.com/${usesContext(editing) ? "compatible-mode/v1" : "api/v1"}`
      : "";
  const baseUrl = form.baseUrl.trim() || generatedUrl;
  const origin = getOrigin(baseUrl);
  const credentialSources = (data?.profiles ?? []).filter(
    (profile) => profile.capability !== editing && profile.hasCredential && origin && getOrigin(profile.baseUrl) === origin,
  );
  const credentialFrom = credentialSources.some((profile) => profile.capability === form.credentialFrom) ? form.credentialFrom : "";

  const openEditor = useCallback((profile: ModelProfile | undefined, kind: ModelCapability) => {
    const initial: Form = profile ? {
      ...emptyForm,
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      modelId: profile.modelId,
      contextWindow: profile.contextWindow == null ? "" : String(profile.contextWindow),
    } : { ...emptyForm, modelId: data?.presets[kind] ?? "" };
    setTrial(null);
    setInitialForm(initial);
    setShowKey(false);
    setWorkspaceId("");
    setFormError("");
    setForm(initial);
    setEditing(kind);
  }, [data]);

  useEffect(() => {
    const kind = CAPABILITIES.find((item) => item === target);
    if (!data || !kind || opened.current) return;
    opened.current = true;
    const profile = data.profiles.find((item) => item.capability === kind);
    if (data.writable && tools && supportsTools(kind) && profile?.hasCredential) setTesting({ kind, tools: true });
    else openEditor(profile, kind);
  }, [data, target, tools, openEditor]);

  const dirty = !!editing && (!!workspaceId || JSON.stringify(form) !== JSON.stringify(initialForm));
  useUnsavedChanges(dirty ? "放弃未保存的模型配置？" : "");

  function closeEditor() {
    if (saving || probing) return;
    if (dirty && !window.confirm("放弃未保存的模型配置？")) return;
    setEditing(null);
    setForm(emptyForm);
  }

  async function submitDraft(apply: boolean) {
    if (!editing || saving || probing || !data?.writable || (apply && !trial?.testToken)) return;
    setFormError("");
    const modelId = form.modelId.trim();
    if (!origin || !modelId) {
      setFormError("请填写接口地址和模型标识。");
      return;
    }
    const input: ModelInput = { provider: form.provider, baseUrl, modelId };
    const apiKey = form.apiKey.trim();
    if (apiKey) input.apiKey = apiKey;
    else if (credentialFrom) input.credentialFrom = credentialFrom;
    else if (!profileOf(editing)?.hasCredential || getOrigin(profileOf(editing)?.baseUrl ?? "") !== origin) {
      setFormError("请录入密钥，或选择同一来源下已保存的密钥。");
      return;
    }
    if (usesContext(editing)) {
      const contextWindow = form.contextWindow.trim() ? Number(form.contextWindow) : null;
      if (contextWindow !== null && (!Number.isInteger(contextWindow) || contextWindow < 2048 || contextWindow > 10_000_000)) {
        setFormError("上下文窗口需为 2,048 到 10,000,000 之间的整数");
        return;
      }
      input.contextWindow = contextWindow;
    }
    if (!apply) {
      setTrial(null);
      setProbing(true);
      try {
        const result = await modelsApi.testDraft(editing, input);
        if (result.ok && !result.testToken) throw new Error("服务端未返回测试凭据，请确认创作 API 已更新。");
        setTrial(result);
      } catch (error) {
        setTrial({ ok: false, note: error instanceof Error ? error.message : "测试失败，请稍后重试", elapsedMs: 0 });
      } finally {
        setProbing(false);
      }
      return;
    }
    if (!trial?.testToken) return;
    setSaving(true);
    try {
      await modelsApi.save(editing, input, trial.testToken);
      notify("模型配置已保存");
      setEditing(null);
      setForm(emptyForm);
      reload();
    } catch (failure) {
      setTrial(null);
      setFormError(failure instanceof Error ? failure.message : "保存失败，请稍后再试");
    } finally {
      setSaving(false);
    }
  }

  async function probe(kind: ModelCapability, tools: boolean) {
    setBusy(`${kind}:${tools ? "tools" : "connect"}`);
    try {
      const result = tools ? await modelsApi.testTools(kind) : await modelsApi.test(kind);
      notify(
        `${CAPABILITY_META[kind].label}${tools ? "工具探测" : "连通测试"}${result.ok ? "通过" : "未通过"}：${result.note}`,
        result.ok ? "success" : "error",
      );
      reload();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "测试失败，请稍后再试", "error");
    } finally {
      setBusy("");
    }
  }

  if (editing) {
    const live = profileOf(editing);
    const changes = [
      live?.provider !== form.provider && "服务商",
      live?.modelId !== form.modelId.trim() && "模型标识",
      live?.baseUrl !== baseUrl.replace(/\/$/, "") && "接口地址",
      (form.apiKey.trim() || credentialFrom) && "密钥",
      usesContext(editing) && (live?.contextWindow ?? null) !== (Number(form.contextWindow) || null) && "上下文窗口",
    ].filter(Boolean);
    const pending = saving || probing;
    return (
      <section className="space-y-6 text-g-text">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-label="返回模型管理" className={btn.ghost} onClick={closeEditor} disabled={pending}><ArrowLeft size={20} /></button>
          <h1 className="text-2xl font-semibold">{data?.writable ? "配置" : "查看"} {CAPABILITY_META[editing].label}</h1>
          {live && <span className="ml-auto flex items-center gap-2 break-all text-sm text-g-ok"><CircleCheck size={16} />当前使用 {live.modelId}</span>}
        </div>
        <div className="grid items-start gap-5 min-[960px]:grid-cols-[minmax(0,1.16fr)_minmax(0,1fr)]">
        <fieldset className="min-w-0 space-y-4 rounded-xl border border-g-border bg-white p-5 sm:p-6" disabled={!data?.writable || saving || probing}
          onChange={() => { setTrial(null); setFormError(""); }}>
          <h2 className="border-b border-g-divider pb-4 text-base font-semibold">连接配置</h2>
          <div className="grid gap-4 sm:grid-cols-2">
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
            <Field hint="只允许字母、数字和 . : / - _。" label="模型标识">
              {(id) => (
                <input
                  className={`${inputClass} font-mono`}
                  id={id}
                  onChange={(event) => setForm({ ...form, modelId: event.target.value })}
                  placeholder={editing ? data?.presets[editing] || "qwen-plus" : "qwen-plus"}
                  value={form.modelId}
                />
              )}
            </Field>
          </div>

          <Field hint="必须是 https 的百炼域名，或在部署环境里登记过的来源。" label="接口地址">
            {(id) => (
              <input
                className={`${inputClass} font-mono`}
                id={id}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder={
                  generatedUrl ||
                  (usesContext(editing)
                    ? "https://dashscope.aliyuncs.com/compatible-mode/v1"
                    : "https://dashscope.aliyuncs.com/api/v1")
                }
                value={form.baseUrl}
              />
            )}
          </Field>

          {form.provider === "bailian" && (
            <details className="text-[13px] text-g-primary">
              <summary className="mb-2 cursor-pointer">使用北京业务空间 ID 生成地址</summary>
            <Field hint="填写后生成当前能力的接入地址。也可直接填写接口地址。" label="北京业务空间 ID">
              {(id) => (
                <input
                  aria-invalid={workspace.length > 0 && !validWorkspace}
                  className={`${inputClass} font-mono`}
                  id={id}
                  maxLength={63}
                  onChange={(event) => setWorkspaceId(event.target.value)}
                  placeholder="百炼工作空间 ID"
                  value={workspaceId}
                />
              )}
            </Field>
            </details>
          )}

          {generatedUrl && form.baseUrl.trim() && form.baseUrl.trim() !== generatedUrl && (
            <div className="flex items-center justify-between gap-3 rounded-[4px] border border-g-border bg-g-bg px-3 py-2 text-xs">
              <span className="truncate font-mono text-g-secondary">{generatedUrl}</span>
              <button
                className="shrink-0 font-medium text-g-primary hover:underline cursor-pointer"
                onClick={() => { setTrial(null); setForm({ ...form, baseUrl: generatedUrl }); }}
                type="button"
              >
                采用生成地址
              </button>
            </div>
          )}

          <Field hint="留空时会沿用此能力在同一来源下的密钥，也可选择同一来源的其他能力。" label="API 密钥">
            {(id) => (
              <div className="relative">
                <input
                  autoComplete="new-password"
                  className={`${inputClass} pr-10 font-mono`}
                  id={id}
                  onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                  placeholder={profileOf(editing ?? "text")?.hasCredential ? "已录入，留空即沿用" : "sk-…"}
                  type={showKey ? "text" : "password"}
                  value={form.apiKey}
                />
                <button
                  aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                  className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-g-secondary hover:bg-g-hover hover:text-g-text cursor-pointer"
                  onClick={() => setShowKey(!showKey)}
                  type="button"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            )}
          </Field>

          {credentialSources.length > 0 && (
            <Field label="使用同来源已配置的密钥">
              {(id) => (
                <select
                  className={inputClass}
                  disabled={Boolean(form.apiKey.trim())}
                  id={id}
                  onChange={(event) => setForm({ ...form, credentialFrom: event.target.value as Form["credentialFrom"] })}
                  value={credentialFrom}
                >
                  <option value="">沿用当前能力的密钥</option>
                  {credentialSources.map((profile) => (
                    <option key={profile.id} value={profile.capability}>
                      {CAPABILITY_META[profile.capability].label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          {usesContext(editing) && (
            <Field hint="2,048 到 10,000,000 之间。清空并保存可恢复默认值 16,384。" label="上下文窗口">
              {(id) => (
                <input
                  className={`${inputClass} font-mono`}
                  id={id}
                  max={10000000}
                  min={2048}
                  onChange={(event) => setForm({ ...form, contextWindow: event.target.value })}
                  placeholder="16384"
                  step={1}
                  type="number"
                  value={form.contextWindow}
                />
              )}
            </Field>
          )}
        </fieldset>
          <aside className="min-w-0 space-y-5 min-[960px]:sticky min-[960px]:top-20">
            <div className="space-y-4 rounded-xl border border-g-border bg-white p-5 sm:p-6">
              <h2 className="text-base font-semibold">变更预览</h2>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 break-all text-sm text-g-secondary">
                <div>当前模型<strong className="mt-1 block text-xl text-g-text">{live?.modelId || "未配置"}</strong></div>
                <ArrowRight size={18} />
                <div>待生效模型<strong className="mt-1 block text-xl text-g-primary">{form.modelId || "待填写"}</strong></div>
              </div>
              <p className="break-words text-[13px] text-g-secondary">{changes.length ? "将修改" + changes.join("、") : "配置未变化"}</p>
              <h2 className="border-t border-g-divider pt-5 font-semibold">测试待生效配置</h2>
              <div role="status" className={`space-y-2 rounded-lg border p-4 text-sm ${probing || !trial ? "border-g-divider bg-g-bg text-g-secondary" : trial.ok ? "border-green-200 bg-g-ok-bg text-g-ok" : "border-red-200 bg-g-err-bg text-g-err"}`}>
                <strong className="flex items-center gap-2">
                  {probing ? <Spinner /> : !trial ? <Plug size={18}/> : trial.ok ? <CircleCheck size={18}/> : <CircleAlert size={18}/>}
                  {probing ? "正在测试…" : !trial ? "还未测试" : trial.ok ? "连通测试通过" : "连通测试未通过"}
                </strong>
                <p>{trial?.note ?? "测试不会影响线上配置。"}</p>
                {trial?.ok && <p className="break-all text-xs">{form.modelId} · {trial.elapsedMs} ms · 10 分钟内有效</p>}
              </div>
              <p className="text-[13px] text-g-secondary">{usesContext(editing) ? "测试会实际调用模型，可能产生服务商费用。" : "仅查询模型目录，不生成作品，无法验证生成权限。"}</p>
              {data?.writable && <button className={btn.outline + " w-full text-g-primary"} type="button" disabled={pending} onClick={() => void submitDraft(false)}>
                <Plug size={15}/>{trial ? "重新测试" : "测试此配置"}
              </button>}
            </div>
            {formError && <p className="text-sm text-g-err" role="alert">{formError}</p>}
            <p className="text-right text-[13px] text-g-secondary">{!data?.writable ? "当前配置只读" : !changes.length ? "当前配置未变化。" : trial?.testToken ? "应用后，工作区将立即切换到新配置。" : "通过连通测试后才能应用新配置。"}</p>
            <div className="flex justify-end gap-3">
              <button className={btn.outline} disabled={pending} onClick={closeEditor} type="button">取消</button>
              {data?.writable && <button className={btn.primary} disabled={!trial?.testToken || pending || !changes.length} onClick={() => void submitDraft(true)} type="button">
                {saving && <Spinner />}应用新配置
              </button>}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  const configuredCount = data ? CAPABILITIES.filter((kind) => profileOf(kind)?.hasCredential).length : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <>
          {target && <Link href="/admin" className={btn.tonal}>返回工作台</Link>}
          <button className={btn.outline} disabled={loading} onClick={reload} type="button">
            <RefreshCw className={loading ? "animate-spin" : ""} size={14} />
            刷新
          </button>
          </>
        }
        description="先测试待生效配置，再确认切换。密钥加密存储，工具验证仅适用于文字对话与视觉理解。"
        title="模型管理"
      />

      {(error || data?.writable === false) && (
        <p className="rounded-[4px] bg-g-err-bg px-4 py-2.5 text-[13px] leading-5 text-g-err" role="alert">
          {error || "当前服务未启用配置加密密钥，仅支持只读查看，请联系运维人员完成服务端配置。"}
        </p>
      )}

      <Panel>
        <PanelHead
          extra={
            <div className="flex items-center gap-3 text-xs text-g-secondary">
              {data && (
                <Pill tone={data.writable ? "ok" : "warn"}>
                  {data.writable ? "可编辑" : "只读模式"}
                </Pill>
              )}
              <span className="font-mono tabular-nums">
                已配置 {configuredCount} / {CAPABILITIES.length}
              </span>
            </div>
          }
          title="能力与配置"
        />
        {loading && !data ? (
          <SkeletonRows count={5} />
        ) : (
          <div className="overflow-x-auto">
            <table className="record-table model-table w-full min-w-[900px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-g-divider bg-g-bg text-xs font-medium text-g-secondary">
                  <th className="px-5 py-2.5" scope="col">能力</th>
                  <th className="px-3 py-2.5" scope="col">默认预设</th>
                  <th className="px-3 py-2.5" scope="col">服务商 / 模型</th>
                  <th className="px-3 py-2.5" scope="col">上下文</th>
                  <th className="px-3 py-2.5" scope="col">状态</th>
                  <th className="px-5 py-2.5 text-right" scope="col">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-g-divider">
                {data ? (
                  CAPABILITIES.map((kind) => {
                    const meta = CAPABILITY_META[kind];
                    const Icon = meta.icon;
                    const profile = profileOf(kind);
                    const status = modelStatus(kind, profile);
                    const connectKey = `${kind}:connect`;
                    const toolsKey = `${kind}:tools`;
                    return (
                      <tr className={target === kind ? "bg-g-primary-soft" : "hover:bg-g-bg"} key={kind}>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            <Icon className="shrink-0 text-g-secondary" size={16} />
                            <span className="font-medium text-g-text">{meta.label}</span>
                          </div>
                        </td>
                        <td data-label="默认预设" className="px-3 py-3 font-mono text-xs text-g-secondary">{data.presets[kind] || "—"}</td>
                        <td className="px-3 py-3">
                          {profile ? (
                            <div className="space-y-0.5">
                              <span className="text-xs text-g-secondary">{PROVIDER[profile.provider]}</span>
                              <code className="block font-mono text-xs text-g-text">{profile.modelId}</code>
                            </div>
                          ) : (
                            <span className="text-xs text-g-muted">还没配置</span>
                          )}
                        </td>
                        <td data-label="上下文" className="px-3 py-3 font-mono text-xs tabular-nums text-g-secondary">
                          {profile?.contextWindow ? profile.contextWindow.toLocaleString() : "—"}
                        </td>
                        <td className="px-3 py-3">
                          <Pill tone={status.tone}>{status.label}</Pill>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {(kind === "text" || kind === "vision") && (
                              <button
                                className={btn.ghost}
                                disabled={!profile?.hasCredential || !!busy || !data.writable}
                                onClick={() => setTesting({ kind, tools: true })}
                                type="button"
                              >
                                {busy === toolsKey ? <Spinner size={13} /> : <Sparkles size={13} />}
                                工具测试
                              </button>
                            )}
                            <button
                              className={btn.ghost}
                              disabled={!profile?.hasCredential || !!busy}
                              onClick={() => setTesting({ kind, tools: false })}
                              type="button"
                            >
                              {busy === connectKey ? <Spinner size={13} /> : <Plug size={13} />}
                              连通测试
                            </button>
                            <button className={btn.outline} onClick={() => openEditor(profile, kind)} type="button">
                              <Settings2 size={13} />
                              {data.writable ? "配置" : "查看"}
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
        open={testing !== null}
        onClose={() => setTesting(null)}
        title={testing ? `测试${CAPABILITY_META[testing.kind].label}${testing.tools ? "工具调用" : "连通性"}` : "模型测试"}
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setTesting(null)}>取消</button>
            <button type="button" className={btn.primary} disabled={!!busy || (testing?.tools && !data?.writable)}
              onClick={() => { if (testing) void probe(testing.kind, testing.tools); setTesting(null); }}>
              开始测试
            </button>
          </>
        }
      >
        <p className="text-sm leading-6 text-g-secondary">
          将实际调用 {testing && profileOf(testing.kind)?.modelId}，可能产生服务商费用。
          {testing?.tools && "测试通过后启用工具模式，未通过则使用基础模式。"}
        </p>
      </Modal>

    </div>
  );
}
