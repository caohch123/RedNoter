"use client";

import { useEffect, useState } from "react";
import { request } from "@/lib/api/client";
import styles from "../settings.module.css";

type Wallet = {
  available: number;
  reserved: number;
  rates: { text: number; image: number; video: number };
  entries: { id: string; reason: string; amount: number; createdAt: string }[];
  nextCursor: string | null;
};

export function CreditsSettingsTab() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    request<Wallet>("/v1/creation/credits", { signal: abort.signal })
      .then(setWallet)
      .catch((error: Error) => { if (!abort.signal.aborted) setError(error.message); });
    return () => abort.abort();
  }, []);

  async function load(cursor?: string) {
    setLoading(true);
    setError("");
    try {
      const next = await request<Wallet>("/v1/creation/credits" + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""));
      setWallet((previous) => cursor && previous ? { ...next, entries: [...previous.entries, ...next.entries] } : next);
    } catch (error) {
      setError(error instanceof Error ? error.message : "暂时无法读取积分");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.sectionCard} aria-busy={loading}>
      <div className={styles.sectionHead}>
        <div>
          <h3>创作积分</h3>
          {wallet && <p>可用 {wallet.available} 点 · 生成中预留 {wallet.reserved} 点</p>}
        </div>
        <button type="button" className={styles.creditButton} disabled={loading} onClick={() => void load()}>刷新</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!wallet && !error && <p role="status">正在读取积分…</p>}
      {wallet && <>
        <p>生成成功后扣减积分。文本 {wallet.rates.text} 点 · 图片 {wallet.rates.image} 点 · 视频 {wallet.rates.video} 点。</p>
        <h4>积分明细</h4>
        {!wallet.entries.length && <p>暂无积分记录。</p>}
        <ul className={styles.creditLedger}>
          {wallet.entries.map((entry) => <li key={entry.id}>
            <span>{entry.reason}</span>
            <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString("zh-CN")}</time>
            <strong>{entry.amount > 0 ? "+" : ""}{entry.amount}</strong>
          </li>)}
        </ul>
        {wallet.nextCursor && <button type="button" className={styles.creditButton} disabled={loading}
          onClick={() => void load(wallet.nextCursor ?? undefined)}>加载更多</button>}
      </>}
    </div>
  );
}
