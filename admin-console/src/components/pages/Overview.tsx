"use client";

import { useCallback } from "react";
import Link from "next/link";
import { LayoutGrid, ShieldCheck, Sparkles, Users } from "lucide-react";
import { adminApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import { modelsApi } from "@/lib/api/creation";
import type { AdminUser, ModelProfilesResponse } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { EmptyRow, PageHeader, Panel, PanelHead, Pill, Spinner } from "../ui";

const CAPABILITIES = ["text", "vision", "cover", "textToVideo", "imageToVideo"] as const;
const LABELS: Record<(typeof CAPABILITIES)[number], string> = {
  text: "文字对话",
  vision: "视觉理解",
  cover: "封面图",
  textToVideo: "文生视频",
  imageToVideo: "图生视频",
};

type Overview = {
  users: AdminUser[] | null;
  models: ModelProfilesResponse | null;
  usersError: string;
  modelsError: string;
};

const text = (failure: unknown) =>
  failure instanceof ApiError ? failure.message : "请求失败，请稍后再试";

export function Overview() {
  const { requireLogin, creationAdmin } = useConsole();

  const load = useCallback(async (): Promise<Overview> => {
    const [users, models] = await Promise.allSettled([adminApi.users(), creationAdmin ? modelsApi.list() : Promise.resolve(null)]);
    if (users.status === "rejected" && users.reason instanceof ApiError && users.reason.status === 401) throw users.reason;
    return {
      users: users.status === "fulfilled" ? users.value : null,
      models: models.status === "fulfilled" ? models.value : null,
      usersError: users.status === "rejected" ? text(users.reason) : "",
      modelsError: models.status === "rejected" ? text(models.reason) : "",
    };
  }, [creationAdmin]);

  const { data, error, loading, reload } = useAsyncData(load, requireLogin);

  const configured = data?.models ? data.models.profiles.filter((profile) => profile.hasCredential).length : null;
  const verified = data?.models ? data.models.profiles.filter((profile) => profile.toolsVerified).length : null;
  const pending = data?.models ? CAPABILITIES.length - configured! : null;

  const stats = [
    { label: "注册账号", value: data?.users?.length, note: "官网与工作台", icon: Users },
    { label: "已配置模型", value: configured, note: "AI 创作", icon: LayoutGrid },
    { label: "工具已验证", value: verified, note: "text / vision 工具往返", icon: ShieldCheck },
    { label: "待配置能力", value: pending, note: "五种能力中还没配置的", icon: Sparkles },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <button className="inline-flex items-center gap-1.5 rounded-lg border border-ink-900/15 bg-white px-3.5 py-2 text-sm text-ink-700 transition hover:border-ink-900/30 hover:bg-paper" onClick={reload} type="button">
            <Sparkles size={15} />
            刷新
          </button>
        }
        description="查看运营账号和创作模型的配置状态。"
        title="概览仪表盘"
      />

      {(error || data?.usersError || data?.modelsError) && (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error || data?.usersError || data?.modelsError}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {stats.map((stat) => (
          <Panel key={stat.label} className="p-4 sm:p-5">
            <p className="flex items-center justify-between gap-2 text-sm text-ink-500">
              {stat.label}
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-sand-100 text-ink-500">
                <stat.icon size={16} />
              </span>
            </p>
            <p className="mt-2 font-serif text-[32px] leading-none tabular-nums text-ink-900">
              {stat.value ?? (data ? <span className="text-ink-400">—</span> : <span className="inline-block h-8 w-12 animate-pulse rounded bg-sand-100 align-middle" />)}
            </p>
            <p className="mt-2 text-xs text-ink-400">{stat.note}</p>
          </Panel>
        ))}
      </div>

      <Panel>
        <PanelHead
          extra={<span className="text-xs text-ink-400">{data?.models ? `可写：${data.models.writable ? "是" : "否"}` : "—"}</span>}
          title="模型能力状态"
        />
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-500">
            <Spinner /> 正在加载…
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-ink-900/10 text-left text-xs text-ink-400">
                  <th className="px-5 py-3 font-medium">能力</th>
                  <th className="px-3 py-3 font-medium">默认预设</th>
                  <th className="px-3 py-3 font-medium">当前模型</th>
                  <th className="px-5 py-3 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {data?.models ? (
                  CAPABILITIES.map((kind) => {
                    const profile = data.models!.profiles.find((item) => item.capability === kind);
                    return (
                      <tr className="border-b border-ink-900/[0.06] last:border-0 hover:bg-paper" key={kind}>
                        <td className="px-5 py-3.5 text-ink-900">{LABELS[kind]}</td>
                        <td className="px-3 py-3.5 text-ink-500">{data.models!.presets[kind] || "—"}</td>
                        <td className="px-3 py-3.5 text-ink-500">{profile ? `${profile.modelId}（${profile.provider}）` : "—"}</td>
                        <td className="px-5 py-3.5">
                          {profile ? (
                            <Pill tone="ok">{profile.toolsVerified ? "已就绪" : "已配置"}</Pill>
                          ) : (
                            <Pill tone="off">未配置</Pill>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <EmptyRow colSpan={4}>
                    还没有读到模型配置，先看上面的提示。
                  </EmptyRow>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <nav aria-label="运营数据" className="flex flex-wrap gap-4 text-sm text-ink-600">
        <Link className="underline underline-offset-4" href="/admin/visitors">官网访客</Link>
        <Link className="underline underline-offset-4" href="/admin/billing">用量与积分</Link>
        <Link className="underline underline-offset-4" href="/admin/logs">操作审计</Link>
      </nav>
    </div>
  );
}

