"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PageHeader, Panel } from "../ui";
import { request } from "@/lib/api/client";

type Row = { id?: string; actorName?: string; action?: string; targetType?: string; targetId?: string; createdAt?: string; date?: string; pv?: number; uv?: number; kind?: string; count?: number; credits?: number; inputTokens?: number | null; outputTokens?: number | null; username?: string; userId?: string; available?: number; reserved?: number; balance?: number; amount?: number; reason?: string };
type Result = { items: Row[]; nextCursor?: string; pv?: number; uv?: number; collectionStartedAt?: string | null };
type Mode = "visitors" | "audit" | "billing";
const title = { visitors: "官网访客统计", audit: "操作审计", billing: "用量与积分" };
const kindLabel: Record<string, string> = { text: "文本", image: "图片", video: "视频" };
const prefix = "/v1/operations/";
const localDate = (value?: string) => value ? new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) : "—";
const showError = (error: unknown) => error instanceof Error ? error.message : "请求失败";

export function OperationData({ mode }: { mode: Mode }) {
  const [data, setData] = useState<Result | null>(null);
  const [wallets, setWallets] = useState<Result | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [entries, setEntries] = useState<Row[]>([]);
  const [ledgerCursor, setLedgerCursor] = useState<string | null>(null);
  const [days, setDays] = useState("7");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const path = mode === "billing" ? "usage" : mode;
    const load = async () => {
      try {
        const result = await request<Result>(prefix + path + "?days=" + days +
          (mode === "audit" && filter ? "&action=" + encodeURIComponent(filter) : ""), { signal: controller.signal });
        if (!controller.signal.aborted) { setData(result); setError(""); }
      } catch (error) { if (!controller.signal.aborted) setError(showError(error)); }
    };
    void load();
    return () => controller.abort();
  }, [days, mode, filter]);

  const loadWallets = useCallback(async (search: string, cursor?: string) => {
    try {
      const result = await request<Result>(prefix + "credits?q=" + encodeURIComponent(search) + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      setWallets(prior => cursor && prior ? { ...result, items: [...prior.items, ...result.items] } : result);
    } catch (error) { setError(showError(error)); }
  }, []);

  useEffect(() => {
    if (mode === "billing") void loadWallets(filter);
  }, [mode, filter, loadWallets]);

  async function moreAudit() {
    if (!data?.nextCursor) return;
    try {
      const next = await request<Result>(prefix + "audit?days=" + days + "&action=" + encodeURIComponent(filter) + "&cursor=" + encodeURIComponent(data.nextCursor));
      setData({ ...next, items: [...data.items, ...next.items] });
    } catch (error) { setError(showError(error)); }
  }

  async function readAccount(user: Row, cursor?: string) {
    const detail = await request<Row & { entries: Row[]; nextCursor: string | null }>(
      prefix + "credits?userId=" + user.userId + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    setSelected(detail);
    setEntries(prior => cursor ? [...prior, ...detail.entries] : detail.entries);
    setLedgerCursor(detail.nextCursor);
  }

  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    try {
      await request(prefix + "credits/adjust", { method: "POST", body: {
        userId: selected.userId, amount: Number(values.get("amount")), reason: values.get("reason"), requestId: id,
      } });
      setRequestId(null);
      form.reset();
      await readAccount(selected);
      await loadWallets(filter);
      setError("");
    } catch (error) { setError(showError(error)); }
    finally { setBusy(false); }
  }

  const input = "rounded border border-ink-900/20 bg-white px-3 py-2";
  const button = "rounded bg-ink-900 px-3 py-2 text-white disabled:opacity-50";
  return <div className="space-y-5">
    <PageHeader title={title[mode]} />
    <form className="flex flex-wrap gap-3" onSubmit={event => { event.preventDefault(); setFilter(query.trim()); }}>
      <select aria-label="日期范围" className={input} value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>
      </select>
      {mode !== "visitors" && <><input className={input} value={query} onChange={event => setQuery(event.target.value)}
        placeholder={mode === "audit" ? "按操作筛选" : "搜索账号"} /><button className={button}>查询</button></>}
    </form>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    <Panel className="overflow-x-auto p-4">
      {mode === "visitors" && data && <p className="mb-4">访问量 {data.pv} · 去重访客 {data.uv}</p>}
      {mode !== "audit" && data && <p className="mb-4 text-sm text-ink-500">记录起始 {localDate(data.collectionStartedAt ?? undefined)}</p>}
      {data && <table className="w-full text-left text-sm">
        <thead><tr>{(mode === "visitors" ? ["日期", "访问量", "去重访客"] : mode === "audit" ?
          ["时间", "操作者", "操作", "对象"] : ["类型", "成功量", "积分", "输入 tokens", "输出 tokens"]).map(label =>
          <th className="p-2" key={label}>{label}</th>)}</tr></thead>
        <tbody>{data.items.map((row, index) => <tr key={row.id ?? row.date ?? row.kind ?? index} className="border-t border-ink-900/10">
          {(mode === "visitors" ? [row.date, row.pv, row.uv] :
            mode === "audit" ? [localDate(row.createdAt), row.actorName, row.action, row.targetType + " / " + row.targetId] :
            [kindLabel[row.kind ?? ""], row.count, row.credits, row.inputTokens, row.outputTokens]).map((value, i) =>
            <td className="p-2" key={i}>{value ?? "—"}</td>)}
        </tr>)}</tbody>
      </table>}
      {data?.items.length === 0 && <p className="p-3 text-ink-500">该时段暂无记录。</p>}
      {mode === "audit" && data?.nextCursor && <button className={input} onClick={() => void moreAudit()}>加载更多</button>}
    </Panel>
    {mode === "billing" && <Panel className="space-y-3 p-4">
      <h2 className="text-lg">账号额度</h2>
      {wallets?.items.map(user => <button key={user.userId} className="flex w-full justify-between gap-4 rounded border border-ink-900/10 p-2 text-left"
        onClick={() => { setRequestId(null); void readAccount(user).catch(error => setError(showError(error))); }}>
        <span>{user.username}</span><span>可用 {user.available} · 预留 {user.reserved}</span>
      </button>)}
      {wallets?.nextCursor && <button className={input} onClick={() => void loadWallets(filter, wallets.nextCursor)}>加载更多</button>}
    </Panel>}
    {mode === "billing" && selected && <Panel className="space-y-3 p-4">
      <h2 className="text-lg">{selected.username} 的积分记录</h2>
      <form key={selected.userId} className="flex flex-wrap gap-3" onSubmit={adjust}>
        <input className={input} name="amount" aria-label="积分变动" type="number" min="-1000000" max="1000000" step="1" required placeholder="发放正数，扣回负数" onChange={() => setRequestId(null)} />
        <input className={input} name="reason" aria-label="调整原因" maxLength={240} required placeholder="调整原因" onChange={() => setRequestId(null)} />
        <button className={button} disabled={busy}>确认调整</button>
      </form>
      <ul className="space-y-2">{entries.map(row => <li key={row.id}>{localDate(row.createdAt)} · {row.amount} 分 · {row.reason}</li>)}</ul>
      {ledgerCursor && <button className={input} onClick={() => void readAccount(selected, ledgerCursor).catch(error => setError(showError(error)))}>加载更多</button>}
    </Panel>}
  </div>;
}
