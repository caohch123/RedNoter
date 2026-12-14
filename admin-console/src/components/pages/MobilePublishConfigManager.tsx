"use client";

import { useCallback, useEffect, useState } from "react";
import { mobilePublishApi } from "@/lib/api/creation";
import type { MobilePublishLaunchEnv } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, Field, inputClass, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

const SOURCE_LABEL: Record<"database" | "env" | "mixed", string> = {
  database: "数据库持久化",
  env: "环境变量",
  mixed: "数据库 + 环境变量回退",
};

/**
 * 扫码发布配置：管理小红书小程序 AppID、运行环境（正式/体验版）与公网 HTTPS 交接地址。
 * 签名密钥与私密环境变量严格留在服务端，页面只显示就绪状态与校验结果。
 */
export function MobilePublishConfigManager() {
  const { creationAdmin } = useConsole();
  if (!creationAdmin) {
    return (
      <div className="space-y-5">
        <PageHeader title="扫码发布配置" />
        <Panel>
          <p className="p-6 text-sm text-ink-600">请使用运营管理员账号登录以管理扫码发布配置。</p>
        </Panel>
      </div>
    );
  }
  return <MobilePublishEditor />;
}

function MobilePublishEditor() {
  const { notify, requireLogin } = useConsole();
  const load = useCallback(() => mobilePublishApi.get(), []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);

  const [appId, setAppId] = useState("");
  const [launchEnvironment, setLaunchEnvironment] = useState<MobilePublishLaunchEnv>("trial");
  const [publicUrl, setPublicUrl] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setAppId(data.appId);
    setLaunchEnvironment(data.launchEnvironment === "release" ? "release" : "trial");
    setPublicUrl(data.publicUrl);
  }, [data]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const cleanAppId = appId.trim();
    const cleanPublicUrl = publicUrl.trim().replace(/\/$/, "");
    if (cleanAppId && !/^[a-zA-Z0-9]{24}$/.test(cleanAppId)) {
      notify("小程序 AppID 须为 24 位字母或数字", "error");
      return;
    }
    if (cleanPublicUrl && !/^https:\/\/[^/\s?#]+$/i.test(cleanPublicUrl)) {
      notify("公网交接地址须为以 https:// 开头的域名（不含路径、参数与结尾斜杠）", "error");
      return;
    }
    setSaving(true);
    try {
      const updated = await mobilePublishApi.save({
        appId: cleanAppId,
        launchEnvironment,
        publicUrl: cleanPublicUrl,
      });
      notify(updated.available ? "扫码发布配置已保存并就绪" : "配置已保存（暂未就绪，请核对提示原因）");
      reload();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "保存扫码发布配置失败", "error");
    } finally {
      setSaving(false);
    }
  }

  const trimmedAppId = appId.trim() || "xxxxxxxxxxxxxxxxxxxxxxxx";
  const previewLaunchId = launchEnvironment === "trial" ? `${trimmedAppId}_trial` : trimmedAppId;
  const previewScheme = `xhsdiscover://miniapp/${previewLaunchId}/pages/publish/index?scene=<32位一次性票据>`;
  const previewQrContent = launchEnvironment === "trial"
    ? `https://www.xiaohongshu.com/miniapp/status?link=${encodeURIComponent(previewScheme)}&fullscreen=true`
    : previewScheme;

  return (
    <div className="space-y-6">
      <PageHeader
        description="配置小红书小程序与公网 HTTPS 交接域名。仅当全部参数与签名密钥校验通过后，创作者端「扫码发布」才会生成小红书小程序跳转二维码。"
        title="扫码发布配置"
      />

      {error && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700" role="alert">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <PanelHead
            extra={data ? <Pill tone={data.available ? "ok" : "off"}>{data.available ? "已就绪" : "未就绪"}</Pill> : null}
            title="小程序与公网交接域名"
          />

          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
              <Spinner /> 正在加载配置…
            </div>
          ) : (
            <form className="space-y-5 p-6" onSubmit={(event) => void save(event)}>
              {data && !data.available && data.reason && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800" role="status">
                  当前未启用扫码出码：{data.reason}
                </div>
              )}

              <Field
                hint="来自小红书开放平台的小程序 AppID（固定 24 位字母与数字），留空则回退读取服务端环境变量 XHS_MINIAPP_APP_ID。"
                label="小红书小程序 AppID"
              >
                {(id) => (
                  <input
                    className={inputClass}
                    id={id}
                    maxLength={40}
                    onChange={(event) => setAppId(event.target.value)}
                    placeholder="例如：65a1b2c3d4e5f60718293a4b"
                    spellCheck={false}
                    type="text"
                    value={appId}
                  />
                )}
              </Field>

              <Field
                hint="体验版（trial）生成 xiaohongshu.com/miniapp/status 体验引导码；正式版（release）直接生成 xhsdiscover://miniapp/ 协议码。"
                label="小程序运行环境"
              >
                {(id) => (
                  <select
                    className={inputClass}
                    id={id}
                    onChange={(event) => setLaunchEnvironment(event.target.value === "release" ? "release" : "trial")}
                    value={launchEnvironment}
                  >
                    <option value="trial">体验版（trial）</option>
                    <option value="release">正式版（release）</option>
                  </select>
                )}
              </Field>

              <Field
                hint="小程序端将通过此域名请求 /v1/handoff/open、/v1/handoff/session 与签名媒体接口，必须为可公网访问的 HTTPS 源地址（禁止 localhost 或私网 IP）。"
                label="公网 HTTPS 交接地址"
              >
                {(id) => (
                  <input
                    className={inputClass}
                    id={id}
                    maxLength={300}
                    onChange={(event) => setPublicUrl(event.target.value)}
                    placeholder="例如：https://handoff.example.com"
                    spellCheck={false}
                    type="url"
                    value={publicUrl}
                  />
                )}
              </Field>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button className={btn.outline} disabled={saving} onClick={() => reload()} type="button">
                  刷新状态
                </button>
                <button className={btn.primary} disabled={saving} type="submit">
                  {saving ? "保存中…" : "保存配置"}
                </button>
              </div>
            </form>
          )}
        </Panel>

        <Panel>
          <PanelHead title="服务端状态与协议预览" />
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-500">签名密钥（HMAC）</span>
              <Pill tone={data?.hasSigningKey ? "ok" : "off"}>
                {data?.hasSigningKey ? "环境变量已就绪" : "未配置"}
              </Pill>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-500">配置来源</span>
              <span className="text-ink-800">{data ? SOURCE_LABEL[data.source] : "—"}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-500">票据有效期</span>
              <span className="text-ink-800">10 分钟（一次性扫码）</span>
            </div>
            <div className="space-y-1.5 border-t border-ink-900/10 pt-3">
              <span className="block text-xs font-medium text-ink-500">二维码目标链接结构</span>
              <code className="block break-all rounded-lg bg-sand-100 p-2.5 font-mono text-[11px] leading-5 text-ink-800">
                {previewQrContent}
              </code>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
