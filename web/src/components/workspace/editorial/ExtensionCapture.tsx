"use client";

import { Download, Puzzle } from "lucide-react";
import { useEffect, useState } from "react";
import { EditorialAlert, EditorialButton, EditorialDrawer, EditorialModal, EditorialSelect } from ".";
import { formText, libraryError, LibraryDialog, libraryStyles as styles } from "./LibraryWorkspace";
import { useCurrentUser } from "../CurrentUser";
import { ApiError } from "@/lib/api/client";
import { topicsApi, type ExtensionCapturePost, type ExtensionCaptureResult } from "@/lib/api/topics";
import { EXTENSION_CAPTURE_PREFIX, MAX_EXTENSION_CAPTURE_HASH, workspaceLoginHref } from "@/lib/extension-capture-url";
import { cleanNoteText } from "@/lib/library-labels";

export function ExtensionGuide({ onClose, mode = "modal" }: { onClose: () => void; mode?: "modal" | "drawer" }) {
  const body = (
    <>
      <p className={styles.helpText}>摘星 · 小红书采集（v2.2.0），支持 Chrome 114 及以上版本。</p>
      <ol className={styles.captureSteps}>
        <li>下载并解压 ZIP，保留解压后的 <code>zhaixing-extension</code> 目录。</li>
        <li>在 Chrome 地址栏打开 <code>chrome://extensions</code>，开启右上角「开发者模式」，点击「加载已解压的扩展程序」并选择包含 <code>manifest.json</code> 的目录。</li>
        <li>保持在当前 Chrome 登录摘星；如连接线上地址或自定义端口，可在扩展右上角设置中修改「工作区地址」。</li>
        <li>打开一篇小红书笔记详情页，点击扩展打开侧边栏，选择分类后点击「存入话题追踪」。遇到缺图时，点击「重试」即可补存。</li>
      </ol>
      <div className={styles.actionsCenter}>
        <a download className={styles.downloadExtension} href="/rednoter-extension.zip">
          <Download size={15} aria-hidden="true" />
          下载 Chrome 扩展
        </a>
      </div>
    </>
  );

  if (mode === "drawer") {
    return (
      <EditorialDrawer open title="用浏览器扩展采集" width="md" onClose={onClose}>
        {body}
      </EditorialDrawer>
    );
  }

  return (
    <EditorialModal open title="用浏览器扩展采集" onClose={onClose}>
      {body}
    </EditorialModal>
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("无效的扩展采集数据。");
  return value as Record<string, unknown>;
}

function readCapture(hash: string): ExtensionCapturePost[] {
  if (hash.length > MAX_EXTENSION_CAPTURE_HASH) throw new Error("本批采集内容过大，请减少所选笔记后重新发送。");
  const data = asRecord(JSON.parse(decodeURIComponent(hash.slice(EXTENSION_CAPTURE_PREFIX.length))));
  const posts = data.posts ?? [data];
  if (!Array.isArray(posts) || !posts.length || posts.length > (data.mode === "profile" ? 100 : 1)) {
    throw new Error("本批采集的笔记数量无效，请重新采集。");
  }
  return posts.map((value: unknown) => {
    const note = asRecord(value);
    if (typeof note.id !== "string" || !/^[a-f\d]{24}$/i.test(note.id)) throw new Error("采集结果缺少有效的笔记 ID。");
    const list = (items: unknown, count: number, size: number) => Array.isArray(items)
      ? items.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= size).slice(0, count)
      : [];
    return {
      id: note.id,
      title: typeof note.title === "string" ? note.title.slice(0, 200) : "",
      content: typeof note.content === "string" ? cleanNoteText(note.content).slice(0, 20_000) : "",
      author: typeof note.author === "string" ? note.author.slice(0, 200) : "",
      likes: typeof note.likes === "number" && Number.isFinite(note.likes) ? note.likes : null,
      tags: list(note.tags, 40, 100),
      urls: list(note.urls, 18, 2048),
    };
  });
}

type Option = { value: string; label: string };

export function ExtensionCapture({ categories, categoryId, onImported }: {
  categories: Option[];
  categoryId: string;
  onImported: (results: ExtensionCaptureResult[]) => void;
}) {
  const user = useCurrentUser();
  const [capture, setCapture] = useState<{ hash: string; origin: string; posts: ExtensionCapturePost[] } | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [completed, setCompleted] = useState<ExtensionCaptureResult[]>([]);
  useEffect(() => {
    function receive() {
      const hash = window.location.hash;
      if (!hash.startsWith(EXTENSION_CAPTURE_PREFIX)) return;
      setCompleted([]);
      setProgress(0);
      try {
        setCapture({ hash, origin: window.location.origin, posts: readCapture(hash) });
        setError("");
      } catch (error) {
        setCapture(null);
        setError(error instanceof SyntaxError || error instanceof URIError ? "无法读取扩展采集结果，请在扩展中重新发送。" : libraryError(error));
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      }
    }
    receive();
    window.addEventListener("hashchange", receive);
    return () => window.removeEventListener("hashchange", receive);
  }, []);

  function dismiss() {
    if (window.location.hash === capture?.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    setCapture(null);
  }

  return <>
    {error && <EditorialAlert tone="danger" message={error} onDismiss={() => setError("")} />}
    {capture && !user && <EditorialAlert message="正在确认登录账号。待导入笔记已保留。"
      action={<EditorialButton onClick={() => window.location.reload()}>重新检查</EditorialButton>} />}
    {capture && user && <LibraryDialog title="确认导入小红书笔记" submitLabel={`导入 ${capture.posts.length} 篇笔记`} onClose={dismiss}
      onSubmit={async (form) => {
        const results = [...completed];
        try {
          for (let i = results.length; i < capture.posts.length; i += 1) {
            const { results: saved } = await topicsApi.captureExtension({
              posts: [capture.posts[i]],
              expectedOwnerId: user.id,
              categoryId: formText(form, "category") || null,
            });
            results.push(...saved);
            setCompleted([...results]);
            setProgress(results.length);
          }
        } catch (error) {
          if (error instanceof ApiError && error.status === 401 && window.location.hash === capture.hash) {
            const { pathname, search, hash } = window.location;
            window.location.replace(workspaceLoginHref(pathname, search, hash));
          }
          throw error;
        }
        onImported(results);
      }}>
      <p className={styles.helpText}>确认后保存到 <strong>{user.username}</strong> 的话题追踪 · <span>{capture.origin}</span></p>
      {progress > 0 && <p className={styles.helpText} role="status">已入库 {progress} / {capture.posts.length} 篇</p>}
      <ul className={styles.captureList}>
        {capture.posts.map((post, index) => <li key={`${post.id}-${index}`}>
          <strong>{post.title || "小红书笔记"}</strong>
          <span>{[post.author, `${post.urls.length} 张图片`].filter(Boolean).join(" · ")}</span>
          {capture.posts.length === 1 && post.content && <p>{post.content}</p>}
        </li>)}
      </ul>
      <EditorialSelect name="category" label="目标分类" defaultValue={categoryId} options={categories} />
    </LibraryDialog>}
  </>;
}

export function ExtensionGuideButton({ onClick }: { onClick: () => void }) {
  return <EditorialButton variant="primary" leftIcon={<Puzzle size={15} />} onClick={onClick}>扩展采集</EditorialButton>;
}
