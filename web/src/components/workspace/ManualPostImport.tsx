"use client";

import { useEffect, useRef, useState } from "react";
import type { Post } from "@/lib/collections";
import { MAX_TRACKED_POSTS, parseImportedPosts, readImportedPosts, saveImportedPosts } from "@/lib/imported-posts";

const prefix = "#rednoter-import=";

type Draft = { post: Post; urls: string[] };
type Batch = { mode: "single" | "profile"; drafts: Draft[] };
type Download = { images: string[]; failed: number };

function readBatch(): Batch | null {
  const fragment = window.location.hash;
  if (!fragment.startsWith(prefix)) return null;
  const value = JSON.parse(decodeURIComponent(fragment.slice(prefix.length)));
  const mode = value.mode === "profile" ? "profile" : "single";
  // 早期插件直接传送单篇笔记对象。
  const items = value.posts ?? [value];
  const limit = mode === "profile" ? MAX_TRACKED_POSTS : 1;
  if (!Array.isArray(items) || items.length === 0 || items.length > limit) {
    throw new Error("导入的帖子数量不正确。");
  }
  const posts = parseImportedPosts(JSON.stringify(items.map(item => ({
    id: item.id, title: item.title, author: item.author,
    content: item.content, likes: item.likes, tags: item.tags,
  }))));
  const drafts = posts.map((post, index) => {
    const urls: unknown = items[index].urls;
    if (!/^[a-f0-9]{24}$/.test(post.id)
      || !Array.isArray(urls) || urls.length > (mode === "profile" ? 1 : 18)
      || !urls.every(url => typeof url === "string" && url.length <= 2048)) {
      throw new Error("插件采集数据格式不正确。");
    }
    return { post, urls };
  });
  return { mode, drafts };
}

function clearBatch() {
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
}

async function downloadImages(urls: string[]): Promise<Download> {
  if (!urls.length) return { images: [], failed: 0 };
  const response = await fetch("/api/media/manual-import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "本地图片导入失败。");
  return result;
}

export function ManualPostImport({ disabled, onImported }: {
  disabled: boolean;
  onImported: (posts: Post[]) => void;
}) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const [busy, setBusy] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const importing = useRef(false);

  useEffect(() => {
    function read() {
      try {
        setBatch(readBatch());
        setError("");
        setMessage("");
      } catch {
        setBatch(null);
        setError("无法读取插件采集结果，请重新采集。");
        clearBatch();
      }
    }
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  async function importPosts() {
    if (!batch || disabled || importing.current) return;
    const fragment = window.location.hash;
    importing.current = true;
    setBusy(true);
    setProcessed(0);
    setError("");
    setMessage("");
    try {
      const before = new Map(readImportedPosts().map(post => [post.id, post]));
      const downloads = new Map<string, Download>();
      let offset = 0;
      let failures = 0;
      async function downloadBatch(current: Batch) {
        while (offset < current.drafts.length) {
          const { post, urls } = current.drafts[offset++];
          let result: Download;
          try {
            const hasImages = current.mode === "profile" && before.get(post.id)?.images?.length;
            result = await downloadImages(hasImages ? [] : urls);
          } catch (cause) {
            if (current.mode === "single") throw cause;
            result = { images: [], failed: urls.length };
          }
          downloads.set(post.id, result);
          failures += result.failed;
          setProcessed(downloads.size);
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, batch.drafts.length) }, () => downloadBatch(batch)));

      const existing = readImportedPosts();
      const byId = new Map(existing.map(post => [post.id, post]));
      let missing = 0;
      const nextPosts = batch.drafts.map(({ post, urls }) => {
        const previous = byId.get(post.id);
        const result = downloads.get(post.id);
        const images = result?.images ?? [];
        // 主页卡片不含完整详情，优先保留之前采集的内容和图片。
        const summary = batch.mode === "profile" && previous;
        const retainedImages = summary && previous.images?.length ? previous.images
          : result?.failed || !urls.length ? [...new Set([...images, ...(previous?.images ?? [])])]
          : images;
        if (!retainedImages.length && !urls.length) missing++;
        return summary
          ? { ...previous, likes: post.likes, images: retainedImages }
          : { ...post, images: retainedImages };
      });
      if (batch.mode === "profile") {
        // 一批最多 100 篇，把这次选中的帖子留在容量范围内。
        const selectedIds = new Set(nextPosts.map(post => post.id));
        saveImportedPosts([...existing.filter(post => !selectedIds.has(post.id)), ...nextPosts]);
      } else {
        saveImportedPosts([...existing, ...nextPosts]);
      }
      onImported(readImportedPosts());
      if (window.location.hash === fragment) {
        clearBatch();
        setBatch(null);
      }
      const notices = [`已加入 ${nextPosts.length} 篇帖子。`];
      if (missing) notices.push(`有 ${missing} 篇未采集到图片链接。`);
      if (failures) notices.push(`有 ${failures} 张图片下载失败。`);
      setMessage(notices.join(""));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导入失败，请重试。");
    } finally {
      importing.current = false;
      setBusy(false);
    }
  }

  return <>
    {batch && <section aria-label="导入插件采集结果" className="mt-6 rounded-2xl border border-brand-200 bg-brand-50 p-5">
      {batch.mode === "single" ? <>
        <h2 className="break-words text-base font-semibold text-slate-900">{batch.drafts[0].post.title}</h2>
        <p className="mt-2 text-sm text-slate-600">{batch.drafts[0].post.author} · {batch.drafts[0].urls.length} 张图片</p>
      </> : <>
        <h2 className="text-base font-semibold text-slate-900">导入已勾选的 {batch.drafts.length} 篇笔记</h2>
        <p className="mt-2 text-sm text-slate-600">博主主页采集包含标题、作者、点赞数和可用的封面。</p>
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm text-slate-700">
          {batch.drafts.map(({ post }) => <li key={post.id} className="break-words">{post.title}</li>)}
        </ul>
      </>}
      <div className="mt-4 flex gap-3">
        <button type="button" disabled={disabled || busy} onClick={() => void importPosts()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm text-white disabled:opacity-50">
          {busy ? `正在导入 ${processed} / ${batch.drafts.length}…` : "加入话题追踪"}
        </button>
        <button type="button" disabled={busy} onClick={() => { clearBatch(); setBatch(null); setError(""); }}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600">取消</button>
      </div>
    </section>}
    {message && <p role="status" className="mt-4 text-sm text-emerald-700">{message}</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
  </>;
}
