"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ArrowUpRight, CheckCircle2, ChevronRight, RefreshCw, Users } from "lucide-react";
import { directoryApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import { modelsApi } from "@/lib/api/creation";
import type { ModelCapability } from "@/lib/api/types";
import { useConsole } from "../ConsoleContext";
import { useAsyncData } from "../use-async-data";
import { btn, PageHeader, Panel, PanelHead, Pill, SkeletonRows } from "../ui";
import { CAPABILITIES, CAPABILITY_META, modelStatus, supportsTools } from "./model-status";

async function read<T>(promise: Promise<T>) {
  try {
    return { value: await promise, error: "" };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) throw e;
    return { value: null, error: e instanceof ApiError ? e.message : "暂时无法读取" };
  }
}

export function Overview() {
  const { requireLogin, user } = useConsole();
  const deferredKey = `zx_ops_deferred_${user.id}`;
  const [deferred, setDeferred] = useState<ModelCapability[]>(() => {
    try {
      const saved = sessionStorage.getItem(deferredKey)?.split(",") ?? [];
      return CAPABILITIES.filter((kind) => saved.includes(kind));
    } catch {
      return [];
    }
  });
  function toggleDeferred(kind: ModelCapability) {
    const next = deferred.includes(kind) ? deferred.filter((item) => item !== kind) : [...deferred, kind];
    setDeferred(next);
    try {
      sessionStorage.setItem(deferredKey, next.join(","));
    } catch {
      // 浏览器禁用存储时仍保留当前页面的选择。
    }
  }
  const [showOptional, setShowOptional] = useState(false);
  const load = useCallback(async () => {
    const [users, models] = await Promise.all([read(directoryApi.list()), read(modelsApi.list())]);
    return { users, models, time: new Date() };
  }, []);
  const { data, error, loading, reload } = useAsyncData(load, requireLogin);
  const models = data?.models?.value;
  const rows = models ? CAPABILITIES.map((kind) => {
    const profile = models.profiles.find((item) => item.capability === kind);
    const status = modelStatus(kind, profile);
    return { kind, profile, status, ...CAPABILITY_META[kind] };
  }) : [];
  const pending = rows.filter(({ status }) => status.rank < 2).sort((a, b) => a.status.rank - b.status.rank);
  const activeTasks = pending.filter((r) => r.profile || !deferred.includes(r.kind));
  const later = pending.filter((r) => !r.profile && deferred.includes(r.kind));
  const optional = rows.filter(({ status }) => status.rank === 2);
  const count = activeTasks.length;
  const users = data?.users.value;
  const stats = [
    { label: "注册账号", value: users?.length, href: "users" },
    { label: "正常账号", value: users?.filter((u) => u.status === "active").length, href: "users" },
    { label: "已停用账号", value: users?.filter((u) => u.status === "disabled").length, href: "users" },
    { label: "管理员", value: users?.filter((u) => u.role === "admin").length, href: "administrators" },
  ];
  const failures = data ? [
    ["账号", data.users.error], ["模型", data.models.error],
  ].filter(([, message]) => message) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="运营工作台"
        description={data ? `最近更新　${data.time.toLocaleTimeString("zh-CN")}` : "检查创作能力与账号数据"}
        actions={
          <>
            <Link className={btn.outline} href="/admin/users"><Users size={15} />用户管理</Link>
            <button className={btn.primary} disabled={loading} onClick={reload} type="button">
              <RefreshCw className={loading ? "animate-spin" : ""} size={15} />刷新状态
            </button>
          </>
        }
      />
      {(error || failures.length > 0) && (
        <div className="rounded-lg bg-g-err-bg px-4 py-3 text-sm text-g-err" role="alert">
          {error || failures.map(([label, message]) => <p key={label}>{label}读取失败，{message}</p>)}
        </div>
      )}
      {!data && loading ? <Panel><SkeletonRows count={5} /></Panel> : data && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,34%)]">
          <Panel>
            <div className="border-b border-g-divider bg-g-primary-soft px-5 py-5">
              <h2 className="text-lg font-semibold text-g-primary-text" aria-live="polite">
                {count > 0 ? `${count} 项配置待处理` : later.length ? "暂无其他待办" : models ? "基础配置已完成" : "部分配置状态未知"}
              </h2>
              <p className="mt-1 text-sm text-g-secondary">
                模型密钥 {models ? `${rows.length - pending.length} / ${rows.length}` : "—"}　 工具验证 {models ? `${rows.filter((r) => supportsTools(r.kind) && r.status.tone === "ok").length} / 2` : "—"}
              </p>
            </div>
            {models && !models.writable && (
              <p className="bg-g-warn-bg px-5 py-3 text-sm text-g-warn">模型配置只读，请联系运维启用服务端加密密钥。</p>
            )}
            {count === 0 && !later.length && models && (
              <p className="flex items-center gap-2 px-5 py-7 text-sm text-g-ok"><CheckCircle2 size={18} />五项模型密钥均已录入。</p>
            )}
            <ul className="divide-y divide-g-divider">
              {activeTasks.map(({ kind, label, status, profile }) => (
                <li key={kind} className="flex items-center gap-3 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><b>{label}</b><Pill tone={status.tone}>{status.label}</Pill></div>
                    <p className="mt-1 text-sm [overflow-wrap:anywhere] text-g-secondary">
                      {profile ? `${profile.modelId} 尚未录入服务商密钥。` : models?.presets[kind] ? `默认模型为 ${models.presets[kind]}，请配置服务地址与密钥。` : "选择模型并录入密钥。"}
                    </p>
                  </div>
                  <div className="flex flex-col-reverse items-center gap-1 sm:flex-row sm:gap-3">
                    {!profile && (
                      <button className={btn.ghost} type="button" aria-label={`暂缓配置${label}`} onClick={() => toggleDeferred(kind)}>
                        暂缓
                      </button>
                    )}
                    <Link className={btn.tonal} href={`/admin/models?capability=${kind}`}>
                      {!models?.writable ? "查看" : profile ? "补录密钥" : "去配置"}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
            {later.length > 0 && (
              <div className="border-t border-g-divider px-5 py-3">
                <p className="text-xs text-g-secondary">本标签页暂缓处理（{later.length}）</p>
                {later.map(({ kind, label }) => (
                  <div key={kind} className="flex items-center justify-between gap-2 text-sm">
                    <span>{label}</span>
                    <button type="button" className={btn.ghost} onClick={() => toggleDeferred(kind)}>恢复待办</button>
                  </div>
                ))}
              </div>
            )}
            {optional.length > 0 && models?.writable && (
              <div className="border-t border-g-divider px-5 py-3">
                <button className="flex w-full cursor-pointer items-center justify-between py-1.5 text-sm font-medium text-g-primary-text"
                  aria-expanded={showOptional} onClick={() => setShowOptional(!showOptional)} type="button">
                  可选工具验证（{optional.length}）<ChevronRight size={16} className={showOptional ? "rotate-90" : ""} />
                </button>
                {showOptional && optional.map(({ kind, label }) => (
                  <Link key={kind} className="flex items-center justify-between py-2 text-sm" href={`/admin/models?capability=${kind}&action=tools`}>
                    {label}<span className="text-g-primary-text">查看工具测试</span>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
          <Panel>
            <PanelHead title="平台能力" extra={<Link className="text-sm text-g-primary-text hover:underline" href="/admin/models">管理模型</Link>} />
            {rows.map(({ kind, label, icon: Icon, status }) => (
              <Link key={kind} className="flex items-center gap-3 border-b border-g-divider px-5 py-3 text-sm hover:bg-g-bg" href={`/admin/models?capability=${kind}`}>
                <Icon size={17} className="text-g-secondary" /><span className="flex-1">{label}</span><Pill tone={status.tone}>{status.label}</Pill>
              </Link>
            ))}
          </Panel>
        </div>
      )}
      <Panel>
        <PanelHead title="账号数据" extra={<Link className="text-sm text-g-primary-text hover:underline" href="/admin/billing#credits">积分调账</Link>} />
        <div className="grid grid-cols-2 gap-px bg-g-divider sm:grid-cols-4">
          {stats.map((s) => (
            <Link key={s.label} className="bg-white p-4 hover:bg-g-bg sm:p-5" href={`/admin/${s.href}`}>
              <div className="flex items-center justify-between text-sm text-g-secondary">{s.label}<ArrowUpRight size={15} /></div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{s.value?.toLocaleString() ?? "—"}</p>
            </Link>
          ))}
        </div>
      </Panel>
    </div>
  );
}
