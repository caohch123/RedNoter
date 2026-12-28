"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { ApiError, request } from "@/lib/api/client";
import { useConsole, useUnsavedChanges } from "../ConsoleContext";
import { btn, ConfirmDialog, inputClass, Panel, PanelHead, SkeletonRows, Spinner } from "../ui";

type Wallet = { userId: string; username: string; available: number; reserved: number; balance: number };
type Entry = { id: string; amount: number; reason: string; createdAt: string };
type Accounts = { items: Wallet[]; nextCursor?: string | null };
type Detail = Wallet & { entries: Entry[]; nextCursor: string | null };
const endpoint = "/admin/credits";
const problem = (failure: unknown) => failure instanceof Error ? failure.message : "请求失败，请重试";
const localDate = (date: string) => new Date(date).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });

export function CreditAccounts() {
  const { notify, requireLogin } = useConsole();
  const [wallets, setWallets] = useState<Accounts | null>(null);
  const [selected, setSelected] = useState<Wallet | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [ledgerCursor, setLedgerCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [listing, setListing] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switchTo, setSwitchTo] = useState<Wallet | null>(null);
  const [review, setReview] = useState(false);
  const [amountInput, setAmountInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  useUnsavedChanges(amountInput || reasonInput ? "离开后将清空未提交的积分调整，确定离开？" : "");
  const listVersion = useRef(0);
  const detailVersion = useRef(0);

  const loadWallets = useCallback(async (search: string, cursor?: string) => {
    const version = ++listVersion.current;
    setListing(true);
    setListError("");
    try {
      const result = await request<Accounts>(endpoint + "?q=" + encodeURIComponent(search) + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      if (version !== listVersion.current) return;
      setWallets((prior) => cursor && prior ? { ...result, items: [...prior.items, ...result.items] } : result);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return requireLogin();
      if (version === listVersion.current) setListError(problem(e));
    } finally {
      if (version === listVersion.current) setListing(false);
    }
  }, [requireLogin]);

  useEffect(() => { void loadWallets(filter); }, [filter, loadWallets]);

  function resetDraft() {
    setRequestId(null);
    setAmountInput("");
    setReasonInput("");
    setReview(false);
  }

  // 切换时先卸载原账号表单，只有最后选择的账号可以更新详情。
  async function readAccount(user: Wallet, cursor?: string) {
    const version = ++detailVersion.current;
    if (!cursor) {
      resetDraft();
      setSelected(null);
      setEntries([]);
      setLedgerCursor(null);
    }
    setReading(true);
    setError("");
    try {
      const detail = await request<Detail>(endpoint + "?userId=" + encodeURIComponent(user.userId) + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      if (version !== detailVersion.current) return;
      if (detail.userId !== user.userId) throw new Error("账号信息不匹配，请重新选择。");
      setSelected(detail);
      setEntries((prior) => cursor ? [...prior, ...detail.entries] : detail.entries);
      setLedgerCursor(detail.nextCursor);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return requireLogin();
      if (version === detailVersion.current) setError(problem(e));
    } finally {
      if (version === detailVersion.current) setReading(false);
    }
  }

  function choose(user: Wallet) {
    if (busy || user.userId === selected?.userId) return;
    if (amountInput || reasonInput) setSwitchTo(user);
    else void readAccount(user);
  }

  const amount = Number(amountInput);
  const after = (selected?.available ?? 0) + amount;
  const invalid = !Number.isInteger(amount) || !amount || Math.abs(amount) > 1_000_000
    ? "请输入非零整数，单次最多调整 100 万分"
    : after < 0 ? "扣回金额超过可用积分"
    : (selected?.balance ?? 0) + amount > 1_000_000_000 ? "调整后总余额超过上限" : "";
  const action = amount < 0 ? "扣回" : "发放";
  const canSubmit = selected && !busy && !reading && !invalid && !!reasonInput.trim();

  async function adjust() {
    if (!selected || !canSubmit || !review) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy(true);
    setError("");
    try {
      const result = await request<Pick<Wallet, "available">>(endpoint, {
        method: "POST",
        body: { userId: selected.userId, amount, reason: reasonInput.trim(), requestId: id },
      });
      notify(`${selected.username} 已${action} ${Math.abs(amount)} 分，当前可用 ${result.available} 分`);
      await Promise.all([readAccount(selected), loadWallets(filter)]);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return requireLogin();
      setError(problem(e));
      setReview(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="credits" className="grid scroll-mt-20 items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Panel>
        <PanelHead title="账号额度" extra={<span className="text-xs text-g-secondary">已加载 {wallets?.items.length ?? 0} 个账号</span>} />
        <form className="flex items-center gap-2 border-b border-g-divider p-3" onSubmit={(e) => {
          e.preventDefault();
          if (filter === query.trim()) void loadWallets(filter);
          else { setWallets(null); setFilter(query.trim()); }
        }}>
          <input type="search" className={inputClass} aria-label="搜索账号" placeholder="按用户名查找" maxLength={100}
            disabled={busy} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className={btn.outline} disabled={busy}><Search size={15} />查找</button>
        </form>
        {listError && <p className="px-4 py-3 text-sm text-g-err" role="alert">{listError}</p>}
        <div className="max-h-80 divide-y divide-g-divider overflow-y-auto max-md:max-h-44">
          {!wallets && listing ? <SkeletonRows count={3} /> : wallets?.items.map((user) => {
            const active = selected?.userId === user.userId;
            return (
              <button key={user.userId} aria-pressed={active} disabled={busy}
                className={`flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-sm ${
                  active ? "bg-g-primary-soft text-g-primary-text" : "hover:bg-g-bg"
                }`}
                onClick={() => choose(user)} type="button">
                <span className="truncate font-medium">{user.username}</span>
                <span className="text-xs tabular-nums">可用 {user.available} · 预留 {user.reserved}</span>
              </button>
            );
          })}
          {wallets?.items.length === 0 && <p className="p-5 text-sm text-g-secondary">没有匹配的账号。</p>}
          {wallets?.nextCursor && (
            <div className="p-3 text-center">
              <button className={btn.outline} disabled={listing || busy} onClick={() => void loadWallets(filter, wallets.nextCursor!)} type="button">加载更多账号</button>
            </div>
          )}
        </div>
      </Panel>
      <Panel>
        <PanelHead title={selected ? `${selected.username} 的积分记录` : "积分调账与流水"} />
        {error && <p className="px-5 py-3 text-sm text-g-err" role="alert">{error}</p>}
        {!selected ? (
          <p className="p-6 text-center text-sm text-g-secondary">{reading ? "正在读取账号…" : "选择账号后可调整积分并查看流水。"}</p>
        ) : (
          <div className="space-y-4 p-4">
            <form onSubmit={(event) => { event.preventDefault(); if (canSubmit) setReview(true); }}>
              <fieldset className="min-w-0 space-y-4" disabled={busy || reading}>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-g-bg px-4 py-3">
                  <div><p className="text-xs text-g-secondary">当前可用</p><strong className="text-xl">{selected.available.toLocaleString()}</strong></div>
                  <ArrowRight className="text-g-muted" size={18} />
                  <div aria-live="polite"><p className="text-xs text-g-secondary">预计调整后</p>
                    <strong className={`text-xl ${invalid ? "" : amount < 0 ? "text-g-err" : "text-g-ok"}`}>{invalid ? "—" : after.toLocaleString()}</strong>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[100, 500, 1000, -100].map((n) => (
                      <button key={n} className={btn.outline} onClick={() => { setRequestId(null); setAmountInput(String(n)); }} type="button">
                        {n > 0 ? "+" : ""}{n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(135px,0.8fr)_1fr]">
                  <label className="space-y-1 text-sm">积分变动
                    <input aria-label="积分变动" className={inputClass} max={1000000} min={-1000000} type="number" required
                      onChange={(e) => { setRequestId(null); setAmountInput(e.target.value); }}
                      placeholder="发放正数，扣回负数" value={amountInput} />
                  </label>
                  <label className="space-y-1 text-sm">调整原因
                    <input aria-label="调整原因" className={inputClass} maxLength={240} required
                      onChange={(e) => { setRequestId(null); setReasonInput(e.target.value); }}
                      placeholder="写入积分流水" value={reasonInput} />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-g-err" role="status">{amountInput && invalid}</span>
                  <button className={btn.primary} disabled={!canSubmit} type="submit">{busy && <Spinner />}核对调整</button>
                </div>
              </fieldset>
            </form>
            {entries.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-g-secondary">暂无流水记录</p>
            ) : (
              <ul className="divide-y divide-g-divider rounded-[4px] border border-g-divider">
                {entries.map((row) => {
                  const pos = (row.amount ?? 0) >= 0;
                  return (
                    <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <p className="truncate text-g-text">{row.reason || "系统记录"}</p>
                        <p className="font-mono text-[11px] text-g-muted">{localDate(row.createdAt)}</p>
                      </div>
                      <span className={`shrink-0 font-mono font-medium tabular-nums ${pos ? "text-g-ok" : "text-g-err"}`}>
                        {pos ? `+${row.amount}` : row.amount} 分
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {ledgerCursor && (
              <div className="text-center">
                <button
                  className={btn.outline}
                  disabled={busy || reading}
                  onClick={() => void readAccount(selected, ledgerCursor)}
                  type="button"
                >
                  加载更多
                </button>
              </div>
            )}
          </div>
        )}
      </Panel>
      <ConfirmDialog
        open={!!switchTo}
        title={`切换到 ${switchTo?.username ?? ""}？`}
        message={`${selected?.username ?? ""} 的调整尚未提交。切换后将清空金额和原因。`}
        confirmLabel="清空并切换"
        onClose={() => setSwitchTo(null)}
        onConfirm={() => { if (switchTo) void readAccount(switchTo); setSwitchTo(null); }}
      />
      <ConfirmDialog
        open={review && !!selected}
        busy={busy}
        title="核对积分调整"
        danger={amount < 0}
        confirmLabel={`确认${action} ${Math.abs(amount)} 分`}
        message={
          <span className="block space-y-2 break-all text-sm">
            <strong className="block text-g-text">{selected?.username}　{action} {Math.abs(amount)} 分</strong>
            <span className="block">预计可用积分　{selected?.available} → {after}</span>
            <span className="block">调整原因　{reasonInput.trim()}</span>
          </span>
        }
        onConfirm={adjust}
        onClose={() => { if (!busy) setReview(false); }}
      />
    </div>
  );
}
